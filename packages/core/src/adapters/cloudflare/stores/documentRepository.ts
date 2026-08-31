import {
  ConflictError,
  SystemError,
  SystemErrorCode,
} from "@repo/core/application/errors";
import type {
  ExpectedVersion,
  Versioned,
} from "@repo/core/domain/common/transactionalRepository";
import { isRehydrationError, RehydrationError } from "@repo/core/domain/error";
import type { UserId } from "@repo/core/domain/identity/valueObject";
import type {
  ActiveDocument,
  Document,
  DocumentRevision,
  SourceLink,
} from "@repo/core/domain/knowledge/entity";
import {
  Document as DocumentEntity,
  SourceLink as SourceLinkEntity,
} from "@repo/core/domain/knowledge/entity";
import type {
  ActiveDocumentSummary,
  DocumentRepository,
  DocumentSummary,
} from "@repo/core/domain/knowledge/ports/documentRepository";
import type {
  DocumentId,
  TopicId,
} from "@repo/core/domain/knowledge/valueObject";
import {
  DocumentId as DocumentIdFactory,
  DocumentTitle,
  TopicId as TopicIdFactory,
} from "@repo/core/domain/knowledge/valueObject";
import type { MemoId } from "@repo/core/domain/memo/valueObject";
import { isCodedError } from "@repo/core/lib/error";
import { readSelfLocator } from "../migrationGate";
import {
  currentSourceIds,
  rebuildSearchEntry,
  upsertSearchEntry,
} from "../search/projection";
import { bindChunks, placeholders } from "./bindChunks";

type DocumentRow = Readonly<{
  id: string;
  topic_id: string;
  title: string;
  body: string;
  latest_revision_number: number;
  status: string;
  trashed_at: number | null;
  purge_after: number | null;
  trashed_with: string | null;
  version: number;
  created_at: number;
  updated_at: number;
}>;

const DOCUMENT_COLUMNS =
  "id, topic_id, title, body, latest_revision_number, status, trashed_at, purge_after, trashed_with, version, created_at, updated_at";

/** The columns a {@link DocumentSummary} is built from — no `body`. */
type DocumentSummaryRow = Readonly<{
  id: string;
  topic_id: string;
  title: string;
  status: string;
  updated_at: number;
}>;

const DOCUMENT_SUMMARY_COLUMNS = "id, topic_id, title, status, updated_at";

type SourceLinkRow = Readonly<{
  document_id: string;
  memo_id: string;
  created_at: number;
}>;

/**
 * How many links one `INSERT` carries.
 *
 * Three bound values per row against the 100-parameter ceiling
 * (CLAUDE.md「Storage limits」), so 33 rows is the largest run that fits.
 */
const LINKS_PER_STATEMENT = 33;

function mapDbError<T>(message: string, fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    if (isCodedError(error)) throw error;
    if (isRehydrationError(error)) {
      throw new SystemError(
        SystemErrorCode.DataIntegrityError,
        "A stored document row violates its invariants",
        error,
      );
    }
    throw new SystemError(SystemErrorCode.DatabaseError, message, error);
  }
}

/**
 * Whether a driver failure is `doc_revs_doc_rev_uq` refusing a duplicate
 * `(document_id, revision_number)`.
 *
 * Matched on the column rather than on the table, so that the revision
 * id's own primary key — a freshly minted id, and therefore a defect
 * rather than a race — keeps travelling as a `DatabaseError`.
 *
 * Limit: it reads a driver message, which no type holds to a shape. A
 * SQLite that reworded its constraint failures would file the collision as
 * a `DatabaseError`; the integration test around `insertRevision` is what
 * would notice.
 */
function isRevisionNumberCollision(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return (
    /unique constraint failed/i.test(message) &&
    message.includes("revision_number")
  );
}

/**
 * `documents` + `document_revisions` + `source_links`, and the search
 * projection maintained with them.
 *
 * **Limit: one list read still comes back whole, `body` included.**
 * `listActiveByTopic` returns `ActiveDocument` with its OCC token because
 * a set delete writes what it read; every other list read *of documents*
 * here answers a summary and never selects `body`. The `source_links`
 * reads answer `SourceLink`, which is not a document projection and never
 * touched `documents` to begin with.
 *
 * The `userId` comes from `_meta.self_locator` and never from a column, as
 * everywhere else in this object.
 */
export function createDocumentRepository(sql: SqlStorage): DocumentRepository {
  let cachedUserId: UserId | null = null;

  function ownerId(): UserId {
    if (cachedUserId !== null) return cachedUserId;
    const selfLocator = readSelfLocator(sql);
    if (selfLocator === null) {
      throw new SystemError(
        SystemErrorCode.DataIntegrityError,
        "This Durable Object holds documents but no self locator",
      );
    }
    cachedUserId = selfLocator as UserId;
    return cachedUserId;
  }

  function toDocument(row: DocumentRow): Document {
    return DocumentEntity.reconstruct({
      id: row.id,
      userId: ownerId(),
      topicId: row.topic_id,
      title: row.title,
      body: row.body,
      latestRevision: row.latest_revision_number,
      version: row.version,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
      status: row.status,
      trashedAt: row.trashed_at === null ? null : new Date(row.trashed_at),
      purgeAfter: row.purge_after === null ? null : new Date(row.purge_after),
      trashedWith: row.trashed_with,
    });
  }

  function toActiveDocument(row: DocumentRow): Versioned<ActiveDocument> {
    const document = toDocument(row);
    if (document.status !== "active") {
      throw new SystemError(
        SystemErrorCode.DataIntegrityError,
        "An active read returned a document that is in the trash",
      );
    }
    return {
      entity: document,
      expectedVersion: row.version as ExpectedVersion<ActiveDocument>,
    };
  }

  /**
   * Rebuilds the columns a summary carries, and only those.
   *
   * `Document.reconstruct` is deliberately not used: it would demand the
   * body and the trash columns this read never selects. What it shares with
   * it is the failure mode — a stored value the value objects cannot hold
   * becomes a `RehydrationError`, which {@link mapDbError} files as an
   * integrity fault.
   *
   * **Limit: only the columns read are checked.** The `version`,
   * `latest_revision_number` and trash columns are no longer re-validated
   * on this path; of those, only `version` lacks an equivalent `CHECK` in
   * the schema, so only it is left to `findById` / `findByIdIncludingTrashed`
   * alone. The `_meta.self_locator` presence check `ownerId()` performs
   * drops off this path as well — a summary carries no `userId` — so
   * noticing a read against a Durable Object that holds no locator is left
   * to those same two reads.
   */
  function toDocumentSummary(row: DocumentSummaryRow): DocumentSummary {
    try {
      if (row.status !== "active" && row.status !== "trashed") {
        throw new Error(`Unknown document status: ${row.status}`);
      }
      return {
        id: DocumentIdFactory.create(row.id),
        topicId: TopicIdFactory.create(row.topic_id),
        title: DocumentTitle.create(row.title),
        updatedAt: new Date(row.updated_at),
        status: row.status,
      };
    } catch (error) {
      throw new RehydrationError(
        `Failed to rehydrate a document summary (id=${row.id})`,
        error,
      );
    }
  }

  /** The same, refusing a row an active-only read should never have seen. */
  function toActiveDocumentSummary(
    row: DocumentSummaryRow,
  ): ActiveDocumentSummary {
    const summary = toDocumentSummary(row);
    if (summary.status !== "active") {
      throw new SystemError(
        SystemErrorCode.DataIntegrityError,
        "An active read returned a document that is in the trash",
      );
    }
    // Re-stated rather than returned as-is: narrowing reaches the property,
    // not the object it was read from.
    return { ...summary, status: summary.status };
  }

  /**
   * One statement per chunk of ids, in `docs_topic_active_idx`'s range.
   *
   * `status = 'active'` is a literal so the statement reads the same as the
   * index's partial predicate; a bound value would leave the planner
   * scanning.
   *
   * The index gives the rows of the topics and not their order: `ORDER BY
   * updated_at DESC, id` is outside it, so what it found is sorted. That is
   * the whole of the claim the plan assertion in
   * `__tests__/documentRepository.integration.test.ts` pins.
   */
  function readActiveByTopics(
    topicIds: readonly TopicId[],
  ): readonly Versioned<ActiveDocument>[] {
    const results: Versioned<ActiveDocument>[] = [];
    for (const chunk of bindChunks(topicIds)) {
      const rows = sql
        .exec<DocumentRow>(
          `SELECT ${DOCUMENT_COLUMNS} FROM documents
           WHERE status = 'active' AND topic_id IN (${placeholders(chunk.length)})
           ORDER BY updated_at DESC, id`,
          ...chunk,
        )
        .toArray();
      for (const row of rows) results.push(toActiveDocument(row));
    }
    return results;
  }

  /** {@link readActiveByTopics}, reading summaries: same shape, no `body`. */
  function readActiveSummariesByTopics(
    topicIds: readonly TopicId[],
  ): readonly ActiveDocumentSummary[] {
    const results: ActiveDocumentSummary[] = [];
    for (const chunk of bindChunks(topicIds)) {
      const rows = sql
        .exec<DocumentSummaryRow>(
          `SELECT ${DOCUMENT_SUMMARY_COLUMNS} FROM documents
           WHERE status = 'active' AND topic_id IN (${placeholders(chunk.length)})
           ORDER BY updated_at DESC, id`,
          ...chunk,
        )
        .toArray();
      for (const row of rows) results.push(toActiveDocumentSummary(row));
    }
    return results;
  }

  function readLinkRows(rows: readonly SourceLinkRow[]): SourceLink[] {
    return rows.map((row) =>
      SourceLinkEntity.reconstruct({
        documentId: row.document_id,
        memoId: row.memo_id,
        createdAt: new Date(row.created_at),
      }),
    );
  }

  function readSourceLinksByDocuments(
    documentIds: readonly DocumentId[],
  ): readonly SourceLink[] {
    const links: SourceLink[] = [];
    for (const chunk of bindChunks(documentIds)) {
      const rows = sql
        .exec<SourceLinkRow>(
          `SELECT document_id, memo_id, created_at FROM source_links
           WHERE document_id IN (${placeholders(chunk.length)})
           ORDER BY document_id, memo_id`,
          ...chunk,
        )
        .toArray();
      links.push(...readLinkRows(rows));
    }
    return links;
  }

  function readSourceLinksByMemos(
    memoIds: readonly MemoId[],
  ): readonly SourceLink[] {
    const links: SourceLink[] = [];
    for (const chunk of bindChunks(memoIds)) {
      const rows = sql
        .exec<SourceLinkRow>(
          `SELECT document_id, memo_id, created_at FROM source_links
           WHERE memo_id IN (${placeholders(chunk.length)})
           ORDER BY memo_id, document_id`,
          ...chunk,
        )
        .toArray();
      links.push(...readLinkRows(rows));
    }
    return links;
  }

  function findActiveDocumentRow(id: string): DocumentRow | null {
    return (
      sql
        .exec<DocumentRow>(
          `SELECT ${DOCUMENT_COLUMNS} FROM documents WHERE id = ? AND status = 'active'`,
          id,
        )
        .toArray()[0] ?? null
    );
  }

  function projectDocument(
    row: DocumentRow,
    addedMemoIds: readonly string[],
  ): void {
    rebuildSearchEntry(sql, {
      type: "document",
      id: row.id,
      topicId: row.topic_id,
      title: row.title,
      body: row.body,
      timestamp: new Date(row.updated_at),
      sourceIds: [
        ...new Set([...currentSourceIds(sql, row.id), ...addedMemoIds]),
      ],
    });
  }

  /**
   * Remakes the entry of a memo that has just gained a source document.
   *
   * Nothing happens for a memo with no entry, which is what
   * `rebuildSearchEntry` answers `false` for: such a memo is in the trash
   * or already gone, and writing one would put it back into search results.
   */
  function projectMemo(memoId: string, addedDocumentIds: readonly string[]) {
    const memo = sql
      .exec<{ body: string; posted_at: number }>(
        "SELECT body, posted_at FROM memos WHERE id = ? AND status = 'active'",
        memoId,
      )
      .toArray()[0];
    if (memo === undefined) return;
    rebuildSearchEntry(sql, {
      type: "memo",
      id: memoId,
      body: memo.body,
      timestamp: new Date(memo.posted_at),
      // Carried forward rather than rebuilt: the documents this memo was
      // already a source of are not this write's business, and passing only
      // the new one would erase them.
      sourceIds: [
        ...new Set([...currentSourceIds(sql, memoId), ...addedDocumentIds]),
      ],
    });
  }

  return {
    /**
     * The document row and its search entry, in the transaction this runs
     * inside.
     *
     * The entry starts with no `source_ids`: a document being inserted has
     * no links yet — `source_links.document_id` references this very row —
     * so they arrive with {@link insertSourceLinks}, in the same
     * transaction.
     */
    insert: (document: ActiveDocument) =>
      mapDbError("Failed to insert the document", () => {
        sql.exec(
          `INSERT INTO documents (
             id, topic_id, title, body, latest_revision_number,
             status, trashed_at, purge_after, trashed_with,
             version, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, 'active', NULL, NULL, NULL, ?, ?, ?)`,
          document.id,
          document.topicId,
          document.title,
          document.body,
          document.latestRevision,
          document.version,
          document.createdAt.getTime(),
          document.updatedAt.getTime(),
        );
        upsertSearchEntry(sql, {
          type: "document",
          id: document.id,
          topicId: document.topicId,
          title: document.title,
          body: document.body,
          timestamp: document.updatedAt,
          sourceIds: [],
        });
      }),

    /**
     * Appends one revision.
     *
     * A `(document_id, revision_number)` collision is a `ConflictError` and
     * not a `DatabaseError`: the pair is what makes the history linear, and
     * two writers arriving at the same number is a race the caller can see
     * and retry out of — unlike the memo side, where the same constraint is
     * only ever reached through a number the aggregate just computed alone.
     *
     * It carries `OPTIMISTIC_LOCK_FAILURE` because the number comes from the
     * version the writer read: losing this constraint and losing the `save`
     * guard are the same event seen from the caller — a concurrent revision
     * won — and one code keeps both on one recovery path.
     */
    insertRevision: (revision: DocumentRevision) =>
      mapDbError("Failed to insert the document revision", () => {
        const actor = revision.actor;
        try {
          sql.exec(
            `INSERT INTO document_revisions (
               id, document_id, revision_number, title, body,
               actor_type, actor_connection_id, actor_client_name,
               change_reason, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            revision.id,
            revision.documentId,
            revision.revisionNumber,
            revision.title,
            revision.body,
            actor.kind === "user" ? "user" : "ai_client",
            actor.kind === "user" ? null : actor.connectionId,
            actor.kind === "user" ? null : actor.clientName,
            revision.changeReason,
            revision.createdAt.getTime(),
          );
        } catch (error) {
          if (!isRevisionNumberCollision(error)) throw error;
          throw new ConflictError(
            "OPTIMISTIC_LOCK_FAILURE",
            "Optimistic lock failure: the document was revised concurrently",
          );
        }
      }),

    /**
     * Registers the links, then fans the projection out over both sides.
     *
     * The composite primary key `(document_id, memo_id)` is what makes a
     * repeated pair impossible; nothing here de-duplicates, because
     * `Document.create` already did and a second copy of that rule could
     * only drift from it.
     */
    insertSourceLinks: (links: readonly SourceLink[]) =>
      mapDbError("Failed to insert the source links", () => {
        if (links.length === 0) return;

        for (let at = 0; at < links.length; at += LINKS_PER_STATEMENT) {
          const chunk = links.slice(at, at + LINKS_PER_STATEMENT);
          const bindings: SqlStorageValue[] = [];
          for (const link of chunk) {
            bindings.push(
              link.documentId,
              link.memoId,
              link.createdAt.getTime(),
            );
          }
          sql.exec(
            `INSERT INTO source_links (document_id, memo_id, created_at)
             VALUES ${chunk.map(() => "(?, ?, ?)").join(", ")}`,
            ...bindings,
          );
        }

        const memoIdsByDocument = new Map<string, string[]>();
        const documentIdsByMemo = new Map<string, string[]>();
        for (const link of links) {
          const memos = memoIdsByDocument.get(link.documentId) ?? [];
          memos.push(link.memoId);
          memoIdsByDocument.set(link.documentId, memos);
          const documents = documentIdsByMemo.get(link.memoId) ?? [];
          documents.push(link.documentId);
          documentIdsByMemo.set(link.memoId, documents);
        }

        for (const [documentId, memoIds] of memoIdsByDocument) {
          // A document that is not active carries no entry: it is in the
          // trash or already gone, and remaking one would put it back into
          // search results.
          const row = findActiveDocumentRow(documentId);
          if (row === null) continue;
          projectDocument(row, memoIds);
        }
        for (const [memoId, documentIds] of documentIdsByMemo) {
          projectMemo(memoId, documentIds);
        }
      }),

    findById: (id: DocumentId): Versioned<ActiveDocument> | null =>
      mapDbError("Failed to read the document", () => {
        const row = findActiveDocumentRow(id);
        return row === null ? null : toActiveDocument(row);
      }),

    findByIdIncludingTrashed: (id: DocumentId): Versioned<Document> | null =>
      mapDbError("Failed to read the document", () => {
        const row = sql
          .exec<DocumentRow>(
            `SELECT ${DOCUMENT_COLUMNS} FROM documents WHERE id = ?`,
            id,
          )
          .toArray()[0];
        if (row === undefined) return null;
        return {
          entity: toDocument(row),
          expectedVersion: row.version as ExpectedVersion<Document>,
        };
      }),

    /**
     * Several document summaries in any state, in one statement per chunk
     * of ids. Ids that are not there are simply absent, which is what a
     * hard-deleted document looks like.
     */
    listSummariesByIdsIncludingTrashed: (
      ids: readonly DocumentId[],
    ): readonly DocumentSummary[] =>
      mapDbError("Failed to read the documents", () => {
        const summaries: DocumentSummary[] = [];
        for (const chunk of bindChunks(ids)) {
          const rows = sql
            .exec<DocumentSummaryRow>(
              `SELECT ${DOCUMENT_SUMMARY_COLUMNS} FROM documents
               WHERE id IN (${placeholders(chunk.length)})`,
              ...chunk,
            )
            .toArray();
          for (const row of rows) summaries.push(toDocumentSummary(row));
        }
        return summaries;
      }),

    listActiveByTopic: (topicId) =>
      mapDbError("Failed to read the documents of the topic", () =>
        readActiveByTopics([topicId]),
      ),

    listActiveSummariesByTopic: (topicId) =>
      mapDbError("Failed to read the documents of the topic", () =>
        readActiveSummariesByTopics([topicId]),
      ),

    listActiveSummariesByTopics: (topicIds) =>
      mapDbError("Failed to read the documents of the topics", () =>
        readActiveSummariesByTopics(topicIds),
      ),

    /** One document's links, read along the primary key's leading column. */
    listSourceLinksByDocument: (
      documentId: DocumentId,
    ): readonly SourceLink[] =>
      mapDbError("Failed to read the source links", () =>
        readSourceLinksByDocuments([documentId]),
      ),

    /**
     * The links of many documents at once, read forwards along the
     * `(document_id, memo_id)` primary key.
     */
    listSourceLinksByDocuments: (
      documentIds: readonly DocumentId[],
    ): readonly SourceLink[] =>
      mapDbError("Failed to read the source links", () =>
        readSourceLinksByDocuments(documentIds),
      ),

    /** The reverse direction, which rides `source_links_memo_idx`. */
    listSourceLinksByMemo: (memoId: MemoId): readonly SourceLink[] =>
      mapDbError("Failed to read the source links", () =>
        readSourceLinksByMemos([memoId]),
      ),

    listSourceLinksByMemos: (
      memoIds: readonly MemoId[],
    ): readonly SourceLink[] =>
      mapDbError("Failed to read the source links", () =>
        readSourceLinksByMemos(memoIds),
      ),
  };
}

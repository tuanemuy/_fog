import { SystemError, SystemErrorCode } from "@repo/core/application/errors";
import type {
  ExpectedVersion,
  Versioned,
} from "@repo/core/domain/common/transactionalRepository";
import { isRehydrationError } from "@repo/core/domain/error";
import type { UserId } from "@repo/core/domain/identity/valueObject";
import type {
  ActiveDocument,
  Document,
  SourceLink,
} from "@repo/core/domain/knowledge/entity";
import {
  Document as DocumentEntity,
  SourceLink as SourceLinkEntity,
} from "@repo/core/domain/knowledge/entity";
import type { DocumentRepository } from "@repo/core/domain/knowledge/ports/documentRepository";
import type {
  DocumentId,
  TopicId,
} from "@repo/core/domain/knowledge/valueObject";
import { isCodedError } from "@repo/core/lib/error";
import { readSelfLocator } from "../migrationGate";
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

type SourceLinkRow = Readonly<{
  document_id: string;
  memo_id: string;
  created_at: number;
}>;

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
 * `documents` + `source_links`, read side.
 *
 * **Limit: every document comes back whole, `body` included.** The port
 * returns `ActiveDocument`, and a document is not a document without its
 * body, so a topic listing that only prints titles still reads and
 * re-validates up to a megabyte per row. Narrowing that would mean a
 * projection type of its own, which the slice that writes documents is
 * better placed to shape.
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

  return {
    listActiveByTopic: (topicId) =>
      mapDbError("Failed to read the documents of the topic", () =>
        readActiveByTopics([topicId]),
      ),

    listActiveByTopics: (topicIds) =>
      mapDbError("Failed to read the documents of the topics", () =>
        readActiveByTopics(topicIds),
      ),

    /**
     * The links of many documents at once, read forwards along the
     * `(document_id, memo_id)` primary key.
     */
    listSourceLinksByDocuments: (
      documentIds: readonly DocumentId[],
    ): readonly SourceLink[] =>
      mapDbError("Failed to read the source links", () => {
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
          for (const row of rows) {
            links.push(
              SourceLinkEntity.reconstruct({
                documentId: row.document_id,
                memoId: row.memo_id,
                createdAt: new Date(row.created_at),
              }),
            );
          }
        }
        return links;
      }),
  };
}

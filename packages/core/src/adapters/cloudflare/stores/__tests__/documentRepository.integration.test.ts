import { runInDurableObject } from "cloudflare:test";
import { isConflictError, isSystemError } from "@repo/core/application/errors";
import { Actor, UserId } from "@repo/core/domain/identity/valueObject";
import { Document as DocumentEntity } from "@repo/core/domain/knowledge/entity";
import type { DocumentRepository } from "@repo/core/domain/knowledge/ports/documentRepository";
import {
  DocumentId,
  DocumentRevisionId,
  TopicId,
} from "@repo/core/domain/knowledge/valueObject";
import { Memo as MemoEntity } from "@repo/core/domain/memo/entity";
import { MemoId } from "@repo/core/domain/memo/valueObject";
import { describe, expect, it } from "vitest";
import { initialiseUserData, nextUserId } from "../../__tests__/helpers";
import { createDocumentRepository } from "../documentRepository";
import { createMemoRepository } from "../memoRepository";

const NOW = new Date("2026-07-10T09:00:00.000Z");

/**
 * A `SqlStorage` that records the statements issued through it.
 *
 * **This is how the bulk reads are held to being bulk.** What has to hold
 * is that the number of statements does not grow with the number of ids,
 * and no assertion about the *rows* can see that: turning one `IN (…)` back
 * into a loop of single-id reads returns exactly the same documents.
 */
function countingSql(sql: SqlStorage): {
  sql: SqlStorage;
  statements: string[];
} {
  const statements: string[] = [];
  const proxy = {
    exec: <T extends Record<string, SqlStorageValue>>(
      query: string,
      ...bindings: SqlStorageValue[]
    ) => {
      statements.push(query);
      return sql.exec<T>(query, ...bindings);
    },
  } as unknown as SqlStorage;
  return { sql: proxy, statements };
}

const against = (statements: readonly string[], table: string): number =>
  statements.filter((statement) => statement.includes(`FROM ${table}`)).length;

type Fixture = Readonly<{
  storage: DurableObjectStorage;
  repository: DocumentRepository;
  statements: string[];
}>;

async function withUserData(
  fn: (fixture: Fixture) => void | Promise<void>,
): Promise<void> {
  const stub = await initialiseUserData(nextUserId());
  await runInDurableObject(stub, async (_instance, state) => {
    const counting = countingSql(state.storage.sql);
    await fn({
      storage: state.storage,
      repository: createDocumentRepository(counting.sql),
      statements: counting.statements,
    });
  });
}

/**
 * Writes a document row directly.
 *
 * The write path insists on a live topic and on every cited memo being
 * there; these suites want the stored state alone, so they place it rather
 * than arrange for it.
 */
function insertDocument(
  storage: DurableObjectStorage,
  document: Readonly<{
    id: string;
    topicId: string;
    title?: string;
    status?: "active" | "trashed";
    updatedAt?: number;
  }>,
): void {
  const status = document.status ?? "active";
  const trashed = status === "trashed";
  storage.sql.exec(
    `INSERT INTO documents (
       id, topic_id, title, body, latest_revision_number, status,
       trashed_at, purge_after, trashed_with, version, created_at, updated_at
     ) VALUES (?, ?, ?, '', 1, ?, ?, ?, NULL, 0, ?, ?)`,
    document.id,
    document.topicId,
    document.title ?? `題 ${document.id}`,
    status,
    trashed ? NOW.getTime() : null,
    trashed ? NOW.getTime() + 86_400_000 : null,
    NOW.getTime(),
    document.updatedAt ?? NOW.getTime(),
  );
}

function insertMemo(storage: DurableObjectStorage, id: string): void {
  storage.sql.exec(
    `INSERT INTO memos (id, body, latest_revision_number, posted_at, status, trashed_at, purge_after, version, updated_at)
     VALUES (?, '本文', 1, ?, 'active', NULL, NULL, 0, ?)`,
    id,
    NOW.getTime(),
    NOW.getTime(),
  );
}

function insertSourceLink(
  storage: DurableObjectStorage,
  documentId: string,
  memoId: string,
): void {
  storage.sql.exec(
    "INSERT INTO source_links (document_id, memo_id, created_at) VALUES (?, ?, ?)",
    documentId,
    memoId,
    NOW.getTime(),
  );
}

describe("DocumentRepository.listActiveByTopic", () => {
  it("returns the active documents of the topic with their OCC tokens", async () => {
    await withUserData(({ storage, repository }) => {
      insertDocument(storage, { id: "doc-1", topicId: "topic-1" });
      insertDocument(storage, { id: "doc-2", topicId: "topic-2" });

      const documents = repository.listActiveByTopic(TopicId.create("topic-1"));
      expect(documents.map((document) => document.entity.id)).toEqual([
        "doc-1",
      ]);
      expect(documents[0]?.expectedVersion).toBe(0);
    });
  });

  // TC-listTopics-007 / TC-getTopic-009. A document in the trash is not
  // under its topic any more as far as these screens are concerned.
  it("drops the trashed ones", async () => {
    await withUserData(({ storage, repository }) => {
      insertDocument(storage, { id: "doc-1", topicId: "topic-1" });
      insertDocument(storage, {
        id: "doc-2",
        topicId: "topic-1",
        status: "trashed",
      });

      expect(
        repository
          .listActiveByTopic(TopicId.create("topic-1"))
          .map((document) => document.entity.id),
      ).toEqual(["doc-1"]);
    });
  });

  it("answers with an empty list for a topic that holds nothing", async () => {
    await withUserData(({ repository }) => {
      expect(repository.listActiveByTopic(TopicId.create("topic-1"))).toEqual(
        [],
      );
    });
  });
});

describe("DocumentRepository.listActiveSummariesByTopic", () => {
  it("answers with the summary's fields and nothing else", async () => {
    await withUserData(({ storage, repository }) => {
      insertDocument(storage, { id: "doc-1", topicId: "topic-1" });

      const summaries = repository.listActiveSummariesByTopic(
        TopicId.create("topic-1"),
      );
      expect(summaries).toHaveLength(1);
      const summary = summaries[0];
      if (summary === undefined) throw new Error("expected a summary");
      expect(Object.keys(summary).sort()).toEqual([
        "id",
        "status",
        "title",
        "topicId",
        "updatedAt",
      ]);
      expect(summary.id).toBe("doc-1");
      expect(summary.topicId).toBe("topic-1");
      expect(summary.title).toBe("題 doc-1");
      expect(summary.status).toBe("active");
      expect(summary.updatedAt.getTime()).toBe(NOW.getTime());
    });
  });

  // TC-getTopic-009: a document in the trash is not under its topic any
  // more as far as this screen is concerned.
  it("drops the trashed ones", async () => {
    await withUserData(({ storage, repository }) => {
      insertDocument(storage, { id: "doc-1", topicId: "topic-1" });
      insertDocument(storage, {
        id: "doc-2",
        topicId: "topic-1",
        status: "trashed",
      });

      expect(
        repository
          .listActiveSummariesByTopic(TopicId.create("topic-1"))
          .map((document) => document.id),
      ).toEqual(["doc-1"]);
    });
  });

  it("orders by updatedAt descending and breaks ties on the id", async () => {
    await withUserData(({ storage, repository }) => {
      insertDocument(storage, {
        id: "doc-b",
        topicId: "topic-1",
        updatedAt: NOW.getTime(),
      });
      insertDocument(storage, {
        id: "doc-a",
        topicId: "topic-1",
        updatedAt: NOW.getTime(),
      });
      insertDocument(storage, {
        id: "doc-c",
        topicId: "topic-1",
        updatedAt: NOW.getTime() + 1_000,
      });

      expect(
        repository
          .listActiveSummariesByTopic(TopicId.create("topic-1"))
          .map((document) => document.id),
      ).toEqual(["doc-c", "doc-a", "doc-b"]);
    });
  });

  it("answers with an empty list for a topic that holds nothing", async () => {
    await withUserData(({ repository }) => {
      expect(
        repository.listActiveSummariesByTopic(TopicId.create("topic-1")),
      ).toEqual([]);
    });
  });

  // AC-5. The columns are the point of the projection and no assertion
  // about the rows can see them: selecting `body` alongside them would
  // return exactly the same summaries.
  it("never names `body` in the statement it issues", async () => {
    await withUserData(({ storage, repository, statements }) => {
      insertDocument(storage, { id: "doc-1", topicId: "topic-1" });
      statements.length = 0;

      repository.listActiveSummariesByTopic(TopicId.create("topic-1"));
      expect(statements).toHaveLength(1);
      expect(statements.join("\n")).not.toContain("body");
    });
  });
});

describe("DocumentRepository.listActiveSummariesByTopics", () => {
  // TC-listTopics-008. Ten topics, one statement — the detection point is
  // the count, not the rows: a loop over `listActiveSummariesByTopic`
  // returns the same documents and would pass every other assertion here.
  it("reads the documents of many topics in one statement", async () => {
    await withUserData(({ storage, repository, statements }) => {
      const topicIds = Array.from({ length: 10 }, (_, index) =>
        TopicId.create(`topic-${index}`),
      );
      for (const [index] of topicIds.entries()) {
        insertDocument(storage, {
          id: `doc-${index}`,
          topicId: `topic-${index}`,
        });
      }
      statements.length = 0;

      const documents = repository.listActiveSummariesByTopics(topicIds);
      expect(documents).toHaveLength(10);
      expect(against(statements, "documents")).toBe(1);
    });
  });

  // CLAUDE.md「Storage limits」: 100 bind parameters per statement. The
  // chunking is what keeps a large read from failing outright, and the
  // count grows with `ids / 100` rather than with `ids`.
  it("splits past the 100-parameter ceiling and still reads everything", async () => {
    await withUserData(({ storage, repository, statements }) => {
      const topicIds = Array.from({ length: 150 }, (_, index) =>
        TopicId.create(`topic-${index}`),
      );
      for (const [index] of topicIds.entries()) {
        insertDocument(storage, {
          id: `doc-${index}`,
          topicId: `topic-${index}`,
        });
      }
      statements.length = 0;

      const documents = repository.listActiveSummariesByTopics(topicIds);
      expect(documents).toHaveLength(150);
      expect(against(statements, "documents")).toBe(2);
    });
  });

  it("issues no statement at all for an empty list of topics", async () => {
    await withUserData(({ repository, statements }) => {
      statements.length = 0;
      expect(repository.listActiveSummariesByTopics([])).toEqual([]);
      expect(against(statements, "documents")).toBe(0);
    });
  });

  it("groups by topic through the `topicId` each document carries", async () => {
    await withUserData(({ storage, repository }) => {
      insertDocument(storage, { id: "doc-1", topicId: "topic-1" });
      insertDocument(storage, { id: "doc-2", topicId: "topic-2" });

      const byTopic = repository
        .listActiveSummariesByTopics([
          TopicId.create("topic-1"),
          TopicId.create("topic-2"),
        ])
        .map((document) => [document.id, document.topicId]);
      expect(byTopic).toEqual(
        expect.arrayContaining([
          ["doc-1", "topic-1"],
          ["doc-2", "topic-2"],
        ]),
      );
    });
  });
});

describe("DocumentRepository.listSourceLinksByDocuments", () => {
  // TC-getTopic-008. Ten documents, one statement.
  it("reads the links of many documents in one statement", async () => {
    await withUserData(({ storage, repository, statements }) => {
      const documentIds = Array.from({ length: 10 }, (_, index) =>
        DocumentId.create(`doc-${index}`),
      );
      for (const [index] of documentIds.entries()) {
        insertDocument(storage, {
          id: `doc-${index}`,
          topicId: "topic-1",
        });
        insertMemo(storage, `memo-${index}`);
        insertSourceLink(storage, `doc-${index}`, `memo-${index}`);
      }
      statements.length = 0;

      const links = repository.listSourceLinksByDocuments(documentIds);
      expect(links).toHaveLength(10);
      expect(against(statements, "source_links")).toBe(1);
    });
  });

  it("splits past the 100-parameter ceiling", async () => {
    await withUserData(({ storage, repository, statements }) => {
      const documentIds = Array.from({ length: 120 }, (_, index) =>
        DocumentId.create(`doc-${index}`),
      );
      insertMemo(storage, "memo-1");
      for (const [index] of documentIds.entries()) {
        insertDocument(storage, { id: `doc-${index}`, topicId: "topic-1" });
        insertSourceLink(storage, `doc-${index}`, "memo-1");
      }
      statements.length = 0;

      expect(repository.listSourceLinksByDocuments(documentIds)).toHaveLength(
        120,
      );
      expect(against(statements, "source_links")).toBe(2);
    });
  });

  it("carries the pair and the moment the link was made", async () => {
    await withUserData(({ storage, repository }) => {
      insertDocument(storage, { id: "doc-1", topicId: "topic-1" });
      insertMemo(storage, "memo-1");
      insertSourceLink(storage, "doc-1", "memo-1");

      expect(
        repository.listSourceLinksByDocuments([DocumentId.create("doc-1")]),
      ).toEqual([
        {
          documentId: DocumentId.create("doc-1"),
          memoId: MemoId.create("memo-1"),
          createdAt: NOW,
        },
      ]);
    });
  });

  it("issues no statement at all for an empty list of documents", async () => {
    await withUserData(({ repository, statements }) => {
      statements.length = 0;
      expect(repository.listSourceLinksByDocuments([])).toEqual([]);
      expect(against(statements, "source_links")).toBe(0);
    });
  });
});

describe("DocumentRepository error translation", () => {
  it("translates a driver failure into SystemError(DatabaseError)", async () => {
    await withUserData(({ storage, repository }) => {
      storage.sql.exec("ALTER TABLE documents RENAME TO documents_hidden");
      let raised: unknown = null;
      try {
        repository.listActiveByTopic(TopicId.create("topic-1"));
      } catch (error) {
        raised = error;
      }
      expect(isSystemError(raised)).toBe(true);
      if (!isSystemError(raised)) throw new Error("unreachable");
      expect(raised.code).toBe("DATABASE_ERROR");
    });
  });

  // A stored row that cannot be rebuilt is an integrity fault and not a
  // driver one: the two share `kind: "system"` but route differently.
  it("translates an unrebuildable row into SystemError(DataIntegrityError)", async () => {
    await withUserData(({ storage, repository }) => {
      insertDocument(storage, { id: "doc-1", topicId: "topic-1" });
      storage.sql.exec("UPDATE documents SET title = '' WHERE id = 'doc-1'");

      let raised: unknown = null;
      try {
        repository.listActiveByTopic(TopicId.create("topic-1"));
      } catch (error) {
        raised = error;
      }
      expect(isSystemError(raised)).toBe(true);
      if (!isSystemError(raised)) throw new Error("unreachable");
      expect(raised.code).toBe("DATA_INTEGRITY_ERROR");
    });
  });

  // The same verdict on the projection read, which reaches it by a
  // different route: `toDocumentSummary` rebuilds the columns itself
  // instead of going through `Document.reconstruct`, so without its own
  // wrapping `DocumentTitle.create`'s `BusinessRuleError` would pass
  // `mapDbError`'s `isCodedError` check untouched and the kind would
  // quietly change from an integrity fault to an invariant violation.
  it("translates an unrebuildable row read as a summary into SystemError(DataIntegrityError)", async () => {
    await withUserData(({ storage, repository }) => {
      insertDocument(storage, { id: "doc-1", topicId: "topic-1" });
      storage.sql.exec("UPDATE documents SET title = '' WHERE id = 'doc-1'");

      let raised: unknown = null;
      try {
        repository.listActiveSummariesByTopic(TopicId.create("topic-1"));
      } catch (error) {
        raised = error;
      }
      expect(isSystemError(raised)).toBe(true);
      if (!isSystemError(raised)) throw new Error("unreachable");
      expect(raised.code).toBe("DATA_INTEGRITY_ERROR");
    });
  });
});

// The bulk reads say which index they resolve from, and the rows cannot
// show it: a full scan returns exactly the same documents and links.
//
// The statement is taken from `statements`, so it is the one this module
// issued; only the bound ids are supplied again, because workerd checks
// the bind count even for `EXPLAIN QUERY PLAN`.
//
// Limits: measured on a DO holding one row and no `sqlite_stat1`, so the
// plan under gathered statistics is unmeasured, and the plan is SQLite's
// and therefore depends on the version workerd bundles. Neither read is
// claimed to avoid a sort — `ORDER BY updated_at DESC, id` is outside
// `docs_topic_active_idx`, so the documents read sorts what it found.
describe("the bulk reads resolve from their declared index", () => {
  const planOf = (
    storage: DurableObjectStorage,
    statement: string,
    bindings: readonly SqlStorageValue[],
  ): string =>
    storage.sql
      .exec<{ detail: string }>(`EXPLAIN QUERY PLAN ${statement}`, ...bindings)
      .toArray()
      .map((row) => row.detail)
      .join("\n");

  it("reads a topic's documents through docs_topic_active_idx", async () => {
    await withUserData(({ storage, repository, statements }) => {
      insertDocument(storage, { id: "doc-1", topicId: "topic-1" });
      statements.length = 0;

      repository.listActiveByTopic(TopicId.create("topic-1"));
      const statement = statements[0];
      if (statement === undefined) throw new Error("expected a statement");

      const plan = planOf(storage, statement, ["topic-1"]);
      expect(plan).toContain("docs_topic_active_idx");
      expect(plan).toContain("SEARCH");
    });
  });

  // The projection has the same predicate and the same `ORDER BY`, so it
  // resolves from the same index; narrowing the column list is not supposed
  // to move the plan.
  it("reads a topic's document summaries through the same index", async () => {
    await withUserData(({ storage, repository, statements }) => {
      insertDocument(storage, { id: "doc-1", topicId: "topic-1" });
      statements.length = 0;

      repository.listActiveSummariesByTopic(TopicId.create("topic-1"));
      const statement = statements[0];
      if (statement === undefined) throw new Error("expected a statement");

      const plan = planOf(storage, statement, ["topic-1"]);
      expect(plan).toContain("docs_topic_active_idx");
      expect(plan).toContain("SEARCH");
    });
  });

  it("reads the source links forwards along their primary key", async () => {
    await withUserData(({ storage, repository, statements }) => {
      insertDocument(storage, { id: "doc-1", topicId: "topic-1" });
      insertMemo(storage, "memo-1");
      insertSourceLink(storage, "doc-1", "memo-1");
      statements.length = 0;

      repository.listSourceLinksByDocuments([DocumentId.create("doc-1")]);
      const statement = statements[0];
      if (statement === undefined) throw new Error("expected a statement");

      const plan = planOf(storage, statement, ["doc-1"]);
      expect(plan).toContain("SEARCH");
      expect(plan).not.toContain("SCAN");
      expect(plan).not.toContain("TEMP B-TREE");
    });
  });
});

const USER = UserId.create("user-1");

function newDocument(
  overrides: Partial<{
    id: string;
    revisionId: string;
    topicId: string;
    title: string;
    body: string;
    sourceMemoIds: readonly string[];
  }> = {},
) {
  return DocumentEntity.create(
    {
      id: overrides.id ?? "doc-1",
      revisionId: overrides.revisionId ?? "rev-1",
      userId: USER,
      topicId: TopicId.create(overrides.topicId ?? "topic-1"),
      title: overrides.title ?? "サイト構成の方針",
      body: overrides.body ?? "トップは制作の姿勢を見せる",
      actor: Actor.user(USER),
      changeReason: "初稿",
      sourceMemoIds: (overrides.sourceMemoIds ?? []).map((id) =>
        MemoId.create(id),
      ),
    },
    NOW,
  );
}

/** Writes a memo the way the memo repository does — row **and** entry. */
function seedIndexedMemo(storage: DurableObjectStorage, id: string): void {
  createMemoRepository(storage.sql).insert(
    MemoEntity.create(
      { id, userId: USER, body: `本文 ${id}`, actor: Actor.user(USER) },
      NOW,
    ).memo,
  );
}

/**
 * What the index answers for a term, resolved back through the content
 * table by rowid — the only way a mis-written projection shows up, since
 * neither a type nor an exception catches one.
 */
function hits(storage: DurableObjectStorage, term: string): string[] {
  return storage.sql
    .exec<{ id: string }>(
      `SELECT e.id AS id FROM search_fts f
       JOIN search_entries e ON e.rowid = f.rowid
       WHERE search_fts MATCH ?
       ORDER BY e.id`,
      `"${term.replace(/"/g, '""')}"`,
    )
    .toArray()
    .map((row) => row.id);
}

function sourceIdsOf(storage: DurableObjectStorage, id: string): string[] {
  const row = storage.sql
    .exec<{ source_ids: string }>(
      "SELECT source_ids FROM search_entries WHERE id = ?",
      id,
    )
    .toArray()[0];
  return row === undefined ? [] : JSON.parse(row.source_ids);
}

describe("DocumentRepository.insert", () => {
  it("writes the row at version 0 with its first revision number", async () => {
    await withUserData(({ repository }) => {
      const { document } = newDocument();
      repository.insert(document);

      const found = repository.findById(DocumentId.create("doc-1"));
      expect(found?.entity.title).toBe("サイト構成の方針");
      expect(found?.entity.body).toBe("トップは制作の姿勢を見せる");
      expect(found?.entity.latestRevision).toBe(1);
      expect(found?.expectedVersion).toBe(0);
    });
  });

  // AC-7. Written in the same transaction as the row, so a document that
  // exists is a document that can be found — the failure mode this guards
  // is silent: no exception, just an index that never matches.
  it("makes the document findable by a word of its body and title", async () => {
    await withUserData(({ storage, repository }) => {
      repository.insert(newDocument().document);

      expect(hits(storage, "トップは制作の姿勢を見せる")).toEqual(["doc-1"]);
      expect(hits(storage, "サイト構成の方針")).toEqual(["doc-1"]);
      expect(hits(storage, "存在しない語")).toEqual([]);
    });
  });
});

describe("DocumentRepository.insertRevision", () => {
  it("stores the whole snapshot with its author and its reason", async () => {
    await withUserData(({ storage, repository }) => {
      const { document, revision } = newDocument();
      repository.insert(document);
      repository.insertRevision(revision);

      const row = storage.sql
        .exec<{
          id: string;
          revision_number: number;
          title: string;
          body: string;
          actor_type: string;
          change_reason: string;
        }>(
          "SELECT id, revision_number, title, body, actor_type, change_reason FROM document_revisions WHERE document_id = 'doc-1'",
        )
        .toArray();
      expect(row).toEqual([
        {
          id: "rev-1",
          revision_number: 1,
          title: "サイト構成の方針",
          body: "トップは制作の姿勢を見せる",
          actor_type: "user",
          change_reason: "初稿",
        },
      ]);
    });
  });

  // `(document_id, revision_number)` is what makes history linear, and two
  // writers arriving at the same number is a race the caller can retry out
  // of — unlike the revision id's own key, which is freshly minted.
  it("translates a repeated revision number into ConflictError(OPTIMISTIC_LOCK_FAILURE)", async () => {
    await withUserData(({ repository }) => {
      const first = newDocument();
      repository.insert(first.document);
      repository.insertRevision(first.revision);

      let raised: unknown = null;
      try {
        repository.insertRevision({
          ...first.revision,
          id: DocumentRevisionId.create("rev-2"),
        });
      } catch (error) {
        raised = error;
      }
      expect(isConflictError(raised)).toBe(true);
      if (!isConflictError(raised)) throw new Error("unreachable");
      expect(raised.code).toBe("OPTIMISTIC_LOCK_FAILURE");
    });
  });
});

describe("DocumentRepository.insertSourceLinks", () => {
  // AC-7 / TC-createDocument-001: both sides of the link are re-projected
  // in the transaction that writes it.
  it("puts the memo ids on the document's entry and the document id on each memo's", async () => {
    await withUserData(({ storage, repository }) => {
      seedIndexedMemo(storage, "memo-1");
      seedIndexedMemo(storage, "memo-2");
      const { document, sourceLinks } = newDocument({
        sourceMemoIds: ["memo-1", "memo-2"],
      });
      repository.insert(document);
      repository.insertSourceLinks(sourceLinks);

      expect(sourceIdsOf(storage, "doc-1").sort()).toEqual([
        "memo-1",
        "memo-2",
      ]);
      expect(sourceIdsOf(storage, "memo-1")).toEqual(["doc-1"]);
      expect(sourceIdsOf(storage, "memo-2")).toEqual(["doc-1"]);
    });
  });

  // The memo's entry is remade, not replaced: a memo already cited by
  // another document keeps that citation.
  it("keeps the documents a memo was already a source of", async () => {
    await withUserData(({ storage, repository }) => {
      seedIndexedMemo(storage, "memo-1");
      const first = newDocument({
        id: "doc-1",
        revisionId: "rev-1",
        sourceMemoIds: ["memo-1"],
      });
      repository.insert(first.document);
      repository.insertSourceLinks(first.sourceLinks);

      const second = newDocument({
        id: "doc-2",
        revisionId: "rev-2",
        sourceMemoIds: ["memo-1"],
      });
      repository.insert(second.document);
      repository.insertSourceLinks(second.sourceLinks);

      expect(sourceIdsOf(storage, "memo-1").sort()).toEqual(["doc-1", "doc-2"]);
    });
  });

  // The document keeps its own terms after the fan-out remade its entry.
  it("leaves the document findable by its body afterwards", async () => {
    await withUserData(({ storage, repository }) => {
      seedIndexedMemo(storage, "memo-1");
      const { document, sourceLinks } = newDocument({
        sourceMemoIds: ["memo-1"],
      });
      repository.insert(document);
      repository.insertSourceLinks(sourceLinks);

      expect(hits(storage, "トップは制作の姿勢を見せる")).toEqual(["doc-1"]);
    });
  });

  it("writes nothing and asks nothing for an empty list", async () => {
    await withUserData(({ repository, statements }) => {
      statements.length = 0;
      repository.insertSourceLinks([]);
      expect(statements).toEqual([]);
    });
  });

  // CLAUDE.md「Storage limits」: three bound values per row against the
  // 100-parameter ceiling, so 33 rows is the largest run that fits.
  it("splits past the bind ceiling and still writes every link", async () => {
    await withUserData(({ storage, repository }) => {
      const memoIds = Array.from({ length: 70 }, (_, index) => `memo-${index}`);
      for (const memoId of memoIds) seedIndexedMemo(storage, memoId);
      const { document, sourceLinks } = newDocument({
        sourceMemoIds: memoIds,
      });
      repository.insert(document);
      repository.insertSourceLinks(sourceLinks);

      expect(
        repository.listSourceLinksByDocument(DocumentId.create("doc-1")),
      ).toHaveLength(70);
      expect(sourceIdsOf(storage, "doc-1")).toHaveLength(70);
    });
  });

  it("translates a driver failure into SystemError(DatabaseError)", async () => {
    await withUserData(({ storage, repository }) => {
      const { document, sourceLinks } = newDocument({
        sourceMemoIds: ["memo-1"],
      });
      seedIndexedMemo(storage, "memo-1");
      repository.insert(document);
      storage.sql.exec(
        "ALTER TABLE source_links RENAME TO source_links_hidden",
      );

      let raised: unknown = null;
      try {
        repository.insertSourceLinks(sourceLinks);
      } catch (error) {
        raised = error;
      }
      expect(isSystemError(raised)).toBe(true);
      if (!isSystemError(raised)) throw new Error("unreachable");
      expect(raised.code).toBe("DATABASE_ERROR");
    });
  });
});

describe("DocumentRepository single-document reads", () => {
  it("answers null from findById for a document in the trash", async () => {
    await withUserData(({ storage, repository }) => {
      insertDocument(storage, {
        id: "doc-1",
        topicId: "topic-1",
        status: "trashed",
      });
      expect(repository.findById(DocumentId.create("doc-1"))).toBeNull();
      expect(
        repository.findByIdIncludingTrashed(DocumentId.create("doc-1"))?.entity
          .status,
      ).toBe("trashed");
    });
  });

  it("answers null for an id that is not there", async () => {
    await withUserData(({ repository }) => {
      expect(repository.findById(DocumentId.create("doc-gone"))).toBeNull();
      expect(
        repository.findByIdIncludingTrashed(DocumentId.create("doc-gone")),
      ).toBeNull();
    });
  });
});

describe("DocumentRepository.listSummariesByIdsIncludingTrashed", () => {
  it("returns both states and drops the ids that are not there", async () => {
    await withUserData(({ storage, repository }) => {
      insertDocument(storage, { id: "doc-1", topicId: "topic-1" });
      insertDocument(storage, {
        id: "doc-2",
        topicId: "topic-1",
        status: "trashed",
      });

      const documents = repository.listSummariesByIdsIncludingTrashed([
        DocumentId.create("doc-1"),
        DocumentId.create("doc-2"),
        DocumentId.create("doc-gone"),
      ]);
      expect(
        documents.map((document) => [document.id, document.status]).sort(),
      ).toEqual([
        ["doc-1", "active"],
        ["doc-2", "trashed"],
      ]);
    });
  });

  it("reads many ids in one statement and splits past the ceiling", async () => {
    await withUserData(({ storage, repository, statements }) => {
      const ids = Array.from({ length: 120 }, (_, index) => `doc-${index}`);
      for (const id of ids) insertDocument(storage, { id, topicId: "topic-1" });
      statements.length = 0;

      expect(
        repository.listSummariesByIdsIncludingTrashed(
          ids.map((id) => DocumentId.create(id)),
        ),
      ).toHaveLength(120);
      expect(against(statements, "documents")).toBe(2);
    });
  });

  // AC-5, on the read a timeline page draws its source trail from.
  it("never names `body` in the statement it issues", async () => {
    await withUserData(({ storage, repository, statements }) => {
      insertDocument(storage, { id: "doc-1", topicId: "topic-1" });
      statements.length = 0;

      repository.listSummariesByIdsIncludingTrashed([
        DocumentId.create("doc-1"),
      ]);
      expect(statements).toHaveLength(1);
      expect(statements.join("\n")).not.toContain("body");
    });
  });
});

/**
 * Where the literal set behind `DocumentSummary["status"]` is settled.
 *
 * The adapter rebuilds `status` from a string and refuses anything outside
 * `"active" | "trashed"`, but that guard cannot be exercised from a test:
 * the `CHECK` on the column refuses to store an unknown value in the first
 * place, and workerd's `SqlStorage` offers no way past it. What is left to
 * pin is the other direction — the schema is the authority, so a literal
 * added there without the projection type following is what this catches.
 */
describe("the status literals the projection reads", () => {
  it("are the ones the schema constrains the column to", async () => {
    await withUserData(({ storage }) => {
      const ddl = storage.sql
        .exec<{ sql: string }>(
          "SELECT sql FROM sqlite_master WHERE name = 'documents'",
        )
        .toArray()[0]?.sql;
      if (ddl === undefined) throw new Error("expected the documents DDL");
      expect(ddl).toContain("status IN ('active','trashed')");
    });
  });
});

describe("DocumentRepository memo-side link reads", () => {
  it("reads one memo's inbound links", async () => {
    await withUserData(({ storage, repository }) => {
      insertDocument(storage, { id: "doc-1", topicId: "topic-1" });
      insertDocument(storage, { id: "doc-2", topicId: "topic-1" });
      insertMemo(storage, "memo-1");
      insertMemo(storage, "memo-2");
      insertSourceLink(storage, "doc-1", "memo-1");
      insertSourceLink(storage, "doc-2", "memo-1");
      insertSourceLink(storage, "doc-1", "memo-2");

      expect(
        repository
          .listSourceLinksByMemo(MemoId.create("memo-1"))
          .map((link) => link.documentId),
      ).toEqual(["doc-1", "doc-2"]);
    });
  });

  // PAGE-timeline-009: a page of memos costs one statement, not one each.
  it("reads a whole page of memos in one statement", async () => {
    await withUserData(({ storage, repository, statements }) => {
      const memoIds = Array.from({ length: 10 }, (_, index) => `memo-${index}`);
      insertDocument(storage, { id: "doc-1", topicId: "topic-1" });
      for (const memoId of memoIds) {
        insertMemo(storage, memoId);
        insertSourceLink(storage, "doc-1", memoId);
      }
      statements.length = 0;

      expect(
        repository.listSourceLinksByMemos(
          memoIds.map((memoId) => MemoId.create(memoId)),
        ),
      ).toHaveLength(10);
      expect(against(statements, "source_links")).toBe(1);
    });
  });

  it("issues no statement at all for an empty list of memos", async () => {
    await withUserData(({ repository, statements }) => {
      statements.length = 0;
      expect(repository.listSourceLinksByMemos([])).toEqual([]);
      expect(against(statements, "source_links")).toBe(0);
    });
  });
});

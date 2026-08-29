import { runInDurableObject } from "cloudflare:test";
import { isSystemError } from "@repo/core/application/errors";
import type { DocumentRepository } from "@repo/core/domain/knowledge/ports/documentRepository";
import { DocumentId, TopicId } from "@repo/core/domain/knowledge/valueObject";
import { MemoId } from "@repo/core/domain/memo/valueObject";
import { describe, expect, it } from "vitest";
import { initialiseUserData, nextUserId } from "../../__tests__/helpers";
import { createDocumentRepository } from "../documentRepository";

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
 * **There is no write path to go through.** Creating a document belongs to
 * a later slice; what these suites need is the stored state, as a fixture.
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

describe("DocumentRepository.listActiveByTopics", () => {
  // TC-listTopics-008. Ten topics, one statement — the detection point is
  // the count, not the rows: a loop over `listActiveByTopic` returns the
  // same documents and would pass every other assertion here.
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

      const documents = repository.listActiveByTopics(topicIds);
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

      const documents = repository.listActiveByTopics(topicIds);
      expect(documents).toHaveLength(150);
      expect(against(statements, "documents")).toBe(2);
    });
  });

  it("issues no statement at all for an empty list of topics", async () => {
    await withUserData(({ repository, statements }) => {
      statements.length = 0;
      expect(repository.listActiveByTopics([])).toEqual([]);
      expect(against(statements, "documents")).toBe(0);
    });
  });

  it("groups by topic through the `topicId` each document carries", async () => {
    await withUserData(({ storage, repository }) => {
      insertDocument(storage, { id: "doc-1", topicId: "topic-1" });
      insertDocument(storage, { id: "doc-2", topicId: "topic-2" });

      const byTopic = repository
        .listActiveByTopics([
          TopicId.create("topic-1"),
          TopicId.create("topic-2"),
        ])
        .map((document) => [document.entity.id, document.entity.topicId]);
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

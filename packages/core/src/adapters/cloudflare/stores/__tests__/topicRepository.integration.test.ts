import { runInDurableObject } from "cloudflare:test";
import { isConflictError, isSystemError } from "@repo/core/application/errors";
import type { UserDataUnitOfWorkContext } from "@repo/core/application/execution/unitOfWork";
import type { ExpectedVersion } from "@repo/core/domain/common/transactionalRepository";
import { UserId } from "@repo/core/domain/identity/valueObject";
import type {
  LiveTopic,
  Topic as TopicAggregate,
} from "@repo/core/domain/knowledge/entity";
import { Topic } from "@repo/core/domain/knowledge/entity";
import type { LiveTopicSummary } from "@repo/core/domain/knowledge/ports/topicRepository";
import { TopicId } from "@repo/core/domain/knowledge/valueObject";
import { describe, expect, it } from "vitest";
import {
  countRows,
  initialiseUserData,
  nextUserId,
  seamOf,
  type UnitOfWorkSeam,
} from "../../__tests__/helpers";
import { createTopicRepository } from "../topicRepository";

const NOW = new Date("2026-07-10T09:00:00.000Z");
const LATER = new Date("2026-07-11T09:00:00.000Z");

type Seam = UnitOfWorkSeam<UserDataUnitOfWorkContext>;

type Fixture = Readonly<{
  seam: Seam;
  storage: DurableObjectStorage;
  userId: string;
}>;

async function withUserData(
  fn: (fixture: Fixture) => void | Promise<void>,
): Promise<void> {
  const userId = nextUserId();
  const stub = await initialiseUserData(userId);
  await runInDurableObject(stub, async (instance, state) => {
    await fn({
      seam: seamOf<UserDataUnitOfWorkContext>(instance),
      storage: state.storage,
      userId,
    });
  });
}

function newTopic(
  userId: string,
  id: string,
  name: string,
  description: string | null = null,
) {
  return Topic.create(
    { id, userId: UserId.create(userId), name, description },
    NOW,
  );
}

/** Moves a topic to the trash by writing the columns directly. */
function trash(storage: DurableObjectStorage, id: string): void {
  const at = NOW.getTime();
  storage.sql.exec(
    `UPDATE topics
     SET status = 'trashed', trashed_at = ?, purge_after = ?, was_archived = 0,
         version = version + 1
     WHERE id = ?`,
    at,
    at + 30 * 86_400_000,
    id,
  );
}

describe("TopicRepository.insert", () => {
  it("writes the topic and nothing else", async () => {
    await withUserData(async ({ seam, storage, userId }) => {
      await seam.runUnitOfWork((ctx) => {
        ctx.topicRepository.insert(
          newTopic(userId, "topic-1", "読書メモ", "本の要約置き場"),
        );
      });

      const row = storage.sql
        .exec<{
          name: string;
          description: string | null;
          status: string;
          version: number;
          created_at: number;
          updated_at: number;
        }>("SELECT * FROM topics WHERE id = 'topic-1'")
        .toArray()[0];
      expect(row?.name).toBe("読書メモ");
      expect(row?.description).toBe("本の要約置き場");
      expect(row?.status).toBe("active");
      expect(row?.version).toBe(0);
      expect(row?.created_at).toBe(NOW.getTime());
      expect(row?.updated_at).toBe(NOW.getTime());
    });
  });

  // `spec/domains/knowledge.md#Topic` reads "なし" in the index column of
  // every topic behaviour, and `search_entries.id` holds a `MemoId` or a
  // `DocumentId` and nothing else (`spec/database/index.md#search_entries`).
  // A topic has no index entry at all — the name a search result shows is
  // joined from `topics` — so an entry written here would put a topic into
  // results it must never appear in.
  it("writes no search entry", async () => {
    await withUserData(async ({ seam, storage, userId }) => {
      await seam.runUnitOfWork((ctx) => {
        ctx.topicRepository.insert(newTopic(userId, "topic-1", "読書メモ"));
      });
      expect(countRows(storage, "search_entries")).toBe(0);
      expect(countRows(storage, "search_fts")).toBe(0);
    });
  });

  it("stores a null description as NULL", async () => {
    await withUserData(async ({ seam, storage, userId }) => {
      await seam.runUnitOfWork((ctx) => {
        ctx.topicRepository.insert(newTopic(userId, "topic-1", "読書メモ"));
      });
      expect(
        storage.sql
          .exec<{ description: string | null }>(
            "SELECT description FROM topics WHERE id = 'topic-1'",
          )
          .toArray()[0]?.description,
      ).toBeNull();
    });
  });
});

describe("TopicRepository.findById", () => {
  it("returns an active topic with the version it read", async () => {
    await withUserData(async ({ seam, userId }) => {
      const found = await seam.runUnitOfWork((ctx) => {
        ctx.topicRepository.insert(newTopic(userId, "topic-1", "読書メモ"));
        return ctx.topicRepository.findById(TopicId.create("topic-1"));
      });
      expect(found?.entity.name).toBe("読書メモ");
      expect(found?.entity.status).toBe("active");
      expect(found?.expectedVersion).toBe(0);
    });
  });

  it("returns an archived topic — it is live too", async () => {
    await withUserData(async ({ seam, userId }) => {
      const found = await seam.runUnitOfWork((ctx) => {
        const topic = newTopic(userId, "topic-1", "読書メモ");
        ctx.topicRepository.insert(topic);
        ctx.topicRepository.save(
          Topic.archive(topic, LATER),
          0 as ExpectedVersion<TopicAggregate>,
        );
        return ctx.topicRepository.findById(TopicId.create("topic-1"));
      });
      expect(found?.entity.status).toBe("archived");
    });
  });

  // TC-updateTopic-013 / `spec/domains/knowledge.md#TopicRepository`, where
  // `findById` is declared to return the live topics only. The trash is
  // not a state this read can return: an editor reaching a trashed topic
  // must see the same "not there" as one reaching an id that never
  // existed.
  it("answers null for a trashed topic", async () => {
    await withUserData(async ({ seam, storage, userId }) => {
      await seam.runUnitOfWork((ctx) => {
        ctx.topicRepository.insert(newTopic(userId, "topic-1", "読書メモ"));
      });
      trash(storage, "topic-1");
      const found = await seam.runUnitOfWork((ctx) =>
        ctx.topicRepository.findById(TopicId.create("topic-1")),
      );
      expect(found).toBeNull();
    });
  });

  it("answers null for an id that is not there", async () => {
    await withUserData(async ({ seam }) => {
      expect(
        await seam.runUnitOfWork((ctx) =>
          ctx.topicRepository.findById(TopicId.create("no-such-topic")),
        ),
      ).toBeNull();
    });
  });
});

describe("TopicRepository.save", () => {
  it("overwrites the row under its OCC guard, leaving `created_at` alone", async () => {
    await withUserData(async ({ seam, storage, userId }) => {
      await seam.runUnitOfWork((ctx) => {
        const topic = newTopic(userId, "topic-1", "読書メモ", "説明");
        ctx.topicRepository.insert(topic);
        const found = ctx.topicRepository.findById(TopicId.create("topic-1"));
        if (found === null) throw new Error("expected the topic to be there");
        ctx.topicRepository.save(
          Topic.rename(found.entity, "新しい名前", LATER),
          found.expectedVersion,
        );
      });

      const row = storage.sql
        .exec<{
          name: string;
          version: number;
          created_at: number;
          updated_at: number;
        }>("SELECT * FROM topics WHERE id = 'topic-1'")
        .toArray()[0];
      expect(row?.name).toBe("新しい名前");
      expect(row?.version).toBe(1);
      expect(row?.created_at).toBe(NOW.getTime());
      expect(row?.updated_at).toBe(LATER.getTime());
    });
  });

  // `spec/domains/knowledge.md#TopicRepository` puts `save` under the
  // `TransactionalRepository` OCC contract. The conflict is the caller's
  // to see, and nothing between here and the transport boundary retries
  // it (CLAUDE.md, "Retry strategy"): the window only exists at this
  // level, because a usecase reads and writes inside one
  // `transactionSync`.
  it("raises ConflictError when the guard matches no row", async () => {
    await withUserData(async ({ seam, userId }) => {
      const raised = await seam.runUnitOfWork((ctx) => {
        const topic = newTopic(userId, "topic-1", "読書メモ");
        ctx.topicRepository.insert(topic);
        try {
          // The row is at version 0; a token of 1 was never read from it.
          ctx.topicRepository.save(
            Topic.rename(topic, "新しい名前", LATER),
            1 as ExpectedVersion<TopicAggregate>,
          );
        } catch (error) {
          return error;
        }
        return null;
      });
      expect(isConflictError(raised)).toBe(true);
      if (!isConflictError(raised)) throw new Error("unreachable");
      expect(raised.code).toBe("OPTIMISTIC_LOCK_FAILURE");
    });
  });

  it("leaves the row untouched when the guard matches no row", async () => {
    await withUserData(async ({ seam, storage, userId }) => {
      await seam.runUnitOfWork((ctx) => {
        const topic = newTopic(userId, "topic-1", "読書メモ");
        ctx.topicRepository.insert(topic);
        try {
          ctx.topicRepository.save(
            Topic.rename(topic, "新しい名前", LATER),
            1 as ExpectedVersion<TopicAggregate>,
          );
        } catch {
          // The assertion is the row below, not the throw.
        }
      });
      expect(
        storage.sql
          .exec<{ name: string; version: number }>(
            "SELECT name, version FROM topics WHERE id = 'topic-1'",
          )
          .toArray()[0],
      ).toEqual({ name: "読書メモ", version: 0 });
    });
  });

  it("writes no search entry when the topic changes", async () => {
    await withUserData(async ({ seam, storage, userId }) => {
      await seam.runUnitOfWork((ctx) => {
        const topic = newTopic(userId, "topic-1", "読書メモ");
        ctx.topicRepository.insert(topic);
        ctx.topicRepository.save(
          Topic.archive(topic, LATER),
          0 as ExpectedVersion<TopicAggregate>,
        );
      });
      expect(countRows(storage, "search_entries")).toBe(0);
      expect(countRows(storage, "search_fts")).toBe(0);
    });
  });

  it("translates a driver failure into SystemError(DatabaseError)", async () => {
    await withUserData(async ({ seam, storage, userId }) => {
      await seam.runUnitOfWork((ctx) => {
        ctx.topicRepository.insert(newTopic(userId, "topic-1", "読書メモ"));
      });
      storage.sql.exec("ALTER TABLE topics RENAME TO topics_hidden");

      const raised = await seam
        .runUnitOfWork((ctx) =>
          ctx.topicRepository.findById(TopicId.create("topic-1")),
        )
        .catch((error: unknown) => error);
      expect(isSystemError(raised)).toBe(true);
      if (!isSystemError(raised)) throw new Error("unreachable");
      expect(raised.code).toBe("DATABASE_ERROR");
    });
  });

  // A stored row that cannot be rebuilt is an integrity fault and not a
  // driver one: the two share `kind: "system"` but route differently.
  it("translates an unrebuildable row into SystemError(DataIntegrityError)", async () => {
    await withUserData(async ({ seam, storage, userId }) => {
      await seam.runUnitOfWork((ctx) => {
        ctx.topicRepository.insert(newTopic(userId, "topic-1", "読書メモ"));
      });
      storage.sql.exec("UPDATE topics SET name = '' WHERE id = 'topic-1'");

      const raised = await seam
        .runUnitOfWork((ctx) =>
          ctx.topicRepository.findById(TopicId.create("topic-1")),
        )
        .catch((error: unknown) => error);
      expect(isSystemError(raised)).toBe(true);
      if (!isSystemError(raised)) throw new Error("unreachable");
      expect(raised.code).toBe("DATA_INTEGRITY_ERROR");
    });
  });
});

describe("TopicRepository.listSummariesByIds", () => {
  async function seeded(fixture: Fixture): Promise<void> {
    await fixture.seam.runUnitOfWork((ctx) => {
      ctx.topicRepository.insert(newTopic(fixture.userId, "topic-a", "あいう"));
      const done = newTopic(fixture.userId, "topic-b", "いろは");
      ctx.topicRepository.insert(done);
      ctx.topicRepository.save(
        Topic.archive(done, LATER),
        0 as ExpectedVersion<TopicAggregate>,
      );
      ctx.topicRepository.insert(newTopic(fixture.userId, "topic-c", "うえお"));
    });
    trash(fixture.storage, "topic-c");
  }

  const namesOf = (summaries: readonly LiveTopicSummary[]) =>
    summaries.map((summary) => summary.name).sort();

  it("reads several ids in one call, archived ones included", async () => {
    await withUserData(async (fixture) => {
      await seeded(fixture);
      const summaries = await fixture.seam.runUnitOfWork((ctx) =>
        ctx.topicRepository.listSummariesByIds([
          TopicId.create("topic-a"),
          TopicId.create("topic-b"),
        ]),
      );
      expect(namesOf(summaries)).toEqual(["あいう", "いろは"]);
      expect(summaries.map((summary) => summary.status).sort()).toEqual([
        "active",
        "archived",
      ]);
    });
  });

  it("leaves out an id that is not there", async () => {
    await withUserData(async (fixture) => {
      await seeded(fixture);
      const summaries = await fixture.seam.runUnitOfWork((ctx) =>
        ctx.topicRepository.listSummariesByIds([
          TopicId.create("topic-a"),
          TopicId.create("no-such-topic"),
        ]),
      );
      expect(summaries.map((summary) => summary.id)).toEqual(["topic-a"]);
    });
  });

  // The read is live-only, as `findById` is: a topic in the trash is
  // absent here rather than returned carrying its status.
  it("leaves out an id whose topic is in the trash", async () => {
    await withUserData(async (fixture) => {
      await seeded(fixture);
      const summaries = await fixture.seam.runUnitOfWork((ctx) =>
        ctx.topicRepository.listSummariesByIds([
          TopicId.create("topic-a"),
          TopicId.create("topic-c"),
        ]),
      );
      expect(namesOf(summaries)).toEqual(["あいう"]);
    });
  });

  // `bindChunks` yields no chunk for an empty input, which is how the
  // query is skipped entirely (`stores/bindChunks.ts`). The port JSDoc
  // states that as a contract, so the statement count is asserted and not
  // only the answer: an implementation issuing `id IN ()` would return
  // `[]` all the same.
  it("answers with an empty list without reading anything", async () => {
    await withUserData(async (fixture) => {
      await seeded(fixture);
      const recording = recordingSql(fixture.storage.sql);
      const summaries = createTopicRepository(recording.sql).listSummariesByIds(
        [],
      );
      expect(summaries).toEqual([]);
      expect(recording.issued).toEqual([]);
    });
  });

  // Two contracts the returned rows cannot show, both of which live in the
  // statement: the chunking `bindChunks` imposes (ADP-knowledge-008 — 120
  // ids come back whole whether they were read in two statements or in
  // 120) and the projection reading no `description`, which the return
  // type never names and so never checks.
  it("splits past the bind ceiling and never names `description`", async () => {
    await withUserData(async ({ seam, storage, userId }) => {
      const ids = Array.from({ length: 120 }, (_, index) => `topic-${index}`);
      await seam.runUnitOfWork((ctx) => {
        for (const id of ids) {
          ctx.topicRepository.insert(newTopic(userId, id, `名前 ${id}`));
        }
      });

      const recording = recordingSql(storage.sql);
      const summaries = createTopicRepository(recording.sql).listSummariesByIds(
        ids.map((id) => TopicId.create(id)),
      );

      expect(summaries).toHaveLength(120);
      expect(recording.issued).toHaveLength(2);
      expect(
        recording.issued.map((statement) => statement.query).join("\n"),
      ).not.toContain("description");
    });
  });

  // The same verdict `findById` reaches above, by a different route:
  // `toLiveTopicSummary` rebuilds the columns itself instead of going
  // through `Topic.reconstruct`, so without its own wrapping
  // `TopicName.create`'s `BusinessRuleError` would pass `mapDbError`'s
  // `isCodedError` check untouched and the kind would quietly change from
  // an integrity fault to an invariant violation.
  //
  // Limit: the projection's other direct fault — a row that came back
  // through the LIVE predicate and still says `"trashed"` — is
  // unreachable from here, because the `WHERE` clause that would have to
  // disagree with the return type is the one this store issues. Only a
  // change to that clause could produce it, and then the test would be
  // written against the change.
  it("translates an unrebuildable row read as a summary into SystemError(DataIntegrityError)", async () => {
    await withUserData(async (fixture) => {
      await seeded(fixture);
      fixture.storage.sql.exec(
        "UPDATE topics SET name = '' WHERE id = 'topic-a'",
      );

      const raised = await fixture.seam
        .runUnitOfWork((ctx) =>
          ctx.topicRepository.listSummariesByIds([TopicId.create("topic-a")]),
        )
        .catch((error: unknown) => error);
      expect(isSystemError(raised)).toBe(true);
      if (!isSystemError(raised)) throw new Error("unreachable");
      expect(raised.code).toBe("DATA_INTEGRITY_ERROR");
    });
  });
});

describe("TopicRepository.listByUser", () => {
  async function seeded(fixture: Fixture): Promise<void> {
    await fixture.seam.runUnitOfWork((ctx) => {
      const active = newTopic(fixture.userId, "topic-b", "いろは");
      ctx.topicRepository.insert(active);
      ctx.topicRepository.insert(newTopic(fixture.userId, "topic-a", "あいう"));
      const done = newTopic(fixture.userId, "topic-c", "うえお");
      ctx.topicRepository.insert(done);
      ctx.topicRepository.save(
        Topic.archive(done, LATER),
        0 as ExpectedVersion<TopicAggregate>,
      );
      ctx.topicRepository.insert(newTopic(fixture.userId, "topic-d", "かきく"));
    });
    trash(fixture.storage, "topic-d");
  }

  const namesOf = (topics: readonly LiveTopic[]) =>
    topics.map((topic) => topic.name);

  // TC-listTopics-002. The order is `status` then `name`, which is
  // `topics_live_idx`'s own, so the completed topics always follow the
  // active ones and the screen draws its two sections from one read.
  it("returns the live topics, active ones first and each section by name", async () => {
    await withUserData(async (fixture) => {
      await seeded(fixture);
      const topics = await fixture.seam.runUnitOfWork((ctx) =>
        ctx.topicRepository.listByUser({ includeArchived: true }),
      );
      expect(namesOf(topics)).toEqual(["あいう", "いろは", "うえお"]);
      expect(topics.map((topic) => topic.status)).toEqual([
        "active",
        "active",
        "archived",
      ]);
    });
  });

  it("drops the archived ones when not asked for them (TC-listTopics-003)", async () => {
    await withUserData(async (fixture) => {
      await seeded(fixture);
      const topics = await fixture.seam.runUnitOfWork((ctx) =>
        ctx.topicRepository.listByUser({ includeArchived: false }),
      );
      expect(namesOf(topics)).toEqual(["あいう", "いろは"]);
    });
  });

  // TC-listTopics-004. Both readings exclude the trash — `topic-d` is in
  // it and appears in neither list above.
  it("never returns a trashed topic", async () => {
    await withUserData(async (fixture) => {
      await seeded(fixture);
      const topics = await fixture.seam.runUnitOfWork((ctx) => [
        ...ctx.topicRepository.listByUser({ includeArchived: true }),
        ...ctx.topicRepository.listByUser({ includeArchived: false }),
      ]);
      expect(namesOf(topics)).not.toContain("かきく");
    });
  });

  it("answers with an empty list when there is nothing (TC-listTopics-005)", async () => {
    await withUserData(async ({ seam }) => {
      expect(
        await seam.runUnitOfWork((ctx) =>
          ctx.topicRepository.listByUser({ includeArchived: true }),
        ),
      ).toEqual([]);
    });
  });

  // Topic names are deliberately not unique (TC-createTopic-012), so the
  // id is what keeps two rows sharing one from swapping places between
  // reads.
  it("breaks ties on the id, so duplicate names order stably", async () => {
    await withUserData(async ({ seam, userId }) => {
      const order = await seam.runUnitOfWork((ctx) => {
        ctx.topicRepository.insert(newTopic(userId, "topic-z", "同じ名前"));
        ctx.topicRepository.insert(newTopic(userId, "topic-a", "同じ名前"));
        return ctx.topicRepository
          .listByUser({ includeArchived: true })
          .map((topic) => topic.id);
      });
      expect(order).toEqual(["topic-a", "topic-z"]);
    });
  });
});

/**
 * A `SqlStorage` that keeps what was issued through it, so the plan below
 * is taken of the statement this module builds and not of a copy of it.
 */
function recordingSql(sql: SqlStorage): {
  sql: SqlStorage;
  issued: { query: string; bindings: SqlStorageValue[] }[];
} {
  const issued: { query: string; bindings: SqlStorageValue[] }[] = [];
  const proxy = {
    exec: <T extends Record<string, SqlStorageValue>>(
      query: string,
      ...bindings: SqlStorageValue[]
    ) => {
      issued.push({ query, bindings });
      return sql.exec<T>(query, ...bindings);
    },
  } as unknown as SqlStorage;
  return { sql: proxy, issued };
}

// The order `listByUser` promises is `topics_live_idx`'s, and no assertion
// about the rows can see whether it came from the index or from a sort of
// everything: both return the same three topics.
//
// Measured on the DO pool: reordering the terms so the index's leading
// column is not the first one turns both plans into `SCAN topics` +
// `USE TEMP B-TREE FOR ORDER BY`, and both assertions turn red. The `id`
// term keeps a `USE TEMP B-TREE FOR LAST TERM OF ORDER BY` in the plan —
// it sorts within one `(status, name)` group rather than over the list —
// which is why the second assertion names the whole-list form exactly.
//
// Limits — the same ones `memoRepository.integration.test.ts` carries:
// this is measured on a DO holding three rows and no `sqlite_stat1`, so
// the plan under gathered statistics is unmeasured, and the plan is
// SQLite's and therefore depends on the version workerd bundles.
describe("the topic list resolves from topics_live_idx", () => {
  it.each([true, false])(
    "reads includeArchived=%s from the index without sorting the list",
    async (includeArchived) => {
      await withUserData(async ({ seam, storage, userId }) => {
        await seam.runUnitOfWork((ctx) => {
          ctx.topicRepository.insert(newTopic(userId, "topic-a", "あいう"));
          ctx.topicRepository.insert(newTopic(userId, "topic-b", "いろは"));
          ctx.topicRepository.insert(newTopic(userId, "topic-c", "うえお"));
        });

        const recording = recordingSql(storage.sql);
        createTopicRepository(recording.sql).listByUser({ includeArchived });
        const issued = recording.issued[0];
        if (issued === undefined) throw new Error("expected a statement");

        const plan = storage.sql
          .exec<{ detail: string }>(
            `EXPLAIN QUERY PLAN ${issued.query}`,
            ...issued.bindings,
          )
          .toArray()
          .map((row) => row.detail)
          .join("\n");

        expect(plan).toContain("topics_live_idx");
        expect(plan).toContain("SEARCH");
        expect(plan).not.toContain("USE TEMP B-TREE FOR ORDER BY");
      });
    },
  );
});

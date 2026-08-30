import { runInDurableObject } from "cloudflare:test";
import { isConflictError, isSystemError } from "@repo/core/application/errors";
import type { UserDataUnitOfWorkContext } from "@repo/core/application/execution/unitOfWork";
import { Actor, UserId } from "@repo/core/domain/identity/valueObject";
import { Memo } from "@repo/core/domain/memo/entity";
import type { MemoRepository } from "@repo/core/domain/memo/ports/memoRepository";
import { MemoId, RevisionNumber } from "@repo/core/domain/memo/valueObject";
import { describe, expect, it } from "vitest";
import {
  countRows,
  initialiseUserData,
  nextUserId,
  seamOf,
  type UnitOfWorkSeam,
} from "../../__tests__/helpers";
import { readSelfLocator } from "../../migrationGate";
import {
  createMemoRepository,
  type MemoStatement,
  timelineNearestStatement,
  timelineSideStatement,
} from "../memoRepository";

const NOW = new Date("2026-07-10T09:00:00.000Z");
const MEMO_ID = MemoId.create("memo-1");

type Seam = UnitOfWorkSeam<UserDataUnitOfWorkContext>;

/** An initialised User Data DO holding one active memo. */
async function withMemo(
  fn: (seam: Seam, storage: DurableObjectStorage) => void | Promise<void>,
): Promise<void> {
  const userId = nextUserId();
  const stub = await initialiseUserData(userId);
  await runInDurableObject(stub, async (instance, state) => {
    const seam = seamOf<UserDataUnitOfWorkContext>(instance);
    await seam.runUnitOfWork((ctx) => {
      const { memo, initialRevision } = Memo.create(
        {
          id: MEMO_ID,
          userId,
          body: "本文",
          actor: Actor.user(UserId.create(userId)),
        },
        NOW,
      );
      ctx.memoRepository.insert(memo);
      ctx.memoRepository.insertRevision(initialRevision);
    });
    await fn(seam, state.storage);
  });
}

function trash(storage: DurableObjectStorage): void {
  const now = NOW.getTime();
  storage.sql.exec(
    `UPDATE memos
     SET status = 'trashed', trashed_at = ?, purge_after = ?, version = version + 1
     WHERE id = ?`,
    now,
    now + 30 * 86_400_000,
    MEMO_ID,
  );
}

/** Writes a revision an AI client would have written. No usecase does. */
function insertAiRevision(
  storage: DurableObjectStorage,
  revisionNumber: number,
  body: string,
  clientName: string,
): void {
  storage.sql.exec(
    `INSERT INTO memo_revisions (
       memo_id, revision_number, actor_type,
       actor_connection_id, actor_client_name, body, created_at
     ) VALUES (?, ?, 'ai_client', 'conn-1', ?, ?, ?)`,
    MEMO_ID,
    revisionNumber,
    clientName,
    body,
    NOW.getTime(),
  );
}

/**
 * What the index answers for a term on its own, with no content table in
 * the query — the only way an orphaned term is observable at all.
 */
function indexedRowids(storage: DurableObjectStorage, term: string): number[] {
  return storage.sql
    .exec<{ rowid: number }>(
      "SELECT rowid FROM search_fts WHERE search_fts MATCH ? ORDER BY rowid",
      `"${term.replace(/"/g, '""')}"`,
    )
    .toArray()
    .map((row) => row.rowid);
}

async function capture(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    await fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the operation to throw");
}

async function codeOf(operation: Promise<unknown>): Promise<string> {
  try {
    await operation;
  } catch (error) {
    if (isSystemError(error)) return error.code;
    throw error;
  }
  throw new Error("expected the operation to throw");
}

// The port declares "active memos only — a trashed one answers null" as
// the ground the AI surface stands on: a trashed memo has to be
// indistinguishable from one that never existed. Nothing in this slice
// calls it yet, so this is the only thing holding the `status` predicate
// in place.
describe("MemoRepository.findById", () => {
  it("answers an active memo with its OCC token", async () => {
    await withMemo(async (seam) => {
      const found = await seam.runUnitOfWork((ctx) =>
        ctx.memoRepository.findById(MEMO_ID),
      );

      expect(found?.entity.id).toBe(MEMO_ID);
      expect(found?.entity.status).toBe("active");
      expect(found?.expectedVersion).toBe(0);
    });
  });

  it("answers null once the memo is trashed", async () => {
    await withMemo(async (seam, storage) => {
      trash(storage);

      const found = await seam.runUnitOfWork((ctx) =>
        ctx.memoRepository.findById(MEMO_ID),
      );

      expect(found).toBeNull();
    });
  });

  it("leaves the trashed memo readable through findByIdIncludingTrashed", async () => {
    await withMemo(async (seam, storage) => {
      trash(storage);

      const found = await seam.runUnitOfWork((ctx) =>
        ctx.memoRepository.findByIdIncludingTrashed(MEMO_ID),
      );

      expect(found?.entity.status).toBe("trashed");
    });
  });

  it("answers null for an id that was never stored", async () => {
    await withMemo(async (seam) => {
      const found = await seam.runUnitOfWork((ctx) =>
        ctx.memoRepository.findById(MemoId.create("memo-absent")),
      );

      expect(found).toBeNull();
    });
  });
});

function insertMemoRow(
  storage: DurableObjectStorage,
  id: string,
  status: "active" | "trashed" = "active",
  version = 0,
): void {
  const at = NOW.getTime();
  storage.sql.exec(
    `INSERT INTO memos (id, body, latest_revision_number, posted_at, status, trashed_at, purge_after, version, updated_at)
     VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?)`,
    id,
    `本文 ${id}`,
    at,
    status,
    status === "trashed" ? at : null,
    status === "trashed" ? at + 86_400_000 : null,
    version,
    at,
  );
}

/**
 * A `SqlStorage` that records the statements issued through it.
 *
 * **This is how the bulk reads are held to being bulk.** What has to hold
 * is that the number of statements grows with the number of *distinct*
 * ids over the bind ceiling and with nothing else, and no assertion
 * about the returned memos can see that: one `IN (…)` per chunk, one per
 * id and one per repetition all answer with the same memos.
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

/**
 * The repository over a counting `SqlStorage`, outside a unit of work —
 * these reads take no transaction, and the seam would hide the
 * statements behind the DO's own storage handle.
 */
async function withCountedReads(
  fn: (fixture: {
    repository: MemoRepository;
    storage: DurableObjectStorage;
    statements: string[];
  }) => void | Promise<void>,
): Promise<void> {
  const stub = await initialiseUserData(nextUserId());
  await runInDurableObject(stub, async (_instance, state) => {
    const counting = countingSql(state.storage.sql);
    await fn({
      repository: createMemoRepository(counting.sql),
      storage: state.storage,
      statements: counting.statements,
    });
  });
}

/**
 * The bulk read behind「削除済みのメモ」— the display side of a source
 * link, where a trashed memo keeps its place and a hard-deleted one has
 * none (ADR-003).
 */
describe("MemoRepository.listByIdsIncludingTrashed", () => {
  it("returns both the active and the trashed memos it was asked for", async () => {
    await withMemo(async (seam, storage) => {
      insertMemoRow(storage, "memo-2", "trashed");

      const memos = await seam.runUnitOfWork((ctx) =>
        ctx.memoRepository.listByIdsIncludingTrashed([
          MEMO_ID,
          MemoId.create("memo-2"),
        ]),
      );

      expect(memos.map((memo) => [memo.id, memo.status]).sort()).toEqual([
        [MEMO_ID, "active"],
        ["memo-2", "trashed"],
      ]);
    });
  });

  // TC-getTopic-007. A hard-deleted memo has no row and no link; nothing
  // stands in for it.
  it("leaves out an id that is not there", async () => {
    await withMemo(async (seam) => {
      const memos = await seam.runUnitOfWork((ctx) =>
        ctx.memoRepository.listByIdsIncludingTrashed([
          MEMO_ID,
          MemoId.create("memo-absent"),
        ]),
      );

      expect(memos.map((memo) => memo.id)).toEqual([MEMO_ID]);
    });
  });

  it("answers with an empty list for an empty list of ids", async () => {
    await withMemo(async (seam) => {
      expect(
        await seam.runUnitOfWork((ctx) =>
          ctx.memoRepository.listByIdsIncludingTrashed([]),
        ),
      ).toEqual([]);
    });
  });

  it("answers once for an id asked for twice", async () => {
    await withMemo(async (seam) => {
      const memos = await seam.runUnitOfWork((ctx) =>
        ctx.memoRepository.listByIdsIncludingTrashed([MEMO_ID, MEMO_ID]),
      );

      expect(memos).toHaveLength(1);
    });
  });

  // CLAUDE.md「Storage limits」: 100 bind parameters per statement, so a
  // list past that is chunked rather than refused.
  it("reads past the 100-parameter ceiling in one statement per chunk", async () => {
    await withCountedReads(async ({ repository, storage, statements }) => {
      const ids = Array.from({ length: 150 }, (_, index) =>
        MemoId.create(`memo-bulk-${index}`),
      );
      for (const id of ids) insertMemoRow(storage, id);
      statements.length = 0;

      const memos = repository.listByIdsIncludingTrashed(ids);

      expect(memos).toHaveLength(150);
      expect(against(statements, "memos")).toBe(2);
    });
  });

  // The chunk count is a function of the *distinct* ids: `readTopicDetail`
  // hands over `links.map((link) => link.memoId)` with the repetitions in
  // it, so a topic whose documents share their sources must not pay for
  // them twice.
  it("counts the distinct ids, not the repetitions", async () => {
    await withCountedReads(async ({ repository, storage, statements }) => {
      const ids = Array.from({ length: 100 }, (_, index) =>
        MemoId.create(`memo-shared-${index}`),
      );
      for (const id of ids) insertMemoRow(storage, id);
      statements.length = 0;

      const memos = repository.listByIdsIncludingTrashed([...ids, ...ids]);

      expect(memos).toHaveLength(100);
      expect(against(statements, "memos")).toBe(1);
    });
  });

  it("issues no statement at all for an empty list of ids", async () => {
    await withCountedReads(({ repository, statements }) => {
      statements.length = 0;

      expect(repository.listByIdsIncludingTrashed([])).toEqual([]);
      expect(against(statements, "memos")).toBe(0);
    });
  });
});

/**
 * The bulk read behind a document's citations, where absent, trashed and
 * somebody else's all leave the same hole and `createDocument` refuses the
 * whole write over it.
 */
describe("MemoRepository.listActiveByIds", () => {
  // The OCC token is half of what `spec/domains/memo.md` asks this read to
  // return, and its only caller compares the ids it asked for against the
  // ones that came back, without ever opening the token — so this is the
  // only place a token taken off the wrong column would be seen.
  it("answers the active memos with each row's own version", async () => {
    await withMemo(async (seam, storage) => {
      insertMemoRow(storage, "memo-edited", "active", 7);
      insertMemoRow(storage, "memo-trashed", "trashed", 4);

      const memos = await seam.runUnitOfWork((ctx) =>
        ctx.memoRepository.listActiveByIds([
          MEMO_ID,
          MemoId.create("memo-edited"),
          MemoId.create("memo-trashed"),
          MemoId.create("memo-absent"),
        ]),
      );

      expect(
        memos.map((memo) => [memo.entity.id, memo.expectedVersion]).sort(),
      ).toEqual([
        [MEMO_ID, 0],
        ["memo-edited", 7],
      ]);
    });
  });

  it("answers once for an id asked for twice", async () => {
    await withMemo(async (seam) => {
      const memos = await seam.runUnitOfWork((ctx) =>
        ctx.memoRepository.listActiveByIds([MEMO_ID, MEMO_ID]),
      );

      expect(memos.map((memo) => memo.entity.id)).toEqual([MEMO_ID]);
    });
  });

  // CLAUDE.md「Storage limits」: 100 bind parameters per statement. The
  // port sets no ceiling of its own — `SOURCE_MEMO_IDS_MAX` is the web
  // form's rule and not this one — so a longer list is chunked rather than
  // refused, and the two dropped ids must be dropped across the split.
  it("reads past the 100-parameter ceiling in one statement per chunk", async () => {
    await withCountedReads(async ({ repository, storage, statements }) => {
      const cited = Array.from({ length: 101 }, (_, index) =>
        MemoId.create(`memo-cited-${String(index).padStart(3, "0")}`),
      );
      for (const id of cited) insertMemoRow(storage, id);
      insertMemoRow(storage, "memo-cited-trashed", "trashed");
      statements.length = 0;

      const memos = repository.listActiveByIds([
        ...cited,
        MemoId.create("memo-cited-trashed"),
        MemoId.create("memo-cited-absent"),
      ]);

      expect(memos.map((memo) => memo.entity.id).sort()).toEqual(
        [...cited].sort(),
      );
      expect(against(statements, "memos")).toBe(2);
    });
  });
});

/**
 * The OCC guard, at the only level it is observable.
 *
 * A usecase cannot reach it: the read and the write it guards run inside
 * one `transactionSync`, so nothing can interleave between them. What the
 * guard is for is the case a caller *keeps* a token across transactions,
 * and only a direct call can hold one long enough to be stale — which is
 * why the contract is pinned here and not in the usecase suites
 * (TC-editMemo-018 / TC-rollbackMemo-014).
 */
describe("MemoRepository.save", () => {
  it("refuses a stale token without writing (OPTIMISTIC_LOCK_FAILURE)", async () => {
    await withMemo(async (seam) => {
      const found = await seam.runUnitOfWork((ctx) =>
        ctx.memoRepository.findById(MEMO_ID),
      );
      if (found === null) throw new Error("expected the memo");
      const edited = Memo.edit(
        found.entity,
        { body: "先に書かれた本文", actor: Actor.user(found.entity.userId) },
        NOW,
      ).memo;
      // The first save consumes version 0; the token below still says 0.
      await seam.runUnitOfWork((ctx) =>
        ctx.memoRepository.save(edited, found.expectedVersion),
      );

      const second = Memo.edit(
        found.entity,
        { body: "遅れて来た本文", actor: Actor.user(found.entity.userId) },
        NOW,
      ).memo;
      const error = await capture(() =>
        seam.runUnitOfWork((ctx) =>
          ctx.memoRepository.save(second, found.expectedVersion),
        ),
      );

      expect(isConflictError(error) && error.code).toBe(
        "OPTIMISTIC_LOCK_FAILURE",
      );
      const current = await seam.runUnitOfWork((ctx) =>
        ctx.memoRepository.findById(MEMO_ID),
      );
      expect(current?.entity.body).toBe("先に書かれた本文");
    });
  });

  // The knowledge side owns `source_ids`; an edit must not speak for it.
  // Nothing writes a non-empty list in this slice, so the value is planted
  // the way that side would have left it.
  it("leaves the source ids the knowledge side projected", async () => {
    await withMemo(async (seam, storage) => {
      storage.sql.exec(
        "UPDATE search_entries SET source_ids = ? WHERE id = ?",
        JSON.stringify(["doc-1", "doc-2"]),
        MEMO_ID,
      );
      const found = await seam.runUnitOfWork((ctx) =>
        ctx.memoRepository.findById(MEMO_ID),
      );
      if (found === null) throw new Error("expected the memo");

      await seam.runUnitOfWork((ctx) =>
        ctx.memoRepository.save(
          Memo.edit(
            found.entity,
            { body: "書き直した本文", actor: Actor.user(found.entity.userId) },
            NOW,
          ).memo,
          found.expectedVersion,
        ),
      );

      const stored = storage.sql
        .exec<{ source_ids: string }>(
          "SELECT source_ids FROM search_entries WHERE id = ?",
          MEMO_ID,
        )
        .toArray()[0]?.source_ids;
      expect(JSON.parse(stored ?? "null")).toEqual(["doc-1", "doc-2"]);
    });
  });

  it("removes the search entry when the memo goes to the trash", async () => {
    await withMemo(async (seam, storage) => {
      const found = await seam.runUnitOfWork((ctx) =>
        ctx.memoRepository.findById(MEMO_ID),
      );
      if (found === null) throw new Error("expected the memo");
      const purgeAfter = new Date(NOW.getTime() + 30 * 86_400_000);

      await seam.runUnitOfWork((ctx) =>
        ctx.memoRepository.save(
          Memo.softDelete(found.entity, purgeAfter, NOW),
          found.expectedVersion,
        ),
      );

      // Asked of the index alone: an entry removed without subtracting its
      // terms leaves them matching a row that is gone, and a join through
      // `search_entries` would hide exactly that.
      expect(indexedRowids(storage, "本文")).toEqual([]);
      expect(countRows(storage, "search_entries")).toBe(0);
    });
  });
});

describe("MemoRepository revision reads", () => {
  it("answers every revision ascending, rebuilding each actor", async () => {
    await withMemo(async (seam, storage) => {
      insertAiRevision(storage, 2, "AI が書いた本文", "Claude Code");

      const revisions = await seam.runUnitOfWork((ctx) =>
        ctx.memoRepository.listRevisionSummaries(MEMO_ID),
      );

      expect(revisions.map((revision) => revision.revisionNumber)).toEqual([
        1, 2,
      ]);
      // No column carries `Actor.userId`: the owner comes back from
      // `_meta.self_locator`, which is the object's own identity.
      const owner = readSelfLocator(storage.sql);
      expect(revisions[0]?.actor).toEqual({ kind: "user", userId: owner });
      expect(revisions[1]?.actor).toEqual({
        kind: "aiClient",
        userId: owner,
        connectionId: "conn-1",
        clientName: "Claude Code",
      });
      // The projection's fields exactly: `memoId` is the argument the read
      // was made with, and the body is what it exists not to carry.
      const summary = revisions[1];
      if (summary === undefined) throw new Error("expected a summary");
      expect(Object.keys(summary).sort()).toEqual([
        "actor",
        "createdAt",
        "revisionNumber",
      ]);
      expect(summary.createdAt.getTime()).toBe(NOW.getTime());
    });
  });

  // The body still comes back where it is needed, which is the read this
  // one was split away from.
  it("answers the body from findRevision", async () => {
    await withMemo(async (seam, storage) => {
      insertAiRevision(storage, 2, "AI が書いた本文", "Claude Code");

      const revision = await seam.runUnitOfWork((ctx) =>
        ctx.memoRepository.findRevision(MEMO_ID, RevisionNumber.create(2)),
      );

      expect(revision?.body).toBe("AI が書いた本文");
    });
  });

  it("answers null for a revision number that was never written", async () => {
    await withMemo(async (seam) => {
      const found = await seam.runUnitOfWork((ctx) =>
        ctx.memoRepository.findRevision(MEMO_ID, RevisionNumber.create(2)),
      );

      expect(found).toBeNull();
    });
  });

  it("answers an empty list for a memo that is not there", async () => {
    await withMemo(async (seam) => {
      const revisions = await seam.runUnitOfWork((ctx) =>
        ctx.memoRepository.listRevisionSummaries(MemoId.create("memo-absent")),
      );

      expect(revisions).toEqual([]);
    });
  });

  it("reports a revision row the CHECK could not have written as an integrity fault", async () => {
    await withMemo(async (seam, storage) => {
      // `actor_client_name` blank is a name no `ClientName` can hold, and
      // the table's CHECK only demands that it be non-NULL.
      insertAiRevision(storage, 2, "AI が書いた本文", "");

      const code = await codeOf(
        seam.runUnitOfWork((ctx) =>
          ctx.memoRepository.listRevisionSummaries(MEMO_ID),
        ),
      );

      expect(code).toBe("DATA_INTEGRITY_ERROR");
    });
  });

  // AC-8. `memo_revisions.body` carries no CHECK and `MemoBody` refuses a
  // blank one, so this row is the difference between the two reads made
  // observable: the projection never looks at the column, `findRevision`
  // rebuilds the whole revision from it.
  it("reads past a body no MemoBody could hold, which findRevision cannot", async () => {
    await withMemo(async (seam, storage) => {
      storage.sql.exec(
        "UPDATE memo_revisions SET body = '' WHERE memo_id = ? AND revision_number = 1",
        MEMO_ID,
      );

      const revisions = await seam.runUnitOfWork((ctx) =>
        ctx.memoRepository.listRevisionSummaries(MEMO_ID),
      );
      expect(revisions.map((revision) => revision.revisionNumber)).toEqual([1]);

      const code = await codeOf(
        seam.runUnitOfWork((ctx) =>
          ctx.memoRepository.findRevision(MEMO_ID, RevisionNumber.create(1)),
        ),
      );
      expect(code).toBe("DATA_INTEGRITY_ERROR");
    });
  });

  // AC-6. The columns are the point and no assertion about the summaries
  // can see them: selecting `body` alongside them answers the same rows.
  it("never names `body` in the statement it issues", async () => {
    await withCountedReads(async ({ repository, storage, statements }) => {
      insertMemoRow(storage, MEMO_ID);
      storage.sql.exec(
        `INSERT INTO memo_revisions (
           memo_id, revision_number, actor_type,
           actor_connection_id, actor_client_name, body, created_at
         ) VALUES (?, 1, 'user', NULL, NULL, '本文', ?)`,
        MEMO_ID,
        NOW.getTime(),
      );
      statements.length = 0;

      expect(repository.listRevisionSummaries(MEMO_ID)).toHaveLength(1);
      expect(against(statements, "memo_revisions")).toBe(1);
      expect(statements.join("\n")).not.toContain("body");
    });
  });
});

// `mapDbError` orders its branches `isCodedError` → `isRehydrationError`
// → `DatabaseError`, and the middle one rests on `RehydrationError` *not*
// being a `CodedError`. If that ever changes the branch dies silently and
// the fault leaves as a driver error, which no type or lint would catch.
describe("a stored row that cannot be rehydrated", () => {
  it("leaves as SystemError(DataIntegrityError), not a database error", async () => {
    await withMemo(async (seam, storage) => {
      // Blank is a body no `MemoBody` can hold, and the column carries no
      // CHECK that would stop the write.
      storage.sql.exec("UPDATE memos SET body = '' WHERE id = ?", MEMO_ID);

      const code = await codeOf(
        seam.runUnitOfWork((ctx) => ctx.memoRepository.findById(MEMO_ID)),
      );

      expect(code).toBe("DATA_INTEGRITY_ERROR");
    });
  });
});

// `schema.integration.test.ts` compares the list of index *names*, which
// cannot see a plan regress: every statement below still answers once
// `memos_timeline_idx` stops covering it — by scanning the user's whole
// memo table and sorting it in a temporary B-tree, once per page of an
// infinite scroll, raising nothing.
//
// Measured on the DO pool: adding one term to the index's partial
// predicate turns every plan here into `SCAN memos` +
// `USE TEMP B-TREE FOR ORDER BY`, so all three assertions turn red.
// Spelling `status = 'active'` as a bound parameter instead of a literal
// does **not** — SQLite still matched the partial index — so that is not
// what this pins.
//
// Limits — the same two the other plan assertions carry: this is measured
// on a DO holding one row and no `sqlite_stat1`, so the plan under
// gathered statistics is unmeasured, and the plan is SQLite's and
// therefore depends on the version workerd bundles.
describe("the timeline reads resolve from memos_timeline_idx", () => {
  const position = { postedAt: NOW.getTime(), id: MEMO_ID };
  const PATTERN = "%語%";

  const seeks: readonly { label: string; statement: MemoStatement }[] = [
    {
      label: "a page older than a cursor",
      statement: timelineSideStatement(position, "<", "DESC", null, 51),
    },
    {
      label: "a page newer than a cursor",
      statement: timelineSideStatement(position, ">", "ASC", null, 51),
    },
    {
      label: "the nearest memo at or before an instant",
      statement: timelineNearestStatement(NOW.getTime(), "atOrBefore", null),
    },
    {
      label: "the nearest memo after an instant",
      statement: timelineNearestStatement(NOW.getTime(), "after", null),
    },
  ];

  it.each(seeks)("resolves $label by a seek", async ({ statement }) => {
    await withMemo((_seam, storage) => {
      // workerd checks the bind count even for `EXPLAIN QUERY PLAN`; the
      // values themselves never reach the planner.
      const plan = storage.sql
        .exec<{ detail: string }>(
          `EXPLAIN QUERY PLAN ${statement.query}`,
          ...statement.bindings,
        )
        .toArray()
        .map((row) => row.detail)
        .join("\n");

      expect(plan).toContain("memos_timeline_idx");
      expect(plan).toContain("SEARCH");
      expect(plan).not.toContain("TEMP B-TREE");
    });
  });

  // The head page has no position to seek to, and the keyword filter is a
  // `LIKE` evaluated inside the index's range rather than a seek into it.
  // Both walk the index in its declared order; what neither may do is
  // leave that order and sort.
  const scans: readonly { label: string; statement: MemoStatement }[] = [
    {
      label: "the head page",
      statement: timelineSideStatement(null, "<", "DESC", null, 51),
    },
    {
      label: "a filtered head page",
      statement: timelineSideStatement(null, "<", "DESC", PATTERN, 51),
    },
    {
      label: "a filtered nearest memo",
      statement: timelineNearestStatement(NOW.getTime(), "atOrBefore", PATTERN),
    },
  ];

  it.each(scans)(
    "answers $label from the index without sorting",
    async ({ statement }) => {
      await withMemo((_seam, storage) => {
        const plan = storage.sql
          .exec<{ detail: string }>(
            `EXPLAIN QUERY PLAN ${statement.query}`,
            ...statement.bindings,
          )
          .toArray()
          .map((row) => row.detail)
          .join("\n");

        expect(plan).toContain("memos_timeline_idx");
        expect(plan).not.toContain("TEMP B-TREE");
      });
    },
  );
});

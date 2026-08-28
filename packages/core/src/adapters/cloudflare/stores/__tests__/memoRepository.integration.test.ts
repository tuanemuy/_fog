import { runInDurableObject } from "cloudflare:test";
import { isSystemError } from "@repo/core/application/errors";
import type { UserDataUnitOfWorkContext } from "@repo/core/application/execution/unitOfWork";
import { Actor, UserId } from "@repo/core/domain/identity/valueObject";
import { Memo } from "@repo/core/domain/memo/entity";
import { MemoId } from "@repo/core/domain/memo/valueObject";
import { describe, expect, it } from "vitest";
import {
  initialiseUserData,
  nextUserId,
  seamOf,
  type UnitOfWorkSeam,
} from "../../__tests__/helpers";
import {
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

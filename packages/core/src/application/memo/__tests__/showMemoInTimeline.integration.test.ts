import {
  isSystemError,
  isValidationError,
} from "@repo/core/application/errors";
import { isBusinessRuleError } from "@repo/core/domain/error";
import { describe, expect, it } from "vitest";
import { getTimeline } from "../getTimeline";
import { showMemoInTimeline } from "../showMemoInTimeline";
import {
  capture,
  inUserDataStorage,
  seedSourceDocuments,
  seedTimeline,
  trashMemo,
  withAccount,
} from "./helpers";

const DAY = 86_400_000;
const BASE = new Date("2026-07-10T00:00:00.000Z").getTime();

function series(count: number, prefix = "本文") {
  return Array.from({ length: count }, (_, index) => ({
    body: `${prefix}-${index}`,
    postedAt: new Date(BASE + index * DAY),
  }));
}

function idsOf(result: { items: readonly { id: string }[] }): string[] {
  return result.items.map((item) => item.id);
}

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("the fixture is missing a memo");
  return value;
}

describe("showMemoInTimeline (integration)", () => {
  it("returns the target in the middle of its page (TC-showMemoInTimeline-001)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(9));
    const target = required(ids[4]);

    const result = await showMemoInTimeline({
      container,
      input: { userId, memoId: target, limit: 3 },
    });

    expect(result.targetState).toBe("found");
    expect(result.targetMemoId).toBe(target);
    expect(idsOf(result)).toEqual([ids[3], target, ids[5]]);
    expect(result.olderCursor).not.toBeNull();
    expect(result.newerCursor).not.toBeNull();
    expect(result.items[0]?.sourceDocuments).toEqual([]);
  });

  // The arrival from a document's source list is the screen most likely to
  // show the trail back, so this entry resolving it is its own property and
  // not something the `getTimeline` case above can stand in for.
  it("carries the source trail on the page around the target (TC-showMemoInTimeline-006)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(3));
    const target = required(ids[1]);
    const { documentIds } = await seedSourceDocuments(container, userId, [
      { title: "会議のまとめ", sourceMemoIds: [target] },
    ]);

    const result = await showMemoInTimeline({
      container,
      input: { userId, memoId: target, limit: 3 },
    });

    expect(idsOf(result)).toEqual(ids);
    expect(result.items[1]?.sourceDocuments).toEqual([
      { documentId: documentIds[0], title: "会議のまとめ", isTrashed: false },
    ]);
    expect(result.items[0]?.sourceDocuments).toEqual([]);
  });

  it("reports the newest end with no cursor towards the present (TC-showMemoInTimeline-002)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(5));
    const target = required(ids[0]);

    const result = await showMemoInTimeline({
      container,
      input: { userId, memoId: target, limit: 3 },
    });

    expect(result.targetState).toBe("found");
    expect(idsOf(result)[0]).toBe(target);
    expect(result.newerCursor).toBeNull();
    expect(result.olderCursor).not.toBeNull();
  });

  // The budget is split before either side is read, so the newer half is
  // simply unspent here rather than handed to the older one. Pinned so
  // that redistributing it — which would be a change to what a jump lands
  // on, not a refactor — has to come through this expectation.
  it("comes back short when the target is at the newest end (TC-showMemoInTimeline-002)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(10));
    const target = required(ids[0]);

    const result = await showMemoInTimeline({
      container,
      input: { userId, memoId: target, limit: 5 },
    });

    expect(idsOf(result)).toEqual([target, ids[1], ids[2]]);
    expect(result.olderCursor).not.toBeNull();
  });

  it("reports the oldest end with no cursor towards the past (TC-showMemoInTimeline-003)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(5));
    const target = required(ids[4]);

    const result = await showMemoInTimeline({
      container,
      input: { userId, memoId: target, limit: 3 },
    });

    expect(idsOf(result)[idsOf(result).length - 1]).toBe(target);
    expect(result.olderCursor).toBeNull();
    expect(result.newerCursor).not.toBeNull();
  });

  it("returns the only memo alone, with neither cursor (TC-showMemoInTimeline-004)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(1));
    const target = required(ids[0]);

    const result = await showMemoInTimeline({
      container,
      input: { userId, memoId: target },
    });

    expect(idsOf(result)).toEqual([target]);
    expect(result.olderCursor).toBeNull();
    expect(result.newerCursor).toBeNull();
  });

  it("continues in both directions from the target (TC-showMemoInTimeline-005)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(9));
    const target = required(ids[4]);

    const result = await showMemoInTimeline({
      container,
      input: { userId, memoId: target, limit: 3 },
    });
    const newer = await getTimeline({
      container,
      input: {
        userId,
        cursor: result.newerCursor,
        direction: "newer",
        limit: 3,
      },
    });
    const older = await getTimeline({
      container,
      input: {
        userId,
        cursor: result.olderCursor,
        direction: "older",
        limit: 3,
      },
    });

    expect(idsOf(newer)).toEqual([ids[0], ids[1], ids[2]]);
    expect(idsOf(older)).toEqual([ids[6], ids[7], ids[8]]);
  });

  // The three states are an answer, not three failures: the screen has a
  // sentence for each and falls back to the ordinary timeline behind it.
  it("reports a trashed target without raising (TC-showMemoInTimeline-007)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(3));
    const target = required(ids[1]);
    await trashMemo(userId, target);

    const result = await showMemoInTimeline({
      container,
      input: { userId, memoId: target },
    });

    expect(result).toEqual({
      targetState: "trashed",
      targetMemoId: target,
      items: [],
      olderCursor: null,
      newerCursor: null,
    });
  });

  it("reports a target that is not there without raising (TC-showMemoInTimeline-008)", async () => {
    const { container, userId } = await withAccount();
    await seedTimeline(userId, series(2));

    const result = await showMemoInTimeline({
      container,
      input: { userId, memoId: "memo-does-not-exist" },
    });

    expect(result.targetState).toBe("notFound");
    expect(result.items).toEqual([]);
  });

  // Owning it is not a fact this answer can leak: the memo is in another
  // Durable Object, so it reads exactly like one that never existed.
  it("reports another account's memo as absent (TC-showMemoInTimeline-009)", async () => {
    const owner = await withAccount();
    const stranger = await withAccount();
    const ids = await seedTimeline(owner.userId, series(2));
    const target = required(ids[0]);

    const result = await showMemoInTimeline({
      container: stranger.container,
      input: { userId: stranger.userId, memoId: target },
    });

    expect(result.targetState).toBe("notFound");
  });

  it("accepts the lower bound of the page size (TC-showMemoInTimeline-010)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(3));
    const target = required(ids[1]);

    const result = await showMemoInTimeline({
      container,
      input: { userId, memoId: target, limit: 1 },
    });

    expect(result.targetState).toBe("found");
    expect(idsOf(result)).toEqual([target]);
  });

  // Against a fixture shorter than a page, the count below would hold for
  // an implementation that capped every read at some size of its own. The
  // budget arrives split around the target — 49 towards the present, the
  // target, 50 towards the past — so filling a page takes more than a page
  // of memos on both sides of it.
  it("accepts the upper bound of the page size and fills it (TC-showMemoInTimeline-010)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(101));
    const target = required(ids[50]);

    const result = await showMemoInTimeline({
      container,
      input: { userId, memoId: target, limit: 100 },
    });

    expect(result.items).toHaveLength(100);
    expect(idsOf(result)).toEqual(ids.slice(1));
    expect(idsOf(result)[49]).toBe(target);
  });

  // Checked before the lookup: an absent target must not make a malformed
  // request pass.
  it.each([
    ["below the lower bound", 0],
    ["above the upper bound", 101],
  ])(
    "refuses a page size %s even for an absent target (TC-showMemoInTimeline-011)",
    async (_label, limit) => {
      const { container, userId } = await withAccount();

      const error = await capture(() =>
        showMemoInTimeline({
          container,
          input: { userId, memoId: "memo-does-not-exist", limit },
        }),
      );

      expect(isValidationError(error)).toBe(true);
    },
  );

  it("refuses an empty memo id (TC-showMemoInTimeline-012)", async () => {
    const { container, userId } = await withAccount();

    const error = await capture(() =>
      showMemoInTimeline({ container, input: { userId, memoId: "" } }),
    );

    expect(isBusinessRuleError(error)).toBe(true);
    expect(isBusinessRuleError(error) && error.code).toBe("MEMO_INVALID_ID");
  });

  it("surfaces a storage failure as a system error (TC-showMemoInTimeline-013)", async () => {
    const { container, userId } = await withAccount();
    await inUserDataStorage(userId, (storage) => {
      storage.sql.exec("ALTER TABLE memos RENAME TO memos_hidden");
    });

    const error = await capture(() =>
      showMemoInTimeline({ container, input: { userId, memoId: "memo-1" } }),
    );

    expect(isSystemError(error)).toBe(true);
    expect(isSystemError(error) && error.code).toBe("DATABASE_ERROR");
  });
});

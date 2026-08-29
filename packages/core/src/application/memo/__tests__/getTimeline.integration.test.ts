import {
  isSystemError,
  isValidationError,
} from "@repo/core/application/errors";
import { isBusinessRuleError } from "@repo/core/domain/error";
import { describe, expect, it } from "vitest";
import { DEFAULT_TIMELINE_LIMIT, getTimeline } from "../getTimeline";
import type { SourceDocumentView } from "../view";
import {
  capture,
  hardDeleteDocument,
  inUserDataStorage,
  seedDocument,
  seedSourceDocuments,
  seedSourceLink,
  seedTimeline,
  trashMemo,
  withAccount,
} from "./helpers";

const DAY = 86_400_000;
const BASE = new Date("2026-07-22T00:00:00.000Z").getTime();

/** `count` memos, one day apart, oldest first. */
function series(
  count: number,
  prefix = "本文",
): { body: string; postedAt: Date }[] {
  return Array.from({ length: count }, (_, index) => ({
    body: `${prefix}-${index}`,
    postedAt: new Date(BASE + index * DAY),
  }));
}

function idsOf(result: { items: readonly { id: string }[] }): string[] {
  return result.items.map((item) => item.id);
}

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("the fixture is missing a row");
  return value;
}

// The order the trail comes back in is not part of the contract, so both
// sides of an expectation are put in the same one.
function byTitle(a: SourceDocumentView, b: SourceDocumentView): number {
  return a.title < b.title ? -1 : 1;
}

function trailOf(
  result: {
    items: readonly { sourceDocuments: readonly SourceDocumentView[] }[];
  },
  index: number,
): SourceDocumentView[] {
  return [...required(result.items[index]).sourceDocuments].sort(byTitle);
}

describe("getTimeline (integration)", () => {
  it("reads the newest page and hands back a cursor for the past (TC-getTimeline-001)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(5));

    const page = await getTimeline({ container, input: { userId, limit: 3 } });

    expect(idsOf(page)).toEqual(ids.slice(0, 3));
    expect(page.nextCursor).not.toBeNull();
    expect(page.items[0]?.postedAt.getTime()).toBeGreaterThan(
      page.items[2]?.postedAt.getTime() ?? 0,
    );
    expect(page.items[0]?.sourceDocuments).toEqual([]);
  });

  it("continues into the past without repeating or dropping a memo (TC-getTimeline-002)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(7));

    const first = await getTimeline({ container, input: { userId, limit: 3 } });
    const second = await getTimeline({
      container,
      input: { userId, limit: 3, cursor: first.nextCursor, direction: "older" },
    });

    expect([...idsOf(first), ...idsOf(second)]).toEqual(ids.slice(0, 6));
  });

  it("reads back towards the present from a past position (TC-getTimeline-003)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(7));

    const first = await getTimeline({ container, input: { userId, limit: 3 } });
    const older = await getTimeline({
      container,
      input: { userId, limit: 3, cursor: first.nextCursor, direction: "older" },
    });
    const newer = await getTimeline({
      container,
      input: { userId, limit: 3, cursor: older.nextCursor, direction: "newer" },
    });

    // The three memos nearest the position on its newer side, and read the
    // other way the order is still newest first.
    expect(idsOf(newer)).toEqual(ids.slice(2, 5));
    expect(newer.nextCursor).not.toBeNull();
  });

  it("reports the far end of the past with a null cursor (TC-getTimeline-004)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(4));

    const first = await getTimeline({ container, input: { userId, limit: 3 } });
    const last = await getTimeline({
      container,
      input: { userId, limit: 3, cursor: first.nextCursor, direction: "older" },
    });

    expect(idsOf(last)).toEqual([ids[3]]);
    expect(last.nextCursor).toBeNull();
  });

  it("reports the far end of the present with a null cursor (TC-getTimeline-005)", async () => {
    const { container, userId } = await withAccount();
    await seedTimeline(userId, series(4));

    const first = await getTimeline({ container, input: { userId, limit: 2 } });
    const back = await getTimeline({
      container,
      input: {
        userId,
        limit: 10,
        cursor: first.nextCursor,
        direction: "newer",
      },
    });

    expect(back.items).toHaveLength(1);
    expect(back.nextCursor).toBeNull();
  });

  // Without the id leg of the cursor, memos sharing a millisecond would
  // drift across the page boundary: some repeated, some never shown.
  it("orders memos posted in the same instant stably across a boundary (TC-getTimeline-006)", async () => {
    const { container, userId } = await withAccount();
    const sameInstant = new Date(BASE);
    const ids = await seedTimeline(
      userId,
      Array.from({ length: 6 }, (_, index) => ({
        body: `同時刻-${index}`,
        postedAt: sameInstant,
      })),
    );

    const first = await getTimeline({ container, input: { userId, limit: 3 } });
    const second = await getTimeline({
      container,
      input: { userId, limit: 3, cursor: first.nextCursor, direction: "older" },
    });

    expect([...idsOf(first), ...idsOf(second)]).toEqual(ids);
  });

  it("filters by a substring of the body (TC-getTimeline-007)", async () => {
    const { container, userId } = await withAccount();
    // Newest first, so the matching memo is the second element.
    const ids = await seedTimeline(userId, [
      { body: "買い物のメモ", postedAt: new Date(BASE) },
      { body: "関係のないメモ", postedAt: new Date(BASE + DAY) },
    ]);

    const page = await getTimeline({
      container,
      input: { userId, keyword: "買い物" },
    });

    expect(idsOf(page)).toEqual([ids[1]]);
  });

  it("treats a blank keyword as no filter at all (TC-getTimeline-008)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(3));

    const page = await getTimeline({
      container,
      input: { userId, keyword: "  " },
    });

    expect(idsOf(page)).toEqual(ids);
  });

  // The wildcards a user may type are text, not syntax: a keyword of `%`
  // must not match every memo.
  it("escapes the pattern wildcards a keyword may contain", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, [
      { body: "達成率 100% の見込み", postedAt: new Date(BASE) },
      { body: "パーセントを含まない", postedAt: new Date(BASE + DAY) },
    ]);

    const page = await getTimeline({
      container,
      input: { userId, keyword: "100%" },
    });

    expect(idsOf(page)).toEqual([ids[1]]);
  });

  it.each([
    ["a keyword nothing matches", "一致しない語", 0],
    ["an empty timeline", null, 0],
  ])(
    "answers with an empty page rather than an error for %s (TC-getTimeline-009 / 010)",
    async (_label, keyword, expected) => {
      const { container, userId } = await withAccount();
      if (keyword !== null) await seedTimeline(userId, series(2));

      const page = await getTimeline({ container, input: { userId, keyword } });

      expect(page.items).toHaveLength(expected);
      expect(page.nextCursor).toBeNull();
    },
  );

  it("carries every document a memo is a source of (TC-getTimeline-011 / 012)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(2));
    const cited = required(ids[0]);
    const { documentIds } = await seedSourceDocuments(container, userId, [
      { title: "サイト構成の方針", sourceMemoIds: [cited] },
      { title: "ロゴ検討の経緯", sourceMemoIds: [cited] },
    ]);

    const page = await getTimeline({ container, input: { userId } });

    expect(idsOf(page)[0]).toBe(cited);
    expect(trailOf(page, 0)).toEqual(
      [
        {
          documentId: required(documentIds[0]),
          title: "サイト構成の方針",
          isTrashed: false,
        },
        {
          documentId: required(documentIds[1]),
          title: "ロゴ検討の経緯",
          isTrashed: false,
        },
      ].sort(byTitle),
    );
    // The memo nothing cites keeps an empty trail: the reverse lookup is
    // per memo, not per page.
    expect(trailOf(page, 1)).toEqual([]);
  });

  it("keeps a soft-deleted document in the trail and drops a hard-deleted one (TC-getTimeline-013 / 014)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(1));
    const cited = required(ids[0]);
    const { topicId, documentIds } = await seedSourceDocuments(
      container,
      userId,
      [
        { title: "残るドキュメント", sourceMemoIds: [cited] },
        { title: "消えるドキュメント", sourceMemoIds: [cited] },
      ],
    );
    await hardDeleteDocument(userId, required(documentIds[1]));
    await seedDocument(userId, {
      id: "doc-trashed",
      topicId,
      title: "捨てたドキュメント",
      status: "trashed",
    });
    await seedSourceLink(userId, "doc-trashed", cited);

    const page = await getTimeline({ container, input: { userId } });

    expect(trailOf(page, 0)).toEqual(
      [
        {
          documentId: required(documentIds[0]),
          title: "残るドキュメント",
          isTrashed: false,
        },
        {
          documentId: "doc-trashed",
          title: "捨てたドキュメント",
          isTrashed: true,
        },
      ].sort(byTitle),
    );
  });

  it("leaves trashed memos out of the timeline (TC-getTimeline-015)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(3));
    const trashed = ids[1];
    if (trashed === undefined) throw new Error("the fixture is missing a memo");
    await trashMemo(userId, trashed);

    const page = await getTimeline({ container, input: { userId } });

    expect(idsOf(page)).toEqual([ids[0], ids[2]]);
  });

  // Isolation is structural: another user's memos are in another Durable
  // Object, so there is no predicate here that could be forgotten.
  it("cannot see another account's memos (TC-getTimeline-016)", async () => {
    const owner = await withAccount();
    const stranger = await withAccount();
    await seedTimeline(owner.userId, series(2, "自分"));
    await seedTimeline(stranger.userId, series(3, "他人"));

    const page = await getTimeline({
      container: stranger.container,
      input: { userId: stranger.userId },
    });

    expect(page.items).toHaveLength(3);
    expect(page.items.every((item) => item.body.startsWith("他人"))).toBe(true);
  });

  it.each([
    ["the lower bound", 1],
    ["the upper bound", 100],
  ])(
    "accepts %s of the page size (TC-getTimeline-017 / 018)",
    async (_label, limit) => {
      const { container, userId } = await withAccount();
      await seedTimeline(userId, series(3));

      const page = await getTimeline({ container, input: { userId, limit } });

      expect(page.items.length).toBe(Math.min(limit, 3));
    },
  );

  // Against a fixture smaller than a page, both numbers below would hold
  // for an implementation that capped every read at some size of its own.
  // The timeline has to be longer than a page for either to mean the page
  // size it names.
  it("fills the page the caller asked for, and 50 when it asked for none (TC-getTimeline-001 / 018)", async () => {
    const { container, userId } = await withAccount();
    await seedTimeline(userId, series(101));

    const asked = await getTimeline({
      container,
      input: { userId, limit: 100 },
    });
    const unasked = await getTimeline({ container, input: { userId } });

    expect(asked.items).toHaveLength(100);
    expect(unasked.items).toHaveLength(DEFAULT_TIMELINE_LIMIT);
    expect(DEFAULT_TIMELINE_LIMIT).toBe(50);
  });

  it.each([
    ["below the lower bound", 0],
    ["above the upper bound", 101],
    ["fractional", 1.5],
  ])(
    "refuses a page size %s (TC-getTimeline-019 / 020 / 021)",
    async (_label, limit) => {
      const { container, userId } = await withAccount();

      const error = await capture(() =>
        getTimeline({ container, input: { userId, limit } }),
      );

      expect(isValidationError(error)).toBe(true);
      expect(isValidationError(error) && error.code).toBe(
        "INVALID_TIMELINE_LIMIT",
      );
    },
  );

  it("refuses a cursor it cannot decode (TC-getTimeline-022)", async () => {
    const { container, userId } = await withAccount();

    const error = await capture(() =>
      getTimeline({ container, input: { userId, cursor: "not-a-cursor" } }),
    );

    expect(isValidationError(error)).toBe(true);
    expect(isValidationError(error) && error.code).toBe(
      "INVALID_TIMELINE_CURSOR",
    );
  });

  it("refuses to read towards the present without a position (TC-getTimeline-023)", async () => {
    const { container, userId } = await withAccount();

    const error = await capture(() =>
      getTimeline({ container, input: { userId, direction: "newer" } }),
    );

    expect(isValidationError(error)).toBe(true);
  });

  // The empty cursor and the undecodable one are different failures on
  // purpose: one breaks the value's own invariant, the other is a request
  // the adapter cannot serve.
  it("refuses an empty cursor as a broken invariant (TC-getTimeline-024)", async () => {
    const { container, userId } = await withAccount();

    const error = await capture(() =>
      getTimeline({ container, input: { userId, cursor: "" } }),
    );

    expect(isBusinessRuleError(error)).toBe(true);
    expect(isBusinessRuleError(error) && error.code).toBe(
      "MEMO_INVALID_CURSOR",
    );
  });

  it("surfaces a storage failure as a system error (TC-getTimeline-025)", async () => {
    const { container, userId } = await withAccount();
    await inUserDataStorage(userId, (storage) => {
      storage.sql.exec("ALTER TABLE memos RENAME TO memos_hidden");
    });

    const error = await capture(() =>
      getTimeline({ container, input: { userId } }),
    );

    expect(isSystemError(error)).toBe(true);
    expect(isSystemError(error) && error.code).toBe("DATABASE_ERROR");
  });
});

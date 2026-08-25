import {
  isSystemError,
  isValidationError,
} from "@repo/core/application/errors";
import { describe, expect, it } from "vitest";
import { getTimeline } from "../getTimeline";
import { jumpToDate } from "../jumpToDate";
import {
  capture,
  inUserDataStorage,
  seedTimeline,
  trashMemo,
  withAccount,
} from "./helpers";

const DAY = 86_400_000;
const BASE = new Date("2026-07-10T00:00:00.000Z").getTime();

/** `count` memos, one day apart from `BASE`, oldest first. */
function series(count: number, prefix = "本文") {
  return Array.from({ length: count }, (_, index) => ({
    body: `${prefix}-${index}`,
    postedAt: new Date(BASE + index * DAY),
  }));
}

function dayOf(index: number): Date {
  return new Date(BASE + index * DAY);
}

/** The last instant of a day — what the screen sends for a chosen date. */
function endOfDay(index: number): Date {
  return new Date(BASE + (index + 1) * DAY - 1);
}

function idsOf(result: { items: readonly { id: string }[] }): string[] {
  return result.items.map((item) => item.id);
}

describe("jumpToDate (integration)", () => {
  it("lands on the day and hands back a cursor for each direction (TC-jumpToDate-001)", async () => {
    const { container, userId } = await withAccount();
    // Newest first: index 8 is the newest of nine.
    const ids = await seedTimeline(userId, series(9));

    const page = await jumpToDate({
      container,
      input: { userId, date: dayOf(4), limit: 3 },
    });

    // The anchor sits in the middle of its page, not at the top of it.
    expect(idsOf(page)).toEqual([ids[3], ids[4], ids[5]]);
    expect(page.olderCursor).not.toBeNull();
    expect(page.newerCursor).not.toBeNull();
    expect(page.items[0]?.sourceDocuments).toEqual([]);
  });

  it("continues in both directions from where it landed (TC-jumpToDate-002)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(9));

    const page = await jumpToDate({
      container,
      input: { userId, date: dayOf(4), limit: 3 },
    });
    const older = await getTimeline({
      container,
      input: { userId, cursor: page.olderCursor, direction: "older", limit: 3 },
    });
    const newer = await getTimeline({
      container,
      input: { userId, cursor: page.newerCursor, direction: "newer", limit: 3 },
    });

    expect(idsOf(newer)).toEqual([ids[0], ids[1], ids[2]]);
    expect(idsOf(older)).toEqual([ids[6], ids[7], ids[8]]);
  });

  // `limit: 1` degenerates to the anchor alone, so `items` names the memo
  // the jump landed on and nothing else. Asserting a non-empty page would
  // stay green for an implementation that always answers with the newest
  // memo, which is the whole of what these three rules rule out.
  it("prefers the chosen day over a nearer memo outside it (TC-jumpToDate-003)", async () => {
    const { container, userId } = await withAccount();
    // 30 minutes past midnight is nearer to the end of day 0 than 08:00
    // that morning is, and still belongs to the next day.
    const ids = await seedTimeline(userId, [
      { body: "その日の朝", postedAt: new Date(BASE + 8 * 3_600_000) },
      { body: "翌日の未明", postedAt: new Date(BASE + DAY + 1_800_000) },
    ]);

    const page = await jumpToDate({
      container,
      input: { userId, date: endOfDay(0), limit: 1 },
    });

    expect(idsOf(page)).toEqual([ids[1]]);
  });

  it("falls back to the nearest memo when the day holds none (TC-jumpToDate-003)", async () => {
    const { container, userId } = await withAccount();
    // Days 2 and 3 hold nothing, so day 4 is a day and a millisecond
    // ahead while day 1 is two days and a millisecond behind.
    const ids = await seedTimeline(userId, [
      { body: "本文-0", postedAt: dayOf(0) },
      { body: "本文-1", postedAt: dayOf(1) },
      { body: "本文-4", postedAt: dayOf(4) },
    ]);

    const page = await jumpToDate({
      container,
      input: { userId, date: endOfDay(2), limit: 1 },
    });

    expect(idsOf(page)).toEqual([ids[0]]);
  });

  it("takes the newer memo when both sides are equally far (TC-jumpToDate-003)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, [
      { body: "古い側", postedAt: dayOf(0) },
      { body: "新しい側", postedAt: dayOf(4) },
    ]);

    const page = await jumpToDate({
      container,
      input: { userId, date: dayOf(2), limit: 1 },
    });

    expect(idsOf(page)).toEqual([ids[0]]);
  });

  it("lands on the oldest memo for a date before every one (TC-jumpToDate-004)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(5));

    const page = await jumpToDate({
      container,
      input: { userId, date: endOfDay(-5), limit: 1 },
    });

    expect(idsOf(page)).toEqual([ids[4]]);
  });

  it("lands on the newest memo for a date after every one (TC-jumpToDate-005)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(5));

    const page = await jumpToDate({
      container,
      input: { userId, date: endOfDay(20), limit: 1 },
    });

    expect(idsOf(page)).toEqual([ids[0]]);
  });

  it("answers an empty timeline with nothing rather than an error (TC-jumpToDate-006)", async () => {
    const { container, userId } = await withAccount();

    const page = await jumpToDate({
      container,
      input: { userId, date: dayOf(2) },
    });

    expect(page.items).toEqual([]);
    expect(page.olderCursor).toBeNull();
    expect(page.newerCursor).toBeNull();
  });

  it("stays inside the filter when jumping while filtered (TC-jumpToDate-007)", async () => {
    const { container, userId } = await withAccount();
    await seedTimeline(userId, [
      { body: "打ち合わせ-0", postedAt: dayOf(0) },
      { body: "関係ない-1", postedAt: dayOf(1) },
      { body: "打ち合わせ-2", postedAt: dayOf(2) },
      { body: "関係ない-3", postedAt: dayOf(3) },
      { body: "打ち合わせ-4", postedAt: dayOf(4) },
    ]);

    const page = await jumpToDate({
      container,
      input: { userId, date: dayOf(2), keyword: "打ち合わせ", limit: 10 },
    });

    expect(page.items.map((item) => item.body)).toEqual([
      "打ち合わせ-4",
      "打ち合わせ-2",
      "打ち合わせ-0",
    ]);
  });

  it("answers nothing when the filter matches nothing (TC-jumpToDate-008)", async () => {
    const { container, userId } = await withAccount();
    await seedTimeline(userId, series(3));

    const page = await jumpToDate({
      container,
      input: { userId, date: dayOf(1), keyword: "一致しない語" },
    });

    expect(page.items).toEqual([]);
    expect(page.olderCursor).toBeNull();
    expect(page.newerCursor).toBeNull();
  });

  it("leaves trashed memos out of the page it lands on (TC-jumpToDate-010)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(3));
    const trashed = ids[1];
    if (trashed === undefined) throw new Error("the fixture is missing a memo");
    await trashMemo(userId, trashed);

    const page = await jumpToDate({
      container,
      input: { userId, date: dayOf(1), limit: 10 },
    });

    expect(idsOf(page)).toEqual([ids[0], ids[2]]);
  });

  it("lands on the caller's own nearest memo, never another account's (TC-jumpToDate-011)", async () => {
    const owner = await withAccount();
    const stranger = await withAccount();
    await seedTimeline(owner.userId, series(3, "他人"));
    await seedTimeline(stranger.userId, [
      { body: "自分のメモ", postedAt: dayOf(10) },
    ]);

    const page = await jumpToDate({
      container: stranger.container,
      input: { userId: stranger.userId, date: dayOf(1) },
    });

    expect(page.items.map((item) => item.body)).toEqual(["自分のメモ"]);
  });

  it.each([
    ["the lower bound", 1],
    ["the upper bound", 100],
  ])(
    "accepts %s of the page size (TC-jumpToDate-012 / 013)",
    async (_label, limit) => {
      const { container, userId } = await withAccount();
      await seedTimeline(userId, series(3));

      const page = await jumpToDate({
        container,
        input: { userId, date: dayOf(1), limit },
      });

      expect(page.items.length).toBe(Math.min(limit, 3));
    },
  );

  it.each([
    ["below the lower bound", 0],
    ["above the upper bound", 101],
  ])("refuses a page size %s (TC-jumpToDate-014)", async (_label, limit) => {
    const { container, userId } = await withAccount();
    await seedTimeline(userId, series(2));

    const error = await capture(() =>
      jumpToDate({ container, input: { userId, date: dayOf(1), limit } }),
    );

    expect(isValidationError(error)).toBe(true);
  });

  // An unparsed `Date` is `NaN` rather than a throw, so it would otherwise
  // cross the boundary as a number nobody can seek to.
  it("refuses an invalid date (TC-jumpToDate-015)", async () => {
    const { container, userId } = await withAccount();

    const error = await capture(() =>
      jumpToDate({
        container,
        input: { userId, date: new Date("not a date") },
      }),
    );

    expect(isValidationError(error)).toBe(true);
    expect(isValidationError(error) && error.code).toBe("INVALID_DATE");
  });

  it("surfaces a storage failure as a system error (TC-jumpToDate-016)", async () => {
    const { container, userId } = await withAccount();
    await inUserDataStorage(userId, (storage) => {
      storage.sql.exec("ALTER TABLE memos RENAME TO memos_hidden");
    });

    const error = await capture(() =>
      jumpToDate({ container, input: { userId, date: dayOf(1) } }),
    );

    expect(isSystemError(error)).toBe(true);
    expect(isSystemError(error) && error.code).toBe("DATABASE_ERROR");
  });
});

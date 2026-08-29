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
  seedSourceDocuments,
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

/**
 * The same instant, built the way the screen builds it.
 *
 * `apps/web/app/components/timeline/format.ts#endOfDay` closes the picked
 * day at 23:59:59.999 of the display zone, whose offset Japan holds all
 * year. `@repo/core` cannot import the app, so the rule is repeated here
 * rather than shared; the two halves of the seam are held by the case
 * below and by `format.test.ts`'s "closes a window of exactly the day it
 * names", one on each side of it.
 */
function endOfDisplayDay(day: string): Date {
  return new Date(`${day}T23:59:59.999+09:00`);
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

  // The same projection as `getTimeline`, but reached through a different
  // entry: a jump that resolved its page without the reverse lookup would
  // leave the trail off exactly this one screen.
  it("carries the source trail on the page it lands on (TC-jumpToDate-009)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(3));
    const cited = ids[1];
    if (cited === undefined) throw new Error("the fixture is missing a memo");
    const { documentIds } = await seedSourceDocuments(container, userId, [
      { title: "会議のまとめ", sourceMemoIds: [cited] },
    ]);

    const page = await jumpToDate({
      container,
      input: { userId, date: dayOf(1), limit: 3 },
    });

    expect(idsOf(page)).toEqual(ids);
    expect(page.items[1]?.sourceDocuments).toEqual([
      { documentId: documentIds[0], title: "会議のまとめ", isTrashed: false },
    ]);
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
    // Day 2 holds nothing, so each side is measured from the edge of it
    // they lie beyond: day 1 ends just under a day before day 2 begins,
    // day 5 begins just over two days after it ends.
    const ids = await seedTimeline(userId, [
      { body: "本文-0", postedAt: dayOf(0) },
      { body: "本文-1", postedAt: dayOf(1) },
      { body: "本文-5", postedAt: dayOf(5) },
    ]);

    const page = await jumpToDate({
      container,
      input: { userId, date: endOfDay(2), limit: 1 },
    });

    expect(idsOf(page)).toEqual([ids[1]]);
  });

  // Measured from the instant sent instead, every memo before the chosen
  // day would carry the day's own 24 hours, and an adjacent day on each
  // side would resolve to the newer one however close the older was.
  it("measures the fallback from the day, not from the instant sent (TC-jumpToDate-003)", async () => {
    const { container, userId } = await withAccount();
    const at = endOfDay(2);
    const ids = await seedTimeline(userId, [
      { body: "直前", postedAt: new Date(at.getTime() - DAY - 60_000) },
      { body: "翌日の夜", postedAt: new Date(at.getTime() + 23 * 3_600_000) },
    ]);

    const page = await jumpToDate({
      container,
      input: { userId, date: at, limit: 1 },
    });

    expect(idsOf(page)).toEqual([ids[1]]);
  });

  // The tightest tie there is, and the one that says which edge the older
  // side is measured from: the day is `(at - 24h, at]`, so a memo at
  // `at - 24h` is one millisecond before the day begins exactly as a memo
  // at `at + 1` is one millisecond after it ends. Measuring the older side
  // from the excluded edge instead scores it zero and hands the tie to the
  // older memo, which is the rule read backwards.
  it("takes the newer memo when each is a millisecond outside the day (TC-jumpToDate-003)", async () => {
    const { container, userId } = await withAccount();
    const at = endOfDay(2);
    const ids = await seedTimeline(userId, [
      { body: "古い側", postedAt: new Date(at.getTime() - DAY) },
      { body: "新しい側", postedAt: new Date(at.getTime() + 1) },
    ]);

    const page = await jumpToDate({
      container,
      input: { userId, date: at, limit: 1 },
    });

    expect(idsOf(page)).toEqual([ids[0]]);
  });

  // The window the day rule reads is `(at - 24h, at]`, so the chosen
  // day's first instant is inside it and the previous day's last instant
  // belongs to the day before. The memo a millisecond past the day is
  // nearer to the instant sent than either, which is what the window has
  // to overrule.
  it("draws the day's edge between the two instants that share it (TC-jumpToDate-003)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, [
      { body: "前日の終わり", postedAt: new Date(dayOf(2).getTime() - 1) },
      { body: "その日の始まり", postedAt: dayOf(2) },
      { body: "翌日の始まり", postedAt: dayOf(3) },
    ]);

    const chosen = await jumpToDate({
      container,
      input: { userId, date: endOfDay(2), limit: 1 },
    });
    const previous = await jumpToDate({
      container,
      input: { userId, date: endOfDay(1), limit: 1 },
    });

    expect(idsOf(chosen)).toEqual([ids[1]]);
    expect(idsOf(previous)).toEqual([ids[2]]);
  });

  // The landing day is a property of two modules together: the screen
  // sends the day's last instant in the display zone and the repository
  // reads the 24 hours ending there. Sending the day's *first* instant
  // would move that window onto the day before, and both suites would
  // stay green while the jump landed a day off.
  it("lands on the display-zone day the screen picked (TC-jumpToDate-003)", async () => {
    const { container, userId } = await withAccount();
    // 01:30 on 7/22 in Tokyo, and 19:00 on 7/21. Read in UTC the first of
    // them falls on 7/21, so a window built there lands on the second.
    const ids = await seedTimeline(userId, [
      { body: "7月21日の夜", postedAt: new Date("2026-07-21T10:00:00.000Z") },
      { body: "7月22日の未明", postedAt: new Date("2026-07-21T16:30:00.000Z") },
    ]);

    const page = await jumpToDate({
      container,
      input: { userId, date: endOfDisplayDay("2026-07-22"), limit: 1 },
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

  it("accepts the lower bound of the page size (TC-jumpToDate-012)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(3));

    const page = await jumpToDate({
      container,
      input: { userId, date: dayOf(1), limit: 1 },
    });

    expect(idsOf(page)).toEqual([ids[1]]);
  });

  // Against a fixture shorter than a page, the count below would hold for
  // an implementation that capped every read at some size of its own. What
  // fills a page here is a budget split around the anchor — 49 towards the
  // present, the anchor, 50 towards the past — and only a timeline with
  // more than a page of memos on both sides of the anchor measures it.
  it("accepts the upper bound of the page size and fills it (TC-jumpToDate-013)", async () => {
    const { container, userId } = await withAccount();
    const ids = await seedTimeline(userId, series(101));

    const page = await jumpToDate({
      container,
      input: { userId, date: dayOf(50), limit: 100 },
    });

    expect(page.items).toHaveLength(100);
    expect(idsOf(page)).toEqual(ids.slice(1));
    expect(idsOf(page)[49]).toBe(ids[50]);
  });

  it.each([
    ["below the lower bound", 0],
    ["above the upper bound", 101],
  ])("refuses a page size %s (TC-jumpToDate-014)", async (_label, limit) => {
    // Thrown at on an empty timeline, where no anchor resolves: the check
    // has to precede that early return, or a date jump asked for a page
    // size nobody may ask for would answer with a page instead.
    const { container, userId } = await withAccount();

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

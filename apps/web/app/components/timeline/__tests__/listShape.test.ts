import type { TimelineItemView } from "@repo/core/application/memo/view";
import { describe, expect, it } from "vitest";
import {
  dayJumpAnchor,
  groupByDay,
  mergeTimelineItems,
  selectTimelineBody,
  timelineNotice,
} from "../format";
import { type TimelineView, toTimelineView } from "../schema";

function item(id: string, iso: string): TimelineItemView {
  const at = new Date(iso);
  return {
    id,
    body: id,
    postedAt: at,
    updatedAt: at,
    latestRevisionNumber: 1,
    version: 0,
    sourceDocuments: [],
  };
}

const NOW = new Date("2026-07-22T04:00:00.000Z");

describe("groupByDay", () => {
  // The guarantee the usecase deliberately does not make: the server pages
  // the list by count, so a day is split across two reads whenever it holds
  // more memos than a page does, and only the assembled list can see that.
  it("keeps one day in one heading across a page boundary", () => {
    const firstPage = [
      item("a", "2026-07-22T04:00:00.000Z"),
      item("b", "2026-07-22T01:00:00.000Z"),
    ];
    const secondPage = [
      item("c", "2026-07-21T23:00:00.000Z"),
      item("d", "2026-07-21T10:00:00.000Z"),
    ];

    const groups = groupByDay([...firstPage, ...secondPage], NOW);

    expect(groups.map((group) => group.key)).toEqual([
      "2026-07-22",
      "2026-07-21",
    ]);
    expect(groups[0]?.items.map((entry) => entry.id)).toEqual(["a", "b", "c"]);
    expect(groups[1]?.items.map((entry) => entry.id)).toEqual(["d"]);
  });

  it("splits where the day changes", () => {
    const groups = groupByDay(
      [
        item("a", "2026-07-21T23:00:00.000Z"),
        item("b", "2026-07-21T10:00:00.000Z"),
      ],
      NOW,
    );

    expect(groups).toHaveLength(2);
    expect(groups.map((group) => group.label)).toEqual([
      "2026年7月22日",
      "2026年7月21日",
    ]);
    expect(groups.map((group) => group.sub)).toEqual(["今日", "昨日"]);
  });

  it("puts a memo posted now in the first group with the rest of today", () => {
    const groups = groupByDay(
      [
        item("pending:1", "2026-07-22T05:00:00.000Z"),
        item("a", "2026-07-22T04:00:00.000Z"),
        item("b", "2026-07-21T10:00:00.000Z"),
      ],
      NOW,
    );

    expect(groups[0]?.items.map((entry) => entry.id)).toEqual([
      "pending:1",
      "a",
    ]);
  });

  it("has no groups for an empty list", () => {
    expect(groupByDay([], NOW)).toEqual([]);
  });
});

// The page a jump returns is centred on its anchor, so without a landing
// point the reader arrives above the day they picked.
describe("dayJumpAnchor", () => {
  it("lands on the day itself when the page contains it", () => {
    const items = [
      item("newer", "2026-07-23T04:00:00.000Z"),
      item("onTheDay", "2026-07-22T04:00:00.000Z"),
      item("older", "2026-07-20T04:00:00.000Z"),
    ];

    expect(dayJumpAnchor(items, "2026-07-22")).toBe("day-2026-07-22");
  });

  it("lands on the nearest memo when the day holds none", () => {
    const items = [
      item("newer", "2026-07-25T04:00:00.000Z"),
      item("nearest", "2026-07-23T04:00:00.000Z"),
      item("older", "2026-07-19T04:00:00.000Z"),
    ];

    expect(dayJumpAnchor(items, "2026-07-22")).toBe("memo-nearest");
  });

  // The same preference the repository anchors with, so the two agree on
  // which side of an equidistant pair is "closest". The day runs from
  // 2026-07-21T15:00:00.000Z to 2026-07-22T14:59:59.999Z, and each memo
  // below sits a day beyond one of those edges.
  it("takes the newer of two equidistant memos", () => {
    const items = [
      item("after", "2026-07-23T14:59:59.999Z"),
      item("before", "2026-07-20T14:59:59.999Z"),
    ];

    expect(dayJumpAnchor(items, "2026-07-22")).toBe("memo-after");
  });

  // The day is half-open: its last instant belongs to it and the instant a
  // day before that does not, so a memo sitting on that lower edge is one
  // millisecond outside — the same distance as one at the anchor plus a
  // millisecond, and the tie goes to the newer side.
  it("takes the newer memo when each is a millisecond outside the day", () => {
    const items = [
      item("after", "2026-07-22T15:00:00.000Z"),
      item("before", "2026-07-21T14:59:59.999Z"),
    ];

    expect(dayJumpAnchor(items, "2026-07-22")).toBe("memo-after");
  });

  // Measured from the last instant of the day instead, the older memo
  // would carry the day's own 24 hours and lose to anything within a day
  // on the other side — which is not what the repository does.
  it("measures each side from the day rather than from its last instant", () => {
    const items = [
      item("after", "2026-07-23T13:59:59.999Z"),
      item("before", "2026-07-21T14:59:00.000Z"),
    ];

    expect(dayJumpAnchor(items, "2026-07-22")).toBe("memo-before");
  });

  it("has nowhere to land in an empty page", () => {
    expect(dayJumpAnchor([], "2026-07-22")).toBeNull();
  });

  it("has nowhere to land for a day that does not exist", () => {
    const items = [item("a", "2026-07-22T04:00:00.000Z")];
    expect(dayJumpAnchor(items, "2026-13-45")).toBeNull();
  });
});

describe("mergeTimelineItems", () => {
  // A post shifts the head page by one, so the memo that was last in the
  // previous page is in neither the new page nor any page read after it.
  it("keeps the memo a refetched head page pushed off its tail", () => {
    const previous = [
      item("m3", "2026-07-22T03:00:00.000Z"),
      item("m2", "2026-07-22T02:00:00.000Z"),
      item("m1", "2026-07-22T01:00:00.000Z"),
    ];
    const seed = [
      item("m4", "2026-07-22T04:00:00.000Z"),
      item("m3", "2026-07-22T03:00:00.000Z"),
      item("m2", "2026-07-22T02:00:00.000Z"),
    ];

    expect(mergeTimelineItems(seed, previous).map((entry) => entry.id)).toEqual(
      ["m4", "m3", "m2", "m1"],
    );
  });

  it("shows a memo present in both exactly once", () => {
    const shared = item("m2", "2026-07-22T02:00:00.000Z");
    const merged = mergeTimelineItems(
      [item("m3", "2026-07-22T03:00:00.000Z"), shared],
      [shared, item("m1", "2026-07-22T01:00:00.000Z")],
    );

    expect(merged.map((entry) => entry.id)).toEqual(["m3", "m2", "m1"]);
  });

  it("breaks a tie in postedAt by descending id, as the cursor does", () => {
    const shared = item("m0", "2026-07-22T03:00:00.000Z");
    const merged = mergeTimelineItems(
      [shared, item("a", "2026-07-22T02:00:00.000Z")],
      [shared, item("b", "2026-07-22T02:00:00.000Z")],
    );

    expect(merged.map((entry) => entry.id)).toEqual(["m0", "b", "a"]);
  });

  it("is the seed itself when nothing was read before it", () => {
    const seed = [item("m1", "2026-07-22T01:00:00.000Z")];
    expect(mergeTimelineItems(seed, [])).toBe(seed);
  });

  // Two lists with nothing in common do not meet, so joining them would
  // put a gap between them that no later read reaches — the cursor
  // continues from the tail of what was already read.
  it("drops what was read before when the seed does not reach it", () => {
    const previous = [
      item("m2", "2026-07-22T02:00:00.000Z"),
      item("m1", "2026-07-22T01:00:00.000Z"),
    ];
    const seed = [
      item("m9", "2026-07-22T09:00:00.000Z"),
      item("m8", "2026-07-22T08:00:00.000Z"),
    ];

    expect(mergeTimelineItems(seed, previous)).toBe(seed);
  });
});

describe("selectTimelineBody", () => {
  const head: TimelineView = toTimelineView({});
  const filtered: TimelineView = toTimelineView({ keyword: "memo" });
  const jumped: TimelineView = toTimelineView({ date: "2026-07-22" });
  const jumpedAndFiltered: TimelineView = toTimelineView({
    date: "2026-07-22",
    keyword: "memo",
  });
  const arrival: TimelineView = toTimelineView({ memoId: "m1" });

  it.each([
    ["a page with memos in it", 3, head, null, "list"],
    ["nothing written yet", 0, head, null, "empty"],
    ["a filter that matched nothing", 0, filtered, null, "noMatch"],
    // A jump narrows nothing on its own — it falls back to the nearest
    // memo anywhere — so an empty one means an empty timeline, and only
    // the keyword beside it can make the page a filtered one.
    ["a jump with nothing to land on", 0, jumped, null, "empty"],
    [
      "a jump inside a filter that matched nothing",
      0,
      jumpedAndFiltered,
      null,
      "noMatch",
    ],
    // The fallback read is the plain timeline, so its emptiness is the
    // plain one — telling a reader their filter matched nothing when they
    // followed a link to a deleted memo would name a filter they never set.
    ["a fallback for a trashed memo", 0, arrival, "trashed", "empty"],
    ["a fallback for a memo that is gone", 0, arrival, "notFound", "empty"],
    ["a fallback that found memos", 12, arrival, "notFound", "list"],
    ["an arrival that landed", 12, arrival, "found", "list"],
  ] as const)("answers %s", (_label, count, view, state, expected) => {
    expect(selectTimelineBody(count, view, state)).toBe(expected);
  });
});

describe("timelineNotice", () => {
  it.each(["trashed", "notFound"] as const)(
    "promises the plain timeline for %s",
    (state) => {
      expect(timelineNotice(state)).toContain("通常のタイムライン");
    },
  );

  it.each([["found"], [null]] as const)("says nothing for %s", (state) => {
    expect(timelineNotice(state)).toBeNull();
  });
});

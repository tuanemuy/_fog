import type { TimelineItemView } from "@repo/core/application/memo/view";
import { describe, expect, it } from "vitest";
import { appendPage, type ListState, rebaseList, seedList } from "../listState";
import type { TimelineSeed } from "../types";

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

const m = {
  m5: item("m5", "2026-07-22T05:00:00.000Z"),
  m4: item("m4", "2026-07-22T04:00:00.000Z"),
  m3: item("m3", "2026-07-22T03:00:00.000Z"),
  m2: item("m2", "2026-07-22T02:00:00.000Z"),
  m1: item("m1", "2026-07-22T01:00:00.000Z"),
};

function seed(
  items: readonly TimelineItemView[],
  cursors: { older?: string | null; newer?: string | null } = {},
): TimelineSeed {
  return {
    items,
    olderCursor: cursors.older ?? null,
    newerCursor: cursors.newer ?? null,
    targetMemoId: null,
    targetState: null,
  };
}

function ids(state: ListState): string[] {
  return state.items.map((entry) => entry.id);
}

describe("rebaseList", () => {
  // A different key is a different population: the pages read on the
  // client continue a list this seed is not part of, and joining them
  // would show memos the view excludes.
  it("drops what was read when the view changed", () => {
    const current = appendPage(
      seedList("head", seed([m.m5, m.m4], { older: "c:m4" })),
      "head",
      "older",
      { items: [m.m3], nextCursor: "c:m3" },
    );
    const next = seed([m.m2], { older: "c:m2", newer: "c:m2n" });

    const rebased = rebaseList(current, "keyword:memo", next);

    expect(rebased.key).toBe("keyword:memo");
    expect(ids(rebased)).toEqual(["m2"]);
    expect(rebased.olderCursor).toBe("c:m2");
    expect(rebased.newerCursor).toBe("c:m2n");
  });

  // The `router.invalidate()` after a post: the seed is one page, the
  // reader is ten pages down. Taking the seed's older cursor here would
  // re-read the pages already on screen.
  it("keeps the current older cursor when the list runs past the seed", () => {
    const current = appendPage(
      seedList(
        "date:2026-07-22",
        seed([m.m4, m.m3], { older: "c:m3", newer: "c:m4n" }),
      ),
      "date:2026-07-22",
      "older",
      { items: [m.m2, m.m1], nextCursor: "c:m1" },
    );
    const next = seed([m.m5, m.m4], { older: "c:m4", newer: "c:m5n" });

    const rebased = rebaseList(current, "date:2026-07-22", next);

    expect(ids(rebased)).toEqual(["m5", "m4", "m3", "m2", "m1"]);
    expect(rebased.olderCursor).toBe("c:m1");
    // The seed does reach the head of the merged list, so its own newer
    // cursor is the one that continues it.
    expect(rebased.newerCursor).toBe("c:m5n");
  });

  it("takes the seed's older cursor when the seed reaches the tail", () => {
    const current = seedList("head", seed([m.m4, m.m3], { older: "c:m3" }));
    const next = seed([m.m5, m.m4, m.m3], { older: "c:m3-refetched" });

    const rebased = rebaseList(current, "head", next);

    expect(ids(rebased)).toEqual(["m5", "m4", "m3"]);
    expect(rebased.olderCursor).toBe("c:m3-refetched");
  });

  // The mirror case on the other end: a date view whose newer side was
  // continued by the button sits above the seed, so the seed's newer
  // cursor would re-read what is already at the top.
  it("keeps the current newer cursor when the list starts above the seed", () => {
    const current = appendPage(
      seedList("date:2026-07-22", seed([m.m3, m.m2], { newer: "c:m3n" })),
      "date:2026-07-22",
      "newer",
      { items: [m.m5, m.m4], nextCursor: "c:m5n" },
    );
    const next = seed([m.m3, m.m2], { newer: "c:m3n", older: "c:m2" });

    const rebased = rebaseList(current, "date:2026-07-22", next);

    expect(ids(rebased)).toEqual(["m5", "m4", "m3", "m2"]);
    expect(rebased.newerCursor).toBe("c:m5n");
    expect(rebased.olderCursor).toBe("c:m2");
  });

  // Everything held was written after the seed's range — the two lists do
  // not meet — so `mergeTimelineItems` keeps only the seed, and the
  // cursors have to follow it rather than continue a list that is gone.
  it("follows the seed's cursors when the merge dropped what was read", () => {
    const current = seedList("head", seed([m.m2, m.m1], { older: "c:m1" }));
    const next = seed([m.m5, m.m4], { older: "c:m4", newer: "c:m5n" });

    const rebased = rebaseList(current, "head", next);

    expect(ids(rebased)).toEqual(["m5", "m4"]);
    expect(rebased.olderCursor).toBe("c:m4");
    expect(rebased.newerCursor).toBe("c:m5n");
  });

  // An emptied timeline — every memo trashed elsewhere — must not leave
  // the previous list on screen with a cursor pointing into it.
  it("replaces the list when the seed came back empty", () => {
    const current = seedList("head", seed([m.m2, m.m1], { older: "c:m1" }));

    const rebased = rebaseList(current, "head", seed([]));

    expect(ids(rebased)).toEqual([]);
    expect(rebased.olderCursor).toBeNull();
  });
});

describe("appendPage", () => {
  // A memo posted between the two reads shifts the page boundary by one,
  // so the continuation repeats the memo that was last on screen.
  it("appends an older page to the tail without repeating what is held", () => {
    const current = seedList("head", seed([m.m5, m.m4], { older: "c:m4" }));

    const next = appendPage(current, "head", "older", {
      items: [m.m4, m.m3, m.m2],
      nextCursor: "c:m2",
    });

    expect(ids(next)).toEqual(["m5", "m4", "m3", "m2"]);
    expect(next.olderCursor).toBe("c:m2");
  });

  it("prepends a newer page and moves only the newer cursor", () => {
    const current = seedList(
      "date:2026-07-22",
      seed([m.m3, m.m2], { older: "c:m2", newer: "c:m3n" }),
    );

    const next = appendPage(current, "date:2026-07-22", "newer", {
      items: [m.m5, m.m4, m.m3],
      nextCursor: "c:m5n",
    });

    expect(ids(next)).toEqual(["m5", "m4", "m3", "m2"]);
    expect(next.newerCursor).toBe("c:m5n");
    expect(next.olderCursor).toBe("c:m2");
  });

  // Reaching the end of the timeline is a `null` cursor, and it has to be
  // written through or the sentinel asks for the same page for ever.
  it("disarms its own end when the page has no continuation", () => {
    const current = seedList("head", seed([m.m5], { older: "c:m5" }));

    const next = appendPage(current, "head", "older", {
      items: [m.m4],
      nextCursor: null,
    });

    expect(next.olderCursor).toBeNull();
  });

  // The read was issued against the unfiltered head and the reader filtered
  // while it was in flight. Its memos do not match the filter, and its
  // cursor walks the unfiltered list, so the arrival is not a continuation
  // of anything on screen.
  it("drops a page read for a view the list has left", () => {
    const filtered = seedList(
      "head:検索語",
      seed([m.m5, m.m4], { older: "c:m4-filtered" }),
    );

    const next = appendPage(filtered, "head", "older", {
      items: [m.m3, m.m2],
      nextCursor: "c:m2-unfiltered",
    });

    expect(next).toBe(filtered);
    expect(ids(next)).toEqual(["m5", "m4"]);
    expect(next.olderCursor).toBe("c:m4-filtered");
  });

  // The mirror on the other end: a jump left while its newer side was
  // being read must not have the arriving page prepended to the list that
  // replaced it.
  it("drops a newer page read for a view the list has left", () => {
    const head = seedList("head", seed([m.m3, m.m2], { newer: "c:m3n" }));

    const next = appendPage(head, "date:2026-07-22", "newer", {
      items: [m.m5, m.m4],
      nextCursor: "c:m5n-jump",
    });

    expect(next).toBe(head);
    expect(ids(next)).toEqual(["m3", "m2"]);
    expect(next.newerCursor).toBe("c:m3n");
  });
});

import { describe, expect, it } from "vitest";
import {
  postMemoSchema,
  timelineViewKey,
  toTimelineView,
  viewDate,
  viewKeyword,
} from "../schema";

// The URL admits any combination of its three fields; the derivation below
// is where they stop being independent, so it is where the exclusivity has
// to be observable.
describe("toTimelineView", () => {
  it("reads the plain head when the URL says nothing", () => {
    expect(toTimelineView({})).toEqual({ mode: "head", keyword: null });
  });

  it("carries a keyword into the head view", () => {
    expect(toTimelineView({ keyword: "memo" })).toEqual({
      mode: "head",
      keyword: "memo",
    });
  });

  it.each([
    ["blank", "   "],
    ["empty", ""],
  ])("treats a %s keyword as no filter", (_label, keyword) => {
    expect(toTimelineView({ keyword })).toEqual({
      mode: "head",
      keyword: null,
    });
  });

  it("trims a keyword before it becomes a filter", () => {
    expect(viewKeyword(toTimelineView({ keyword: " memo " }))).toBe("memo");
  });

  it("keeps the keyword alongside a date", () => {
    expect(toTimelineView({ date: "2026-07-22", keyword: "memo" })).toEqual({
      mode: "date",
      date: "2026-07-22",
      keyword: "memo",
    });
  });

  // ADR-007: an arrival aimed at one memo wins over both, and drops the
  // filter rather than being sent somewhere it would then be hidden.
  it("lets a memo arrival win over a date and a keyword", () => {
    const view = toTimelineView({
      memoId: "m1",
      date: "2026-07-22",
      keyword: "memo",
    });
    expect(view).toEqual({ mode: "memo", memoId: "m1" });
    expect(viewKeyword(view)).toBeNull();
    expect(viewDate(view)).toBeNull();
  });
});

// The body limit is the domain's, counted in code points; the schema counts
// UTF-16 code units, so an over-long body must still get past it to be
// answered as a BusinessRuleError rather than a transport failure.
describe("postMemoSchema", () => {
  it("lets a body one code point over the domain limit through", () => {
    const body = "😀".repeat(10_001);
    expect([...body]).toHaveLength(10_001);
    expect(body.length).toBe(20_002);
    expect(postMemoSchema.safeParse({ body }).success).toBe(true);
  });
});

describe("timelineViewKey", () => {
  it("is stable across two readings of the same URL", () => {
    expect(timelineViewKey(toTimelineView({ keyword: "memo" }))).toBe(
      timelineViewKey(toTimelineView({ keyword: " memo " })),
    );
  });

  it.each([
    ["a keyword appearing", {}, { keyword: "memo" }],
    ["a keyword changing", { keyword: "a" }, { keyword: "b" }],
    ["a date appearing", {}, { date: "2026-07-22" }],
    [
      "a date changing under the same keyword",
      { date: "2026-07-22", keyword: "memo" },
      { date: "2026-07-23", keyword: "memo" },
    ],
    ["an arrival at another memo", { memoId: "m1" }, { memoId: "m2" }],
  ])("changes on %s", (_label, before, after) => {
    expect(timelineViewKey(toTimelineView(before))).not.toBe(
      timelineViewKey(toTimelineView(after)),
    );
  });
});

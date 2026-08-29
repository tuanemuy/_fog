import type { SourceDocumentView } from "@repo/core/application/memo/view";
import { describe, expect, it } from "vitest";
import {
  conflictActorLabel,
  dayKey,
  dayLabel,
  endOfDay,
  relativeDayLabel,
  sourceDocumentStep,
  timeLabel,
} from "../format";

// Every case is stated as an instant in UTC and read back in the display
// zone, which is what these helpers exist to hold constant: the server
// renders in UTC and the browser does not, and a day that differed between
// them would put a memo under two different headings.
describe("the display zone", () => {
  it("puts a late-evening UTC instant on the next day", () => {
    const at = new Date("2026-07-21T16:30:00.000Z");
    expect(dayKey(at)).toBe("2026-07-22");
    // The year is part of the heading: a jump reaches days years back,
    // and "7月22日" alone does not say which one it is.
    expect(dayLabel(at)).toBe("2026年7月22日");
    expect(timeLabel(at)).toBe("01:30 AM");
  });

  it("keeps a mid-day instant on its own day", () => {
    const at = new Date("2026-07-22T04:30:00.000Z");
    expect(dayKey(at)).toBe("2026-07-22");
    expect(timeLabel(at)).toBe("01:30 PM");
  });
});

describe("relativeDayLabel", () => {
  const now = new Date("2026-07-22T04:00:00.000Z");

  it.each([
    ["today", "2026-07-22T00:00:00.000Z", "今日"],
    ["yesterday", "2026-07-21T04:00:00.000Z", "昨日"],
  ])("names %s", (_label, iso, expected) => {
    expect(relativeDayLabel(new Date(iso), now)).toBe(expected);
  });

  it("says nothing about a day further back", () => {
    expect(
      relativeDayLabel(new Date("2026-07-19T04:00:00.000Z"), now),
    ).toBeNull();
  });

  // `now` is an argument rather than a reading of the clock precisely so
  // that this is a function of its inputs and nothing else.
  it("moves with the day it is given", () => {
    const later = new Date("2026-07-23T04:00:00.000Z");
    expect(relativeDayLabel(new Date("2026-07-22T04:00:00.000Z"), later)).toBe(
      "昨日",
    );
  });
});

// The warning names the side that got in first, never the reader — which
// is the whole difference between this label and the history screen's.
describe("conflictActorLabel", () => {
  it("names a human interruption as another session, not as the reader", () => {
    expect(conflictActorLabel({ kind: "user" })).toBe("別のセッション");
    expect(conflictActorLabel({ kind: "user" })).not.toBe("あなた");
  });

  it("names the AI client that got in first", () => {
    expect(
      conflictActorLabel({ kind: "aiClient", clientName: "メモ整理くん" }),
    ).toBe("メモ整理くん");
  });
});

describe("endOfDay", () => {
  // A jump seeks the *last* instant of the picked day, so the newest-first
  // list opens at the top of that day rather than at its oldest memo.
  it("resolves a picked day to its last instant in the display zone", () => {
    const at = endOfDay("2026-07-22");
    expect(at?.toISOString()).toBe("2026-07-22T14:59:59.999Z");
  });

  it.each([
    ["a malformed value", "22/07/2026"],
    ["a partial value", "2026-07"],
    ["an impossible day", "2026-13-45"],
  ])("refuses %s", (_label, value) => {
    expect(endOfDay(value)).toBeNull();
  });

  // The screen's half of the seam the jump rests on: the repository takes
  // the instant sent here and anchors on the newest memo in the 24 hours
  // ending at it, so those 24 hours are the picked day only if this is
  // its last instant. Sending the day's *first* instant instead would
  // move the window onto the day before, and nothing but this holds the
  // two sides together.
  it("closes a window of exactly the day it names", () => {
    const at = endOfDay("2026-07-22");
    if (at === null) throw new Error("the day is a well-formed one");
    const window = 86_400_000;

    expect(dayKey(at)).toBe("2026-07-22");
    expect(dayKey(new Date(at.getTime() - window + 1))).toBe("2026-07-22");
    expect(dayKey(new Date(at.getTime() - window))).toBe("2026-07-21");
  });
});

function sourceDocument(
  overrides: Partial<SourceDocumentView> = {},
): SourceDocumentView {
  return {
    documentId: "01890000-0000-7000-8000-000000000001",
    title: "サイト構成の方針",
    isTrashed: false,
    ...overrides,
  };
}

describe("sourceDocumentStep", () => {
  it("leads to the document, reading as its title", () => {
    expect(sourceDocumentStep(sourceDocument({ title: "設計メモ" }))).toEqual({
      kind: "link",
      label: "設計メモ",
    });
  });

  // The document side spells the same answer `isTrashed`; reading the
  // memo side's `deleted` here would leave every trashed document live.
  it("leads nowhere once the document is trashed, and drops its title", () => {
    expect(
      sourceDocumentStep(
        sourceDocument({ title: "設計メモ", isTrashed: true }),
      ),
    ).toEqual({ kind: "static", label: "削除済みのドキュメント" });
  });
});

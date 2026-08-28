import { describe, expect, it } from "vitest";
import { isBusinessRuleError } from "../../error";
import { MemoErrorCode } from "../errorCode";
import {
  MemoBody,
  MemoId,
  RevisionNumber,
  TimelineCursor,
} from "../valueObject";

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    if (!isBusinessRuleError(error)) throw error;
    return error.code;
  }
  throw new Error("expected the factory to reject");
}

describe("MemoId", () => {
  it("trims and accepts an opaque non-empty string", () => {
    expect(MemoId.create("  01JQ  ")).toBe("01JQ");
  });

  it.each([
    ["empty", ""],
    ["whitespace only", "   "],
  ])("refuses a %s id", (_label, raw) => {
    expect(codeOf(() => MemoId.create(raw))).toBe(MemoErrorCode.InvalidId);
  });
});

describe("MemoBody", () => {
  // TC-postMemo-004 / 006: emptiness is decided on the trimmed value, but
  // what is stored is what was typed — the padding is part of the memo.
  it("keeps surrounding whitespace while judging emptiness on the trim", () => {
    expect(MemoBody.create("  前後空白あり  ")).toBe("  前後空白あり  ");
  });

  // TC-postMemo-005: a memo is unstructured text; Markdown is a reading of
  // it, not a shape it has to have.
  it("stores newlines and Markdown notation verbatim", () => {
    const raw = "# 見出し\n\n- 箇条書き\n\n**強調**";
    expect(MemoBody.create(raw)).toBe(raw);
  });

  it("accepts a single character (TC-postMemo-006)", () => {
    expect(MemoBody.create("あ")).toBe("あ");
  });

  it("accepts exactly 10,000 code points (TC-postMemo-007)", () => {
    const body = "a".repeat(10_000);
    expect(MemoBody.create(body)).toBe(body);
  });

  it("refuses 10,001 code points (TC-postMemo-008)", () => {
    expect(codeOf(() => MemoBody.create("a".repeat(10_001)))).toBe(
      MemoErrorCode.BodyTooLong,
    );
  });

  // TC-postMemo-011. `String.prototype.length` counts a surrogate pair
  // twice, which would refuse this body at half the stated bound.
  it("counts a surrogate pair as one character", () => {
    const body = "🙂".repeat(10_000);
    expect(body.length).toBe(20_000);
    expect(MemoBody.create(body)).toBe(body);
  });

  it("refuses 10,001 code points of surrogate pairs", () => {
    expect(codeOf(() => MemoBody.create("🙂".repeat(10_001)))).toBe(
      MemoErrorCode.BodyTooLong,
    );
  });

  it.each([
    ["empty", ""],
    ["spaces", "   "],
    ["newlines", "\n\n"],
  ])("refuses a %s body (TC-postMemo-009 / 010)", (_label, raw) => {
    expect(codeOf(() => MemoBody.create(raw))).toBe(MemoErrorCode.EmptyBody);
  });

  it("compares in full, padding included", () => {
    const a = MemoBody.create("同じ ");
    expect(MemoBody.equals(a, MemoBody.create("同じ "))).toBe(true);
    expect(MemoBody.equals(a, MemoBody.create("同じ"))).toBe(false);
  });
});

describe("RevisionNumber", () => {
  it("starts at one and steps by one", () => {
    expect(RevisionNumber.first()).toBe(1);
    expect(RevisionNumber.next(RevisionNumber.first())).toBe(2);
  });

  it.each([
    ["zero", 0],
    ["negative", -1],
    ["fractional", 1.5],
    ["NaN", Number.NaN],
  ])("refuses a %s revision number", (_label, raw) => {
    expect(codeOf(() => RevisionNumber.create(raw))).toBe(
      MemoErrorCode.InvalidRevisionNumber,
    );
  });
});

describe("TimelineCursor", () => {
  // The factory checks emptiness and nothing else: whether the value
  // decodes is the adapter's question, and it answers with a
  // `ValidationError` rather than this code (TC-getTimeline-022 / 024).
  it("accepts any non-empty opaque value", () => {
    expect(TimelineCursor.create("not-a-real-cursor")).toBe(
      "not-a-real-cursor",
    );
  });

  it.each([
    ["empty", ""],
    ["whitespace only", "   "],
  ])("refuses a %s cursor (TC-getTimeline-024)", (_label, raw) => {
    expect(codeOf(() => TimelineCursor.create(raw))).toBe(
      MemoErrorCode.InvalidCursor,
    );
  });
});

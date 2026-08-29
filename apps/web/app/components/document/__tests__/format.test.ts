import type { SourceMemoView } from "@repo/core/application/knowledge/view";
import { describe, expect, it } from "vitest";
import { sourceMemoStep } from "@/components/document/format";

const AT = new Date("2026-07-20T03:30:00.000Z");

function sourceMemo(overrides: Partial<SourceMemoView> = {}): SourceMemoView {
  return {
    memoId: "01890000-0000-7000-8000-000000000000",
    snippet: "スニペット",
    postedAt: AT,
    deleted: false,
    linkedAt: AT,
    ...overrides,
  };
}

describe("sourceMemoStep", () => {
  it("leads to the memo, reading as its snippet", () => {
    expect(sourceMemoStep(sourceMemo({ snippet: "本文の先頭" }))).toEqual({
      kind: "link",
      label: "本文の先頭",
    });
  });

  // A soft-deleted memo keeps its place in the trail but must not be
  // navigable, and its snippet is no longer the reader's to see.
  it("leads nowhere once the memo is soft-deleted, and drops its snippet", () => {
    expect(
      sourceMemoStep(sourceMemo({ snippet: "本文の先頭", deleted: true })),
    ).toEqual({ kind: "static", label: "削除済みのメモ" });
  });
});

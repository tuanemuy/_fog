import type { SourceMemoView } from "@repo/core/application/knowledge/view";
import type { SourceDocumentView } from "@repo/core/application/memo/view";
import { describe, expect, it } from "vitest";
import {
  selectTrailSection,
  sourceDocumentStep,
  sourceMemoStep,
} from "@/components/document/format";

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

describe("selectTrailSection", () => {
  it("hides the area whole when nothing points either way", () => {
    expect(selectTrailSection(0)).toBe("hidden");
  });

  it("draws the area from the first step onwards", () => {
    expect(selectTrailSection(1)).toBe("list");
    expect(selectTrailSection(7)).toBe("list");
  });
});

import type { SourceMemoView } from "@repo/core/application/knowledge/view";
import { describe, expect, it } from "vitest";
import {
  documentUpdatedLabel,
  sourceMemoStep,
  sourcePostedLabel,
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

// Both labels exist to reproduce the strings the mock fixes
// (`spec/design/pages/document.html:839` and `:866`), so the cases state
// those instants and read the strings back. The day is read in the display
// zone rather than the server's — Workers run in UTC — which is why the
// third case matters as much as the first two.
describe("the document labels", () => {
  it("reads the mock's update line back from its instant", () => {
    expect(documentUpdatedLabel(new Date("2026-07-20T03:42:00.000Z"))).toBe(
      "2026年7月20日 12:42 PM 更新",
    );
  });

  it("reads the mock's source line back from its instant", () => {
    expect(sourcePostedLabel(new Date("2026-07-20T03:30:00.000Z"))).toBe(
      "2026年7月20日 12:30 PM",
    );
  });

  // The display zone's first instant of a day, which is where a day read
  // from anywhere but that zone lands on the day before.
  it("puts a late-afternoon UTC instant on the next day", () => {
    const at = new Date("2026-07-21T15:00:00.000Z");
    expect(documentUpdatedLabel(at)).toBe("2026年7月22日 12:00 AM 更新");
    expect(sourcePostedLabel(at)).toBe("2026年7月22日 12:00 AM");
  });
});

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

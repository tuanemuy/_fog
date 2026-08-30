import type {
  SourceDocumentView,
  TimelineItemView,
} from "@repo/core/application/memo/view";
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithRouter } from "@/components/__tests__/renderWithRouter";
import { MemoEntry } from "@/components/timeline/MemoEntry";

const AT = new Date("2026-07-20T03:30:00.000Z");

// One title for both source documents, so that "the trashed one does not
// show its title" is asserted about a string the live one proves is
// findable. Two different titles would let a misspelled query answer
// `null` and keep the assertion green.
const TITLE = "共有しているタイトル";

const BODY = "メモの本文";

const LIVE_DOCUMENT_ID = "01890000-0000-7000-8000-00000000live";
const TRASHED_DOCUMENT_ID = "01890000-0000-7000-8000-0000000000tr";

function sourceDocument(
  overrides: Partial<SourceDocumentView> = {},
): SourceDocumentView {
  return {
    documentId: LIVE_DOCUMENT_ID,
    title: TITLE,
    isTrashed: false,
    ...overrides,
  };
}

function timelineItem(
  documents: readonly SourceDocumentView[],
): TimelineItemView {
  return {
    id: "01890000-0000-7000-8000-0000000000m1",
    body: BODY,
    postedAt: AT,
    updatedAt: AT,
    latestRevisionNumber: 1,
    version: 1,
    sourceDocuments: documents,
  };
}

describe("MemoEntry's source documents", () => {
  it("draws the live document as a link to it and the trashed one as plain text", async () => {
    await renderWithRouter(
      <MemoEntry
        item={timelineItem([
          sourceDocument(),
          sourceDocument({
            documentId: TRASHED_DOCUMENT_ID,
            isTrashed: true,
          }),
        ])}
      />,
    );

    expect(screen.getByText(TITLE).closest("a")?.getAttribute("href")).toBe(
      `/documents/${LIVE_DOCUMENT_ID}`,
    );

    const trashed = screen.getByText("削除済みのドキュメント");
    expect(trashed.closest("a")).toBe(null);
    // `sourceDocumentStep` swaps the label rather than only dropping the
    // link, so the trashed document's own title is gone from its step.
    // The scope is that step alone — the live one above carries the same
    // string and proves the query finds it.
    expect(within(trashed).queryByText(TITLE)).toBe(null);
    expect(screen.getAllByText(TITLE)).toHaveLength(1);
    // The trail is drawn right after the body, which is what makes the
    // empty case below a claim about the trail rather than about nothing
    // in particular.
    expect(
      screen
        .getByText(BODY)
        .closest("p")
        ?.nextElementSibling?.contains(trashed),
    ).toBe(true);
  });

  // A memo nothing points at draws nothing rather than an empty row.
  it("draws no trail at all when the memo fed no document", async () => {
    await renderWithRouter(<MemoEntry item={timelineItem([])} />);

    expect(screen.queryByText(TITLE)).toBe(null);
    expect(screen.queryByText("削除済みのドキュメント")).toBe(null);
    // `SourceDocumentLinks` returns `null` rather than an empty
    // container, so nothing at all follows the body.
    expect(screen.getByText(BODY).closest("p")?.nextElementSibling).toBe(null);
  });
});

import type {
  DocumentView,
  SourceMemoView,
} from "@repo/core/application/knowledge/view";
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithRouter } from "@/components/__tests__/renderWithRouter";
import { DocumentBoard } from "@/components/document/DocumentBoard";

const AT = new Date("2026-07-20T03:30:00.000Z");

// The one string both source memos carry, so that "the deleted row does
// not show a snippet" is asserted about a string the live row proves is
// findable. Giving the two rows different snippets would let a misspelled
// query answer `null` and keep the assertion green.
const SNIPPET = "共有しているスニペット";

function documentView(overrides: Partial<DocumentView> = {}): DocumentView {
  return {
    id: "01890000-0000-7000-8000-0000000000d0",
    topicId: "01890000-0000-7000-8000-0000000000t0",
    title: "ドキュメントのタイトル",
    body: "本文",
    latestRevision: 1,
    version: 1,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

function sourceMemo(overrides: Partial<SourceMemoView> = {}): SourceMemoView {
  return {
    memoId: "01890000-0000-7000-8000-000000000000",
    snippet: SNIPPET,
    postedAt: AT,
    deleted: false,
    linkedAt: AT,
    ...overrides,
  };
}

const LIVE_MEMO_ID = "01890000-0000-7000-8000-00000000live";
const DELETED_MEMO_ID = "01890000-0000-7000-8000-0000000000de";

describe("DocumentBoard's source memos", () => {
  it("draws the live memo as a link into the timeline and the deleted one as plain text", async () => {
    await renderWithRouter(
      <DocumentBoard
        document={documentView()}
        topicName="トピック"
        sourceMemos={[
          sourceMemo({ memoId: LIVE_MEMO_ID }),
          sourceMemo({ memoId: DELETED_MEMO_ID, deleted: true }),
        ]}
      />,
    );

    const href = screen.getByText(SNIPPET).closest("a")?.getAttribute("href");
    expect(href).toMatch(/^\/\?/);
    expect(href).toContain(`memoId=${LIVE_MEMO_ID}`);

    expect(screen.getByText("削除済みのメモ").closest("a")).toBe(null);
  });

  // `sourceMemoStep` swaps the label rather than only dropping the link,
  // so the snippet of a soft-deleted memo is no longer the reader's to
  // see. The scope is that row alone — the live row above carries the
  // same string and proves the query finds it.
  it("keeps the deleted memo's snippet off its row", async () => {
    await renderWithRouter(
      <DocumentBoard
        document={documentView()}
        topicName="トピック"
        sourceMemos={[
          sourceMemo({ memoId: LIVE_MEMO_ID }),
          sourceMemo({ memoId: DELETED_MEMO_ID, deleted: true }),
        ]}
      />,
    );

    const deletedRow = screen.getByText("削除済みのメモ").closest("li");
    if (deletedRow === null) throw new Error("the deleted memo has no row");
    expect(within(deletedRow).queryByText(SNIPPET)).toBe(null);
  });

  // A bare heading would claim the document has a trail it does not, so
  // the whole area is absent rather than empty.
  it("omits the 出典 area entirely when there is no source memo, and draws it for one", async () => {
    const { unmount } = await renderWithRouter(
      <DocumentBoard
        document={documentView()}
        topicName="トピック"
        sourceMemos={[]}
      />,
    );

    expect(screen.queryByRole("region", { name: "元になったメモ" })).toBe(null);
    expect(screen.queryByRole("heading", { name: "出典" })).toBe(null);

    unmount();
    await renderWithRouter(
      <DocumentBoard
        document={documentView()}
        topicName="トピック"
        sourceMemos={[sourceMemo({ memoId: LIVE_MEMO_ID })]}
      />,
    );

    expect(screen.getByRole("region", { name: "元になったメモ" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "出典" })).toBeTruthy();
  });
});

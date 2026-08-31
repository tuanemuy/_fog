import type {
  DocumentView,
  SourceMemoView,
} from "@repo/core/application/knowledge/view";
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithRouter } from "@/components/__tests__/renderWithRouter";
import { DocumentFeed } from "@/components/document/DocumentFeed";
import {
  extractSerializedError,
  isAppServerError,
} from "@/presentation/errorResponse";

/**
 * Only three things are replaced here: the two request-scoped entry points
 * (`getContainer` / `requireUserId`) and the usecase modules the leaf
 * `import()`s. `serverData`, `react.cache`, `Promise.all` and the
 * `isNotFoundError` branch are the real ones — and on the failing path so
 * is `guardStreamedRender`, which translates the throw into an
 * `AppServerError` (redacting `kind: "system"`) and logs it through
 * `getContainer()`. That is why the fake container carries a `logger`.
 *
 * Every case calls the leaf with the same arguments, which only works
 * because `react.cache` is a pass-through outside a render: React's client
 * build has no cache dispatcher, so nothing is memoized between them. If a
 * future React memoizes it, an earlier case's `NotFoundError` survives into
 * a later one and the failure reads as "it did not reject" rather than
 * pointing here.
 */
const mocks = vi.hoisted(() => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  getDocument: vi.fn(),
  listDocumentSourceMemos: vi.fn(),
  getTopicName: vi.fn(),
}));

vi.mock("@repo/core/application/di/containerStore", () => ({
  getContainer: async () => ({ logger: mocks.logger }),
}));

vi.mock("@/presentation/currentUser", () => ({
  requireUserId: async () => USER_ID,
}));

vi.mock("@repo/core/application/knowledge/getDocument", () => ({
  getDocument: mocks.getDocument,
}));

vi.mock("@repo/core/application/knowledge/listDocumentSourceMemos", () => ({
  listDocumentSourceMemos: mocks.listDocumentSourceMemos,
}));

vi.mock("@repo/core/application/knowledge/getTopicName", () => ({
  getTopicName: mocks.getTopicName,
}));

const USER_ID = "01890000-0000-7000-8000-0000000000u1";
const DOCUMENT_ID = "01890000-0000-7000-8000-0000000000d1";
const TOPIC_ID = "01890000-0000-7000-8000-0000000000t1";
const AT = new Date("2026-07-20T03:30:00.000Z");
const TITLE = "読めたドキュメント";
const BODY = "本文";
const TOPIC_NAME = "所属していたトピック";

function documentView(): DocumentView {
  return {
    id: DOCUMENT_ID,
    topicId: TOPIC_ID,
    title: TITLE,
    body: BODY,
    latestRevision: 1,
    version: 1,
    createdAt: AT,
    updatedAt: AT,
  };
}

function sourceMemos(): { sourceMemos: readonly SourceMemoView[] } {
  return { sourceMemos: [] };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("DocumentFeed", () => {
  it("draws the missing-document state when the read answers NotFound", async () => {
    const { NotFoundError } = await import("@repo/core/application/errors");
    const absent = () =>
      Promise.reject(
        new NotFoundError("DOCUMENT_NOT_FOUND", "document not found"),
      );
    mocks.getDocument.mockImplementation(absent);
    mocks.listDocumentSourceMemos.mockImplementation(absent);

    await renderWithRouter(await DocumentFeed({ documentId: DOCUMENT_ID }));

    expect(screen.getByText("ドキュメントが見つかりませんでした")).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "トピック一覧へ戻る" })
        .getAttribute("href"),
    ).toBe("/topics");
  });

  it("draws the document when the reads succeed", async () => {
    mocks.getDocument.mockResolvedValue(documentView());
    mocks.listDocumentSourceMemos.mockResolvedValue(sourceMemos());
    mocks.getTopicName.mockResolvedValue({
      topicId: TOPIC_ID,
      name: TOPIC_NAME,
    });

    await renderWithRouter(await DocumentFeed({ documentId: DOCUMENT_ID }));

    expect(screen.getByRole("heading", { name: TITLE })).toBeTruthy();
    expect(screen.queryByText("ドキュメントが見つかりませんでした")).toBe(null);
    // Pins that the module mock actually landed on the subpath the leaf
    // imports (`@repo/core`'s exports are one `"./*"` rule), and that
    // `serverData` handed the arguments through unchanged. Without it a
    // mock that missed would surface as a `TypeError` inside the usecase.
    expect(mocks.getDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        input: { userId: USER_ID, documentId: DOCUMENT_ID },
      }),
    );
  });

  // The topic is a `<p>`-level link above the title, not a heading: the
  // `heading` role on this screen belongs to the document title.
  it("names the topic on the link back into it", async () => {
    mocks.getDocument.mockResolvedValue(documentView());
    mocks.listDocumentSourceMemos.mockResolvedValue(sourceMemos());
    mocks.getTopicName.mockResolvedValue({
      topicId: TOPIC_ID,
      name: TOPIC_NAME,
    });

    await renderWithRouter(await DocumentFeed({ documentId: DOCUMENT_ID }));

    expect(
      screen.getByRole("link", { name: TOPIC_NAME }).getAttribute("href"),
    ).toBe(`/topics/${TOPIC_ID}`);
    expect(mocks.getTopicName).toHaveBeenCalledWith(
      expect.objectContaining({
        input: { userId: USER_ID, topicId: TOPIC_ID },
      }),
    );
  });

  // The branch the inner `isNotFoundError` catch holds. Invariant 7 keeps
  // an active document's topic Live, so the only way there is a
  // `trashTopic` (or a purge) landing between the document read and the
  // name read; the race costs the label and nothing else, the link falling
  // back to a generic one rather than the page becoming the
  // missing-document state.
  it("falls back to a generic label when the topic name cannot be resolved", async () => {
    const { NotFoundError } = await import("@repo/core/application/errors");
    mocks.getDocument.mockResolvedValue(documentView());
    mocks.listDocumentSourceMemos.mockResolvedValue(sourceMemos());
    mocks.getTopicName.mockRejectedValue(
      new NotFoundError("TOPIC_NOT_FOUND", "topic not found"),
    );

    await renderWithRouter(await DocumentFeed({ documentId: DOCUMENT_ID }));

    expect(
      screen.getByRole("link", { name: "所属トピック" }).getAttribute("href"),
    ).toBe(`/topics/${TOPIC_ID}`);
    expect(screen.queryByRole("link", { name: TOPIC_NAME })).toBe(null);
    // The document itself is still on the page: the failure to name the
    // topic must not turn into "the document is not there".
    expect(screen.getByRole("heading", { name: TITLE })).toBeTruthy();
    expect(screen.getByText(BODY)).toBeTruthy();
    expect(screen.queryByText("ドキュメントが見つかりませんでした")).toBe(null);
  });

  // The other edge of the inner catch: it is narrowed to `NotFoundError`,
  // so a storage failure in the name read is not swallowed as a failure to
  // name the topic. Widening that catch to `return null;` draws the generic
  // label instead and turns this red.
  it("lets a system failure in the topic-name read travel out instead of falling back to a generic label", async () => {
    const { SystemError, SystemErrorCode } = await import(
      "@repo/core/application/errors"
    );
    mocks.getDocument.mockResolvedValue(documentView());
    mocks.listDocumentSourceMemos.mockResolvedValue(sourceMemos());
    mocks.getTopicName.mockRejectedValue(
      new SystemError(SystemErrorCode.DatabaseError, "no such table: topics"),
    );

    const thrown = await DocumentFeed({ documentId: DOCUMENT_ID }).then(
      () => {
        throw new Error("expected a rejection");
      },
      (error: unknown) => error,
    );

    expect(isAppServerError(thrown)).toBe(true);
    expect(extractSerializedError(thrown).kind).toBe("system");
    expect(mocks.logger.error).toHaveBeenCalledTimes(1);
  });

  // The invariant `DocumentFeed`'s JSDoc states: a storage failure must
  // not be reported as a missing document.
  it("lets a system failure travel out instead of drawing the missing-document state", async () => {
    const { SystemError, SystemErrorCode } = await import(
      "@repo/core/application/errors"
    );
    mocks.getDocument.mockRejectedValue(
      new SystemError(
        SystemErrorCode.DatabaseError,
        "no such table: documents",
      ),
    );
    mocks.listDocumentSourceMemos.mockResolvedValue(sourceMemos());

    const thrown = await DocumentFeed({ documentId: DOCUMENT_ID }).then(
      () => {
        throw new Error("expected a rejection");
      },
      (error: unknown) => error,
    );

    expect(isAppServerError(thrown)).toBe(true);
    // Only the kind. The redaction contract itself (`code: null`, the
    // replaced message) belongs to
    // `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts`.
    expect(extractSerializedError(thrown).kind).toBe("system");
    // The real `guardStreamedRender` → `toClientError` → `logServerError`
    // path ran, which is what makes the kind above the translated one
    // rather than a same-shaped value that never went through it.
    expect(mocks.logger.error).toHaveBeenCalledTimes(1);
  });
});

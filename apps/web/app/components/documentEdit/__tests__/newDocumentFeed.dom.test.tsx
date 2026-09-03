import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithRouter } from "@/components/__tests__/renderWithRouter";
import { NewDocumentFeed } from "@/components/documentEdit/NewDocumentFeed";
import {
  extractSerializedError,
  isAppServerError,
} from "@/presentation/errorResponse";

/**
 * The two states of the new-document screen (P-09), driven by the one read
 * behind it.
 *
 * Only the request-scoped entry points (`getContainer` / `requireUserId`)
 * and the usecase module the leaf `import()`s are replaced; `serverData`,
 * `react.cache`, the `isNotFoundError` branch and the whole of
 * `DocumentEditorBoard` — its `createServerFn` server functions included —
 * are the real ones. Nothing here submits the form, so those transports are
 * built and never called.
 *
 * **"There is no form" is asserted with the same string the present side
 * finds.** The editor's `<form>` carries no accessible name, so it is not
 * exposed as a `form` role at all and `queryByRole("form")` would answer
 * `null` on both sides; the save button is what tells them apart.
 *
 * Every case calls the leaf with the same arguments, which only works
 * because `react.cache` is a pass-through outside a render: React's client
 * build has no cache dispatcher, so nothing is memoized between them. If a
 * future React memoizes it, the first case's resolved name survives into a
 * later one and the failure reads as "it did not draw the missing-topic
 * state" rather than pointing here.
 */
const mocks = vi.hoisted(() => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  getTopicName: vi.fn(),
}));

vi.mock("@repo/core/application/di/containerStore", () => ({
  getContainer: async () => ({ logger: mocks.logger }),
}));

vi.mock("@/presentation/currentUser", () => ({
  requireUserId: async () => USER_ID,
}));

vi.mock("@repo/core/application/knowledge/getTopicName", () => ({
  getTopicName: mocks.getTopicName,
}));

const USER_ID = "01890000-0000-7000-8000-0000000000u1";
const TOPIC_ID = "01890000-0000-7000-8000-0000000000t1";
const TOPIC_NAME = "書きかけのトピック";

beforeEach(() => {
  vi.resetAllMocks();
});

describe("NewDocumentFeed", () => {
  it("draws the editor and names the topic on the way back", async () => {
    mocks.getTopicName.mockResolvedValue({
      topicId: TOPIC_ID,
      name: TOPIC_NAME,
    });

    await renderWithRouter(await NewDocumentFeed({ topicId: TOPIC_ID }));

    expect(screen.getByRole("button", { name: "保存" })).toBeTruthy();
    expect(
      screen.getByRole("link", { name: TOPIC_NAME }).getAttribute("href"),
    ).toBe(`/topics/${TOPIC_ID}`);
    expect(screen.queryByText("トピックが見つかりませんでした")).toBe(null);
    expect(mocks.getTopicName).toHaveBeenCalledWith(
      expect.objectContaining({
        input: { userId: USER_ID, topicId: TOPIC_ID },
      }),
    );
  });

  // The read is what proves the topic is there, so its `NotFoundError` has
  // to reach the reader before anything is typed rather than after a save
  // is attempted.
  it("draws the missing-topic state instead of the editor when the read answers NotFound", async () => {
    const { NotFoundError } = await import("@repo/core/application/errors");
    mocks.getTopicName.mockRejectedValue(
      new NotFoundError("TOPIC_NOT_FOUND", "topic not found"),
    );

    await renderWithRouter(await NewDocumentFeed({ topicId: TOPIC_ID }));

    expect(screen.getByText("トピックが見つかりませんでした")).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "トピック一覧へ戻る" })
        .getAttribute("href"),
    ).toBe("/topics");
    expect(screen.queryByRole("button", { name: "保存" })).toBe(null);
    expect(screen.queryByRole("link", { name: TOPIC_NAME })).toBe(null);
  });

  // The other edge of the same catch: it is narrowed to `NotFoundError`, so
  // a storage failure is not drawn as「トピックが見つかりませんでした」. The
  // leaf rejects instead, which is why there is nothing to query for on the
  // screen. Widening the catch to `return null;` draws that state and turns
  // this red.
  it("lets a system failure travel out instead of drawing the missing-topic state", async () => {
    const { SystemError, SystemErrorCode } = await import(
      "@repo/core/application/errors"
    );
    mocks.getTopicName.mockRejectedValue(
      new SystemError(SystemErrorCode.DatabaseError, "no such table: topics"),
    );

    const thrown = await NewDocumentFeed({ topicId: TOPIC_ID }).then(
      () => {
        throw new Error("expected a rejection");
      },
      (error: unknown) => error,
    );

    // `guardStreamedRender` ran for real: the throw came out as an
    // `AppServerError` redacted to `kind: "system"` and was logged, rather
    // than reaching the reader as a missing topic.
    expect(isAppServerError(thrown)).toBe(true);
    expect(extractSerializedError(thrown).kind).toBe("system");
    expect(mocks.logger.error).toHaveBeenCalledTimes(1);
  });
});

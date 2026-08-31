import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithRouter } from "@/components/__tests__/renderWithRouter";
import { DocumentNotFound } from "@/components/document/DocumentNotFound";

describe("DocumentNotFound", () => {
  it("says the document is not there and offers the topic list as the way back", async () => {
    await renderWithRouter(<DocumentNotFound />);

    expect(screen.getByText("ドキュメントが見つかりませんでした")).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "トピック一覧へ戻る" })
        .getAttribute("href"),
    ).toBe("/topics");
  });

  // The jsdom project resolves modules in web transform mode, where
  // `@tanstack/react-start`, `@tanstack/react-start/server` and
  // `@repo/core/*` are the imports whose resolution could differ from the
  // node project's. `DocumentNotFound` above reaches none of them, so this
  // second case evaluates the module graph that does, and a failure of the
  // environment lands here rather than inside a test about a rendering
  // branch.
  it("evaluates the DocumentFeed module graph under jsdom", async () => {
    const module = await import("@/components/document/DocumentFeed");

    expect(typeof module.DocumentFeed).toBe("function");
  });
});

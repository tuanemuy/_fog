import { describe, expect, it } from "vitest";
import { splitDocumentBody } from "@/components/document/documentText";

describe("splitDocumentBody", () => {
  it("keeps a body with no heading as a single run", () => {
    expect(splitDocumentBody("一行目\n\n二行目")).toEqual([
      { kind: "text", id: "b0", text: "一行目\n\n二行目" },
    ]);
  });

  it("lifts a `##` line out and splits the text around it", () => {
    expect(
      splitDocumentBody("前書き\n\n## 構成\n\n本文").map((block) => [
        block.kind,
        block.text,
      ]),
    ).toEqual([
      ["text", "前書き\n"],
      ["heading", "構成"],
      ["text", "\n本文"],
    ]);
  });

  it("drops a run that holds nothing but blank lines", () => {
    expect(
      splitDocumentBody("## 構成\n\n## 決めたこと").map((block) => block.kind),
    ).toEqual(["heading", "heading"]);
  });

  // A `##` inside a fence is code, not a heading: the renderer that
  // receives each run reads fences the same way, and the two disagreeing
  // would lift a fenced heading out of its block.
  it("leaves a `##` inside a fenced block alone", () => {
    const body = "```\n## これは見出しではない\n```";
    expect(splitDocumentBody(body)).toEqual([
      { kind: "text", id: "b0", text: body },
    ]);
  });

  it("resumes finding headings after a fence closes", () => {
    expect(
      splitDocumentBody("```\n## code\n```\n\n## 本当の見出し").map(
        (block) => block.kind,
      ),
    ).toEqual(["text", "heading"]);
  });

  // `#` and `###` are not this renderer's: the design uses one level, and
  // silently promoting another would change the document's outline.
  it.each(["# 一段", "### 三段", "##見出し"])(
    "leaves %s as ordinary text",
    (line) => {
      expect(splitDocumentBody(line).map((block) => block.kind)).toEqual([
        "text",
      ]);
    },
  );

  it("gives every block its own key", () => {
    const ids = splitDocumentBody("前書き\n\n## 構成\n\n本文").map(
      (block) => block.id,
    );
    expect(new Set(ids).size).toBe(ids.length);
  });
});

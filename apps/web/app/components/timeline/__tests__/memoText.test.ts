import { describe, expect, it } from "vitest";
import { parseMemoBody } from "../memoText";

function spansOf(body: string) {
  const [block] = parseMemoBody(body);
  if (block === undefined || block.kind !== "paragraph") {
    throw new Error("expected one paragraph");
  }
  return block.spans.map(({ id: _id, ...rest }) => rest);
}

function codeBlocksOf(body: string) {
  return parseMemoBody(body).flatMap((block) =>
    block.kind === "code" ? [block.text] : [],
  );
}

function inlineKindsOf(body: string) {
  return parseMemoBody(body).flatMap((block) => {
    if (block.kind === "paragraph") return block.spans.map((span) => span.kind);
    if (block.kind === "list") {
      return block.items.flatMap((item) => item.spans.map((span) => span.kind));
    }
    return [];
  });
}

describe("parseMemoBody", () => {
  it("splits on blank lines and keeps single ones inside a paragraph", () => {
    const blocks = parseMemoBody("一段落目\nの続き\n\n二段落目");

    expect(blocks).toHaveLength(2);
    expect(blocks[0]?.kind).toBe("paragraph");
    expect(spansOf("一段落目\nの続き")).toEqual([
      { kind: "text", text: "一段落目\nの続き" },
    ]);
  });

  it("reads a run of dashes as a list", () => {
    const [block] = parseMemoBody("- 前回の議事録\n- 数字の前提");

    expect(block?.kind).toBe("list");
    if (block?.kind !== "list") throw new Error("expected a list");
    expect(block.items).toHaveLength(2);
  });

  // One line short of a list is not a list: a paragraph that happens to
  // start with a dash keeps its text.
  it("leaves a mixed chunk as a paragraph", () => {
    const [block] = parseMemoBody("見出しのような行\n- 続く項目");

    expect(block?.kind).toBe("paragraph");
  });

  it("reads bold and a labelled link", () => {
    expect(
      spansOf("論点は**価格の見直し**と[資料](https://example.com/a)です"),
    ).toEqual([
      { kind: "text", text: "論点は" },
      { kind: "bold", text: "価格の見直し" },
      { kind: "text", text: "と" },
      { kind: "link", text: "資料", href: "https://example.com/a" },
      { kind: "text", text: "です" },
    ]);
  });

  it("links a bare http(s) URL", () => {
    expect(spansOf("参照 https://example.com/x")).toEqual([
      { kind: "text", text: "参照 " },
      {
        kind: "link",
        text: "https://example.com/x",
        href: "https://example.com/x",
      },
    ]);
  });

  // A link is only worth making when following it is safe, so any other
  // scheme stays text rather than becoming an anchor.
  it.each([
    ["javascript:", "javascript:alert(1)"],
    ["data:", "data:text/html,<script>"],
    ["a labelled non-http target", "[説明](javascript:alert(1))"],
  ])("leaves %s as text", (_label, body) => {
    expect(spansOf(body).every((span) => span.kind === "text")).toBe(true);
  });

  it("reads inline code", () => {
    expect(spansOf("戻り値は `null` です")).toEqual([
      { kind: "text", text: "戻り値は " },
      { kind: "code", text: "null" },
      { kind: "text", text: " です" },
    ]);
  });

  it("drops chunks that hold nothing but whitespace", () => {
    expect(parseMemoBody("本文\n\n   \n\n続き")).toHaveLength(2);
  });

  it("reads a fence as a code block and keeps its blank lines", () => {
    expect(codeBlocksOf("本文\n```\nconst a = 1\n\nconst b = 2\n```")).toEqual([
      "const a = 1\n\nconst b = 2",
    ]);
  });

  // The fence is scanned before anything else splits the body, so a memo
  // that goes straight from a list into a fence still reads as both.
  it("takes a fence that follows a list without a blank line", () => {
    const blocks = parseMemoBody(
      '- 項目1\n- 項目2\n```\nconsole.log("test")\n```',
    );

    expect(blocks.map((block) => block.kind)).toEqual(["list", "code"]);
  });

  // Fenced text is quoted, not marked up: nothing inside it becomes a link,
  // a bold run or an inline code span.
  it("leaves markup inside a fence untouched", () => {
    const body = "```\n**強調** https://example.com `x`\n```";

    expect(codeBlocksOf(body)).toEqual(["**強調** https://example.com `x`"]);
    expect(inlineKindsOf(body)).toEqual([]);
  });

  it("runs an unclosed fence to the end of the body", () => {
    expect(codeBlocksOf("書きかけ\n```\nconst a = 1")).toEqual(["const a = 1"]);
  });

  it("drops a fence that encloses nothing", () => {
    expect(parseMemoBody("本文\n```\n```")).toEqual([
      expect.objectContaining({ kind: "paragraph" }),
    ]);
  });
});

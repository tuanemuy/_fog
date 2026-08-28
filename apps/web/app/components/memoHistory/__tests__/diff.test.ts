import { describe, expect, it } from "vitest";
import { diffLines, hasDifference } from "../diff";

/** `[mark, text]` per line, which is what the panel draws. */
function marked(before: string, after: string): [string, string][] {
  return diffLines(before, after).map((line) => [line.kind, line.text]);
}

describe("diffLines", () => {
  it("marks a replaced line as a removal followed by an addition", () => {
    expect(marked("ワイヤーフレーム検討中", "ワイヤーフレームの構成")).toEqual([
      ["removed", "ワイヤーフレーム検討中"],
      ["added", "ワイヤーフレームの構成"],
    ]);
  });

  it("keeps the untouched lines around a change as context", () => {
    expect(
      marked("一行目\n二行目\n三行目", "一行目\n差し替え\n三行目"),
    ).toEqual([
      ["context", "一行目"],
      ["removed", "二行目"],
      ["added", "差し替え"],
      ["context", "三行目"],
    ]);
  });

  it("marks an inserted line without touching its neighbours", () => {
    expect(marked("一行目\n三行目", "一行目\n二行目\n三行目")).toEqual([
      ["context", "一行目"],
      ["added", "二行目"],
      ["context", "三行目"],
    ]);
  });

  it("marks a deleted line without touching its neighbours", () => {
    expect(marked("一行目\n二行目\n三行目", "一行目\n三行目")).toEqual([
      ["context", "一行目"],
      ["removed", "二行目"],
      ["context", "三行目"],
    ]);
  });

  it("reports every line as context when the two bodies are equal", () => {
    const lines = diffLines("同じ本文\n二行目", "同じ本文\n二行目");
    expect(lines.map((line) => line.kind)).toEqual(["context", "context"]);
    expect(hasDifference(lines)).toBe(false);
  });

  it("reports a difference as soon as one line moved", () => {
    expect(hasDifference(diffLines("あ", "い"))).toBe(true);
  });

  // A repeated line would otherwise collide as a React key, and the two
  // copies can carry different marks.
  it("indexes the lines in the order they are drawn", () => {
    const lines = diffLines("同\n同", "同\n同\n同");
    expect(lines.map((line) => line.index)).toEqual([0, 1, 2]);
  });

  it("does not confuse a repeated line with the one that changed", () => {
    expect(marked("同\n古い\n同", "同\n新しい\n同")).toEqual([
      ["context", "同"],
      ["removed", "古い"],
      ["added", "新しい"],
      ["context", "同"],
    ]);
  });

  it("treats one whole body replacing another as removal then addition", () => {
    expect(marked("旧", "新")).toEqual([
      ["removed", "旧"],
      ["added", "新"],
    ]);
  });

  it("keeps an empty trailing line, since a body may end in a newline", () => {
    expect(marked("本文", "本文\n")).toEqual([
      ["context", "本文"],
      ["added", ""],
    ]);
  });

  /**
   * The quadratic table is capped, and past the cap the comparison falls
   * back to "all of one, then all of the other". The bodies below share a
   * long common prefix, so the fallback must **not** fire: trimming the
   * common ends before the table is the whole reason an ordinary edit to a
   * long memo stays exact.
   */
  it("stays exact on a long body whose middle changed", () => {
    const common = Array.from({ length: 900 }, (_, i) => `行${i}`);
    const before = [...common, "古い行", ...common].join("\n");
    const after = [...common, "新しい行", ...common].join("\n");

    const changed = diffLines(before, after).filter(
      (line) => line.kind !== "context",
    );

    expect(changed.map((line) => [line.kind, line.text])).toEqual([
      ["removed", "古い行"],
      ["added", "新しい行"],
    ]);
  });

  /**
   * Past the cap the answer degrades but stays true: every line of the old
   * body is removed and every line of the new one added, in that order,
   * and no line is invented or dropped.
   */
  it("degrades to a whole-body replacement past the table ceiling", () => {
    const before = Array.from({ length: 600 }, (_, i) => `旧${i}`);
    const after = Array.from({ length: 600 }, (_, i) => `新${i}`);

    const lines = diffLines(before.join("\n"), after.join("\n"));

    expect(lines.filter((line) => line.kind === "removed").length).toBe(600);
    expect(lines.filter((line) => line.kind === "added").length).toBe(600);
    expect(lines.slice(0, 600).map((line) => line.text)).toEqual(before);
    expect(lines.slice(600).map((line) => line.text)).toEqual(after);
  });
});

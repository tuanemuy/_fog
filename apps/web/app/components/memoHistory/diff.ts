/**
 * The difference between two revisions, computed for display.
 *
 * **Nothing below the presentation layer stores or computes this.** A
 * revision is a whole snapshot (`spec/domains/memo.md`「差分は保存しない」)
 * and `diffMemoRevisions` returns two of them verbatim, so the comparison
 * happens here, at the moment it is drawn.
 *
 * The unit is a **line**, which is what the design shows: whole lines
 * marked `−` or `+`, with the untouched ones between them for context.
 * Character-level marking inside a changed line is deliberately not
 * attempted — a memo is prose, and a word-level highlight over Japanese
 * text without a tokenizer marks arbitrary spans.
 */

export type DiffLineKind = "context" | "added" | "removed";

export type DiffLine = Readonly<{
  kind: DiffLineKind;
  /** Position in the list, so a repeated line still has a stable key. */
  index: number;
  text: string;
}>;

/**
 * The ceiling on the quadratic table below.
 *
 * The longest-common-subsequence table costs one cell per pair of lines,
 * and a memo is capped at 10,000 code points but **not** at a number of
 * lines: 10,000 newlines is a legal body, and two of them would ask for
 * 10^8 cells inside a render. Past this many cells the comparison falls
 * back to "all of one, then all of the other", which is still a true
 * description of the change and costs nothing.
 */
const MAX_TABLE_CELLS = 250_000;

/**
 * The length of the common run at the start of two line lists.
 *
 * Trimming both ends before the table is what keeps the fallback above
 * from firing on the ordinary case — editing one line of a long memo
 * leaves a middle of two lines however long the memo is.
 */
function commonPrefixLength(
  before: readonly string[],
  after: readonly string[],
): number {
  const limit = Math.min(before.length, after.length);
  let length = 0;
  while (length < limit && before[length] === after[length]) length += 1;
  return length;
}

function commonSuffixLength(
  before: readonly string[],
  after: readonly string[],
  skip: number,
): number {
  const limit = Math.min(before.length, after.length) - skip;
  let length = 0;
  while (
    length < limit &&
    before[before.length - 1 - length] === after[after.length - 1 - length]
  ) {
    length += 1;
  }
  return length;
}

type Change = Readonly<{ kind: DiffLineKind; text: string }>;

/**
 * The classic LCS table, backtracked into a run of changes.
 *
 * `table[i][j]` is the length of the longest common subsequence of
 * `before[i..]` and `after[j..]`, so the walk below reads forward and the
 * output comes out in order without a reversal.
 */
function lcsChanges(
  before: readonly string[],
  after: readonly string[],
): Change[] {
  const rows = before.length;
  const columns = after.length;
  const table: number[][] = Array.from({ length: rows + 1 }, () =>
    new Array<number>(columns + 1).fill(0),
  );
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = columns - 1; j >= 0; j--) {
      const row = table[i] as number[];
      const nextRow = table[i + 1] as number[];
      row[j] =
        before[i] === after[j]
          ? (nextRow[j + 1] as number) + 1
          : Math.max(nextRow[j] as number, row[j + 1] as number);
    }
  }

  const changes: Change[] = [];
  let i = 0;
  let j = 0;
  while (i < rows && j < columns) {
    if (before[i] === after[j]) {
      changes.push({ kind: "context", text: before[i] as string });
      i += 1;
      j += 1;
      continue;
    }
    // A tie keeps the removal first, so a replaced line reads as `−` then
    // `+` — the order the design draws and the order a reader expects.
    const dropBefore = (table[i + 1] as number[])[j] as number;
    const dropAfter = (table[i] as number[])[j + 1] as number;
    if (dropBefore >= dropAfter) {
      changes.push({ kind: "removed", text: before[i] as string });
      i += 1;
    } else {
      changes.push({ kind: "added", text: after[j] as string });
      j += 1;
    }
  }
  for (; i < rows; i++) {
    changes.push({ kind: "removed", text: before[i] as string });
  }
  for (; j < columns; j++) {
    changes.push({ kind: "added", text: after[j] as string });
  }
  return changes;
}

/**
 * Compares two bodies line by line.
 *
 * Identical bodies answer with every line as context, not with an empty
 * list: the panel still shows what is there, and "no difference" is the
 * caller's reading of it ({@link hasDifference}).
 */
export function diffLines(before: string, after: string): DiffLine[] {
  const beforeLines = before.split("\n");
  const afterLines = after.split("\n");

  const prefix = commonPrefixLength(beforeLines, afterLines);
  const suffix = commonSuffixLength(beforeLines, afterLines, prefix);
  const beforeMiddle = beforeLines.slice(prefix, beforeLines.length - suffix);
  const afterMiddle = afterLines.slice(prefix, afterLines.length - suffix);

  const middle: Change[] =
    beforeMiddle.length * afterMiddle.length > MAX_TABLE_CELLS
      ? [
          ...beforeMiddle.map((text): Change => ({ kind: "removed", text })),
          ...afterMiddle.map((text): Change => ({ kind: "added", text })),
        ]
      : lcsChanges(beforeMiddle, afterMiddle);

  const changes: Change[] = [
    ...beforeLines
      .slice(0, prefix)
      .map((text): Change => ({ kind: "context", text })),
    ...middle,
    ...beforeLines
      .slice(beforeLines.length - suffix)
      .map((text): Change => ({ kind: "context", text })),
  ];
  return changes.map((change, index) => ({ ...change, index }));
}

export function hasDifference(lines: readonly DiffLine[]): boolean {
  return lines.some((line) => line.kind !== "context");
}

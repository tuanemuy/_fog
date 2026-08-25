/**
 * The normalisation the search index stores text under.
 *
 * NFKC folds the width and compatibility variants that a Japanese input
 * method produces for the same word, so a half-width query matches a
 * full-width body. It is applied on the way **in**; the query side has to
 * apply the very same transform, or the two stop meeting.
 *
 * Trimming is only about the ends: the original text — with its spacing
 * intact — stays in `memos.body` / `documents.body`, which is where a
 * snippet is cut from.
 */
export function normalizeForIndex(value: string): string {
  return value.normalize("NFKC").trim();
}

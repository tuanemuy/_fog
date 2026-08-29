/**
 * Counts a string in Unicode code points, not UTF-16 code units.
 *
 * Every "N 文字" bound in the spec is a code-point bound (memo bodies,
 * client names, passwords). `String.prototype.length` counts surrogate
 * pairs twice, which silently relaxes minimums and tightens maximums for
 * text containing emoji or non-BMP scripts — on a password minimum that is
 * a real weakening. Domains that enforce a length invariant use this.
 */
export function codePointLength(value: string): number {
  let count = 0;
  for (const _ of value) count++;
  return count;
}

const SNIPPET_MAX_LENGTH = 140;

const ELLIPSIS = "…";

/**
 * How much of a memo's body travels as a preview of it: 140 code points,
 * with an ellipsis where the cut was made.
 *
 * Cut on the object's side rather than by the screen: a topic whose
 * documents cite a hundred memos would otherwise put a hundred full bodies
 * — up to 10,000 code points each — on the wire so that the list could show
 * two lines of each.
 *
 * It lives here, transport-free, because the same memo is previewed on both
 * sides of a save: the editor shows candidates it has not yet cited, and the
 * reading screens show the sources of a document that was. Two copies of the
 * rule would let those two views of one memo disagree, and neither a type
 * nor a test would see it.
 */
export function snippetOf(body: string): string {
  const characters = [...body];
  if (characters.length <= SNIPPET_MAX_LENGTH) return body;
  return `${characters.slice(0, SNIPPET_MAX_LENGTH).join("")}${ELLIPSIS}`;
}

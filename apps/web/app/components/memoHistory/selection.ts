/**
 * Which revisions the history screen is comparing.
 *
 * **Order is meaning, not a set**: the first pick is the left side of the
 * diff and the one a rollback restores, the second is what it is compared
 * against. Keeping it as a list is what lets the screen name a side rather
 * than "one of the two".
 */
export type Selection = readonly number[];

export const NO_SELECTION: Selection = [];

export type SelectionRole = "比較元" | "比較先";

/**
 * What clicking a revision does to the selection.
 *
 * Clicking a selected revision clears it. A third click starts a new pair
 * from the revision just clicked, so re-comparing never requires
 * deselecting twice — that is the whole of P-05's「選び直すと切り替わる」.
 */
export function nextSelection(
  selection: Selection,
  revisionNumber: number,
): Selection {
  if (selection.includes(revisionNumber)) {
    return selection.filter((picked) => picked !== revisionNumber);
  }
  return selection.length >= 2
    ? [revisionNumber]
    : [...selection, revisionNumber];
}

/** The label a selected row carries, or `null` when it is not selected. */
export function selectionRole(
  selection: Selection,
  revisionNumber: number,
): SelectionRole | null {
  const index = selection.indexOf(revisionNumber);
  if (index === 0) return "比較元";
  if (index === 1) return "比較先";
  return null;
}

/** The pair a comparison needs, or `null` while fewer than two are picked. */
export function selectedPair(
  selection: Selection,
): Readonly<{ base: number; target: number }> | null {
  const [base, target] = selection;
  if (base === undefined || target === undefined) return null;
  return { base, target };
}

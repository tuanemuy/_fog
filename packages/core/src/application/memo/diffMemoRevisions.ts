import { ValidationError } from "@repo/core/application/errors";
import type { ServiceArgs } from "../types";
import { type RevisionView, toRevisionView } from "./view";

export type DiffMemoRevisionsInput = {
  userId: string;
  memoId: string;
  baseRevisionNumber: number;
  targetRevisionNumber: number;
};

export type DiffMemoRevisionsOutput = {
  base: RevisionView;
  target: RevisionView;
};

/**
 * The full text of two revisions of one memo (S-TL-05).
 *
 * **The difference between them is not computed here, and no layer below
 * this one stores it.** A revision is a whole snapshot; a diff is a way of
 * reading two of them, so building and rendering one belongs to the
 * presentation layer, and this usecase hands over the two texts and their
 * metadata unchanged.
 *
 * **The two are returned in the order they were asked for.** Swapping them
 * to put the older one first would silently change which side of the
 * rendered diff counts as "before".
 *
 * Reads through the revision table alone: a memo that is absent has no
 * revisions, so `NotFoundError` covers "no such memo" and "no such
 * revision" without either being asked separately. Revisions of a memo in
 * the trash read normally, on the same terms as
 * {@link listMemoRevisions}.
 */
export async function diffMemoRevisions({
  container,
  input,
}: ServiceArgs<DiffMemoRevisionsInput>): Promise<DiffMemoRevisionsOutput> {
  // A cross-field rule over the DTO rather than an invariant of either
  // number, so neither `RevisionNumber.create` could catch it: comparing a
  // revision with itself is a request nothing downstream can answer
  // usefully.
  if (input.baseRevisionNumber === input.targetRevisionNumber) {
    throw new ValidationError(
      "SAME_REVISION_NUMBER",
      "A diff needs two different revisions",
    );
  }
  const result = await container.memoGateway.readRevisionPair(input.userId, {
    memoId: input.memoId,
    baseRevisionNumber: input.baseRevisionNumber,
    targetRevisionNumber: input.targetRevisionNumber,
  });
  return {
    base: toRevisionView(result.base),
    target: toRevisionView(result.target),
  };
}

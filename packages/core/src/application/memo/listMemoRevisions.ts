import type { ServiceArgs } from "../types";
import { type RevisionSummaryView, toRevisionSummaryView } from "./view";

export type ListMemoRevisionsInput = {
  userId: string;
  memoId: string;
};

export type ListMemoRevisionsOutput = {
  memoId: string;
  latestRevisionNumber: number;
  /** `revisionNumber` ascending; never empty for a memo that exists. */
  revisions: readonly RevisionSummaryView[];
};

/**
 * The revision history of one memo — who and when (S-TL-05).
 *
 * **No bodies.** A list of "who edited when" is what the screen draws, and
 * the two places a body is actually needed — the diff and the rollback
 * confirmation — fetch it themselves; carrying every snapshot here would
 * put the whole history of a 10,000-character memo on the wire to render a
 * column of timestamps.
 *
 * **Reads through `findByIdIncludingTrashed`, unlike {@link editMemo}.**
 * Looking at the history of a memo that is in the trash is something the
 * human UI is allowed to do — this screen is reached from the trash as
 * well — while editing one is not. This entry is never wired to the AI
 * surface.
 *
 * A history with a single entry is not a special case here: hiding the
 * diff and rollback controls for it is the screen's judgement.
 */
export async function listMemoRevisions({
  container,
  input,
}: ServiceArgs<ListMemoRevisionsInput>): Promise<ListMemoRevisionsOutput> {
  const result = await container.memoGateway.readMemoRevisions(input.userId, {
    memoId: input.memoId,
  });
  return {
    memoId: result.memoId,
    latestRevisionNumber: result.latestRevisionNumber,
    revisions: result.revisions.map(toRevisionSummaryView),
  };
}

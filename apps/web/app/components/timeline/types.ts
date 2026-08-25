import type { TimelineItemView } from "@repo/core/application/memo/view";

/**
 * The list as the server handed it over, whichever read produced it.
 *
 * The three reads answer differently shaped things — a page with one
 * continuation, a page around a date with two, a positioned arrival with
 * two and a state — and the island owns a list either way, so they are
 * folded into one shape here rather than branched on inside it.
 *
 * `targetState` is `null` when the visit is not a positioned arrival at
 * all, which is what distinguishes "nothing to say" from "the memo you
 * were sent to is not there".
 */
export type TimelineSeed = Readonly<{
  items: readonly TimelineItemView[];
  olderCursor: string | null;
  newerCursor: string | null;
  targetMemoId: string | null;
  targetState: "found" | "trashed" | "notFound" | null;
}>;

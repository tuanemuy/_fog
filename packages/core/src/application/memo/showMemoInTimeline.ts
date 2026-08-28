import type { ServiceArgs } from "../types";
import { DEFAULT_TIMELINE_LIMIT } from "./getTimeline";
import { type TimelineItemView, toTimelineItemView } from "./view";

export type ShowMemoInTimelineInput = {
  userId: string;
  memoId: string;
  limit?: number;
};

export type ShowMemoInTimelineOutput = {
  targetState: "found" | "trashed" | "notFound";
  targetMemoId: string;
  items: readonly TimelineItemView[];
  olderCursor: string | null;
  newerCursor: string | null;
};

/**
 * The landing point for "show this memo in the timeline" arrivals from
 * other screens (P-04).
 *
 * **The three states are an answer, not three failures.** A memo in the
 * trash and a memo that is gone are both things the screen explains and
 * then falls back to the ordinary timeline from; raising instead would
 * leave it with nothing to fall back to. A memo belonging to somebody
 * else reads as absent — the object being addressed does not contain it,
 * so the fact that it exists elsewhere never surfaces.
 *
 * Scrolling to the target and highlighting it are the screen's, from
 * `targetMemoId`.
 */
export async function showMemoInTimeline({
  container,
  input,
}: ServiceArgs<ShowMemoInTimelineInput>): Promise<ShowMemoInTimelineOutput> {
  const result = await container.memoGateway.readTimelineAroundMemo(
    input.userId,
    {
      memoId: input.memoId,
      limit: input.limit ?? DEFAULT_TIMELINE_LIMIT,
    },
  );
  return {
    targetState: result.targetState,
    targetMemoId: result.targetMemoId,
    items: result.items.map(toTimelineItemView),
    olderCursor: result.olderCursor,
    newerCursor: result.newerCursor,
  };
}

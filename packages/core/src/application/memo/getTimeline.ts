import type { ServiceArgs } from "../types";
import { type TimelineItemView, toTimelineItemView } from "./view";

/** The page size a caller gets when it does not ask for one. */
export const DEFAULT_TIMELINE_LIMIT = 50;

export type GetTimelineInput = {
  userId: string;
  /** `null` (the default) reads from the head. Required by `"newer"`. */
  cursor?: string | null;
  direction?: "older" | "newer";
  limit?: number;
  /** Blank is the same as absent: no filter. */
  keyword?: string | null;
};

export type GetTimelineOutput = {
  items: readonly TimelineItemView[];
  nextCursor: string | null;
};

/**
 * Reads one page of the timeline (S-TL-02), optionally filtered by
 * keyword (S-TL-03).
 *
 * `keyword` is a substring match on the body, scanned inside the timeline
 * index's range. It is deliberately **not** routed through the FTS5
 * index: full-text search is a separate contract with its own matching
 * and ranking, and quietly answering this filter from it would give the
 * same input two different sets of results depending on which screen
 * asked.
 *
 * Grouping by day is not here either. It is a way of drawing the list,
 * the domain has no such concept, and a page boundary that fell inside a
 * day would make it a lie.
 *
 * Zero results is `items: []` and not an error — an empty timeline and a
 * filter nothing matched are both things the screen has a sentence for.
 */
export async function getTimeline({
  container,
  input,
}: ServiceArgs<GetTimelineInput>): Promise<GetTimelineOutput> {
  const page = await container.memoGateway.readTimelinePage(input.userId, {
    cursor: input.cursor ?? null,
    direction: input.direction ?? "older",
    limit: input.limit ?? DEFAULT_TIMELINE_LIMIT,
    keyword: input.keyword ?? null,
  });
  return {
    items: page.items.map(toTimelineItemView),
    nextCursor: page.nextCursor,
  };
}

import { ValidationError } from "../errors";
import type { ServiceArgs } from "../types";
import { DEFAULT_TIMELINE_LIMIT } from "./getTimeline";
import { type TimelineItemView, toTimelineItemView } from "./view";

export type JumpToDateInput = {
  userId: string;
  /**
   * The **end** of the selected day in the display zone (23:59:59.999),
   * not its start.
   *
   * The anchor rule looks back 24 hours from this instant and takes the
   * newest memo in that window, so the end of the day is what makes that
   * window the day itself (`.thread/2/adr.md` ADR-006). A caller passing
   * the day's start silently lands on the day before, and `Date` — an
   * instant — cannot express the difference in the type.
   */
  date: Date;
  limit?: number;
  /** Carried so a jump made while filtering stays inside the filter. */
  keyword?: string | null;
};

export type JumpToDateOutput = {
  items: readonly TimelineItemView[];
  olderCursor: string | null;
  newerCursor: string | null;
};

/**
 * Jumps to a date (S-TL-03) and returns the page around it, with a cursor
 * for each direction so reading can continue both ways.
 *
 * **A date holding no memo is not an empty answer.** The read lands on the
 * nearest memo on either side, so a jump always arrives somewhere; a date
 * outside the timeline altogether lands on its nearest end. Only a
 * timeline with nothing in it at all — or a keyword nothing matches —
 * comes back empty, and that is not an error either.
 *
 * The date is checked here because `Date` is the input type and an
 * unparsed one is `NaN` rather than a throw: it would otherwise cross the
 * boundary as a number nobody can seek to.
 */
export async function jumpToDate({
  container,
  input,
}: ServiceArgs<JumpToDateInput>): Promise<JumpToDateOutput> {
  const dateMs = input.date.getTime();
  if (Number.isNaN(dateMs)) {
    throw new ValidationError("INVALID_DATE", "Invalid date");
  }

  const around = await container.memoGateway.readTimelineAroundDate(
    input.userId,
    {
      dateMs,
      limit: input.limit ?? DEFAULT_TIMELINE_LIMIT,
      keyword: input.keyword ?? null,
    },
  );
  return {
    items: around.items.map(toTimelineItemView),
    olderCursor: around.olderCursor,
    newerCursor: around.newerCursor,
  };
}

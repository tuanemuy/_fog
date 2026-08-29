import { DISPLAY_TIME_ZONE, timeLabel } from "@/components/timeline/format";

/**
 * How the document screens render instants.
 *
 * The zone comes from the timeline's formatters rather than from a second
 * copy of it: the two screens link into each other, so a memo must not be
 * read one way here and another there.
 */
const DAY_LABEL = new Intl.DateTimeFormat("ja-JP", {
  timeZone: DISPLAY_TIME_ZONE,
  year: "numeric",
  month: "long",
  day: "numeric",
});

/** 「2026年7月20日 12:42 PM 更新」— when the document was last written to. */
export function documentUpdatedLabel(at: Date): string {
  return `${DAY_LABEL.format(at)} ${timeLabel(at)} 更新`;
}

/** 「2026年7月20日 12:30 PM」— when a source memo was posted. */
export function sourcePostedLabel(at: Date): string {
  return `${DAY_LABEL.format(at)} ${timeLabel(at)}`;
}

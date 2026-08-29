import type { TopicWithDocumentsView } from "@repo/core/application/knowledge/view";
import { DISPLAY_TIME_ZONE, timeLabel } from "@/components/timeline/format";

/**
 * How the topic screens render instants, and how a topic list is split
 * into the two sections it is drawn as.
 *
 * Everything here is a pure function of its arguments, which is what lets
 * the islands stay a rendering of them.
 *
 * The zone and the clock come from the timeline's formatters rather than
 * from a second copy of them: the two screens link into each other, so a
 * memo must not be read one way here and another there.
 */

/**
 * The day half, which is topics' own: it carries no year, because the
 * label sits beside a topic rather than heading a day of the timeline.
 */
const DAY_LABEL = new Intl.DateTimeFormat("ja-JP", {
  timeZone: DISPLAY_TIME_ZONE,
  month: "long",
  day: "numeric",
});

/** 「7月20日 更新」— when a document was last written to. */
export function updatedLabel(at: Date): string {
  return `${DAY_LABEL.format(at)} 更新`;
}

/** 「7月20日 12:30 PM」— when a related memo was posted. */
export function postedLabel(at: Date): string {
  return `${DAY_LABEL.format(at)} ${timeLabel(at)}`;
}

export type TopicSections = Readonly<{
  active: readonly TopicWithDocumentsView[];
  archived: readonly TopicWithDocumentsView[];
}>;

/**
 * Splits one read into the two sections the screen draws.
 *
 * The list is fetched once with the completed topics included and divided
 * here rather than read twice: two reads would cost a second round trip to
 * produce a division the screen already holds, and the two could disagree
 * about a topic completed between them.
 *
 * The order inside each section is the one the repository returned — by
 * name — so this only partitions and never sorts.
 */
export function splitTopics(
  topics: readonly TopicWithDocumentsView[],
): TopicSections {
  const active: TopicWithDocumentsView[] = [];
  const archived: TopicWithDocumentsView[] = [];
  for (const topic of topics) {
    if (topic.status === "archived") archived.push(topic);
    else active.push(topic);
  }
  return { active, archived };
}

/**
 * Which of the list screen's two bodies to draw.
 *
 * "Nothing at all" is the empty state with its invitation to create the
 * first topic. A reader whose topics are **all** completed is not in it:
 * the list is not empty, it is folded, and telling them to write their
 * first topic would be false.
 */
export function selectTopicsBody(sections: TopicSections): "list" | "empty" {
  return sections.active.length + sections.archived.length === 0
    ? "empty"
    : "list";
}

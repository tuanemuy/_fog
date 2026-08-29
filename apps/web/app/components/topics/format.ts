import type { TopicWithDocumentsView } from "@repo/core/application/knowledge/view";

/**
 * How the topic screens render instants, and how a topic list is split
 * into the two sections it is drawn as.
 *
 * Everything here is a pure function of its arguments, which is what lets
 * the islands stay a rendering of them.
 *
 * **The zone is fixed rather than the viewer's**, for the same reason the
 * timeline's is: these strings are produced twice — once while the server
 * renders the island, once when the browser hydrates it — and a zone that
 * differed between the two would make the two renders disagree. The product
 * is Japanese throughout, so the reader's day and this one coincide.
 */
const DISPLAY_TIME_ZONE = "Asia/Tokyo";

const DAY_LABEL = new Intl.DateTimeFormat("ja-JP", {
  timeZone: DISPLAY_TIME_ZONE,
  month: "long",
  day: "numeric",
});

// The clock half is `en-US` for the same reason the timeline's is: it is
// the one locale that renders「12:30 PM」rather than「午後00:30」, and the
// two screens link into each other, so a memo must not read one way here
// and another there.
const TIME_LABEL = new Intl.DateTimeFormat("en-US", {
  timeZone: DISPLAY_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
});

/** 「7月20日 更新」— when a document was last written to. */
export function updatedLabel(at: Date): string {
  return `${DAY_LABEL.format(at)} 更新`;
}

/** 「7月20日 12:30 PM」— when a related memo was posted. */
export function postedLabel(at: Date): string {
  return `${DAY_LABEL.format(at)} ${TIME_LABEL.format(at)}`;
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

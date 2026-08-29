import type {
  ActorView,
  SourceDocumentView,
  TimelineItemView,
} from "@repo/core/application/memo/view";
import type { TimelineView } from "@/components/timeline/schema";
import type { TimelineSeed } from "@/components/timeline/types";

/**
 * How the timeline renders instants, and how a page of memos is shaped
 * into the list the screen draws.
 *
 * Everything here is a pure function of its arguments, which is what lets
 * the island stay a rendering of them: grouping, the landing point of a
 * jump, the re-base after a refetch and the choice between the screen's
 * states are all decided in this file and tested without a DOM.
 *
 * **The zone is fixed rather than the viewer's.** These strings are
 * produced twice — once while the server renders the island, once when the
 * browser hydrates it — and a zone that differs between the two does not
 * merely reformat a label: the day a memo falls into decides which
 * heading it sits under, so the two renders would disagree on the shape of
 * the list, not just on its text. Cloudflare Workers run in UTC and a
 * reader does not, so "the system zone" is exactly the value that cannot
 * be used. The product is Japanese throughout, so the reader's day and
 * this one coincide.
 */
export const DISPLAY_TIME_ZONE = "Asia/Tokyo";

const DAY_KEY = new Intl.DateTimeFormat("en-CA", {
  timeZone: DISPLAY_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const DAY_LABEL = new Intl.DateTimeFormat("ja-JP", {
  timeZone: DISPLAY_TIME_ZONE,
  year: "numeric",
  month: "long",
  day: "numeric",
});

const TIME_LABEL = new Intl.DateTimeFormat("en-US", {
  timeZone: DISPLAY_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
});

const DAY_MS = 86_400_000;

/** `YYYY-MM-DD` in the display zone — what memos are grouped by. */
export function dayKey(at: Date): string {
  return DAY_KEY.format(at);
}

export function dayLabel(at: Date): string {
  return DAY_LABEL.format(at);
}

/**
 * "今日" / "昨日", or nothing.
 *
 * `now` is an argument rather than a reading of the clock so that the
 * server render and the hydration agree; taking it here would make the
 * label depend on which of the two ran.
 */
export function relativeDayLabel(at: Date, now: Date): string | null {
  const today = dayKey(now);
  if (dayKey(at) === today) return "今日";
  if (dayKey(at) === dayKey(new Date(now.getTime() - DAY_MS))) return "昨日";
  return null;
}

export function timeLabel(at: Date): string {
  return TIME_LABEL.format(at);
}

/** The `YYYY-MM-DD` a `<input type="date">` round-trips through. */
export function toDateInputValue(at: Date): string {
  return dayKey(at);
}

/**
 * The instant a picked day jumps to: the **end** of it.
 *
 * The repository anchors on the memo nearest this instant, so asking for
 * the day's last moment is what makes the chosen day itself — rather than
 * the day after it — the nearest thing when both are candidates. It does
 * **not** decide where the page opens: `findTimelineAround` spends half
 * its budget on the newer side of the anchor, so the top of the returned
 * page is roughly half a page newer than the day that was picked. Landing
 * on the day is the screen's job, and `dayJumpAnchor` below is where it
 * happens.
 */
export function endOfDay(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match === null) return null;
  const [, year, month, day] = match;
  // `+09:00` is the display zone's offset, which Japan holds all year.
  const at = new Date(`${year}-${month}-${day}T23:59:59.999+09:00`);
  return Number.isNaN(at.getTime()) ? null : at;
}

export type DayGroup = Readonly<{
  key: string;
  label: string;
  sub: string | null;
  items: readonly TimelineItemView[];
}>;

/**
 * Splits the list into day headings.
 *
 * Grouping is a way of drawing the timeline and nothing the domain knows
 * about, which is why it happens here and not behind the usecase: a page
 * boundary falling inside a day must not turn into two headings for one
 * day, and only the side holding the whole rendered list can see that.
 */
export function groupByDay(
  items: readonly TimelineItemView[],
  now: Date,
): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const item of items) {
    const key = dayKey(item.postedAt);
    const last = groups[groups.length - 1];
    if (last !== undefined && last.key === key) {
      groups[groups.length - 1] = { ...last, items: [...last.items, item] };
      continue;
    }
    groups.push({
      key,
      label: dayLabel(item.postedAt),
      sub: relativeDayLabel(item.postedAt, now),
      items: [item],
    });
  }
  return groups;
}

/** The element id a day heading is rendered with. */
export function dayElementId(key: string): string {
  return `day-${key}`;
}

/** The element id one memo is rendered with. */
export function memoElementId(id: string): string {
  return `memo-${id}`;
}

/**
 * Where a jump to `day` has to scroll for the jump to be observable.
 *
 * The page the repository returns is centred on its anchor, so the day
 * that was picked sits about half a page down from the top; without this
 * the reader arrives at memos *newer* than the day they asked for and has
 * to find it by hand. When the page contains the day, its heading is the
 * landing point. When it does not — the day holds no memos at all — the
 * nearest memo is, on the same "nearest to the day, newer side on a tie"
 * rule the repository anchors with, so the two agree on what "closest"
 * means.
 */
export function dayJumpAnchor(
  items: readonly TimelineItemView[],
  day: string,
): string | null {
  const target = endOfDay(day);
  if (target === null) return null;
  const dayEnds = target.getTime();
  // The day is `(dayEnds - 24h, dayEnds]`, so its first instant is one
  // millisecond past the lower edge. The repository measures the older
  // side from the same instant; taking the edge itself here would make
  // the two disagree by a millisecond on where a jump lands.
  const dayOpens = dayEnds - DAY_MS + 1;
  let nearest: TimelineItemView | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const item of items) {
    if (dayKey(item.postedAt) === day) return dayElementId(day);
    // Distance from the day rather than from its last instant, which is
    // the repository's rule: every remaining memo lies beyond one edge of
    // the day, and it is measured from that edge.
    const at = item.postedAt.getTime();
    const distance = at > dayEnds ? at - dayEnds : dayOpens - at;
    // Items run newest first and the comparison is strict, so the newer
    // of two equidistant memos is the one that stays.
    if (distance < nearestDistance) {
      nearest = item;
      nearestDistance = distance;
    }
  }
  return nearest === null ? null : memoElementId(nearest.id);
}

/**
 * Timeline order: newest first, ties broken by descending id.
 *
 * This is the order the repository's cursor walks — `(posted_at, id) <
 * (?, ?)` — so a merge done with it produces a list a cursor can still
 * continue.
 */
function compareTimelineOrder(a: TimelineItemView, b: TimelineItemView) {
  const byInstant = b.postedAt.getTime() - a.postedAt.getTime();
  if (byInstant !== 0) return byInstant;
  if (a.id === b.id) return 0;
  return a.id < b.id ? 1 : -1;
}

/**
 * Folds a freshly read seed back into the pages already on screen.
 *
 * A refetch of the *same* list (the `router.invalidate()` after a post)
 * hands back a page of the same size shifted by whatever was added, so
 * keeping only the new seed would drop the memos it pushed off its own
 * tail — one per memo added, and every page read after it. Keeping only
 * the old list would drop the memo just written. Both are kept, and the
 * ids that appear in each are the ones that de-duplicate them.
 */
export function mergeTimelineItems(
  seedItems: readonly TimelineItemView[],
  previous: readonly TimelineItemView[],
): readonly TimelineItemView[] {
  const inSeed = new Set(seedItems.map((item) => item.id));
  const kept = previous.filter((item) => !inSeed.has(item.id));
  if (kept.length === 0) return seedItems;
  // Sharing nothing means the two lists do not meet: enough was written
  // between the reads to push the whole of the previous head out of the
  // seed's range, and joining them would leave a gap in the middle that
  // no cursor read afterwards can fill. Dropping the older pages loses
  // less than hiding a hole in the list does.
  if (kept.length === previous.length) return seedItems;
  return [...seedItems, ...kept].sort(compareTimelineOrder);
}

/**
 * Which of the screen's three list states the timeline is in.
 *
 * The distinction that matters is between "you have written nothing" and
 * "nothing here matches", and a positioned arrival that fell back to the
 * plain timeline is in the first of those however it was reached — the
 * `memoId` still in the URL no longer narrows anything.
 *
 * A picked day does not narrow anything either: the anchor falls back to
 * the nearest memo anywhere in the timeline, so a jump comes back empty
 * only when there is nothing to come back with. It is the keyword beside
 * it, if any, that makes an empty page a filtered one.
 */
export function selectTimelineBody(
  itemCount: number,
  view: TimelineView,
  targetState: TimelineSeed["targetState"],
): "list" | "empty" | "noMatch" {
  if (itemCount > 0) return "list";
  if (targetState === "trashed" || targetState === "notFound") return "empty";
  switch (view.mode) {
    case "memo":
      return "empty";
    default:
      return view.keyword === null ? "empty" : "noMatch";
  }
}

/**
 * Who got in first, as the conflict warning names them.
 *
 * A human actor reads "別のセッション" rather than the history screen's
 * "あなた" because this sentence names the side that interrupted the edit
 * and not the reader — and the interrupting side is the same account
 * whenever a second session did it, which is exactly the case where
 * "あなた" would make the warning read as the opposite of its point.
 */
export function conflictActorLabel(actor: ActorView): string {
  return actor.kind === "user" ? "別のセッション" : actor.clientName;
}

/**
 * What a positioned arrival has to be told, if anything.
 *
 * Both sentences promise the plain timeline, which is why the caller owes
 * one: they are only true because the read was made again without the
 * memo that could not be shown.
 */
export function timelineNotice(
  targetState: TimelineSeed["targetState"],
): string | null {
  switch (targetState) {
    case "trashed":
      return "指定されたメモはゴミ箱にあります。通常のタイムラインを表示しています。";
    case "notFound":
      return "指定されたメモは見つかりませんでした。通常のタイムラインを表示しています。";
    default:
      return null;
  }
}

/**
 * One step of the memo⇄document trail: whether it leads anywhere, and
 * what it reads as.
 *
 * A soft-deleted target is `"static"` — drawn as a plain element rather
 * than a disabled link, so the trail still reads while leading nowhere.
 * A hard-deleted one never reaches either list at all.
 *
 * The shape sits here rather than beside the document screens so that both
 * ends of the trail depend on the timeline and not on each other:
 * `document/format.ts` shapes the memo end and reads this type from here,
 * the same direction `DISPLAY_TIME_ZONE` already travels.
 */
export type TrailStep = Readonly<{
  kind: "link" | "static";
  label: string;
}>;

/**
 * A document this memo was used as a source for (S-TL-07).
 *
 * The document side spells "no longer reachable" as `isTrashed` where the
 * memo side spells it `deleted` (`sourceMemoStep`), and reading the wrong
 * field would turn a dead step back into a live link with nothing to catch
 * it.
 */
export function sourceDocumentStep(document: SourceDocumentView): TrailStep {
  return document.isTrashed
    ? { kind: "static", label: "削除済みのドキュメント" }
    : { kind: "link", label: document.title };
}

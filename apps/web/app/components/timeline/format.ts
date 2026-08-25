/**
 * How the timeline renders instants.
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
const DISPLAY_TIME_ZONE = "Asia/Tokyo";

const DAY_KEY = new Intl.DateTimeFormat("en-CA", {
  timeZone: DISPLAY_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const DAY_LABEL = new Intl.DateTimeFormat("ja-JP", {
  timeZone: DISPLAY_TIME_ZONE,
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
 * The timeline reads newest first, so landing on the last moment of the
 * chosen day puts the top of that day's group at the top of the page.
 * Seeking to its first moment would land on the day's oldest memo and put
 * the rest of it off-screen above.
 */
export function endOfDay(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match === null) return null;
  const [, year, month, day] = match;
  // `+09:00` is the display zone's offset, which Japan holds all year.
  const at = new Date(`${year}-${month}-${day}T23:59:59.999+09:00`);
  return Number.isNaN(at.getTime()) ? null : at;
}

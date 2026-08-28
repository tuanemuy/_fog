import { z } from "zod";

/**
 * Transport-boundary schemas for the timeline — shape and DoS only.
 *
 * The meaningful rules about a memo body (non-empty, at most 10,000 code
 * points) belong to `MemoBody` and must surface as a `BusinessRuleError`;
 * restating them here would report a 10,001-character body as a transport
 * failure and give the same input two different answers the moment the
 * two copies drifted. The ceiling below only keeps a multi-megabyte body
 * away from the Durable Object.
 *
 * It is set past twice the domain's 10,000 code points because `.max()`
 * counts UTF-16 code units, where one non-BMP code point costs two: only a
 * ceiling above 20,002 units lets a 10,001-code-point emoji body reach
 * `MemoBody` and fail there as a `BusinessRuleError`.
 */
export const MEMO_BODY_MAX_LENGTH = 40_000;

/** Matches the repository's page-size contract, which refuses the rest. */
const limitField = z.number().int().min(1).max(100);

const cursorField = z.string().min(1).max(512);

/**
 * The keyword ceiling, shared with the input that has to respect it.
 *
 * `timelineSearchSchema.keyword` ends in `.catch(undefined)`, so a keyword
 * past this length is not rejected — it silently becomes "no filter" and
 * the reader sees every memo back. The field's own `maxLength` is what
 * keeps that from happening, which only holds while the two read the same
 * number.
 */
export const KEYWORD_MAX_LENGTH = 200;

const keywordField = z.string().max(KEYWORD_MAX_LENGTH);

/**
 * The `memoId` ceiling, shared with every boundary that carries one.
 *
 * The same id travels in the timeline's URL, in the inline edit's payload
 * and in the history screen's own schemas, and each of those is a separate
 * transport boundary that decides on its own whether to let the value
 * through. A boundary reading a smaller number would refuse an id the
 * others just accepted, so the shape of that refusal would depend on which
 * screen the reader came from. Sharing the constant is what keeps that
 * from being possible.
 */
export const MEMO_ID_MAX_LENGTH = 128;

const memoIdField = z.string().min(1).max(MEMO_ID_MAX_LENGTH);

/**
 * The URL's own state, as the transport boundary sees it.
 *
 * The three fields stay flat and independent here because the router types
 * `navigate({ search })` from this schema: folding them into a union with
 * a `.transform` would make the shape a caller has to produce differ from
 * the shape it reads back. The exclusivity between them is a derivation
 * instead — see `toTimelineView`. Empty strings are dropped so that
 * clearing a filter leaves no `?keyword=` behind.
 */
export const timelineSearchSchema = z.object({
  keyword: keywordField.optional().catch(undefined),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .catch(undefined),
  memoId: memoIdField.optional().catch(undefined),
});

export type TimelineSearch = z.infer<typeof timelineSearchSchema>;

/**
 * Which list the URL is asking for, as one value.
 *
 * The three reads are exclusive: an arrival aimed at one memo wins over a
 * date, and a date over the plain head of the list. A positioned arrival
 * carries no keyword at all — being sent to a memo and then not
 * shown it because a filter was still on is the one outcome the caller
 * cannot have meant — and expressing that here is what keeps a seed read
 * without a filter from ever sitting above pages read with one.
 */
export type TimelineView = Readonly<
  | { mode: "head"; keyword: string | null }
  | { mode: "date"; date: string; keyword: string | null }
  | { mode: "memo"; memoId: string }
>;

/**
 * A keyword that filters, or nothing.
 *
 * Blank is the same as absent all the way down — the repository collapses
 * it too — so a filter of spaces never becomes a search for spaces.
 */
function filterKeyword(raw: string | undefined): string | null {
  const trimmed = raw?.trim() ?? "";
  return trimmed.length === 0 ? null : trimmed;
}

export function toTimelineView(search: TimelineSearch): TimelineView {
  if (search.memoId !== undefined) {
    return { mode: "memo", memoId: search.memoId };
  }
  const keyword = filterKeyword(search.keyword);
  if (search.date !== undefined) {
    return { mode: "date", date: search.date, keyword };
  }
  return { mode: "head", keyword };
}

/**
 * Identity of the population a view reads from.
 *
 * Two seeds sharing this key describe the same list, so the pages already
 * read on the client still continue it; a different key is a different
 * list and the pages under it have lost their starting point.
 *
 * The separator is `\u0000` because no URL-derived field can contain it, so
 * no keyword or date can spell out another view's key.
 */
export function timelineViewKey(view: TimelineView): string {
  switch (view.mode) {
    case "memo":
      return `memo\u0000${view.memoId}`;
    case "date":
      return `date\u0000${view.date}\u0000${view.keyword ?? ""}`;
    default:
      return `head\u0000${view.keyword ?? ""}`;
  }
}

/** The filter in force, which a positioned arrival never has. */
export function viewKeyword(view: TimelineView): string | null {
  return view.mode === "memo" ? null : view.keyword;
}

/** The picked day, or nothing when the view is not a jump. */
export function viewDate(view: TimelineView): string | null {
  return view.mode === "date" ? view.date : null;
}

export const postMemoSchema = z.object({
  body: z
    .string({ message: "メモを入力してください" })
    .min(1, { message: "メモを入力してください" })
    .max(MEMO_BODY_MAX_LENGTH, { message: "メモが長すぎます" }),
});

/**
 * The inline edit's payload.
 *
 * `expectedVersion` is bounded to an integer and no further: 0 is the
 * lower bound `Version` owns, and restating it here would answer a
 * negative with a transport failure rather than with the domain's refusal.
 */
export const editMemoSchema = z.object({
  memoId: memoIdField,
  body: z
    .string({ message: "メモを入力してください" })
    .min(1, { message: "メモを入力してください" })
    .max(MEMO_BODY_MAX_LENGTH, { message: "メモが長すぎます" }),
  expectedVersion: z.number().int(),
});

export const loadTimelineSchema = z.object({
  cursor: cursorField,
  direction: z.union([z.literal("older"), z.literal("newer")]),
  limit: limitField,
  keyword: keywordField.nullable(),
});

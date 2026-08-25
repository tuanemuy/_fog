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
 */
export const MEMO_BODY_MAX_LENGTH = 20_000;

/** Matches the repository's page-size contract, which refuses the rest. */
const limitField = z.number().int().min(1).max(100);

const cursorField = z.string().min(1).max(512);

const keywordField = z.string().max(200);

/**
 * The URL's own state.
 *
 * All three are optional and independent: `memoId` is an arrival from
 * another screen, `date` a jump, `keyword` a filter. Empty strings are
 * dropped so that clearing a filter leaves no `?keyword=` behind.
 */
export const timelineSearchSchema = z.object({
  keyword: keywordField.optional().catch(undefined),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .catch(undefined),
  memoId: z.string().min(1).max(128).optional().catch(undefined),
});

export type TimelineSearch = z.infer<typeof timelineSearchSchema>;

export const postMemoSchema = z.object({
  body: z
    .string({ message: "メモを入力してください" })
    .min(1, { message: "メモを入力してください" })
    .max(MEMO_BODY_MAX_LENGTH, { message: "メモが長すぎます" }),
});

export const loadTimelineSchema = z.object({
  cursor: cursorField,
  direction: z.union([z.literal("older"), z.literal("newer")]),
  limit: limitField,
  keyword: keywordField.nullable(),
});

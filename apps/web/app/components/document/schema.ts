import { z } from "zod";
import {
  KEYWORD_MAX_LENGTH,
  MEMO_ID_MAX_LENGTH,
} from "@/components/timeline/schema";
import { TOPIC_ID_MAX_LENGTH } from "@/components/topics/schema";

/**
 * Transport-boundary schemas for the document screens — shape and DoS only.
 *
 * The meaningful rules about a title or a body (trimmed non-empty, no line
 * break, at most 200 / 1,000,000 code points) belong to `DocumentTitle` and
 * `DocumentBody` and must surface as a `BusinessRuleError`; restating them
 * here would report a 201-character title as a transport failure and give
 * the same input two different answers the moment the two copies drifted.
 * The ceilings below only keep a multi-megabyte payload away from the
 * Durable Object.
 *
 * They are set past twice the domain's bound because `.max()` counts UTF-16
 * code units, where one non-BMP code point costs two: only a ceiling above
 * that lets an over-long emoji title reach `DocumentTitle` and fail there.
 */
export const DOCUMENT_TITLE_MAX_LENGTH = 800;

export const DOCUMENT_BODY_MAX_LENGTH = 4_000_000;

/**
 * The `documentId` ceiling, shared with every boundary that carries one —
 * the detail route's params and each mutation's payload are separate
 * boundaries, and one reading a smaller number would refuse an id the
 * others just accepted.
 */
export const DOCUMENT_ID_MAX_LENGTH = 128;

/** How many memos the create form may cite: at most a page of them. */
export const SOURCE_MEMO_IDS_MAX = 100;

const documentIdField = z.string().min(1).max(DOCUMENT_ID_MAX_LENGTH);

export const documentDetailSchema = z.object({ documentId: documentIdField });

/**
 * Whether an id from the URL can produce a screen at all.
 *
 * Deliberately **stricter than `documentDetailSchema`**, in one direction
 * only: a whitespace-only id passes `.min(1)` (the schema does not trim, so
 * that a blank id fails as the domain's `BusinessRuleError` rather than as
 * a transport failure) and would then die on `DocumentId.create` inside the
 * Durable Object, past the read's `isNotFoundError` catch — so it is
 * trimmed here instead, to settle it as the「見つからない」state
 * `spec/pages/index.md#P-08` defines.
 */
export function isDisplayableDocumentId(raw: string): boolean {
  return raw.trim().length > 0 && raw.length <= DOCUMENT_ID_MAX_LENGTH;
}

export const createDocumentSchema = z.object({
  topicId: z.string().min(1).max(TOPIC_ID_MAX_LENGTH),
  title: z
    .string({ message: "タイトルを入力してください" })
    .min(1, { message: "タイトルを入力してください" })
    .max(DOCUMENT_TITLE_MAX_LENGTH, { message: "タイトルが長すぎます" }),
  body: z
    .string()
    .max(DOCUMENT_BODY_MAX_LENGTH, { message: "本文が長すぎます" }),
  sourceMemoIds: z
    .array(z.string().min(1).max(MEMO_ID_MAX_LENGTH))
    .max(SOURCE_MEMO_IDS_MAX, { message: "出典が多すぎます" }),
});

/** How many memos the source picker offers at once. */
export const SOURCE_MEMO_SEARCH_LIMIT = 20;

export const searchSourceMemosSchema = z.object({
  /** Blank is the same as absent: the newest memos, unfiltered. */
  keyword: z.string().max(KEYWORD_MAX_LENGTH).nullable(),
});

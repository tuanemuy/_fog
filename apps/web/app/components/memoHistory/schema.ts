import { z } from "zod";
import { MEMO_ID_MAX_LENGTH } from "@/components/timeline/schema";

/**
 * Transport-boundary schemas for the memo history screen — shape and DoS
 * only.
 *
 * **`memoId` arrives in the URL**, so it is external input and is checked
 * here before any read runs; emptiness is checked here too.
 *
 * A revision number is bounded to an integer and no further: 1 is the
 * lower bound `RevisionNumber` owns, and restating it would answer a `0`
 * with a transport failure instead of the `BusinessRuleError` the domain
 * raises for it.
 */
const memoIdField = z.string().min(1).max(MEMO_ID_MAX_LENGTH);

const revisionNumberField = z.number().int();

export const memoHistorySchema = z.object({ memoId: memoIdField });

export const diffRevisionsSchema = z.object({
  memoId: memoIdField,
  baseRevisionNumber: revisionNumberField,
  targetRevisionNumber: revisionNumberField,
});

export const rollbackMemoSchema = z.object({
  memoId: memoIdField,
  targetRevisionNumber: revisionNumberField,
});

/**
 * Whether an id from the URL can produce a screen at all.
 *
 * Deliberately **stricter than `memoHistorySchema`**, in one direction
 * only: a whitespace-only id passes `.min(1)` (the schema does not trim, so
 * that a blank id fails as the domain's `BusinessRuleError` rather than as
 * a transport failure) and then dies on `MemoId.create` inside the feed,
 * past `MemoHistoryFeed`'s `isNotFoundError` catch — so it is trimmed here
 * instead, to settle it as the screen state `spec/pages/index.md#P-05`
 * defines for an unusable id. Everything this accepts, the schema accepts.
 */
export function isDisplayableMemoId(raw: string): boolean {
  return raw.trim().length > 0 && raw.length <= MEMO_ID_MAX_LENGTH;
}

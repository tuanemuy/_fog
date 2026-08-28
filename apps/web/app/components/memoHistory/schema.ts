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

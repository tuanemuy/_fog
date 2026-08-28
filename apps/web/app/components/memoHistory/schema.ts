import { z } from "zod";

/**
 * Transport-boundary schemas for the memo history screen — shape and DoS
 * only.
 *
 * **`memoId` arrives in the URL**, so it is external input and is checked
 * here before any read runs. The ceiling matches
 * `timelineSearchSchema.memoId`, which carries the same value across the
 * same boundary; emptiness is checked here too, on the same terms as
 * there.
 *
 * A revision number is bounded to an integer and no further: 1 is the
 * lower bound `RevisionNumber` owns, and restating it would answer a `0`
 * with a transport failure instead of the `BusinessRuleError` the domain
 * raises for it.
 */
const memoIdField = z.string().min(1).max(128);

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

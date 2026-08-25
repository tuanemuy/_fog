import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import {
  claimCandidatesQuery,
  JOBS_TABLE,
  OUTBOX_TABLE,
  type RowTableDescriptor,
} from "../rowRunner";
import { initialiseBucket, nextBucket } from "./helpers";

// This measures the plan of the claim `SELECT`. That the index exists
// under its declared name is pinned separately, by
// `schema.integration.test.ts` comparing the whole list of names.
//
// Deleting or renaming the index turns that red **and this one too**
// (measured on the DO pool, identical for both tables: a delete drops the
// plan to `*_completed_idx`, a rename leaves it naming the new spelling,
// and neither satisfies the `toContain` below) — what the two do not
// share is which one names the cause, and that one is
// `schema.integration.test.ts`. A *narrowed* partial predicate splits by
// how it is spelled (measured the same way): `*_runnable_idx` narrowed to
// `status = 'pending'` is caught here alone, while narrowed to
// `status IN ('pending')` it turns the re-arm assertions in
// `alarmSchedule.integration.test.ts` red as well.
//
// The fallback costs the plan, not the answer: the same rows come back in
// the same order, nothing throws, and the only visible difference is that
// the seek stops being bounded by `next_run_at`.
//
// Asserting "no `SCAN`" does not stand in for the index-name assertion
// below: the fallback to `*_completed_idx` is itself a `SEARCH`, so the
// absence of `SCAN` holds for the very plan this exists to reject. The
// `SCAN` check is kept below as a secondary condition only.
//
// **The bind count here follows whatever the body emits.** If this fails
// with `Wrong number of parameter bindings for SQL query.`, suspect the
// body first — a leased status turned back into a bind parameter puts a
// third `?` into the statement, and that error, not a mismatched index
// name, is the first red a regression produces. Adding a dummy value to
// make it pass would settle the complaint without ever reaching the
// assertions.
//
// Limits:
//
//  1. It is measured on an empty DO with no `sqlite_stat1`, which is why
//     the plan does not depend on row counts. The plan under gathered
//     statistics is not measured; adding `ANALYZE` anywhere would break
//     that premise silently.
//  2. The plan is SQLite's, so it depends on the version workerd bundles.
describe("the claim SELECT seeks the runnable index", () => {
  const expected: readonly {
    table: string;
    descriptor: RowTableDescriptor;
    index: string;
  }[] = [
    { table: "jobs", descriptor: JOBS_TABLE, index: "jobs_runnable_idx" },
    {
      table: "outbox_events",
      descriptor: OUTBOX_TABLE,
      index: "outbox_runnable_idx",
    },
  ];

  it.each(expected)(
    "resolves $table's claim from $index",
    async ({ descriptor, index }) => {
      const stub = await initialiseBucket(nextBucket());

      await runInDurableObject(stub, (_instance, state) => {
        // workerd's `SqlStorage.exec` checks the bind count even for
        // `EXPLAIN QUERY PLAN`. The values themselves do not reach the
        // planner, so only their shape matters.
        const details = state.storage.sql
          .exec<{ detail: string }>(
            `EXPLAIN QUERY PLAN ${claimCandidatesQuery(descriptor)}`,
            0,
            1,
          )
          .toArray()
          .map((row) => row.detail);
        const plan = details.join("\n");

        expect(plan).toContain(index);
        expect(plan).not.toContain("SCAN");

        // Matches the upper bound alone — `next_run_at<`, which is how the
        // plan spells the `next_run_at <= ?` term — rather than the full
        // constraint list (`next_run_at>? AND next_run_at<?`), so deleting
        // the redundant `next_run_at IS NOT NULL` that the lower bound
        // comes from does not turn this red (measured on the DO pool: that
        // deletion leaves `status=? AND next_run_at<?`). A bare
        // `next_run_at` would not do — the lower bound satisfies it on its
        // own, so demoting the due term to a residual filter stayed green
        // (measured the same way: `status=? AND next_run_at>?`). Scoped to
        // the `SEARCH` lines naming the expected index, to guard against a
        // plan that spells the column on a line saying nothing about that
        // seek — an automatic index, another `SEARCH`. Under the
        // `next_run_at<` spelling that plan has not been measured.
        const searchLines = details.filter(
          (detail) => detail.includes("SEARCH") && detail.includes(index),
        );
        expect(searchLines.join("\n")).toContain("next_run_at<");
      });
    },
  );
});

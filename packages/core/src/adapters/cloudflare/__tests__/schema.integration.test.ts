import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import {
  initialiseBucket,
  initialiseUserData,
  nextBucket,
  nextUserId,
} from "./helpers";

// The Durable Object's SQLite carries internal bookkeeping tables; only
// the ones the migration plan creates are the subject here.
const INTERNAL = /^(sqlite_|_cf)/;

function tablesOf(storage: DurableObjectStorage): string[] {
  return storage.sql
    .exec<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
    )
    .toArray()
    .map((row) => row.name)
    .filter((name) => !INTERNAL.test(name));
}

function indexesOf(storage: DurableObjectStorage): string[] {
  return storage.sql
    .exec<{ name: string }>(
      // `sql IS NOT NULL` excludes the indexes SQLite creates implicitly
      // for primary keys and unique constraints.
      "SELECT name FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL ORDER BY name",
    )
    .toArray()
    .map((row) => row.name)
    .filter((name) => !INTERNAL.test(name));
}

function columnCount(storage: DurableObjectStorage, table: string): number {
  return storage.sql
    .exec(`SELECT * FROM pragma_table_info('${table}')`)
    .toArray().length;
}

// Schema v1 is stated in counts — four tables, three indexes per
// asynchronous-work table, eleven / thirteen / seven / two columns — so
// the counts are measured rather than left to review. The six indexes are
// also the premise of the Alarm's four-way minimum: each of its four
// statements is a seek only because they exist.
describe("User Data DO schema v1", () => {
  it("creates exactly the four tables and six indexes, with the declared column counts", async () => {
    const userId = nextUserId();
    const stub = await initialiseUserData(userId);

    await runInDurableObject(stub, (_instance, state) => {
      expect(tablesOf(state.storage)).toEqual([
        "_meta",
        "jobs",
        "operations",
        "outbox_events",
      ]);

      expect(indexesOf(state.storage)).toEqual([
        "jobs_completed_idx",
        "jobs_lease_idx",
        "jobs_runnable_idx",
        "outbox_completed_idx",
        "outbox_lease_idx",
        "outbox_runnable_idx",
      ]);

      expect(columnCount(state.storage, "jobs")).toBe(11);
      expect(columnCount(state.storage, "outbox_events")).toBe(13);
      expect(columnCount(state.storage, "operations")).toBe(7);
      expect(columnCount(state.storage, "_meta")).toBe(2);
    });
  });

  it("records its own locator and the schema version in the single `_meta` row", async () => {
    const userId = nextUserId();
    const stub = await initialiseUserData(userId);

    await runInDurableObject(stub, (_instance, state) => {
      const rows = state.storage.sql
        .exec<{ schema_version: number; self_locator: string }>(
          "SELECT schema_version, self_locator FROM _meta",
        )
        .toArray();
      expect(rows).toHaveLength(1);
      expect(rows[0]?.schema_version).toBe(1);
      expect(rows[0]?.self_locator).toBe(userId);
    });
  });

  it("constrains the status value domains of both work tables", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, (_instance, state) => {
      expect(() =>
        state.storage.sql.exec(
          `INSERT INTO jobs (operation_key, kind, payload, payload_digest, attempt, next_run_at, status)
           VALUES ('k', 'purge-trash', '{}', '{}', 0, 1, 'nonsense')`,
        ),
      ).toThrow();
      expect(() =>
        state.storage.sql.exec(
          `INSERT INTO outbox_events (id, type, payload, aggregate_id, occurred_at, created_at, attempt, next_run_at, status)
           VALUES ('e', 't', '{}', 'a', 1, 1, 0, 1, 'nonsense')`,
        ),
      ).toThrow();
    });
  });
});

describe("Identity Directory DO schema v1", () => {
  // No business table at all in v1: the window and token tables are #12
  // and `credential_mappings` is #64. `operations` is never here — it
  // exists only in the User Data DO.
  it("creates exactly the three tables and six indexes", async () => {
    const locator = nextBucket();
    const stub = await initialiseBucket(locator);

    await runInDurableObject(stub, (_instance, state) => {
      expect(tablesOf(state.storage)).toEqual([
        "_meta",
        "jobs",
        "outbox_events",
      ]);
      expect(indexesOf(state.storage)).toHaveLength(6);
      expect(columnCount(state.storage, "jobs")).toBe(11);
      expect(columnCount(state.storage, "outbox_events")).toBe(13);
    });
  });
});

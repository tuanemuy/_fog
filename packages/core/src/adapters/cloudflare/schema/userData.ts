import type { UserDataJobKind } from "@repo/core/application/delivery/types";
import {
  applyAsyncWorkTables,
  applyMetaTable,
  type MigrationPlan,
  type MigrationSeedableJobKind,
} from "./plan";

/**
 * User Data DO, schema v1 — **four tables and that is all of them**:
 * `jobs`, `outbox_events`, `operations`, `_meta`.
 *
 * `account` / `user_settings` / the memo tables / FTS5 /
 * `migration_progress` are deliberately absent; they belong to the slices
 * that own them (#64 / #10). Until the first production deployment those
 * slices **extend v1 in place** rather than adding a v2 (see
 * {@link MigrationPlan}).
 */
function applyV1(sql: SqlStorage): void {
  applyAsyncWorkTables(sql);

  // Seven columns. `target_locators` is never emptied — not even when a
  // clean-up finishes and writes `phase='done'` — because it is the
  // material a later recovery reads (`spec/recovery/index.md`).
  //
  // The `kind` value domain is five tokens and that is all of them.
  // #51 carries the schema but places no writer for `credential-change`
  // or `withdrawal`: both stages belong to sagas outside this slice.
  sql.exec(`CREATE TABLE IF NOT EXISTS operations (
    operation_id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('signup','link','unlink','credential-change','withdrawal')),
    payload_digest TEXT NOT NULL,
    phase TEXT NOT NULL,
    target_locators TEXT,
    terminal_reason TEXT,
    created_at INTEGER NOT NULL
  )`);

  applyMetaTable(sql);
}

/**
 * The seedable kinds are intersected with this class's own `jobs.kind`
 * roster, so which kinds the gate may seed is derived from the roster
 * rather than restated next to it.
 */
export type UserDataMigrationJobKind = Extract<
  UserDataJobKind,
  MigrationSeedableJobKind
>;

export const USER_DATA_MIGRATION_PLAN: MigrationPlan<UserDataMigrationJobKind> =
  {
    targetVersion: 1,
    steps: [{ version: 1, apply: applyV1 }],
  };

export const USER_DATA_TABLES = [
  "_meta",
  "jobs",
  "operations",
  "outbox_events",
] as const;

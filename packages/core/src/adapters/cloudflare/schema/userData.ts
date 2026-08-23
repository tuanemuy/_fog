import type { UserDataJobKind } from "@repo/core/application/delivery/types";
import {
  applyAsyncWorkTables,
  applyMetaTable,
  type MigrationPlan,
  type MigrationSeedableJobKind,
} from "./plan";

/**
 * User Data DO, schema v1 — **seven tables and that is all of them**:
 * `account`, `user_settings`, `credential_locators`, `jobs`,
 * `outbox_events`, `operations`, `_meta`.
 *
 * The memo tables / FTS5 / `migration_progress` are deliberately absent;
 * they belong to the slice that owns them (#10). Until the first
 * production deployment those slices **extend v1 in place** rather than
 * adding a v2 (see {@link MigrationPlan}).
 */
function applyV1(sql: SqlStorage): void {
  applyAsyncWorkTables(sql);

  // Eight columns, one row. The single-row property is structural, as it
  // is for `_meta`: the initialisation branch is the only thing that
  // inserts, and it runs once, while the table is empty.
  //
  // `version` is carried and never used. No operation in this spec
  // conditions on it or advances it — `session_epoch` and
  // `reset_version` are monotonic counters written by single statements,
  // and the one conditional update (`status`) conditions on `status`.
  // The column stays so that "an aggregate root has a `version`" holds
  // across every table without an exception to remember.
  //
  // `caller_token` is written exactly once, while the account is
  // initialised, and cleared only by a completed withdrawal. It is the
  // sole material behind the caller binding on every operation the
  // directory side issues back into this object, so clearing it early
  // makes those operations permanently unissuable.
  sql.exec(`CREATE TABLE IF NOT EXISTS account (
    status TEXT NOT NULL CHECK (status IN ('active','deleting','deleted')),
    session_epoch INTEGER NOT NULL,
    deleted_at INTEGER,
    caller_token TEXT,
    reset_version INTEGER NOT NULL,
    version INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    CHECK (
      (status = 'deleted' AND deleted_at IS NOT NULL) OR
      (status <> 'deleted' AND deleted_at IS NULL)
    )
  )`);

  // Four columns, one row, single-row on the same structural terms as
  // `account`: both are written by the initialisation branch, in the same
  // transaction, and nothing else inserts.
  //
  // The credential summary is **not** here. `User.credentials` is a
  // projection of `credential_locators`, so a column would be a second
  // copy of an answer the directory side already owns.
  //
  // `version` is the one OCC column of this Durable Object that is
  // actually conditioned on: `UserSettingsRepository.save` updates
  // `WHERE version = ?` and reads the matched-row count back.
  sql.exec(`CREATE TABLE IF NOT EXISTS user_settings (
    trash_retention_days INTEGER NOT NULL CHECK (trash_retention_days >= 1),
    version INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`);

  // Eleven columns. The primary key is `(credential_id, generation)` and
  // there is **no surrogate `id`**: identity is the generation-independent
  // credential plus the generation, and a second key would make two
  // authorities over the same thing.
  //
  // `status` has one value. Removal is a physical delete, so a `revoked`
  // state would only split "rows that count" into two predicates.
  //
  // The reachability check reads `credential_id` alone. While the
  // routing key rotates one credential has a row per generation, so the
  // number of login methods is the count of **distinct** `credential_id`
  // among rows with `usable_for_login = 1`, never the row count.
  sql.exec(`CREATE TABLE IF NOT EXISTS credential_locators (
    credential_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('email','sso')),
    hmac TEXT NOT NULL,
    generation INTEGER NOT NULL,
    bucket_index INTEGER NOT NULL,
    credential_version INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status = 'active'),
    usable_for_login INTEGER NOT NULL,
    label TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (credential_id, generation)
  )`);
  // Stops one canonical value from resolving to two credential
  // identities. The implicit index behind the composite primary key
  // cannot be named, so it is not created here.
  sql.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS cl_hmac_uq ON credential_locators (kind, hmac, generation)",
  );

  // Seven columns. `target_locators` is never emptied — not even when a
  // clean-up finishes and writes `phase='done'` — because it is the
  // material a later recovery reads (`spec/recovery/index.md`).
  //
  // The `kind` value domain is five tokens and that is all of them.
  // No writer exists here for `credential-change` or `withdrawal`: both
  // stages belong to sagas outside this slice.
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
  "account",
  "credential_locators",
  "jobs",
  "operations",
  "outbox_events",
  "user_settings",
] as const;

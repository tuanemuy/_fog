import type { IdentityDirectoryJobKind } from "@repo/core/application/delivery/types";
import {
  applyAsyncWorkTables,
  applyMetaTable,
  type MigrationPlan,
  type MigrationSeedableJobKind,
} from "./plan";

/**
 * Identity Directory bucket DO, schema v1 — **four tables and that is
 * all of them**: `credential_mappings`, `jobs`, `outbox_events`,
 * `_meta`.
 *
 * `password_reset_tokens` / `reset_request_windows` (#12) and
 * `rotation_checkpoints` (#67) are absent. Later slices extend v1 in
 * place until the first production deployment.
 *
 * `operations` is not here and never will be: it exists only in the User
 * Data DO, so the Identity Directory side of a saga never touches it.
 */
function applyV1(sql: SqlStorage): void {
  applyAsyncWorkTables(sql);

  // Twenty-five columns. The primary key is `(kind, hmac)` and there is
  // **no surrogate `id`**: identity is that pair, `credential_id` is
  // unique within the bucket as well, and a third key would leave three
  // authorities over the same row.
  //
  // **No OCC `version` column.** Every write is a CAS conditioned on
  // `operation_id` / `change_state` / `status` / `saga_committed` /
  // `caller_token` / `credential_id`, so no read-decide-write on one row
  // spans a request. A generic `version` on top would make it ambiguous
  // which of the two decides a conflict.
  //
  // Every row carries its canonical value encrypted, whatever its
  // `kind`: a row without one has no material to re-derive its HMAC from
  // and could never be transferred to a new routing-key generation.
  // Hence the PII trio is NOT NULL. The nonce is its own column, is
  // never concatenated onto the ciphertext, and is redrawn on every
  // write.
  //
  // `caller_token` and `reserved_until` are NOT NULL because all three
  // paths that write a reservation supply them — a nullable
  // `reserved_until` would admit "there are rows left but the earliest
  // expiry is NULL".
  //
  // **The coordinator columns survive activation on purpose**
  // (`locators`, `candidate_user_id`, `operation_id`, `saga_committed`,
  // `coordinator_locator`, together with `caller_token`). They are the
  // only material a terminated saga's clean-up has to work from, and the
  // last stage of that clean-up — in the same `transactionSync` that
  // ends the job row — is the only thing that removes them.
  sql.exec(`CREATE TABLE IF NOT EXISTS credential_mappings (
    credential_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('email','sso')),
    hmac TEXT NOT NULL,
    generation INTEGER NOT NULL,
    user_id TEXT,
    status TEXT NOT NULL CHECK (status IN ('reserved','active')),
    password_verifier TEXT,
    pending_verifier TEXT,
    change_state TEXT CHECK (change_state IS NULL OR change_state IN ('pending','advanced')),
    change_origin TEXT CHECK (change_origin IS NULL OR change_origin IN ('password-change','reset')),
    credential_version INTEGER NOT NULL,
    encrypted_canonical TEXT NOT NULL,
    encryption_generation INTEGER NOT NULL,
    encryption_nonce TEXT NOT NULL,
    failed_attempts INTEGER NOT NULL,
    next_attempt_allowed_at INTEGER,
    operation_id TEXT,
    candidate_user_id TEXT,
    reserved_until INTEGER NOT NULL,
    saga_committed INTEGER,
    locators TEXT,
    coordinator_locator TEXT,
    caller_token TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (kind, hmac)
  )`);
  // The implicit index behind the composite primary key cannot be named,
  // so only the three named ones are created here. Rows in one bucket
  // always share a generation, which is what makes a unique index on
  // `credential_id` alone equivalent to one on `(credential_id,
  // generation)`.
  sql.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS cm_credential_id_uq ON credential_mappings (credential_id)",
  );
  sql.exec(
    "CREATE INDEX IF NOT EXISTS cm_user_idx ON credential_mappings (user_id)",
  );
  sql.exec(
    "CREATE INDEX IF NOT EXISTS cm_reservation_idx ON credential_mappings (status, reserved_until) WHERE saga_committed IS NULL",
  );

  applyMetaTable(sql);
}

/**
 * `never`: neither `reindex` nor `migrate-bulk` is on this class's
 * `jobs.kind` roster, so no step of this plan can declare a seed at all.
 */
export type IdentityDirectoryMigrationJobKind = Extract<
  IdentityDirectoryJobKind,
  MigrationSeedableJobKind
>;

export const IDENTITY_DIRECTORY_MIGRATION_PLAN: MigrationPlan<IdentityDirectoryMigrationJobKind> =
  {
    targetVersion: 1,
    steps: [{ version: 1, apply: applyV1 }],
  };

export const IDENTITY_DIRECTORY_TABLES = [
  "_meta",
  "credential_mappings",
  "jobs",
  "outbox_events",
] as const;

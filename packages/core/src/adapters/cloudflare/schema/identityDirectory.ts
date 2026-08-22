import type { IdentityDirectoryJobKind } from "@repo/core/application/delivery/types";
import {
  applyAsyncWorkTables,
  applyMetaTable,
  type MigrationPlan,
  type MigrationSeedableJobKind,
} from "./plan";

/**
 * Identity Directory bucket DO, schema v1 — **three tables and that is
 * all of them**: `jobs`, `outbox_events`, `_meta`.
 *
 * `credential_mappings` (#64), `password_reset_tokens` /
 * `reset_request_windows` (#12) and `rotation_checkpoints` (#67) are
 * absent, so this class carries no business table at all in v1. Later
 * slices extend v1 in place until the first production deployment.
 *
 * `operations` is not here and never will be: it exists only in the User
 * Data DO, so the Identity Directory side of a saga never touches it.
 */
function applyV1(sql: SqlStorage): void {
  applyAsyncWorkTables(sql);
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
  "jobs",
  "outbox_events",
] as const;

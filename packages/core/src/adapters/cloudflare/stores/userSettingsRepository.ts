import {
  ConflictError,
  SystemError,
  SystemErrorCode,
} from "@repo/core/application/errors";
import type {
  ExpectedVersion,
  Versioned,
} from "@repo/core/domain/common/transactionalRepository";
import { isRehydrationError } from "@repo/core/domain/error";
import { User } from "@repo/core/domain/identity/entity";
import type { UserSettingsRepository } from "@repo/core/domain/identity/ports/userSettingsRepository";
import { readSelfLocator } from "../migrationGate";
import { updateMatchedRow } from "../rowRunner";
import { readCredentialRefs } from "./credentialLocatorStore";

type SettingsRow = Readonly<{
  trash_retention_days: number;
  version: number;
  created_at: number;
  updated_at: number;
}>;

/**
 * `user_settings` — the per-user settings half of the `User` aggregate.
 *
 * **The `userId` comes from `_meta.self_locator`, not from a column.** A
 * User Data DO is opened by name and its name *is* the `userId`, so
 * storing it again would create a second authority that could disagree
 * with the object's own identity.
 *
 * **The credential summary is read from `credential_locators`.**
 * `User.credentials` is a projection of that table, and this repository
 * assembles it rather than keeping a copy.
 *
 * **Uniqueness of an address is not decided here.** The authority is the
 * reservation taken on the Identity Directory side.
 */
export function createUserSettingsRepository(
  sql: SqlStorage,
  now: number,
): UserSettingsRepository {
  return {
    /**
     * Writes both single-row tables, which is what makes "the account
     * exists" one fact rather than two. It runs in the same
     * `transactionSync` as the schema's initialisation branch, so a
     * failure anywhere in `initialize-account` leaves the Durable Object
     * at zero bytes instead of leaving an empty one behind.
     *
     * **Limit: this entry writes the settings half of the aggregate only,
     * and reads nothing from `user.credentials`.** The credential side
     * owns those values, and `CredentialLocatorStore.record` is the sole
     * writer of the `credential_locators` rows `find` projects them back
     * from — so a `User` handed here with a credential the reverse
     * index never receives is caught by neither a type nor a test.
     */
    insert: (user) => {
      sql.exec(
        `INSERT INTO account (
           status, session_epoch, deleted_at, caller_token,
           reset_version, version, created_at, updated_at
         ) VALUES ('active', 0, NULL, NULL, 0, 0, ?, ?)`,
        user.createdAt.getTime(),
        user.updatedAt.getTime(),
      );
      sql.exec(
        `INSERT INTO user_settings (trash_retention_days, version, created_at, updated_at)
         VALUES (?, ?, ?, ?)`,
        user.trashRetentionDays,
        user.version,
        user.createdAt.getTime(),
        user.updatedAt.getTime(),
      );
    },

    // Conditioned on the version alone: the table is single-row, so there
    // is no id predicate to add. The matched-row count is read back and a
    // mismatch travels out as a caller-visible conflict — there is no
    // retry here or anywhere above it.
    save: (user, expectedVersion) => {
      const matched = updateMatchedRow(
        sql,
        `UPDATE user_settings
         SET trash_retention_days = ?, version = ?, updated_at = ?
         WHERE version = ?`,
        user.trashRetentionDays,
        user.version,
        now,
        expectedVersion as number,
      );
      if (!matched) {
        // The message reaches the client as-is, so it names neither the
        // user nor the expected version.
        throw new ConflictError(
          "OPTIMISTIC_LOCK_FAILURE",
          "Optimistic lock failure: the user was modified concurrently",
        );
      }
    },

    find: (): Versioned<User> | null => {
      const row = sql
        .exec<SettingsRow>(
          "SELECT trash_retention_days, version, created_at, updated_at FROM user_settings LIMIT 1",
        )
        .toArray()[0];
      if (!row) return null;

      const selfLocator = readSelfLocator(sql);
      if (selfLocator === null) {
        throw new SystemError(
          SystemErrorCode.DataIntegrityError,
          "This Durable Object holds settings but no self locator",
        );
      }

      try {
        return {
          entity: User.reconstruct({
            id: selfLocator,
            credentials: readCredentialRefs(sql),
            trashRetentionDays: row.trash_retention_days,
            version: row.version,
            createdAt: new Date(row.created_at),
            updatedAt: new Date(row.updated_at),
          }),
          expectedVersion: row.version as ExpectedVersion<User>,
        };
      } catch (error) {
        if (isRehydrationError(error)) {
          throw new SystemError(
            SystemErrorCode.DataIntegrityError,
            "Stored user violates invariants",
            error,
          );
        }
        throw error;
      }
    },
  };
}

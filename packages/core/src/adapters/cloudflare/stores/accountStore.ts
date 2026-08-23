import { SystemError, SystemErrorCode } from "@repo/core/application/errors";
import type {
  AccountState,
  AccountStore,
} from "@repo/core/domain/identity/ports/accountStore";

type AccountRow = Readonly<{
  status: string;
  session_epoch: number;
  reset_version: number;
}>;

function accountStatusOf(raw: string): AccountState["status"] {
  if (raw !== "active" && raw !== "deleting" && raw !== "deleted") {
    throw new SystemError(
      SystemErrorCode.DataIntegrityError,
      "Stored account row has an unknown status",
    );
  }
  return raw;
}

function noAccountRow(): SystemError {
  return new SystemError(
    SystemErrorCode.DataIntegrityError,
    "This Durable Object holds no account row",
  );
}

/**
 * `account` — the account's state and the sole authority on session
 * expiry.
 *
 * Single row, so **no method takes an id and no statement carries an id
 * predicate**: the `userId` was spent selecting this Durable Object.
 *
 * **Nothing here reads or advances `version`.** The column exists so that
 * "an aggregate root carries a `version`" holds without an exception, and
 * the one conditional update below conditions on `status` instead. Every
 * write touches `updated_at`.
 */
export function createAccountStore(sql: SqlStorage, now: number): AccountStore {
  return {
    find: () => {
      const row = sql
        .exec<AccountRow>(
          "SELECT status, session_epoch, reset_version FROM account LIMIT 1",
        )
        .toArray()[0];
      if (!row) return null;
      return {
        status: accountStatusOf(row.status),
        sessionEpoch: row.session_epoch,
        resetVersion: row.reset_version,
      };
    },

    // No `version` predicate and no `version` advance: this is a monotonic
    // counter moving, not a settings update. **Withdrawal does not call
    // this** — `beginDeletion` advances the same counter inside its own
    // statement, and calling both would count one operation twice.
    advanceSessionEpoch: () => {
      const advanced = sql
        .exec<{ session_epoch: number }>(
          `UPDATE account SET session_epoch = session_epoch + 1, updated_at = ?
           RETURNING session_epoch`,
          now,
        )
        .toArray();
      // A revocation that matched no row reads exactly like one that
      // succeeded, and the sessions it was meant to end stay open.
      if (advanced.length === 0) {
        throw noAccountRow();
      }
    },

    // The advanced value is read back from the same statement. Splitting
    // the advance from a re-read lets two concurrent callers disagree
    // about which generation their own advance produced, and that number
    // is the blast radius of the revocation that follows.
    advanceResetVersion: () => {
      const advanced = sql
        .exec<{ reset_version: number }>(
          `UPDATE account SET reset_version = reset_version + 1, updated_at = ?
           RETURNING reset_version`,
          now,
        )
        .toArray()[0];
      if (!advanced) {
        throw noAccountRow();
      }
      return advanced.reset_version;
    },

    // The only writer of the caller binding. Until it is written, every
    // operation the directory side issues back into this object fails its
    // binding check, because that check treats `NULL` as a mismatch before
    // it compares anything.
    initializeCallerBinding: (callerToken) => {
      const written = sql
        .exec<{ status: string }>(
          `UPDATE account SET caller_token = ?, updated_at = ?
           RETURNING status`,
          callerToken,
          now,
        )
        .toArray();
      // A no-op here leaves `caller_token` NULL, so the callers that create
      // the account row have to do it earlier in the same transaction. This
      // read-back is the only thing holding that order.
      if (written.length === 0) {
        throw noAccountRow();
      }
    },

    // Conditional on `status`, and the session generation advances in the
    // same statement. Matching no row means the account is already
    // `deleting` or `deleted`, or that there is no account row at all — an
    // idempotent success, never a `ConflictError`. The one method here that
    // does not read back.
    beginDeletion: () => {
      sql.exec(
        `UPDATE account SET status = 'deleting', session_epoch = session_epoch + 1, updated_at = ?
         WHERE status = 'active'`,
        now,
      );
    },
  };
}

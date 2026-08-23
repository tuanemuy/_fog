import {
  ConflictError,
  isSystemError,
  SystemError,
  SystemErrorCode,
} from "@repo/core/application/errors";
import { INITIAL_CREDENTIAL_VERSION } from "@repo/core/domain/identity/ports/credentialLocatorStore";
import type {
  CredentialAttemptRecorder,
  CredentialChangeOrigin,
  CredentialChangeState,
  CredentialCoordinate,
  CredentialKind,
  CredentialMappingReader,
  CredentialMappingRecord,
  CredentialMappingWriter,
} from "@repo/core/domain/identity/ports/credentialMappingRepository";
import { CredentialId, UserId } from "@repo/core/domain/identity/valueObject";
import {
  type DerivedLocator,
  decodeMapping,
} from "../crypto/locatorDerivation";
import { updateMatchedRow } from "../rowRunner";

/**
 * Floor for the caller-binding opaque value, matching the width the
 * registration saga mints it at.
 *
 * The comparison rule is the same one the send-materials guard uses:
 * `NULL`, empty and shorter-than-the-floor are mismatches decided *before*
 * anything is compared. The column is `NOT NULL`, so this is
 * defence-in-depth for the case where that type guarantee is broken.
 */
export const CALLER_TOKEN_MIN_LENGTH = 32;

type MappingRow = Readonly<{
  credential_id: string;
  kind: string;
  user_id: string | null;
  password_verifier: string | null;
  change_state: string | null;
  change_origin: string | null;
  credential_version: number;
  encrypted_canonical: string;
  encryption_generation: number;
  encryption_nonce: string;
  failed_attempts: number;
  next_attempt_allowed_at: number | null;
}>;

const SELECT_COLUMNS = `credential_id, kind, user_id, password_verifier,
  change_state, change_origin, credential_version, encrypted_canonical,
  encryption_generation, encryption_nonce, failed_attempts, next_attempt_allowed_at`;

function integrity(message: string, cause?: unknown): SystemError {
  return new SystemError(SystemErrorCode.DataIntegrityError, message, cause);
}

function credentialKindOf(raw: string): CredentialKind {
  if (raw !== "email" && raw !== "sso") {
    throw integrity("Stored credential mapping has an unknown kind");
  }
  return raw;
}

function changeStateOf(raw: string | null): CredentialChangeState | null {
  if (raw === null) return null;
  if (raw !== "pending" && raw !== "advanced") {
    throw integrity("Stored credential mapping has an unknown change state");
  }
  return raw;
}

function changeOriginOf(raw: string | null): CredentialChangeOrigin | null {
  if (raw === null) return null;
  if (raw !== "password-change" && raw !== "reset") {
    throw integrity("Stored credential mapping has an unknown change origin");
  }
  return raw;
}

/**
 * `usableForLogin` has no column and is **derived**: an SSO subject is a
 * login method on its own, and an email credential is one exactly while
 * the row holds password material. Storing it would put a second authority
 * next to `password_verifier` and let the two disagree.
 */
function usableForLogin(row: MappingRow, kind: CredentialKind): boolean {
  return kind === "sso" || row.password_verifier !== null;
}

/**
 * Stored material is either absent or usable; an empty string is neither.
 *
 * The column admits it — there is no `CHECK` — so the state is decided
 * here, where a stored row that cannot be read back is drift. Left to the
 * caller it would arrive as material to verify against, and login would
 * answer a corrupted row with the refusal it reserves for a wrong
 * password.
 */
function passwordVerifierOf(raw: string | null): string | null {
  if (raw !== null && raw.length === 0) {
    throw integrity("Stored credential mapping has empty password material");
  }
  return raw;
}

function toRecord(row: MappingRow): CredentialMappingRecord {
  try {
    const kind = credentialKindOf(row.kind);
    const passwordVerifier = passwordVerifierOf(row.password_verifier);
    return {
      mapping: {
        credentialId: CredentialId.create(row.credential_id),
        userId: row.user_id === null ? null : UserId.create(row.user_id),
        kind,
        usableForLogin: usableForLogin(row, kind),
        credentialVersion: row.credential_version,
        changeState: changeStateOf(row.change_state),
        changeOrigin: changeOriginOf(row.change_origin),
        failedAttempts: row.failed_attempts,
        nextAttemptAllowedAt:
          row.next_attempt_allowed_at === null
            ? null
            : new Date(row.next_attempt_allowed_at),
      },
      passwordVerifier,
      sealedCanonical: {
        ciphertext: row.encrypted_canonical,
        encryptionGeneration: row.encryption_generation,
        nonce: row.encryption_nonce,
      },
    };
  } catch (error) {
    if (isSystemError(error)) throw error;
    throw integrity("Stored credential mapping violates invariants", error);
  }
}

// The routing material is a pseudonymous stand-in for the address, so
// neither it nor the coordinate it came from appears in the message.
function locatorOf(coordinate: CredentialCoordinate): DerivedLocator {
  const derived = decodeMapping(coordinate.kind, coordinate.mapping);
  if (derived === null) {
    throw integrity(
      "Credential coordinate carries unreadable routing material",
    );
  }
  return derived;
}

function boundCallerToken(callerToken: string): string | null {
  return callerToken.length >= CALLER_TOKEN_MIN_LENGTH ? callerToken : null;
}

const ALREADY_REGISTERED: Readonly<Record<CredentialKind, string>> = {
  email: "EMAIL_ALREADY_REGISTERED",
  sso: "SSO_IDENTITY_ALREADY_REGISTERED",
};

/**
 * `credential_mappings` — the authority on address and SSO-subject
 * uniqueness, and the place the password verifier is kept.
 *
 * **Reads take a derived locator, never a canonical value.** The mapping
 * key that turns an address into one is distributed to the request Worker
 * alone, so this side is handed the result and never re-derives it.
 *
 * **Every write is one CAS statement, and its matched-row count is read
 * back on four of the six writer paths** — `reserveCredential`,
 * `activateReservation`, `beginCredentialChange` and `promoteVerifier`.
 * The two deletes do not read it back: their bindings *are* the predicate,
 * so telling a mismatch from an absent row would answer for somebody
 * else's row (see `cancelReservation`). The seventh write path does not
 * either — a row deleted between login resolving it and the report
 * arriving costs the abuse counter's advance and nothing more, and the
 * report has no caller to answer.
 * The predicates are drawn from `operation_id` / `change_state` /
 * `status` / `saga_committed` / `caller_token` / `credential_id`; there is
 * no OCC `version` column here and none is layered on top, because two
 * authorities over one row is exactly what the CAS form avoids.
 *
 * **Verification itself does not happen here.** `PasswordHasher` computes
 * it, outside this transaction and outside this Durable Object.
 *
 * **Limit: the Durable Object stores do not classify a unique-index
 * violation into the shared error contracts.** `cm_credential_id_uq` here,
 * and `cl_hmac_uq` on the locator side, would reach the caller as an
 * unclassified `SystemError` rather than a `ConflictError` — tolerable
 * only because no path reaches either: `credential_id` is a fresh UUIDv7,
 * and one credential holds one locator row per key generation. The slice
 * that puts a second credential on one address (#12) brings the
 * translation with it.
 *
 * **Limit: every reset-token side effect below is a no-op today.**
 * `cancelReservation` / `deleteMapping` are specified to delete that
 * credential's reset tokens in the same transaction, and
 * `beginCredentialChange` to invalidate the unused ones, but
 * `password_reset_tokens` belongs to #12 and does not exist yet. No row is
 * stranded in the meantime — the rows those statements would remove cannot
 * exist either — and the statements arrive with the table.
 */
export function createCredentialMappingReader(
  sql: SqlStorage,
): CredentialMappingReader {
  return {
    findByLocator: (kind, mapping) => {
      const derived = decodeMapping(kind, mapping);
      if (derived === null) {
        throw integrity(
          "Credential lookup carries unreadable routing material",
        );
      }
      const row = sql
        .exec<MappingRow>(
          `SELECT ${SELECT_COLUMNS} FROM credential_mappings WHERE kind = ? AND hmac = ?`,
          derived.kind,
          derived.hmac,
        )
        .toArray()[0];
      return row ? toRecord(row) : null;
    },

    findByCredentialId: (credentialId) => {
      const row = sql
        .exec<MappingRow>(
          `SELECT ${SELECT_COLUMNS} FROM credential_mappings WHERE credential_id = ?`,
          credentialId,
        )
        .toArray()[0];
      return row ? toRecord(row) : null;
    },
  };
}

export function createCredentialMappingWriter(
  sql: SqlStorage,
  now: number,
): CredentialMappingWriter {
  return {
    /**
     * Uniqueness is decided by **winning the reservation**, not by a
     * lookup beforehand: a check answers from a moment that has already
     * passed.
     *
     * The conflict target is the primary key, and the `DO UPDATE` is
     * guarded on the procedure id, so re-sending the same procedure
     * converges on its own row while a different procedure finds the
     * address taken. `status` is deliberately not written on the update
     * branch — a re-send that arrives after activation must not push a
     * settled mapping back to `reserved`.
     *
     * The three ciphertext columns are rewritten on every convergence,
     * which is what keeps the nonce fresh per write.
     *
     * `usableForLogin` is not stored (see {@link usableForLogin}); the
     * argument is the value the caller carries to the locator side, and
     * what decides it here is whether `passwordVerifier` was supplied.
     */
    reserveCredential: (params) => {
      const locator = locatorOf(params.coordinate);
      const callerToken = boundCallerToken(params.callerToken);
      if (callerToken === null) {
        throw new SystemError(
          SystemErrorCode.ConfigurationError,
          "The caller binding value is too short to be usable",
        );
      }
      const role = params.coordinatorRole;
      const matched = updateMatchedRow(
        sql,
        `INSERT INTO credential_mappings (
           credential_id, kind, hmac, generation, user_id, status,
           password_verifier, pending_verifier, change_state, change_origin,
           credential_version, encrypted_canonical, encryption_generation,
           encryption_nonce, failed_attempts, next_attempt_allowed_at,
           operation_id, candidate_user_id, reserved_until, saga_committed,
           locators, coordinator_locator, caller_token, created_at, updated_at
         ) VALUES (?, ?, ?, ?, NULL, 'reserved', ?, NULL, NULL, NULL, ?, ?, ?, ?, 0, NULL, ?, ?, ?, NULL, ?, ?, ?, ?, ?)
         ON CONFLICT (kind, hmac) DO UPDATE SET
           credential_id = excluded.credential_id,
           generation = excluded.generation,
           password_verifier = excluded.password_verifier,
           encrypted_canonical = excluded.encrypted_canonical,
           encryption_generation = excluded.encryption_generation,
           encryption_nonce = excluded.encryption_nonce,
           candidate_user_id = excluded.candidate_user_id,
           reserved_until = excluded.reserved_until,
           locators = excluded.locators,
           coordinator_locator = excluded.coordinator_locator,
           caller_token = excluded.caller_token,
           updated_at = excluded.updated_at
         WHERE credential_mappings.operation_id = excluded.operation_id`,
        params.coordinate.credentialId,
        locator.kind,
        locator.hmac,
        locator.generation,
        params.passwordVerifier,
        INITIAL_CREDENTIAL_VERSION,
        params.sealedCanonical.ciphertext,
        params.sealedCanonical.encryptionGeneration,
        params.sealedCanonical.nonce,
        params.operationId,
        params.candidateUserId,
        params.reservedUntil.getTime(),
        role.role === "coordinator" ? JSON.stringify(role.locators) : null,
        role.role === "member" ? role.coordinatorLocator : null,
        callerToken,
        now,
        now,
      );
      if (!matched) {
        throw new ConflictError(
          ALREADY_REGISTERED[locator.kind],
          "That credential is already registered",
        );
      }
    },

    activateReservation: (params) => {
      const locator = locatorOf(params.coordinate);
      // The coordinator columns (`locators`, `candidate_user_id`,
      // `operation_id`, `coordinator_locator`) survive activation on
      // purpose: they are the only material a terminated saga's clean-up
      // works from, and the last stage of that clean-up removes them.
      //
      // **Limit: `saga_committed` has no writer in this slice.** The mark
      // exempts a still-`reserved` row from the expiry sweep, and the
      // sweep (`sweep-reservations`) belongs to #74 — writing the mark
      // here would guess at a predicate that does not exist yet.
      return updateMatchedRow(
        sql,
        `UPDATE credential_mappings
         SET status = 'active', user_id = ?, updated_at = ?
         WHERE kind = ? AND hmac = ? AND credential_id = ? AND operation_id = ?`,
        params.userId,
        now,
        locator.kind,
        locator.hmac,
        params.coordinate.credentialId,
        params.operationId,
      );
    },

    /**
     * Neither `status` nor the procedure id is part of the predicate: the
     * row may well be settled by now, and the procedure id is overwritten
     * by any later change saga.
     *
     * **Returns nothing on purpose.** The two bindings *are* the delete's
     * predicate, so a mismatch already means no row was touched, and
     * distinguishing it from "no row" would tell the caller that someone
     * else's row exists.
     */
    cancelReservation: (params) => {
      const callerToken = boundCallerToken(params.callerToken);
      if (callerToken === null) return;
      const locator = locatorOf(params.coordinate);
      sql.exec(
        `DELETE FROM credential_mappings
         WHERE kind = ? AND hmac = ? AND credential_id = ? AND caller_token = ?`,
        locator.kind,
        locator.hmac,
        params.coordinate.credentialId,
        callerToken,
      );
    },

    beginCredentialChange: (params) => {
      const locator = locatorOf(params.coordinate);
      return updateMatchedRow(
        sql,
        `UPDATE credential_mappings
         SET pending_verifier = ?, change_state = 'pending', change_origin = ?, updated_at = ?
         WHERE kind = ? AND hmac = ? AND credential_id = ? AND operation_id = ?`,
        params.pendingVerifier,
        params.changeOrigin,
        now,
        locator.kind,
        locator.hmac,
        params.coordinate.credentialId,
        params.operationId,
      );
    },

    /**
     * The conditions are two and that is all of them: `change_state` is
     * `'advanced'`, and the row's procedure id equals the caller's. The
     * second cannot be replaced by a check at read time — a call into the
     * user's own Durable Object sits between the read and this write.
     *
     * The version is set to the caller's value rather than incremented
     * here: the locator side's counter is the only place versions are
     * issued.
     */
    promoteVerifier: (params) => {
      const locator = locatorOf(params.coordinate);
      return updateMatchedRow(
        sql,
        `UPDATE credential_mappings
         SET password_verifier = pending_verifier, pending_verifier = NULL,
             change_state = NULL, change_origin = NULL, credential_version = ?,
             failed_attempts = 0, next_attempt_allowed_at = NULL, updated_at = ?
         WHERE kind = ? AND hmac = ? AND credential_id = ?
           AND change_state = 'advanced' AND operation_id = ?`,
        params.credentialVersion,
        now,
        locator.kind,
        locator.hmac,
        params.coordinate.credentialId,
        params.operationId,
      );
    },

    // Bound by the owning `userId` **and** the caller binding. A
    // reservation row has no settled `userId`, so one binding cannot hold
    // — which is why a terminated procedure's clean-up uses
    // `cancelReservation` instead.
    deleteMapping: (params) => {
      const callerToken = boundCallerToken(params.callerToken);
      if (callerToken === null) return;
      const locator = locatorOf(params.coordinate);
      sql.exec(
        `DELETE FROM credential_mappings
         WHERE kind = ? AND hmac = ? AND credential_id = ?
           AND user_id = ? AND caller_token = ?`,
        locator.kind,
        locator.hmac,
        params.coordinate.credentialId,
        params.userId,
        callerToken,
      );
    },
  };
}

/**
 * The seventh write path: what one completed verification did to the abuse
 * counters.
 *
 * A verification refused because the lockout was still in force reports
 * nothing at all — advancing the counter there is what would let an
 * attacker keep pushing the lockout out.
 *
 * The compare-and-set {@link CredentialAttemptRecorder} specifies for the
 * failure side needs no read-back and no second statement: SQLite evaluates
 * every `SET` expression against the row as it stood before the statement,
 * so one `CASE` over `failed_attempts` decides both columns at once.
 *
 * **Neither branch reads its matched-row count back.** Matching no row
 * means the mapping was deleted between login resolving it and this
 * report; what is lost is the counter's advance, and the contract returns
 * nothing to report it to.
 */
export function createCredentialAttemptRecorder(
  sql: SqlStorage,
  now: number,
): CredentialAttemptRecorder {
  return {
    recordAttemptOutcome: (coordinate, outcome) => {
      const locator = locatorOf(coordinate);
      if (outcome.outcome === "success") {
        sql.exec(
          `UPDATE credential_mappings
           SET failed_attempts = 0, next_attempt_allowed_at = NULL, updated_at = ?
           WHERE kind = ? AND hmac = ? AND credential_id = ?`,
          now,
          locator.kind,
          locator.hmac,
          coordinate.credentialId,
        );
        return;
      }
      const reportedAt = outcome.nextAttemptAllowedAt?.getTime() ?? null;
      sql.exec(
        `UPDATE credential_mappings
         SET failed_attempts = CASE WHEN failed_attempts = ? THEN ? ELSE failed_attempts + 1 END,
             next_attempt_allowed_at = CASE WHEN failed_attempts = ? THEN ? ELSE max(
               coalesce(next_attempt_allowed_at, ?),
               coalesce(?, next_attempt_allowed_at)
             ) END,
             updated_at = ?
         WHERE kind = ? AND hmac = ? AND credential_id = ?`,
        outcome.observedFailedAttempts,
        outcome.failedAttempts,
        outcome.observedFailedAttempts,
        reportedAt,
        reportedAt,
        reportedAt,
        now,
        locator.kind,
        locator.hmac,
        coordinate.credentialId,
      );
    },
  };
}

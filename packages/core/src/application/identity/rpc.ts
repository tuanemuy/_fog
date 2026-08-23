/**
 * The identity Durable Objects' RPC surface, as primitives.
 *
 * **Every field here is a primitive on purpose.** Branded value objects do
 * not survive structured clone, so they are rebuilt on the far side — and
 * that reconstruction *is* the second of the two input-validation points.
 * The RPC hop is not a third one.
 *
 * **Cryptographic material travels as arguments and results.** Deriving a
 * locator needs the mapping key, which only the request Worker holds;
 * encrypting a canonical value needs the mail encryption key, which only
 * the state Worker holds. So a locator arrives already derived, and a
 * canonical value arrives in the clear to be sealed inside the object that
 * stores it.
 */
import type { CredentialKind } from "@repo/core/domain/identity/ports/credentialMappingRepository";

/** The non-PII credential summary, flattened for the wire. */
export type CredentialRefInput = Readonly<{
  credentialId: string;
  kind: CredentialKind;
  label: string;
  usableForLogin: boolean;
}>;

/**
 * Where one credential's directory row lives. `mapping` is the opaque
 * routing material the request Worker derived; the kind travels beside it
 * rather than inside it.
 */
export type CredentialCoordinateInput = Readonly<{
  credentialId: string;
  kind: CredentialKind;
  mapping: string;
}>;

/** Phase 2 of the registration saga — the write that creates the object. */
export type InitializeAccountInput = Readonly<{
  userId: string;
  operationId: string;
  /** Mirrored into `credential_mappings.caller_token`; never logged. */
  callerToken: string;
  credential: CredentialRefInput;
  /** The saga's whole coordinate set, kept as recovery material. */
  locators: readonly CredentialCoordinateInput[];
}>;

/** Phase 4 — the reverse index, and the phase advance, in one transaction. */
export type RecordCredentialLocatorInput = Readonly<{
  operationId: string;
  credentialId: string;
  kind: CredentialKind;
  mapping: string;
  credentialVersion: number;
  usableForLogin: boolean;
  label: string;
}>;

export type CredentialLocatorView = Readonly<{
  credentialId: string;
  kind: CredentialKind;
  mapping: string;
  credentialVersion: number;
  usableForLogin: boolean;
  label: string;
}>;

export type UserSettingsView = Readonly<{
  userId: string;
  credentials: readonly CredentialRefInput[];
  trashRetentionDays: number;
  version: number;
}>;

export type AccountStateView = Readonly<{
  status: "active" | "deleting" | "deleted";
  sessionEpoch: number;
  resetVersion: number;
}>;

/**
 * Phase 1b — taking the reservation.
 *
 * `canonical` is the plaintext address (or the SSO canonical form). It
 * crosses into the Durable Object because the key that seals it is
 * distributed to the state Worker alone, and it is sealed at the entry,
 * before the transaction opens.
 */
export type ReserveCredentialInput = Readonly<{
  coordinate: CredentialCoordinateInput;
  operationId: string;
  candidateUserId: string;
  callerToken: string;
  canonical: string;
  passwordVerifier: string | null;
  reservedUntilMs: number;
  coordinatorRole:
    | Readonly<{
        role: "coordinator";
        locators: readonly CredentialCoordinateInput[];
      }>
    | Readonly<{ role: "member"; coordinatorLocator: string }>;
}>;

/** Phase 3 — settling the reservation on its user. */
export type ActivateReservationInput = Readonly<{
  coordinate: CredentialCoordinateInput;
  operationId: string;
  userId: string;
}>;

export type CredentialMappingView = Readonly<{
  credentialId: string;
  /** `null` while the row is still a reservation. Login reads it as absent. */
  userId: string | null;
  kind: CredentialKind;
  usableForLogin: boolean;
  credentialVersion: number;
  changeState: "pending" | "advanced" | null;
  changeOrigin: "password-change" | "reset" | null;
  failedAttempts: number;
  nextAttemptAllowedAtMs: number | null;
}>;

/**
 * The login lookup's answer.
 *
 * **This is the one response that carries a verifier**, and it carries it
 * because the comparison runs in the request Worker: `PasswordHasher` must
 * not occupy the single-threaded Durable Object, and it cannot run inside
 * a transaction either. Nothing else on this surface returns one, and the
 * value is held for the duration of one verification and never stored.
 */
export type CredentialLoginMaterials = Readonly<{
  mapping: CredentialMappingView;
  passwordVerifier: string | null;
}>;

/**
 * How one completed verification went.
 *
 * A union rather than three fields: the success branch has no freedom, and
 * the failure branch carries values the caller computed, because the
 * ceiling and the decay that shape them are policy rather than storage.
 * A verification refused while the lockout was still in force reports
 * nothing — that is the third abuse rule, and it is held by not calling.
 */
export type RecordAttemptOutcomeInput = Readonly<{
  coordinate: CredentialCoordinateInput;
  outcome:
    | Readonly<{ outcome: "success" }>
    | Readonly<{
        outcome: "failure";
        /**
         * The counter as the caller read it. The store writes the two
         * values below back only while the row still holds it — see
         * `CredentialAttemptRecorder.recordAttemptOutcome`.
         */
        observedFailedAttempts: number;
        failedAttempts: number;
        nextAttemptAllowedAtMs: number | null;
      }>;
}>;

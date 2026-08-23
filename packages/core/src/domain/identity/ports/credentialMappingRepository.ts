import type { CredentialId, Email, SsoProvider, UserId } from "../valueObject";

/** Which kind of credential a mapping row stands for. */
export type CredentialKind = "email" | "sso";

/**
 * The intermediate states of a verifier-replacement procedure. `null`
 * (no procedure running) is the third value of the domain and is spelled
 * as `null` rather than as a member here, so "not changing" cannot be
 * confused with a state.
 */
export type CredentialChangeState = "pending" | "advanced";

/** Where a verifier-replacement procedure started from. */
export type CredentialChangeOrigin = "password-change" | "reset";

/**
 * A credential's coordinate on the Identity Directory side.
 *
 * `mapping` is **opaque to the domain** — the same material
 * `CredentialLocator.mapping` carries, which the adapter splits back into
 * the routing columns it needs (`spec/database/index.md`). Carrying
 * `credentialId` alongside it is load-bearing rather than convenient: the
 * bindings of `cancelReservation` include "the row's credential id equals
 * the one that was named", and the recovery path that reads a saga's
 * saved locator set excludes the coordinator row by the same field.
 */
export type CredentialCoordinate = Readonly<{
  credentialId: CredentialId;
  kind: CredentialKind;
  mapping: string;
}>;

/**
 * The canonical value at rest: ciphertext plus everything needed to read
 * it back, and nothing else.
 *
 * The domain treats all three fields as opaque; they are declared here
 * because the write operations below have to carry them across the port,
 * and every row of `credential_mappings` holds them (they are NOT NULL —
 * a row without its canonical value cannot be re-derived when the routing
 * key rotates). **The nonce stays a field of its own and is never
 * concatenated onto the ciphertext**, and it is regenerated on every
 * write.
 */
export type SealedCanonical = Readonly<{
  ciphertext: string;
  encryptionGeneration: number;
  nonce: string;
}>;

/**
 * The mapping from a credential to the user that owns it.
 *
 * **The verifier is deliberately absent.** Comparing it is
 * `PasswordHasher`'s job and runs outside any transaction — and outside
 * the Durable Object — so the login path takes the verifier as a
 * primitive from the RPC that reads the row, never as a field of this
 * domain type.
 */
export type CredentialMapping = Readonly<{
  credentialId: CredentialId;
  /**
   * `null` while the row is still a reservation: the owning user is not
   * decided until `activateReservation` runs, and the candidate lives in
   * a column the domain does not read. A caller that needs a settled
   * mapping (login does) treats `null` exactly as it treats a row that is
   * not there.
   */
  userId: UserId | null;
  kind: CredentialKind;
  /**
   * Whether this credential is a login method on its own. **This side is
   * the authority**; `CredentialLocatorStore` copies the answer rather
   * than deriving one.
   */
  usableForLogin: boolean;
  /**
   * Bumped on every verifier replacement. Login requires the value on the
   * user's own side to match, which is what stops a half-applied change
   * from leaving an account reachable with either password.
   */
  credentialVersion: number;
  changeState: CredentialChangeState | null;
  changeOrigin: CredentialChangeOrigin | null;
  failedAttempts: number;
  nextAttemptAllowedAt: Date | null;
}>;

/**
 * Read side of the credential directory — the authority on email and SSO
 * subject uniqueness, and the only way in for paths that do not yet know
 * a `userId`.
 *
 * **The one repository that lives outside a per-user Durable Object.**
 * Every method is synchronous, as every port here is except
 * `PasswordHasher` / `MailSender`.
 *
 * A lookup that finds nothing is `null`, not an error. Driver failures
 * become `SystemError(DatabaseError)`.
 *
 * Uniqueness is **not** decided by calling these first and writing after:
 * that check would race. {@link CredentialMappingWriter.reserveCredential}
 * decides it by winning the reservation.
 *
 * **Limit: no type implements this interface.** The contract it states is
 * answered by the pair described on {@link CredentialMappingReader}, and
 * nothing checks that the pair still answers it — if one half drifts, no
 * type and no test turns red on this interface.
 */
export interface CredentialMappingRepository {
  /** Resolves a canonicalised address. `Email.create` already normalised it. */
  findByEmail(email: Email): CredentialMapping | null;

  /** Resolves an SSO subject, for deciding whether an account already exists. */
  findBySsoIdentity(
    provider: SsoProvider,
    providerSubject: string,
  ): CredentialMapping | null;

  /** Resolves by credential identity — unlinking, reset-token targets. */
  findByCredentialId(credentialId: CredentialId): CredentialMapping | null;
}

/**
 * One stored mapping row as the Identity Directory can hand it out: the
 * domain value, plus the two things the domain type deliberately does not
 * carry.
 *
 * `passwordVerifier` is here rather than on {@link CredentialMapping}
 * because comparing it is `PasswordHasher`'s job and that runs outside the
 * Durable Object — so the verifier has to travel as a primitive, and it
 * travels on the login lookup and nowhere else. `sealedCanonical` is here
 * because decryption happens outside the transaction that read the row,
 * which means the row has to leave the transaction carrying it.
 */
export type CredentialMappingRecord = Readonly<{
  mapping: CredentialMapping;
  passwordVerifier: string | null;
  sealedCanonical: SealedCanonical;
}>;

/**
 * The read side as it can actually be implemented **inside** an Identity
 * Directory bucket.
 *
 * {@link CredentialMappingRepository} names its lookups by `Email` and by
 * SSO subject, and neither can be answered where the row lives: deriving a
 * locator from a canonical value needs the mapping key, which is
 * distributed to the request Worker alone. Nor can that port be
 * implemented on the request side, because it is synchronous and reaching
 * a Durable Object is not. So the contract it states is answered by a
 * **pair** — the request Worker derives the locator and picks the bucket,
 * and this reader resolves the row inside it. What the two hold between
 * them is exactly `findByEmail` / `findBySsoIdentity`; what neither adds is
 * a way to ask for a row without already holding the routing material.
 */
export interface CredentialMappingReader {
  /**
   * Primary-key lookup on `(kind, hmac)`, taking the derived locator as the
   * opaque `mapping` string. The bucket has already been chosen from the
   * same material.
   */
  findByLocator(
    kind: CredentialKind,
    mapping: string,
  ): CredentialMappingRecord | null;

  /** Resolves by credential identity — unlinking, reset-token targets, self lookup. */
  findByCredentialId(
    credentialId: CredentialId,
  ): CredentialMappingRecord | null;
}

/**
 * Which row of a saga's reservation set is being written.
 *
 * The coordinator row is the one that carries the saga's whole locator
 * set; every other row points back at it. Exactly one of the two is
 * populated on any given row, which is why this is a union and not two
 * nullable fields.
 *
 * **Neither side is cleared when the reservation is activated.** Both are
 * the material a terminated saga's clean-up reads to find what it has to
 * take back, and the last stage of that clean-up is the only thing that
 * removes them.
 */
export type ReservationRole =
  | Readonly<{ role: "coordinator"; locators: readonly CredentialCoordinate[] }>
  | Readonly<{ role: "member"; coordinatorLocator: string }>;

export type ReserveCredentialParams = Readonly<{
  coordinate: CredentialCoordinate;
  /** The procedure taking the reservation. Overwritten by a later change saga, so never used as a lookup key. */
  operationId: string;
  /** The user this reservation would settle on. Kept after activation. */
  candidateUserId: UserId;
  /** Caller-binding opaque value, mirrored from `account.caller_token`. */
  callerToken: string;
  sealedCanonical: SealedCanonical;
  /**
   * Written only where the credential is meant to be a password login
   * method. Together with `coordinate.kind` it **is** the authority on
   * whether the mapping is usable for login, which is why no separate flag
   * travels with a write.
   */
  passwordVerifier: string | null;
  /** Absolute expiry of the reservation. */
  reservedUntil: Date;
  coordinatorRole: ReservationRole;
}>;

export type ActivateReservationParams = Readonly<{
  coordinate: CredentialCoordinate;
  /** Matched against the row: only the procedure that took the reservation may settle it. */
  operationId: string;
  userId: UserId;
}>;

export type CancelReservationParams = Readonly<{
  /** The coordinate the caller saved earlier. Not looked up by `operationId`. */
  coordinate: CredentialCoordinate;
  callerToken: string;
}>;

export type BeginCredentialChangeParams = Readonly<{
  coordinate: CredentialCoordinate;
  operationId: string;
  pendingVerifier: string;
  changeOrigin: CredentialChangeOrigin;
}>;

export type PromoteVerifierParams = Readonly<{
  coordinate: CredentialCoordinate;
  operationId: string;
  /**
   * The value to align to — **the caller's**, never a local increment.
   * On the normal path it is what
   * `CredentialLocatorStore.advanceCredentialVersion` returned; resuming
   * from `'advanced'` it is what `findByCredentialId` read back, because
   * advancing again would spend a version the other side never issued.
   */
  credentialVersion: number;
}>;

export type DeleteMappingParams = Readonly<{
  coordinate: CredentialCoordinate;
  /** Both bindings are mandatory, which is why a reservation row (no settled user) cannot be deleted this way. */
  userId: UserId;
  callerToken: string;
}>;

/**
 * Write side of the credential directory: the six operations the
 * registration / change / unlink procedures issue against a mapping row.
 *
 * **These are not methods of {@link CredentialMappingRepository}.** They
 * are steps of a procedure that spans two physical boundaries, not
 * lookups returning domain values, and the domain fixes only their names,
 * effects and idempotency — the SQL shape is the adapter's.
 *
 * Three rules hold across all six:
 *
 * 1. Each is **one CAS statement** whose matched-row count is read back.
 *    The predicate is drawn from `operation_id` / `change_state` /
 *    `status` / `saga_committed` / `caller_token` / `credential_id`.
 *    There is no generic `version` column here to layer OCC on top of —
 *    adding one would leave two authorities over the same row.
 * 2. A `boolean` return means "the CAS matched a row". A `void` return
 *    means the operation reports success either way **on purpose**, and
 *    the distinction is never handed back.
 * 3. The side effects each one drags into the same transaction are part
 *    of the operation, not of its caller.
 *
 * **Limit, stated rather than hidden: four of the six have no caller
 * yet.** Only `reserveCredential` and `activateReservation` are reached
 * from shipped code. `cancelReservation`, `beginCredentialChange`,
 * `promoteVerifier` and `deleteMapping` exist because the contract is
 * fixed here, but what can be tested about them today is how their CAS
 * predicate behaves (0 rows / 1 row) — the rules that only show up in
 * use, such as `promoteVerifier` aligning to a version read back rather
 * than advanced, wait for the reset (#12) and clean-up (#74) callers.
 *
 * **Second limit: every reset-token side effect below is a no-op today.**
 * `password_reset_tokens` belongs to #12 and does not exist yet, so the
 * deletions and invalidations described are not issued. The rows they
 * would have removed cannot exist either, so nothing is stranded in the
 * meantime; the statements arrive with the table.
 */
export interface CredentialMappingWriter {
  /**
   * Takes a reservation on a canonical value and pins the credential
   * identity to it.
   *
   * **This is where uniqueness is decided.** Losing the race raises
   * `ConflictError("EMAIL_ALREADY_REGISTERED")` /
   * `ConflictError("SSO_IDENTITY_ALREADY_REGISTERED")` — a check before
   * the write would answer from a moment that has already passed.
   * Re-sending the same procedure converges on the same row.
   */
  reserveCredential(params: ReserveCredentialParams): void;

  /**
   * Promotes a reservation to a settled mapping by writing the owning
   * user onto it.
   *
   * Affects only the row still held by the same procedure. `false` means
   * no such row — the reservation was cancelled or taken over.
   */
  activateReservation(params: ActivateReservationParams): boolean;

  /**
   * Takes back a mapping row the caller named by a coordinate it saved
   * earlier — a reservation that lost, or the settled mapping a
   * terminated procedure left behind.
   *
   * **Neither `status` nor the procedure id is part of the predicate.**
   * The row may well be settled by now, and the procedure id is
   * overwritten by any later change saga, so conditioning on it would
   * make the clean-up miss its own row.
   *
   * **The bindings are two, and that is all of them**: the caller-binding
   * opaque value matches, and the row's credential id equals the one in
   * the named coordinate. Dropping the second lets this delete a row that
   * a *different* procedure took after the canonical value came free.
   *
   * Deletes that credential's reset tokens in the same transaction.
   *
   * **Returns nothing, on purpose.** "No row" and "bindings did not
   * match" are the same answer: the bindings *are* the delete's
   * predicate, so a mismatch already means no row was touched.
   * Distinguishing them would tell the caller that someone else's row
   * exists, and would turn a clean-up that read it as failure into a
   * permanent retry.
   */
  cancelReservation(params: CancelReservationParams): void;

  /**
   * Parks a new verifier and moves the row into `'pending'`, recording
   * the origin so a job can resume from the row alone.
   *
   * From this moment the old verifier stops matching, and the new one
   * does not match yet — the intermediate state is fail-closed by
   * design. Invalidates that credential's unused reset tokens in the same
   * transaction.
   *
   * Affects only the row held by the same procedure; `false` means there
   * is none.
   */
  beginCredentialChange(params: BeginCredentialChangeParams): boolean;

  /**
   * Makes the parked verifier the real one, aligns `credentialVersion`
   * to the caller's value, and clears `changeState` / `changeOrigin`.
   *
   * **The conditions are two, and that is all of them**: `changeState` is
   * `'advanced'`, and the row's procedure id equals the caller's.
   * Checking the second at read time instead does not substitute for it —
   * a call into the user's own Durable Object sits between the read and
   * this write, and another procedure can park its verifier inside that
   * window and have this promote it.
   *
   * Resets `failedAttempts` to 0 and pushes `nextAttemptAllowedAt` into
   * the past in the same transaction: completing a reset is one of the
   * two ways out of a lockout.
   *
   * `false` means no row matched, which the caller reads as "my leftovers
   * are already gone" rather than as a failure.
   */
  promoteVerifier(params: PromoteVerifierParams): boolean;

  /**
   * Removes a settled mapping and that credential's reset tokens.
   *
   * Bound by the owning `userId` **and** the caller-binding opaque value.
   * A reservation row has no settled `userId`, so one binding cannot
   * hold — which is precisely why a terminated procedure's clean-up uses
   * {@link cancelReservation} and not this.
   *
   * "Not there" is success.
   */
  deleteMapping(params: DeleteMappingParams): void;
}

/**
 * What a completed verification did to the abuse counters.
 *
 * A union rather than two numbers because the success side has no freedom:
 * it resets the counter and lifts the lockout, and spelling that as
 * `{ failedAttempts: 0, nextAttemptAllowedAt: null }` would let a caller
 * write a success that resets neither.
 *
 * The failure side carries values the **caller** computed, because two of
 * the three abuse rules are policy rather than storage — the ceiling on how
 * far `nextAttemptAllowedAt` may be pushed out, and the decay that lowers
 * `failedAttempts` as time passes since the last failure. The third rule (a
 * verification made while the lockout is still in force does not advance
 * the counter) is held by not calling this at all.
 */
export type CredentialAttemptOutcome =
  | Readonly<{ outcome: "success" }>
  | Readonly<{
      outcome: "failure";
      /**
       * The row's `failedAttempts` as the caller read it, before the decay
       * was applied to it. A witness for the compare-and-set in
       * {@link CredentialAttemptRecorder.recordAttemptOutcome}, never a
       * value to store.
       */
      observedFailedAttempts: number;
      failedAttempts: number;
      nextAttemptAllowedAt: Date | null;
    }>;

/**
 * The seventh write path into a mapping row, and the one that is not a
 * stage of a procedure.
 *
 * It is separate from {@link CredentialMappingWriter} because the six
 * operations there are fixed by the domain as *the* stages of registration,
 * change and unlink; reporting how a verification went is none of those. It
 * is a write path all the same, so it sits on the unit-of-work context with
 * the other six — the context is the complete roster of ways a mapping row
 * is written.
 *
 * Not folded into `PasswordHasher.verify` either: the comparison runs
 * outside the Durable Object, and this runs inside it.
 */
export interface CredentialAttemptRecorder {
  /**
   * Writes the outcome of one verification against the named row.
   *
   * Matched by the coordinate alone — no procedure id, no status. A row
   * that is not there is a no-op: login already answered
   * `INVALID_CREDENTIALS` and there is nothing to count against.
   *
   * Success resets `failedAttempts` to 0 and clears `nextAttemptAllowedAt`
   * in the statement itself, so a caller cannot report a success that
   * resets neither.
   *
   * **The failure side is a compare-and-set against the counter the caller
   * read, and storing the reported values unconditionally does not satisfy
   * this contract.** The caller reads the counters, pays for a key
   * derivation and only then reports, so attempts that overlap on one
   * credential all compute from the same read. The stored `failedAttempts`
   * decides which of two things the report means:
   *
   * - It still equals `observedFailedAttempts` — nothing landed inside the
   *   window, so `failedAttempts` and `nextAttemptAllowedAt` are stored
   *   verbatim. This is the only way the decay reaches storage: the caller
   *   computed from a lowered value, and a row that refused to move
   *   backwards would leave success as the sole road to zero, so two
   *   mistyped passwords after a quiet spell would lock the owner out.
   * - It does not — another attempt reported inside the window, so the row
   *   advances by one instead and keeps the later of its own
   *   `nextAttemptAllowedAt` and the reported one. Collapsing overlapping
   *   reports into a single advance is what would let an attacker raise
   *   the parallelism and keep guessing without ever reaching a lockout,
   *   and taking the earlier timestamp would lift a lockout an overlapping
   *   attempt has just written.
   */
  recordAttemptOutcome(
    coordinate: CredentialCoordinate,
    outcome: CredentialAttemptOutcome,
  ): void;
}

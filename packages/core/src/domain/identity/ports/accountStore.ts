/**
 * Account state: what the account is, and the authority on when its
 * sessions stop counting.
 *
 * **No `version`, and no `save`.** The `account` table does carry an OCC
 * `version` column — dropping it would break "every aggregate root has
 * one" — but nothing in this contract conditions on it or advances it.
 * The one conditional update below conditions on `status`.
 */
export type AccountState = Readonly<{
  /**
   * **Limit: no guard reads this value today** — `sessionEpoch` is the only
   * authority on expiry, so `deleting` / `deleted` stop neither login, nor
   * session validation, nor the issue of a fresh session, until the
   * withdrawal saga and the callers of {@link AccountStore.beginDeletion}
   * arrive (#74).
   */
  status: "active" | "deleting" | "deleted";
  /** The only authority on session expiry. Monotonically increasing. */
  sessionEpoch: number;
  /** Advanced by a completed password reset and by nothing else. Monotonically increasing. */
  resetVersion: number;
}>;

/**
 * The account row of one user's Durable Object — single row, no id
 * predicate anywhere, because the `userId` was spent selecting the object.
 *
 * **Not part of the `User` aggregate**: revoking sessions is not a
 * settings change. It is not one of the nine non-aggregate stores either
 * — `account` is on the OCC side of that split. Not folding in and being
 * non-aggregate are different things.
 *
 * Every method is synchronous. Driver failures become
 * `SystemError(DatabaseError)`; a row that cannot be read back as an
 * {@link AccountState} is `SystemError(DataIntegrityError)`.
 *
 * **What "no account row" means is fixed per method**, because a write that
 * matched nothing is not one answer here: {@link find} reports it as `null`,
 * {@link beginDeletion} takes it as an idempotent success, and the other
 * three raise `SystemError(DataIntegrityError)` rather than return as if
 * they had written.
 */
export interface AccountStore {
  /** `null` before the account is initialised. */
  find(): AccountState | null;

  /**
   * Advances the session generation; existing sessions stop being
   * accepted from the next request.
   *
   * **Exactly four operations advance it** — changing a password,
   * completing a reset, unlinking an SSO credential, and withdrawal.
   * Adding an SSO credential does not: gaining a login method does not
   * make the sessions already open less trustworthy.
   *
   * A single statement with no `version` predicate, and `version` does
   * not move; `updated_at` does.
   *
   * **Matching no row is `SystemError(DataIntegrityError)`.** A revocation
   * that quietly wrote nothing is indistinguishable from one that
   * succeeded, and the sessions it was meant to end stay open.
   *
   * **Withdrawal must not call this.** {@link beginDeletion} advances
   * the same counter in its own statement, so pairing them double-counts.
   */
  advanceSessionEpoch(): void;

  /**
   * Advances the reset generation and returns the value **after** the
   * advance.
   *
   * Returned rather than re-read on purpose: splitting "advance" from
   * "read what it became" lets two concurrent callers disagree about
   * which generation their own advance produced, and that number is the
   * blast radius of the AI-client revocation that follows.
   *
   * **Matching no row is `SystemError(DataIntegrityError)`** — there is no
   * generation to report.
   *
   * Not advanced by an ordinary password change or by linking /
   * unlinking SSO. `sessionEpoch` cannot stand in for it — one password
   * change between compromise and recovery would move a connection out
   * of the range that was meant to be revoked.
   */
  advanceResetVersion(): number;

  /**
   * Writes the caller-binding opaque value while the account is being
   * initialised.
   *
   * **This is the only writer**, and the only thing that clears the value
   * is a completed withdrawal. Until it is written, every operation the
   * directory side issues back into this Durable Object — abandoning the
   * account, deleting a mapping, recording a locator — fails its binding
   * check, because that check treats `NULL` as a mismatch before it
   * compares anything.
   *
   * **Limit: the entry point that records a locator does not check the
   * caller binding today** — the issuers that require the check
   * (`record-remapped-locator` / `abandon-account`) are outside this slice.
   *
   * **Matching no row is `SystemError(DataIntegrityError)`.** Returning as
   * a no-op would leave `caller_token` `NULL` and every later operation
   * from the directory side failing that check, with nothing anywhere
   * naming the reason. The caller therefore has to create the account row
   * — `UserSettingsRepository.insert` — earlier in the same transaction,
   * and this is what holds that order.
   */
  initializeCallerBinding(callerToken: string): void;

  /**
   * Starts deletion: a conditional update on `status = 'active'` that
   * moves the row to `'deleting'` **and advances `sessionEpoch` in the
   * same statement**.
   *
   * Matching no row means the account is already `'deleting'` or
   * `'deleted'`, or that there is no account row at all — an idempotent
   * success, not a `ConflictError`. **The one method here that reads an
   * absent row as success**: it is what a saga giving up calls, and it has
   * to stay callable on an account whose creation never got far enough.
   *
   * **Its callers are two and that is all of them**: the start of a
   * withdrawal, and a registration saga terminating and giving up on the
   * account it was building. Neither exists yet in shipped code — the
   * withdrawal saga and the abandon path are outside this slice — so the
   * contract is fixed here with no caller.
   */
  beginDeletion(): void;
}

import type { CredentialId } from "../valueObject";
import type { CredentialKind } from "./credentialMappingRepository";

/**
 * The version a credential starts at, on both sides.
 *
 * Login requires the two sides to agree on it, so the reservation that
 * creates the directory row and the registration that creates the first
 * locator row take the value from here rather than each writing a literal
 * — a disagreement between them would not fail anything until the first
 * login, and would then look like a wrong password.
 */
export const INITIAL_CREDENTIAL_VERSION = 0;

/**
 * One row of the reverse index a user's own Durable Object keeps about
 * the credentials that reach it.
 *
 * It holds neither the address nor the verifier — only enough to find the
 * directory row and to decide whether the credential still reaches this
 * account.
 */
export type CredentialLocator = Readonly<{
  credentialId: CredentialId;
  kind: CredentialKind;
  /** Opaque routing material; the adapter is the only thing that reads into it. */
  mapping: string;
  credentialVersion: number;
  usableForLogin: boolean;
  /** Non-PII display name for the settings screen — a provider name, or empty. */
  label: string;
}>;

/**
 * The reverse index of held credentials, and **the authority on login
 * reachability**: a credential that cannot be found here does not reach
 * this account, whatever the directory side says.
 *
 * It is also the only way a withdrawal or an unlink knows which directory
 * rows to remove.
 *
 * **Reachability is answered by `credentialId` alone.** While a routing
 * key is rotating, one credential has a row per generation, so every
 * method here works on *all* rows of a `credentialId` at once — updating
 * one generation and not the others leaves the two sides disagreeing.
 *
 * Every method is synchronous. Driver failures become
 * `SystemError(DatabaseError)`; a stored row that cannot be read back as a
 * {@link CredentialLocator} is `SystemError(DataIntegrityError)`.
 */
export interface CredentialLocatorStore {
  /** Every credential this Durable Object holds. There is no `userId` predicate. */
  list(): readonly CredentialLocator[];

  /**
   * By credential identity, ignoring generation. `null` when absent.
   *
   * **The newest generation, when the credential holds several.** They all
   * agree on `credentialVersion` — that is what {@link record}'s monotonic
   * rule buys — so the only thing this choice decides is the routing
   * material the caller is handed, and a caller reaching the directory row
   * has to reach the current one.
   */
  findByCredentialId(credentialId: CredentialId): CredentialLocator | null;

  /**
   * Records a locator (upsert on the credential + generation).
   *
   * `usableForLogin` and `label` are written straight from the argument —
   * the directory side decides them.
   *
   * **`credentialVersion` is written as the greater of the argument and
   * the highest value currently held by *any* row of the same
   * `credentialId`, and that value is written to *every* one of those
   * rows** — not just the row being written, and **the rule applies to
   * creating a row as much as to updating one**. Without it, a record
   * that lands after another generation has advanced writes a stale
   * version, and one carrying a value above the stored maximum leaves the
   * other generations behind; either way the generations diverge, and
   * once they do {@link advanceCredentialVersion} no longer has one
   * answer to return and login's version check turns into whatever the
   * implementation happens to read.
   *
   * **Never a no-op when the row already exists.** A record that quietly
   * does nothing locks the user out at the next reachability check.
   */
  record(locator: CredentialLocator): void;

  /**
   * Advances that credential's version across **every** generation row
   * and returns the value after the advance.
   *
   * **Not idempotent** — each call advances — so a resuming saga must not
   * re-issue it; it reads the current value with
   * {@link findByCredentialId} instead.
   *
   * **Matching no row is `SystemError(DataIntegrityError)`** — there is no
   * value after the advance to report.
   *
   * The single answer this returns is what the directory side aligns to.
   * That it *is* single rests on `record`'s monotonic rule above: all
   * rows of a credential hold the same value, so "all rows + 1" is one
   * number. **This counter is also the only reason two rows of the same
   * credential cannot end up sharing a version while holding different
   * verifiers**, so the directory side must never approximate the
   * alignment with a local increment of its own.
   */
  advanceCredentialVersion(credentialId: CredentialId): number;

  /** Removes every generation row of that credential. "Not there" is success. */
  deleteByCredentialId(credentialId: CredentialId): void;
}

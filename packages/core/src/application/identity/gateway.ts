/**
 * How a usecase reaches the two identity Durable Objects.
 *
 * **Why this port exists at all.** The domain's credential ports are
 * synchronous and live *inside* a Durable Object; the request path is
 * asynchronous and lives outside every one of them. So the contract
 * `CredentialMappingRepository` states is satisfied by a **pair** — the
 * request Worker derives the routing material and picks the bucket, and
 * the reader inside that bucket resolves the row. This port is the
 * request-side half of that pair, plus the User Data entries the same
 * usecases need.
 *
 * **Everything crossing it is a primitive** ({@link ./rpc}): branded value
 * objects do not survive structured clone, and the far side rebuilds them
 * — that reconstruction being the second of the two input-validation
 * points, never a third.
 *
 * **Deriving a locator is on this side of the boundary and nowhere else.**
 * The mapping key is distributed to the request Worker alone, so the
 * methods below take a canonical value (or an already-derived coordinate)
 * and the implementation turns it into a bucket. Probing generations in
 * the keyring's order is likewise this adapter's contract; with a single
 * active generation it degenerates to one lookup.
 *
 * It is not a domain port: no method returns a domain type, and none is
 * synchronous.
 */
import type {
  AccountStateView,
  ActivateReservationInput,
  CredentialCoordinateInput,
  CredentialLocatorView,
  CredentialLoginMaterials,
  InitializeAccountInput,
  RecordAttemptOutcomeInput,
  RecordCredentialLocatorInput,
  ReserveCredentialInput,
  UserSettingsView,
} from "./rpc";

/**
 * A login lookup that hit: the row's material, and the coordinate it was
 * found at.
 *
 * The coordinate travels back because the caller needs it again to report
 * how the verification went, and re-deriving it would mean deriving under
 * a generation that may not be the one the row was found under.
 */
export type EmailCredentialLookup = Readonly<{
  coordinate: CredentialCoordinateInput;
  materials: CredentialLoginMaterials;
}>;

export interface IdentityGateway {
  /**
   * Mints the caller-binding opaque value a registration saga writes to
   * both sides.
   *
   * On this port rather than on `IdGenerator` because it is a bearer
   * credential, not an identifier: it is compared, never looked up, and
   * a time-ordered id would be guessable. It is minted by the saga's
   * originator because both sides must receive the *same* value.
   */
  newCallerToken(): string;

  /**
   * Where a new email credential will live, under the keyring's **active**
   * generation. Used by the paths that write a row.
   */
  deriveEmailCoordinate(
    canonicalEmail: string,
    credentialId: string,
  ): Promise<CredentialCoordinateInput>;

  /**
   * Resolves a canonical address to its mapping row, probing the keyring
   * in its declared order.
   *
   * **This is the one entry that hands back a verifier**, because the
   * comparison is `PasswordHasher`'s and runs here rather than inside the
   * single-threaded object that stores it. A miss is `null`, and the
   * caller must not shorten its own path on that answer.
   */
  findEmailCredentialForLogin(
    canonicalEmail: string,
  ): Promise<EmailCredentialLookup | null>;

  /** Phase 1b — the reservation that decides uniqueness. */
  reserveCredential(input: ReserveCredentialInput): Promise<void>;

  /** Phase 3. `false` means the reservation is no longer this procedure's. */
  activateReservation(input: ActivateReservationInput): Promise<boolean>;

  /** Reports one completed verification against the named row. */
  recordAttemptOutcome(input: RecordAttemptOutcomeInput): Promise<void>;

  /**
   * The signed-in user's own address, decrypted one row at a time and
   * bound to the owning `userId`. There is deliberately no batch form.
   */
  readCanonicalForUser(
    userId: string,
    coordinate: CredentialCoordinateInput,
  ): Promise<string | null>;

  /** Phase 2 — the write that brings the User Data DO into existence. */
  initializeAccount(input: InitializeAccountInput): Promise<void>;

  /** Phase 4 — the reverse index and the phase advance, in one transaction. */
  recordCredentialLocator(
    userId: string,
    input: RecordCredentialLocatorInput,
  ): Promise<void>;

  /** The authority on login reachability. */
  findCredentialLocator(
    userId: string,
    credentialId: string,
  ): Promise<CredentialLocatorView | null>;

  readUserSettings(userId: string): Promise<UserSettingsView | null>;

  /** The account row — the authority on session expiry. */
  readAccountState(userId: string): Promise<AccountStateView | null>;
}

import type { PasswordHasher } from "@repo/core/domain/identity/ports/passwordHasher";
import {
  Email,
  PasswordHash,
  PlainPassword,
} from "@repo/core/domain/identity/valueObject";
import { ValidationError } from "../errors";
import type { Logger } from "../ports/logger";
import type { ServiceArgs } from "../types";
import type { CredentialMappingView, RecordAttemptOutcomeInput } from "./rpc";
import type { IdentityTuning } from "./tuning";

export type LoginWithPasswordInput = {
  email: string;
  password: string;
};

export type LoginWithPasswordOutput = {
  userId: string;
};

const invalidCredentials = (): ValidationError =>
  new ValidationError("INVALID_CREDENTIALS", "Invalid email or password");

/**
 * The work factor {@link DUMMY_PASSWORD_HASH} declares.
 *
 * `PasswordHasher.verify` reads the cost out of the value it is handed, so
 * this number — not the salt, not the digest — is what makes the burn cost
 * what a real verification costs. Equalisation therefore only holds while
 * it equals the shipped hasher's work factor, and the shipped hasher pins
 * itself to it: `DEFAULT_PBKDF2_ITERATIONS` is declared as `typeof` this
 * constant, so raising one without the other stops compiling.
 *
 * A second pin of the same shape covers the algorithm — see
 * {@link DUMMY_PASSWORD_HASH_ALGORITHM_ID} — because cost alone does not
 * determine what a verification costs.
 */
export const DUMMY_PASSWORD_HASH_ITERATIONS = 210_000;

/**
 * The algorithm {@link DUMMY_PASSWORD_HASH} declares, in the adapter's
 * stored encoding.
 *
 * Here for the same reason as {@link DUMMY_PASSWORD_HASH_ITERATIONS}: the
 * shipped hasher's `ALGORITHM_ID` is declared as `typeof` this constant, so
 * moving one without the other stops compiling. Without that pin an
 * algorithm swap that leaves the dummy behind would still parse and still
 * verify — no throw for `burnVerificationTime` to catch, no warning — and
 * the timing oracle would come back silently.
 */
export const DUMMY_PASSWORD_HASH_ALGORITHM_ID = "pbkdf2-sha512";

/**
 * A throwaway hash, in the `PasswordHasher` adapter's stored encoding, of a
 * password nobody holds. It exists so a login that finds no password
 * account still pays for one key derivation — see `burnVerificationTime`.
 *
 * Only the declared algorithm and cost have to be current; the salt and
 * digest are arbitrary bytes, since no password is ever meant to match
 * them.
 */
const DUMMY_PASSWORD_HASH =
  `${DUMMY_PASSWORD_HASH_ALGORITHM_ID}$${DUMMY_PASSWORD_HASH_ITERATIONS}$IPASLZIobSfU953IiVIH2Q==$A5VaiykJ+nWoXmrMVC5ewoE8QX2KddgLOL5qBfMJSRA=` as PasswordHash;

// Latch for the warning below. The fact it reports — this deployment's
// hasher cannot read the dummy — is a property of the process, not of a
// request, while the branch that reports it is reachable by unauthenticated
// traffic (unknown addresses, SSO accounts). Logging per attempt would let
// that traffic inflate the volume of the only signal that the timing
// equalisation has stopped working, so it is emitted once per isolate.
let dummyHashUnreadableReported = false;

/**
 * Runs one verification whose outcome is discarded, so the "no such
 * account" and "wrong password" paths take comparable time.
 *
 * The result cannot matter and neither can a failure: a hasher that cannot
 * parse {@link DUMMY_PASSWORD_HASH} (a different `PasswordHasher` adapter
 * being wired — the pins tie this constant to the shipped PBKDF2 hasher,
 * not to whatever the container hands over) must not turn an unknown
 * address into a 500. That degrades the equalisation back to today's
 * behaviour rather than breaking login, which is why this is the one place
 * a throw is swallowed — and why it is logged: the request is unaffected,
 * so the warning is the only signal that the mitigation has stopped
 * working. The latch above holds it to once per isolate, which is the
 * granularity of the fact.
 *
 * Only the failure's type is logged, never the value: the `PasswordHasher`
 * contract forbids putting a `PlainPassword` in what it throws, and
 * projecting to a name rather than passing the object through keeps that
 * promise from being the only thing standing between a swapped-in hasher
 * and a plaintext password in the logs.
 */
async function burnVerificationTime(
  hasher: PasswordHasher,
  plainPassword: PlainPassword,
  logger: Logger,
): Promise<void> {
  try {
    await hasher.verify(plainPassword, DUMMY_PASSWORD_HASH);
  } catch (cause) {
    if (dummyHashUnreadableReported) return;
    dummyHashUnreadableReported = true;
    logger.warn(
      "Login timing equalisation is inactive: the password hasher could not verify the dummy hash",
      { cause: cause instanceof Error ? cause.name : typeof cause },
    );
  }
}

/**
 * How many failures the counter effectively stands at right now.
 *
 * **Abuse rule (ii), the decay.** The counter is per credential rather
 * than per origin, so an attacker who knows an address can keep it failing
 * — and without a decay the owner would never reach the reset that only a
 * success grants. One failure is forgiven for every
 * `loginAttemptDecayMs` that has passed since the moment the row last said
 * an attempt was allowed, which for a failure below the lockout threshold
 * is the moment of that failure itself.
 */
export function effectiveFailedAttempts(
  mapping: CredentialMappingView,
  nowMs: number,
  tuning: IdentityTuning,
): number {
  if (mapping.nextAttemptAllowedAtMs === null) return mapping.failedAttempts;
  const quietMs = Math.max(0, nowMs - mapping.nextAttemptAllowedAtMs);
  const forgiven = Math.floor(quietMs / tuning.loginAttemptDecayMs);
  return Math.max(0, mapping.failedAttempts - forgiven);
}

/**
 * What one failed verification does to the counters.
 *
 * **Abuse rule (i), the ceiling.** The wait doubles past the threshold and
 * then stops growing, so the backoff cannot be pushed out indefinitely.
 * A failure at or below the threshold still writes a timestamp — `now`,
 * which allows the next attempt immediately — because that timestamp is
 * what the decay above measures from.
 *
 * The undecayed counter travels along as `observedFailedAttempts`: the
 * store writes these values back only while the row still holds it, which
 * is what separates a report that has the row to itself from one an
 * overlapping attempt has already moved under.
 */
export function failureOutcome(
  mapping: CredentialMappingView,
  nowMs: number,
  tuning: IdentityTuning,
): RecordAttemptOutcomeInput["outcome"] {
  const failedAttempts = effectiveFailedAttempts(mapping, nowMs, tuning) + 1;
  const overThreshold = failedAttempts - tuning.loginLockoutThreshold;
  const waitMs =
    overThreshold <= 0
      ? 0
      : Math.min(
          tuning.loginLockoutBaseMs * 2 ** (overThreshold - 1),
          tuning.loginLockoutMaxMs,
        );
  return {
    outcome: "failure",
    observedFailedAttempts: mapping.failedAttempts,
    failedAttempts,
    nextAttemptAllowedAtMs: nowMs + waitMs,
  };
}

/** A row that can actually be verified against, with its settled owner. */
type VerifiableRow = Readonly<{ userId: string; verifier: string }>;

/**
 * Whether the row can be verified against at all.
 *
 * Three states answer no, and they are the whole of them: a reservation
 * that never settled on a user, a replacement procedure in flight — during
 * which neither the old material nor the new one matches, by design — and
 * no verifier at all, which is an SSO-only account's email credential.
 */
function verifiableRow(
  mapping: CredentialMappingView,
  passwordVerifier: string | null,
): VerifiableRow | null {
  if (mapping.userId === null) return null;
  if (mapping.changeState !== null) return null;
  if (passwordVerifier === null) return null;
  return { userId: mapping.userId, verifier: passwordVerifier };
}

/**
 * Authenticates a password account.
 *
 * Every way this can fail — malformed email, password outside the length
 * bounds, unknown address, an SSO-only account, a change in flight, a
 * lockout still in force, a wrong password, a credential that no longer
 * reaches the account — produces the identical
 * `ValidationError("INVALID_CREDENTIALS")`. That uniformity is the
 * feature: any difference in code, message or field would let an attacker
 * probe which addresses are registered and how. Note this includes
 * value-object failures, which everywhere else in the codebase surface as
 * `BusinessRuleError`.
 *
 * **A row that cannot be read back is not one of those ways.** Stored
 * material that violates its invariants — an empty credential id, an empty
 * verifier — is drift rather than an answer, and the directory's reader
 * raises `SystemError(DataIntegrityError)` for it before anything here
 * sees the row. That is why the verifier this hands to `PasswordHasher` is
 * material the reader has already vouched for, and why a corrupted
 * directory cannot look like a wrong password forever.
 *
 * Response time is levelled the same way: every path that cannot verify
 * against real material still pays for one key derivation
 * ({@link burnVerificationTime}), so the wall clock does not disclose what
 * the answer refuses to. The malformed-input path is exempt — it never
 * reaches storage and reveals only what the caller already typed.
 *
 * **The levelling has one stated residue.** A wrong password reports its
 * failure, and an address nobody registered has no row to report against,
 * so the first pays for one extra Durable Object round trip. It cannot be
 * equalised by reporting on the miss — there is nothing to report on — and
 * it is a round trip against a key derivation, two orders of magnitude
 * apart. Widen that gap (a slower report, a cheaper hasher) and the
 * equalisation has to be reconsidered.
 *
 * **The reachability check is the authority, not the directory row.** A
 * correct password against a credential whose locator is missing, or whose
 * version disagrees, does not sign anyone in: those are the halves of a
 * half-applied change, and letting either through is what would leave an
 * account reachable with two passwords at once.
 *
 * **Abuse rule (iii) is held by not calling.** A verification refused
 * because the lockout was still in force reports nothing at all — the
 * store has no "ignore this while locked out" branch, because a branch
 * there would let a caller advance the counter without knowing the rule.
 */
export async function loginWithPassword({
  container,
  input,
}: ServiceArgs<LoginWithPasswordInput>): Promise<LoginWithPasswordOutput> {
  let email: Email;
  let plainPassword: PlainPassword;
  try {
    email = Email.create(input.email);
    plainPassword = PlainPassword.create(input.password);
  } catch {
    throw invalidCredentials();
  }

  const nowMs = container.clock.now().getTime();
  const gateway = container.identityGateway;
  const found = await gateway.findEmailCredentialForLogin(email);

  if (found === null) {
    await burnVerificationTime(
      container.passwordHasher,
      plainPassword,
      container.logger,
    );
    throw invalidCredentials();
  }

  const { coordinate, materials } = found;
  const mapping = materials.mapping;
  const lockedOut =
    mapping.nextAttemptAllowedAtMs !== null &&
    nowMs < mapping.nextAttemptAllowedAtMs;
  const row = lockedOut
    ? null
    : verifiableRow(mapping, materials.passwordVerifier);

  if (row === null) {
    await burnVerificationTime(
      container.passwordHasher,
      plainPassword,
      container.logger,
    );
    throw invalidCredentials();
  }

  const matches = await container.passwordHasher.verify(
    plainPassword,
    PasswordHash.create(row.verifier),
  );
  if (!matches) {
    await gateway.recordAttemptOutcome({
      coordinate,
      outcome: failureOutcome(mapping, nowMs, container.identityTuning),
    });
    throw invalidCredentials();
  }

  const locator = await gateway.findCredentialLocator(
    row.userId,
    mapping.credentialId,
  );
  // By `credentialId` alone: while a routing key rotates one credential
  // holds a row per generation, and requiring a particular one would
  // refuse a login the rotation is meant to be invisible to.
  if (
    locator === null ||
    locator.credentialVersion !== mapping.credentialVersion
  ) {
    throw invalidCredentials();
  }

  // Reported once the login has actually succeeded, so a correct password
  // against an unreachable credential does not clear a lockout.
  await gateway.recordAttemptOutcome({
    coordinate,
    outcome: { outcome: "success" },
  });

  return { userId: row.userId };
}

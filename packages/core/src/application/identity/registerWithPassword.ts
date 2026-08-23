import { INITIAL_CREDENTIAL_VERSION } from "@repo/core/domain/identity/ports/credentialLocatorStore";
import { Email, PlainPassword } from "@repo/core/domain/identity/valueObject";
import { ConflictError } from "../errors";
import type { ServiceArgs } from "../types";
import type { CredentialRefInput } from "./rpc";

export type RegisterWithPasswordInput = {
  email: string;
  password: string;
};

export type RegisterWithPasswordOutput = {
  userId: string;
};

function emailAlreadyRegistered(cause?: unknown): ConflictError {
  return new ConflictError(
    "EMAIL_ALREADY_REGISTERED",
    "That email address is already registered",
    cause,
  );
}

/**
 * Registers a password account, in the four phases the saga is specified
 * as — because it spans two physical boundaries and no single transaction
 * reaches across them.
 *
 * 1. **Reservation.** The address is claimed on the Identity Directory
 *    side. **Uniqueness is decided by winning that reservation, not by a
 *    lookup first**: a check answers from a moment that has already
 *    passed, and a lookup that returned the row would also have to hand
 *    back its verifier, which only the login path may hold.
 * 2. **`initialize-account`.** The settings row, the account row, the
 *    caller binding and the `operations` row land in **one**
 *    `transactionSync` together with the schema itself — so a failure
 *    anywhere in it leaves the Durable Object at zero bytes rather than
 *    leaving an empty one nothing can find or reclaim.
 * 3. **Activation.** The reservation becomes a settled mapping.
 * 4. **The reverse index**, committed with the phase advance in one
 *    transaction. Splitting those two would leave a stable state in which
 *    the user can log in while the procedure still reads as unfinished,
 *    and the clean-up that follows a terminated saga would then be
 *    entitled to abandon a completed account.
 *
 * An already-registered address is rejected outright rather than linked to
 * the existing account, whatever its auth method — silently merging
 * identities is how account-takeover bugs start.
 *
 * The verifier is computed before any of this: key derivation is
 * deliberately slow, and it must not sit inside a transaction or occupy a
 * single-threaded Durable Object.
 *
 * **Limit: a failure between phases is not rolled back here.** The
 * intermediate state is one in which the address can be neither registered
 * nor logged in with, and taking it forward or unwinding it belongs to the
 * recovery machinery (#74). What this function guarantees is that no phase
 * commits half of itself.
 *
 * **A lost phase 3 leaves something else, and it is not that intermediate
 * state**: phase 2 has already initialized the user's Durable Object, and
 * the reservation now belongs to another procedure, so what remains is a
 * fully initialized orphan object with no mapping of its own — nothing
 * `cancelReservation` may take back, since the reservation is somebody
 * else's. Reclaiming it is the recovery machinery's `abandon-account`
 * (#74).
 */
export async function registerWithPassword({
  container,
  input,
}: ServiceArgs<RegisterWithPasswordInput>): Promise<RegisterWithPasswordOutput> {
  const now = container.clock.now();
  const userId = container.idGenerator.next();
  const credentialId = container.idGenerator.next();
  const operationId = container.idGenerator.next();
  const email = Email.create(input.email);
  const plainPassword = PlainPassword.create(input.password);

  const passwordVerifier = await container.passwordHasher.hash(plainPassword);

  const gateway = container.identityGateway;
  const callerToken = gateway.newCallerToken();
  const coordinate = await gateway.deriveEmailCoordinate(email, credentialId);
  const credential: CredentialRefInput = {
    credentialId,
    kind: "email",
    label: "",
    usableForLogin: true,
  };

  await gateway.reserveCredential({
    coordinate,
    operationId,
    candidateUserId: userId,
    callerToken,
    canonical: email,
    passwordVerifier,
    reservedUntilMs: now.getTime() + container.identityTuning.reservationTtlMs,
    // One credential, so the saga's coordinator row is this row and its
    // locator set is a single element. The set is kept as the material a
    // terminated saga's clean-up works from, and survives activation.
    coordinatorRole: { role: "coordinator", locators: [coordinate] },
  });

  await gateway.initializeAccount({
    userId,
    operationId,
    callerToken,
    credential,
    locators: [coordinate],
  });

  const activated = await gateway.activateReservation({
    coordinate,
    operationId,
    userId,
  });
  // The reservation is no longer this procedure's, so the address is
  // somebody else's — the same answer the caller would have got had the
  // reservation been lost outright.
  if (!activated) throw emailAlreadyRegistered();

  await gateway.recordCredentialLocator(userId, {
    operationId,
    credentialId,
    kind: "email",
    mapping: coordinate.mapping,
    // The version the reservation wrote. Login requires the two sides to
    // agree on it, so this is the directory side's initial value rather
    // than a number chosen here.
    credentialVersion: INITIAL_CREDENTIAL_VERSION,
    usableForLogin: true,
    label: "",
  });

  return { userId };
}

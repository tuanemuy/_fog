import { UserId } from "@repo/core/domain/identity/valueObject";
import { NotFoundError, SystemError, SystemErrorCode } from "../errors";
import type { ServiceArgs } from "../types";
import type { CurrentUserView } from "./view";

export type GetCurrentUserInput = {
  userId: string;
};

export type GetCurrentUserOutput = CurrentUserView;

/**
 * Reads the signed-in user for the settings screen.
 *
 * `userId` comes from the verified session, never from the request body.
 * A `userId` nobody registered addresses an uninitialised Durable Object,
 * and the migration gate refuses that with `SystemError(NOT_INITIALIZED)`
 * before a single row is read — so `NotFoundError` is reached only by an
 * initialised object holding no settings row, meaning the account was
 * deleted while a session outlived it, rather than an authorization
 * failure.
 *
 * Holding a session is also what keeps the empty credential set that
 * `User.reconstruct` accepts as a legitimate intermediate state out of
 * this path: only a caller with a session gets here, and a session is
 * issued only after the registration saga's phase 4.
 *
 * **Four round trips render the screen, and three of them address the
 * same object.** `readAccountState` (session verification),
 * `readUserSettings` and `findCredentialLocator` all go to the user's own
 * Durable Object; `readCanonicalForUser` goes to the Identity Directory,
 * where the address is held encrypted under a key the request Worker does
 * not hold. The first object cannot call the second — a stub factory is
 * asynchronous and cannot sit on a unit-of-work context — so the request
 * path visits them in turn. The two reads of the user's own object stay
 * separate rather than folding into one entry: the coordinate the second
 * returns must not ride on a response whose credential summary already
 * has the output DTO's shape.
 *
 * **Exactly one row is decrypted, and it is the caller's own.** The
 * directory entry is bound to the owning `userId`, and there is no batch
 * form of it anywhere: rendering a list of addresses is not a capability
 * this system has.
 */
export async function getCurrentUser({
  container,
  input,
}: ServiceArgs<GetCurrentUserInput>): Promise<GetCurrentUserOutput> {
  const userId = UserId.create(input.userId);
  const gateway = container.identityGateway;

  const settings = await gateway.readUserSettings(userId);
  if (settings === null) {
    throw new NotFoundError("USER_NOT_FOUND", `User not found: ${userId}`);
  }

  const emailCredential = settings.credentials.find(
    (credential) => credential.kind === "email",
  );
  if (emailCredential === undefined) {
    // Every registration path writes one, and nothing removes it while
    // the account lives, so its absence is drift rather than a state the
    // screen should try to render.
    throw new SystemError(
      SystemErrorCode.DataIntegrityError,
      "This account holds no email credential",
    );
  }

  // The routing material is what selects the directory bucket, and it is
  // held only by the reverse index — the credential summary deliberately
  // carries no coordinate.
  const locator = await gateway.findCredentialLocator(
    userId,
    emailCredential.credentialId,
  );
  const canonical =
    locator === null
      ? null
      : await gateway.readCanonicalForUser(userId, {
          credentialId: locator.credentialId,
          kind: locator.kind,
          mapping: locator.mapping,
        });
  if (canonical === null) {
    throw new SystemError(
      SystemErrorCode.DataIntegrityError,
      "This account's address could not be read back",
    );
  }

  return {
    userId: settings.userId,
    email: canonical,
    credentials: settings.credentials,
    trashRetentionDays: settings.trashRetentionDays,
  };
}

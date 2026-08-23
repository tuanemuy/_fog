import type { RpcEnvelope } from "@repo/core/application/delivery/types";
import { SystemError, SystemErrorCode } from "@repo/core/application/errors";
import {
  bucketLocatorOf,
  type DerivedLocator,
} from "./crypto/locatorDerivation";
import type { IdentityDirectoryDurableObject } from "./identityDirectoryDurableObject";
import { rebuildRpcError } from "./rpcErrors";
import type { UserDataDurableObject } from "./userDataDurableObject";

export type DurableObjectBindings = Readonly<{
  USER_DATA: DurableObjectNamespace<UserDataDurableObject>;
  IDENTITY_DIRECTORY: DurableObjectNamespace<IdentityDirectoryDurableObject>;
}>;

/** `dir:g{generation}:b{index}` — the Identity Directory bucket locator. */
export const DIRECTORY_LOCATOR = /^dir:g\d+:b\d+$/;

/**
 * Resolves a routing key to the Durable Object that owns it.
 *
 * **The mapping from locator shape to namespace is complete as written:**
 * a locator matching `dir:g{n}:b{m}` addresses an Identity Directory
 * bucket, and every other locator is a `userId` addressing that user's
 * User Data DO. Nothing else is a locator, so a third shape fails here
 * rather than being routed to the wrong namespace.
 *
 * **Every entry that takes a locator from outside decides the namespace
 * from its *shape* before a stub exists**, because both namespaces open a
 * Durable Object by name and an unchecked string would create one. The
 * diagnostic route and the mail consumer each match `DIRECTORY_LOCATOR`
 * against their input first; the consumer then addresses the Identity
 * Directory directly, since the one event type in the roster is owned by
 * that class. `spec/async/index.md` warns that adding a User Data DO
 * event type means deciding the treatment of its routing key at the same
 * time — this function is what such a consumer routes through.
 *
 * **`idFromName` is the only way a stub is obtained here, and
 * `idFromString` / `newUniqueId` are never used.** A DO reached through
 * either of those has `ctx.id.name === undefined`, cannot resolve its own
 * locator, and answers every entry with a `SystemError`.
 */
export function selectDurableObjectStub(
  bindings: DurableObjectBindings,
  routingKey: string,
):
  | DurableObjectStub<UserDataDurableObject>
  | DurableObjectStub<IdentityDirectoryDurableObject> {
  if (routingKey.length === 0) {
    throw new SystemError(
      SystemErrorCode.ConfigurationError,
      "Routing key is empty",
    );
  }
  if (DIRECTORY_LOCATOR.test(routingKey)) {
    return bindings.IDENTITY_DIRECTORY.get(
      bindings.IDENTITY_DIRECTORY.idFromName(routingKey),
    );
  }
  return bindings.USER_DATA.get(bindings.USER_DATA.idFromName(routingKey));
}

/**
 * Addresses one Identity Directory bucket by its locator.
 *
 * The locator is not checked here: `idFromName` opens a bucket under any
 * name it is given, and the namespace is already decided by the time this
 * is called. Callers that take the locator from outside match
 * `DIRECTORY_LOCATOR` first.
 */
export function identityDirectoryStub(
  bindings: DurableObjectBindings,
  locator: string,
): DurableObjectStub<IdentityDirectoryDurableObject> {
  return bindings.IDENTITY_DIRECTORY.get(
    bindings.IDENTITY_DIRECTORY.idFromName(locator),
  );
}

/**
 * Addresses the bucket that owns a derived locator.
 *
 * **This is where the mapping key's reach ends.** Deriving the locator
 * needs that key and happens in the request Worker; from the locator on,
 * the bucket name is a pure function of the generation and the index, so
 * nothing downstream needs the key to route.
 *
 * **The generation is part of the name.** A rotation opens a new set of
 * buckets rather than rewriting the existing ones, which is why the probe
 * order over generations is this adapter's contract and not the Durable
 * Object's — today the keyring holds one generation and the probe degenerates
 * to a single lookup.
 */
export function derivedLocatorStub(
  bindings: DurableObjectBindings,
  locator: DerivedLocator,
): DurableObjectStub<IdentityDirectoryDurableObject> {
  return identityDirectoryStub(bindings, bucketLocatorOf(locator));
}

/**
 * Addresses one user's Durable Object.
 *
 * The name **is** the `userId`, which is what makes tenant isolation
 * structural: there is no predicate that could be forgotten, because no
 * code path can obtain another user's stub without holding their id.
 */
export function userDataStub(
  bindings: DurableObjectBindings,
  userId: string,
): DurableObjectStub<UserDataDurableObject> {
  if (userId.length === 0) {
    throw new SystemError(
      SystemErrorCode.ConfigurationError,
      "User id is empty",
    );
  }
  if (DIRECTORY_LOCATOR.test(userId)) {
    throw new SystemError(
      SystemErrorCode.ConfigurationError,
      "A directory bucket locator is not a user id",
    );
  }
  return bindings.USER_DATA.get(bindings.USER_DATA.idFromName(userId));
}

/**
 * Calls a Durable Object entry and unwraps its value envelope.
 *
 * Two different failure channels converge here. Errors the DO raised come
 * back **inside** the envelope, already serialized, and are rebuilt into
 * the shared contract. Failures of the stub call itself — the DO was
 * unreachable or died — never enter the envelope at all and are
 * translated separately. Both end up as the same kind of error before
 * they reach the error-response middleware.
 */
export async function callDurableObject<T>(
  call: () => Promise<RpcEnvelope<T>>,
): Promise<T> {
  let envelope: RpcEnvelope<T>;
  try {
    envelope = await call();
  } catch (error) {
    throw new SystemError(
      SystemErrorCode.DatabaseError,
      "The Durable Object could not be reached",
      error,
    );
  }
  if (envelope.ok) return envelope.value;
  throw rebuildRpcError(envelope.error);
}

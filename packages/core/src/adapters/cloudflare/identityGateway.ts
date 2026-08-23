import { SystemError, SystemErrorCode } from "@repo/core/application/errors";
import type {
  EmailCredentialLookup,
  IdentityGateway,
} from "@repo/core/application/identity/gateway";
import type { CredentialCoordinateInput } from "@repo/core/application/identity/rpc";
import { activeKey, type MappingKeyring } from "./crypto/keyring";
import {
  type DerivedLocator,
  decodeMapping,
  deriveLocator,
  encodeMapping,
} from "./crypto/locatorDerivation";
import {
  callDurableObject,
  type DurableObjectBindings,
  derivedLocatorStub,
  userDataStub,
} from "./doStubs";
import { CALLER_TOKEN_MIN_LENGTH } from "./stores/credentialMappingStore";

/** 128 bits, hex-encoded — the width the directory side's guard requires. */
const CALLER_TOKEN_BYTES = 16;
const CALLER_TOKEN_HEX_LENGTH = CALLER_TOKEN_BYTES * 2;

function toHex(bytes: Uint8Array): string {
  let hex = "";
  for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
  return hex;
}

/**
 * The request-side half of the credential lookup contract.
 *
 * **The mapping key stops here.** Deriving where a canonical value lives
 * needs it and happens in this module; from the locator on, the bucket is a
 * pure function of the generation and the index, so nothing downstream
 * holds the key. That is also why probing generations is this adapter's
 * contract and not a Durable Object's — a rotation opens a new set of
 * buckets rather than rewriting the existing ones.
 *
 * **Limit: one active generation.** {@link MappingKeyring} is already the
 * collection a rotation needs and the probe below iterates it, but the
 * keyring the request container builds holds a single entry, so the probe
 * is one lookup and the "re-probe active after both misses" rule has
 * nothing to re-probe. The rotation machinery arrives with #67.
 *
 * Every call goes out through {@link callDurableObject}, so an error the
 * object raised comes back inside the value envelope and is rebuilt into
 * the shared contract, while a failure of the stub call itself is
 * translated separately.
 *
 * Minting the caller-binding value here and checking it in the directory
 * puts the width in two modules, so the floor is imported and checked at
 * construction rather than left to agree by coincidence. The check sits in
 * the factory, not at module scope: a throw at module scope would break the
 * Worker's boot instead of surfacing on the path that needs the value.
 */
export function createIdentityGateway(
  bindings: DurableObjectBindings,
  keyring: MappingKeyring,
): IdentityGateway {
  if (CALLER_TOKEN_HEX_LENGTH < CALLER_TOKEN_MIN_LENGTH) {
    throw new SystemError(
      SystemErrorCode.ConfigurationError,
      "Identity gateway: the minted caller token is narrower than the directory side's floor",
    );
  }

  function locatorOf(coordinate: CredentialCoordinateInput): DerivedLocator {
    const derived = decodeMapping(coordinate.kind, coordinate.mapping);
    if (derived === null) {
      // The routing material stands in for the address, so it is not named.
      throw new SystemError(
        SystemErrorCode.DataIntegrityError,
        "Credential coordinate carries unreadable routing material",
      );
    }
    return derived;
  }

  const directoryStub = (coordinate: CredentialCoordinateInput) =>
    derivedLocatorStub(bindings, locatorOf(coordinate));

  return {
    newCallerToken: () =>
      toHex(crypto.getRandomValues(new Uint8Array(CALLER_TOKEN_BYTES))),

    deriveEmailCoordinate: async (canonicalEmail, credentialId) => {
      const derived = await deriveLocator(
        activeKey(keyring),
        "email",
        canonicalEmail,
      );
      return {
        credentialId,
        kind: "email",
        mapping: encodeMapping(derived),
      };
    },

    findEmailCredentialForLogin: async (canonicalEmail) => {
      // `keyring.entries` is held in probe order, so iterating it *is*
      // probing active-first; no call site restates the order.
      for (const entry of keyring.entries) {
        const derived = await deriveLocator(entry, "email", canonicalEmail);
        const materials = await callDurableObject(() =>
          derivedLocatorStub(bindings, derived).findCredentialForLogin(
            derived.kind,
            encodeMapping(derived),
          ),
        );
        if (materials === null) continue;
        return {
          coordinate: {
            credentialId: materials.mapping.credentialId,
            kind: derived.kind,
            mapping: encodeMapping(derived),
          },
          materials,
        } satisfies EmailCredentialLookup;
      }
      return null;
    },

    reserveCredential: (input) =>
      callDurableObject(() =>
        directoryStub(input.coordinate).reserveCredential(input),
      ),

    activateReservation: async (input) => {
      const result = await callDurableObject(() =>
        directoryStub(input.coordinate).activateReservation(input),
      );
      return result.activated;
    },

    recordAttemptOutcome: (input) =>
      callDurableObject(() =>
        directoryStub(input.coordinate).recordAttemptOutcome(input),
      ),

    readCanonicalForUser: async (userId, coordinate) => {
      const result = await callDurableObject(() =>
        directoryStub(coordinate).readCanonicalForUser(
          userId,
          coordinate.credentialId,
        ),
      );
      return result === null ? null : result.canonical;
    },

    initializeAccount: (input) =>
      callDurableObject(() =>
        userDataStub(bindings, input.userId).initializeAccount(input),
      ),

    recordCredentialLocator: (userId, input) =>
      callDurableObject(() =>
        userDataStub(bindings, userId).recordCredentialLocator(input),
      ),

    findCredentialLocator: (userId, credentialId) =>
      callDurableObject(() =>
        userDataStub(bindings, userId).findCredentialLocator(credentialId),
      ),

    readUserSettings: (userId) =>
      callDurableObject(() =>
        userDataStub(bindings, userId).readUserSettings(),
      ),

    readAccountState: (userId) =>
      callDurableObject(() =>
        userDataStub(bindings, userId).readAccountState(),
      ),
  };
}

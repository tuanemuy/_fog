import type { IdentityGateway } from "@repo/core/application/identity/gateway";

/**
 * An {@link IdentityGateway} whose every entry is a tripwire.
 *
 * Written as a total implementation rather than a partial cast so that a
 * method added to the port turns the suites red here instead of leaving a
 * silently unguarded entry: a test that says "this usecase reaches no
 * Durable Object" is only as strong as the number of entries it covers.
 *
 * `overrides` supplies the entries a given suite expects to be called.
 */
export function trippingIdentityGateway(
  trip: (name: string) => never,
  overrides: Partial<IdentityGateway> = {},
): IdentityGateway {
  return {
    newCallerToken: () => trip("identityGateway.newCallerToken"),
    deriveEmailCoordinate: async () =>
      trip("identityGateway.deriveEmailCoordinate"),
    findEmailCredentialForLogin: async () =>
      trip("identityGateway.findEmailCredentialForLogin"),
    reserveCredential: async () => trip("identityGateway.reserveCredential"),
    activateReservation: async () =>
      trip("identityGateway.activateReservation"),
    recordAttemptOutcome: async () =>
      trip("identityGateway.recordAttemptOutcome"),
    readCanonicalForUser: async () =>
      trip("identityGateway.readCanonicalForUser"),
    initializeAccount: async () => trip("identityGateway.initializeAccount"),
    recordCredentialLocator: async () =>
      trip("identityGateway.recordCredentialLocator"),
    findCredentialLocator: async () =>
      trip("identityGateway.findCredentialLocator"),
    readUserSettings: async () => trip("identityGateway.readUserSettings"),
    readAccountState: async () => trip("identityGateway.readAccountState"),
    ...overrides,
  };
}

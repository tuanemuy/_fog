import type { CredentialRefInput } from "./rpc";

/**
 * One held credential, as the settings screen may see it.
 *
 * **The field list is a security boundary.** No verifier, no SSO subject,
 * no address — the address is rendered once, from the single decryption
 * the usecase performs, and never per credential.
 *
 * `usableForLogin` is here because the UI has to decide whether to offer
 * password change at all, and `kind` alone cannot answer that: an
 * SSO-only account carries an email credential too, held there to reserve
 * the address rather than to log in with.
 */
export type CredentialView = CredentialRefInput;

/**
 * Outbound DTO for the settings screen. Primitives only — branded value
 * objects widen to their primitive for free, so projection needs no cast.
 */
export type CurrentUserView = Readonly<{
  userId: string;
  email: string;
  credentials: readonly CredentialView[];
  trashRetentionDays: number;
}>;

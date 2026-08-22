import type { DomainEventBase } from "@repo/core/domain/common/event";

/**
 * The `event.type` string for the password-reset notification event.
 *
 * **This module is the single point of definition for that string.** It
 * lives in the domain layer because the draft factory that decides the
 * `type`, the `aggregateId` and the payload shape is a domain artefact
 * (`spec/domains/identity.md`); putting the constant in the application
 * layer would make the factory import application code and invert the
 * dependency direction. Adapters (the relay, the queue consumer routing)
 * import it from here, which is inward and therefore legal.
 *
 * The draft factory body itself is added to this same file by the
 * `requestPasswordReset` slice (#12) — do not open a second file for it.
 *
 * The roster of every `event.type` and `jobs.kind` lives in exactly one
 * place, `spec/async/index.md`; adding one means editing that table.
 */
export const PASSWORD_RESET_REQUESTED = "identity.passwordResetRequested";

export type MailKind = "password-reset";

/**
 * Payload of `identity.passwordResetRequested` — two fields, and that is
 * the whole of it.
 *
 * `tokenId` is an opaque value generated independently of whether a
 * deliverable address exists (a decoy is minted when it does not), so the
 * shape of the payload never discloses whether the address is registered.
 * The address, the raw reset token and the `userId` are deliberately
 * absent: they are fetched through the send-materials RPC at delivery
 * time and persisted nowhere (`spec/async/index.md`).
 */
export type PasswordResetRequestedPayload = Readonly<{
  tokenId: string;
  mailKind: MailKind;
}>;

export type PasswordResetRequestedEvent = DomainEventBase<
  typeof PASSWORD_RESET_REQUESTED,
  PasswordResetRequestedPayload
>;

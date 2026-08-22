import type { Logger } from "@repo/core/application/ports/logger";
import type { MailSender } from "@repo/core/domain/identity/ports/mailSender";

/**
 * Development `MailSender`: calls no provider and logs that a send was
 * requested.
 *
 * **It logs neither the recipient, nor the raw token, nor the reset
 * URL.** Those three exist only in the send-materials response and in the
 * request to a real provider, and are persisted nowhere — a development
 * adapter that printed them would put them in exactly the place the
 * hygiene rules keep them out of. The idempotency key is not logged
 * either: it is derived from a secret the DO holds.
 *
 * The production provider adapter belongs to the reset flow (#12).
 */
export function createConsoleMailSender(logger: Logger): MailSender {
  return {
    sendPasswordResetMail: async () => {
      logger.info("Password reset mail requested (development adapter)");
    },
  };
}

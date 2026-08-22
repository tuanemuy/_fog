import type { Email } from "../valueObject";

/**
 * Sends transactional mail through an external provider.
 *
 * One of the two asynchronous ports (with `PasswordHasher`), and that
 * list is an enumeration rather than a derived rule: a port is
 * asynchronous only when every API that could implement it is. Every mail
 * provider's is.
 *
 * **Building the URL and rendering the body belong here**, in the
 * adapter, which runs in the request Worker. The Durable Object holds
 * neither a template nor a base URL — what closes inside it is decryption
 * and HMAC derivation, not rendering; moving rendering into the DO would
 * occupy a bucket-shared object's serialization queue for the duration.
 *
 * `providerIdempotencyKey` is **handed through, not derived here**. The
 * emitting DO derives it deterministically from `event.id` with a key
 * that never leaves the DO, and returns it in the send-materials
 * response; the consumer passes exactly that value on. Delivery is
 * at-least-once, so the provider suppressing the duplicate on this key is
 * one of the two idempotency stages.
 *
 * `to` and `resetToken` reach this call and are persisted nowhere — not
 * in a log, not in a payload, not in a queue message.
 *
 * `to` is a domain value object even though the address reaches the
 * consumer as a primitive: branded types do not survive structured clone,
 * so the send-materials RPC hands back a `string` and the caller rebuilds
 * the value object — that reconstruction is the second of the two
 * validation points, not a third one.
 *
 * Only the development adapter is wired today; the production provider
 * adapter arrives with the reset flow (#12).
 */
export interface MailSender {
  sendPasswordResetMail(
    to: Email,
    resetToken: string,
    providerIdempotencyKey: string,
  ): Promise<void>;
}

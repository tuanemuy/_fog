import type { MessageBatch } from "@cloudflare/workers-types";
import {
  callDurableObject,
  identityDirectoryStub,
} from "@repo/core/adapters/cloudflare/doStubs";
import type { OutboxQueueMessage } from "@repo/core/adapters/cloudflare/queueMessage";
import type { QueueContainer } from "@repo/core/application/di/types";
import { PASSWORD_RESET_REQUESTED } from "@repo/core/domain/identity/passwordResetRequested";

/**
 * The mail consumer.
 *
 * It holds **no business judgement at all**: resolving the recipient,
 * confirming the token is alive, judging supersession and deriving the
 * idempotency key all happen in the emitting Durable Object. The consumer
 * calls the send-materials RPC, and either calls the provider or does
 * nothing — acking in both cases, because `nothing-to-send` is not a
 * failure.
 *
 * **No processed-event store.** Idempotency has two stages and neither
 * lives here: the `providerIdempotencyKey` the DO derived from `event.id`
 * and hands back in the response, and the RPC's own re-check that the
 * token is still live and unsuperseded. Delivery is at-least-once with no
 * ordering guarantee, so the same message may arrive twice and two
 * messages may arrive out of the order they were emitted in.
 *
 * A failure is caught and turned into a queue retry, never into an
 * unhandled rejection out of `queue()`. Past the retries the message goes
 * to the DLQ — failures on the far side of the queue are not the emitting
 * DO's concern, and no ack is written back to it.
 *
 * Logs carry `event.id` and `type` and nothing more. The message as a
 * whole is never logged: it carries `owner_token`, which is a reusable
 * secret.
 */
export async function handleEventsBatch(
  batch: MessageBatch<OutboxQueueMessage>,
  deps: QueueContainer,
): Promise<void> {
  for (const message of batch.messages) {
    const { eventId, type, routingKey, ownerToken } = message.body;
    try {
      if (type !== PASSWORD_RESET_REQUESTED) {
        // The roster in `spec/async/index.md` has exactly one event type
        // and one consumer. An unknown type means this build is older
        // than the emitter; acking is right because retrying would never
        // make this build understand it, and the DLQ is for consumer
        // failures rather than for messages nobody subscribes to.
        deps.logger.warn("No consumer for queue message type", {
          eventId,
          type,
        });
        message.ack();
        continue;
      }

      const stub = identityDirectoryStub(deps.bindings, routingKey);
      const materials = await callDurableObject(() =>
        stub.getResetMailMaterials(eventId, ownerToken),
      );

      if (materials.kind === "send") {
        await deps.mailSender.sendPasswordResetMail(
          materials.to,
          materials.resetToken,
          // Passed straight through: the consumer holds no derivation key
          // and derives nothing itself.
          materials.providerIdempotencyKey,
        );
      }
      message.ack();
    } catch (error) {
      deps.logger.error("Mail consumer failed", {
        eventId,
        type,
        cause: error,
      });
      message.retry();
    }
  }
}

/**
 * The DLQ handler: records that a message exhausted its retries, and acks.
 *
 * **Nothing is forwarded.** DLQ messages are never sent to an external
 * monitoring or log-aggregation sink — that prohibition is the price of
 * carrying `owner_token` on the message at all, and lifting it would mean
 * amending the hygiene rules themselves.
 *
 * **`attempts` is logged, and that is deliberate.** The allow-list
 * ("`event.id` and `type` are the most a log may carry") governs the
 * *items of the queue message*; `attempts` is delivery metadata supplied
 * by `MessageBatch` and is not an item of the message body, so it falls
 * outside that rule's scope. The message as a whole is still never
 * logged, and `owner_token` never is.
 */
export function handleDlqBatch(
  batch: MessageBatch<OutboxQueueMessage>,
  deps: QueueContainer,
): void {
  for (const message of batch.messages) {
    deps.logger.error("Queue message reached the dead-letter queue", {
      eventId: message.body.eventId,
      type: message.body.type,
      attempts: message.attempts,
    });
    message.ack();
  }
}

import type { MessageBatch } from "@cloudflare/workers-types";
import {
  callDurableObject,
  DIRECTORY_LOCATOR,
  identityDirectoryStub,
} from "@repo/core/adapters/cloudflare/doStubs";
import type { OutboxQueueMessage } from "@repo/core/adapters/cloudflare/queueMessage";
import type { QueueContainer } from "@repo/core/application/di/serverCloudflare";
import { PASSWORD_RESET_REQUESTED } from "@repo/core/domain/identity/passwordResetRequested";
import { Email } from "@repo/core/domain/identity/valueObject";
import { isCodedError } from "@repo/core/lib/error";

/**
 * What a log may carry about a caught failure.
 *
 * The thrown value never reaches a log: a provider error's message can
 * quote the request that produced it — the recipient and the raw token —
 * and both are forbidden in a log by the hygiene rules in
 * `spec/async/index.md`. A `CodedError`'s `code` is one of our own
 * constants, so it carries nothing from the call it describes; anything
 * else collapses to `null`.
 */
function loggableCause(error: unknown): string | null {
  return isCodedError(error) ? error.code : null;
}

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
 * **A type no consumer subscribes to is retried too.** Deploys run state
 * Worker first, so the emitter can be ahead of this build and publish a
 * type this build cannot route; retrying puts that message in the DLQ,
 * where the two operator paths `spec/async/index.md` declares can still
 * reach it. Acking would discard it against an at-least-once contract.
 *
 * **The routing key is a message body, so its shape is checked here
 * before a stub exists.** The Queue is a transport boundary and the
 * Identity Directory opens a bucket under whatever name `idFromName` is
 * given, initialising it: an unchecked routing key that is not a bucket
 * locator would create a bucket of that name with a v1 schema. A routing
 * key that does not address a bucket therefore takes the same disposition
 * as a type this build cannot route.
 *
 * **An address the domain rejects is a processing failure like any
 * other.** The recipient arrives as a primitive and the value object is
 * rebuilt at that point, so a rebuild that throws lands in the catch
 * below: the queue's retry, bounded by `max_retries`, and then the DLQ.
 * The retries cannot make a stored address valid, but the DLQ is the
 * disposition `spec/async/index.md` gives a consumer failure, and it is
 * the only place an operator can see that the reset never went out;
 * acking would discard it silently.
 *
 * Logs carry `event.id`, `type` and the projection above, and nothing
 * more. The message as a whole is never logged: it carries `owner_token`,
 * which is a reusable secret.
 */
export async function handleEventsBatch(
  batch: MessageBatch<OutboxQueueMessage>,
  deps: QueueContainer,
): Promise<void> {
  for (const message of batch.messages) {
    const { eventId, type, routingKey, ownerToken } = message.body;
    try {
      if (type !== PASSWORD_RESET_REQUESTED) {
        deps.logger.warn("No consumer for queue message type", {
          eventId,
          type,
        });
        message.retry();
        continue;
      }

      if (!DIRECTORY_LOCATOR.test(routingKey)) {
        deps.logger.warn("Queue message routing key addresses no bucket", {
          eventId,
          type,
        });
        message.retry();
        continue;
      }

      const stub = identityDirectoryStub(deps.bindings, routingKey);
      const materials = await callDurableObject(() =>
        stub.getResetMailMaterials(eventId, ownerToken),
      );

      if (materials.kind === "send") {
        await deps.mailSender.sendPasswordResetMail(
          // The address crosses the RPC boundary as a primitive because a
          // branded type does not survive structured clone, so the value
          // object is rebuilt here.
          Email.create(materials.to),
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
        cause: loggableCause(error),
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
 * carrying `owner_token` on the message at all.
 *
 * `attempts` is delivery metadata supplied by `MessageBatch` rather than
 * an item of the message body, so it sits outside the body's allow-list.
 * The body as a whole is still never logged.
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

const DLQ_QUEUE_SUFFIX = "-dlq";

/**
 * Routes one batch to the handler that owns its queue.
 *
 * The routing lives here rather than in the Worker entry so it can be
 * driven by a test: the entry module pulls in the TanStack Start server
 * entry, whose virtual modules do not resolve outside the app's own vite
 * pipeline.
 *
 * Limit: the DLQ is recognised by the suffix its name is minted with
 * (`${prefix}-events-dlq`). That this constant and the deployed queue
 * name agree is a naming convention held in the wrangler config and in
 * the Pulumi resources, and nothing in this module can check it.
 */
export async function handleQueueBatch(
  batch: MessageBatch<OutboxQueueMessage>,
  deps: QueueContainer,
): Promise<void> {
  if (batch.queue.endsWith(DLQ_QUEUE_SUFFIX)) {
    handleDlqBatch(batch, deps);
    return;
  }
  await handleEventsBatch(batch, deps);
}

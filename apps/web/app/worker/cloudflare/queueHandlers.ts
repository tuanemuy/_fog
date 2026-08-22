import type { MessageBatch } from "@cloudflare/workers-types";
import {
  callDurableObject,
  DIRECTORY_LOCATOR,
  identityDirectoryStub,
} from "@repo/core/adapters/cloudflare/doStubs";
import type { OutboxQueueMessage } from "@repo/core/adapters/cloudflare/queueMessage";
import type { QueueContainer } from "@repo/core/application/di/serverCloudflare";
import type { Logger } from "@repo/core/application/ports/logger";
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
export function loggableCause(error: unknown): string | null {
  return isCodedError(error) ? error.code : null;
}

/**
 * The two items a log may carry about a queue message, read defensively.
 *
 * `spec/async/index.md` allows `event.id` and `type` and nothing else, and
 * this is the only place either is projected for a log. It is total: the
 * bodies it runs for are the ones a handler could not destructure, so a
 * body that is not an object — or that carries neither item as a string —
 * yields `null` rather than throwing a second time.
 */
function loggableIdentity(body: unknown): {
  eventId: string | null;
  type: string | null;
} {
  const record: Record<string, unknown> =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>)
      : {};
  return {
    eventId: typeof record.eventId === "string" ? record.eventId : null,
    type: typeof record.type === "string" ? record.type : null,
  };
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
 * **The body is read inside the per-message boundary.** Isolation is per
 * message, not per message whose body could be destructured: a body that
 * is not the shape this signature promises fails like any other
 * processing failure, and the messages after it still get their own
 * disposition.
 *
 * Logs carry `event.id`, `type` and the projection above, and nothing
 * more. The message as a whole is never logged: it carries `owner_token`,
 * which is a reusable secret.
 *
 * Limit: `ack()` / `retry()` themselves are assumed not to throw. They are
 * the runtime's own handles on the message, and there is no disposition
 * left to fall back to if they fail.
 */
export async function handleEventsBatch(
  batch: MessageBatch<OutboxQueueMessage>,
  deps: QueueContainer,
): Promise<void> {
  for (const message of batch.messages) {
    try {
      const { eventId, type, routingKey, ownerToken } = message.body;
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
      try {
        const { eventId, type } = loggableIdentity(message.body);
        deps.logger.error("Mail consumer failed", {
          eventId,
          type,
          cause: loggableCause(error),
        });
      } catch {
        // Best effort by design: what this boundary owes `queue()` is the
        // disposition below, so a log that cannot be written must not
        // become a second failure that escapes it.
      }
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
 * The log carries `event.id` and `type` and nothing else, which is the
 * whole of what `spec/async/index.md` allows about a queue message.
 *
 * **A failure here acks, and logs whatever could still be read.** This is
 * the terminal sink: the DLQ consumer has no dead-letter queue of its own,
 * so a retry is one redelivery followed by permanent discard and changes
 * nothing except how much an operator is left with. The handler's contract
 * is to record and stop, so the record is best effort — even a log that
 * throws ends in an ack, because the one thing that must not happen is a
 * throw escaping `queue()`.
 *
 * Limit: `ack()` itself is assumed not to throw; it is the runtime's own
 * handle on the message and there is no disposition left below it.
 */
export function handleDlqBatch(
  batch: MessageBatch<OutboxQueueMessage>,
  deps: QueueContainer,
): void {
  for (const message of batch.messages) {
    try {
      const { eventId, type } = loggableIdentity(message.body);
      deps.logger.error("Queue message reached the dead-letter queue", {
        eventId,
        type,
      });
    } catch {
      // The ack below is the disposition this handler owes `queue()`, and
      // it must survive a message nothing could be read from.
    }
    message.ack();
  }
}

const DLQ_QUEUE_SUFFIX = "-dlq";

/**
 * Whether a batch arrived on the dead-letter queue.
 *
 * Limit: the DLQ is recognised by the suffix its name is minted with
 * (`${prefix}-events-dlq`). That this constant and the deployed queue
 * name agree is a naming convention held in the wrangler config and in
 * the Pulumi resources, and nothing in this module can check it.
 */
function isDlqBatch(batch: MessageBatch<OutboxQueueMessage>): boolean {
  return batch.queue.endsWith(DLQ_QUEUE_SUFFIX);
}

/**
 * Routes one batch to the handler that owns its queue.
 *
 * The routing lives here rather than in the Worker entry so it can be
 * driven by a test: the entry module pulls in the TanStack Start server
 * entry, whose virtual modules do not resolve outside the app's own vite
 * pipeline.
 */
export async function handleQueueBatch(
  batch: MessageBatch<OutboxQueueMessage>,
  deps: QueueContainer,
): Promise<void> {
  if (isDlqBatch(batch)) {
    handleDlqBatch(batch, deps);
    return;
  }
  await handleEventsBatch(batch, deps);
}

/**
 * Builds the container and runs one batch, holding the batch-wide
 * boundary that `queue()` needs.
 *
 * **Building the container is inside that boundary.** It runs the
 * delivery-tuning validation, which throws on a configuration the
 * declared values cannot satisfy, and there is no container to log
 * through at that point — hence the injected fallback logger.
 *
 * **The fallback disposition follows the batch's queue, the same way the
 * routing above does.** A batch-wide retry on the events queue is bounded
 * by `max_retries` and ends in the DLQ, so nothing is lost. The DLQ has no
 * dead-letter queue of its own, so a retry there is one redelivery
 * followed by permanent discard: a deterministic failure such as an
 * unsatisfiable tuning would discard every dead-lettered message for as
 * long as the configuration stands. The DLQ batch is therefore acked, on
 * the same terms as the handler's own contract to record and stop.
 *
 * **An acked dead-letter batch records what it is discarding.** That ack
 * is permanent and this is the terminal sink, so it is the last moment
 * anything about those messages can be written down: the identities
 * {@link handleDlqBatch} would have logged are logged here instead, one
 * message at a time and within the same allow-list — `event.id` and
 * `type` and nothing else. Each body is read under its own guard, because
 * the failure that left the batch without a container can leave a body
 * unreadable too, and one message nothing can be read from must not cost
 * the records of the rest. The batch-wide cause follows the identities, so
 * a logger that starts throwing loses the summary rather than the only
 * trace of what was lost.
 *
 * The logs come after the disposition and are guarded on their own,
 * because a throw escaping `queue()` is the one thing this boundary exists
 * to prevent.
 *
 * Limit: `ackAll()` / `retryAll()` themselves are assumed not to throw;
 * they are the runtime's own handles on the batch and there is no
 * disposition left below them.
 */
export async function runQueueBatch(
  batch: MessageBatch<OutboxQueueMessage>,
  createContainer: () => QueueContainer,
  fallbackLogger: Logger,
): Promise<void> {
  try {
    await handleQueueBatch(batch, createContainer());
  } catch (error) {
    const discarding = isDlqBatch(batch);
    if (discarding) batch.ackAll();
    else batch.retryAll();
    try {
      if (discarding) {
        for (const message of batch.messages) {
          try {
            const { eventId, type } = loggableIdentity(message.body);
            fallbackLogger.error("Dead-letter message discarded unhandled", {
              eventId,
              type,
            });
          } catch {
            // Per message, so a body nothing can be read from costs its own
            // record and not the records of the messages after it.
          }
        }
      }
      fallbackLogger.error("Queue batch could not be handled", {
        cause: loggableCause(error),
      });
    } catch {
      // Best effort by design, as in the per-message boundaries above.
    }
  }
}

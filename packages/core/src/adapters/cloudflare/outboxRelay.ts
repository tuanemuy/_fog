import {
  backoffDelayMs,
  type DeliveryTuning,
} from "@repo/core/application/delivery/tuning";
import type { Logger } from "@repo/core/application/ports/logger";
import type { OutboxQueueMessage } from "./queueMessage";
import {
  claimRows,
  finalizeRow,
  OUTBOX_TABLE,
  releaseWithBackoff,
} from "./rowRunner";

export type OutboxRow = Readonly<{
  id: string;
  type: string;
  payload: string;
  aggregate_id: string;
  occurred_at: number;
  created_at: number;
  attempt: number;
  next_run_at: number | null;
  status: string;
  lease_until: number | null;
  owner_token: string | null;
  terminal_reason: string | null;
  completed_at: number | null;
}>;

/** The one Queue capability the relay needs. */
export type EventsQueue = Readonly<{
  send(message: OutboxQueueMessage): Promise<unknown>;
}>;

export type RelayPassOptions = Readonly<{
  storage: DurableObjectStorage;
  queue: EventsQueue;
  /** `_meta.self_locator` — the emitting DO's own locator. */
  routingKey: string;
  tuning: DeliveryTuning;
  now: number;
  logger: Logger;
}>;

/**
 * One relay pass: claim, publish, finalize — three phases, with **only**
 * the publish outside a transaction.
 *
 * The Alarm is the relay's trigger, not a substitute for the Outbox: no
 * external I/O may happen inside a transaction, and `transactionSync`
 * cannot call `fetch` at all, so claiming in one transaction, publishing
 * outside it and finalizing in a second is the only available shape. The
 * gap between phases 2 and 3 is exactly where at-least-once comes from —
 * a DO reset there leaves the row to be re-claimed once its lease expires
 * and published again.
 *
 * **Phase 2 publishes row by row with `send()`; `sendBatch` is not used.**
 * `sendBatch` is all-or-nothing, so one message that trips a limit fails
 * the whole batch and advances `attempt` on every row claimed in that
 * wake-up — which makes the per-row failure isolation the spec requires
 * ("backoff is per row, and one failure does not stop the other
 * deliveries of the same wake-up") structurally unreachable.
 * Sub-batching only shrinks the blast radius without removing it. The
 * relay's count limit already bounds the pass, so N round trips are
 * accepted.
 *
 * **No dedicated terminal branch exists for the per-message size limit**
 * (128,000 bytes). What would be measured is the serialized size of the
 * assembled message, not the length of the row's `payload` — and
 * `outbox_events.payload` is held inside 100 KB per statement and 2 MB
 * per row, with `enqueueEvent` as its only write path, so no row produced
 * by the normal path can assemble a message that reaches the ceiling.
 * Were one to, the `send()` failure is absorbed by per-row backoff and,
 * past the attempt limit, by `quarantined` — the one transition into
 * quarantine the spec declares. Adding a terminal transition that does
 * not advance `attempt` would put a state in the implementation that the
 * spec's state machine does not have.
 *
 * Per row, failures are caught: one row that cannot be published must not
 * stop the other deliveries and must not escape `alarm()`.
 */
export async function runRelayPass(options: RelayPassOptions): Promise<void> {
  const { storage, queue, tuning, now, logger } = options;

  const claimed = claimRows<OutboxRow>(storage, OUTBOX_TABLE, {
    now,
    limit: tuning.relayMaxRowsPerPass,
    leaseMs: tuning.relayLeaseMs,
  });

  for (const { row, ownerToken } of claimed) {
    try {
      // Five items, taken from the row as they stand. The message is not
      // a copy of the row: `aggregate_id` and the bookkeeping columns
      // stay behind. `routingKey` is the one item the relay pushes at
      // publish time — it is on neither the row nor the domain payload.
      await queue.send({
        eventId: row.id,
        type: row.type,
        payload: JSON.parse(row.payload) as unknown,
        routingKey: options.routingKey,
        ownerToken,
      });
      storage.transactionSync(() => {
        finalizeRow(
          storage.sql,
          OUTBOX_TABLE,
          row.id,
          ownerToken,
          "completed",
          now,
          null,
        );
      });
    } catch (error) {
      // The allow-list for logs is `event.id` and `type`. The message as
      // a whole never goes to a log, and `owner_token` never does.
      logger.error("Outbox publish failed", {
        eventId: row.id,
        type: row.type,
        cause: error,
      });
      try {
        storage.transactionSync(() => {
          applyPublishFailure(storage, row, ownerToken, error, now, tuning);
        });
      } catch (bookkeepingError) {
        logger.error("Failed to record outbox publish failure", {
          eventId: row.id,
          type: row.type,
          cause: bookkeepingError,
        });
      }
    }
  }
}

function applyPublishFailure(
  storage: DurableObjectStorage,
  row: OutboxRow,
  ownerToken: string,
  error: unknown,
  now: number,
  tuning: DeliveryTuning,
): void {
  const nextAttempt = row.attempt + 1;
  if (nextAttempt < tuning.relayMaxAttempts) {
    releaseWithBackoff(
      storage.sql,
      OUTBOX_TABLE,
      row.id,
      ownerToken,
      nextAttempt,
      now +
        backoffDelayMs(
          nextAttempt,
          tuning.relayBackoffBaseMs,
          tuning.relayBackoffMaxDelayMs,
        ),
    );
    return;
  }
  finalizeRow(
    storage.sql,
    OUTBOX_TABLE,
    row.id,
    ownerToken,
    "failed",
    now,
    // Operators read this column, so it carries neither PII nor a
    // reusable secret — the error's message and nothing else.
    error instanceof Error ? error.message : "Publish failed",
  );
}

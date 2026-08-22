import {
  createExecutionContext,
  createMessageBatch,
  env,
  getQueueResult,
} from "cloudflare:test";
import type { OutboxQueueMessage } from "@repo/core/adapters/cloudflare/queueMessage";
import { createDeliveryTuning } from "@repo/core/application/delivery/tuning";
import type { QueueContainer } from "@repo/core/application/di/types";
import type { Logger, LogMeta } from "@repo/core/application/ports/logger";
import { PASSWORD_RESET_REQUESTED } from "@repo/core/domain/identity/passwordResetRequested";
import type { MailSender } from "@repo/core/domain/identity/ports/mailSender";
import { describe, expect, it } from "vitest";
import { handleDlqBatch, handleEventsBatch } from "../queueHandlers";

const EVENTS_QUEUE = "tanstack-start-template-events";
const DLQ_QUEUE = "tanstack-start-template-events-dlq";
const OWNER_TOKEN = "b".repeat(32);
const BUCKET = "dir:g1:b3";

type LogEntry = Readonly<{ message: string; meta: LogMeta }>;

function recordingLogger(): Logger & { entries: LogEntry[] } {
  const entries: LogEntry[] = [];
  const push = (message: string, meta?: LogMeta) =>
    entries.push({ message, meta: meta ?? {} });
  return { entries, info: push, warn: push, error: push };
}

function mailSender(): MailSender & { calls: unknown[][] } {
  const calls: unknown[][] = [];
  return {
    calls,
    sendPasswordResetMail: async (to, token, key) => {
      calls.push([to, token, key]);
    },
  };
}

function container(overrides: Partial<QueueContainer> = {}): QueueContainer {
  return {
    clock: { now: () => new Date() },
    idGenerator: { next: () => "id", validate: () => true },
    logger: recordingLogger(),
    tuning: createDeliveryTuning(),
    bindings: {
      USER_DATA: env.USER_DATA,
      IDENTITY_DIRECTORY: env.IDENTITY_DIRECTORY,
    },
    mailSender: mailSender(),
    ...overrides,
  };
}

const message = (
  overrides: Partial<OutboxQueueMessage> = {},
): OutboxQueueMessage => ({
  eventId: "event-1",
  type: PASSWORD_RESET_REQUESTED,
  payload: { tokenId: "t", mailKind: "password-reset" },
  routingKey: BUCKET,
  ownerToken: OWNER_TOKEN,
  ...overrides,
});

describe("mail consumer", () => {
  // The bucket answers `nothing-to-send` because #51 has no material
  // source; the consumer's contract is to ack either way, since
  // `nothing-to-send` is not a failure.
  it("acks a message the bucket answers `nothing-to-send` for, without calling the provider", async () => {
    const deps = container();
    const batch = createMessageBatch<OutboxQueueMessage>(EVENTS_QUEUE, [
      { id: "m1", timestamp: new Date(), attempts: 1, body: message() },
    ]);

    await handleEventsBatch(batch, deps);

    const result = await getQueueResult(batch, createExecutionContext());
    expect(result.outcome).toBe("ok");
    expect(result.retryMessages).toEqual([]);
    expect(
      (deps.mailSender as unknown as { calls: unknown[][] }).calls,
    ).toEqual([]);
  });

  // A failure is caught and turned into a queue retry, never into an
  // unhandled rejection out of `queue()`. Past the retries the message
  // reaches the DLQ, and no ack is ever written back to the emitting DO.
  it("retries when the round trip into the Durable Object fails", async () => {
    const deps = container({
      bindings: {
        USER_DATA: env.USER_DATA,
        IDENTITY_DIRECTORY: {
          idFromName: () => {
            throw new Error("namespace unavailable");
          },
        } as unknown as QueueContainer["bindings"]["IDENTITY_DIRECTORY"],
      },
    });
    const batch = createMessageBatch<OutboxQueueMessage>(EVENTS_QUEUE, [
      { id: "m1", timestamp: new Date(), attempts: 1, body: message() },
    ]);

    await expect(handleEventsBatch(batch, deps)).resolves.toBeUndefined();

    const result = await getQueueResult(batch, createExecutionContext());
    expect(result.retryMessages).toEqual([{ msgId: "m1" }]);
  });

  it("acks a type no consumer subscribes to instead of retrying it forever", async () => {
    const deps = container();
    const batch = createMessageBatch<OutboxQueueMessage>(EVENTS_QUEUE, [
      {
        id: "m1",
        timestamp: new Date(),
        attempts: 1,
        body: message({ type: "unknown" }),
      },
    ]);

    await handleEventsBatch(batch, deps);

    expect(
      (await getQueueResult(batch, createExecutionContext())).retryMessages,
    ).toEqual([]);
  });

  // The allow-list is `event.id` and `type`. The message as a whole never
  // goes to a log, because it carries `owner_token` — a reusable secret.
  it("never logs the owner token", async () => {
    const logger = recordingLogger();
    const deps = container({
      logger,
      bindings: {
        USER_DATA: env.USER_DATA,
        IDENTITY_DIRECTORY: {
          idFromName: () => {
            throw new Error("namespace unavailable");
          },
        } as unknown as QueueContainer["bindings"]["IDENTITY_DIRECTORY"],
      },
    });
    const batch = createMessageBatch<OutboxQueueMessage>(EVENTS_QUEUE, [
      { id: "m1", timestamp: new Date(), attempts: 1, body: message() },
    ]);

    await handleEventsBatch(batch, deps);

    expect(logger.entries.length).toBeGreaterThan(0);
    for (const entry of logger.entries) {
      expect(Object.keys(entry.meta).sort()).toEqual([
        "cause",
        "eventId",
        "type",
      ]);
      expect(JSON.stringify(entry.meta.cause)).not.toContain(OWNER_TOKEN);
    }
  });
});

describe("DLQ handler", () => {
  it("records the event id, type and attempt count, then acks", async () => {
    const logger = recordingLogger();
    const deps = container({ logger });
    const batch = createMessageBatch<OutboxQueueMessage>(DLQ_QUEUE, [
      { id: "m1", timestamp: new Date(), attempts: 1, body: message() },
    ]);

    handleDlqBatch(batch, deps);

    expect(
      (await getQueueResult(batch, createExecutionContext())).retryMessages,
    ).toEqual([]);
    const entry = logger.entries[0];
    // `attempts` is delivery metadata on the batch, not an item of the
    // message body, so it falls outside the message allow-list. The body
    // itself is still never logged.
    expect(Object.keys(entry?.meta ?? {}).sort()).toEqual([
      "attempts",
      "eventId",
      "type",
    ]);
    expect(JSON.stringify(entry?.meta)).not.toContain(OWNER_TOKEN);
  });

  // Forwarding a DLQ message to an external monitoring or log-aggregation
  // sink is prohibited outright — that is the price of carrying
  // `owner_token` on the message at all.
  it("forwards nothing", () => {
    const source = handleDlqBatch.toString();
    expect(source).not.toMatch(/fetch\s*\(/);
  });
});

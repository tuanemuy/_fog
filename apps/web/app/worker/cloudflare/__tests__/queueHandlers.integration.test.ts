import {
  createExecutionContext,
  createMessageBatch,
  env,
  getQueueResult,
} from "cloudflare:test";
import type { OutboxQueueMessage } from "@repo/core/adapters/cloudflare/queueMessage";
import { createDeliveryTuning } from "@repo/core/application/delivery/tuning";
import type { SendMailMaterials } from "@repo/core/application/delivery/types";
import type { QueueContainer } from "@repo/core/application/di/serverCloudflare";
import { SystemErrorCode } from "@repo/core/application/errors";
import type { Logger, LogMeta } from "@repo/core/application/ports/logger";
import { PASSWORD_RESET_REQUESTED } from "@repo/core/domain/identity/passwordResetRequested";
import type { MailSender } from "@repo/core/domain/identity/ports/mailSender";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  handleDlqBatch,
  handleEventsBatch,
  handleQueueBatch,
  runQueueBatch,
} from "../queueHandlers";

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

type DirectoryBinding = QueueContainer["bindings"]["IDENTITY_DIRECTORY"];

/**
 * A directory namespace whose stub answers the send-materials RPC with a
 * fixed envelope. It stands in for the Durable Object so that what this
 * suite measures is the consumer's own hand-off — the three items of the
 * response reaching `sendPasswordResetMail` in that order.
 */
function directoryAnswering(materials: SendMailMaterials): DirectoryBinding {
  return {
    idFromName: (name: string) => name,
    get: () => ({
      getResetMailMaterials: async () => ({ ok: true, value: materials }),
    }),
  } as unknown as DirectoryBinding;
}

/**
 * A directory namespace that records every name it is asked to address.
 *
 * `idFromName` is where a bucket comes into existence, so an empty record
 * is the observation that no Durable Object was opened.
 */
function recordingDirectory(): DirectoryBinding & { names: string[] } {
  const names: string[] = [];
  return {
    names,
    idFromName: (name: string) => {
      names.push(name);
      return name;
    },
    get: () => ({
      getResetMailMaterials: async () => ({
        ok: true,
        value: { kind: "nothing-to-send" },
      }),
    }),
  } as unknown as DirectoryBinding & { names: string[] };
}

function unreachableDirectory(): DirectoryBinding {
  return {
    idFromName: () => {
      throw new Error("namespace unavailable");
    },
  } as unknown as DirectoryBinding;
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

const calls = (deps: QueueContainer): unknown[][] =>
  (deps.mailSender as unknown as { calls: unknown[][] }).calls;

const entries = (deps: QueueContainer): LogEntry[] =>
  (deps.logger as unknown as { entries: LogEntry[] }).entries;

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

const batchOfMany = (queue: string, bodies: readonly OutboxQueueMessage[]) =>
  createMessageBatch<OutboxQueueMessage>(
    queue,
    bodies.map((body, index) => ({
      id: `m${index + 1}`,
      timestamp: new Date(),
      attempts: 1,
      body,
    })),
  );

const batchOf = (queue: string, body: OutboxQueueMessage) =>
  batchOfMany(queue, [body]);

// A body the message's own type says cannot occur. The relay is the only
// publisher and always sends the five items, so this stands for the shape
// the boundary is declared to hold against rather than a reachable input.
const unreadableBody = null as unknown as OutboxQueueMessage;

function throwingLogger(): Logger {
  const fail = (): never => {
    throw new Error("logger unavailable");
  };
  return { info: fail, warn: fail, error: fail };
}

/**
 * A logger whose first `error` call fails and whose later ones record.
 *
 * A body that throws on access cannot be built — `createMessageBatch`
 * reads it while constructing the batch — so a record that fails for one
 * message and not the others is what stands in for it here.
 */
function loggerFailingOnce(): Logger & { entries: LogEntry[] } {
  const base = recordingLogger();
  let failed = false;
  return {
    ...base,
    error: (message: string, meta?: LogMeta) => {
      if (failed) return base.error(message, meta);
      failed = true;
      throw new Error("logger unavailable");
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("mail consumer", () => {
  // The bucket answers `nothing-to-send` because there is no material
  // source yet; the consumer's contract is to ack either way, since
  // `nothing-to-send` is not a failure.
  it("acks a message the bucket answers `nothing-to-send` for, without calling the provider", async () => {
    const deps = container();
    const batch = batchOf(EVENTS_QUEUE, message());

    await handleEventsBatch(batch, deps);

    const result = await getQueueResult(batch, createExecutionContext());
    expect(result.outcome).toBe("ok");
    expect(result.retryMessages).toEqual([]);
    expect(calls(deps)).toEqual([]);
  });

  // The consumer derives no idempotency key and holds no derivation key:
  // the three items of the `send` response are handed to the provider as
  // they arrived, in that order.
  it("passes the recipient, the raw token and the derived key from the `send` response to the provider", async () => {
    const materials = {
      kind: "send",
      to: "someone@example.com",
      resetToken: "raw-reset-token",
      providerIdempotencyKey: "derived-key",
    } as const satisfies SendMailMaterials;
    const deps = container({
      bindings: {
        USER_DATA: env.USER_DATA,
        IDENTITY_DIRECTORY: directoryAnswering(materials),
      },
    });
    const batch = batchOf(EVENTS_QUEUE, message());

    await handleEventsBatch(batch, deps);

    expect(calls(deps)).toEqual([
      [materials.to, materials.resetToken, materials.providerIdempotencyKey],
    ]);
    expect(
      (await getQueueResult(batch, createExecutionContext())).retryMessages,
    ).toEqual([]);
  });

  // The recipient crosses the RPC boundary as a primitive and is rebuilt
  // as a value object here, so an address the domain rejects surfaces as
  // a processing failure: retried into the DLQ rather than acked away,
  // and the address itself never reaches the log.
  it("retries a `send` response whose recipient the domain rejects, without calling the provider (TC-outboxDelivery-019)", async () => {
    const materials = {
      kind: "send",
      to: "not an address",
      resetToken: "raw-reset-token",
      providerIdempotencyKey: "derived-key",
    } as const satisfies SendMailMaterials;
    const deps = container({
      bindings: {
        USER_DATA: env.USER_DATA,
        IDENTITY_DIRECTORY: directoryAnswering(materials),
      },
    });
    const batch = batchOf(EVENTS_QUEUE, message());

    await expect(handleEventsBatch(batch, deps)).resolves.toBeUndefined();

    const result = await getQueueResult(batch, createExecutionContext());
    expect(result.retryMessages).toEqual([{ msgId: "m1" }]);
    expect(calls(deps)).toEqual([]);
    expect(JSON.stringify(entries(deps))).not.toContain(materials.to);
  });

  // A failure is caught and turned into a queue retry, never into an
  // unhandled rejection out of `queue()`. Past the retries the message
  // reaches the DLQ, and no ack is ever written back to the emitting DO.
  it("retries when the round trip into the Durable Object fails (TC-outboxDelivery-019 / TC-outboxDelivery-021)", async () => {
    const deps = container({
      bindings: {
        USER_DATA: env.USER_DATA,
        IDENTITY_DIRECTORY: unreachableDirectory(),
      },
    });
    const batch = batchOf(EVENTS_QUEUE, message());

    await expect(handleEventsBatch(batch, deps)).resolves.toBeUndefined();

    const result = await getQueueResult(batch, createExecutionContext());
    expect(result.retryMessages).toEqual([{ msgId: "m1" }]);
  });

  // Deploys run the state Worker first, so the emitter can publish a type
  // this build cannot route. Retrying carries it to the DLQ instead of
  // discarding it, which is the disposition every other failure here has.
  it("retries a type no consumer subscribes to so that it reaches the DLQ (TC-outboxDelivery-019)", async () => {
    const deps = container();
    const batch = batchOf(EVENTS_QUEUE, message({ type: "unknown" }));

    await handleEventsBatch(batch, deps);

    expect(
      (await getQueueResult(batch, createExecutionContext())).retryMessages,
    ).toEqual([{ msgId: "m1" }]);
    expect(calls(deps)).toEqual([]);
  });

  // A bucket is created by the act of addressing it, so a routing key
  // that is not a bucket locator must not reach the namespace at all:
  // `idFromName` on an arbitrary string would bring an Identity Directory
  // bucket of that name into existence with a v1 schema.
  it("opens no Durable Object for a routing key that is not a bucket locator", async () => {
    const directory = recordingDirectory();
    const deps = container({
      bindings: { USER_DATA: env.USER_DATA, IDENTITY_DIRECTORY: directory },
    });
    const batch = batchOf(EVENTS_QUEUE, message({ routingKey: "user-1" }));

    await handleEventsBatch(batch, deps);

    expect(directory.names).toEqual([]);
    expect(calls(deps)).toEqual([]);
    expect(
      (await getQueueResult(batch, createExecutionContext())).retryMessages,
    ).toEqual([{ msgId: "m1" }]);
    expect(entries(deps).map((entry) => entry.message)).toEqual([
      "Queue message routing key addresses no bucket",
    ]);
  });

  // The counterpart of the case above: a well-formed bucket locator is
  // the one shape that does reach the namespace.
  it("addresses the bucket the routing key names when it is a locator", async () => {
    const directory = recordingDirectory();
    const deps = container({
      bindings: { USER_DATA: env.USER_DATA, IDENTITY_DIRECTORY: directory },
    });
    const batch = batchOf(EVENTS_QUEUE, message());

    await handleEventsBatch(batch, deps);

    expect(directory.names).toEqual([BUCKET]);
    expect(
      (await getQueueResult(batch, createExecutionContext())).retryMessages,
    ).toEqual([]);
  });

  // The allow-list is `event.id`, `type` and the projected cause. The
  // caught error is never passed through, so a provider error quoting the
  // recipient or the raw token cannot reach a log through it.
  it("logs a projected cause and never the owner token (TC-outboxDelivery-022)", async () => {
    const deps = container({
      bindings: {
        USER_DATA: env.USER_DATA,
        IDENTITY_DIRECTORY: unreachableDirectory(),
      },
    });
    const batch = batchOf(EVENTS_QUEUE, message());

    await handleEventsBatch(batch, deps);

    expect(entries(deps).length).toBeGreaterThan(0);
    for (const entry of entries(deps)) {
      expect(Object.keys(entry.meta).sort()).toEqual([
        "cause",
        "eventId",
        "type",
      ]);
      expect(
        entry.meta.cause === null || typeof entry.meta.cause === "string",
      ).toBe(true);
      expect(JSON.stringify(entry.meta)).not.toContain(OWNER_TOKEN);
    }
  });

  // Isolation is per message, not per message whose body could be read:
  // the body is destructured inside the boundary, so an unreadable one
  // takes the same disposition as any other failure and the message after
  // it still gets its own.
  it("isolates a message whose body cannot be read from the rest of the batch", async () => {
    const deps = container();
    const batch = batchOfMany(EVENTS_QUEUE, [unreadableBody, message()]);

    await expect(handleEventsBatch(batch, deps)).resolves.toBeUndefined();

    const result = await getQueueResult(batch, createExecutionContext());
    expect(result.retryMessages).toEqual([{ msgId: "m1" }]);
    expect(result.explicitAcks).toEqual(["m2"]);
    const entry = entries(deps)[0];
    expect(entry?.meta.eventId).toBeNull();
    expect(entry?.meta.type).toBeNull();
  });

  // The catch is what keeps `queue()` free of unhandled rejections, so it
  // may not itself throw: a logger that fails still leaves the message
  // with a disposition.
  it("lets no throw escape when the log of a caught failure fails", async () => {
    const deps = container({
      logger: throwingLogger(),
      bindings: {
        USER_DATA: env.USER_DATA,
        IDENTITY_DIRECTORY: unreachableDirectory(),
      },
    });
    const batch = batchOf(EVENTS_QUEUE, message());

    await expect(handleEventsBatch(batch, deps)).resolves.toBeUndefined();

    expect(
      (await getQueueResult(batch, createExecutionContext())).retryMessages,
    ).toEqual([{ msgId: "m1" }]);
  });
});

describe("DLQ handler", () => {
  // The allow-list is `event.id` and `type`, which is the whole of what
  // a log may carry about a queue message.
  it("records the event id and type, then acks (TC-outboxDelivery-022)", async () => {
    const deps = container();
    const batch = batchOf(DLQ_QUEUE, message());

    handleDlqBatch(batch, deps);

    expect(
      (await getQueueResult(batch, createExecutionContext())).retryMessages,
    ).toEqual([]);
    const entry = entries(deps)[0];
    expect(Object.keys(entry?.meta ?? {}).sort()).toEqual(["eventId", "type"]);
    expect(JSON.stringify(entry?.meta)).not.toContain(OWNER_TOKEN);
  });

  // This is the terminal sink: a throw out of here becomes a batch-wide
  // retry that the DLQ consumer answers with permanent discard, taking
  // the record with it. So a message nothing can be read from is still
  // acked, and what could be read is logged as `null`.
  it("acks a message whose body cannot be read, recording what it could", async () => {
    const deps = container();
    const batch = batchOf(DLQ_QUEUE, unreadableBody);

    expect(() => handleDlqBatch(batch, deps)).not.toThrow();

    expect(
      (await getQueueResult(batch, createExecutionContext())).retryMessages,
    ).toEqual([]);
    const entry = entries(deps)[0];
    expect(entry?.meta).toEqual({ eventId: null, type: null });
  });

  // The record is best effort and the ack is not: recording is what the
  // handler is for, but letting a throw reach `queue()` is what it must
  // never do.
  it("acks even when the log itself fails", async () => {
    const deps = container({ logger: throwingLogger() });
    const batch = batchOf(DLQ_QUEUE, message());

    expect(() => handleDlqBatch(batch, deps)).not.toThrow();

    expect(
      (await getQueueResult(batch, createExecutionContext())).retryMessages,
    ).toEqual([]);
  });

  // Forwarding a DLQ message to an external monitoring or log-aggregation
  // sink is prohibited outright — that is the price of carrying
  // `owner_token` on the message at all.
  //
  // Limit: this covers the ways a message could leave the isolate from
  // inside the handler — any `fetch`, wherever in the call it is made,
  // and the one injected dependency that talks to a provider. A logger
  // implementation that forwards on its own is out of reach here, because
  // the handler is given the logger rather than choosing it.
  it("makes no outbound call: no fetch, and no provider call (TC-outboxDelivery-022)", () => {
    const fetchSpy = vi.fn(() => Promise.resolve(new Response(null)));
    vi.stubGlobal("fetch", fetchSpy);
    const deps = container();

    handleDlqBatch(batchOf(DLQ_QUEUE, message()), deps);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(calls(deps)).toEqual([]);
    expect(entries(deps).map((entry) => entry.message)).toEqual([
      "Queue message reached the dead-letter queue",
    ]);
  });
});

// The Worker entry does nothing but build the container and delegate, so
// this is the branch itself: the same body reaches a different handler
// depending only on the queue it arrived on.
describe("queue routing", () => {
  it("sends a batch from the events queue to the mail consumer", async () => {
    const deps = container();
    const batch = batchOf(EVENTS_QUEUE, message({ type: "unknown" }));

    await handleQueueBatch(batch, deps);

    expect(
      (await getQueueResult(batch, createExecutionContext())).retryMessages,
    ).toEqual([{ msgId: "m1" }]);
    expect(entries(deps).map((entry) => entry.message)).toEqual([
      "No consumer for queue message type",
    ]);
  });

  it("sends a batch from the dead-letter queue to the DLQ handler", async () => {
    const deps = container();
    const batch = batchOf(DLQ_QUEUE, message({ type: "unknown" }));

    await handleQueueBatch(batch, deps);

    expect(
      (await getQueueResult(batch, createExecutionContext())).retryMessages,
    ).toEqual([]);
    expect(entries(deps).map((entry) => entry.message)).toEqual([
      "Queue message reached the dead-letter queue",
    ]);
  });
});

// What `createQueueContainer` does inline: an unsatisfiable tuning throws
// before any container exists. The failure is deterministic, so whatever
// disposition it falls back to is the one every batch gets for as long as
// the configuration stands.
const unbuildableContainer = (): QueueContainer =>
  container({ tuning: createDeliveryTuning({ resetTokenTtlMs: 1 }) });

describe("batch-wide fallback", () => {
  // Bounded by `max_retries` and ending in the DLQ, so the messages
  // survive the configuration that produced the failure.
  it("retries an events batch when the container cannot be built", async () => {
    const logger = recordingLogger();
    const batch = batchOf(EVENTS_QUEUE, message());

    await expect(
      runQueueBatch(batch, unbuildableContainer, logger),
    ).resolves.toBeUndefined();

    const result = await getQueueResult(batch, createExecutionContext());
    expect(result.retryBatch.retry).toBe(true);
    expect(result.ackAll).toBe(false);
    expect(logger.entries.map((entry) => entry.message)).toEqual([
      "Queue batch could not be handled",
    ]);
    expect(logger.entries[0]?.meta).toEqual({
      cause: SystemErrorCode.ConfigurationError,
    });
  });

  // The DLQ has no dead-letter queue of its own, so a retry here is one
  // redelivery and then permanent discard — against a deterministic
  // failure that discards every dead-lettered message. The ack is the
  // handler's own contract, held for the batch that never reached it.
  it("acks a dead-letter batch when the container cannot be built", async () => {
    const logger = recordingLogger();
    const batch = batchOf(DLQ_QUEUE, message());

    await expect(
      runQueueBatch(batch, unbuildableContainer, logger),
    ).resolves.toBeUndefined();

    const result = await getQueueResult(batch, createExecutionContext());
    expect(result.ackAll).toBe(true);
    expect(result.retryBatch.retry).toBe(false);
    expect(JSON.stringify(logger.entries)).not.toContain(OWNER_TOKEN);
  });

  // The ack is permanent and the DLQ is the terminal sink, so this is the
  // last moment anything about those messages can be written down.
  it("records the identity of every message a dead-letter batch discards", async () => {
    const logger = recordingLogger();
    const batch = batchOfMany(DLQ_QUEUE, [
      message(),
      message({ eventId: "event-2", type: "unknown" }),
    ]);

    await runQueueBatch(batch, unbuildableContainer, logger);

    expect(logger.entries.map((entry) => entry.message)).toEqual([
      "Dead-letter message discarded unhandled",
      "Dead-letter message discarded unhandled",
      "Queue batch could not be handled",
    ]);
    expect(logger.entries[0]?.meta).toEqual({
      eventId: "event-1",
      type: PASSWORD_RESET_REQUESTED,
    });
    expect(logger.entries[1]?.meta).toEqual({
      eventId: "event-2",
      type: "unknown",
    });
    expect(Object.keys(logger.entries[0]?.meta ?? {}).sort()).toEqual([
      "eventId",
      "type",
    ]);
    expect(JSON.stringify(logger.entries)).not.toContain(OWNER_TOKEN);
  });

  // The container that could not be built is also why a body may be
  // unreadable, so the record is taken per message: the one nothing can be
  // read from yields `null`s and the ones after it still get recorded.
  it("records what it can when a discarded message cannot be read", async () => {
    const logger = recordingLogger();
    const batch = batchOfMany(DLQ_QUEUE, [unreadableBody, message()]);

    await expect(
      runQueueBatch(batch, unbuildableContainer, logger),
    ).resolves.toBeUndefined();

    expect((await getQueueResult(batch, createExecutionContext())).ackAll).toBe(
      true,
    );
    expect(logger.entries[0]?.meta).toEqual({ eventId: null, type: null });
    expect(logger.entries[1]?.meta).toEqual({
      eventId: "event-1",
      type: PASSWORD_RESET_REQUESTED,
    });
    expect(logger.entries[2]?.message).toBe("Queue batch could not be handled");
  });

  // The guard around each record is per message, so the one that fails
  // costs its own trace and nothing else.
  it("keeps recording the rest when one message's record fails", async () => {
    const logger = loggerFailingOnce();
    const batch = batchOfMany(DLQ_QUEUE, [
      message(),
      message({ eventId: "event-2" }),
    ]);

    await expect(
      runQueueBatch(batch, unbuildableContainer, logger),
    ).resolves.toBeUndefined();

    expect((await getQueueResult(batch, createExecutionContext())).ackAll).toBe(
      true,
    );
    expect(logger.entries.map((entry) => entry.message)).toEqual([
      "Dead-letter message discarded unhandled",
      "Queue batch could not be handled",
    ]);
    expect(logger.entries[0]?.meta).toEqual({
      eventId: "event-2",
      type: PASSWORD_RESET_REQUESTED,
    });
  });

  // The identities are the trace that would otherwise be lost for good, so
  // they must survive a logger that fails — and the ack above them must
  // survive one that fails on every call.
  it("acks a dead-letter batch even when recording the identities fails", async () => {
    const batch = batchOfMany(DLQ_QUEUE, [message(), message()]);

    await expect(
      runQueueBatch(batch, unbuildableContainer, throwingLogger()),
    ).resolves.toBeUndefined();

    const result = await getQueueResult(batch, createExecutionContext());
    expect(result.ackAll).toBe(true);
    expect(result.retryBatch.retry).toBe(false);
  });

  // The same rule the per-message boundaries hold: the record is best
  // effort, the disposition is not.
  it("keeps the disposition when the fallback log itself fails", async () => {
    const batch = batchOf(EVENTS_QUEUE, message());

    await expect(
      runQueueBatch(batch, unbuildableContainer, throwingLogger()),
    ).resolves.toBeUndefined();

    expect(
      (await getQueueResult(batch, createExecutionContext())).retryBatch.retry,
    ).toBe(true);
  });
});

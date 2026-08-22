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
import type { Logger, LogMeta } from "@repo/core/application/ports/logger";
import { PASSWORD_RESET_REQUESTED } from "@repo/core/domain/identity/passwordResetRequested";
import type { MailSender } from "@repo/core/domain/identity/ports/mailSender";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  handleDlqBatch,
  handleEventsBatch,
  handleQueueBatch,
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

const batchOf = (queue: string, body: OutboxQueueMessage) =>
  createMessageBatch<OutboxQueueMessage>(queue, [
    { id: "m1", timestamp: new Date(), attempts: 1, body },
  ]);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("mail consumer", () => {
  // The bucket answers `nothing-to-send` because #51 has no material
  // source; the consumer's contract is to ack either way, since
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
  it("retries a `send` response whose recipient the domain rejects, without calling the provider", async () => {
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
  it("retries when the round trip into the Durable Object fails", async () => {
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
  it("retries a type no consumer subscribes to so that it reaches the DLQ", async () => {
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
  it("logs a projected cause and never the owner token", async () => {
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
});

describe("DLQ handler", () => {
  it("records the event id, type and attempt count, then acks", async () => {
    const deps = container();
    const batch = batchOf(DLQ_QUEUE, message());

    handleDlqBatch(batch, deps);

    expect(
      (await getQueueResult(batch, createExecutionContext())).retryMessages,
    ).toEqual([]);
    const entry = entries(deps)[0];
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
  //
  // Limit: this covers the ways a message could leave the isolate from
  // inside the handler — any `fetch`, wherever in the call it is made,
  // and the one injected dependency that talks to a provider. A logger
  // implementation that forwards on its own is out of reach here, because
  // the handler is given the logger rather than choosing it.
  it("makes no outbound call: no fetch, and no provider call", () => {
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

import { runInDurableObject } from "cloudflare:test";
import { createDeliveryTuning } from "@repo/core/application/delivery/tuning";
import { SystemError, SystemErrorCode } from "@repo/core/application/errors";
import type { Logger } from "@repo/core/application/ports/logger";
import { PASSWORD_RESET_REQUESTED } from "@repo/core/domain/identity/passwordResetRequested";
import { describe, expect, it } from "vitest";
import { type EventsQueue, runRelayPass } from "../outboxRelay";
import type { OutboxQueueMessage } from "../queueMessage";
import { initialiseBucket, nextBucket } from "./helpers";

const ROUTING_KEY = "dir:g1:b7";
const NOW = 10_000;

type LogEntry = Readonly<{ message: string; meta?: Record<string, unknown> }>;

function recordingLogger(): Logger & { entries: LogEntry[] } {
  const entries: LogEntry[] = [];
  return {
    entries,
    info: (message, meta) =>
      entries.push({ message, ...(meta ? { meta } : {}) }),
    warn: (message, meta) =>
      entries.push({ message, ...(meta ? { meta } : {}) }),
    error: (message, meta) =>
      entries.push({ message, ...(meta ? { meta } : {}) }),
  };
}

function recordingQueue(): EventsQueue & { sent: OutboxQueueMessage[] } {
  const sent: OutboxQueueMessage[] = [];
  return {
    sent,
    send: async (message) => {
      sent.push(message);
    },
  };
}

// A Queue binding's rejection carries whatever the platform wrote into
// it, and a mail provider's would carry the rejected request itself. The
// message here holds what the hygiene rule forbids persisting, so any
// assertion below fails if the message is taken instead of the code.
const SECRET_IN_MESSAGE = "to=victim@example.com token=raw-reset-token";

/** Fails for the listed event ids and succeeds for everything else. */
function partiallyFailingQueue(
  failing: ReadonlySet<string>,
): EventsQueue & { sent: OutboxQueueMessage[] } {
  const sent: OutboxQueueMessage[] = [];
  return {
    sent,
    send: async (message) => {
      if (failing.has(message.eventId)) {
        throw new SystemError(
          SystemErrorCode.ExternalApiError,
          `binding unavailable: ${SECRET_IN_MESSAGE}`,
        );
      }
      sent.push(message);
    },
  };
}

/**
 * Wraps the storage so that the nth `transactionSync` call — and only
 * that one — throws.
 *
 * Failing exactly one call is what makes the two phases distinguishable:
 * if the failure-bookkeeping write that follows a shared catch also
 * failed, the row would be left claimed for either implementation and the
 * test could not tell them apart.
 */
function storageFailingTransaction(
  storage: DurableObjectStorage,
  failingCall: number,
): DurableObjectStorage {
  let calls = 0;
  return {
    get sql() {
      return storage.sql;
    },
    transactionSync: <T>(fn: () => T): T => {
      calls += 1;
      if (calls === failingCall) throw new Error("storage unavailable");
      return storage.transactionSync(fn);
    },
  } as unknown as DurableObjectStorage;
}

function seedEvent(
  storage: DurableObjectStorage,
  id: string,
  nextRunAt: number,
  overrides: Partial<{
    status: string;
    leaseUntil: number | null;
    attempt: number;
    payload: string;
  }> = {},
): void {
  storage.sql.exec(
    `INSERT INTO outbox_events (id, type, payload, aggregate_id, occurred_at, created_at, attempt, next_run_at, status, lease_until, owner_token, terminal_reason, completed_at)
     VALUES (?, ?, ?, 'window-key', 1, 1, ?, ?, ?, ?, NULL, NULL, NULL)`,
    id,
    PASSWORD_RESET_REQUESTED,
    overrides.payload ??
      JSON.stringify({ tokenId: id, mailKind: "password-reset" }),
    overrides.attempt ?? 0,
    nextRunAt,
    overrides.status ?? "pending",
    overrides.leaseUntil ?? null,
  );
}

type Row = Readonly<{
  id: string;
  status: string;
  attempt: number;
  next_run_at: number | null;
  lease_until: number | null;
  owner_token: string | null;
  terminal_reason: string | null;
  completed_at: number | null;
}>;

function rows(storage: DurableObjectStorage): Row[] {
  return storage.sql
    .exec<Row>("SELECT * FROM outbox_events ORDER BY id")
    .toArray();
}

const tuning = createDeliveryTuning();

describe("relay phase 1 — claim", () => {
  it("claims in `next_run_at` order and marks the rows publishing (TC-outboxDelivery-004)", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, async (_instance, state) => {
      seedEvent(state.storage, "c", 3_000);
      seedEvent(state.storage, "a", 1_000);
      seedEvent(state.storage, "b", 2_000);

      const queue = recordingQueue();
      await runRelayPass({
        storage: state.storage,
        queue,
        routingKey: ROUTING_KEY,
        tuning: createDeliveryTuning({ relayMaxRowsPerPass: 2 }),
        now: NOW,
        logger: recordingLogger(),
      });

      // The two earliest are taken; what remains is the later one.
      expect(queue.sent.map((m) => m.eventId)).toEqual(["a", "b"]);
      const remaining = rows(state.storage).find((row) => row.id === "c");
      expect(remaining?.status).toBe("pending");
    });
  });

  // Index order is `(status, next_run_at)` with `status` leading, so
  // reading in index order would put every `pending` row ahead of a
  // lease-expired claimed one and starve rows left behind by a DO reset.
  it("prefers a lease-expired row with an earlier due time over a pending one (TC-outboxDelivery-004)", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, async (_instance, state) => {
      seedEvent(state.storage, "stale", 1_000, {
        status: "publishing",
        leaseUntil: 2_000,
      });
      seedEvent(state.storage, "fresh", 5_000);

      const queue = recordingQueue();
      await runRelayPass({
        storage: state.storage,
        queue,
        routingKey: ROUTING_KEY,
        tuning: createDeliveryTuning({ relayMaxRowsPerPass: 1 }),
        now: NOW,
        logger: recordingLogger(),
      });

      expect(queue.sent.map((m) => m.eventId)).toEqual(["stale"]);
    });
  });

  it("skips a row whose lease has not expired (TC-outboxDelivery-007)", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, async (_instance, state) => {
      seedEvent(state.storage, "held", 1_000, {
        status: "publishing",
        leaseUntil: NOW + 60_000,
      });

      const queue = recordingQueue();
      await runRelayPass({
        storage: state.storage,
        queue,
        routingKey: ROUTING_KEY,
        tuning,
        now: NOW,
        logger: recordingLogger(),
      });

      expect(queue.sent).toHaveLength(0);
    });
  });

  // The claim selection carries `next_run_at <= now`; leaving it out
  // silently disables backoff, because the CAS looks only at `status` and
  // `lease_until`.
  it("leaves a row whose backoff has not elapsed alone (TC-outboxDelivery-011)", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, async (_instance, state) => {
      seedEvent(state.storage, "later", NOW + 5_000);

      const queue = recordingQueue();
      await runRelayPass({
        storage: state.storage,
        queue,
        routingKey: ROUTING_KEY,
        tuning,
        now: NOW,
        logger: recordingLogger(),
      });

      expect(queue.sent).toHaveLength(0);
    });
  });
});

describe("relay phases 2 and 3 — publish and finalize", () => {
  it("publishes the five message items and nothing else (TC-outboxDelivery-022)", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, async (_instance, state) => {
      seedEvent(state.storage, "e1", 1_000);

      const queue = recordingQueue();
      await runRelayPass({
        storage: state.storage,
        queue,
        routingKey: ROUTING_KEY,
        tuning,
        now: NOW,
        logger: recordingLogger(),
      });

      const message = queue.sent[0];
      expect(Object.keys(message ?? {}).sort()).toEqual([
        "eventId",
        "ownerToken",
        "payload",
        "routingKey",
        "type",
      ]);
      expect(message?.eventId).toBe("e1");
      expect(message?.type).toBe(PASSWORD_RESET_REQUESTED);
      // The routing key is pushed by the relay; it is on neither the row
      // nor the domain payload.
      expect(message?.routingKey).toBe(ROUTING_KEY);
      // The window key is deliberately absent: it is a stable pseudonym
      // for one address in one window, so carrying it would correlate DLQ
      // messages back to a recipient.
      expect(JSON.stringify(message)).not.toContain("window-key");
    });
  });

  it("moves a published row to `published` and keeps its owner token (TC-outboxDelivery-005)", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, async (_instance, state) => {
      seedEvent(state.storage, "e1", 1_000);

      await runRelayPass({
        storage: state.storage,
        queue: recordingQueue(),
        routingKey: ROUTING_KEY,
        tuning,
        now: NOW,
        logger: recordingLogger(),
      });

      const row = rows(state.storage)[0];
      expect(row?.status).toBe("published");
      expect(row?.completed_at).toBe(NOW);
      expect(row?.lease_until).toBeNull();
      expect(row?.next_run_at).toBeNull();
      // Kept on purpose: the send-materials guard compares against it
      // after the row has terminated, and dropping it would fail every
      // `published` row and take the whole normal path with it.
      expect(row?.owner_token).not.toBeNull();
    });
  });

  it("backs one failing row off without touching the others (TC-outboxDelivery-011 / TC-outboxDelivery-012)", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, async (_instance, state) => {
      seedEvent(state.storage, "bad", 1_000);
      seedEvent(state.storage, "good", 2_000);

      const queue = partiallyFailingQueue(new Set(["bad"]));
      await runRelayPass({
        storage: state.storage,
        queue,
        routingKey: ROUTING_KEY,
        tuning,
        now: NOW,
        logger: recordingLogger(),
      });

      // One failure does not stop the other deliveries of the same
      // wake-up — which is exactly what `sendBatch` would make impossible.
      expect(queue.sent.map((m) => m.eventId)).toEqual(["good"]);

      const all = rows(state.storage);
      const bad = all.find((row) => row.id === "bad");
      expect(bad?.status).toBe("pending");
      expect(bad?.attempt).toBe(1);
      expect(bad?.next_run_at).toBeGreaterThan(NOW);
      // Released, not left claimed with only the due time moved: the
      // Alarm's invariant on leased rows is `next_run_at <= lease_until`.
      expect(bad?.lease_until).toBeNull();
      expect(bad?.owner_token).toBeNull();

      expect(all.find((row) => row.id === "good")?.status).toBe("published");
    });
  });

  it("quarantines a row once the attempts are spent, leaving the others alone (TC-outboxDelivery-013)", async () => {
    const stub = await initialiseBucket(nextBucket());
    const limited = createDeliveryTuning({ relayMaxAttempts: 2 });

    await runInDurableObject(stub, async (_instance, state) => {
      seedEvent(state.storage, "bad", 1_000, { attempt: 1 });
      seedEvent(state.storage, "good", 2_000);

      const queue = partiallyFailingQueue(new Set(["bad"]));
      await runRelayPass({
        storage: state.storage,
        queue,
        routingKey: ROUTING_KEY,
        tuning: limited,
        now: NOW,
        logger: recordingLogger(),
      });

      const bad = rows(state.storage).find((row) => row.id === "bad");
      expect(bad?.status).toBe("quarantined");
      // A quarantined row is kept until an operator acts, so the column
      // takes the code and never the thrown message.
      expect(bad?.terminal_reason).toBe("EXTERNAL_API_ERROR");
      expect(bad?.terminal_reason).not.toContain("victim@example.com");
      expect(bad?.completed_at).toBe(NOW);
      expect(bad?.owner_token).not.toBeNull();
      expect(rows(state.storage).find((row) => row.id === "good")?.status).toBe(
        "published",
      );
    });
  });

  it("never re-claims a quarantined row (TC-outboxDelivery-013)", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, async (_instance, state) => {
      seedEvent(state.storage, "q", 1_000, { status: "quarantined" });

      const queue = recordingQueue();
      await runRelayPass({
        storage: state.storage,
        queue,
        routingKey: ROUTING_KEY,
        tuning,
        now: NOW,
        logger: recordingLogger(),
      });

      expect(queue.sent).toHaveLength(0);
    });
  });

  // Once `send()` has returned the message is on the Queue, so a phase 3
  // that throws is not a publish failure. Advancing `attempt` for it would
  // quarantine a row whose message is already in flight, and the
  // send-materials guard would then answer `nothing-to-send` — that
  // event's mail would never arrive.
  it("leaves a published row claimed when only the finalize fails, and never quarantines it", async () => {
    const stub = await initialiseBucket(nextBucket());
    // The attempts are already spent, so a phase 3 failure classified as
    // a publish failure terminates this row instead of releasing it.
    const limited = createDeliveryTuning({ relayMaxAttempts: 1 });

    await runInDurableObject(stub, async (_instance, state) => {
      seedEvent(state.storage, "e1", 1_000);

      const queue = recordingQueue();
      const logger = recordingLogger();
      await runRelayPass({
        // Call 1 is the claim; call 2 is the finalize.
        storage: storageFailingTransaction(state.storage, 2),
        queue,
        routingKey: ROUTING_KEY,
        tuning: limited,
        now: NOW,
        logger,
      });

      expect(queue.sent.map((m) => m.eventId)).toEqual(["e1"]);

      const row = rows(state.storage)[0];
      expect(row?.status).toBe("publishing");
      expect(row?.attempt).toBe(0);
      expect(row?.terminal_reason).toBeNull();
      expect(row?.completed_at).toBeNull();
      // Still leased, so the lease expiry is what brings it back.
      expect(row?.lease_until).toBe(NOW + limited.relayLeaseMs);

      // Recorded under its own label: an operator reading "publish
      // failed" for a message that did go out would chase the wrong side.
      expect(
        logger.entries.filter((e) => e.message === "Outbox publish failed"),
      ).toHaveLength(0);
      const entry = logger.entries.find(
        (e) => e.message === "Failed to record outbox publish",
      );
      expect(Object.keys(entry?.meta ?? {}).sort()).toEqual([
        "cause",
        "eventId",
        "type",
      ]);
      expect(entry?.meta?.cause).toBe("Error");
    });
  });

  it("re-claims and re-publishes that row once its lease expires (TC-outboxDelivery-008)", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, async (_instance, state) => {
      seedEvent(state.storage, "e1", 1_000);

      const first = recordingQueue();
      await runRelayPass({
        storage: storageFailingTransaction(state.storage, 2),
        queue: first,
        routingKey: ROUTING_KEY,
        tuning,
        now: NOW,
        logger: recordingLogger(),
      });

      const second = recordingQueue();
      await runRelayPass({
        storage: state.storage,
        queue: second,
        routingKey: ROUTING_KEY,
        tuning,
        now: NOW + tuning.relayLeaseMs + 1,
        logger: recordingLogger(),
      });

      // Delivered twice, which is inside at-least-once: every consumer is
      // idempotent on `event.id`.
      expect(second.sent.map((m) => m.eventId)).toEqual(["e1"]);
      expect(second.sent[0]?.ownerToken).not.toBe(first.sent[0]?.ownerToken);

      const row = rows(state.storage)[0];
      expect(row?.status).toBe("published");
      expect(row?.attempt).toBe(0);
      expect(row?.terminal_reason).toBeNull();
    });
  });

  it("logs no more than the event id and type when a publish fails (TC-outboxDelivery-022)", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, async (_instance, state) => {
      seedEvent(state.storage, "bad", 1_000);

      const logger = recordingLogger();
      await runRelayPass({
        storage: state.storage,
        queue: partiallyFailingQueue(new Set(["bad"])),
        routingKey: ROUTING_KEY,
        tuning,
        now: NOW,
        logger,
      });

      const entry = logger.entries.find((e) => e.message.includes("publish"));
      expect(Object.keys(entry?.meta ?? {}).sort()).toEqual([
        "cause",
        "eventId",
        "type",
      ]);
      // `cause` is the projected label, not the thrown value: passing the
      // error through would put the provider's message in the log.
      expect(entry?.meta?.cause).toBe("EXTERNAL_API_ERROR");
    });
  });
});

// The claim token is a per-claim, per-row capability for `outbox_events`,
// not merely an execution-owner id: whoever holds `(event.id, owner_token)`
// can make the send-materials RPC answer `send`. Sharing one value across
// a batch would let a token recovered from one DLQ message unlock the
// other rows of that batch.
describe("owner tokens", () => {
  it("differ per row within one wake-up, and across wake-ups (TC-outboxDelivery-026)", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, async (_instance, state) => {
      seedEvent(state.storage, "a", 1_000);
      seedEvent(state.storage, "b", 1_100);
      seedEvent(state.storage, "c", 1_200);

      const queue = recordingQueue();
      await runRelayPass({
        storage: state.storage,
        queue,
        routingKey: ROUTING_KEY,
        tuning,
        now: NOW,
        logger: recordingLogger(),
      });

      const tokens = queue.sent.map((m) => m.ownerToken);
      expect(tokens).toHaveLength(3);
      expect(new Set(tokens).size).toBe(3);
      // 128 bits, hex-encoded.
      for (const token of tokens) {
        expect(token).toMatch(/^[0-9a-f]{32}$/);
      }

      // A later claim of the same row mints a new one, which is what
      // makes an older message's pair stop working.
      state.storage.sql.exec(
        "UPDATE outbox_events SET status = 'pending', next_run_at = 1000, lease_until = NULL, owner_token = NULL WHERE id = 'a'",
      );
      const second = recordingQueue();
      await runRelayPass({
        storage: state.storage,
        queue: second,
        routingKey: ROUTING_KEY,
        tuning,
        now: NOW,
        logger: recordingLogger(),
      });
      expect(second.sent[0]?.ownerToken).not.toBe(tokens[0]);
    });
  });
});

import { runInDurableObject } from "cloudflare:test";
import { createDeliveryTuning } from "@repo/core/application/delivery/tuning";
import type { Logger } from "@repo/core/application/ports/logger";
import { describe, expect, it } from "vitest";
import {
  type JobHandler,
  type JobHandlerRegistry,
  type JobRow,
  runJobsPass,
  runPrunePass,
} from "../jobRunner";
import { initialiseUserData, nextUserId } from "./helpers";

const NOW = 100_000;

const silentLogger: Logger = {
  info: () => {},
  warn: () => {},
  error: () => {},
};

function seedJob(
  storage: DurableObjectStorage,
  key: string,
  kind: string,
  overrides: Partial<{
    status: string;
    attempt: number;
    nextRunAt: number | null;
    completedAt: number | null;
    terminalReason: string | null;
  }> = {},
): void {
  storage.sql.exec(
    `INSERT INTO jobs (operation_key, kind, payload, payload_digest, attempt, next_run_at, status, lease_until, owner_token, terminal_reason, completed_at)
     VALUES (?, ?, '{"target":"x"}', '{"target":"x"}', ?, ?, ?, NULL, NULL, ?, ?)`,
    key,
    kind,
    overrides.attempt ?? 0,
    overrides.nextRunAt === undefined ? 1_000 : overrides.nextRunAt,
    overrides.status ?? "pending",
    overrides.terminalReason ?? null,
    overrides.completedAt ?? null,
  );
}

function jobRows(storage: DurableObjectStorage): JobRow[] {
  return storage.sql
    .exec<JobRow>("SELECT * FROM jobs ORDER BY operation_key")
    .toArray();
}

const tuning = createDeliveryTuning();

describe("job runner", () => {
  it("passes the row's payload to the registered handler and terminates it as done", async () => {
    const stub = await initialiseUserData(nextUserId());
    const seen: unknown[] = [];
    const registry: JobHandlerRegistry = {
      "purge-trash": async ({ payload }) => {
        seen.push(payload);
        return { kind: "finished" };
      },
    };

    await runInDurableObject(stub, async (_instance, state) => {
      seedJob(state.storage, "purge-trash", "purge-trash");

      await runJobsPass({
        storage: state.storage,
        tuning,
        now: NOW,
        registry,
        logger: silentLogger,
      });

      expect(seen).toEqual([{ target: "x" }]);
      const row = jobRows(state.storage)[0];
      expect(row?.status).toBe("done");
      expect(row?.completed_at).toBe(NOW);
      expect(row?.next_run_at).toBeNull();
      expect(row?.lease_until).toBeNull();
      expect(row?.owner_token).toBeNull();
    });
  });

  // Re-arming is what keeps a dormant DO from going silent after one
  // full run. Convergence rule (1) is not applied to this write: it would
  // drop the update whenever the next due time is later than the current
  // one, and the row would fall to `done` and never wake again.
  it("puts a re-arming job back to pending at the time its handler reports", async () => {
    const stub = await initialiseUserData(nextUserId());
    const registry: JobHandlerRegistry = {
      "purge-trash": async () => ({
        kind: "rearm",
        nextRunAt: new Date(NOW + 500_000),
      }),
    };

    await runInDurableObject(stub, async (_instance, state) => {
      seedJob(state.storage, "purge-trash", "purge-trash", { attempt: 3 });

      await runJobsPass({
        storage: state.storage,
        tuning,
        now: NOW,
        registry,
        logger: silentLogger,
      });

      const row = jobRows(state.storage)[0];
      expect(row?.status).toBe("pending");
      expect(row?.next_run_at).toBe(NOW + 500_000);
      // A successful run, so the failure counter resets.
      expect(row?.attempt).toBe(0);
    });
  });

  // The chunk-iteration ceiling: progress commits, the lease is released,
  // and the row waits for the next wake-up rather than being re-claimed
  // in this one — otherwise the ceiling would mean nothing.
  it("releases a yielding job without advancing its attempt", async () => {
    const stub = await initialiseUserData(nextUserId());
    let calls = 0;
    const registry: JobHandlerRegistry = {
      reindex: async () => {
        calls += 1;
        return { kind: "yield", nextRunAt: new Date(NOW + 1_000) };
      },
    };

    await runInDurableObject(stub, async (_instance, state) => {
      seedJob(state.storage, "reindex", "reindex", { attempt: 2 });

      await runJobsPass({
        storage: state.storage,
        tuning,
        now: NOW,
        registry,
        logger: silentLogger,
      });

      expect(calls).toBe(1);
      const row = jobRows(state.storage)[0];
      expect(row?.status).toBe("pending");
      expect(row?.attempt).toBe(2);
      expect(row?.lease_until).toBeNull();
      expect(row?.owner_token).toBeNull();
    });
  });

  it("backs a failing job off and does not let the failure escape", async () => {
    const stub = await initialiseUserData(nextUserId());
    const registry: JobHandlerRegistry = {
      "purge-trash": async () => {
        throw new Error("handler blew up");
      },
    };

    await runInDurableObject(stub, async (_instance, state) => {
      seedJob(state.storage, "purge-trash", "purge-trash");

      await expect(
        runJobsPass({
          storage: state.storage,
          tuning,
          now: NOW,
          registry,
          logger: silentLogger,
        }),
      ).resolves.toBeUndefined();

      const row = jobRows(state.storage)[0];
      expect(row?.status).toBe("pending");
      expect(row?.attempt).toBe(1);
      expect(row?.next_run_at).toBeGreaterThan(NOW);
    });
  });

  it("poisons a job once its attempts are spent and records the reason", async () => {
    const stub = await initialiseUserData(nextUserId());
    const registry: JobHandlerRegistry = {
      "purge-trash": async () => {
        throw new Error("still failing");
      },
    };

    await runInDurableObject(stub, async (_instance, state) => {
      seedJob(state.storage, "purge-trash", "purge-trash", { attempt: 1 });

      await runJobsPass({
        storage: state.storage,
        tuning: createDeliveryTuning({ jobsMaxAttempts: 2 }),
        now: NOW,
        registry,
        logger: silentLogger,
      });

      const row = jobRows(state.storage)[0];
      expect(row?.status).toBe("poison");
      expect(row?.terminal_reason).toBe("still failing");
      expect(row?.completed_at).toBe(NOW);
    });
  });

  // One failing job neither aborts the rest of the pass nor escapes
  // `alarm()`. #51 registers no handlers, so the missing-handler path is
  // the realistic shape of that failure.
  it("keeps going after a job with no registered handler", async () => {
    const stub = await initialiseUserData(nextUserId());
    let ran = 0;
    const registry: JobHandlerRegistry = {
      "purge-trash": async () => {
        ran += 1;
        return { kind: "finished" };
      },
    };

    await runInDurableObject(stub, async (_instance, state) => {
      seedJob(state.storage, "a-unregistered", "resume-link", {
        nextRunAt: 1_000,
      });
      seedJob(state.storage, "purge-trash", "purge-trash", {
        nextRunAt: 2_000,
      });

      await runJobsPass({
        storage: state.storage,
        tuning,
        now: NOW,
        registry,
        logger: silentLogger,
      });

      expect(ran).toBe(1);
      const rows = jobRows(state.storage);
      expect(
        rows.find((r) => r.operation_key === "a-unregistered")?.attempt,
      ).toBe(1);
      expect(rows.find((r) => r.operation_key === "purge-trash")?.status).toBe(
        "done",
      );
    });
  });

  // Whether a roll-back stage exists is decided per row. With no stage
  // registered — which is the whole of #51 — exhausting the attempts
  // terminates the row directly and the terminal-mode write never fires.
  it("enters terminal mode instead of poisoning when a roll-back stage exists", async () => {
    const stub = await initialiseUserData(nextUserId());
    const rollback: JobHandler = async () => ({ kind: "finished" });
    const registry: JobHandlerRegistry = {
      "resume-link": async () => {
        throw new Error("cannot advance");
      },
    };

    await runInDurableObject(stub, async (_instance, state) => {
      seedJob(state.storage, "resume-link", "resume-link", { attempt: 1 });

      await runJobsPass({
        storage: state.storage,
        tuning: createDeliveryTuning({ jobsMaxAttempts: 2 }),
        now: NOW,
        registry,
        logger: silentLogger,
        terminalStage: () => rollback,
      });

      const row = jobRows(state.storage)[0];
      expect(row?.status).toBe("pending");
      expect(row?.terminal_reason).toBe("cannot advance");
      // Deliberately not written: the row has not terminated.
      expect(row?.completed_at).toBeNull();
      expect(row?.attempt).toBe(0);
    });
  });

  it("counts jobs per pass independently of the relay", async () => {
    const stub = await initialiseUserData(nextUserId());
    let ran = 0;
    const registry: JobHandlerRegistry = {
      "purge-trash": async () => {
        ran += 1;
        return { kind: "finished" };
      },
    };

    await runInDurableObject(stub, async (_instance, state) => {
      seedJob(state.storage, "k1", "purge-trash", { nextRunAt: 1_000 });
      seedJob(state.storage, "k2", "purge-trash", { nextRunAt: 2_000 });
      seedJob(state.storage, "k3", "purge-trash", { nextRunAt: 3_000 });

      await runJobsPass({
        storage: state.storage,
        tuning: createDeliveryTuning({ jobsMaxJobsPerPass: 2 }),
        now: NOW,
        registry,
        logger: silentLogger,
      });

      expect(ran).toBe(2);
    });
  });
});

// Both tables prune the normally-completed side and keep the abnormal one
// forever: those rows are the only record of what went wrong and are what
// the operator re-drive entries act on. What bounds their lifetime is an
// operator's response time, which cannot be written as a retention value.
describe("prune at the tail of a wake-up", () => {
  it("deletes aged `done` and `published` rows and keeps `poison` and `quarantined`", async () => {
    const stub = await initialiseUserData(nextUserId());
    const aged = NOW - tuning.doneRetentionMs - 1;

    await runInDurableObject(stub, (_instance, state) => {
      seedJob(state.storage, "old-done", "purge-trash", {
        status: "done",
        nextRunAt: null,
        completedAt: aged,
      });
      seedJob(state.storage, "recent-done", "purge-trash", {
        status: "done",
        nextRunAt: null,
        completedAt: NOW - 1,
      });
      seedJob(state.storage, "old-poison", "purge-trash", {
        status: "poison",
        nextRunAt: null,
        completedAt: aged,
        terminalReason: "burned out",
      });
      state.storage.sql.exec(
        `INSERT INTO outbox_events (id, type, payload, aggregate_id, occurred_at, created_at, attempt, next_run_at, status, lease_until, owner_token, terminal_reason, completed_at)
         VALUES ('old-published', 't', '{}', 'a', 1, 1, 0, NULL, 'published', NULL, 'tok', NULL, ?),
                ('old-quarantined', 't', '{}', 'a', 1, 1, 5, NULL, 'quarantined', NULL, 'tok', 'gave up', ?)`,
        aged,
        aged,
      );

      runPrunePass(state.storage, tuning, NOW);

      expect(
        jobRows(state.storage)
          .map((row) => row.operation_key)
          .sort(),
      ).toEqual(["old-poison", "recent-done"]);
      const events = state.storage.sql
        .exec<{ id: string }>("SELECT id FROM outbox_events")
        .toArray()
        .map((row) => row.id);
      expect(events).toEqual(["old-quarantined"]);
    });
  });
});

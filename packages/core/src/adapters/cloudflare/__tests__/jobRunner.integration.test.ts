import { runInDurableObject } from "cloudflare:test";
import { createDeliveryTuning } from "@repo/core/application/delivery/tuning";
import { SystemError, SystemErrorCode } from "@repo/core/application/errors";
import type { Logger, LogMeta } from "@repo/core/application/ports/logger";
import { describe, expect, it } from "vitest";
import {
  type JobHandler,
  type JobHandlerRegistry,
  type JobHandlerResult,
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

function recordingLogger(): Logger & { errors: LogMeta[] } {
  const errors: LogMeta[] = [];
  return {
    errors,
    info: () => {},
    warn: () => {},
    error: (_message, meta) => {
      errors.push(meta ?? {});
    },
  };
}

function recordingErrorLogger(): Logger & {
  entries: { message: string; meta: LogMeta }[];
} {
  const entries: { message: string; meta: LogMeta }[] = [];
  return {
    entries,
    info: () => {},
    warn: () => {},
    error: (message, meta) => {
      entries.push({ message, meta: meta ?? {} });
    },
  };
}

/**
 * Wraps the storage so that the nth `transactionSync` call — and only
 * that one — throws.
 *
 * Failing exactly one call is what makes running the handler and
 * recording its result distinguishable: if the failure-bookkeeping write
 * that follows a shared catch also failed, the row would be left claimed
 * for either implementation and the test could not tell them apart.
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

// A provider SDK routinely puts the rejected request into the message it
// throws, which for the mail path is the recipient and the raw token.
// Handlers here throw one so the assertions fail if the message is taken.
const SECRET_IN_MESSAGE = "to=victim@example.com token=raw-reset-token";

// The progress a chunked job carries across wake-ups: a cursor in its own
// payload.
const CHECKPOINT = '{"target":"x","cursor":42}';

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

  // The ceiling releases the row "in the same transaction that commits the
  // progress made so far". The handler hands that progress over as a
  // synchronous closure, and the runner runs it inside the transaction
  // that issues the release.
  it("commits a yielding handler's progress in the transaction that releases the row", async () => {
    const stub = await initialiseUserData(nextUserId());
    const registry: JobHandlerRegistry = {
      reindex: async () => ({
        kind: "yield",
        nextRunAt: new Date(NOW + 1_000),
        commit: (sql) => {
          sql.exec(
            "UPDATE jobs SET payload = ? WHERE operation_key = ?",
            CHECKPOINT,
            "reindex",
          );
        },
      }),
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

      const row = jobRows(state.storage)[0];
      expect(row?.payload).toBe(CHECKPOINT);
      expect(row?.status).toBe("pending");
      expect(row?.next_run_at).toBe(NOW + 1_000);
      expect(row?.lease_until).toBeNull();
      expect(row?.owner_token).toBeNull();
    });
  });

  // The other half of "same transaction": the progress cannot survive a
  // release that did not land. Both roll back and the row stays claimed
  // for its lease expiry, which re-runs the chunk — at-least-once, and
  // every handler is idempotent.
  it("rolls a yielding handler's progress back with the release when the commit throws", async () => {
    const stub = await initialiseUserData(nextUserId());
    const registry: JobHandlerRegistry = {
      reindex: async () => ({
        kind: "yield",
        nextRunAt: new Date(NOW + 1_000),
        commit: (sql) => {
          sql.exec(
            "UPDATE jobs SET payload = ? WHERE operation_key = ?",
            CHECKPOINT,
            "reindex",
          );
          throw new Error("checkpoint write blew up");
        },
      }),
    };

    await runInDurableObject(stub, async (_instance, state) => {
      seedJob(state.storage, "reindex", "reindex", { attempt: 2 });
      const logger = recordingErrorLogger();

      await runJobsPass({
        storage: state.storage,
        tuning,
        now: NOW,
        registry,
        logger,
      });

      const row = jobRows(state.storage)[0];
      expect(row?.payload).toBe('{"target":"x"}');
      expect(row?.status).toBe("running");
      expect(row?.next_run_at).toBe(1_000);
      expect(row?.lease_until).toBe(NOW + tuning.jobsLeaseMs);
      expect(row?.owner_token).not.toBeNull();
      // Nothing failed on the handler's side, so no backoff and no
      // termination either.
      expect(row?.attempt).toBe(2);
      expect(row?.terminal_reason).toBeNull();
      expect(row?.completed_at).toBeNull();

      expect(
        logger.entries.filter((e) => e.message === "Job execution failed"),
      ).toHaveLength(0);
      expect(
        logger.entries.find((e) => e.message === "Failed to record job result")
          ?.meta.cause,
      ).toBe("Error");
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

  // `terminal_reason` is read by operators and a `poison` row is kept
  // until one acts on it, so what the hygiene rule forbids persisting must
  // not be able to reach the column through a handler's exception. The
  // code is taken; the message never is.
  it("poisons a job once its attempts are spent and records the reason as a code, not the message", async () => {
    const stub = await initialiseUserData(nextUserId());
    const registry: JobHandlerRegistry = {
      "purge-trash": async () => {
        throw new SystemError(
          SystemErrorCode.ExternalApiError,
          `still failing: ${SECRET_IN_MESSAGE}`,
        );
      },
    };

    await runInDurableObject(stub, async (_instance, state) => {
      seedJob(state.storage, "purge-trash", "purge-trash", { attempt: 1 });
      const logger = recordingLogger();

      await runJobsPass({
        storage: state.storage,
        tuning: createDeliveryTuning({ jobsMaxAttempts: 2 }),
        now: NOW,
        registry,
        logger,
      });

      const row = jobRows(state.storage)[0];
      expect(row?.status).toBe("poison");
      expect(row?.terminal_reason).toBe("EXTERNAL_API_ERROR");
      expect(row?.terminal_reason).not.toContain("victim@example.com");
      expect(row?.completed_at).toBe(NOW);
      // The log is under the same rule as the column.
      expect(logger.errors[0]?.cause).toBe("EXTERNAL_API_ERROR");
    });
  });

  // Nothing classified the thrown value, so the label falls back to the
  // constructor name — still a value this code owns rather than one the
  // thrower wrote.
  it("records the constructor name when the thrown value carries no code", async () => {
    const stub = await initialiseUserData(nextUserId());
    const registry: JobHandlerRegistry = {
      "purge-trash": async () => {
        throw new TypeError(SECRET_IN_MESSAGE);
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

      expect(jobRows(state.storage)[0]?.terminal_reason).toBe("TypeError");
    });
  });

  // One failing job neither aborts the rest of the pass nor escapes
  // `alarm()`. No handlers are registered yet, so the missing-handler
  // path is the realistic shape of that failure.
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
  // registered — which is the state production is in — exhausting the
  // attempts terminates the row directly and the terminal-mode write
  // never fires.
  it("enters terminal mode instead of poisoning when a roll-back stage exists", async () => {
    const stub = await initialiseUserData(nextUserId());
    const rollback: JobHandler = async () => ({ kind: "finished" });
    const registry: JobHandlerRegistry = {
      "resume-link": async () => {
        throw new SystemError(
          SystemErrorCode.DataIntegrityError,
          "cannot advance",
        );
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
      expect(row?.terminal_reason).toBe("DATA_INTEGRITY_ERROR");
      // Deliberately not written: the row has not terminated.
      expect(row?.completed_at).toBeNull();
      expect(row?.attempt).toBe(0);
    });
  });

  // Only the handler failing is a job failure. Once it has returned, a
  // bookkeeping write that throws must not advance `attempt` — and must
  // not poison the row — because the work itself did run.
  it("leaves a job claimed when only the result bookkeeping fails, and never poisons it", async () => {
    const stub = await initialiseUserData(nextUserId());
    // The attempts are already spent, so a bookkeeping failure classified
    // as a job failure terminates this row instead of releasing it.
    const limited = createDeliveryTuning({ jobsMaxAttempts: 1 });
    const registry: JobHandlerRegistry = {
      "purge-trash": async () => ({ kind: "finished" }),
    };

    await runInDurableObject(stub, async (_instance, state) => {
      seedJob(state.storage, "purge-trash", "purge-trash");
      const logger = recordingErrorLogger();

      await runJobsPass({
        // Call 1 is the claim; call 2 is the result bookkeeping.
        storage: storageFailingTransaction(state.storage, 2),
        tuning: limited,
        now: NOW,
        registry,
        logger,
      });

      const row = jobRows(state.storage)[0];
      expect(row?.status).toBe("running");
      expect(row?.attempt).toBe(0);
      expect(row?.terminal_reason).toBeNull();
      expect(row?.completed_at).toBeNull();
      // Still leased, so the lease expiry is what brings it back.
      expect(row?.lease_until).toBe(NOW + limited.jobsLeaseMs);

      expect(
        logger.entries.filter((e) => e.message === "Job execution failed"),
      ).toHaveLength(0);
      expect(
        logger.entries.find((e) => e.message === "Failed to record job result")
          ?.meta.cause,
      ).toBe("Error");
    });
  });

  it("re-runs that job once its lease expires", async () => {
    const stub = await initialiseUserData(nextUserId());
    let ran = 0;
    const registry: JobHandlerRegistry = {
      "purge-trash": async () => {
        ran += 1;
        return { kind: "finished" };
      },
    };

    await runInDurableObject(stub, async (_instance, state) => {
      seedJob(state.storage, "purge-trash", "purge-trash");

      await runJobsPass({
        storage: storageFailingTransaction(state.storage, 2),
        tuning,
        now: NOW,
        registry,
        logger: silentLogger,
      });

      await runJobsPass({
        storage: state.storage,
        tuning,
        now: NOW + tuning.jobsLeaseMs + 1,
        registry,
        logger: silentLogger,
      });

      // Run twice, which is inside at-least-once: every handler is
      // idempotent.
      expect(ran).toBe(2);
      const row = jobRows(state.storage)[0];
      expect(row?.status).toBe("done");
      expect(row?.attempt).toBe(0);
      expect(row?.terminal_reason).toBeNull();
    });
  });

  it("counts jobs per pass independently of the relay (TC-outboxDelivery-025)", async () => {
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

// The `undefined` return type is the entirety of "the progress write is
// synchronous": a `void` return type accepts a `Promise` too, and an
// `async` closure cannot run inside `transactionSync` — it would return
// before writing anything and the release would commit alone. The closure
// below is never invoked; what is under test is that it does not compile.
describe("the `commit` closure a yielding job hands over", () => {
  it("type-rejects an `async` closure", () => {
    const rejected = (): JobHandlerResult => ({
      kind: "yield",
      nextRunAt: new Date(NOW),
      // @ts-expect-error An `async` commit closure must not type-check.
      commit: async () => {},
    });
    expect(typeof rejected).toBe("function");
  });
});

// Both tables prune the normally-completed side and keep the abnormal one
// forever: those rows are the only record of what went wrong and are what
// the operator re-drive entries act on. What bounds their lifetime is an
// operator's response time, which cannot be written as a retention value.
describe("prune at the tail of a wake-up", () => {
  it("deletes aged `done` and `published` rows and keeps `poison` and `quarantined` (TC-outboxDelivery-017)", async () => {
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

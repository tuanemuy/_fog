import { runInDurableObject } from "cloudflare:test";
import { DELIVERY_TUNING_DEFAULTS } from "@repo/core/application/delivery/tuning";
import type { RpcEnvelope } from "@repo/core/application/delivery/types";
import { PASSWORD_RESET_REQUESTED } from "@repo/core/domain/identity/passwordResetRequested";
import { describe, expect, it } from "vitest";
import type { MigrationPlan } from "../schema/plan";
import {
  identityStub,
  inIdentityDirectory,
  initialiseBucket,
  initialiseUserData,
  inUserData,
  nextBucket,
  nextUserId,
  userDataStub,
} from "./helpers";

function expectError<T>(envelope: RpcEnvelope<T>): { code: string | null } {
  expect(envelope.ok).toBe(false);
  if (envelope.ok) throw new Error("expected a failed envelope");
  return envelope.error;
}

function expectValue<T>(envelope: RpcEnvelope<T>): T {
  expect(envelope.ok).toBe(true);
  if (!envelope.ok) {
    throw new Error(
      `expected a successful envelope: ${envelope.error.message}`,
    );
  }
  return envelope.value;
}

const OWNER_TOKEN = "a".repeat(32);

function seedQuarantined(
  storage: DurableObjectStorage,
  id: string,
  completedAt: number,
): void {
  storage.sql.exec(
    `INSERT INTO outbox_events (id, type, payload, aggregate_id, occurred_at, created_at, attempt, next_run_at, status, lease_until, owner_token, terminal_reason, completed_at)
     VALUES (?, ?, '{"tokenId":"t","mailKind":"password-reset"}', 'window-key', 1, 2, 4, NULL, 'quarantined', NULL, ?, 'gave up', ?)`,
    id,
    PASSWORD_RESET_REQUESTED,
    OWNER_TOKEN,
    completedAt,
  );
}

// The initialisation branch may be run by `initialize-account` and by
// nothing else. Keeping it closed is what stops a correctly signed
// session for a `userId` that does not exist from creating an empty DO
// that can be neither found nor reclaimed.
describe("uninitialised User Data DO", () => {
  it("fails closed without writing a row", async () => {
    const userId = nextUserId();
    const stub = userDataStub(userId);

    const error = expectError(await stub.listQuarantinedEvents());
    expect(error.code).toBe("NOT_INITIALIZED");

    await runInDurableObject(stub, (_instance, state) => {
      const tables = state.storage.sql
        .exec<{ n: number }>(
          "SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name = '_meta'",
        )
        .toArray()[0];
      expect(tables?.n).toBe(0);
    });
  });

  // The diagnostic does not pass the gate at all, which is exactly what
  // lets it report an uninitialised DO as uninitialised.
  it("reports itself as uninitialised through the diagnostic, still writing nothing", async () => {
    const stub = userDataStub(nextUserId());

    const value = expectValue(await stub.readSchemaVersion());
    expect(value.schemaVersion).toBeNull();

    await runInDurableObject(stub, (_instance, state) => {
      const tables = state.storage.sql
        .exec<{ n: number }>(
          "SELECT count(*) AS n FROM sqlite_master WHERE type = 'table'",
        )
        .toArray()[0];
      expect(tables?.n).toBe(0);
    });
  });
});

// The restriction is on the User Data DO alone: bucket names are bounded
// by the keyring's bucket count, and the first entry initialising a
// bucket is the normal case — restricting it would leave every bucket
// uninitialised and make registration and reset impossible.
describe("uninitialised Identity Directory bucket", () => {
  it("initialises itself on any entry", async () => {
    const stub = identityStub(nextBucket());

    const value = expectValue(await stub.listQuarantinedEvents());
    expect(value.rows).toEqual([]);
    expect(expectValue(await stub.readSchemaVersion()).schemaVersion).toBe(1);
  });
});

describe("fail-closed on a schema version ahead of the code", () => {
  it("refuses every RPC entry except the diagnostic", async () => {
    const stub = await initialiseBucket(nextBucket());
    await runInDurableObject(stub, (_instance, state) => {
      state.storage.sql.exec("UPDATE _meta SET schema_version = 99");
    });

    expect(expectError(await stub.listQuarantinedEvents()).code).toBe(
      "SCHEMA_VERSION_AHEAD",
    );
    expect(
      expectError(await stub.getResetMailMaterials("e", OWNER_TOKEN)).code,
    ).toBe("SCHEMA_VERSION_AHEAD");
    // One of the two entries outside the gate's scope.
    expect(expectValue(await stub.readSchemaVersion()).schemaVersion).toBe(99);
  });

  // Deleting the Alarm would mean that once correct code came back,
  // nothing would notice until the next input reached the DO — and a DO
  // nobody accesses would stay stopped forever. The interval is fixed
  // rather than backed off: a fail-closed DO characteristically holds
  // rows whose due time is in the past, and arming that would spin.
  it("re-arms at the fixed interval and never reaches the relay", async () => {
    const stub = await initialiseBucket(nextBucket());

    await inIdentityDirectory(stub, async (instance, state) => {
      state.storage.sql.exec(
        `INSERT INTO outbox_events (id, type, payload, aggregate_id, occurred_at, created_at, attempt, next_run_at, status, lease_until, owner_token, terminal_reason, completed_at)
         VALUES ('stuck', ?, '{}', 'agg', 1, 1, 0, 1000, 'pending', NULL, NULL, NULL, NULL)`,
        PASSWORD_RESET_REQUESTED,
      );
      state.storage.sql.exec("UPDATE _meta SET schema_version = 99");

      const before = Date.now();
      await expect(instance.alarm()).resolves.toBeUndefined();
      const armed = await state.storage.getAlarm();

      expect(armed).not.toBeNull();
      expect(armed ?? 0).toBeGreaterThanOrEqual(
        before + DELIVERY_TUNING_DEFAULTS.failClosedRearmIntervalMs,
      );

      // The row stayed put: a stalled delivery, not a lost one.
      const row = state.storage.sql
        .exec<{ status: string }>("SELECT status FROM outbox_events")
        .toArray()[0];
      expect(row?.status).toBe("pending");
    });
  });
});

// `ctx.id.name` is `undefined` only for a stub built from `idFromString`
// or `newUniqueId`, which the stub-selection adapter never does. Miniflare
// returns the name for in-process ids, so this branch is unreachable
// through a real stub and the class is driven directly instead.
//
// The judgement lives at the head of each entry rather than in the
// constructor: throwing from the constructor fails the object's startup,
// so the failure would arrive as a platform error rather than through the
// value envelope.
describe("a Durable Object reached without a name", () => {
  // The name is erased on a live instance rather than at construction:
  // workerd refuses a fabricated `DurableObjectState`, so a wrapped one
  // cannot be handed to the constructor. **What that leaves untested is
  // the object's own startup** — the instance below has already started.
  // Startup is covered instead by the shape of the code: the constructor
  // stores `ctx.id.name` and makes no judgement, so there is nothing in
  // it that can fail.
  function eraseName(instance: object): void {
    Object.defineProperty(instance, "selfLocatorValue", {
      value: undefined,
      configurable: true,
    });
  }

  it("answers the RPC entry with a SystemError", async () => {
    const stub = await initialiseBucket(nextBucket());

    await inIdentityDirectory(stub, async (instance) => {
      eraseName(instance);
      expect(expectError(await instance.listQuarantinedEvents()).code).toBe(
        "CONFIGURATION_ERROR",
      );
    });
  });

  // `alarm()` never throws, so the same condition is handled the way a
  // fail-closed gate is: re-arm at the fixed interval and return. That
  // keeps the rule intact without adding a second terminal mode.
  it("treats the same condition in `alarm()` as fail-closed instead of throwing", async () => {
    const stub = await initialiseBucket(nextBucket());

    await inIdentityDirectory(stub, async (instance, state) => {
      eraseName(instance);
      await expect(instance.alarm()).resolves.toBeUndefined();
      expect(await state.storage.getAlarm()).not.toBeNull();
    });
  });

  it("applies to the User Data class too", async () => {
    const stub = await initialiseUserData(nextUserId());

    await inUserData(stub, async (instance) => {
      eraseName(instance);
      expect(expectError(await instance.listQuarantinedEvents()).code).toBe(
        "CONFIGURATION_ERROR",
      );
    });
  });
});

describe("operator entry: list-quarantined-events", () => {
  it("returns six columns, oldest first, bounded, with a usable continuation", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, (_instance, state) => {
      seedQuarantined(state.storage, "q1", 1_000);
      seedQuarantined(state.storage, "q2", 2_000);
      seedQuarantined(state.storage, "q3", 3_000);
    });

    // The page size is a declared operating value; the test drives it
    // through a DO whose tuning is the default, so it pages by asking for
    // the continuation rather than by asserting a specific size.
    const first = expectValue(await stub.listQuarantinedEvents());
    expect(first.rows.map((row) => row.eventId)).toEqual(["q1", "q2", "q3"]);

    const row = first.rows[0];
    expect(Object.keys(row ?? {}).sort()).toEqual([
      "attempt",
      "completedAt",
      "createdAt",
      "eventId",
      "terminalReason",
      "type",
    ]);
    // Withheld for three different reasons: a bearer credential, a
    // window key that would correlate messages to one recipient, and a
    // column that does not explain a quarantine.
    expect(JSON.stringify(first.rows)).not.toContain(OWNER_TOKEN);
    expect(JSON.stringify(first.rows)).not.toContain("window-key");
    expect(JSON.stringify(first.rows)).not.toContain("tokenId");

    // Continuing from a cursor skips what the cursor already covered.
    const rest = expectValue(
      await stub.listQuarantinedEvents({ completedAt: 1_000, eventId: "q1" }),
    );
    expect(rest.rows.map((r) => r.eventId)).toEqual(["q2", "q3"]);
  });

  it("truncates at the page size and hands back a cursor for the rest", async () => {
    const locator = nextBucket();
    const stub = await initialiseBucket(locator);

    await inIdentityDirectory(stub, async (instance, state) => {
      for (let i = 0; i < 4; i += 1) {
        seedQuarantined(state.storage, `p${i}`, 1_000 + i);
      }
      // The page size is provisional (#38 sets the real one), so the test
      // shrinks it rather than depending on the declared value.
      const patched = instance as unknown as {
        config: { tuningOverrides?: Record<string, number> };
      };
      patched.config = {
        ...patched.config,
        tuningOverrides: { listQuarantinedEventsLimit: 2 },
      };
      (instance as unknown as { cachedTuning: unknown }).cachedTuning = null;

      const page = expectValue(await instance.listQuarantinedEvents());
      expect(page.rows.map((r) => r.eventId)).toEqual(["p0", "p1"]);
      expect(page.nextCursor).toEqual({ completedAt: 1_001, eventId: "p1" });

      const next = expectValue(
        await instance.listQuarantinedEvents(page.nextCursor),
      );
      expect(next.rows.map((r) => r.eventId)).toEqual(["p2", "p3"]);
      expect(next.nextCursor).toBeNull();
    });
  });
});

describe("operator entry: requeue-quarantined-event", () => {
  it("writes the four columns, keeps the reason, mints a new token and arms the Alarm", async () => {
    const stub = await initialiseBucket(nextBucket());

    // Driven from inside the object so the re-arm can be observed: the
    // row comes back due immediately, and letting the RPC return would
    // let the wake-up fire and clear the Alarm again before the check.
    await inIdentityDirectory(stub, async (instance, state) => {
      seedQuarantined(state.storage, "q1", 1_000);
      // A DO holding only quarantined rows is disarmed by definition —
      // precisely the situation an operator re-drives in.
      await state.storage.deleteAlarm();

      expect(
        expectValue(await instance.requeueQuarantinedEvent("q1")).requeued,
      ).toBe(true);

      const row = state.storage.sql
        .exec<{
          status: string;
          next_run_at: number | null;
          attempt: number;
          completed_at: number | null;
          terminal_reason: string | null;
          owner_token: string | null;
        }>("SELECT * FROM outbox_events WHERE id = 'q1'")
        .toArray()[0];

      expect(row?.status).toBe("pending");
      // Without this the re-arm's `min()` skips the row, the claim
      // predicate misses it, and `deleteAlarm()` does not fire either.
      expect(row?.next_run_at).not.toBeNull();
      expect(row?.attempt).toBe(0);
      expect(row?.completed_at).toBeNull();
      // The only record of why it was quarantined.
      expect(row?.terminal_reason).toBe("gave up");
      // Re-minted, which closes the bearer window on any pair that had
      // already reached the Queue or the DLQ.
      expect(row?.owner_token).not.toBe(OWNER_TOKEN);

      expect(await state.storage.getAlarm()).not.toBeNull();
    });
  });

  it("reports that nothing was re-driven when the row is not quarantined", async () => {
    const stub = await initialiseBucket(nextBucket());
    expect(
      expectValue(await stub.requeueQuarantinedEvent("absent")).requeued,
    ).toBe(false);
  });
});

// Every rejection collapses to the same empty branch: the response
// reaches consumer logs and the DLQ, so a reason would disclose whether
// an address is registered.
describe("send-materials call guard", () => {
  it("answers nothing-to-send when the row does not exist", async () => {
    const stub = await initialiseBucket(nextBucket());
    const result = expectValue(
      await stub.getResetMailMaterials("absent", OWNER_TOKEN),
    );
    expect(result).toEqual({ kind: "nothing-to-send" });
  });

  it("answers nothing-to-send for a quarantined row", async () => {
    const stub = await initialiseBucket(nextBucket());
    await runInDurableObject(stub, (_instance, state) => {
      seedQuarantined(state.storage, "q1", 1_000);
    });

    expect(
      expectValue(await stub.getResetMailMaterials("q1", OWNER_TOKEN)),
    ).toEqual({ kind: "nothing-to-send" });
  });

  // `owner_token` is NULL from the `enqueueEvent` INSERT until the first
  // claim, and again from a sub-ceiling failure until the next one — both
  // common, normal states. Treating `null === null` as a match would mean
  // that knowing `event.id` is enough to pull the reset materials, and
  // `event.id` travels out through the Queue and the DLQ.
  it("treats a row whose token is NULL as a mismatch, whatever is supplied", async () => {
    const stub = await initialiseBucket(nextBucket());
    await runInDurableObject(stub, (_instance, state) => {
      state.storage.sql.exec(
        `INSERT INTO outbox_events (id, type, payload, aggregate_id, occurred_at, created_at, attempt, next_run_at, status, lease_until, owner_token, terminal_reason, completed_at)
         VALUES ('fresh', ?, '{"tokenId":"t","mailKind":"password-reset"}', 'agg', 1, 1, 0, 1000, 'pending', NULL, NULL, NULL, NULL)`,
        PASSWORD_RESET_REQUESTED,
      );
    });

    expect(
      expectValue(await stub.getResetMailMaterials("fresh", OWNER_TOKEN)),
    ).toEqual({ kind: "nothing-to-send" });
    expect(
      expectValue(
        await stub.getResetMailMaterials("fresh", null as unknown as string),
      ),
    ).toEqual({ kind: "nothing-to-send" });
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["shorter than 128 bits", "a".repeat(31)],
  ])(
    "rejects a %s owner token before comparing anything",
    async (_l, token) => {
      const stub = await initialiseBucket(nextBucket());
      await runInDurableObject(stub, (_instance, state) => {
        seedQuarantined(state.storage, "q1", 1_000);
        state.storage.sql.exec(
          "UPDATE outbox_events SET status = 'published' WHERE id = 'q1'",
        );
      });

      expect(
        expectValue(
          await stub.getResetMailMaterials("q1", token as unknown as string),
        ),
      ).toEqual({ kind: "nothing-to-send" });
    },
  );

  // `status` is deliberately not one of the three conditions: the
  // consumer calls this *after* the relay moved the row to `published`,
  // so conditioning on `publishing` would kill the whole normal path.
  // #51's material source is empty, so the answer is still
  // `nothing-to-send` — the three conditions are necessary for `send`,
  // not sufficient.
  it("passes the guard on a published row and stops at the empty material source", async () => {
    const stub = await initialiseBucket(nextBucket());
    await runInDurableObject(stub, (_instance, state) => {
      seedQuarantined(state.storage, "p1", 1_000);
      state.storage.sql.exec(
        "UPDATE outbox_events SET status = 'published', terminal_reason = NULL WHERE id = 'p1'",
      );
    });

    expect(
      expectValue(await stub.getResetMailMaterials("p1", OWNER_TOKEN)),
    ).toEqual({ kind: "nothing-to-send" });
  });
});

// The gate cannot arm the Alarm itself — it holds its exclusion by never
// awaiting, and `setAlarm()` is asynchronous — so the caller arms right
// after it returns. This path does not go through `enqueueJob`, which is
// why arming it has to be tested separately from the usecase paths.
describe("the migration gate's own job seeding", () => {
  it("arms the Alarm for the rows it seeded, and the next wake-up runs them", async () => {
    const stub = await initialiseBucket(nextBucket());
    let ranSeededJob = false;

    await inIdentityDirectory(stub, async (instance, state) => {
      await state.storage.deleteAlarm();

      const patched = instance as unknown as {
        migrationPlan: MigrationPlan;
        config: { jobRegistry?: Record<string, unknown> };
      };
      patched.migrationPlan = {
        targetVersion: 2,
        steps: [
          ...patched.migrationPlan.steps,
          {
            version: 2,
            apply: () => {},
            seedJobs: [
              {
                operationKey: "migrate-bulk:v2",
                kind: "migrate-bulk" as const,
                payload: { targetVersion: 2 },
              },
            ],
          },
        ],
      };
      patched.config = {
        ...patched.config,
        jobRegistry: {
          "migrate-bulk": async () => {
            ranSeededJob = true;
            return { kind: "finished" };
          },
        },
      };

      // Any RPC entry other than `alarm()` runs the gate; the diagnostic
      // is excluded on purpose, so the operator listing is used.
      expectValue(await instance.listQuarantinedEvents());

      expect(await state.storage.getAlarm()).not.toBeNull();
      expect(
        state.storage.sql
          .exec<{ n: number }>("SELECT count(*) AS n FROM jobs")
          .toArray()[0]?.n,
      ).toBe(1);

      // "Processed" is measured by the handler being called. A failure
      // transition would not distinguish "claimed but unhandled" from
      // "never claimed", and it is the second one this is looking for.
      await instance.alarm();
      expect(ranSeededJob).toBe(true);
    });
  });
});

describe("alarm()", () => {
  it("runs the relay pass and the jobs pass in one wake-up and re-arms from both tables", async () => {
    const stub = await initialiseBucket(nextBucket());
    let ranJob = false;

    await inIdentityDirectory(stub, async (instance, state) => {
      const patched = instance as unknown as {
        config: { jobRegistry?: Record<string, unknown> };
      };
      patched.config = {
        ...patched.config,
        jobRegistry: {
          "sweep-reset-tokens": async () => {
            ranJob = true;
            return { kind: "finished" };
          },
        },
      };

      state.storage.sql.exec(
        `INSERT INTO outbox_events (id, type, payload, aggregate_id, occurred_at, created_at, attempt, next_run_at, status, lease_until, owner_token, terminal_reason, completed_at)
         VALUES ('e1', ?, '{}', 'agg', 1, 1, 0, 1, 'pending', NULL, NULL, NULL, NULL)`,
        PASSWORD_RESET_REQUESTED,
      );
      state.storage.sql.exec(
        `INSERT INTO jobs (operation_key, kind, payload, payload_digest, attempt, next_run_at, status, lease_until, owner_token, terminal_reason, completed_at)
         VALUES ('sweep-reset-tokens', 'sweep-reset-tokens', '{}', '{}', 0, 1, 'pending', NULL, NULL, NULL, NULL)`,
      );

      await expect(instance.alarm()).resolves.toBeUndefined();

      // Both passes ran: a shared count limit would let one starve the
      // other.
      expect(ranJob).toBe(true);
      expect(
        state.storage.sql
          .exec<{ status: string }>("SELECT status FROM outbox_events")
          .toArray()[0]?.status,
      ).toBe("published");

      // Both runnable sets are empty now, so the tail disarms.
      expect(await state.storage.getAlarm()).toBeNull();
    });
  });
});

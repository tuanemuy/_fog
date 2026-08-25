import { runInDurableObject } from "cloudflare:test";
import { DELIVERY_TUNING_DEFAULTS } from "@repo/core/application/delivery/tuning";
import type {
  RpcEnvelope,
  SendMailMaterials,
  SerializedRpcError,
} from "@repo/core/application/delivery/types";
import { isSystemError } from "@repo/core/application/errors";
import type {
  IdentityDirectoryUnitOfWorkContext,
  UserDataUnitOfWorkContext,
} from "@repo/core/application/execution/unitOfWork";
import type { Logger } from "@repo/core/application/ports/logger";
import { PASSWORD_RESET_REQUESTED } from "@repo/core/domain/identity/passwordResetRequested";
import { describe, expect, it } from "vitest";
import type { StateWorkerEnv } from "../durableObjectBase";
import type { IdentityDirectoryDurableObject } from "../identityDirectoryDurableObject";
import type { ResetMailMaterialSource } from "../resetMailMaterials";
import type { MigrationPlan } from "../schema/plan";
import type { UserDataMigrationJobKind } from "../schema/userData";
import {
  countRows,
  identityStub,
  inIdentityDirectory,
  initialiseBucket,
  initialiseUserData,
  inUserData,
  nextBucket,
  nextUserId,
  seamOf,
  userDataStub,
} from "./helpers";

function expectError<T>(envelope: RpcEnvelope<T>): SerializedRpcError {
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

const LIVE_TOKEN_ID = "live-token";
const MATERIAL = {
  to: "recipient@example.test",
  resetToken: "raw-reset-token",
} as const;

function expectSend(
  materials: SendMailMaterials,
): Extract<SendMailMaterials, { kind: "send" }> {
  expect(materials.kind).toBe("send");
  if (materials.kind !== "send") throw new Error("expected a send response");
  return materials;
}

/**
 * Seeds a row in the state the consumer actually calls in: the relay has
 * already published it, so `status` is `published` and the `owner_token`
 * it was claimed with is still on the row.
 */
function seedPublished(
  storage: DurableObjectStorage,
  id: string,
  tokenId: string,
): void {
  storage.sql.exec(
    `INSERT INTO outbox_events (id, type, payload, aggregate_id, occurred_at, created_at, attempt, next_run_at, status, lease_until, owner_token, terminal_reason, completed_at)
     VALUES (?, ?, ?, 'window-key', 1, 2, 0, NULL, 'published', NULL, ?, NULL, 3000)`,
    id,
    PASSWORD_RESET_REQUESTED,
    JSON.stringify({ tokenId, mailKind: "password-reset" }),
    OWNER_TOKEN,
  );
}

// The seam #12 fills with the real tables. Injecting it is what lets the
// `send` branch — the guard's sufficient condition — be measured at the
// contract level here, while `EmptyResetMailMaterialSource` keeps the
// production answer at `nothing-to-send`.
function withMaterialFor(
  instance: IdentityDirectoryDurableObject,
  tokenId: string,
): void {
  (
    instance as unknown as { materialSource: ResetMailMaterialSource }
  ).materialSource = {
    resolve: (asked) => (asked === tokenId ? { ...MATERIAL } : null),
  };
}

function eraseDerivationKey(instance: IdentityDirectoryDurableObject): void {
  const patched = instance as unknown as { env: StateWorkerEnv };
  Object.defineProperty(patched, "env", {
    value: { ...patched.env, PROVIDER_IDEMPOTENCY_KEY: undefined },
    configurable: true,
  });
}

/**
 * Swaps the instance's `ctx` for one whose `setAlarm` always rejects,
 * leaving every other storage call on the real object. Nothing else can
 * make `setAlarm` fail inside miniflare.
 */
function failSetAlarm(instance: object, state: DurableObjectState): void {
  const storage = new Proxy(state.storage, {
    get(target, property, receiver) {
      if (property === "setAlarm") {
        return () => Promise.reject(new Error("storage unavailable"));
      }
      const value = Reflect.get(target, property, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  Object.defineProperty(instance, "ctx", {
    value: { storage },
    configurable: true,
  });
}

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
  it("refuses every RPC entry except the diagnostic (TC-outboxDelivery-021)", async () => {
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
  it("re-arms at the fixed interval and never reaches the relay (TC-outboxDelivery-020)", async () => {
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

  // "Never throws" covers the re-arm the fail-closed branch itself
  // issues. A DO that let this escape would surface a storage blip as an
  // unhandled rejection out of `alarm()`; the Alarm is still armed from
  // step (1) or from whatever armed it before, so the next wake-up
  // retries the gate.
  it("does not throw when the fail-closed re-arm is what fails (TC-outboxDelivery-020)", async () => {
    const stub = await initialiseBucket(nextBucket());

    await inIdentityDirectory(stub, async (instance, state) => {
      state.storage.sql.exec(
        `INSERT INTO outbox_events (id, type, payload, aggregate_id, occurred_at, created_at, attempt, next_run_at, status, lease_until, owner_token, terminal_reason, completed_at)
         VALUES ('stuck', ?, '{}', 'agg', 1, 1, 0, 1000, 'pending', NULL, NULL, NULL, NULL)`,
        PASSWORD_RESET_REQUESTED,
      );
      state.storage.sql.exec("UPDATE _meta SET schema_version = 99");
      failSetAlarm(instance, state);

      await expect(instance.alarm()).resolves.toBeUndefined();
    });
  });
});

// The unit-of-work seam is the only write path into a DO, so it carries
// the gate itself: an entry written as
// `envelope(() => this.runUnitOfWork(...))` fails closed with nothing
// added on its side.
describe("the schema gate on the unit-of-work seam", () => {
  it("refuses a unit of work on a DO ahead of the code, writing no row", async () => {
    const stub = await initialiseBucket(nextBucket());

    await inIdentityDirectory(stub, async (instance, state) => {
      state.storage.sql.exec("UPDATE _meta SET schema_version = 99");

      let caught: unknown;
      try {
        await seamOf<IdentityDirectoryUnitOfWorkContext>(
          instance,
        ).runUnitOfWork((ctx) =>
          ctx.enqueueJob({
            operationKey: "sweep-reset-tokens",
            kind: "sweep-reset-tokens",
            payload: {},
            nextRunAt: new Date(Date.now() + 60_000),
          }),
        );
      } catch (error) {
        caught = error;
      }

      expect(isSystemError(caught)).toBe(true);
      expect(isSystemError(caught) && caught.code).toBe("SCHEMA_VERSION_AHEAD");
      expect(countRows(state.storage, "jobs")).toBe(0);
      expect(countRows(state.storage, "outbox_events")).toBe(0);
    });
  });

  // Both the RPC entry and the seam run the gate, so the duplication has
  // to cost nothing: no re-application of a step the stored
  // `schema_version` already covers. A bucket is driven from empty, so
  // the seam's own call is what has to create the tables its unit of work
  // then writes to.
  it("stays idempotent across the entry and repeated seam calls", async () => {
    const locator = nextBucket();
    const stub = identityStub(locator);

    await inIdentityDirectory(stub, async (instance, state) => {
      const seam = seamOf<IdentityDirectoryUnitOfWorkContext>(instance);
      const enqueue = (operationKey: string) =>
        seam.runUnitOfWork((ctx) =>
          ctx.enqueueJob({
            operationKey,
            kind: "sweep-reset-tokens",
            payload: {},
            nextRunAt: new Date(Date.now() + 60_000),
          }),
        );

      await enqueue("first");
      expectValue(await instance.listQuarantinedEvents());
      await enqueue("second");

      const meta = state.storage.sql
        .exec<{ n: number; schema_version: number; self_locator: string }>(
          "SELECT count(*) AS n, schema_version, self_locator FROM _meta",
        )
        .toArray()[0];
      expect(meta).toEqual({ n: 1, schema_version: 1, self_locator: locator });
      expect(countRows(state.storage, "jobs")).toBe(2);
    });
  });

  // The User Data class may not initialise itself, so the same seam has
  // to answer an uninitialised DO without creating one.
  it("refuses a unit of work on an uninitialised User Data DO", async () => {
    const stub = userDataStub(nextUserId());

    await inUserData(stub, async (instance, state) => {
      let caught: unknown;
      try {
        await seamOf<UserDataUnitOfWorkContext>(instance).runUnitOfWork((ctx) =>
          ctx.recordOperation({
            operationId: "op-gate",
            kind: "signup",
            payload: {},
            phase: "started",
          }),
        );
      } catch (error) {
        caught = error;
      }

      expect(isSystemError(caught) && caught.code).toBe("NOT_INITIALIZED");
      const tables = state.storage.sql
        .exec<{ n: number }>(
          "SELECT count(*) AS n FROM sqlite_master WHERE type = 'table'",
        )
        .toArray()[0];
      expect(tables?.n).toBe(0);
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
  it("returns six columns, oldest first, bounded, with a usable continuation (TC-outboxDelivery-015)", async () => {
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

    const rest = expectValue(
      await stub.listQuarantinedEvents({ completedAt: 1_000, eventId: "q1" }),
    );
    expect(rest.rows.map((r) => r.eventId)).toEqual(["q2", "q3"]);
  });

  it("truncates at the page size and hands back a cursor for the rest (TC-outboxDelivery-015)", async () => {
    const locator = nextBucket();
    const stub = await initialiseBucket(locator);

    await inIdentityDirectory(stub, async (instance, state) => {
      for (let i = 0; i < 4; i += 1) {
        seedQuarantined(state.storage, `p${i}`, 1_000 + i);
      }
      // What is under test is that paging happens at the declared limit,
      // whatever it is — so the test overrides the limit instead of
      // seeding 50 rows against the declared one. Reading the declared
      // value here would tie an assertion about behaviour to a number
      // operations is free to move.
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
  it("writes the four columns, keeps the reason, mints a new token and arms the Alarm (TC-outboxDelivery-016)", async () => {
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
  it("answers nothing-to-send when the row does not exist (TC-outboxDelivery-018)", async () => {
    const stub = await initialiseBucket(nextBucket());
    const result = expectValue(
      await stub.getResetMailMaterials("absent", OWNER_TOKEN),
    );
    expect(result).toEqual({ kind: "nothing-to-send" });
  });

  it("answers nothing-to-send for a quarantined row (TC-outboxDelivery-014)", async () => {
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
  it("treats a row whose token is NULL as a mismatch, whatever is supplied (TC-outboxDelivery-027)", async () => {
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
    "rejects a %s owner token before comparing anything (TC-outboxDelivery-027)",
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
  // The production material source is empty, so the answer is still
  // `nothing-to-send` — the three conditions are necessary for `send`,
  // not sufficient.
  it("passes the guard on a published row and stops at the empty material source (TC-outboxDelivery-023)", async () => {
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

  // A missing derivation key is a deployment fault rather than an answer,
  // and the kind of the response must not depend on whether the material
  // is there — otherwise a misconfigured bucket answers `SystemError` for
  // registered addresses and `nothing-to-send` for the rest, which is the
  // enumeration the single empty branch exists to prevent.
  it("fails the same way with and without live material when the derivation key is missing", async () => {
    const stub = await initialiseBucket(nextBucket());

    await inIdentityDirectory(stub, async (instance, state) => {
      seedPublished(state.storage, "with-material", LIVE_TOKEN_ID);
      seedPublished(state.storage, "without-material", "other-token");
      withMaterialFor(instance, LIVE_TOKEN_ID);
      eraseDerivationKey(instance);

      for (const eventId of ["with-material", "without-material", "absent"]) {
        expect(
          expectError(
            await instance.getResetMailMaterials(eventId, OWNER_TOKEN),
          ).code,
        ).toBe("CONFIGURATION_ERROR");
      }
    });
  });
});

// The sufficient condition: the guard passed *and* the source has live
// material. What is measured here is the response contract itself — the
// three items and the determinism of the key — because none of it is
// expressible as a type.
describe("send-materials response", () => {
  it("carries the recipient, the raw token and a key derived from event.id (TC-outboxDelivery-022)", async () => {
    const stub = await initialiseBucket(nextBucket());

    await inIdentityDirectory(stub, async (instance, state) => {
      seedPublished(state.storage, "s1", LIVE_TOKEN_ID);
      withMaterialFor(instance, LIVE_TOKEN_ID);

      const sent = expectSend(
        expectValue(await instance.getResetMailMaterials("s1", OWNER_TOKEN)),
      );
      expect(sent.to).toBe(MATERIAL.to);
      expect(sent.resetToken).toBe(MATERIAL.resetToken);
      expect(sent.providerIdempotencyKey.length).toBeGreaterThan(0);
      // Three items and the discriminator: a fourth would be a channel
      // the consumer is not supposed to have.
      expect(Object.keys(sent).sort()).toEqual([
        "kind",
        "providerIdempotencyKey",
        "resetToken",
        "to",
      ]);

      // The key is handed back, not written down: it is a column on no
      // table, and the row still holds nothing but the opaque `tokenId`.
      const stored = JSON.stringify(
        state.storage.sql.exec("SELECT * FROM outbox_events").toArray(),
      );
      expect(stored).not.toContain(sent.providerIdempotencyKey);
      expect(stored).not.toContain(MATERIAL.to);
      expect(stored).not.toContain(MATERIAL.resetToken);
    });
  });

  // Determinism is what makes a redelivery of the same event produce the
  // same key, which is how the provider suppresses the duplicate. A key
  // mixed with a clock or a counter would pass every other assertion.
  it("derives the same key for one event.id and a different one for another", async () => {
    const stub = await initialiseBucket(nextBucket());

    await inIdentityDirectory(stub, async (instance, state) => {
      seedPublished(state.storage, "s1", LIVE_TOKEN_ID);
      seedPublished(state.storage, "s2", LIVE_TOKEN_ID);
      withMaterialFor(instance, LIVE_TOKEN_ID);

      const keyOf = async (eventId: string): Promise<string> =>
        expectSend(
          expectValue(
            await instance.getResetMailMaterials(eventId, OWNER_TOKEN),
          ),
        ).providerIdempotencyKey;

      const first = await keyOf("s1");
      expect(await keyOf("s1")).toBe(first);
      expect(await keyOf("s2")).not.toBe(first);
    });
  });
});

// The envelope reaches the request Worker's logger and tracing before any
// client-facing redaction, so it is bound by the same hygiene rule as a
// `terminal_reason` — and by the same projection. The throw is planted in
// the one entry that handles the delivery material, which is where a mail
// provider's SDK would be the one writing the `message`.
describe("the RPC envelope's failure projection", () => {
  function throwFromMaterialSource(
    instance: IdentityDirectoryDurableObject,
    thrown: unknown,
  ): void {
    (
      instance as unknown as { materialSource: ResetMailMaterialSource }
    ).materialSource = {
      resolve: () => {
        throw thrown;
      },
    };
  }

  it("carries the code and the error name, never the thrown message", async () => {
    const stub = await initialiseBucket(nextBucket());

    await inIdentityDirectory(stub, async (instance, state) => {
      seedPublished(state.storage, "s1", LIVE_TOKEN_ID);
      throwFromMaterialSource(
        instance,
        new TypeError(
          `rejected request to ${MATERIAL.to} with ${MATERIAL.resetToken}`,
        ),
      );

      const error = expectError(
        await instance.getResetMailMaterials("s1", OWNER_TOKEN),
      );

      // What an operator triages on survives the projection.
      expect(error.kind).toBe("system");
      expect(error.code).toBe("UNCLASSIFIED_ERROR");
      expect(error.message).toBe("TypeError");
      expect(JSON.stringify(error)).not.toContain(MATERIAL.to);
      expect(JSON.stringify(error)).not.toContain(MATERIAL.resetToken);
    });
  });

  it("falls back to a fixed phrase for a thrown value that is not an Error", async () => {
    const stub = await initialiseBucket(nextBucket());

    await inIdentityDirectory(stub, async (instance, state) => {
      seedPublished(state.storage, "s2", LIVE_TOKEN_ID);
      throwFromMaterialSource(instance, MATERIAL.to);

      const error = expectError(
        await instance.getResetMailMaterials("s2", OWNER_TOKEN),
      );

      expect(error.code).toBe("UNCLASSIFIED_ERROR");
      expect(error.message).toBe("Durable Object entry failed");
      expect(JSON.stringify(error)).not.toContain(MATERIAL.to);
    });
  });

  it("keeps a CodedError's own serialized form", async () => {
    const stub = await initialiseBucket(nextBucket());
    await runInDurableObject(stub, (_instance, state) => {
      state.storage.sql.exec("UPDATE _meta SET schema_version = 99");
    });

    const error = expectError(await stub.listQuarantinedEvents());
    expect(error.code).toBe("SCHEMA_VERSION_AHEAD");
    expect(error.message.length).toBeGreaterThan(0);
  });
});

// What decides where a memo RPC input is measured is not whether it is a
// value object — `limit`, `keyword` and `direction` are not either — but
// whether a bad value raises. `dateMs` is the one that does not: an
// unusable instant becomes an invalid `Date`, binds as `NULL` and answers
// with an empty page, so only a check at the entry separates it from a
// date nothing was written on. `limit` always reaches `ValidationError`,
// so the repository is deep enough for it, except in
// `readTimelineAroundMemo`, where an absent or trashed target returns
// before the repository sees it and the check moves to the entry.
describe("the date jump's RPC entry", () => {
  it.each([
    ["NaN", Number.NaN],
    ["an infinity", Number.POSITIVE_INFINITY],
    ["a finite value past the Date range", 1e20],
  ])("refuses %s as dateMs", async (_label, dateMs) => {
    const stub = await initialiseUserData(nextUserId());

    const error = expectError(
      await stub.readTimelineAroundDate({ dateMs, limit: 20, keyword: null }),
    );

    expect(error.kind).toBe("validation");
    expect(error.code).toBe("INVALID_RPC_INPUT");
  });

  it("answers for a usable instant", async () => {
    const stub = await initialiseUserData(nextUserId());

    const around = expectValue(
      await stub.readTimelineAroundDate({
        dateMs: Date.UTC(2026, 0, 1),
        limit: 20,
        keyword: null,
      }),
    );

    expect(around.items).toEqual([]);
    expect(around.olderCursor).toBeNull();
    expect(around.newerCursor).toBeNull();
  });
});

// The gate cannot arm the Alarm itself — it holds its exclusion by never
// awaiting, and `setAlarm()` is asynchronous — so the caller arms right
// after it returns. This path does not go through `enqueueJob`, which is
// why arming it has to be tested separately from the usecase paths.
describe("the migration gate's own job seeding", () => {
  // Driven on the User Data DO because `migrate-bulk` is on that class's
  // `jobs.kind` roster and on no other.
  it("arms the Alarm for the rows it seeded, and the next wake-up runs them (TC-outboxDelivery-028)", async () => {
    const stub = await initialiseUserData(nextUserId());
    let ranSeededJob = false;

    await inUserData(stub, async (instance, state) => {
      await state.storage.deleteAlarm();

      const patched = instance as unknown as {
        migrationPlan: MigrationPlan<UserDataMigrationJobKind>;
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

function seedPendingEvent(storage: DurableObjectStorage, id: string): void {
  storage.sql.exec(
    `INSERT INTO outbox_events (id, type, payload, aggregate_id, occurred_at, created_at, attempt, next_run_at, status, lease_until, owner_token, terminal_reason, completed_at)
     VALUES (?, ?, '{}', 'agg', 1, 1, 0, 1, 'pending', NULL, NULL, NULL, NULL)`,
    id,
    PASSWORD_RESET_REQUESTED,
  );
}

function seedPendingJob(storage: DurableObjectStorage, key: string): void {
  storage.sql.exec(
    `INSERT INTO jobs (operation_key, kind, payload, payload_digest, attempt, next_run_at, status, lease_until, owner_token, terminal_reason, completed_at)
     VALUES (?, 'sweep-reset-tokens', '{}', '{}', 0, 1, 'pending', NULL, NULL, NULL, NULL)`,
    key,
  );
}

function publishedCount(storage: DurableObjectStorage): number {
  return (
    storage.sql
      .exec<{ n: number }>(
        "SELECT count(*) AS n FROM outbox_events WHERE status = 'published'",
      )
      .toArray()[0]?.n ?? 0
  );
}

/**
 * Installs a job handler and, optionally, narrower per-pass limits.
 *
 * The tests below shrink the per-pass limits rather than seeding the
 * declared number of rows: what they assert is that a pass stops at its
 * limit, which is true of any limit, and seeding against the declared
 * one would make them fail whenever operations moves it.
 * `cachedTuning` is cleared because the entry caches on first use.
 */
function patchRunner(
  instance: IdentityDirectoryDurableObject,
  onJob: () => void,
  tuningOverrides?: Record<string, number>,
): void {
  const patched = instance as unknown as {
    config: {
      jobRegistry?: Record<string, unknown>;
      tuningOverrides?: Record<string, number>;
    };
    cachedTuning: unknown;
  };
  patched.config = {
    ...patched.config,
    ...(tuningOverrides ? { tuningOverrides } : {}),
    jobRegistry: {
      "sweep-reset-tokens": async () => {
        onJob();
        return { kind: "finished" };
      },
    },
  };
  patched.cachedTuning = null;
}

describe("alarm()", () => {
  it("runs the relay pass and the jobs pass in one wake-up and re-arms from both tables (TC-outboxDelivery-025)", async () => {
    const stub = await initialiseBucket(nextBucket());
    let ranJob = false;

    await inIdentityDirectory(stub, async (instance, state) => {
      patchRunner(instance, () => {
        ranJob = true;
      });
      seedPendingEvent(state.storage, "e1");
      seedPendingJob(state.storage, "sweep-reset-tokens");

      await expect(instance.alarm()).resolves.toBeUndefined();

      expect(ranJob).toBe(true);
      expect(publishedCount(state.storage)).toBe(1);

      // Both runnable sets are empty now, so the tail disarms.
      expect(await state.storage.getAlarm()).toBeNull();
    });
  });

  // Each pass holds its own count limit, so a backlog in one cannot
  // starve the other. Both directions are driven with the *other* table
  // holding a single row and the limited table holding more rows than its
  // limit: an implementation sharing one budget spends it on whichever
  // pass runs first and leaves the other pass with nothing.
  it("publishes the outbox row even when the jobs pass is cut off by its own limit (TC-outboxDelivery-025)", async () => {
    const stub = await initialiseBucket(nextBucket());
    let ranJobs = 0;

    await inIdentityDirectory(stub, async (instance, state) => {
      patchRunner(
        instance,
        () => {
          ranJobs += 1;
        },
        { jobsMaxJobsPerPass: 1 },
      );
      seedPendingJob(state.storage, "job-1");
      seedPendingJob(state.storage, "job-2");
      seedPendingEvent(state.storage, "e1");

      await expect(instance.alarm()).resolves.toBeUndefined();

      expect(ranJobs).toBe(1);
      expect(publishedCount(state.storage)).toBe(1);
      // The job left over keeps the DO armed.
      expect(await state.storage.getAlarm()).not.toBeNull();
    });
  });

  it("runs the job even when the relay pass is cut off by its own limit (TC-outboxDelivery-025)", async () => {
    const stub = await initialiseBucket(nextBucket());
    let ranJobs = 0;

    await inIdentityDirectory(stub, async (instance, state) => {
      patchRunner(
        instance,
        () => {
          ranJobs += 1;
        },
        { relayMaxRowsPerPass: 1 },
      );
      seedPendingEvent(state.storage, "e1");
      seedPendingEvent(state.storage, "e2");
      seedPendingJob(state.storage, "job-1");

      await expect(instance.alarm()).resolves.toBeUndefined();

      expect(publishedCount(state.storage)).toBe(1);
      expect(ranJobs).toBe(1);
      expect(await state.storage.getAlarm()).not.toBeNull();
    });
  });
});

// Every write past the claim is CAS'd on the claim token, and zero rows
// means somebody else holds the row now. These two drive that loss on
// purpose — the handler / the publish takes the lease over mid-flight —
// so that reading the write back is what the assertions rest on.
describe("the CAS read-back on the claim token", () => {
  it("does not take a job completion that matched no row as done", async () => {
    const stub = await initialiseBucket(nextBucket());
    const warnings: string[] = [];

    await inIdentityDirectory(stub, async (instance, state) => {
      const patched = instance as unknown as {
        config: { jobRegistry?: Record<string, unknown>; logger: Logger };
        cachedTuning: unknown;
      };
      patched.config = {
        ...patched.config,
        logger: collectWarnings(patched.config.logger, warnings),
        jobRegistry: {
          "sweep-reset-tokens": async () => {
            takeLeaseOver(state.storage, "jobs", "operation_key", "job-1");
            return { kind: "finished" };
          },
        },
      };
      patched.cachedTuning = null;
      seedPendingJob(state.storage, "job-1");

      await expect(instance.alarm()).resolves.toBeUndefined();

      expect(statusOf(state.storage, "jobs", "operation_key", "job-1")).toBe(
        "running",
      );
      expect(warnings).toEqual(["Job bookkeeping matched no row"]);
    });
  });

  it("does not take an outbox finalize that matched no row as published", async () => {
    const stub = await initialiseBucket(nextBucket());
    const warnings: string[] = [];

    await inIdentityDirectory(stub, async (instance, state) => {
      const patched = instance as unknown as {
        env: StateWorkerEnv;
        config: { logger: Logger };
      };
      patched.config = {
        ...patched.config,
        logger: collectWarnings(patched.config.logger, warnings),
      };
      patched.env = {
        ...patched.env,
        EVENTS_QUEUE: {
          send: async () => {
            takeLeaseOver(state.storage, "outbox_events", "id", "e1");
          },
        } as unknown as StateWorkerEnv["EVENTS_QUEUE"],
      };
      seedPendingEvent(state.storage, "e1");

      await expect(instance.alarm()).resolves.toBeUndefined();

      expect(publishedCount(state.storage)).toBe(0);
      expect(statusOf(state.storage, "outbox_events", "id", "e1")).toBe(
        "publishing",
      );
      expect(warnings).toEqual(["Outbox bookkeeping matched no row"]);
    });
  });
});

function collectWarnings(logger: Logger, sink: string[]): Logger {
  return {
    ...logger,
    warn: (message) => {
      sink.push(message);
    },
  };
}

// A later claim would mint its own token; writing one directly is the
// same observable state without a second wake-up.
function takeLeaseOver(
  storage: DurableObjectStorage,
  table: string,
  keyColumn: string,
  key: string,
): void {
  storage.sql.exec(
    `UPDATE ${table} SET owner_token = 'taken-over' WHERE ${keyColumn} = ?`,
    key,
  );
}

function statusOf(
  storage: DurableObjectStorage,
  table: string,
  keyColumn: string,
  key: string,
): string | undefined {
  return storage.sql
    .exec<{ status: string }>(
      `SELECT status FROM ${table} WHERE ${keyColumn} = ?`,
      key,
    )
    .toArray()[0]?.status;
}

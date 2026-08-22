import { runInDurableObject } from "cloudflare:test";
import type { IdentityDirectoryUnitOfWorkContext } from "@repo/core/application/execution/unitOfWork";
import type { EventDraft } from "@repo/core/domain/common/event";
import {
  PASSWORD_RESET_REQUESTED,
  type PasswordResetRequestedEvent,
} from "@repo/core/domain/identity/passwordResetRequested";
import { describe, expect, it } from "vitest";
import { hasRunnableRows, nextAlarmTime, rearm } from "../alarmSchedule";
import { initialiseBucket, nextBucket, seamOf } from "./helpers";

const FAR_FUTURE = Date.now() + 3_600_000;

function seedJob(
  storage: DurableObjectStorage,
  key: string,
  status: string,
  nextRunAt: number | null,
  leaseUntil: number | null,
): void {
  storage.sql.exec(
    `INSERT INTO jobs (operation_key, kind, payload, payload_digest, attempt, next_run_at, status, lease_until, owner_token, terminal_reason, completed_at)
     VALUES (?, 'purge-trash', '{}', '{}', 0, ?, ?, ?, NULL, NULL, NULL)`,
    key,
    nextRunAt,
    status,
    leaseUntil,
  );
}

function seedEvent(
  storage: DurableObjectStorage,
  id: string,
  status: string,
  nextRunAt: number | null,
  leaseUntil: number | null,
): void {
  storage.sql.exec(
    `INSERT INTO outbox_events (id, type, payload, aggregate_id, occurred_at, created_at, attempt, next_run_at, status, lease_until, owner_token, terminal_reason, completed_at)
     VALUES (?, ?, '{}', 'agg', 1, 1, 0, ?, ?, ?, NULL, NULL, NULL)`,
    id,
    PASSWORD_RESET_REQUESTED,
    nextRunAt,
    status,
    leaseUntil,
  );
}

// One Alarm multiplexes two tables. The wake-up is the composition of
// four minima, each resolvable from a declared index; issuing
// `min(max(next_run_at, lease_until))` as one statement would scan the
// runnable set on every wake-up instead.
describe("nextAlarmTime", () => {
  it("takes the minimum across both tables and both row states (TC-outboxDelivery-006)", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, (_instance, state) => {
      seedJob(state.storage, "j-pending", "pending", 4_000, null);
      seedJob(state.storage, "j-running", "running", 1_000, 9_000);
      seedEvent(state.storage, "e-pending", "pending", 3_000, null);
      seedEvent(state.storage, "e-publishing", "publishing", 1_000, 7_000);

      // The leased rows count by `lease_until` (9_000 / 7_000), not by
      // their past `next_run_at` — otherwise a DO holding only claimed
      // rows would wake on a past time, claim nothing and re-arm on the
      // same time forever.
      expect(nextAlarmTime(state.storage)).toBe(3_000);
    });
  });

  it("counts a leased row by its lease, not its past due time (TC-outboxDelivery-007)", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, (_instance, state) => {
      seedEvent(state.storage, "e-leased", "publishing", 1_000, 8_000);
      expect(nextAlarmTime(state.storage)).toBe(8_000);
    });
  });

  it("is null exactly when both runnable sets are empty (TC-outboxDelivery-006)", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, (_instance, state) => {
      seedJob(state.storage, "j-done", "done", null, null);
      seedEvent(state.storage, "e-quarantined", "quarantined", null, null);

      expect(hasRunnableRows(state.storage)).toBe(false);
      expect(nextAlarmTime(state.storage)).toBeNull();
    });
  });

  // The runnable set is defined by `status` alone. Folding
  // `next_run_at <= now` into it would let a DO holding only not-yet-due
  // rows satisfy the `deleteAlarm()` condition and never wake again.
  it("counts a not-yet-due row as runnable (TC-outboxDelivery-006)", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, (_instance, state) => {
      seedJob(state.storage, "j-future", "pending", FAR_FUTURE, null);
      expect(hasRunnableRows(state.storage)).toBe(true);
      expect(nextAlarmTime(state.storage)).toBe(FAR_FUTURE);
    });
  });
});

describe("rearm", () => {
  it("arms the composed minimum and disarms once both sets are empty (TC-outboxDelivery-006)", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, async (_instance, state) => {
      seedJob(state.storage, "j", "pending", FAR_FUTURE, null);
      await rearm(state.storage);
      expect(await state.storage.getAlarm()).toBe(FAR_FUTURE);

      state.storage.sql.exec(
        "UPDATE jobs SET status = 'done', next_run_at = NULL, completed_at = 1",
      );
      await rearm(state.storage);
      expect(await state.storage.getAlarm()).toBeNull();
    });
  });
});

// The rule's scope is the fact that a runnable row was added, not a
// closed list of callers — and the subject that arms is production code,
// the DO base class's unit-of-work seam, not the test.
describe("whoever adds a runnable row arms the Alarm", () => {
  it("arms after `enqueueEvent` on a DO that was disarmed (TC-outboxDelivery-028)", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, async (instance, state) => {
      await state.storage.deleteAlarm();
      expect(await state.storage.getAlarm()).toBeNull();

      const draft: EventDraft<PasswordResetRequestedEvent> = {
        type: PASSWORD_RESET_REQUESTED,
        payload: { tokenId: "t", mailKind: "password-reset" },
        occurredAt: new Date(),
        aggregateId: "agg",
      };
      await seamOf<IdentityDirectoryUnitOfWorkContext>(instance).runUnitOfWork(
        (ctx) => ctx.enqueueEvent([draft]),
      );

      expect(await state.storage.getAlarm()).not.toBeNull();
    });
  });

  it("arms after `enqueueJob` on a DO that was disarmed (TC-outboxDelivery-028)", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, async (instance, state) => {
      await state.storage.deleteAlarm();

      await seamOf<IdentityDirectoryUnitOfWorkContext>(instance).runUnitOfWork(
        (ctx) =>
          ctx.enqueueJob({
            operationKey: "sweep-reset-tokens",
            kind: "sweep-reset-tokens",
            payload: {},
            nextRunAt: new Date(FAR_FUTURE),
          }),
      );

      expect(await state.storage.getAlarm()).toBe(FAR_FUTURE);
    });
  });

  // A unit of work that rolled back wrote no row, so it must not leave an
  // Alarm armed for work that does not exist.
  it("does not arm when the unit of work rolled back", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, async (instance, state) => {
      await state.storage.deleteAlarm();
      const seam = seamOf<IdentityDirectoryUnitOfWorkContext>(instance);

      await expect(
        seam.runUnitOfWork((ctx) => {
          ctx.enqueueJob({
            operationKey: "sweep-reservations",
            kind: "sweep-reservations",
            payload: {},
            nextRunAt: new Date(FAR_FUTURE),
          });
          throw new Error("rolled back");
        }),
      ).rejects.toThrow("rolled back");

      expect(await state.storage.getAlarm()).toBeNull();
    });
  });
});

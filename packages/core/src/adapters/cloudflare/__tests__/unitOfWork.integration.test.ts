import { runInDurableObject } from "cloudflare:test";
import { isConflictError } from "@repo/core/application/errors";
import type {
  IdentityDirectoryUnitOfWorkContext,
  IdentityDirectoryUnitOfWorkProvider,
  UserDataUnitOfWorkContext,
} from "@repo/core/application/execution/unitOfWork";
import type { EventDraft } from "@repo/core/domain/common/event";
import {
  PASSWORD_RESET_REQUESTED,
  type PasswordResetRequestedEvent,
} from "@repo/core/domain/identity/passwordResetRequested";
import { describe, expect, it } from "vitest";
import {
  countRows,
  initialiseBucket,
  initialiseUserData,
  nextBucket,
  nextUserId,
  seamOf,
} from "./helpers";

const OCCURRED_AT = new Date("2026-01-01T00:00:00.000Z");
const SOON = new Date(Date.now() + 60_000);

// Annotated rather than inferred: the annotation is what makes the
// domain's payload type the one place the field names are decided —
// renaming `tokenId` there turns this red instead of leaving a draft that
// silently no longer matches.
const draft = (tokenId: string): EventDraft<PasswordResetRequestedEvent> => ({
  type: PASSWORD_RESET_REQUESTED,
  payload: { tokenId, mailKind: "password-reset" },
  occurredAt: OCCURRED_AT,
  aggregateId: "window-key",
});

// The conditional return type on `run` is the entirety of "no `await`
// inside a transaction": nothing at runtime turns an `async` callback
// away, so widening the signature back to a promise-returning form would
// leave every other test in the repository green. The callback below is
// never invoked — what is under test is that the call does not compile.
describe("the canonical `run` signature", () => {
  it("type-rejects an `async` callback", () => {
    const rejected = (provider: IdentityDirectoryUnitOfWorkProvider) => {
      // @ts-expect-error An `async` callback must not type-check.
      provider.run(async () => {});
    };
    expect(typeof rejected).toBe("function");
  });
});

// The two guarantees below live entirely in the type, exactly as `run`'s
// does: nothing at runtime turns a wrong draft away, and the row counts
// asserted further down are counting a table nobody wrote to. Both
// callbacks are never invoked — what is under test is that the call does
// not compile.
describe("the event roster and payload carried by the type", () => {
  it("type-rejects a draft on the User Data context", () => {
    const rejected = (ctx: UserDataUnitOfWorkContext) => {
      // @ts-expect-error The User Data DO declares zero event types, so `[]` is the only accepted argument.
      ctx.enqueueEvent([draft("token-3")]);
      ctx.enqueueEvent([]);
    };
    expect(typeof rejected).toBe("function");
  });

  it("type-rejects a payload field the domain did not declare", () => {
    const rejected = (ctx: IdentityDirectoryUnitOfWorkContext) => {
      ctx.enqueueEvent([
        {
          type: PASSWORD_RESET_REQUESTED,
          payload: {
            tokenId: "token-4",
            mailKind: "password-reset",
            // @ts-expect-error DOM-identity-046 — the payload carries `tokenId` and `mailKind` and nothing else.
            email: "user@example.com",
          },
          occurredAt: OCCURRED_AT,
          aggregateId: "window-key",
        },
      ]);
    };
    expect(typeof rejected).toBe("function");
  });
});

// Three points — business data, the FTS5 projection and the event row —
// cannot be observed together in any DO class today: the projection
// exists only in the User Data DO, and the one defined event type is
// emitted only by the Identity Directory. So each class is measured with
// everything it does have, and two elements are the minimum for
// atomicity to mean anything at all.
//
// The User Data DO's `outbox_events` is deliberately left empty even in
// tests: zero event types are declared for that class, and writing one
// here would break that as an enumeration.
describe("atomicity of a unit of work — User Data DO", () => {
  it("commits the operations row and the job row together", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, async (instance, state) => {
      await seamOf<UserDataUnitOfWorkContext>(instance).runUnitOfWork((ctx) => {
        ctx.recordOperation({
          operationId: "op-1",
          kind: "signup",
          payload: { step: 1 },
          phase: "started",
        });
        ctx.enqueueJob({
          operationKey: "purge-trash",
          kind: "purge-trash",
          payload: { target: "trash" },
          nextRunAt: SOON,
        });
      });

      expect(countRows(state.storage, "operations")).toBe(1);
      expect(countRows(state.storage, "jobs")).toBe(1);
      expect(countRows(state.storage, "outbox_events")).toBe(0);
    });
  });

  it("rolls both back when the callback fails after writing them", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, async (instance, state) => {
      const seam = seamOf<UserDataUnitOfWorkContext>(instance);
      await expect(
        seam.runUnitOfWork((ctx) => {
          ctx.recordOperation({
            operationId: "op-2",
            kind: "signup",
            payload: {},
            phase: "started",
          });
          ctx.enqueueJob({
            operationKey: "purge-trash",
            kind: "purge-trash",
            payload: {},
            nextRunAt: SOON,
          });
          throw new Error("business write failed");
        }),
      ).rejects.toThrow("business write failed");

      expect(countRows(state.storage, "operations")).toBe(0);
      expect(countRows(state.storage, "jobs")).toBe(0);
    });
  });
});

describe("atomicity of a unit of work — Identity Directory DO", () => {
  it("commits the event row and the job row together", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, async (instance, state) => {
      await seamOf<IdentityDirectoryUnitOfWorkContext>(instance).runUnitOfWork(
        (ctx) => {
          ctx.enqueueEvent([draft("token-1")]);
          ctx.enqueueJob({
            operationKey: "sweep-reset-tokens",
            kind: "sweep-reset-tokens",
            payload: {},
            nextRunAt: SOON,
          });
        },
      );

      expect(countRows(state.storage, "outbox_events")).toBe(1);
      expect(countRows(state.storage, "jobs")).toBe(1);
    });
  });

  // The break this catches is the one that matters: an event row left
  // behind on its own would publish an update that never happened.
  it("rolls both back when the callback fails after writing them", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, async (instance, state) => {
      const seam = seamOf<IdentityDirectoryUnitOfWorkContext>(instance);
      await expect(
        seam.runUnitOfWork((ctx) => {
          ctx.enqueueEvent([draft("token-2")]);
          ctx.enqueueJob({
            operationKey: "sweep-reset-tokens",
            kind: "sweep-reset-tokens",
            payload: {},
            nextRunAt: SOON,
          });
          throw new Error("business write failed");
        }),
      ).rejects.toThrow("business write failed");

      expect(countRows(state.storage, "outbox_events")).toBe(0);
      expect(countRows(state.storage, "jobs")).toBe(0);
    });
  });
});

describe("enqueueEvent", () => {
  it("writes one row per event and never converges two into one (TC-outboxDelivery-024)", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, async (instance, state) => {
      const seam = seamOf<IdentityDirectoryUnitOfWorkContext>(instance);
      await seam.runUnitOfWork((ctx) => ctx.enqueueEvent([draft("same")]));
      await seam.runUnitOfWork((ctx) => ctx.enqueueEvent([draft("same")]));

      const rows = state.storage.sql
        .exec<{ id: string; status: string; next_run_at: number | null }>(
          "SELECT id, status, next_run_at FROM outbox_events",
        )
        .toArray();
      expect(rows).toHaveLength(2);
      expect(new Set(rows.map((row) => row.id)).size).toBe(2);
      // `next_run_at` is set rather than left NULL, or the re-arm's
      // `min()` would skip the row and the claim predicate would miss it,
      // while the runnable set stayed non-empty.
      for (const row of rows) {
        expect(row.status).toBe("pending");
        expect(row.next_run_at).not.toBeNull();
      }
    });
  });

  it("leaves the four bookkeeping columns NULL on insert", async () => {
    const stub = await initialiseBucket(nextBucket());

    await runInDurableObject(stub, async (instance, state) => {
      await seamOf<IdentityDirectoryUnitOfWorkContext>(instance).runUnitOfWork(
        (ctx) => ctx.enqueueEvent([draft("fresh")]),
      );

      const row = state.storage.sql
        .exec<{
          lease_until: number | null;
          owner_token: string | null;
          terminal_reason: string | null;
          completed_at: number | null;
          attempt: number;
        }>(
          "SELECT lease_until, owner_token, terminal_reason, completed_at, attempt FROM outbox_events",
        )
        .toArray()[0];
      expect(row?.lease_until).toBeNull();
      expect(row?.owner_token).toBeNull();
      expect(row?.terminal_reason).toBeNull();
      expect(row?.completed_at).toBeNull();
      expect(row?.attempt).toBe(0);
    });
  });
});

describe("enqueueJob convergence rules", () => {
  const enqueue = (
    ctx: UserDataUnitOfWorkContext,
    nextRunAt: Date,
    payload: Record<string, unknown> = { target: "t" },
  ) =>
    ctx.enqueueJob({
      operationKey: "purge-trash",
      kind: "purge-trash",
      payload,
      nextRunAt,
    });

  // Rule (1): within the runnable set, only move the due time earlier.
  it("moves `next_run_at` earlier but never later", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, async (instance, state) => {
      const seam = seamOf<UserDataUnitOfWorkContext>(instance);
      await seam.runUnitOfWork((ctx) => enqueue(ctx, new Date(5_000)));
      await seam.runUnitOfWork((ctx) => enqueue(ctx, new Date(9_000)));
      expect(readNextRunAt(state.storage)).toBe(5_000);

      await seam.runUnitOfWork((ctx) => enqueue(ctx, new Date(2_000)));
      expect(readNextRunAt(state.storage)).toBe(2_000);
    });
  });

  it("does not touch a claimed row's `next_run_at`", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, async (instance, state) => {
      const seam = seamOf<UserDataUnitOfWorkContext>(instance);
      await seam.runUnitOfWork((ctx) => enqueue(ctx, new Date(5_000)));
      state.storage.sql.exec(
        "UPDATE jobs SET status = 'running', lease_until = 99999, owner_token = 'tok'",
      );

      await seam.runUnitOfWork((ctx) => enqueue(ctx, new Date(1_000)));
      expect(readNextRunAt(state.storage)).toBe(5_000);
    });
  });

  it("raises ConflictError when a runnable row has a different payload", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, async (instance) => {
      const seam = seamOf<UserDataUnitOfWorkContext>(instance);
      await seam.runUnitOfWork((ctx) => enqueue(ctx, new Date(5_000)));

      let caught: unknown;
      try {
        await seam.runUnitOfWork((ctx) =>
          enqueue(ctx, new Date(1_000), { target: "other" }),
        );
      } catch (error) {
        caught = error;
      }
      expect(isConflictError(caught)).toBe(true);
    });
  });

  // The digest compares the payload alone: bringing a job forward must
  // not read as a conflict, which is why `nextRunAt` is a separate field
  // of the input rather than part of the payload.
  it("ignores `nextRunAt` when comparing payloads", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, async (instance, state) => {
      const seam = seamOf<UserDataUnitOfWorkContext>(instance);
      await seam.runUnitOfWork((ctx) => enqueue(ctx, new Date(5_000)));
      await seam.runUnitOfWork((ctx) => enqueue(ctx, new Date(1_000)));
      expect(readNextRunAt(state.storage)).toBe(1_000);
    });
  });

  // Rule (2): a `poison` row comes back regardless of kind, keeping its
  // terminal reason and clearing `completed_at` — a terminated row that
  // kept its timestamp would violate the column's own definition.
  it("revives a `poison` row of any kind and keeps its terminal reason", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, async (instance, state) => {
      const seam = seamOf<UserDataUnitOfWorkContext>(instance);
      await seam.runUnitOfWork((ctx) =>
        ctx.enqueueJob({
          operationKey: "resume-link",
          kind: "resume-link",
          payload: { op: 1 },
          nextRunAt: new Date(1_000),
        }),
      );
      state.storage.sql.exec(
        `UPDATE jobs SET status = 'poison', attempt = 7, completed_at = 123,
           terminal_reason = 'burned out', next_run_at = NULL`,
      );

      await seam.runUnitOfWork((ctx) =>
        ctx.enqueueJob({
          operationKey: "resume-link",
          kind: "resume-link",
          payload: { op: 2 },
          nextRunAt: new Date(4_000),
        }),
      );

      const row = state.storage.sql
        .exec<{
          status: string;
          attempt: number;
          completed_at: number | null;
          terminal_reason: string | null;
          payload: string;
          next_run_at: number | null;
        }>("SELECT * FROM jobs")
        .toArray()[0];
      expect(row?.status).toBe("pending");
      expect(row?.attempt).toBe(0);
      expect(row?.completed_at).toBeNull();
      expect(row?.terminal_reason).toBe("burned out");
      expect(row?.payload).toBe(JSON.stringify({ op: 2 }));
      expect(row?.next_run_at).toBe(4_000);
      // A second row would destroy the meaning of `operation_key`.
      expect(countRows(state.storage, "jobs")).toBe(1);
    });
  });

  // Rule (3): only the five self-re-arming kinds come back from `done`.
  it("revives a `done` row for a re-arming kind", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, async (instance, state) => {
      const seam = seamOf<UserDataUnitOfWorkContext>(instance);
      await seam.runUnitOfWork((ctx) => enqueue(ctx, new Date(1_000)));
      state.storage.sql.exec(
        "UPDATE jobs SET status = 'done', completed_at = 500, next_run_at = NULL",
      );

      await seam.runUnitOfWork((ctx) => enqueue(ctx, new Date(4_000)));

      const row = state.storage.sql
        .exec<{ status: string; completed_at: number | null }>(
          "SELECT status, completed_at FROM jobs",
        )
        .toArray()[0];
      expect(row?.status).toBe("pending");
      expect(row?.completed_at).toBeNull();
    });
  });

  it("leaves a `done` row alone for a kind that does not re-arm", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, async (instance, state) => {
      const seam = seamOf<UserDataUnitOfWorkContext>(instance);
      await seam.runUnitOfWork((ctx) =>
        ctx.enqueueJob({
          operationKey: "finalize-withdrawal",
          kind: "finalize-withdrawal",
          payload: {},
          nextRunAt: new Date(1_000),
        }),
      );
      state.storage.sql.exec(
        "UPDATE jobs SET status = 'done', completed_at = 500, next_run_at = NULL",
      );

      await seam.runUnitOfWork((ctx) =>
        ctx.enqueueJob({
          operationKey: "finalize-withdrawal",
          kind: "finalize-withdrawal",
          payload: {},
          nextRunAt: new Date(4_000),
        }),
      );

      const row = state.storage.sql
        .exec<{ status: string; completed_at: number | null }>(
          "SELECT status, completed_at FROM jobs",
        )
        .toArray()[0];
      expect(row?.status).toBe("done");
      expect(row?.completed_at).toBe(500);
    });
  });
});

describe("recordOperation", () => {
  it("absorbs a re-send with the same payload and rejects a different one", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, async (instance, state) => {
      const seam = seamOf<UserDataUnitOfWorkContext>(instance);
      const record = (payload: Record<string, unknown>) =>
        seam.runUnitOfWork((ctx) =>
          ctx.recordOperation({
            operationId: "op-idem",
            kind: "link",
            payload,
            phase: "started",
          }),
        );

      await record({ a: 1, b: 2 });
      // Key order is not part of the payload's identity.
      await record({ b: 2, a: 1 });
      expect(countRows(state.storage, "operations")).toBe(1);

      let caught: unknown;
      try {
        await record({ a: 1, b: 3 });
      } catch (error) {
        caught = error;
      }
      expect(isConflictError(caught)).toBe(true);
    });
  });
});

// The distinction under test is the one the type declares: omitting
// `terminalReason` leaves the recorded reason alone, and only `null`
// clears it. A phase-only advance is the shape that would otherwise
// erase it — `spec/recovery/index.md` L149 writes exactly that call.
describe("updateOperation", () => {
  it("keeps the recorded terminal reason through a phase-only advance and clears it on an explicit null", async () => {
    const stub = await initialiseUserData(nextUserId());

    await runInDurableObject(stub, async (instance, state) => {
      const seam = seamOf<UserDataUnitOfWorkContext>(instance);
      const locators = [{ credentialId: "cred-1", bucket: 3 }];
      const readOperation = () =>
        state.storage.sql
          .exec<{
            phase: string;
            terminal_reason: string | null;
            target_locators: string | null;
          }>(
            "SELECT phase, terminal_reason, target_locators FROM operations WHERE operation_id = 'op-terminal'",
          )
          .toArray()[0];

      await seam.runUnitOfWork((ctx) => {
        ctx.recordOperation({
          operationId: "op-terminal",
          kind: "link",
          payload: {},
          phase: "started",
          targetLocators: locators,
        });
      });

      await seam.runUnitOfWork((ctx) => {
        ctx.updateOperation({
          operationId: "op-terminal",
          phase: "cleanup",
          terminalReason: "forward-conflict op-terminal",
        });
      });
      expect(readOperation()?.terminal_reason).toBe(
        "forward-conflict op-terminal",
      );

      await seam.runUnitOfWork((ctx) => {
        ctx.updateOperation({ operationId: "op-terminal", phase: "done" });
      });
      const advanced = readOperation();
      expect(advanced?.phase).toBe("done");
      expect(advanced?.terminal_reason).toBe("forward-conflict op-terminal");
      expect(advanced?.target_locators).toBe(JSON.stringify(locators));

      await seam.runUnitOfWork((ctx) => {
        ctx.updateOperation({
          operationId: "op-terminal",
          phase: "done",
          terminalReason: null,
        });
      });
      const cleared = readOperation();
      expect(cleared?.terminal_reason).toBeNull();
      expect(cleared?.target_locators).toBe(JSON.stringify(locators));
    });
  });
});

function readNextRunAt(storage: DurableObjectStorage): number | null {
  return (
    storage.sql
      .exec<{ next_run_at: number | null }>("SELECT next_run_at FROM jobs")
      .toArray()[0]?.next_run_at ?? null
  );
}

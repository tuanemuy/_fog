import { runInDurableObject } from "cloudflare:test";
import { isSystemError } from "@repo/core/application/errors";
import type { UserDataUnitOfWorkContext } from "@repo/core/application/execution/unitOfWork";
import { User } from "@repo/core/domain/identity/entity";
import type { AccountState } from "@repo/core/domain/identity/ports/accountStore";
import { CredentialId } from "@repo/core/domain/identity/valueObject";
import { describe, expect, it } from "vitest";
import {
  initialiseUserData,
  nextUserId,
  seamOf,
  type UnitOfWorkSeam,
} from "../../__tests__/helpers";

const NOW = new Date("2026-01-01T00:00:00.000Z");
const CALLER_TOKEN = "c".repeat(32);

type AccountRow = Readonly<{
  status: string;
  session_epoch: number;
  reset_version: number;
  caller_token: string | null;
  version: number;
  updated_at: number;
}>;

function accountRow(storage: DurableObjectStorage): AccountRow | undefined {
  return storage.sql
    .exec<AccountRow>(
      "SELECT status, session_epoch, reset_version, caller_token, version, updated_at FROM account",
    )
    .toArray()[0];
}

async function inAccount(
  fn: (
    seam: UnitOfWorkSeam<UserDataUnitOfWorkContext>,
    storage: DurableObjectStorage,
  ) => Promise<void>,
  options: { seeded?: boolean } = {},
): Promise<void> {
  const userId = nextUserId();
  const stub = await initialiseUserData(userId);
  await runInDurableObject(stub, async (instance, state) => {
    const seam = seamOf<UserDataUnitOfWorkContext>(instance);
    if (options.seeded !== false) {
      await seam.runUnitOfWork((ctx) => {
        ctx.userSettingsRepository.insert(
          User.registerWithPassword(
            {
              id: userId,
              credential: {
                credentialId: CredentialId.create("cred-1"),
                kind: "email",
                label: "",
                usableForLogin: true,
              },
            },
            NOW,
          ),
        );
      });
    }
    await fn(seam, state.storage);
  });
}

async function codeOf(operation: Promise<unknown>): Promise<string> {
  try {
    await operation;
  } catch (error) {
    if (isSystemError(error)) return error.code;
    throw error;
  }
  throw new Error("expected the operation to throw");
}

// `account` is single-row, so no method takes an id and no statement
// carries an id predicate: the `userId` was spent selecting the object.
describe("AccountStore.find", () => {
  it("answers null while the account has not been initialised", async () => {
    await inAccount(
      async (seam) => {
        await expect(
          seam.runUnitOfWork<AccountState | null>((ctx) =>
            ctx.accountStore.find(),
          ),
        ).resolves.toBeNull();
      },
      { seeded: false },
    );
  });

  it("reads the three fields the session and reset paths depend on", async () => {
    await inAccount(async (seam) => {
      await expect(
        seam.runUnitOfWork<AccountState | null>((ctx) =>
          ctx.accountStore.find(),
        ),
      ).resolves.toEqual({
        status: "active",
        sessionEpoch: 0,
        resetVersion: 0,
      });
    });
  });
});

// The column exists so that "an aggregate root carries a `version`" holds
// without an exception, and nothing in this contract conditions on it or
// advances it. Neither a type nor the linter would notice a writer
// appearing.
describe("the counters, and the `version` column none of them touches", () => {
  it("advances the session generation by one and leaves `version` where it was", async () => {
    await inAccount(async (seam, storage) => {
      const before = accountRow(storage);

      await seam.runUnitOfWork((ctx) => ctx.accountStore.advanceSessionEpoch());

      const after = accountRow(storage);
      expect(after?.session_epoch).toBe(1);
      expect(after?.version).toBe(before?.version);
      expect(after?.updated_at).not.toBe(before?.updated_at);
    });
  });

  // Read back from the same statement rather than re-read: splitting the
  // two lets two concurrent callers disagree about which generation their
  // own advance produced, and that number is the blast radius of the
  // revocation that follows.
  it("returns the reset generation after the advance, not before it", async () => {
    await inAccount(async (seam, storage) => {
      const first = await seam.runUnitOfWork<number>((ctx) =>
        ctx.accountStore.advanceResetVersion(),
      );
      const second = await seam.runUnitOfWork<number>((ctx) =>
        ctx.accountStore.advanceResetVersion(),
      );

      expect([first, second]).toEqual([1, 2]);
      expect(accountRow(storage)?.reset_version).toBe(2);
      expect(accountRow(storage)?.version).toBe(0);
    });
  });

  it("reports a Durable Object with no account row rather than inventing a generation", async () => {
    await inAccount(
      async (seam) => {
        await expect(
          codeOf(
            seam.runUnitOfWork<number>((ctx) =>
              ctx.accountStore.advanceResetVersion(),
            ),
          ),
        ).resolves.toBe("DATA_INTEGRITY_ERROR");
      },
      { seeded: false },
    );
  });

  // A revocation that matched no row reads exactly like one that
  // succeeded, and the sessions it was meant to end stay open.
  it("refuses to report a session generation it did not advance", async () => {
    await inAccount(
      async (seam) => {
        await expect(
          codeOf(
            seam.runUnitOfWork((ctx) => ctx.accountStore.advanceSessionEpoch()),
          ),
        ).resolves.toBe("DATA_INTEGRITY_ERROR");
      },
      { seeded: false },
    );
  });
});

// Until it is written, every operation the directory side issues back
// into this object fails its binding check — that check treats `NULL` as a
// mismatch before it compares anything.
describe("AccountStore.initializeCallerBinding", () => {
  it("writes the caller binding onto a row that had none", async () => {
    await inAccount(async (seam, storage) => {
      expect(accountRow(storage)?.caller_token).toBeNull();

      await seam.runUnitOfWork((ctx) =>
        ctx.accountStore.initializeCallerBinding(CALLER_TOKEN),
      );

      expect(accountRow(storage)?.caller_token).toBe(CALLER_TOKEN);
    });
  });

  // Writing nothing would leave `caller_token` NULL and every later
  // operation from the directory side failing its binding check. The
  // callers create the account row earlier in the same transaction, and
  // this is what holds that order.
  it("refuses a Durable Object that holds no row to bind", async () => {
    await inAccount(
      async (seam) => {
        await expect(
          codeOf(
            seam.runUnitOfWork((ctx) =>
              ctx.accountStore.initializeCallerBinding(CALLER_TOKEN),
            ),
          ),
        ).resolves.toBe("DATA_INTEGRITY_ERROR");
      },
      { seeded: false },
    );
  });
});

// The withdrawal path must not pair this with `advanceSessionEpoch`: the
// generation moves inside this one statement, and calling both would count
// one operation twice. Neither has a caller in shipped code, so this is
// the only place the pairing can be observed at all.
describe("AccountStore.beginDeletion", () => {
  it("moves the status and the session generation in one statement", async () => {
    await inAccount(async (seam, storage) => {
      await seam.runUnitOfWork((ctx) => ctx.accountStore.beginDeletion());

      const row = accountRow(storage);
      expect(row?.status).toBe("deleting");
      expect(row?.session_epoch).toBe(1);
      expect(row?.version).toBe(0);
    });
  });

  it("takes a second call as an idempotent success that advances nothing", async () => {
    await inAccount(async (seam, storage) => {
      await seam.runUnitOfWork((ctx) => ctx.accountStore.beginDeletion());
      await expect(
        seam.runUnitOfWork((ctx) => ctx.accountStore.beginDeletion()),
      ).resolves.toBeUndefined();

      const row = accountRow(storage);
      expect(row?.status).toBe("deleting");
      expect(row?.session_epoch).toBe(1);
    });
  });

  // The only method here that reads an absent row as success: a saga
  // giving up calls it, and it has to stay callable on an account whose
  // creation never got far enough to write the row.
  it("succeeds on a Durable Object that holds no account row", async () => {
    await inAccount(
      async (seam, storage) => {
        await expect(
          seam.runUnitOfWork((ctx) => ctx.accountStore.beginDeletion()),
        ).resolves.toBeUndefined();

        expect(accountRow(storage)).toBeUndefined();
      },
      { seeded: false },
    );
  });
});

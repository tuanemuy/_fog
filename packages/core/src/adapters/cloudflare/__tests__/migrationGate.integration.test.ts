import { runInDurableObject } from "cloudflare:test";
import type { RpcEnvelope } from "@repo/core/application/delivery/types";
import type { UserDataUnitOfWorkContext } from "@repo/core/application/execution/unitOfWork";
import { User } from "@repo/core/domain/identity/entity";
import { CredentialId } from "@repo/core/domain/identity/valueObject";
import { describe, expect, it } from "vitest";
import { USER_DATA_TABLES } from "../schema/userData";
import type { UserDataDurableObject } from "../userDataDurableObject";
import { nextUserId, seamOf, userDataStub } from "./helpers";

const NOW = new Date("2026-01-01T00:00:00.000Z");

function tableCount(storage: DurableObjectStorage): number {
  return (
    storage.sql
      .exec<{ n: number }>(
        "SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf%'",
      )
      .toArray()[0]?.n ?? 0
  );
}

function user(userId: string): User {
  return User.registerWithPassword(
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
  );
}

/**
 * Every identity entry on the User Data class except `initializeAccount`.
 *
 * Listed rather than derived because the property is about the *whole*
 * surface: an entry added without the restriction would materialise an
 * empty object, and an empty one cannot be reached from the bucket's user
 * listing — it can be neither found nor reclaimed.
 */
const RESTRICTED_ENTRIES: ReadonlyArray<
  readonly [
    string,
    (
      stub: DurableObjectStub<UserDataDurableObject>,
    ) => Promise<RpcEnvelope<unknown>>,
  ]
> = [
  ["readAccountState", (stub) => stub.readAccountState()],
  ["readUserSettings", (stub) => stub.readUserSettings()],
  ["findCredentialLocator", (stub) => stub.findCredentialLocator("cred-1")],
  [
    "recordCredentialLocator",
    (stub) =>
      stub.recordCredentialLocator({
        operationId: "op-1",
        credentialId: "cred-1",
        kind: "email",
        mapping: `g1:b0:${"a".repeat(64)}`,
        credentialVersion: 0,
        usableForLogin: true,
        label: "",
      }),
  ],
];

describe("the initialisation branch on a User Data DO", () => {
  it.each(RESTRICTED_ENTRIES)(
    "refuses %s on an uninitialised object without writing a single table",
    async (_name, call) => {
      const userId = nextUserId();
      const stub = userDataStub(userId);

      const envelope = await call(stub);

      expect(envelope.ok).toBe(false);
      if (!envelope.ok) expect(envelope.error.code).toBe("NOT_INITIALIZED");
      await runInDurableObject(stub, (_instance, state) => {
        expect(tableCount(state.storage)).toBe(0);
      });
    },
  );

  // The schema and the first business write commit together, so a failure
  // in either leaves the object at zero bytes — a state that recovers by
  // being retried. An object that kept its tables but lost its account row
  // would hold no mapping and could never be found again.
  it("leaves the object at zero bytes when the write that justifies it fails", async () => {
    const userId = nextUserId();
    const stub = userDataStub(userId);

    await runInDurableObject(stub, async (instance, state) => {
      const seam = seamOf<UserDataUnitOfWorkContext>(instance);
      await expect(
        seam.runInitializingUnitOfWork((ctx) => {
          ctx.userSettingsRepository.insert(user(userId));
          throw new Error("the business write failed");
        }),
      ).rejects.toThrow("the business write failed");

      expect(tableCount(state.storage)).toBe(0);
    });
  });

  it("commits the schema together with that write when it succeeds", async () => {
    const userId = nextUserId();
    const stub = userDataStub(userId);

    await runInDurableObject(stub, async (instance, state) => {
      const seam = seamOf<UserDataUnitOfWorkContext>(instance);
      await seam.runInitializingUnitOfWork((ctx) => {
        ctx.userSettingsRepository.insert(user(userId));
      });

      // Read from the roster rather than written as a number: what this
      // case is about is that the schema landed whole in the same
      // transaction, not how many tables the schema happens to have.
      expect(tableCount(state.storage)).toBe(USER_DATA_TABLES.length);
      expect(
        state.storage.sql
          .exec<{ n: number }>("SELECT count(*) AS n FROM account")
          .toArray()[0]?.n,
      ).toBe(1);
      expect(
        state.storage.sql
          .exec<{ schema_version: number; self_locator: string }>(
            "SELECT schema_version, self_locator FROM _meta",
          )
          .toArray()[0],
      ).toEqual({ schema_version: 1, self_locator: userId });
    });
  });
});

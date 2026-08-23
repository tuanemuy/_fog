import { runInDurableObject } from "cloudflare:test";
import { isSystemError } from "@repo/core/application/errors";
import type { UserDataUnitOfWorkContext } from "@repo/core/application/execution/unitOfWork";
import type { CredentialLocator } from "@repo/core/domain/identity/ports/credentialLocatorStore";
import { CredentialId } from "@repo/core/domain/identity/valueObject";
import { describe, expect, it } from "vitest";
import {
  initialiseUserData,
  nextUserId,
  seamOf,
  type UnitOfWorkSeam,
} from "../../__tests__/helpers";
import { encodeMapping } from "../../crypto/locatorDerivation";

const CREDENTIAL_ID = CredentialId.create("cred-1");

function mapping(generation: number, hmac = "a".repeat(64)): string {
  return encodeMapping({
    kind: "email",
    hmac,
    generation,
    bucketIndex: 3,
  });
}

function locator(
  generation: number,
  overrides: Partial<CredentialLocator> = {},
): CredentialLocator {
  return {
    credentialId: CREDENTIAL_ID,
    kind: "email",
    mapping: mapping(generation),
    credentialVersion: 0,
    usableForLogin: true,
    label: "",
    ...overrides,
  };
}

type VersionRow = Readonly<{
  generation: number;
  credential_version: number;
  usable_for_login: number;
  label: string;
}>;

function rowsOf(storage: DurableObjectStorage): VersionRow[] {
  return storage.sql
    .exec<VersionRow>(
      `SELECT generation, credential_version, usable_for_login, label
       FROM credential_locators ORDER BY generation ASC`,
    )
    .toArray();
}

async function inStore(
  fn: (
    seam: UnitOfWorkSeam<UserDataUnitOfWorkContext>,
    storage: DurableObjectStorage,
  ) => Promise<void>,
): Promise<void> {
  const stub = await initialiseUserData(nextUserId());
  await runInDurableObject(stub, async (instance, state) => {
    await fn(seamOf<UserDataUnitOfWorkContext>(instance), state.storage);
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

// `record`'s monotonic rule is what keeps all generations of one
// credential on a single version. Without it the generations diverge,
// `advanceCredentialVersion` stops having one answer to return, and
// login's version check turns into whatever the implementation happens to
// read first.
describe("CredentialLocatorStore.record — the monotonic rule", () => {
  it("takes the highest value held by any row of the credential, not just the row being written", async () => {
    await inStore(async (seam, storage) => {
      await seam.runUnitOfWork((ctx) =>
        ctx.credentialLocatorStore.record(locator(1, { credentialVersion: 5 })),
      );

      await seam.runUnitOfWork((ctx) =>
        ctx.credentialLocatorStore.record(locator(1, { credentialVersion: 2 })),
      );

      expect(rowsOf(storage).map((row) => row.credential_version)).toEqual([5]);
    });
  });

  // The rule applies to creating a row as much as to updating one: a
  // second generation recorded at a stale version is exactly what a
  // rotation landing after a change would write.
  it("applies to a row it is creating, not only to one it is updating", async () => {
    await inStore(async (seam, storage) => {
      await seam.runUnitOfWork((ctx) =>
        ctx.credentialLocatorStore.record(locator(1, { credentialVersion: 5 })),
      );

      await seam.runUnitOfWork((ctx) =>
        ctx.credentialLocatorStore.record(locator(2, { credentialVersion: 0 })),
      );

      expect(rowsOf(storage)).toEqual([
        {
          generation: 1,
          credential_version: 5,
          usable_for_login: 1,
          label: "",
        },
        {
          generation: 2,
          credential_version: 5,
          usable_for_login: 1,
          label: "",
        },
      ]);
    });
  });

  // The other direction of the same rule: an argument above the stored
  // maximum has to lift the generations it is not writing, or
  // `advanceCredentialVersion` returns a value `findByCredentialId` never
  // reports and login's version check can never match again.
  it("lifts every other generation when the argument is above the stored maximum", async () => {
    await inStore(async (seam, storage) => {
      await seam.runUnitOfWork((ctx) => {
        ctx.credentialLocatorStore.record(locator(1, { credentialVersion: 5 }));
        ctx.credentialLocatorStore.record(locator(2, { credentialVersion: 5 }));
      });

      await seam.runUnitOfWork((ctx) =>
        ctx.credentialLocatorStore.record(locator(1, { credentialVersion: 7 })),
      );

      expect(rowsOf(storage).map((row) => row.credential_version)).toEqual([
        7, 7,
      ]);

      const advanced = await seam.runUnitOfWork<number>((ctx) =>
        ctx.credentialLocatorStore.advanceCredentialVersion(CREDENTIAL_ID),
      );
      expect(advanced).toBe(8);

      const found = await seam.runUnitOfWork<CredentialLocator | null>((ctx) =>
        ctx.credentialLocatorStore.findByCredentialId(CREDENTIAL_ID),
      );
      expect(found?.credentialVersion).toBe(8);
    });
  });

  // A record that quietly does nothing because the row exists locks the
  // user out at the next reachability check.
  it("is never a no-op on an existing row", async () => {
    await inStore(async (seam, storage) => {
      await seam.runUnitOfWork((ctx) =>
        ctx.credentialLocatorStore.record(locator(1)),
      );

      await seam.runUnitOfWork((ctx) =>
        ctx.credentialLocatorStore.record(
          locator(1, { usableForLogin: false, label: "google" }),
        ),
      );

      expect(rowsOf(storage)).toEqual([
        {
          generation: 1,
          credential_version: 0,
          usable_for_login: 0,
          label: "google",
        },
      ]);
    });
  });
});

describe("CredentialLocatorStore — generation-independent identity", () => {
  it("advances every generation of the credential and answers with the value after the advance", async () => {
    await inStore(async (seam, storage) => {
      await seam.runUnitOfWork((ctx) => {
        ctx.credentialLocatorStore.record(locator(1, { credentialVersion: 3 }));
        ctx.credentialLocatorStore.record(locator(2));
      });

      const advanced = await seam.runUnitOfWork<number>((ctx) =>
        ctx.credentialLocatorStore.advanceCredentialVersion(CREDENTIAL_ID),
      );

      expect(advanced).toBe(4);
      expect(rowsOf(storage).map((row) => row.credential_version)).toEqual([
        4, 4,
      ]);
    });
  });

  // Returning as if it had advanced would hand the directory side a
  // version this object never wrote, and the two would align on it.
  it("refuses to report a version for a credential it holds no row of", async () => {
    await inStore(async (seam) => {
      await seam.runUnitOfWork((ctx) =>
        ctx.credentialLocatorStore.record(
          locator(1, {
            credentialId: CredentialId.create("cred-2"),
            mapping: mapping(1, "b".repeat(64)),
          }),
        ),
      );

      await expect(
        codeOf(
          seam.runUnitOfWork<number>((ctx) =>
            ctx.credentialLocatorStore.advanceCredentialVersion(CREDENTIAL_ID),
          ),
        ),
      ).resolves.toBe("DATA_INTEGRITY_ERROR");
    });
  });

  it("resolves by credential identity whatever generation the row carries", async () => {
    await inStore(async (seam) => {
      await seam.runUnitOfWork((ctx) =>
        ctx.credentialLocatorStore.record(locator(9)),
      );

      const found = await seam.runUnitOfWork<CredentialLocator | null>((ctx) =>
        ctx.credentialLocatorStore.findByCredentialId(CREDENTIAL_ID),
      );
      expect(found?.credentialId).toBe(CREDENTIAL_ID);
      expect(found?.mapping).toBe(mapping(9));
    });
  });

  // Which generation answers is load-bearing: the caller reaches the
  // directory row through the `mapping` this returns, and only the newest
  // generation routes to the bucket the rotation moved the row into.
  it("answers with the newest generation when the credential holds several", async () => {
    await inStore(async (seam) => {
      await seam.runUnitOfWork((ctx) => {
        ctx.credentialLocatorStore.record(locator(1));
        ctx.credentialLocatorStore.record(locator(2));
      });

      const found = await seam.runUnitOfWork<CredentialLocator | null>((ctx) =>
        ctx.credentialLocatorStore.findByCredentialId(CREDENTIAL_ID),
      );
      expect(found?.mapping).toBe(mapping(2));
    });
  });

  it("removes every generation, and treats an absent credential as success", async () => {
    await inStore(async (seam, storage) => {
      await seam.runUnitOfWork((ctx) => {
        ctx.credentialLocatorStore.record(locator(1));
        ctx.credentialLocatorStore.record(locator(2));
      });
      expect(rowsOf(storage)).toHaveLength(2);

      await seam.runUnitOfWork((ctx) =>
        ctx.credentialLocatorStore.deleteByCredentialId(CREDENTIAL_ID),
      );
      await seam.runUnitOfWork((ctx) =>
        ctx.credentialLocatorStore.deleteByCredentialId(CREDENTIAL_ID),
      );

      expect(rowsOf(storage)).toHaveLength(0);
    });
  });
});

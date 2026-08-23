import { runInDurableObject } from "cloudflare:test";
import { IdentityDirectoryDurableObject } from "@repo/core/adapters/cloudflare/identityDirectoryDurableObject";
import { fromBase64, toBase64 } from "@repo/core/adapters/webcrypto/encoding";
import type { RequestContainer } from "@repo/core/application/di/types";
import { isSystemError } from "@repo/core/application/errors";
import type { UserDataUnitOfWorkContext } from "@repo/core/application/execution/unitOfWork";
import { isBusinessRuleError } from "@repo/core/domain/error";
import { User } from "@repo/core/domain/identity/entity";
import { TrashRetentionDays } from "@repo/core/domain/identity/valueObject";
import { describe, expect, it } from "vitest";
import { seamOf } from "../../../adapters/cloudflare/__tests__/helpers";
import { getCurrentUser } from "../getCurrentUser";
import {
  capture,
  createTestContainer,
  inDirectoryStorage,
  inUserDataStorage,
  nextEmail,
  PASSWORD,
  type RegisteredAccount,
  registerAccount,
  userDataStub,
} from "./helpers";

/**
 * Wraps the gateway so the one thing this suite is about — how many rows
 * are decrypted, and for whom — is observable. Everything else still goes
 * to the real Durable Objects.
 */
function countingDecryptions(container: RequestContainer): {
  container: RequestContainer;
  decrypted: string[];
} {
  const decrypted: string[] = [];
  const gateway = container.identityGateway;
  return {
    decrypted,
    container: {
      ...container,
      identityGateway: {
        ...gateway,
        readCanonicalForUser: async (userId, coordinate) => {
          decrypted.push(`${userId}:${coordinate.credentialId}`);
          return gateway.readCanonicalForUser(userId, coordinate);
        },
      },
    },
  };
}

/**
 * Flips one byte of the stored ciphertext so it no longer opens under its
 * key.
 *
 * Byte-level rather than a rewrite of the base64 tail: the trailing
 * character carries bits the decoder discards, so editing it can leave the
 * same byte sequence behind. The `credential_id` predicate matters because
 * the bucket is shared with every other suite that routes into it.
 */
async function corruptSealedCanonical(
  account: RegisteredAccount,
): Promise<void> {
  await inDirectoryStorage(account.email, (storage) => {
    const row = storage.sql
      .exec<{ encrypted_canonical: string }>(
        "SELECT encrypted_canonical FROM credential_mappings WHERE credential_id = ?",
        account.credentialId,
      )
      .toArray()[0];
    if (!row) throw new Error("the registered mapping row disappeared");
    const bytes = fromBase64(row.encrypted_canonical);
    bytes[0] = (bytes[0] ?? 0) ^ 0xff;
    storage.sql.exec(
      "UPDATE credential_mappings SET encrypted_canonical = ? WHERE credential_id = ?",
      toBase64(bytes),
      account.credentialId,
    );
  });
}

describe("getCurrentUser (integration)", () => {
  it("projects the account with its default retention and its one email credential (TC-getCurrentUser-001 / TC-getCurrentUser-005)", async () => {
    const container = createTestContainer();
    const { userId, email, credentialId } = await registerAccount(container);

    await expect(
      getCurrentUser({ container, input: { userId } }),
    ).resolves.toEqual({
      userId,
      email,
      credentials: [
        {
          credentialId,
          kind: "email",
          label: "",
          usableForLogin: true,
        },
      ],
      trashRetentionDays: 30,
    });
  });

  // The field list is a security boundary: the verifier travels on the
  // login lookup and nowhere else, while `credentialId` has to be here —
  // dropping it would make unlinking unwritable.
  it("exposes no credential material and keeps the credential identity (TC-getCurrentUser-003)", async () => {
    const container = createTestContainer();
    const { userId, credentialId } = await registerAccount(container);

    const view = await getCurrentUser({ container, input: { userId } });

    expect(Object.keys(view).sort()).toEqual([
      "credentials",
      "email",
      "trashRetentionDays",
      "userId",
    ]);
    expect(Object.keys(view.credentials[0] ?? {}).sort()).toEqual([
      "credentialId",
      "kind",
      "label",
      "usableForLogin",
    ]);
    expect(view.credentials[0]?.credentialId).toBe(credentialId);
    expect(JSON.stringify(view)).not.toContain(PASSWORD);
  });

  it("reflects a changed retention window (TC-getCurrentUser-006)", async () => {
    const container = createTestContainer();
    const { userId } = await registerAccount(container);

    await runInDurableObject(userDataStub(userId), async (instance) => {
      await seamOf<UserDataUnitOfWorkContext>(instance).runUnitOfWork((ctx) => {
        const found = ctx.userSettingsRepository.find();
        if (found === null) throw new Error("the registered user disappeared");
        ctx.userSettingsRepository.save(
          User.changeTrashRetentionDays(
            found.entity,
            TrashRetentionDays.create(1),
            new Date(),
          ),
          found.expectedVersion,
        );
      });
    });

    const view = await getCurrentUser({ container, input: { userId } });
    expect(view.trashRetentionDays).toBe(1);
  });

  // The spec's expectation here is `NotFoundError("USER_NOT_FOUND")`, and
  // the answer is a system error instead — because a `userId` nobody
  // registered addresses an **uninitialised** Durable Object, and the one
  // path allowed to materialise one is `initialize-account`. The gate
  // refuses before any row is read. The `NotFoundError` branch stays for
  // an initialised object holding no settings row.
  it("refuses a session that outlived its account rather than materialising an empty object (TC-getCurrentUser-007)", async () => {
    const container = createTestContainer();

    const error = await capture(() =>
      getCurrentUser({
        container,
        input: { userId: container.idGenerator.next() },
      }),
    );

    expect(isSystemError(error)).toBe(true);
    expect(isSystemError(error) && error.code).toBe("NOT_INITIALIZED");
  });

  it.each([
    ["empty", ""],
    ["whitespace only", "   "],
  ])(
    "refuses a %s userId with BusinessRuleError (TC-getCurrentUser-008)",
    async (_label, userId) => {
      const container = createTestContainer();

      const error = await capture(() =>
        getCurrentUser({ container, input: { userId } }),
      );

      expect(isBusinessRuleError(error)).toBe(true);
      expect(isBusinessRuleError(error) && error.code).toBe(
        "IDENTITY_INVALID_USER_ID",
      );
    },
  );

  // Renamed rather than dropped: the gate reads `_meta` alone, so the
  // object still passes it and the fault lands where the settings row is
  // actually read.
  it("surfaces a settings read that faults as SystemError (TC-getCurrentUser-009)", async () => {
    const container = createTestContainer();
    const { userId } = await registerAccount(container);
    await inUserDataStorage(userId, (storage) => {
      storage.sql.exec(
        "ALTER TABLE user_settings RENAME TO user_settings_hidden",
      );
    });

    const error = await capture(() =>
      getCurrentUser({ container, input: { userId } }),
    );

    expect(isSystemError(error)).toBe(true);
  });
});

// The address's only copy lives on the Identity Directory side, encrypted
// under a key the request Worker does not hold. Rendering it is the one
// path that decrypts anything, and it decrypts exactly one row.
describe("the email decryption path (TC-getCurrentUser-011)", () => {
  it("decrypts exactly one row, and it is the caller's own", async () => {
    const base = createTestContainer();
    const { userId, email, credentialId } = await registerAccount(base);
    const { container, decrypted } = countingDecryptions(base);

    const view = await getCurrentUser({ container, input: { userId } });

    expect(view.email).toBe(email);
    expect(decrypted).toEqual([`${userId}:${credentialId}`]);
  });

  // Bound to the owning `userId`, so the entry cannot be turned into a way
  // of reading somebody else's address by naming their credential.
  it("answers nothing when the credential belongs to another account", async () => {
    const container = createTestContainer();
    const owner = await registerAccount(container);
    const stranger = await registerAccount(container);
    const locator = await container.identityGateway.findCredentialLocator(
      owner.userId,
      owner.credentialId,
    );
    if (locator === null) throw new Error("the owner's locator disappeared");

    await expect(
      container.identityGateway.readCanonicalForUser(stranger.userId, {
        credentialId: locator.credentialId,
        kind: locator.kind,
        mapping: locator.mapping,
      }),
    ).resolves.toBeNull();
  });

  // The structural half of "no batch form anywhere": rendering a list of
  // addresses is not a capability this system has, and the only thing that
  // keeps it that way is that no entry exists to do it.
  it("offers a single entry that hands back a canonical value", () => {
    const entries = Object.getOwnPropertyNames(
      IdentityDirectoryDurableObject.prototype,
    ).filter((name) => /canonical/i.test(name));

    expect(entries).toEqual(["readCanonicalForUser"]);
  });

  // Every registration path writes an email credential and nothing removes
  // it while the account lives, so its absence is drift rather than a
  // state the screen should try to render.
  it("reports drift rather than rendering an account whose address cannot be read (TC-getCurrentUser-012)", async () => {
    const container = createTestContainer();
    const { userId } = await registerAccount(container, nextEmail());
    await inUserDataStorage(userId, (storage) => {
      storage.sql.exec("DELETE FROM credential_locators");
    });

    const error = await capture(() =>
      getCurrentUser({ container, input: { userId } }),
    );

    expect(isSystemError(error)).toBe(true);
    expect(isSystemError(error) && error.code).toBe("DATA_INTEGRITY_ERROR");
  });

  // The other half of the same drift: the reverse index still resolves and
  // the directory row is there, but its ciphertext no longer opens, so the
  // answer is the same refusal rather than an empty address.
  it("reports drift when the stored address no longer decrypts (TC-getCurrentUser-012)", async () => {
    const container = createTestContainer();
    const account = await registerAccount(container);
    await corruptSealedCanonical(account);

    const locator = await container.identityGateway.findCredentialLocator(
      account.userId,
      account.credentialId,
    );
    if (locator === null) throw new Error("the owner's locator disappeared");
    await expect(
      container.identityGateway.readCanonicalForUser(account.userId, {
        credentialId: locator.credentialId,
        kind: locator.kind,
        mapping: locator.mapping,
      }),
    ).resolves.toBeNull();

    const error = await capture(() =>
      getCurrentUser({ container, input: { userId: account.userId } }),
    );

    expect(isSystemError(error)).toBe(true);
    expect(isSystemError(error) && error.code).toBe("DATA_INTEGRITY_ERROR");
  });
});

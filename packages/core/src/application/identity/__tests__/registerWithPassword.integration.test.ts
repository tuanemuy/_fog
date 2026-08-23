import type { RequestContainer } from "@repo/core/application/di/types";
import {
  isConflictError,
  isSystemError,
  SystemError,
  SystemErrorCode,
} from "@repo/core/application/errors";
import type { IdGenerator } from "@repo/core/application/ports/idGenerator";
import type { PasswordHasher } from "@repo/core/domain/identity/ports/passwordHasher";
import { Email, PlainPassword } from "@repo/core/domain/identity/valueObject";
import { describe, expect, it } from "vitest";
import { FakePasswordHasher } from "../../__tests__/fakes";
import { registerWithPassword } from "../registerWithPassword";
import type { CredentialCoordinateInput } from "../rpc";
import {
  capture,
  createTestContainer,
  inDirectoryStorage,
  inUserDataStorage,
  nextEmail,
  PASSWORD,
  registerAccount,
} from "./helpers";

type OperationRow = Readonly<{
  operation_id: string;
  kind: string;
  phase: string;
  target_locators: string | null;
}>;

type MappingRow = Readonly<{
  status: string;
  user_id: string | null;
  password_verifier: string | null;
  credential_version: number;
  encrypted_canonical: string;
  encryption_generation: number;
  encryption_nonce: string;
  caller_token: string;
  reserved_until: number;
  candidate_user_id: string | null;
  locators: string | null;
}>;

const readOperation = (
  storage: DurableObjectStorage,
): OperationRow | undefined =>
  storage.sql
    .exec<OperationRow>(
      "SELECT operation_id, kind, phase, target_locators FROM operations",
    )
    .toArray()[0];

const readMapping = (
  storage: DurableObjectStorage,
  credentialId: string,
): MappingRow | undefined =>
  storage.sql
    .exec<MappingRow>(
      `SELECT status, user_id, password_verifier, credential_version,
              encrypted_canonical, encryption_generation, encryption_nonce,
              caller_token, reserved_until, candidate_user_id, locators
       FROM credential_mappings WHERE credential_id = ?`,
      credentialId,
    )
    .toArray()[0];

const countRows = (storage: DurableObjectStorage, table: string): number =>
  storage.sql
    .exec<{ n: number }>(`SELECT count(*) AS n FROM ${table}`)
    .toArray()[0]?.n ?? 0;

// A bucket is shared with every other address that routes to it, so its
// tables may or may not exist yet; a User Data DO that was never
// initialised has none at all. Asking `sqlite_master` first is what lets
// "nothing was written" be asserted without assuming either.
const hasTable = (storage: DurableObjectStorage, table: string): boolean =>
  (storage.sql
    .exec<{ n: number }>(
      "SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ?",
      table,
    )
    .toArray()[0]?.n ?? 0) > 0;

/**
 * Records every id the usecase mints, so a saga that never reported its
 * `userId` can still be addressed. The three per registration are drawn
 * synchronously at the head of `registerWithPassword`, in the order
 * `userId`, `credentialId`, `operationId`.
 */
function recordingIdGenerator(delegate: IdGenerator): {
  generator: IdGenerator;
  issued: string[];
} {
  const issued: string[] = [];
  return {
    generator: {
      next: () => {
        const id = delegate.next();
        issued.push(id);
        return id;
      },
      validate: (id) => delegate.validate(id),
    },
    issued,
  };
}

const throwingHash = (): PasswordHasher => {
  const delegate = new FakePasswordHasher();
  return {
    hash: async () => {
      throw new SystemError(
        SystemErrorCode.CryptoError,
        "WebCrypto refused to derive",
      );
    },
    verify: (plain, hash) => delegate.verify(plain, hash),
  };
};

describe("registerWithPassword — the four phases", () => {
  it("lands the account on the user's object and the mapping on the bucket (TC-registerWithPassword-001)", async () => {
    const container = createTestContainer();
    const email = nextEmail();

    const { userId, credentialId } = await registerAccount(container, email);

    const accountCallerToken = await inUserDataStorage(userId, (storage) => {
      const account = storage.sql
        .exec<{
          status: string;
          session_epoch: number;
          reset_version: number;
          caller_token: string | null;
          version: number;
        }>(
          "SELECT status, session_epoch, reset_version, caller_token, version FROM account",
        )
        .toArray()[0];
      expect(account).toMatchObject({
        status: "active",
        session_epoch: 0,
        reset_version: 0,
        version: 0,
      });
      expect(account?.caller_token).not.toBeNull();

      expect(
        storage.sql
          .exec<{ trash_retention_days: number; version: number }>(
            "SELECT trash_retention_days, version FROM user_settings",
          )
          .toArray()[0],
      ).toEqual({ trash_retention_days: 30, version: 0 });

      expect(
        storage.sql
          .exec<{ credential_id: string; usable_for_login: number }>(
            "SELECT credential_id, usable_for_login FROM credential_locators",
          )
          .toArray(),
      ).toEqual([{ credential_id: credentialId, usable_for_login: 1 }]);

      return account?.caller_token ?? null;
    });

    await inDirectoryStorage(email, (storage) => {
      const mapping = readMapping(storage, credentialId);
      expect(mapping?.status).toBe("active");
      expect(mapping?.user_id).toBe(userId);
      // The caller binding is one secret held on both sides: the directory
      // only answers a request that carries the token the user's object
      // stores. Two different values would leave the binding meaningless.
      expect(mapping?.caller_token).toBe(accountCallerToken);
      // The candidate and the saga's locator set survive activation: they
      // are the only material a terminated saga's clean-up works from.
      expect(mapping?.candidate_user_id).toBe(userId);
      expect(mapping?.locators).not.toBeNull();
    });
  });

  // The two sides have to agree on the initial version or nothing fails
  // until the first login, and it then looks like a wrong password.
  it("writes the same initial credential version on both sides", async () => {
    const container = createTestContainer();
    const email = nextEmail();

    const { userId, credentialId } = await registerAccount(container, email);

    const locatorVersion = await inUserDataStorage(
      userId,
      (storage) =>
        storage.sql
          .exec<{ credential_version: number }>(
            "SELECT credential_version FROM credential_locators",
          )
          .toArray()[0]?.credential_version,
    );
    const mappingVersion = await inDirectoryStorage(
      email,
      (storage) => readMapping(storage, credentialId)?.credential_version,
    );

    expect(locatorVersion).toBe(mappingVersion);
  });

  it("stores no plaintext, and seals the address in the three NOT NULL columns", async () => {
    const container = createTestContainer();
    const email = nextEmail();

    const { credentialId } = await registerAccount(container, email);

    await inDirectoryStorage(email, (storage) => {
      const mapping = readMapping(storage, credentialId);
      expect(mapping?.password_verifier).not.toBeNull();
      expect(mapping?.password_verifier).not.toContain(PASSWORD);
      expect(mapping?.encrypted_canonical).not.toContain(email);
      expect(mapping?.encryption_generation).toBe(1);
      expect(mapping?.encryption_nonce.length).toBeGreaterThan(0);
      expect(mapping?.caller_token.length).toBeGreaterThanOrEqual(32);
      expect(mapping?.reserved_until).toBeGreaterThan(0);
    });
  });

  // Uniqueness is decided by winning the reservation, not by a lookup
  // first: a check answers from a moment that has already passed.
  it("refuses an address already reserved, before and after normalisation (TC-registerWithPassword-011 / TC-registerWithPassword-013)", async () => {
    const container = createTestContainer();
    const email = nextEmail();
    const { userId, credentialId } = await registerAccount(container, email);

    for (const attempt of [email, `  ${email.toUpperCase()} `]) {
      const error = await capture(() =>
        registerWithPassword({
          container,
          input: { email: attempt, password: "another-password" },
        }),
      );
      expect(isConflictError(error)).toBe(true);
      expect(isConflictError(error) && error.code).toBe(
        "EMAIL_ALREADY_REGISTERED",
      );
    }

    // The losing attempts left the winner's row exactly as it was — a
    // reservation that overwrote it would hand the address to whoever
    // asked last.
    await inDirectoryStorage(email, (storage) => {
      const mapping = readMapping(storage, credentialId);
      expect(mapping?.status).toBe("active");
      expect(mapping?.user_id).toBe(userId);
    });
  });

  // Both callers reach the reservation before either has written
  // anything, so the collision is decided by the CAS on `operation_id`
  // rather than by a lookup that answered from a moment already past.
  it("collapses a concurrent registration race onto EMAIL_ALREADY_REGISTERED (TC-registerWithPassword-014)", async () => {
    const base = createTestContainer();
    const { generator, issued } = recordingIdGenerator(base.idGenerator);
    const container: RequestContainer = { ...base, idGenerator: generator };
    const email = nextEmail();
    const input = { email, password: PASSWORD };

    const results = await Promise.allSettled([
      registerWithPassword({ container, input }),
      registerWithPassword({ container, input }),
    ]);

    // Exactly one winner: "nobody registered" would satisfy every
    // assertion below on its own, and that is the regression this test
    // exists to catch.
    expect(results.map((result) => result.status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ]);

    const failure = results.find((result) => result.status === "rejected");
    expect(isConflictError(failure?.reason)).toBe(true);
    expect(isConflictError(failure?.reason) && failure?.reason.code).toBe(
      "EMAIL_ALREADY_REGISTERED",
    );

    const winner = results.find((result) => result.status === "fulfilled");
    const winnerUserId = winner?.value.userId;
    const candidates = [issued[0], issued[3]];
    expect(candidates).toContain(winnerUserId);
    const loserUserId = candidates.find((id) => id !== winnerUserId);

    // The loser gave up at the reservation, so its object was never
    // brought into existence — not merely left without rows.
    expect(
      await inUserDataStorage(loserUserId ?? "", (storage) =>
        hasTable(storage, "account"),
      ),
    ).toBe(false);

    const winnerCredentialId = await inUserDataStorage(
      winnerUserId ?? "",
      (storage) =>
        storage.sql
          .exec<{ credential_id: string }>(
            "SELECT credential_id FROM credential_locators",
          )
          .toArray()[0]?.credential_id ?? "",
    );
    await inDirectoryStorage(email, (storage) => {
      const mapping = readMapping(storage, winnerCredentialId);
      expect(mapping?.status).toBe("active");
      expect(mapping?.user_id).toBe(winnerUserId);
    });
  });

  // The verifier is derived before the saga starts, so a failure here is
  // the one failure that precedes every write on both sides.
  it("surfaces a hashing failure as SystemError without creating anything (TC-registerWithPassword-015)", async () => {
    const base = createTestContainer({ passwordHasher: throwingHash() });
    const { generator, issued } = recordingIdGenerator(base.idGenerator);
    const container: RequestContainer = { ...base, idGenerator: generator };
    const email = nextEmail();

    const error = await capture(() =>
      registerWithPassword({ container, input: { email, password: PASSWORD } }),
    );

    expect(isSystemError(error)).toBe(true);
    expect(isSystemError(error) && error.code).toBe("CRYPTO_ERROR");

    const [userId = "", credentialId = ""] = issued;
    expect(
      await inDirectoryStorage(email, (storage) =>
        hasTable(storage, "credential_mappings")
          ? readMapping(storage, credentialId)
          : undefined,
      ),
    ).toBeUndefined();
    expect(
      await inUserDataStorage(userId, (storage) =>
        hasTable(storage, "account"),
      ),
    ).toBe(false);
  });
});

/**
 * Drives the saga one phase at a time, which is the only way the windows
 * between the phases can be observed at all — `registerWithPassword` runs
 * all four and hands back nothing in between.
 */
async function runPhasesUpToActivation(
  container: ReturnType<typeof createTestContainer>,
  email: string,
): Promise<
  Readonly<{
    userId: string;
    credentialId: string;
    operationId: string;
    coordinate: CredentialCoordinateInput;
  }>
> {
  const gateway = container.identityGateway;
  const userId = container.idGenerator.next();
  const credentialId = container.idGenerator.next();
  const operationId = container.idGenerator.next();
  const callerToken = gateway.newCallerToken();
  const canonical = Email.create(email);
  const coordinate = await gateway.deriveEmailCoordinate(
    canonical,
    credentialId,
  );

  await gateway.reserveCredential({
    coordinate,
    operationId,
    candidateUserId: userId,
    callerToken,
    canonical,
    passwordVerifier: await container.passwordHasher.hash(
      PlainPassword.create(PASSWORD),
    ),
    reservedUntilMs:
      container.clock.now().getTime() +
      container.identityTuning.reservationTtlMs,
    coordinatorRole: { role: "coordinator", locators: [coordinate] },
  });

  await gateway.initializeAccount({
    userId,
    operationId,
    callerToken,
    credential: {
      credentialId,
      kind: "email",
      label: "",
      usableForLogin: true,
    },
    locators: [coordinate],
  });

  return { userId, credentialId, operationId, coordinate };
}

// The `operations` row is the only record that the object was created by
// this procedure, and the clean-up's guard reads it. A phase that
// committed half of itself would leave either an object nothing can
// reclaim, or a completed account a clean-up is entitled to abandon.
describe("the registration saga's `operations` row", () => {
  it("commits phase 2's business rows and the operations row together (TC-registerWithPassword-018)", async () => {
    const container = createTestContainer();
    const email = nextEmail();

    const { userId, operationId } = await runPhasesUpToActivation(
      container,
      email,
    );

    await inUserDataStorage(userId, (storage) => {
      expect(readOperation(storage)).toMatchObject({
        operation_id: operationId,
        kind: "signup",
        phase: "initialized",
      });
      expect(readOperation(storage)?.target_locators).not.toBeNull();
      expect(countRows(storage, "account")).toBe(1);
      expect(countRows(storage, "user_settings")).toBe(1);
      // The window the saga is specified to have: the reverse index
      // arrives in phase 4, so a user with no credential is a legitimate
      // intermediate state rather than a broken row.
      expect(countRows(storage, "credential_locators")).toBe(0);
    });
  });

  it("commits phase 4's reverse index and the phase advance together, or neither (TC-registerWithPassword-018)", async () => {
    const container = createTestContainer();
    const email = nextEmail();
    const { userId, credentialId, operationId, coordinate } =
      await runPhasesUpToActivation(container, email);
    await container.identityGateway.activateReservation({
      coordinate,
      operationId,
      userId,
    });

    const locatorInput = {
      credentialId,
      kind: "email",
      mapping: coordinate.mapping,
      credentialVersion: 0,
      usableForLogin: true,
      label: "",
    } as const;

    // The phase advance is what fails here, and it takes the reverse index
    // with it: nothing observable is left half-written.
    const error = await capture(() =>
      container.identityGateway.recordCredentialLocator(userId, {
        ...locatorInput,
        operationId: "an-operation-this-object-never-recorded",
      }),
    );
    expect(isSystemError(error)).toBe(true);

    await inUserDataStorage(userId, (storage) => {
      expect(countRows(storage, "credential_locators")).toBe(0);
      expect(readOperation(storage)?.phase).toBe("initialized");
    });

    await container.identityGateway.recordCredentialLocator(userId, {
      ...locatorInput,
      operationId,
    });

    await inUserDataStorage(userId, (storage) => {
      expect(countRows(storage, "credential_locators")).toBe(1);
      expect(readOperation(storage)?.phase).toBe("done");
    });
  });
});

// A re-sent procedure converges without writing; a different one — by id
// or by material — is a second procedure addressing somebody else's
// account and is refused.
describe("initializeAccount on an object that already exists", () => {
  it("takes a re-send of the same procedure as success", async () => {
    const container = createTestContainer();
    const email = nextEmail();
    const { userId, credentialId, operationId, coordinate } =
      await runPhasesUpToActivation(container, email);

    await expect(
      container.identityGateway.initializeAccount({
        userId,
        operationId,
        callerToken: container.identityGateway.newCallerToken(),
        credential: {
          credentialId,
          kind: "email",
          label: "",
          usableForLogin: true,
        },
        locators: [coordinate],
      }),
    ).resolves.toBeUndefined();

    await inUserDataStorage(userId, (storage) => {
      expect(countRows(storage, "account")).toBe(1);
      expect(countRows(storage, "operations")).toBe(1);
    });
  });

  // `target_locators` is the only material a terminated saga's clean-up
  // works from. Accepting a re-send that carried a different credential
  // would leave that column describing material the object does not hold,
  // and the clean-up would reclaim coordinates nobody issued while
  // leaving the live ones behind.
  it("refuses a re-send of the same procedure carrying different material", async () => {
    const container = createTestContainer();
    const email = nextEmail();
    const { userId, operationId, coordinate } = await runPhasesUpToActivation(
      container,
      email,
    );

    const error = await capture(() =>
      container.identityGateway.initializeAccount({
        userId,
        operationId,
        callerToken: container.identityGateway.newCallerToken(),
        credential: {
          credentialId: container.idGenerator.next(),
          kind: "email",
          label: "",
          usableForLogin: true,
        },
        locators: [coordinate],
      }),
    );

    expect(isConflictError(error)).toBe(true);
    expect(isConflictError(error) && error.code).toBe(
      "OPERATION_PAYLOAD_MISMATCH",
    );

    await inUserDataStorage(userId, (storage) => {
      expect(countRows(storage, "operations")).toBe(1);
      expect(readOperation(storage)?.phase).toBe("initialized");
    });
  });

  // The coordinates are inside the digest too, so a re-send naming other
  // ones is refused instead of converging onto the recorded set and
  // leaving `target_locators` describing coordinates the saga abandoned.
  it("refuses a re-send of the same procedure carrying different locators", async () => {
    const container = createTestContainer();
    const email = nextEmail();
    const { userId, credentialId, operationId, coordinate } =
      await runPhasesUpToActivation(container, email);
    const other = await container.identityGateway.deriveEmailCoordinate(
      Email.create(nextEmail()),
      credentialId,
    );

    const error = await capture(() =>
      container.identityGateway.initializeAccount({
        userId,
        operationId,
        callerToken: container.identityGateway.newCallerToken(),
        credential: {
          credentialId,
          kind: "email",
          label: "",
          usableForLogin: true,
        },
        locators: [other],
      }),
    );

    expect(isConflictError(error)).toBe(true);
    expect(isConflictError(error) && error.code).toBe(
      "OPERATION_PAYLOAD_MISMATCH",
    );

    await inUserDataStorage(userId, (storage) => {
      expect(countRows(storage, "operations")).toBe(1);
      expect(
        JSON.parse(readOperation(storage)?.target_locators ?? "null"),
      ).toEqual([{ ...coordinate }]);
    });
  });

  it("refuses a different procedure addressing the same object", async () => {
    const container = createTestContainer();
    const email = nextEmail();
    const { userId, credentialId, coordinate } = await runPhasesUpToActivation(
      container,
      email,
    );

    const error = await capture(() =>
      container.identityGateway.initializeAccount({
        userId,
        operationId: container.idGenerator.next(),
        callerToken: container.identityGateway.newCallerToken(),
        credential: {
          credentialId,
          kind: "email",
          label: "",
          usableForLogin: true,
        },
        locators: [coordinate],
      }),
    );

    expect(isConflictError(error)).toBe(true);
    expect(isConflictError(error) && error.code).toBe(
      "ACCOUNT_ALREADY_INITIALIZED",
    );
  });
});

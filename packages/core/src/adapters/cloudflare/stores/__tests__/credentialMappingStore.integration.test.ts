import { runInDurableObject } from "cloudflare:test";
import { isSystemError } from "@repo/core/application/errors";
import type { IdentityDirectoryUnitOfWorkContext } from "@repo/core/application/execution/unitOfWork";
import type {
  CredentialCoordinate,
  ReserveCredentialParams,
} from "@repo/core/domain/identity/ports/credentialMappingRepository";
import { CredentialId, UserId } from "@repo/core/domain/identity/valueObject";
import { describe, expect, it } from "vitest";
import {
  initialiseBucket,
  nextBucket,
  seamOf,
  type UnitOfWorkSeam,
} from "../../__tests__/helpers";
import { encodeMapping } from "../../crypto/locatorDerivation";
import { CALLER_TOKEN_MIN_LENGTH } from "../credentialMappingStore";

const CALLER_TOKEN = "c".repeat(CALLER_TOKEN_MIN_LENGTH);
const OTHER_CALLER_TOKEN = "d".repeat(CALLER_TOKEN_MIN_LENGTH);
const SHORT_CALLER_TOKEN = "c".repeat(CALLER_TOKEN_MIN_LENGTH - 1);
const OPERATION_ID = "operation-1";
const OTHER_OPERATION_ID = "operation-2";
const OWNER = UserId.create("user-1");
const OTHER_OWNER = UserId.create("user-2");
const VERIFIER = "verifier-v1";
const PENDING_VERIFIER = "verifier-v2";

const CREDENTIAL_ID = "cred-1";
const OTHER_CREDENTIAL_ID = "cred-2";

const COORDINATE: CredentialCoordinate = {
  credentialId: CredentialId.create(CREDENTIAL_ID),
  kind: "email",
  mapping: encodeMapping({
    kind: "email",
    hmac: "a".repeat(64),
    generation: 1,
    bucketIndex: 0,
  }),
};

// The same routing material, named for a different credential.
const REBOUND_COORDINATE: CredentialCoordinate = {
  ...COORDINATE,
  credentialId: CredentialId.create(OTHER_CREDENTIAL_ID),
};

type MappingRow = Readonly<{
  credential_id: string;
  status: string;
  user_id: string | null;
  password_verifier: string | null;
  pending_verifier: string | null;
  change_state: string | null;
  change_origin: string | null;
  credential_version: number;
  encrypted_canonical: string;
  encryption_nonce: string;
  failed_attempts: number;
  next_attempt_allowed_at: number | null;
  caller_token: string;
}>;

// Every statement here is bound to one `credential_id`: the bucket is
// addressed by name and shared with whatever else routes to it, so a
// predicate on the whole table would read (or count) rows this suite did
// not write.
function rowOf(
  storage: DurableObjectStorage,
  credentialId: string,
): MappingRow | undefined {
  return storage.sql
    .exec<MappingRow>(
      `SELECT credential_id, status, user_id, password_verifier, pending_verifier,
              change_state, change_origin, credential_version, encrypted_canonical,
              encryption_nonce, failed_attempts, next_attempt_allowed_at, caller_token
       FROM credential_mappings WHERE credential_id = ?`,
      credentialId,
    )
    .toArray()[0];
}

function markAdvanced(
  storage: DurableObjectStorage,
  credentialId: string,
): void {
  storage.sql.exec(
    `UPDATE credential_mappings
     SET change_state = 'advanced', failed_attempts = 4, next_attempt_allowed_at = 1
     WHERE credential_id = ?`,
    credentialId,
  );
}

type Seam = UnitOfWorkSeam<IdentityDirectoryUnitOfWorkContext>;

function reserve(
  seam: Seam,
  coord: CredentialCoordinate,
  overrides: Partial<ReserveCredentialParams> = {},
): Promise<void> {
  return seam.runUnitOfWork((ctx) => {
    ctx.credentialMappingWriter.reserveCredential({
      coordinate: coord,
      operationId: OPERATION_ID,
      candidateUserId: OWNER,
      callerToken: CALLER_TOKEN,
      sealedCanonical: {
        ciphertext: "ciphertext",
        encryptionGeneration: 1,
        nonce: "nonce",
      },
      passwordVerifier: VERIFIER,
      reservedUntil: new Date("2026-01-01T00:00:00.000Z"),
      coordinatorRole: { role: "coordinator", locators: [coord] },
      ...overrides,
    });
  });
}

function activate(seam: Seam, coord: CredentialCoordinate): Promise<boolean> {
  return seam.runUnitOfWork<boolean>((ctx) =>
    ctx.credentialMappingWriter.activateReservation({
      coordinate: coord,
      operationId: OPERATION_ID,
      userId: OWNER,
    }),
  );
}

function beginChange(
  seam: Seam,
  coord: CredentialCoordinate,
  operationId = OPERATION_ID,
): Promise<boolean> {
  return seam.runUnitOfWork<boolean>((ctx) =>
    ctx.credentialMappingWriter.beginCredentialChange({
      coordinate: coord,
      operationId,
      pendingVerifier: PENDING_VERIFIER,
      changeOrigin: "reset",
    }),
  );
}

async function inBucket(
  fn: (seam: Seam, storage: DurableObjectStorage) => Promise<void>,
): Promise<void> {
  const stub = await initialiseBucket(nextBucket());
  await runInDurableObject(stub, async (instance, state) => {
    await fn(
      seamOf<IdentityDirectoryUnitOfWorkContext>(instance),
      state.storage,
    );
  });
}

async function capture(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    await fn();
    return undefined;
  } catch (error) {
    return error;
  }
}

// None of the four operations below has a caller in shipped code, so what
// their CAS predicate does — one row where it matches, none where it does
// not — is fixed here and nowhere else. A predicate that quietly widened
// would otherwise only show up once #12 / #74 wire the callers, by which
// time it deletes or promotes somebody else's row.

describe("cancelReservation — the two bindings, and nothing else", () => {
  it("deletes the row the caller binding and the credential id both name", async () => {
    await inBucket(async (seam, storage) => {
      await reserve(seam, COORDINATE);

      await seam.runUnitOfWork((ctx) =>
        ctx.credentialMappingWriter.cancelReservation({
          coordinate: COORDINATE,
          callerToken: CALLER_TOKEN,
        }),
      );

      expect(rowOf(storage, CREDENTIAL_ID)).toBeUndefined();
    });
  });

  it("leaves the row when the caller binding is a different one", async () => {
    await inBucket(async (seam, storage) => {
      await reserve(seam, COORDINATE);

      await seam.runUnitOfWork((ctx) =>
        ctx.credentialMappingWriter.cancelReservation({
          coordinate: COORDINATE,
          callerToken: OTHER_CALLER_TOKEN,
        }),
      );

      expect(rowOf(storage, CREDENTIAL_ID)?.caller_token).toBe(CALLER_TOKEN);
    });
  });

  // Without the credential-id binding this deletes the row a *different*
  // procedure took after the canonical value came free — the routing
  // material is the same either way.
  it("leaves the row when the coordinate names a different credential", async () => {
    await inBucket(async (seam, storage) => {
      await reserve(seam, COORDINATE);

      await seam.runUnitOfWork((ctx) =>
        ctx.credentialMappingWriter.cancelReservation({
          coordinate: REBOUND_COORDINATE,
          callerToken: CALLER_TOKEN,
        }),
      );

      expect(rowOf(storage, CREDENTIAL_ID)?.credential_id).toBe(CREDENTIAL_ID);
    });
  });

  it("takes a caller binding below the floor as an idempotent success that deletes nothing", async () => {
    await inBucket(async (seam, storage) => {
      await reserve(seam, COORDINATE);

      await expect(
        seam.runUnitOfWork((ctx) =>
          ctx.credentialMappingWriter.cancelReservation({
            coordinate: COORDINATE,
            callerToken: SHORT_CALLER_TOKEN,
          }),
        ),
      ).resolves.toBeUndefined();

      expect(rowOf(storage, CREDENTIAL_ID)?.credential_id).toBe(CREDENTIAL_ID);
    });
  });
});

describe("beginCredentialChange — bound to the procedure holding the row", () => {
  it("parks the verifier on the row its own procedure holds", async () => {
    await inBucket(async (seam, storage) => {
      await reserve(seam, COORDINATE);

      await expect(beginChange(seam, COORDINATE)).resolves.toBe(true);

      expect(rowOf(storage, CREDENTIAL_ID)).toMatchObject({
        password_verifier: VERIFIER,
        pending_verifier: PENDING_VERIFIER,
        change_state: "pending",
        change_origin: "reset",
      });
    });
  });

  it("matches no row when another procedure holds it", async () => {
    await inBucket(async (seam, storage) => {
      await reserve(seam, COORDINATE);

      await expect(
        beginChange(seam, COORDINATE, OTHER_OPERATION_ID),
      ).resolves.toBe(false);

      expect(rowOf(storage, CREDENTIAL_ID)).toMatchObject({
        pending_verifier: null,
        change_state: null,
        change_origin: null,
      });
    });
  });

  it("matches no row when the coordinate names a different credential", async () => {
    await inBucket(async (seam, storage) => {
      await reserve(seam, COORDINATE);

      await expect(beginChange(seam, REBOUND_COORDINATE)).resolves.toBe(false);

      expect(rowOf(storage, CREDENTIAL_ID)?.change_state).toBeNull();
    });
  });
});

describe("promoteVerifier — the two conditions, and that is all of them", () => {
  it("promotes an advanced row held by the same procedure, and lifts the lockout with it", async () => {
    await inBucket(async (seam, storage) => {
      await reserve(seam, COORDINATE);
      await beginChange(seam, COORDINATE);
      markAdvanced(storage, CREDENTIAL_ID);

      await expect(
        seam.runUnitOfWork<boolean>((ctx) =>
          ctx.credentialMappingWriter.promoteVerifier({
            coordinate: COORDINATE,
            operationId: OPERATION_ID,
            credentialVersion: 7,
          }),
        ),
      ).resolves.toBe(true);

      expect(rowOf(storage, CREDENTIAL_ID)).toMatchObject({
        password_verifier: PENDING_VERIFIER,
        pending_verifier: null,
        change_state: null,
        change_origin: null,
        credential_version: 7,
        failed_attempts: 0,
        next_attempt_allowed_at: null,
      });
    });
  });

  // `'pending'` is the fail-closed intermediate state: promoting from it
  // would make a verifier real that the change procedure has not carried
  // through its second stage.
  it("matches no row while the change is still pending", async () => {
    await inBucket(async (seam, storage) => {
      await reserve(seam, COORDINATE);
      await beginChange(seam, COORDINATE);

      await expect(
        seam.runUnitOfWork<boolean>((ctx) =>
          ctx.credentialMappingWriter.promoteVerifier({
            coordinate: COORDINATE,
            operationId: OPERATION_ID,
            credentialVersion: 7,
          }),
        ),
      ).resolves.toBe(false);

      expect(rowOf(storage, CREDENTIAL_ID)).toMatchObject({
        password_verifier: VERIFIER,
        pending_verifier: PENDING_VERIFIER,
        change_state: "pending",
      });
    });
  });

  // The window this closes is real: a call into the user's own Durable
  // Object sits between the read and this write, and another procedure can
  // park its verifier inside it.
  it("matches no row when another procedure parked the advanced verifier", async () => {
    await inBucket(async (seam, storage) => {
      await reserve(seam, COORDINATE);
      await beginChange(seam, COORDINATE);
      markAdvanced(storage, CREDENTIAL_ID);

      await expect(
        seam.runUnitOfWork<boolean>((ctx) =>
          ctx.credentialMappingWriter.promoteVerifier({
            coordinate: COORDINATE,
            operationId: OTHER_OPERATION_ID,
            credentialVersion: 7,
          }),
        ),
      ).resolves.toBe(false);

      expect(rowOf(storage, CREDENTIAL_ID)).toMatchObject({
        password_verifier: VERIFIER,
        pending_verifier: PENDING_VERIFIER,
        change_state: "advanced",
        failed_attempts: 4,
      });
    });
  });
});

describe("deleteMapping — bound by the owner and the caller binding", () => {
  it("removes a settled mapping both bindings name", async () => {
    await inBucket(async (seam, storage) => {
      await reserve(seam, COORDINATE);
      await activate(seam, COORDINATE);

      await seam.runUnitOfWork((ctx) =>
        ctx.credentialMappingWriter.deleteMapping({
          coordinate: COORDINATE,
          userId: OWNER,
          callerToken: CALLER_TOKEN,
        }),
      );

      expect(rowOf(storage, CREDENTIAL_ID)).toBeUndefined();
    });
  });

  it("leaves the row when the owner is a different one", async () => {
    await inBucket(async (seam, storage) => {
      await reserve(seam, COORDINATE);
      await activate(seam, COORDINATE);

      await seam.runUnitOfWork((ctx) =>
        ctx.credentialMappingWriter.deleteMapping({
          coordinate: COORDINATE,
          userId: OTHER_OWNER,
          callerToken: CALLER_TOKEN,
        }),
      );

      expect(rowOf(storage, CREDENTIAL_ID)?.user_id).toBe(OWNER);
    });
  });

  it("leaves the row when the caller binding is a different one", async () => {
    await inBucket(async (seam, storage) => {
      await reserve(seam, COORDINATE);
      await activate(seam, COORDINATE);

      await seam.runUnitOfWork((ctx) =>
        ctx.credentialMappingWriter.deleteMapping({
          coordinate: COORDINATE,
          userId: OWNER,
          callerToken: OTHER_CALLER_TOKEN,
        }),
      );

      expect(rowOf(storage, CREDENTIAL_ID)?.caller_token).toBe(CALLER_TOKEN);
    });
  });

  // A reservation has no settled owner, so one of the two bindings cannot
  // hold whatever the caller supplies — which is why a terminated
  // procedure's clean-up uses `cancelReservation` instead.
  it("cannot reach a reservation row, because it has no owner to bind to", async () => {
    await inBucket(async (seam, storage) => {
      await reserve(seam, COORDINATE);

      await seam.runUnitOfWork((ctx) =>
        ctx.credentialMappingWriter.deleteMapping({
          coordinate: COORDINATE,
          userId: OWNER,
          callerToken: CALLER_TOKEN,
        }),
      );

      expect(rowOf(storage, CREDENTIAL_ID)).toMatchObject({
        status: "reserved",
        user_id: null,
      });
    });
  });

  it("takes a caller binding below the floor as an idempotent success that deletes nothing", async () => {
    await inBucket(async (seam, storage) => {
      await reserve(seam, COORDINATE);
      await activate(seam, COORDINATE);

      await expect(
        seam.runUnitOfWork((ctx) =>
          ctx.credentialMappingWriter.deleteMapping({
            coordinate: COORDINATE,
            userId: OWNER,
            callerToken: SHORT_CALLER_TOKEN,
          }),
        ),
      ).resolves.toBeUndefined();

      expect(rowOf(storage, CREDENTIAL_ID)?.credential_id).toBe(CREDENTIAL_ID);
    });
  });
});

// The other half of the floor: a reservation is the write that *mints* the
// binding, so a value too short to be one is a deployment fault rather
// than an idempotent no-op, and it must not leave a row behind that no
// later clean-up could name.
describe("the caller-binding floor on the reservation side", () => {
  it("refuses a reservation whose binding is below the floor, and writes nothing", async () => {
    await inBucket(async (seam, storage) => {
      const error = await capture(() =>
        reserve(seam, COORDINATE, { callerToken: SHORT_CALLER_TOKEN }),
      );

      expect(isSystemError(error)).toBe(true);
      expect(isSystemError(error) && error.code).toBe("CONFIGURATION_ERROR");
      expect(rowOf(storage, CREDENTIAL_ID)).toBeUndefined();
    });
  });
});

describe("reserveCredential — the re-send that converges on its own row", () => {
  it("succeeds and replaces the sealed canonical, nonce and all", async () => {
    await inBucket(async (seam, storage) => {
      await reserve(seam, COORDINATE);

      await expect(
        reserve(seam, COORDINATE, {
          sealedCanonical: {
            ciphertext: "ciphertext-2",
            encryptionGeneration: 1,
            nonce: "nonce-2",
          },
        }),
      ).resolves.toBeUndefined();

      expect(rowOf(storage, CREDENTIAL_ID)).toMatchObject({
        encrypted_canonical: "ciphertext-2",
        encryption_nonce: "nonce-2",
      });
    });
  });

  // What holds this is the absence of `status` from the update branch's
  // `SET`, so nothing but this test notices a column added back to it.
  it("leaves a settled mapping settled when the re-send arrives after activation", async () => {
    await inBucket(async (seam, storage) => {
      await reserve(seam, COORDINATE);
      await activate(seam, COORDINATE);

      await expect(reserve(seam, COORDINATE)).resolves.toBeUndefined();

      expect(rowOf(storage, CREDENTIAL_ID)).toMatchObject({
        status: "active",
        user_id: OWNER,
      });
    });
  });
});

describe("activateReservation — bound to the procedure that took the reservation", () => {
  it("matches no row when another procedure holds the reservation", async () => {
    await inBucket(async (seam, storage) => {
      await reserve(seam, COORDINATE, { operationId: OTHER_OPERATION_ID });

      await expect(activate(seam, COORDINATE)).resolves.toBe(false);

      expect(rowOf(storage, CREDENTIAL_ID)).toMatchObject({
        status: "reserved",
        user_id: null,
      });
    });
  });

  it("matches no row when the coordinate names a different credential", async () => {
    await inBucket(async (seam, storage) => {
      await reserve(seam, COORDINATE);

      await expect(activate(seam, REBOUND_COORDINATE)).resolves.toBe(false);

      expect(rowOf(storage, CREDENTIAL_ID)?.status).toBe("reserved");
    });
  });
});

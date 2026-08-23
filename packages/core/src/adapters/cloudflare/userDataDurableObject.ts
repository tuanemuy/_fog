import type { RpcEnvelope } from "@repo/core/application/delivery/types";
import { ConflictError, ValidationError } from "@repo/core/application/errors";
import type { UserDataUnitOfWorkContext } from "@repo/core/application/execution/unitOfWork";
import type {
  AccountStateView,
  CredentialCoordinateInput,
  CredentialLocatorView,
  CredentialRefInput,
  InitializeAccountInput,
  RecordCredentialLocatorInput,
  UserSettingsView,
} from "@repo/core/application/identity/rpc";
import { SystemClock } from "@repo/core/application/ports/clock";
import { UuidV7Generator } from "@repo/core/application/ports/idGenerator";
import { ConsoleLogger } from "@repo/core/application/ports/logger";
import type { CredentialRef } from "@repo/core/domain/identity/entity";
import { User } from "@repo/core/domain/identity/entity";
import type { CredentialLocator } from "@repo/core/domain/identity/ports/credentialLocatorStore";
import type { CredentialKind } from "@repo/core/domain/identity/ports/credentialMappingRepository";
import { CredentialId } from "@repo/core/domain/identity/valueObject";
import {
  AsyncWorkDurableObject,
  type StateWorkerEnv,
} from "./durableObjectBase";
import { isInitialized } from "./migrationGate";
import { canonicalPayloadDigest } from "./payloadDigest";
import { USER_DATA_MIGRATION_PLAN } from "./schema/userData";
import { UserDataUnitOfWorkProvider } from "./unitOfWork";

/**
 * One user's data, in one Durable Object.
 *
 * **`allowInitialize` is `false`.** The schema gate never materialises
 * this class; `initializeAccount` does, through the base class's
 * initialising seam, which commits the schema together with the account
 * row. Keeping the gate's branch closed is what stops a correctly signed
 * session for a `userId` that does not exist, or a recovery pass
 * addressing an uninitialised object, from creating an **empty** one —
 * every table and `_meta`, but no account row. An empty object cannot be
 * reached from the bucket's user listing and its internal id cannot be
 * turned back into a `userId`, so it can be neither reclaimed nor found.
 *
 * Zero event types are defined for this DO class. It carries
 * `outbox_events` and the relay all the same, because what is placed on
 * both classes is the table and the machinery, not the event types.
 */
export class UserDataDurableObject extends AsyncWorkDurableObject<UserDataUnitOfWorkContext> {
  constructor(ctx: DurableObjectState, env: StateWorkerEnv) {
    super(ctx, env, {
      plan: USER_DATA_MIGRATION_PLAN,
      allowInitialize: false,
      clock: SystemClock,
      idGenerator: UuidV7Generator,
      logger: ConsoleLogger,
    });
  }

  protected override createUnitOfWorkProvider(): UserDataUnitOfWorkProvider {
    return new UserDataUnitOfWorkProvider(
      this.ctx.storage,
      this.config.clock,
      this.config.idGenerator,
    );
  }

  /**
   * Phase 2 of the registration saga: the write that brings this object
   * into existence.
   *
   * Four things land in **one** `transactionSync` — the schema, the
   * settings and account rows, the caller binding, and the `operations`
   * row. The last is the only record that this object was created by this
   * procedure, and the clean-up's guard reads it; the caller binding is
   * the only material behind every operation the directory side later
   * issues back here, so an object missing either is unusable in a way
   * nothing downstream can repair.
   *
   * **A re-send converges without writing.** An already-initialised object
   * whose `operations` row carries this procedure *and the same payload
   * digest* answers success — the saga is resuming. A missing row is a
   * different procedure addressing somebody's account; a row whose digest
   * differs is the same id re-sent with other material. Both are refused,
   * and the digest half is what keeps `target_locators` describing the
   * material the object actually holds, because the coordinates written
   * to that column are the same ones the digest is taken over.
   *
   * **Limit: `callerToken` is outside the digest** — the column stores the
   * canonical payload unhashed, so a secret placed in it would be
   * persisted in the clear — and the directory side converges on
   * `operation_id` alone, so making the two sides refuse the same re-sends
   * belongs to the recovery machinery (#74).
   */
  async initializeAccount(
    input: InitializeAccountInput,
  ): Promise<RpcEnvelope<void>> {
    return this.envelope(async () => {
      const now = this.config.clock.now();
      const credential = toCredentialRef(input.credential);
      const user = User.registerWithPassword(
        { id: input.userId, credential },
        now,
      );
      const operationId = requireText(input.operationId, "operationId");
      const callerToken = requireText(input.callerToken, "callerToken");
      const locators = input.locators.map(toCoordinate);
      // Derived from the input rather than taken from it: the digest is
      // what makes a re-send with different material a conflict, so it
      // must be a function of the material and of nothing else.
      const payload = {
        userId: user.id,
        credentialId: credential.credentialId,
        locators,
      };

      if (isInitialized(this.ctx.storage.sql)) {
        await this.enterRpc();
        const recorded = this.recordedPayloadDigest(operationId);
        if (recorded === null) {
          throw new ConflictError(
            "ACCOUNT_ALREADY_INITIALIZED",
            "This account has already been initialised",
          );
        }
        if (recorded !== canonicalPayloadDigest(payload)) {
          throw new ConflictError(
            "OPERATION_PAYLOAD_MISMATCH",
            `Operation ${operationId} was already recorded with a different payload`,
          );
        }
        return;
      }

      await this.runInitializingUnitOfWork((ctx) => {
        ctx.userSettingsRepository.insert(user);
        ctx.accountStore.initializeCallerBinding(callerToken);
        ctx.recordOperation({
          operationId,
          kind: "signup",
          payload,
          phase: "initialized",
          targetLocators: locators.map((locator) => ({ ...locator })),
        });
      });
    });
  }

  /**
   * Phase 4: the reverse index and the phase advance, in one transaction.
   *
   * Splitting them would leave a stable state in which the user can log in
   * while the procedure still reads as unfinished — and the clean-up that
   * runs after a terminated saga would then be entitled to abandon a
   * completed account.
   *
   * **Limit: this entry point does not check the caller binding today** —
   * the issuers that require the check (`record-remapped-locator` /
   * `abandon-account`) are outside this slice.
   */
  async recordCredentialLocator(
    input: RecordCredentialLocatorInput,
  ): Promise<RpcEnvelope<void>> {
    return this.envelope(async () => {
      const locator = toLocator(input);
      const operationId = requireText(input.operationId, "operationId");
      await this.runUnitOfWork((ctx) => {
        ctx.credentialLocatorStore.record(locator);
        ctx.updateOperation({ operationId, phase: "done" });
      });
    });
  }

  /**
   * The reachability check login runs, and the authority on it: a
   * credential absent here does not reach this account, whatever the
   * directory side says.
   */
  async findCredentialLocator(
    credentialId: string,
  ): Promise<RpcEnvelope<CredentialLocatorView | null>> {
    return this.envelope(async () => {
      const id = CredentialId.create(credentialId);
      const locator = await this.runUnitOfWork((ctx) =>
        ctx.credentialLocatorStore.findByCredentialId(id),
      );
      return locator === null ? null : toLocatorView(locator);
    });
  }

  /** The settings half of the signed-in user's own view. */
  async readUserSettings(): Promise<RpcEnvelope<UserSettingsView | null>> {
    return this.envelope(async () => {
      const found = await this.runUnitOfWork((ctx) =>
        ctx.userSettingsRepository.find(),
      );
      if (found === null) return null;
      return {
        userId: found.entity.id,
        credentials: found.entity.credentials.map((credential) => ({
          credentialId: credential.credentialId,
          kind: credential.kind,
          label: credential.label,
          usableForLogin: credential.usableForLogin,
        })),
        trashRetentionDays: found.entity.trashRetentionDays,
        version: found.entity.version,
      } satisfies UserSettingsView;
    });
  }

  /**
   * The account row's state — the authority on session expiry.
   *
   * Read on the request path: a session token carries the generation it
   * was issued under, and a token older than this value is not accepted.
   * No cache sits in front of it, because a cache is a window in which a
   * revoked session still works.
   */
  async readAccountState(): Promise<RpcEnvelope<AccountStateView | null>> {
    return this.envelope(async () => {
      const state = await this.runUnitOfWork((ctx) => ctx.accountStore.find());
      return state === null ? null : { ...state };
    });
  }

  private recordedPayloadDigest(operationId: string): string | null {
    return (
      this.ctx.storage.sql
        .exec<{ payload_digest: string }>(
          "SELECT payload_digest FROM operations WHERE operation_id = ?",
          operationId,
        )
        .toArray()[0]?.payload_digest ?? null
    );
  }
}

// The value objects are rebuilt here rather than trusted from the wire:
// this reconstruction is the second of the two input-validation points,
// and the RPC hop is not a third one.
function credentialKindOf(raw: string): CredentialKind {
  if (raw !== "email" && raw !== "sso") {
    throw new ValidationError("INVALID_RPC_INPUT", "Unknown credential kind");
  }
  return raw;
}

function requireText(raw: string, field: string): string {
  if (typeof raw !== "string" || raw.length === 0) {
    throw new ValidationError("INVALID_RPC_INPUT", `Missing ${field}`);
  }
  return raw;
}

function toCredentialRef(input: CredentialRefInput): CredentialRef {
  return {
    credentialId: CredentialId.create(input.credentialId),
    kind: credentialKindOf(input.kind),
    label: input.label,
    usableForLogin: input.usableForLogin,
  };
}

function toCoordinate(input: CredentialCoordinateInput): {
  credentialId: string;
  kind: CredentialKind;
  mapping: string;
} {
  return {
    credentialId: CredentialId.create(input.credentialId),
    kind: credentialKindOf(input.kind),
    mapping: requireText(input.mapping, "locator mapping"),
  };
}

function toLocator(input: RecordCredentialLocatorInput): CredentialLocator {
  return {
    credentialId: CredentialId.create(input.credentialId),
    kind: credentialKindOf(input.kind),
    mapping: requireText(input.mapping, "mapping"),
    credentialVersion: input.credentialVersion,
    usableForLogin: input.usableForLogin,
    label: input.label,
  };
}

function toLocatorView(locator: CredentialLocator): CredentialLocatorView {
  return {
    credentialId: locator.credentialId,
    kind: locator.kind,
    mapping: locator.mapping,
    credentialVersion: locator.credentialVersion,
    usableForLogin: locator.usableForLogin,
    label: locator.label,
  };
}

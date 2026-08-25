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
import type {
  ActorRpcInput,
  JumpToDateRpcInput,
  MemoRowView,
  PostMemoRpcInput,
  ShowMemoInTimelineRpcInput,
  ShowMemoInTimelineRpcView,
  TimelineAroundRpcView,
  TimelinePageRpcInput,
  TimelinePageRpcView,
} from "@repo/core/application/memo/rpc";
import { SystemClock } from "@repo/core/application/ports/clock";
import { UuidV7Generator } from "@repo/core/application/ports/idGenerator";
import { ConsoleLogger } from "@repo/core/application/ports/logger";
import type { CredentialRef } from "@repo/core/domain/identity/entity";
import { User } from "@repo/core/domain/identity/entity";
import type { CredentialLocator } from "@repo/core/domain/identity/ports/credentialLocatorStore";
import type { CredentialKind } from "@repo/core/domain/identity/ports/credentialMappingRepository";
import {
  Actor,
  CredentialId,
  UserId,
} from "@repo/core/domain/identity/valueObject";
import type { ActiveMemo } from "@repo/core/domain/memo/entity";
import { Memo } from "@repo/core/domain/memo/entity";
import type { TimelineAround } from "@repo/core/domain/memo/ports/memoRepository";
import { MemoId, TimelineCursor } from "@repo/core/domain/memo/valueObject";
import {
  AsyncWorkDurableObject,
  type StateWorkerEnv,
} from "./durableObjectBase";
import { isInitialized } from "./migrationGate";
import { canonicalPayloadDigest } from "./payloadDigest";
import { USER_DATA_MIGRATION_PLAN } from "./schema/userData";
import { assertTimelineLimit } from "./stores/memoRepository";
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

  /**
   * Posts a memo: the memo row, its first revision and the search entry,
   * in one `transactionSync`.
   *
   * **The domain transition happens here rather than in the usecase**, on
   * the shape identity already follows: the request container holds no
   * unit of work, because the transaction scope is this object. So the
   * value objects are rebuilt at this entry — the second validation
   * point — the aggregate is created, and the usecase on the far side
   * orchestrates the round trip and projects the result.
   *
   * `now` is this object's clock and `memoId` came from the caller's
   * `IdGenerator`: neither is ambient, and the domain reads neither.
   *
   * **No event is emitted, and none exists to emit.** The memo domain
   * defines no event type — the revision table already holds the business
   * history, and no consumer is waiting on one.
   */
  async postMemo(input: PostMemoRpcInput): Promise<RpcEnvelope<MemoRowView>> {
    return this.envelope(async () => {
      const now = this.config.clock.now();
      const userId = UserId.create(input.userId);
      const { memo, initialRevision } = Memo.create(
        {
          id: input.memoId,
          userId,
          body: input.body,
          actor: toActor(input.actor, userId),
        },
        now,
      );
      await this.runUnitOfWork((ctx) => {
        ctx.memoRepository.insert(memo);
        ctx.memoRepository.insertRevision(initialRevision);
      });
      return toMemoRowView(memo);
    });
  }

  /** One page of the timeline, read from a cursor position in one direction. */
  async readTimelinePage(
    query: TimelinePageRpcInput,
  ): Promise<RpcEnvelope<TimelinePageRpcView>> {
    return this.envelope(async () => {
      const cursor =
        query.cursor === null ? null : TimelineCursor.create(query.cursor);
      const page = await this.runUnitOfWork((ctx) =>
        ctx.memoRepository.findTimelinePage({
          cursor,
          direction: query.direction,
          limit: query.limit,
          keyword: query.keyword,
        }),
      );
      return {
        items: page.items.map(toMemoRowView),
        nextCursor: page.nextCursor,
      } satisfies TimelinePageRpcView;
    });
  }

  /** The page around a date, or around the nearest memo to it. */
  async readTimelineAroundDate(
    input: JumpToDateRpcInput,
  ): Promise<RpcEnvelope<TimelineAroundRpcView>> {
    return this.envelope(async () => {
      const date = toInstant(input.dateMs);
      const around = await this.runUnitOfWork((ctx) =>
        ctx.memoRepository.findTimelineAround(
          { kind: "date", date },
          { limit: input.limit, keyword: input.keyword },
        ),
      );
      return toAroundView(around);
    });
  }

  /**
   * The page a given memo sits in, for the "jump to it in the timeline"
   * arrivals from other screens.
   *
   * The state is decided from `findByIdIncludingTrashed`, which is the
   * human UI's read path: a trashed memo has to be distinguishable from an
   * absent one here, because the screen says something different for each.
   * A memo belonging to somebody else is simply not in this object, so it
   * reads as absent without a check of its own.
   */
  async readTimelineAroundMemo(
    input: ShowMemoInTimelineRpcInput,
  ): Promise<RpcEnvelope<ShowMemoInTimelineRpcView>> {
    return this.envelope(async () => {
      const memoId = MemoId.create(input.memoId);
      // Checked before the lookup, not after: an absent or trashed target
      // never reaches `findTimelineAround`, so leaving the range to that
      // method would let a malformed request pass whenever the memo
      // happens not to be there.
      assertTimelineLimit(input.limit);
      const result = await this.runUnitOfWork((ctx) => {
        const found = ctx.memoRepository.findByIdIncludingTrashed(memoId);
        if (found === null) return { targetState: "notFound" } as const;
        if (found.entity.status === "trashed") {
          return { targetState: "trashed" } as const;
        }
        return {
          targetState: "found",
          around: ctx.memoRepository.findTimelineAround(
            { kind: "memo", memoId },
            { limit: input.limit, keyword: null },
          ),
        } as const;
      });

      if (result.targetState !== "found") {
        return {
          targetState: result.targetState,
          targetMemoId: memoId,
          items: [],
          olderCursor: null,
          newerCursor: null,
        } satisfies ShowMemoInTimelineRpcView;
      }
      return {
        targetState: "found",
        targetMemoId: memoId,
        ...toAroundView(result.around),
      } satisfies ShowMemoInTimelineRpcView;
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

function toActor(input: ActorRpcInput, userId: UserId): Actor {
  if (input.kind !== "user") {
    throw new ValidationError("INVALID_RPC_INPUT", "Unknown actor kind");
  }
  return Actor.user(userId);
}

function toMemoRowView(memo: ActiveMemo): MemoRowView {
  return {
    id: memo.id,
    body: memo.body,
    postedAt: memo.postedAt.getTime(),
    updatedAt: memo.updatedAt.getTime(),
    latestRevisionNumber: memo.latestRevisionNumber,
    version: memo.version,
  };
}

/**
 * The instant a date jump anchors on, rebuilt from the wire.
 *
 * An invalid `Date` does not raise on its own: it binds as `NULL` and the
 * comparison answers with a silently empty page, so the check has to
 * happen here. `Number.isFinite` alone does not cover it either — a finite
 * millisecond past the `Date` range yields the same invalid instant.
 */
function toInstant(dateMs: number): Date {
  const at = new Date(dateMs);
  if (!Number.isFinite(dateMs) || Number.isNaN(at.getTime())) {
    throw new ValidationError(
      "INVALID_RPC_INPUT",
      "dateMs must be a finite epoch millisecond within the Date range",
    );
  }
  return at;
}

function toAroundView(around: TimelineAround): TimelineAroundRpcView {
  return {
    items: around.items.map(toMemoRowView),
    olderCursor: around.olderCursor,
    newerCursor: around.newerCursor,
  };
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

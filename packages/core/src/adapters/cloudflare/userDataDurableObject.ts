import type { RpcEnvelope } from "@repo/core/application/delivery/types";
import {
  ConflictError,
  NotFoundError,
  SystemError,
  SystemErrorCode,
  ValidationError,
} from "@repo/core/application/errors";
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
  CreateTopicRpcInput,
  GetTopicRpcInput,
  GetTopicRpcView,
  ListTopicsRpcInput,
  ListTopicsRpcView,
  TopicRowView,
  UpdateTopicRpcInput,
} from "@repo/core/application/knowledge/rpc";
import type {
  ActorRpcInput,
  ActorRpcView,
  DiffMemoRevisionsRpcInput,
  DiffMemoRevisionsRpcView,
  EditMemoRpcInput,
  EditMemoRpcView,
  JumpToDateRpcInput,
  ListMemoRevisionsRpcInput,
  ListMemoRevisionsRpcView,
  MemoRowView,
  PostMemoRpcInput,
  RevisionRowView,
  RevisionSummaryRowView,
  RollbackMemoRpcInput,
  RollbackMemoRpcView,
  ShowMemoInTimelineRpcInput,
  ShowMemoInTimelineRpcView,
  TimelineAroundRpcView,
  TimelinePageRpcInput,
  TimelinePageRpcView,
} from "@repo/core/application/memo/rpc";
import { SystemClock } from "@repo/core/application/ports/clock";
import { UuidV7Generator } from "@repo/core/application/ports/idGenerator";
import { ConsoleLogger } from "@repo/core/application/ports/logger";
import { Version } from "@repo/core/domain/common/version";
import type { CredentialRef } from "@repo/core/domain/identity/entity";
import { User } from "@repo/core/domain/identity/entity";
import type { CredentialLocator } from "@repo/core/domain/identity/ports/credentialLocatorStore";
import type { CredentialKind } from "@repo/core/domain/identity/ports/credentialMappingRepository";
import {
  Actor,
  CredentialId,
  UserId,
} from "@repo/core/domain/identity/valueObject";
import type { LiveTopic } from "@repo/core/domain/knowledge/entity";
import { Topic } from "@repo/core/domain/knowledge/entity";
import { TopicId } from "@repo/core/domain/knowledge/valueObject";
import type { ActiveMemo, MemoRevision } from "@repo/core/domain/memo/entity";
import { Memo } from "@repo/core/domain/memo/entity";
import type { TimelineAround } from "@repo/core/domain/memo/ports/memoRepository";
import {
  MemoId,
  RevisionNumber,
  TimelineCursor,
} from "@repo/core/domain/memo/valueObject";
import {
  AsyncWorkDurableObject,
  type StateWorkerEnv,
} from "./durableObjectBase";
import {
  readTopicDetail,
  readTopicList,
  topicNotFound,
  toTopicRowView,
} from "./knowledgeReads";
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

  /**
   * Edits a memo's body: the row, the new revision and the remade search
   * entry, in one `transactionSync`.
   *
   * The domain transition runs here for the same reason `postMemo`'s does
   * — the request container holds no unit of work — and the value objects
   * are rebuilt at this entry, which is the second validation point.
   *
   * **The version comparison is made here, before anything is written, and
   * a mismatch returns rather than throws.** It is the answer the warning
   * UI is built on: nothing was written, and the reader is shown who got
   * there first. `MemoRepository.save` still carries its own OCC guard for
   * the window between this comparison and the write, and *that* one
   * raises — the two are deliberately different outcomes.
   *
   * A memo that is absent, trashed or somebody else's is one answer:
   * `findById` returns active memos only, and no other user's row exists
   * in this object.
   */
  async editMemo(
    input: EditMemoRpcInput,
  ): Promise<RpcEnvelope<EditMemoRpcView>> {
    return this.envelope(async () => {
      const now = this.config.clock.now();
      const userId = UserId.create(input.userId);
      const memoId = MemoId.create(input.memoId);
      const actor = toActor(input.actor, userId);
      const expectedVersion = Version.create(input.expectedVersion);

      return await this.runUnitOfWork((ctx): EditMemoRpcView => {
        const found = ctx.memoRepository.findById(memoId);
        if (found === null) throw memoNotFound();

        if (found.entity.version !== expectedVersion) {
          const latest = ctx.memoRepository.findRevision(
            memoId,
            found.entity.latestRevisionNumber,
          );
          if (latest === null) {
            throw new SystemError(
              SystemErrorCode.DataIntegrityError,
              "A memo has no revision at its latest revision number",
            );
          }
          return {
            result: "conflict",
            memo: toMemoRowView(found.entity),
            conflict: {
              currentBody: found.entity.body,
              currentVersion: found.entity.version,
              latestRevision: toRevisionSummaryRowView(latest),
            },
          };
        }

        const { memo, newRevision } = Memo.edit(
          found.entity,
          { body: input.body, actor },
          now,
        );
        if (newRevision === null) {
          return { result: "unchanged", memo: toMemoRowView(memo) };
        }
        ctx.memoRepository.save(memo, found.expectedVersion);
        ctx.memoRepository.insertRevision(newRevision);
        return { result: "saved", memo: toMemoRowView(memo) };
      });
    });
  }

  /**
   * Stacks the content of a past revision as a new one.
   *
   * The target revision is read inside the same transaction as the memo,
   * so `Memo.rollback`'s check that the two belong together is measured
   * against rows that cannot have moved apart in between. It stays a
   * defence rather than a path: `findRevision` only ever reaches this
   * object's own tables.
   */
  async rollbackMemo(
    input: RollbackMemoRpcInput,
  ): Promise<RpcEnvelope<RollbackMemoRpcView>> {
    return this.envelope(async () => {
      const now = this.config.clock.now();
      const userId = UserId.create(input.userId);
      const memoId = MemoId.create(input.memoId);
      const actor = toActor(input.actor, userId);
      const targetRevisionNumber = RevisionNumber.create(
        input.targetRevisionNumber,
      );

      return await this.runUnitOfWork((ctx): RollbackMemoRpcView => {
        const found = ctx.memoRepository.findById(memoId);
        if (found === null) throw memoNotFound();
        const targetRevision = ctx.memoRepository.findRevision(
          memoId,
          targetRevisionNumber,
        );
        if (targetRevision === null) {
          throw new NotFoundError(
            "MEMO_REVISION_NOT_FOUND",
            "The revision was not found",
          );
        }

        const { memo, newRevision } = Memo.rollback(
          found.entity,
          { targetRevision, actor },
          now,
        );
        if (newRevision === null) {
          return { result: "unchanged", memo: toMemoRowView(memo) };
        }
        ctx.memoRepository.save(memo, found.expectedVersion);
        ctx.memoRepository.insertRevision(newRevision);
        return { result: "rolledBack", memo: toMemoRowView(memo) };
      });
    });
  }

  /**
   * The revision history of one memo — who and when, without the bodies.
   *
   * **Existence is decided by `findByIdIncludingTrashed`**, not by the
   * revision list: a memo in the trash keeps its history readable from the
   * human UI, and an empty list would otherwise be indistinguishable from
   * a memo that is not there.
   */
  async readMemoRevisions(
    input: ListMemoRevisionsRpcInput,
  ): Promise<RpcEnvelope<ListMemoRevisionsRpcView>> {
    return this.envelope(async () => {
      const memoId = MemoId.create(input.memoId);
      const read = await this.runUnitOfWork((ctx) => {
        const found = ctx.memoRepository.findByIdIncludingTrashed(memoId);
        if (found === null) throw memoNotFound();
        return {
          latestRevisionNumber: found.entity.latestRevisionNumber as number,
          revisions: ctx.memoRepository
            .listRevisions(memoId)
            .map(toRevisionSummaryRowView),
        };
      });
      return { memoId, ...read } satisfies ListMemoRevisionsRpcView;
    });
  }

  /**
   * Two revisions in full, in the order they were asked for.
   *
   * No separate existence check: a memo that is absent has no revisions,
   * so one lookup answers both questions. Trashed memos read normally, as
   * they do for {@link readMemoRevisions}.
   */
  async readRevisionPair(
    input: DiffMemoRevisionsRpcInput,
  ): Promise<RpcEnvelope<DiffMemoRevisionsRpcView>> {
    return this.envelope(async () => {
      const memoId = MemoId.create(input.memoId);
      const baseNumber = RevisionNumber.create(input.baseRevisionNumber);
      const targetNumber = RevisionNumber.create(input.targetRevisionNumber);

      return await this.runUnitOfWork((ctx): DiffMemoRevisionsRpcView => {
        const base = ctx.memoRepository.findRevision(memoId, baseNumber);
        const target = ctx.memoRepository.findRevision(memoId, targetNumber);
        if (base === null || target === null) {
          throw new NotFoundError(
            "MEMO_REVISION_NOT_FOUND",
            "The revision was not found",
          );
        }
        return {
          base: toRevisionRowView(base),
          target: toRevisionRowView(target),
        };
      });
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

  /**
   * Creates a topic: one row, in one `transactionSync`.
   *
   * The domain transition happens here rather than in the usecase, on the
   * shape `postMemo` follows: the request container holds no unit of work,
   * because the transaction scope is this object. So the value objects are
   * rebuilt at this entry — the second validation point — the aggregate is
   * created, and the usecase on the far side orchestrates the round trip
   * and projects the result.
   *
   * **No search entry is written, and none exists to write.** A topic has
   * no index entry at all: the topic name a search result shows is joined
   * from `topics` when the result is built, which is also why renaming a
   * topic needs no projection pass.
   */
  async createTopic(
    input: CreateTopicRpcInput,
  ): Promise<RpcEnvelope<TopicRowView>> {
    return this.envelope(async () => {
      const now = this.config.clock.now();
      const topic = Topic.create(
        {
          id: input.topicId,
          userId: UserId.create(input.userId),
          name: input.name,
          description: input.description,
        },
        now,
      );
      await this.runUnitOfWork((ctx) => {
        ctx.topicRepository.insert(topic);
      });
      return toTopicRowView(topic);
    });
  }

  /**
   * Applies whichever of name / description / archived was asked for, in
   * that order, under the OCC token the read returned.
   *
   * **A request for the state the topic is already in still writes.** The
   * archive transitions are skipped — asking an archived topic to archive
   * is not a transition the domain has — but the version advances through
   * `Topic.touch`, so the read this write was made from is spent either
   * way and a concurrent editor holding the same token loses. Returning
   * early instead would leave that token good.
   *
   * `description: null` removes the description; `description` absent
   * leaves it. The two are distinct all the way down, because the empty
   * string is not a value `TopicDescription` has.
   *
   * A topic that is absent, in the trash or somebody else's is one answer:
   * `findById` returns live topics only, and no other user's row exists in
   * this object.
   */
  async updateTopic(
    input: UpdateTopicRpcInput,
  ): Promise<RpcEnvelope<TopicRowView>> {
    return this.envelope(async () => {
      const now = this.config.clock.now();
      const topicId = TopicId.create(input.topicId);

      return await this.runUnitOfWork((ctx): TopicRowView => {
        const found = ctx.topicRepository.findById(topicId);
        if (found === null) throw topicNotFound();

        let topic: LiveTopic = found.entity;
        let transitioned = false;
        if (input.name !== undefined) {
          topic = Topic.rename(topic, input.name, now);
          transitioned = true;
        }
        if (input.description !== undefined) {
          topic = Topic.changeDescription(topic, input.description, now);
          transitioned = true;
        }
        if (input.archived === true && topic.status === "active") {
          topic = Topic.archive(topic, now);
          transitioned = true;
        } else if (input.archived === false && topic.status === "archived") {
          topic = Topic.unarchive(topic, now);
          transitioned = true;
        }
        if (!transitioned) topic = Topic.touch(topic, now);

        ctx.topicRepository.save(topic, found.expectedVersion);
        return toTopicRowView(topic);
      });
    });
  }

  /**
   * Every live topic with the active documents under it, in two reads —
   * the statement count each of them costs is `knowledgeReads.ts`'s.
   */
  async readTopics(
    input: ListTopicsRpcInput,
  ): Promise<RpcEnvelope<ListTopicsRpcView>> {
    return this.envelope(
      async () =>
        await this.runUnitOfWork((ctx) =>
          readTopicList(ctx, { includeArchived: input.includeArchived }),
        ),
    );
  }

  /**
   * One topic in detail, including the memos its documents were written
   * from.
   *
   * The related memos are read **including the trashed ones**, which is
   * what lets the screen say「削除済みのメモ」rather than silently dropping
   * the trail. That read is why this entry is never wired to an AI
   * surface.
   */
  async readTopicDetail(
    input: GetTopicRpcInput,
  ): Promise<RpcEnvelope<GetTopicRpcView>> {
    return this.envelope(async () => {
      const topicId = TopicId.create(input.topicId);
      return await this.runUnitOfWork((ctx) => readTopicDetail(ctx, topicId));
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

/**
 * The one answer for "absent", "in the trash" and "somebody else's".
 *
 * Written once so the three cannot drift into three messages, which is
 * what would let a caller tell them apart — the trash is invisible from
 * the AI surface and another user's memo must not be knowable at all.
 */
function memoNotFound(): NotFoundError {
  return new NotFoundError("MEMO_NOT_FOUND", "The memo was not found");
}

function toActorRpcView(actor: Actor): ActorRpcView {
  return actor.kind === "user"
    ? { kind: "user" }
    : { kind: "aiClient", clientName: actor.clientName };
}

function toRevisionSummaryRowView(
  revision: MemoRevision,
): RevisionSummaryRowView {
  return {
    revisionNumber: revision.revisionNumber,
    actor: toActorRpcView(revision.actor),
    createdAt: revision.createdAt.getTime(),
  };
}

function toRevisionRowView(revision: MemoRevision): RevisionRowView {
  return { ...toRevisionSummaryRowView(revision), body: revision.body };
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

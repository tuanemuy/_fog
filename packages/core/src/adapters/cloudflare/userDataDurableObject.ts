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
  CreateDocumentRpcInput,
  CreateDocumentRpcView,
  CreateTopicRpcInput,
  DocumentRowView,
  GetDocumentRpcInput,
  GetTopicNameRpcInput,
  GetTopicRpcInput,
  GetTopicRpcView,
  ActorRpcInput as KnowledgeActorRpcInput,
  ListDocumentSourceMemosRpcInput,
  ListDocumentSourceMemosRpcView,
  ListDocumentsReferencingMemoRpcInput,
  ListDocumentsReferencingMemoRpcView,
  ListTopicsRpcInput,
  ListTopicsRpcView,
  TopicNameRowView,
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
  TimelineItemRowView,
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
  AiClientConnectionId,
  ClientName,
  CredentialId,
  UserId,
} from "@repo/core/domain/identity/valueObject";
import type { LiveTopic } from "@repo/core/domain/knowledge/entity";
import { Document, Topic } from "@repo/core/domain/knowledge/entity";
import { DocumentId, TopicId } from "@repo/core/domain/knowledge/valueObject";
import type { ActiveMemo, MemoRevision } from "@repo/core/domain/memo/entity";
import { Memo } from "@repo/core/domain/memo/entity";
import type {
  MemoRevisionSummary,
  TimelineAround,
} from "@repo/core/domain/memo/ports/memoRepository";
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
  type KnowledgeReadContext,
  readDocument,
  readDocumentSourceMemos,
  readDocumentsReferencingMemo,
  readSourceDocumentsByMemo,
  readTopicDetail,
  readTopicList,
  readTopicName,
  toDocumentRowView,
  toTopicRowView,
} from "./knowledgeReads";
import { isInitialized } from "./migrationGate";
import { memoNotFound, topicNotFound } from "./notFound";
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
   * belongs to the recovery machinery.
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
            .listRevisionSummaries(memoId)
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

  /**
   * One page of the timeline, read from a cursor position in one
   * direction.
   *
   * The「→ ドキュメントX」affordances are resolved **inside the same
   * transaction**, in two reads for the whole page rather than one per
   * memo, so a page and its trails cannot disagree about a document that
   * was deleted between them.
   */
  async readTimelinePage(
    query: TimelinePageRpcInput,
  ): Promise<RpcEnvelope<TimelinePageRpcView>> {
    return this.envelope(async () => {
      const cursor =
        query.cursor === null ? null : TimelineCursor.create(query.cursor);
      return await this.runUnitOfWork((ctx): TimelinePageRpcView => {
        const page = ctx.memoRepository.findTimelinePage({
          cursor,
          direction: query.direction,
          limit: query.limit,
          keyword: query.keyword,
        });
        return {
          items: toTimelineItemRowViews(ctx, page.items),
          nextCursor: page.nextCursor,
        };
      });
    });
  }

  /** The page around a date, or around the nearest memo to it. */
  async readTimelineAroundDate(
    input: JumpToDateRpcInput,
  ): Promise<RpcEnvelope<TimelineAroundRpcView>> {
    return this.envelope(async () => {
      const date = toInstant(input.dateMs);
      return await this.runUnitOfWork((ctx) =>
        toAroundView(
          ctx,
          ctx.memoRepository.findTimelineAround(
            { kind: "date", date },
            { limit: input.limit, keyword: input.keyword },
          ),
        ),
      );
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
      return await this.runUnitOfWork((ctx): ShowMemoInTimelineRpcView => {
        const absent = {
          targetMemoId: memoId,
          items: [],
          olderCursor: null,
          newerCursor: null,
        } as const;
        const found = ctx.memoRepository.findByIdIncludingTrashed(memoId);
        if (found === null) return { targetState: "notFound", ...absent };
        if (found.entity.status === "trashed") {
          return { targetState: "trashed", ...absent };
        }
        return {
          targetState: "found",
          targetMemoId: memoId,
          ...toAroundView(
            ctx,
            ctx.memoRepository.findTimelineAround(
              { kind: "memo", memoId },
              { limit: input.limit, keyword: null },
            ),
          ),
        };
      });
    });
  }

  /**
   * Creates a topic: one row, in one `transactionSync`.
   *
   * The domain transition happens here for the same reason `postMemo`'s
   * does — the request container holds no unit of work — and the value
   * objects are rebuilt at this entry, which is the second validation
   * point.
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

  /**
   * One topic's name, resolved on its own.
   *
   * The read is live-only, so a topic that is absent, in the trash or
   * somebody else's is the one `NotFoundError` every read in this object
   * answers with. Nothing else about the topic is read — not the
   * description, not the documents under it.
   */
  async readTopicName(
    input: GetTopicNameRpcInput,
  ): Promise<RpcEnvelope<TopicNameRowView>> {
    return this.envelope(async () => {
      const topicId = TopicId.create(input.topicId);
      return await this.runUnitOfWork((ctx) => readTopicName(ctx, topicId));
    });
  }

  /**
   * Creates a document: the row, its first revision, its source links and
   * the search entries of both sides, in one `transactionSync`.
   *
   * The domain transition happens here for the same reason `postMemo`'s
   * does — the request container holds no unit of work — and the value
   * objects are rebuilt at this entry, which is the second validation
   * point.
   *
   * **The topic is touched, but what excludes the race is the
   * serialisation, not that touch.** The unit of work is one
   * `transactionSync`, so this creation and a concurrent `trashTopic`
   * (which decides its set-deletion members from `listActiveByTopic`) or
   * archive toggle on the same topic run one after the other, and
   * whichever goes second stacks onto the `version` the first advanced:
   * creation first and the trash picks the new document up, trash first
   * and the `findById` above answers `null`. Neither side conflicts. The
   * `version` the touch spends bites a writer that holds the topic's OCC
   * token across a transaction boundary, a shape only a direct
   * `TopicRepository` call can take.
   *
   * **A cited memo that is absent, in the trash or somebody else's is one
   * answer**, and a single one of them fails the whole creation:
   * `listActiveByIds` returns the usable ones and anything missing from
   * that result is `NotFoundError`, so no half-cited document is ever
   * written and the AI surface never learns a trashed memo exists.
   *
   * **No event is emitted, and none exists to emit.** The knowledge domain
   * defines no event type — `document_revisions` already holds the business
   * history, and the search index is written right here.
   */
  async createDocument(
    input: CreateDocumentRpcInput,
  ): Promise<RpcEnvelope<CreateDocumentRpcView>> {
    return this.envelope(async () => {
      const now = this.config.clock.now();
      const userId = UserId.create(input.userId);
      const topicId = TopicId.create(input.topicId);
      const actor = toDocumentActor(input.actor, userId);
      const sourceMemoIds = [
        ...new Set(input.sourceMemoIds.map((id) => MemoId.create(id))),
      ];

      return await this.runUnitOfWork((ctx): CreateDocumentRpcView => {
        const topic = ctx.topicRepository.findById(topicId);
        if (topic === null) throw topicNotFound();

        if (sourceMemoIds.length > 0) {
          const usable = new Set(
            ctx.memoRepository
              .listActiveByIds(sourceMemoIds)
              .map((memo) => memo.entity.id),
          );
          if (sourceMemoIds.some((id) => !usable.has(id))) throw memoNotFound();
        }

        const created = Document.create(
          {
            id: input.documentId,
            revisionId: input.revisionId,
            userId,
            topicId,
            title: input.title,
            body: input.body,
            actor,
            changeReason: input.changeReason,
            sourceMemoIds,
          },
          now,
        );

        ctx.topicRepository.save(
          Topic.touch(topic.entity, now),
          topic.expectedVersion,
        );
        ctx.documentRepository.insert(created.document);
        ctx.documentRepository.insertRevision(created.revision);
        ctx.documentRepository.insertSourceLinks(created.sourceLinks);

        return {
          ...toDocumentRowView(created.document),
          sourceMemoIds: created.sourceLinks.map((link) => link.memoId),
        };
      });
    });
  }

  /**
   * One document in full.
   *
   * `findById` returns active documents only, so one in the trash reads as
   * absent — which is what keeps the AI surface's `get` from seeing it.
   */
  async readDocument(
    input: GetDocumentRpcInput,
  ): Promise<RpcEnvelope<DocumentRowView>> {
    return this.envelope(async () => {
      const documentId = DocumentId.create(input.documentId);
      return await this.runUnitOfWork((ctx) => readDocument(ctx, documentId));
    });
  }

  /**
   * The memos one document was written from.
   *
   * Read **including the trashed ones** on both sides, which is what lets
   * the screen say「削除済みのメモ」rather than silently dropping the
   * trail. That read is why this entry is never wired to an AI surface.
   */
  async readDocumentSourceMemos(
    input: ListDocumentSourceMemosRpcInput,
  ): Promise<RpcEnvelope<ListDocumentSourceMemosRpcView>> {
    return this.envelope(async () => {
      const documentId = DocumentId.create(input.documentId);
      return await this.runUnitOfWork((ctx) =>
        readDocumentSourceMemos(ctx, documentId),
      );
    });
  }

  /** The same trail from the memo's side, on the same terms. */
  async readDocumentsReferencingMemo(
    input: ListDocumentsReferencingMemoRpcInput,
  ): Promise<RpcEnvelope<ListDocumentsReferencingMemoRpcView>> {
    return this.envelope(async () => {
      const memoId = MemoId.create(input.memoId);
      return await this.runUnitOfWork((ctx) =>
        readDocumentsReferencingMemo(ctx, memoId),
      );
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
 * Rebuilds the author a document revision records — either kind.
 *
 * **Wider than {@link toActor}, and that is the difference between the two
 * entries.** Posting and editing a memo through this object is a person's
 * act by contract; creating a document is published to the AI surface as
 * well, so its revision has to be able to name a client.
 */
function toDocumentActor(input: KnowledgeActorRpcInput, userId: UserId): Actor {
  if (input.kind === "user") return Actor.user(userId);
  if (input.kind !== "aiClient") {
    throw new ValidationError("INVALID_RPC_INPUT", "Unknown actor kind");
  }
  return Actor.aiClient(
    userId,
    AiClientConnectionId.create(input.connectionId),
    ClientName.create(input.clientName),
  );
}

function toActorRpcView(actor: Actor): ActorRpcView {
  return actor.kind === "user"
    ? { kind: "user" }
    : { kind: "aiClient", clientName: actor.clientName };
}

function toRevisionSummaryRowView(
  revision: MemoRevisionSummary,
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

/**
 * One page of memos with the documents each is a source of.
 *
 * Two reads for the whole page whatever its length — the reverse lookup
 * and the documents behind it — which is what keeps a hundred-row timeline
 * from costing a hundred queries.
 */
function toTimelineItemRowViews(
  ctx: KnowledgeReadContext,
  memos: readonly ActiveMemo[],
): TimelineItemRowView[] {
  const byMemo = readSourceDocumentsByMemo(
    ctx,
    memos.map((memo) => memo.id),
  );
  return memos.map((memo) => ({
    ...toMemoRowView(memo),
    sourceDocuments: byMemo.get(memo.id) ?? [],
  }));
}

function toAroundView(
  ctx: KnowledgeReadContext,
  around: TimelineAround,
): TimelineAroundRpcView {
  return {
    items: toTimelineItemRowViews(ctx, around.items),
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

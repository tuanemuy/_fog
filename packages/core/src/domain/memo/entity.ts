import { Version } from "@repo/core/domain/common/version";
import { BusinessRuleError, RehydrationError } from "@repo/core/domain/error";
import type { Actor } from "@repo/core/domain/identity/valueObject";
import { UserId } from "@repo/core/domain/identity/valueObject";
import { MemoErrorCode } from "./errorCode";
import { MemoBody, MemoId, RevisionNumber } from "./valueObject";

type MemoBase = Readonly<{
  id: MemoId;
  userId: UserId;
  body: MemoBody;
  latestRevisionNumber: RevisionNumber;
  postedAt: Date;
  version: Version;
  updatedAt: Date;
}>;

export type ActiveMemo = MemoBase & Readonly<{ status: "active" }>;

export type TrashedMemo = MemoBase &
  Readonly<{
    status: "trashed";
    trashedAt: Date;
    purgeAfter: Date;
  }>;

/**
 * The memo aggregate root, as a discriminated union over its lifecycle.
 *
 * `trashedAt` / `purgeAfter` exist on the trashed variant only, so
 * "active yet carrying a purge deadline" is not a representable state, and
 * `edit` / `rollback` / `softDelete` accept `ActiveMemo` alone — applying
 * them to a trashed memo is a type error rather than a runtime check.
 */
export type Memo = ActiveMemo | TrashedMemo;

/**
 * An immutable full-text snapshot. Identity is `(memoId, revisionNumber)`;
 * there is no surrogate id, and no change reason — that field belongs to
 * document revisions, not to memo ones.
 */
export type MemoRevision = Readonly<{
  memoId: MemoId;
  revisionNumber: RevisionNumber;
  actor: Actor;
  body: MemoBody;
  createdAt: Date;
}>;

function create(
  params: Readonly<{
    id: string;
    userId: string;
    body: string;
    actor: Actor;
  }>,
  now: Date,
): { memo: ActiveMemo; initialRevision: MemoRevision } {
  const id = MemoId.create(params.id);
  const body = MemoBody.create(params.body);
  const revisionNumber = RevisionNumber.first();
  return {
    memo: {
      id,
      userId: UserId.create(params.userId),
      body,
      latestRevisionNumber: revisionNumber,
      postedAt: now,
      version: Version.initial(),
      updatedAt: now,
      status: "active",
    },
    // A memo is never born without its first revision: the two are
    // returned together so no caller can persist one and forget the other.
    initialRevision: {
      memoId: id,
      revisionNumber,
      actor: params.actor,
      body,
      createdAt: now,
    },
  };
}

function edit(
  memo: ActiveMemo,
  params: Readonly<{ body: string; actor: Actor }>,
  now: Date,
): { memo: ActiveMemo; newRevision: MemoRevision | null } {
  const body = MemoBody.create(params.body);
  // Saving without changing anything is not a change: no revision, and the
  // version stays put so a re-submitted editor does not fight concurrent
  // writers over OCC.
  if (MemoBody.equals(body, memo.body)) {
    return { memo, newRevision: null };
  }
  const revisionNumber = RevisionNumber.next(memo.latestRevisionNumber);
  return {
    memo: {
      ...memo,
      body,
      latestRevisionNumber: revisionNumber,
      version: Version.next(memo.version),
      updatedAt: now,
    },
    newRevision: {
      memoId: memo.id,
      revisionNumber,
      actor: params.actor,
      body,
      createdAt: now,
    },
  };
}

function rollback(
  memo: ActiveMemo,
  params: Readonly<{ targetRevision: MemoRevision; actor: Actor }>,
  now: Date,
): { memo: ActiveMemo; newRevision: MemoRevision | null } {
  if (params.targetRevision.memoId !== memo.id) {
    throw new BusinessRuleError(
      MemoErrorCode.RevisionMismatch,
      "The revision belongs to another memo",
    );
  }
  // A rollback is an edit whose new body happens to be an old one: history
  // is never rewound or removed, the past content is stacked on top.
  return edit(
    memo,
    { body: params.targetRevision.body, actor: params.actor },
    now,
  );
}

function softDelete(
  memo: ActiveMemo,
  purgeAfter: Date,
  now: Date,
): TrashedMemo {
  return {
    id: memo.id,
    userId: memo.userId,
    body: memo.body,
    latestRevisionNumber: memo.latestRevisionNumber,
    postedAt: memo.postedAt,
    version: Version.next(memo.version),
    updatedAt: now,
    status: "trashed",
    trashedAt: now,
    purgeAfter,
  };
}

function restore(memo: TrashedMemo, now: Date): ActiveMemo {
  return {
    id: memo.id,
    userId: memo.userId,
    body: memo.body,
    latestRevisionNumber: memo.latestRevisionNumber,
    // `postedAt` is untouched, which is what puts a restored memo back at
    // its original place in the timeline rather than at the top.
    postedAt: memo.postedAt,
    version: Version.next(memo.version),
    updatedAt: now,
    status: "active",
  };
}

// Loose-typed because adapters feed untrusted persistence rows; every
// field is re-validated through its value object inside `reconstruct`.
type ReconstructInput = Readonly<{
  id: string;
  userId: string;
  body: string;
  latestRevisionNumber: number;
  postedAt: Date;
  version: number;
  updatedAt: Date;
  status: string;
  trashedAt: Date | null;
  purgeAfter: Date | null;
}>;

type ReconstructRevisionInput = Readonly<{
  memoId: string;
  revisionNumber: number;
  actor: Actor;
  body: string;
  createdAt: Date;
}>;

export const Memo = {
  create,
  edit,
  rollback,
  softDelete,
  restore,

  /**
   * Rebuilds a stored memo.
   *
   * Value objects raise `BusinessRuleError` to mean "fresh input is
   * invalid". The same failure on a stored row means the persisted data
   * drifted from the schema, so everything here is wrapped in
   * `RehydrationError`, which adapters translate into
   * `SystemError(DataIntegrityError)`.
   */
  reconstruct: (input: ReconstructInput): Memo => {
    try {
      const base = {
        id: MemoId.create(input.id),
        userId: UserId.create(input.userId),
        body: MemoBody.create(input.body),
        latestRevisionNumber: RevisionNumber.create(input.latestRevisionNumber),
        postedAt: input.postedAt,
        version: Version.create(input.version),
        updatedAt: input.updatedAt,
      } satisfies MemoBase;

      if (input.status === "active") {
        if (input.trashedAt !== null || input.purgeAfter !== null) {
          throw new Error("An active memo carries trash columns");
        }
        return { ...base, status: "active" };
      }
      if (input.status !== "trashed") {
        throw new Error(`Unknown memo status: ${input.status}`);
      }
      if (input.trashedAt === null || input.purgeAfter === null) {
        throw new Error("A trashed memo is missing its trash columns");
      }
      return {
        ...base,
        status: "trashed",
        trashedAt: input.trashedAt,
        purgeAfter: input.purgeAfter,
      };
    } catch (error) {
      throw new RehydrationError(
        `Failed to rehydrate Memo (id=${input.id})`,
        error,
      );
    }
  },
};

export const MemoRevision = {
  reconstruct: (input: ReconstructRevisionInput): MemoRevision => {
    try {
      return {
        memoId: MemoId.create(input.memoId),
        revisionNumber: RevisionNumber.create(input.revisionNumber),
        actor: input.actor,
        body: MemoBody.create(input.body),
        createdAt: input.createdAt,
      };
    } catch (error) {
      throw new RehydrationError(
        `Failed to rehydrate MemoRevision (memoId=${input.memoId}, revisionNumber=${input.revisionNumber})`,
        error,
      );
    }
  },
};

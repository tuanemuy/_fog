/**
 * The User Data Durable Object's memo RPC surface, as primitives.
 *
 * **Every field here is a primitive on purpose.** Branded value objects do
 * not survive structured clone, so the far side rebuilds them — and that
 * reconstruction *is* the second of the two input-validation points. The
 * RPC hop is not a third one.
 *
 * Instants cross as epoch milliseconds rather than as `Date`s: the wire
 * carries numbers, and a single spelling of "when" keeps the boundary
 * from having two.
 */

/** One memo, flattened. `MemoView`'s field list before it becomes `Date`s. */
export type MemoRowView = Readonly<{
  id: string;
  body: string;
  postedAt: number;
  updatedAt: number;
  latestRevisionNumber: number;
  version: number;
}>;

/**
 * Who a revision records, flattened.
 *
 * **One variant, and that is the roster this slice carries.** The AI
 * client's variant arrives with the entry point that can produce one; a
 * union of one is what says the human entry cannot record anything else,
 * rather than leaving it to the caller to pass the right thing.
 */
export type ActorRpcInput = Readonly<{ kind: "user" }>;

/**
 * Posting a memo.
 *
 * `memoId` is minted by the caller from `IdGenerator`, because id
 * generation is a port and the object must not have an ambient one.
 */
export type PostMemoRpcInput = Readonly<{
  memoId: string;
  userId: string;
  body: string;
  actor: ActorRpcInput;
}>;

/**
 * Who a stored revision records, flattened.
 *
 * **Both variants, unlike {@link ActorRpcInput}.** This one travels
 * outward, and the AI client's variant is readable long before an AI entry
 * point exists to write one: the history screen has to name the client
 * that edited a memo. `userId` is not carried — the object being addressed
 * *is* the user.
 */
export type ActorRpcView = Readonly<
  { kind: "user" } | { kind: "aiClient"; clientName: string }
>;

export type RevisionSummaryRowView = Readonly<{
  revisionNumber: number;
  actor: ActorRpcView;
  createdAt: number;
}>;

export type RevisionRowView = RevisionSummaryRowView &
  Readonly<{ body: string }>;

/**
 * A document one memo is a source of, flattened.
 *
 * **Resolved on the object's side rather than by the screen**, because the
 * distinction it carries can only be made there: a hard-deleted document
 * has no link left and must not appear at all, while a soft-deleted one
 * appears as「削除済みのドキュメント」and simply leads nowhere.
 */
export type SourceDocumentRowView = Readonly<{
  documentId: string;
  title: string;
  isTrashed: boolean;
}>;

/** One memo as the timeline draws it: the memo plus its outbound trail. */
export type TimelineItemRowView = MemoRowView &
  Readonly<{ sourceDocuments: readonly SourceDocumentRowView[] }>;

export type TimelinePageRpcInput = Readonly<{
  cursor: string | null;
  direction: "older" | "newer";
  limit: number;
  keyword: string | null;
}>;

export type TimelinePageRpcView = Readonly<{
  items: readonly TimelineItemRowView[];
  nextCursor: string | null;
}>;

export type JumpToDateRpcInput = Readonly<{
  /**
   * Epoch milliseconds of the **end** of the selected day in the display
   * zone (23:59:59.999), not its start.
   *
   * The anchor rule looks back 24 hours from this instant, so the end of
   * the day is what makes that window the day itself; the start of the day
   * silently anchors on the day before. The far side refuses a value that
   * is not a usable instant, but no check can tell the two ends of a day
   * apart.
   */
  dateMs: number;
  limit: number;
  keyword: string | null;
}>;

export type TimelineAroundRpcView = Readonly<{
  items: readonly TimelineItemRowView[];
  olderCursor: string | null;
  newerCursor: string | null;
}>;

export type ShowMemoInTimelineRpcInput = Readonly<{
  memoId: string;
  limit: number;
}>;

/**
 * The positioned read's answer.
 *
 * `targetState` is a state and not an error: "the memo is in the trash"
 * and "there is no such memo" are both things the screen has a sentence
 * for, and raising instead would leave it nothing to fall back to.
 */
export type ShowMemoInTimelineRpcView = TimelineAroundRpcView &
  Readonly<{
    targetState: "found" | "trashed" | "notFound";
    targetMemoId: string;
  }>;

/**
 * Editing one memo.
 *
 * `expectedVersion` is the `version` the editor was opened on. It is the
 * whole of the conflict detection, and it is required: leaving it out
 * would make "save over whatever is there now" the default.
 */
export type EditMemoRpcInput = Readonly<{
  userId: string;
  memoId: string;
  body: string;
  expectedVersion: number;
  actor: ActorRpcInput;
}>;

export type ConflictRpcView = Readonly<{
  currentBody: string;
  currentVersion: number;
  latestRevision: RevisionSummaryRowView;
}>;

/**
 * The edit's answer.
 *
 * **`"conflict"` is a result and not a failure.** Somebody else having
 * edited in the meantime is exactly what the warning UI exists for, and
 * nothing is written on that branch — which is what distinguishes it from
 * the `ConflictError("OPTIMISTIC_LOCK_FAILURE")` a write losing its OCC
 * guard raises.
 */
export type EditMemoRpcView = Readonly<
  | { result: "saved" | "unchanged"; memo: MemoRowView }
  | { result: "conflict"; memo: MemoRowView; conflict: ConflictRpcView }
>;

export type ListMemoRevisionsRpcInput = Readonly<{ memoId: string }>;

export type ListMemoRevisionsRpcView = Readonly<{
  memoId: string;
  latestRevisionNumber: number;
  revisions: readonly RevisionSummaryRowView[];
}>;

export type DiffMemoRevisionsRpcInput = Readonly<{
  memoId: string;
  baseRevisionNumber: number;
  targetRevisionNumber: number;
}>;

export type DiffMemoRevisionsRpcView = Readonly<{
  base: RevisionRowView;
  target: RevisionRowView;
}>;

/**
 * Rolling one memo back to the content of a past revision.
 *
 * **No `expectedVersion`, on purpose.** A rollback is an explicit "put
 * that content back" from the history screen, and a newer edit by somebody
 * else does not change what was asked for — the old content is stacked as
 * a new revision, so the interleaved edit stays in the history either way.
 */
export type RollbackMemoRpcInput = Readonly<{
  userId: string;
  memoId: string;
  targetRevisionNumber: number;
  actor: ActorRpcInput;
}>;

export type RollbackMemoRpcView = Readonly<{
  result: "rolledBack" | "unchanged";
  memo: MemoRowView;
}>;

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

export type TimelinePageRpcInput = Readonly<{
  cursor: string | null;
  direction: "older" | "newer";
  limit: number;
  keyword: string | null;
}>;

export type TimelinePageRpcView = Readonly<{
  items: readonly MemoRowView[];
  nextCursor: string | null;
}>;

export type JumpToDateRpcInput = Readonly<{
  /**
   * Epoch milliseconds of the **end** of the selected day in the display
   * zone (23:59:59.999), not its start.
   *
   * The anchor rule looks back 24 hours from this instant, so the end of
   * the day is what makes that window the day itself (`.thread/2/adr.md`
   * ADR-006); the start of the day silently anchors on the day before.
   * The far side refuses a value that is not a usable instant, but no
   * check can tell the two ends of a day apart.
   */
  dateMs: number;
  limit: number;
  keyword: string | null;
}>;

export type TimelineAroundRpcView = Readonly<{
  items: readonly MemoRowView[];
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

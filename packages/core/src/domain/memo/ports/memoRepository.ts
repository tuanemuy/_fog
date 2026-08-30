import type {
  ExpectedVersion,
  Versioned,
} from "@repo/core/domain/common/transactionalRepository";
import type { ActiveMemo, Memo, MemoRevision } from "../entity";
import type { MemoId, RevisionNumber, TimelineCursor } from "../valueObject";

export type TimelinePageQuery = Readonly<{
  /** `null` reads from the head (newest). `direction: "newer"` requires one. */
  cursor: TimelineCursor | null;
  direction: "older" | "newer";
  /** 1–100. Out of range is a `ValidationError` at the adapter boundary. */
  limit: number;
  /** Substring match on the body. `null` (or blank) means no filter. */
  keyword: string | null;
}>;

export type TimelinePage = Readonly<{
  items: readonly ActiveMemo[];
  /** The continuation in the same direction; `null` is that end. */
  nextCursor: TimelineCursor | null;
}>;

export type TimelineAnchor = Readonly<
  { kind: "date"; date: Date } | { kind: "memo"; memoId: MemoId }
>;

export type TimelineAroundQuery = Readonly<{
  limit: number;
  keyword: string | null;
}>;

export type TimelineAround = Readonly<{
  items: readonly ActiveMemo[];
  olderCursor: TimelineCursor | null;
  newerCursor: TimelineCursor | null;
}>;

/**
 * The fields a revision history draws — who and when, never the body.
 * `memoId` is absent because it is the argument the read is made with.
 *
 * The convention these projections follow — a `Pick<>` of the entity, kept
 * next to the port that reads it, named `<Entity>Summary`, without
 * `Versioned<>` — is written once in `spec/domains/index.md`
 * (「読み取り射影（サマリ）」).
 */
export type MemoRevisionSummary = Pick<
  MemoRevision,
  "revisionNumber" | "actor" | "createdAt"
>;

/**
 * Persistence and reads for the `Memo` aggregate (the memo and its
 * revisions).
 *
 * **Every method is synchronous.** The unit of work is one
 * `transactionSync`, which cannot await, so the contract returns values
 * rather than promises.
 *
 * **No method takes a `userId`.** It was consumed selecting this user's
 * Durable Object, and no row of another user exists inside it — ownership
 * is guaranteed by reachability, so passing a stranger's id simply answers
 * "not there" (`null` / an empty array) rather than being refused.
 *
 * **Maintaining the search index is part of the write, not a port.** The
 * `search_entries` / `search_fts` projection is updated inside the same
 * transaction as the row it describes; there is no injectable seam for it,
 * because one would allow the index to be written from outside that
 * transaction.
 *
 * Errors:
 * - a driver failure → `SystemError(DatabaseError)`
 * - a stored row that cannot be rehydrated → `SystemError(DataIntegrityError)`
 * - an undecodable cursor, a `limit` out of range, `direction: "newer"`
 *   without a cursor → `ValidationError`
 *
 * **Limit: this is the slice's share of the port.** `hardDelete`, the
 * trash reads and `recalculatePurgeAfter` declared in
 * `spec/domains/memo.md` arrive with the slices that own them.
 */
export interface MemoRepository {
  /** First-time persistence (version 0). No OCC token, and none needed. */
  insert(memo: ActiveMemo): void;

  /**
   * Appends one revision. Written in the **same** unit of work as the
   * memo it belongs to; the `(memo_id, revision_number)` primary key is
   * the last line of defence for history being linear.
   */
  insertRevision(revision: MemoRevision): void;

  /**
   * Overwrites the current state, whichever it is — an edit, a rollback, a
   * soft delete and a restore all land here rather than each having a
   * verb of its own.
   *
   * **The token is required, so "write without having read" is a type
   * error.** It comes from the `Versioned<...>` a lookup returned, and a
   * conditional `UPDATE` guarded on it that matches no row is
   * `ConflictError("OPTIMISTIC_LOCK_FAILURE")` — the caller's to see, never
   * retried below it.
   *
   * The search projection moves with the row in the same transaction: an
   * active memo's entry is remade from the new body, a trashed one's is
   * removed.
   */
  save(memo: Memo, expectedVersion: ExpectedVersion<Memo>): void;

  /** Active memos only — a trashed one answers `null` (the AI sees no trash). */
  findById(id: MemoId): Versioned<ActiveMemo> | null;

  /** Any state. The human UI's read path; never wired to the AI surface. */
  findByIdIncludingTrashed(id: MemoId): Versioned<Memo> | null;

  /**
   * Several memos in any state, in one read — the display side of a source
   * link, where a trashed memo still shows as「削除済みのメモ」.
   *
   * **An id that is not there is simply absent from the result**, which is
   * what a hard-deleted memo looks like: its links are gone with it, so
   * nothing is owed a placeholder. The order is not part of the contract;
   * the caller holds the ids it asked for.
   *
   * The human UI's read path, on the same terms as
   * {@link findByIdIncludingTrashed}: never wired to the AI surface, which
   * must not learn that a trashed memo exists.
   */
  listByIdsIncludingTrashed(ids: readonly MemoId[]): readonly Memo[];

  /**
   * Several **active** memos in one read, with their OCC tokens — the
   * validation side of a source link, where citing a memo has to fail
   * unless it is really there and really usable.
   *
   * **Deliberately not {@link listByIdsIncludingTrashed}.** An id that is
   * absent, in the trash or another user's is one answer here — it is
   * simply not in the result — which is what keeps an AI caller from
   * learning that a trashed memo exists (S-AI-03). That makes this the one
   * of the two reads an AI-facing usecase may use.
   *
   * The order is not part of the contract; the caller holds the ids it
   * asked for. **A repeated id folds into one entry**, so a caller asking
   * whether every id was usable compares the sets, never the lengths.
   */
  listActiveByIds(ids: readonly MemoId[]): readonly Versioned<ActiveMemo>[];

  /**
   * Bidirectional cursor paging over active memos. `items` is always
   * `postedAt` descending whichever way it read, so the caller renders one
   * order.
   */
  findTimelinePage(query: TimelinePageQuery): TimelinePage;

  /**
   * The page around an anchor, plus a cursor for each direction.
   *
   * `kind: "date"` seeks the head of that day, or — when the day holds no
   * memo — the nearest memo on either side. **A `date` names the day it
   * ends**: the anchor is an instant, and the day is the 24 hours up to
   * and including it, which is what keeps the timezone on the caller's
   * side. `kind: "memo"` seeks the given memo and includes it in `items`.
   *
   * `keyword` filters the anchor as well as its surroundings, so an
   * anchor the filter excludes is an anchor that resolves to nothing. An
   * anchor that resolves to nothing — absent, trashed, filtered out, or a
   * date with no memo anywhere — is an empty result, not an error: how
   * that reads on screen is the usecase's to decide.
   */
  findTimelineAround(
    anchor: TimelineAnchor,
    query: TimelineAroundQuery,
  ): TimelineAround;

  /**
   * Every revision of one memo, `revisionNumber` ascending, as summaries:
   * the body is never read, and without a `Versioned<>` wrapper a row read
   * here cannot be handed to a write.
   *
   * **A memo that is not there answers `[]`, not an error**: existence is
   * the caller's question and it has already asked it — history is read
   * for a memo the caller looked up, and folding the two answers together
   * here would give it two ways to learn the same thing.
   */
  listRevisionSummaries(memoId: MemoId): readonly MemoRevisionSummary[];

  /**
   * One revision — for a diff, or as the target of a rollback. Both need
   * the body, so this read is not a projection.
   */
  findRevision(
    memoId: MemoId,
    revisionNumber: RevisionNumber,
  ): MemoRevision | null;
}

import {
  ConflictError,
  SystemError,
  SystemErrorCode,
  ValidationError,
} from "@repo/core/application/errors";
import type {
  ExpectedVersion,
  Versioned,
} from "@repo/core/domain/common/transactionalRepository";
import { isRehydrationError, RehydrationError } from "@repo/core/domain/error";
import type { Actor, UserId } from "@repo/core/domain/identity/valueObject";
import {
  Actor as ActorFactory,
  AiClientConnectionId,
  ClientName,
} from "@repo/core/domain/identity/valueObject";
import type {
  ActiveMemo,
  Memo,
  MemoRevision,
} from "@repo/core/domain/memo/entity";
import {
  Memo as MemoEntity,
  MemoRevision as MemoRevisionEntity,
} from "@repo/core/domain/memo/entity";
import type {
  MemoRepository,
  MemoRevisionSummary,
  TimelineAnchor,
  TimelineAround,
  TimelineAroundQuery,
  TimelinePage,
  TimelinePageQuery,
} from "@repo/core/domain/memo/ports/memoRepository";
import type {
  MemoId,
  RevisionNumber,
  TimelineCursor,
} from "@repo/core/domain/memo/valueObject";
import { RevisionNumber as RevisionNumberFactory } from "@repo/core/domain/memo/valueObject";
import { isCodedError } from "@repo/core/lib/error";
import { readSelfLocator } from "../migrationGate";
import { updateMatchedRow } from "../rowRunner";
import {
  currentSourceIds,
  removeSearchEntry,
  upsertSearchEntry,
} from "../search/projection";
import { bindChunks, placeholders } from "./bindChunks";

const LIMIT_MIN = 1;
const LIMIT_MAX = 100;

type MemoRow = Readonly<{
  id: string;
  body: string;
  latest_revision_number: number;
  posted_at: number;
  status: string;
  trashed_at: number | null;
  purge_after: number | null;
  version: number;
  updated_at: number;
}>;

const MEMO_COLUMNS =
  "id, body, latest_revision_number, posted_at, status, trashed_at, purge_after, version, updated_at";

/** What rebuilding an `Actor` needs, and nothing else. */
type RevisionActorRow = Readonly<{
  revision_number: number;
  actor_type: string;
  actor_connection_id: string | null;
  actor_client_name: string | null;
}>;

/** The columns a {@link MemoRevisionSummary} is built from — no `body`. */
type RevisionSummaryRow = RevisionActorRow & Readonly<{ created_at: number }>;

type RevisionRow = RevisionSummaryRow &
  Readonly<{ memo_id: string; body: string }>;

const REVISION_SUMMARY_COLUMNS =
  "revision_number, actor_type, actor_connection_id, actor_client_name, created_at";

const REVISION_COLUMNS =
  "memo_id, revision_number, actor_type, actor_connection_id, actor_client_name, body, created_at";

const BODY_MATCHES = "body LIKE ? ESCAPE '\\'";

const DAY_MS = 86_400_000;

/**
 * Translates a driver failure into the shared contract.
 *
 * A unique-constraint violation lands on `DatabaseError` alongside a
 * dropped connection rather than on `ConflictError`: the two constraints
 * that can fire here — the memo's primary key and
 * `(memo_id, revision_number)` — are both reached only through a freshly
 * minted id or a revision number the aggregate just computed, so a
 * violation is a defect rather than a race a caller could retry out of.
 *
 * A value already speaking the contract passes through untouched;
 * flattening it would erase a classification another layer chose. A
 * `RehydrationError` is the one exception, and it is translated here
 * rather than re-thrown because "the stored row cannot be read back" is
 * an integrity fault, not a driver one.
 */
function mapDbError<T>(message: string, fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    if (isCodedError(error)) throw error;
    if (isRehydrationError(error)) {
      throw new SystemError(
        SystemErrorCode.DataIntegrityError,
        "A stored memo row violates its invariants",
        error,
      );
    }
    throw new SystemError(SystemErrorCode.DatabaseError, message, error);
  }
}

/**
 * The opaque timeline cursor: the `(posted_at, id)` pair the index is
 * ordered by, base64url-encoded.
 *
 * **The contents are this adapter's business.** The domain and the
 * application layer carry the value and never read it, which is what lets
 * the encoding change without either of them noticing. What must not
 * change is the pair itself — it is compared as a SQLite row value
 * against `memos_timeline_idx`, so a cursor built from anything else
 * would page against a different order than the one it seeks in.
 */
type CursorPosition = Readonly<{ postedAt: number; id: string }>;

function encodeCursor(position: CursorPosition): TimelineCursor {
  const bytes = new TextEncoder().encode(`${position.postedAt}:${position.id}`);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "") as TimelineCursor;
}

/**
 * Decodes a cursor, or refuses it.
 *
 * A cursor that does not decode is a `ValidationError` at this boundary —
 * distinct from the empty-string violation, which `TimelineCursor.create`
 * raises as a `BusinessRuleError` before a value ever reaches here. The
 * two failures are deliberately different kinds: one is a malformed
 * request, the other a broken invariant.
 */
function decodeCursor(cursor: TimelineCursor): CursorPosition {
  const invalid = () => {
    throw new ValidationError("INVALID_TIMELINE_CURSOR", "Invalid cursor");
  };
  const padded = cursor.replace(/-/g, "+").replace(/_/g, "/");
  let binary: string;
  try {
    binary = atob(padded.padEnd(Math.ceil(padded.length / 4) * 4, "="));
  } catch {
    return invalid();
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const decoded = new TextDecoder().decode(bytes);
  const separator = decoded.indexOf(":");
  if (separator <= 0) return invalid();
  const postedAt = Number(decoded.slice(0, separator));
  const id = decoded.slice(separator + 1);
  if (!Number.isInteger(postedAt) || id.length === 0) return invalid();
  return { postedAt, id };
}

function cursorOf(memo: ActiveMemo): TimelineCursor {
  return encodeCursor({ postedAt: memo.postedAt.getTime(), id: memo.id });
}

/**
 * The page-size range, checked in one place.
 *
 * Exported because a read whose anchor resolves to nothing never reaches
 * either repository method, and a caller that has to refuse an
 * out-of-range `limit` *before* deciding there is nothing to read would
 * otherwise restate the bounds.
 */
export function assertTimelineLimit(limit: number): number {
  if (!Number.isInteger(limit) || limit < LIMIT_MIN || limit > LIMIT_MAX) {
    throw new ValidationError(
      "INVALID_TIMELINE_LIMIT",
      `limit must be an integer between ${LIMIT_MIN} and ${LIMIT_MAX}`,
    );
  }
  return limit;
}

/**
 * The `LIKE` pattern for a keyword, or `null` when there is no filter.
 *
 * A blank keyword means "no filter" rather than "match everything that
 * contains a space", which is why it collapses to `null` here. The
 * wildcards a user may type are escaped, so `100%` searches for the text
 * and not for every body.
 *
 * This is a substring scan **inside** the timeline index's range, not full
 * text search: the FTS5 index is a different contract with different
 * matching rules, and quietly routing this filter through it would change
 * what a user sees for the same input.
 */
function keywordPattern(keyword: string | null): string | null {
  if (keyword === null) return null;
  const trimmed = keyword.trim();
  if (trimmed.length === 0) return null;
  const escaped = trimmed.replace(/[\\%_]/g, (match) => `\\${match}`);
  return `%${escaped}%`;
}

/** A statement and the values it binds, in the order it binds them. */
export type MemoStatement = Readonly<{
  query: string;
  bindings: readonly SqlStorageValue[];
}>;

/**
 * One side of a page, as text.
 *
 * Built out here rather than inline so the test that pins the query plan
 * measures the statement this module issues instead of a copy of it. The
 * plan is what the whole shape rests on: `status = 'active'` is spelled
 * as a literal so the statement reads the same as `memos_timeline_idx`'s
 * partial predicate, and the row-value comparison is what lets one seek
 * serve both directions.
 *
 * Spelling that term as a bound parameter was measured to reach the same
 * index, but only while the value bound at the time is `'active'`: with
 * another value, or with none bound yet, the same statement falls to
 * `SCAN memos` + `USE TEMP B-TREE FOR ORDER BY` (SQLite 3.51). The literal
 * is what lets the implication be proved without a value, so it is
 * load-bearing rather than legibility.
 *
 * Limit: nothing pins that difference. The query-plan test binds
 * `'active'`, which is the one value both forms measure alike under.
 */
export function timelineSideStatement(
  position: CursorPosition | null,
  comparison: "<" | ">",
  order: "DESC" | "ASC",
  pattern: string | null,
  limit: number,
): MemoStatement {
  const conditions = ["status = 'active'"];
  const bindings: SqlStorageValue[] = [];
  if (position !== null) {
    conditions.push(`(posted_at, id) ${comparison} (?, ?)`);
    bindings.push(position.postedAt, position.id);
  }
  if (pattern !== null) {
    conditions.push(BODY_MATCHES);
    bindings.push(pattern);
  }
  bindings.push(limit);
  return {
    query: `SELECT ${MEMO_COLUMNS} FROM memos
       WHERE ${conditions.join(" AND ")}
       ORDER BY posted_at ${order}, id ${order}
       LIMIT ?`,
    bindings,
  };
}

/** The single memo closest to an instant on one side of it, as text. */
export function timelineNearestStatement(
  at: number,
  side: "atOrBefore" | "after",
  pattern: string | null,
): MemoStatement {
  const conditions = ["status = 'active'"];
  const bindings: SqlStorageValue[] = [];
  conditions.push(side === "atOrBefore" ? "posted_at <= ?" : "posted_at > ?");
  bindings.push(at);
  if (pattern !== null) {
    conditions.push(BODY_MATCHES);
    bindings.push(pattern);
  }
  const order = side === "atOrBefore" ? "DESC" : "ASC";
  return {
    query: `SELECT ${MEMO_COLUMNS} FROM memos
       WHERE ${conditions.join(" AND ")}
       ORDER BY posted_at ${order}, id ${order}
       LIMIT 1`,
    bindings,
  };
}

/**
 * `memos` + `memo_revisions` — the memo aggregate, and the search
 * projection that is maintained with it.
 *
 * **The `userId` comes from `_meta.self_locator`, not from a column.** A
 * User Data DO is opened by name and its name *is* the `userId`, so no
 * statement here carries a tenant predicate: there is no row of another
 * user to exclude.
 *
 * **`insert` and `save` write the search entry in the same
 * `transactionSync` as the memo row.** That is the whole of the index's
 * consistency guarantee — a memo written without its entry raises nothing
 * and simply never appears in search results, and one edited without it
 * goes on being found by the words it no longer contains — and it is why
 * the projection is called from inside this module rather than arranged by
 * a caller.
 */
export function createMemoRepository(sql: SqlStorage): MemoRepository {
  let cachedUserId: UserId | null = null;

  function ownerId(): UserId {
    if (cachedUserId !== null) return cachedUserId;
    const selfLocator = readSelfLocator(sql);
    if (selfLocator === null) {
      throw new SystemError(
        SystemErrorCode.DataIntegrityError,
        "This Durable Object holds memos but no self locator",
      );
    }
    cachedUserId = selfLocator as UserId;
    return cachedUserId;
  }

  function toMemo(row: MemoRow): Memo {
    return MemoEntity.reconstruct({
      id: row.id,
      userId: ownerId(),
      body: row.body,
      latestRevisionNumber: row.latest_revision_number,
      postedAt: new Date(row.posted_at),
      version: row.version,
      updatedAt: new Date(row.updated_at),
      status: row.status,
      trashedAt: row.trashed_at === null ? null : new Date(row.trashed_at),
      purgeAfter: row.purge_after === null ? null : new Date(row.purge_after),
    });
  }

  function toActiveMemo(row: MemoRow): ActiveMemo {
    const memo = toMemo(row);
    if (memo.status !== "active") {
      throw new SystemError(
        SystemErrorCode.DataIntegrityError,
        "A read restricted to active memos returned one that is not",
      );
    }
    return memo;
  }

  /**
   * Rebuilds the `Actor` a revision row recorded.
   *
   * **`Actor.userId` has no column**, by design: every row inside this
   * object belongs to the user the object *is*, so the owner is read back
   * from `_meta.self_locator` rather than stored a second time where the
   * two could disagree.
   *
   * A row the `CHECK` constraint should have made impossible — an unknown
   * `actor_type`, an AI client missing its connection or its name — is a
   * `RehydrationError` so that {@link mapDbError} files it as an integrity
   * fault. The value-object factories are wrapped for the same reason: a
   * `BusinessRuleError` raised over *stored* data would otherwise travel
   * out as though the caller had typed something invalid.
   */
  function toActor(row: RevisionActorRow, memoId: string): Actor {
    try {
      if (row.actor_type === "user") return ActorFactory.user(ownerId());
      if (row.actor_type !== "ai_client") {
        throw new Error(`Unknown actor type: ${row.actor_type}`);
      }
      if (row.actor_connection_id === null || row.actor_client_name === null) {
        throw new Error("An AI client revision is missing its identity");
      }
      return ActorFactory.aiClient(
        ownerId(),
        AiClientConnectionId.create(row.actor_connection_id),
        ClientName.create(row.actor_client_name),
      );
    } catch (error) {
      throw new RehydrationError(
        `Failed to rehydrate the actor of a memo revision (memoId=${memoId}, revisionNumber=${row.revision_number})`,
        error,
      );
    }
  }

  function toRevision(row: RevisionRow): MemoRevision {
    return MemoRevisionEntity.reconstruct({
      memoId: row.memo_id,
      revisionNumber: row.revision_number,
      actor: toActor(row, row.memo_id),
      body: row.body,
      createdAt: new Date(row.created_at),
    });
  }

  /**
   * Rebuilds the columns a summary carries, and only those.
   *
   * `MemoRevision.reconstruct` is deliberately not used: it would demand
   * the body this read never selects. The failure mode is the same — a
   * stored value the value objects cannot hold becomes a
   * `RehydrationError`, which {@link mapDbError} files as an integrity
   * fault. `memoId` comes from the argument the read was made with, which
   * is why the projection does not carry it.
   */
  function toRevisionSummary(
    row: RevisionSummaryRow,
    memoId: string,
  ): MemoRevisionSummary {
    const actor = toActor(row, memoId);
    try {
      return {
        revisionNumber: RevisionNumberFactory.create(row.revision_number),
        actor,
        createdAt: new Date(row.created_at),
      };
    } catch (error) {
      throw new RehydrationError(
        `Failed to rehydrate a memo revision summary (memoId=${memoId}, revisionNumber=${row.revision_number})`,
        error,
      );
    }
  }

  /**
   * One side of a page: the rows strictly beyond `position` in `order`,
   * plus one extra so the caller can tell whether the side continues.
   */
  function readSide(
    position: CursorPosition | null,
    comparison: "<" | ">",
    order: "DESC" | "ASC",
    pattern: string | null,
    limit: number,
  ): { rows: MemoRow[]; hasMore: boolean } {
    const statement = timelineSideStatement(
      position,
      comparison,
      order,
      pattern,
      limit + 1,
    );
    const rows = sql
      .exec<MemoRow>(statement.query, ...statement.bindings)
      .toArray();
    return { rows: rows.slice(0, limit), hasMore: rows.length > limit };
  }

  /** The single memo closest to an instant on one side of it. */
  function readNearest(
    at: number,
    side: "atOrBefore" | "after",
    pattern: string | null,
  ): MemoRow | undefined {
    const statement = timelineNearestStatement(at, side, pattern);
    return sql
      .exec<MemoRow>(statement.query, ...statement.bindings)
      .toArray()[0];
  }

  /** The row a `findTimelineAround` anchor resolves to, or `null`. */
  function resolveAnchor(
    anchor: TimelineAnchor,
    pattern: string | null,
  ): MemoRow | null {
    if (anchor.kind === "memo") {
      const conditions = ["id = ?", "status = 'active'"];
      const bindings: SqlStorageValue[] = [anchor.memoId];
      if (pattern !== null) {
        conditions.push(BODY_MATCHES);
        bindings.push(pattern);
      }
      return (
        sql
          .exec<MemoRow>(
            `SELECT ${MEMO_COLUMNS} FROM memos WHERE ${conditions.join(" AND ")}`,
            ...bindings,
          )
          .toArray()[0] ?? null
      );
    }

    // Two stages, because the day is the rule and the nearest memo is only
    // its fallback. The caller sends the last instant of the chosen day,
    // so the 24 hours ending at the anchor *are* that day, and the newest
    // memo inside them is the head of the day's group in a descending
    // timeline. Only when that window holds nothing does the nearest memo
    // on either side answer, and each side is then measured from the edge
    // of the window it lies beyond rather than from the anchor: measuring
    // both from the anchor would charge the older side the day's own 24
    // hours, so an adjacent day on each side would always resolve to the
    // newer one. The window is half-open — `at` is inside it and
    // `windowStart` is not — so the older side is measured from
    // `windowStart + 1`, the first instant that is still the day; taking
    // `windowStart` itself would make every older distance one short and
    // leave the tie below unreachable. Equidistant goes to the newer one.
    const at = anchor.date.getTime();
    const windowStart = at - DAY_MS;
    const atOrBefore = readNearest(at, "atOrBefore", pattern);
    if (atOrBefore !== undefined && atOrBefore.posted_at > windowStart) {
      return atOrBefore;
    }
    const after = readNearest(at, "after", pattern);
    if (after === undefined) return atOrBefore ?? null;
    if (atOrBefore === undefined) return after;
    return after.posted_at - at <= windowStart + 1 - atOrBefore.posted_at
      ? after
      : atOrBefore;
  }

  return {
    /**
     * The memo row, its first revision's sibling write and the search
     * entry all land in the transaction this runs inside. The entry is
     * written here and not by the caller because forgetting it is silent:
     * the memo would exist, read back correctly, and never be findable.
     */
    insert: (memo) =>
      mapDbError("Failed to insert the memo", () => {
        sql.exec(
          `INSERT INTO memos (
             id, body, latest_revision_number, posted_at,
             status, trashed_at, purge_after, version, updated_at
           ) VALUES (?, ?, ?, ?, 'active', NULL, NULL, ?, ?)`,
          memo.id,
          memo.body,
          memo.latestRevisionNumber,
          memo.postedAt.getTime(),
          memo.version,
          memo.updatedAt.getTime(),
        );
        upsertSearchEntry(sql, {
          type: "memo",
          id: memo.id,
          body: memo.body,
          timestamp: memo.postedAt,
          // A memo nobody has written a document from yet is the source of
          // nothing; the list is refreshed from the knowledge side when
          // that changes.
          sourceIds: [],
        });
      }),

    insertRevision: (revision) =>
      mapDbError("Failed to insert the memo revision", () => {
        const actor = revision.actor;
        sql.exec(
          `INSERT INTO memo_revisions (
             memo_id, revision_number, actor_type,
             actor_connection_id, actor_client_name, body, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          revision.memoId,
          revision.revisionNumber,
          actor.kind === "user" ? "user" : "ai_client",
          actor.kind === "user" ? null : actor.connectionId,
          actor.kind === "user" ? null : actor.clientName,
          revision.body,
          revision.createdAt.getTime(),
        );
      }),

    /**
     * Overwrites the memo row under its OCC guard and moves the search
     * entry with it, in the transaction this runs inside.
     *
     * `posted_at` is not assigned: the timeline position is fixed at
     * creation, and leaving the column out of the statement is what says
     * so — an edit that reordered the timeline would raise nothing.
     *
     * The guard is `(id, version)` and its matched-row count is read back;
     * zero is a caller-visible conflict, never a retry. The projection
     * runs only after that check, so a losing write leaves the index
     * exactly as it found it.
     */
    save: (memo: Memo, expectedVersion: ExpectedVersion<Memo>) =>
      mapDbError("Failed to save the memo", () => {
        const trashedAt = memo.status === "trashed" ? memo.trashedAt : null;
        const purgeAfter = memo.status === "trashed" ? memo.purgeAfter : null;
        const matched = updateMatchedRow(
          sql,
          `UPDATE memos
           SET body = ?, latest_revision_number = ?, status = ?,
               trashed_at = ?, purge_after = ?, version = ?, updated_at = ?
           WHERE id = ? AND version = ?`,
          memo.body,
          memo.latestRevisionNumber,
          memo.status,
          trashedAt === null ? null : trashedAt.getTime(),
          purgeAfter === null ? null : purgeAfter.getTime(),
          memo.version,
          memo.updatedAt.getTime(),
          memo.id,
          expectedVersion as number,
        );
        if (!matched) {
          // Reaches the client as-is, so it names neither the memo nor the
          // version that was expected.
          throw new ConflictError(
            "OPTIMISTIC_LOCK_FAILURE",
            "Optimistic lock failure: the memo was modified concurrently",
          );
        }
        if (memo.status === "trashed") {
          removeSearchEntry(sql, memo.id);
          return;
        }
        upsertSearchEntry(sql, {
          type: "memo",
          id: memo.id,
          body: memo.body,
          timestamp: memo.postedAt,
          // Carried over, not rebuilt: the reverse lookup from a memo to
          // the documents it is a source of is owned by the knowledge
          // side, which this repository cannot see. Writing `[]` here
          // would erase what that side last projected — an edit is not a
          // statement about the memo's sources.
          sourceIds: currentSourceIds(sql, memo.id),
        });
      }),

    findById: (id: MemoId): Versioned<ActiveMemo> | null =>
      mapDbError("Failed to read the memo", () => {
        const row = sql
          .exec<MemoRow>(
            `SELECT ${MEMO_COLUMNS} FROM memos WHERE id = ? AND status = 'active'`,
            id,
          )
          .toArray()[0];
        if (row === undefined) return null;
        return {
          entity: toActiveMemo(row),
          expectedVersion: row.version as ExpectedVersion<ActiveMemo>,
        };
      }),

    /**
     * Several memos in any state, in one statement per chunk of ids.
     *
     * The chunking is the 100-bind-parameter ceiling and nothing more: the
     * statement count grows with `ids.length / 100`, so the read this
     * method exists to make cheap — the source memos of a topic's
     * documents — still costs one query. Ids that are not there are simply
     * absent from the result, which is what a hard-deleted memo looks like.
     */
    listByIdsIncludingTrashed: (ids: readonly MemoId[]): readonly Memo[] =>
      mapDbError("Failed to read the memos", () => {
        const memos: Memo[] = [];
        for (const chunk of bindChunks(ids)) {
          const rows = sql
            .exec<MemoRow>(
              `SELECT ${MEMO_COLUMNS} FROM memos
               WHERE id IN (${placeholders(chunk.length)})`,
              ...chunk,
            )
            .toArray();
          for (const row of rows) memos.push(toMemo(row));
        }
        return memos;
      }),

    /**
     * The active memos among a list of ids, with their OCC tokens.
     *
     * `status = 'active'` is spelled as a literal, as everywhere else in
     * this module, and it carries the whole of the read's contract: an id
     * that is absent, trashed or another user's leaves the result the same
     * way, so the caller cannot tell the three apart. One statement per
     * chunk of ids, on the 100-bind-parameter ceiling.
     */
    listActiveByIds: (
      ids: readonly MemoId[],
    ): readonly Versioned<ActiveMemo>[] =>
      mapDbError("Failed to read the memos", () => {
        const memos: Versioned<ActiveMemo>[] = [];
        for (const chunk of bindChunks(ids)) {
          const rows = sql
            .exec<MemoRow>(
              `SELECT ${MEMO_COLUMNS} FROM memos
               WHERE status = 'active' AND id IN (${placeholders(chunk.length)})`,
              ...chunk,
            )
            .toArray();
          for (const row of rows) {
            memos.push({
              entity: toActiveMemo(row),
              expectedVersion: row.version as ExpectedVersion<ActiveMemo>,
            });
          }
        }
        return memos;
      }),

    findByIdIncludingTrashed: (id: MemoId): Versioned<Memo> | null =>
      mapDbError("Failed to read the memo", () => {
        const row = sql
          .exec<MemoRow>(`SELECT ${MEMO_COLUMNS} FROM memos WHERE id = ?`, id)
          .toArray()[0];
        if (row === undefined) return null;
        return {
          entity: toMemo(row),
          expectedVersion: row.version as ExpectedVersion<Memo>,
        };
      }),

    /**
     * Reads one page in either direction from a position.
     *
     * `"newer"` reads ascending and reverses, so `items` comes back
     * `postedAt` descending whichever way it was read — the caller renders
     * one order and never a mirrored one. `nextCursor` names the far edge
     * of the page in the direction it was read, and is `null` at that end.
     */
    findTimelinePage: (query: TimelinePageQuery): TimelinePage =>
      mapDbError("Failed to read the timeline", () => {
        const limit = assertTimelineLimit(query.limit);
        if (query.direction === "newer" && query.cursor === null) {
          throw new ValidationError(
            "INVALID_TIMELINE_CURSOR",
            'direction "newer" requires a cursor',
          );
        }
        const position =
          query.cursor === null ? null : decodeCursor(query.cursor);
        const pattern = keywordPattern(query.keyword);

        if (query.direction === "older") {
          const { rows, hasMore } = readSide(
            position,
            "<",
            "DESC",
            pattern,
            limit,
          );
          const items = rows.map(toActiveMemo);
          const last = items[items.length - 1];
          return {
            items,
            nextCursor: hasMore && last !== undefined ? cursorOf(last) : null,
          };
        }

        const { rows, hasMore } = readSide(
          position,
          ">",
          "ASC",
          pattern,
          limit,
        );
        const items = rows.map(toActiveMemo).reverse();
        const newest = items[0];
        return {
          items,
          nextCursor: hasMore && newest !== undefined ? cursorOf(newest) : null,
        };
      }),

    /**
     * Reads the page an anchor sits in the middle of, plus a cursor for
     * each side.
     *
     * The budget is split around the anchor rather than spent below it:
     * the caller's whole reason for asking is to show the anchor *in
     * context*, and a page that starts at it would put it against the top
     * edge. `limit: 1` degenerates to the anchor alone, which is the
     * boundary the contract names.
     *
     * Limit: the split is fixed, so an anchor with fewer memos on one
     * side than that side's share does **not** hand the remainder to the
     * other — the page comes back short. An anchor on the newest memo of
     * a longer timeline fills about half of `limit`. The contract promises
     * at most `limit` items, not exactly that many.
     *
     * An anchor that resolves to nothing — an absent or trashed memo, a
     * date with no memo anywhere, a keyword nothing matches — is an empty
     * result with both cursors `null`, never an error: what to show
     * instead is the usecase's judgement.
     */
    findTimelineAround: (
      anchor: TimelineAnchor,
      query: TimelineAroundQuery,
    ): TimelineAround =>
      mapDbError("Failed to read the timeline", () => {
        const limit = assertTimelineLimit(query.limit);
        const pattern = keywordPattern(query.keyword);
        const anchorRow = resolveAnchor(anchor, pattern);
        if (anchorRow === null) {
          return { items: [], olderCursor: null, newerCursor: null };
        }

        const position: CursorPosition = {
          postedAt: anchorRow.posted_at,
          id: anchorRow.id,
        };
        const newerLimit = Math.floor((limit - 1) / 2);
        const olderLimit = limit - 1 - newerLimit;

        const newer = readSide(position, ">", "ASC", pattern, newerLimit);
        const older = readSide(position, "<", "DESC", pattern, olderLimit);
        const items = [
          ...newer.rows.map(toActiveMemo).reverse(),
          toActiveMemo(anchorRow),
          ...older.rows.map(toActiveMemo),
        ];

        const newest = items[0];
        const oldest = items[items.length - 1];
        return {
          items,
          newerCursor:
            newer.hasMore && newest !== undefined ? cursorOf(newest) : null,
          olderCursor:
            older.hasMore && oldest !== undefined ? cursorOf(oldest) : null,
        };
      }),

    listRevisionSummaries: (memoId: MemoId): readonly MemoRevisionSummary[] =>
      mapDbError("Failed to read the memo revisions", () =>
        sql
          .exec<RevisionSummaryRow>(
            `SELECT ${REVISION_SUMMARY_COLUMNS} FROM memo_revisions
             WHERE memo_id = ? ORDER BY revision_number ASC`,
            memoId,
          )
          .toArray()
          .map((row) => toRevisionSummary(row, memoId)),
      ),

    findRevision: (
      memoId: MemoId,
      revisionNumber: RevisionNumber,
    ): MemoRevision | null =>
      mapDbError("Failed to read the memo revision", () => {
        const row = sql
          .exec<RevisionRow>(
            `SELECT ${REVISION_COLUMNS} FROM memo_revisions
             WHERE memo_id = ? AND revision_number = ?`,
            memoId,
            revisionNumber,
          )
          .toArray()[0];
        return row === undefined ? null : toRevision(row);
      }),
  };
}

import {
  SystemError,
  SystemErrorCode,
  ValidationError,
} from "@repo/core/application/errors";
import type {
  ExpectedVersion,
  Versioned,
} from "@repo/core/domain/common/transactionalRepository";
import { isRehydrationError } from "@repo/core/domain/error";
import type { UserId } from "@repo/core/domain/identity/valueObject";
import type { ActiveMemo, Memo } from "@repo/core/domain/memo/entity";
import { Memo as MemoEntity } from "@repo/core/domain/memo/entity";
import type {
  MemoRepository,
  TimelineAnchor,
  TimelineAround,
  TimelineAroundQuery,
  TimelinePage,
  TimelinePageQuery,
} from "@repo/core/domain/memo/ports/memoRepository";
import type {
  MemoId,
  TimelineCursor,
} from "@repo/core/domain/memo/valueObject";
import { isCodedError } from "@repo/core/lib/error";
import { readSelfLocator } from "../migrationGate";
import { upsertSearchEntry } from "../search/projection";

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
 * **`insert` writes the search entry in the same `transactionSync` as the
 * memo row.** That is the whole of the index's consistency guarantee — a
 * memo written without its entry raises nothing and simply never appears
 * in search results — and it is why the projection is called from inside
 * this module rather than arranged by a caller.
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
        "A timeline read returned a memo that is not active",
      );
    }
    return memo;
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
  };
}

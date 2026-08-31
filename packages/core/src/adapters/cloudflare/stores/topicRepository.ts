import {
  ConflictError,
  SystemError,
  SystemErrorCode,
} from "@repo/core/application/errors";
import type {
  ExpectedVersion,
  Versioned,
} from "@repo/core/domain/common/transactionalRepository";
import { isRehydrationError, RehydrationError } from "@repo/core/domain/error";
import type { UserId } from "@repo/core/domain/identity/valueObject";
import type { LiveTopic, Topic } from "@repo/core/domain/knowledge/entity";
import { Topic as TopicEntity } from "@repo/core/domain/knowledge/entity";
import type {
  LiveTopicSummary,
  TopicRepository,
} from "@repo/core/domain/knowledge/ports/topicRepository";
import type { TopicId } from "@repo/core/domain/knowledge/valueObject";
import {
  TopicId as TopicIdFactory,
  TopicName,
} from "@repo/core/domain/knowledge/valueObject";
import { isCodedError } from "@repo/core/lib/error";
import { readSelfLocator } from "../migrationGate";
import { updateMatchedRow } from "../rowRunner";
import { bindChunks, placeholders } from "./bindChunks";

type TopicRow = Readonly<{
  id: string;
  name: string;
  description: string | null;
  status: string;
  trashed_at: number | null;
  purge_after: number | null;
  was_archived: number | null;
  version: number;
  created_at: number;
  updated_at: number;
}>;

const TOPIC_COLUMNS =
  "id, name, description, status, trashed_at, purge_after, was_archived, version, created_at, updated_at";

/** The columns a {@link LiveTopicSummary} is built from — no `description`. */
type TopicSummaryRow = Readonly<{
  id: string;
  name: string;
  status: string;
}>;

const TOPIC_SUMMARY_COLUMNS = "id, name, status";

/** Out of the trash, spelled the way `topics_live_idx`'s leading column is. */
const LIVE = "status IN ('active','archived')";

/**
 * Translates a driver failure into the shared contract — the same three
 * branches `stores/memoRepository.ts` takes, and for the same reasons: a
 * value already speaking the contract passes through, a `RehydrationError`
 * becomes an integrity fault, everything else a driver one.
 */
function mapDbError<T>(message: string, fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    if (isCodedError(error)) throw error;
    if (isRehydrationError(error)) {
      throw new SystemError(
        SystemErrorCode.DataIntegrityError,
        "A stored topic row violates its invariants",
        error,
      );
    }
    throw new SystemError(SystemErrorCode.DatabaseError, message, error);
  }
}

/**
 * `topics` — the topic aggregate.
 *
 * **The `userId` comes from `_meta.self_locator`, not from a column**, as
 * it does for memos: a User Data DO is opened by name and its name *is* the
 * `userId`, so no statement here carries a tenant predicate.
 *
 * **Nothing here touches `search/projection.ts`, and that is the contract
 * rather than an omission.** A topic has no index entry — the name a search
 * result shows is joined from this table — so writing one would put topics
 * into results they must never appear in. This is the one place a
 * body-row-writing repository does not maintain the projection.
 */
export function createTopicRepository(sql: SqlStorage): TopicRepository {
  let cachedUserId: UserId | null = null;

  function ownerId(): UserId {
    if (cachedUserId !== null) return cachedUserId;
    const selfLocator = readSelfLocator(sql);
    if (selfLocator === null) {
      throw new SystemError(
        SystemErrorCode.DataIntegrityError,
        "This Durable Object holds topics but no self locator",
      );
    }
    cachedUserId = selfLocator as UserId;
    return cachedUserId;
  }

  function toTopic(row: TopicRow): Topic {
    return TopicEntity.reconstruct({
      id: row.id,
      userId: ownerId(),
      name: row.name,
      description: row.description,
      version: row.version,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
      status: row.status,
      trashedAt: row.trashed_at === null ? null : new Date(row.trashed_at),
      purgeAfter: row.purge_after === null ? null : new Date(row.purge_after),
      wasArchived: row.was_archived === null ? null : row.was_archived !== 0,
    });
  }

  function toLiveTopic(row: TopicRow): LiveTopic {
    const topic = toTopic(row);
    if (topic.status === "trashed") {
      throw new SystemError(
        SystemErrorCode.DataIntegrityError,
        "A live read returned a topic that is in the trash",
      );
    }
    return topic;
  }

  /**
   * A projection, so `Topic.reconstruct` is not what rehydrates it: the
   * columns it would need were never read. Each one that *was* read goes
   * through its own value object instead, and a failure — an unknown
   * `status` included — becomes a `RehydrationError` that `mapDbError`
   * turns into an integrity fault.
   *
   * A row that came back through the LIVE predicate and still says
   * `"trashed"` is a different break: the row is fine and the correspondence
   * between the `WHERE` clause and the return type is not, so it raises the
   * integrity fault directly rather than through the rehydration path.
   *
   * **Limit: only the columns read are checked.** `description`,
   * `version`, `created_at`, `updated_at` and the trash columns are not
   * re-validated here, and the `_meta.self_locator` presence check
   * `ownerId()` performs drops off this path as well — a summary carries no
   * `userId`. Noticing any of those is left to `findById` / `listByUser`,
   * which are the reads that still rehydrate the whole entity.
   */
  function toLiveTopicSummary(row: TopicSummaryRow): LiveTopicSummary {
    let summary: Pick<Topic, "id" | "name" | "status">;
    try {
      if (
        row.status !== "active" &&
        row.status !== "archived" &&
        row.status !== "trashed"
      ) {
        throw new Error(`Unknown topic status: ${row.status}`);
      }
      summary = {
        id: TopicIdFactory.create(row.id),
        name: TopicName.create(row.name),
        status: row.status,
      };
    } catch (error) {
      throw new RehydrationError(
        `Failed to rehydrate a topic summary (id=${row.id})`,
        error,
      );
    }
    if (summary.status === "trashed") {
      throw new SystemError(
        SystemErrorCode.DataIntegrityError,
        "A live read returned a topic that is in the trash",
      );
    }
    // Re-stated rather than returned as-is: narrowing reaches the property,
    // not the object it was read from.
    return { ...summary, status: summary.status };
  }

  return {
    insert: (topic) =>
      mapDbError("Failed to insert the topic", () => {
        sql.exec(
          `INSERT INTO topics (
             id, name, description, status,
             trashed_at, purge_after, was_archived,
             version, created_at, updated_at
           ) VALUES (?, ?, ?, 'active', NULL, NULL, NULL, ?, ?, ?)`,
          topic.id,
          topic.name,
          topic.description,
          topic.version,
          topic.createdAt.getTime(),
          topic.updatedAt.getTime(),
        );
      }),

    /**
     * Overwrites the row under its OCC guard.
     *
     * `created_at` is not assigned: when a topic was made is fixed at
     * creation, and leaving the column out of the statement is what says
     * so. The guard is `(id, version)` and its matched-row count is read
     * back; zero is a caller-visible conflict, never a retry.
     */
    save: (topic: Topic, expectedVersion: ExpectedVersion<Topic>) =>
      mapDbError("Failed to save the topic", () => {
        const trashed = topic.status === "trashed" ? topic : null;
        const matched = updateMatchedRow(
          sql,
          `UPDATE topics
           SET name = ?, description = ?, status = ?,
               trashed_at = ?, purge_after = ?, was_archived = ?,
               version = ?, updated_at = ?
           WHERE id = ? AND version = ?`,
          topic.name,
          topic.description,
          topic.status,
          trashed === null ? null : trashed.trashedAt.getTime(),
          trashed === null ? null : trashed.purgeAfter.getTime(),
          trashed === null ? null : Number(trashed.wasArchived),
          topic.version,
          topic.updatedAt.getTime(),
          topic.id,
          expectedVersion as number,
        );
        if (!matched) {
          // Reaches the client as-is, so it names neither the topic nor
          // the version that was expected.
          throw new ConflictError(
            "OPTIMISTIC_LOCK_FAILURE",
            "Optimistic lock failure: the topic was modified concurrently",
          );
        }
      }),

    findById: (id: TopicId): Versioned<LiveTopic> | null =>
      mapDbError("Failed to read the topic", () => {
        const row = sql
          .exec<TopicRow>(
            `SELECT ${TOPIC_COLUMNS} FROM topics WHERE id = ? AND ${LIVE}`,
            id,
          )
          .toArray()[0];
        if (row === undefined) return null;
        return {
          entity: toLiveTopic(row),
          expectedVersion: row.version as ExpectedVersion<LiveTopic>,
        };
      }),

    /**
     * The list both sections of the topic screen are drawn from.
     *
     * `ORDER BY status, name` is `topics_live_idx`'s own order, so the two
     * sections come out of the index already separated and already sorted
     * by name; `id` breaks the remaining ties, since topic names are
     * deliberately not unique and two rows sharing one would otherwise swap
     * places between reads.
     *
     * That third term is not in the index, so it is sorted rather than
     * read: measured, the plan is `SEARCH topics USING INDEX
     * topics_live_idx` plus `USE TEMP B-TREE FOR LAST TERM OF ORDER BY`.
     * The sort is per group of rows sharing a `(status, name)` and never
     * over the whole list, which is what the plan assertion in
     * `__tests__/topicRepository.integration.test.ts` pins.
     *
     * The status terms are literals rather than bound values: SQLite
     * decides an index is usable by matching the statement's terms
     * syntactically, and a parameter proves nothing about the value it will
     * hold.
     */
    listByUser: (options): readonly LiveTopic[] =>
      mapDbError("Failed to read the topics", () =>
        sql
          .exec<TopicRow>(
            `SELECT ${TOPIC_COLUMNS} FROM topics
             WHERE ${options.includeArchived ? LIVE : "status = 'active'"}
             ORDER BY status, name, id`,
          )
          .toArray()
          .map(toLiveTopic),
      ),

    /**
     * Several topic summaries outside the trash, in one statement per chunk
     * of ids. An id that is not there — absent, hard-deleted or in the
     * trash — is simply missing from the result, and an empty `ids` issues
     * no statement at all, which is `bindChunks`'s own contract rather than
     * a guard here.
     *
     * The status terms are literals for a different reason than
     * `listByUser`'s, and here it is what makes the statement possible
     * rather than what makes it fast: a full chunk is
     * `SQL_MAX_BIND_PARAMETERS` ids and `placeholders(chunk.length)`
     * already spends every one of them, so binding the two statuses would
     * put the statement two parameters past the limit. This read makes no
     * claim about `topics_live_idx` — `id IN (...)` resolves on the
     * primary key and the status terms only filter what it found.
     */
    listSummariesByIds: (
      ids: readonly TopicId[],
    ): readonly LiveTopicSummary[] =>
      mapDbError("Failed to read the topics", () => {
        const summaries: LiveTopicSummary[] = [];
        for (const chunk of bindChunks(ids)) {
          const rows = sql
            .exec<TopicSummaryRow>(
              `SELECT ${TOPIC_SUMMARY_COLUMNS} FROM topics
               WHERE id IN (${placeholders(chunk.length)}) AND ${LIVE}`,
              ...chunk,
            )
            .toArray();
          for (const row of rows) summaries.push(toLiveTopicSummary(row));
        }
        return summaries;
      }),
  };
}

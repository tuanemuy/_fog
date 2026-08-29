import type {
  ExpectedVersion,
  Versioned,
} from "@repo/core/domain/common/transactionalRepository";
import type { ActiveTopic, LiveTopic, Topic } from "../entity";
import type { TopicId } from "../valueObject";

/**
 * Persistence and reads for the `Topic` aggregate.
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
 * **A topic has no search-index entry, so no implementation of this port
 * touches the projection.** `spec/domains/knowledge.md#Topic` answers
 * "なし" for every one of the five behaviours: the topic name a search
 * result shows is resolved by joining `topics`, never copied into
 * `search_entries`. That is why the general rule "a repository that writes
 * a body row maintains the projection in the same transaction" has this one
 * exception — writing an entry here would put topics into search results
 * they must never appear in.
 *
 * Errors:
 * - a driver failure → `SystemError(DatabaseError)`
 * - a stored row that cannot be rehydrated → `SystemError(DataIntegrityError)`
 * - `save` matching no row → `ConflictError("OPTIMISTIC_LOCK_FAILURE")`
 *
 * **Limit: this is the slice's share of the port.** `delete`,
 * `findByIdIncludingTrashed`, `listTrashedByUser`, `listByIds` and
 * `recalculatePurgeAfter` declared in `spec/domains/knowledge.md` arrive
 * with the slices that own them.
 */
export interface TopicRepository {
  /** First-time persistence (version 0). No OCC token, and none needed. */
  insert(topic: ActiveTopic): void;

  /**
   * Overwrites the current state, whichever it is.
   *
   * **The token is required, so "write without having read" is a type
   * error.** It comes from the `Versioned<...>` a lookup returned, and a
   * conditional `UPDATE` guarded on it that matches no row is
   * `ConflictError("OPTIMISTIC_LOCK_FAILURE")` — the caller's to see, never
   * retried below it.
   */
  save(topic: Topic, expectedVersion: ExpectedVersion<Topic>): void;

  /** Out of the trash only — a trashed topic answers `null`. */
  findById(id: TopicId): Versioned<LiveTopic> | null;

  /**
   * Every topic outside the trash, in a stable order.
   *
   * `includeArchived: false` answers with the active ones alone. The order
   * does not depend on that flag: it is `status` then `name`, so the
   * archived ones always follow the active ones and a caller drawing the
   * two sections reads one list.
   */
  listByUser(
    options: Readonly<{ includeArchived: boolean }>,
  ): readonly LiveTopic[];
}

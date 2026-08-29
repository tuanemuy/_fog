import type { Versioned } from "@repo/core/domain/common/transactionalRepository";
import type { ActiveDocument, SourceLink } from "../entity";
import type { DocumentId, TopicId } from "../valueObject";

/**
 * Reads over the `Document` aggregate and its source links.
 *
 * Synchronous and `userId`-free on the same terms as `TopicRepository`.
 *
 * **Limit: this is the slice's share of the port, and it is read-only.**
 * `insert` / `save` / `delete`, the revision and source-link writes, the
 * trash reads and `recalculatePurgeAfter` declared in
 * `spec/domains/knowledge.md` arrive with the slices that own them — and
 * with them the obligation to maintain the search projection, which a
 * document *does* have an entry in.
 *
 * Errors:
 * - a driver failure → `SystemError(DatabaseError)`
 * - a stored row that cannot be rehydrated → `SystemError(DataIntegrityError)`
 */
export interface DocumentRepository {
  /**
   * The active documents under one topic. A topic that is not there — or
   * holds nothing active — answers `[]`, never an error.
   */
  listActiveByTopic(topicId: TopicId): readonly Versioned<ActiveDocument>[];

  /**
   * The same read for several topics at once, so a topic list costs one
   * query rather than one per topic. Grouping the result by `topicId` is
   * the caller's.
   */
  listActiveByTopics(
    topicIds: readonly TopicId[],
  ): readonly Versioned<ActiveDocument>[];

  /**
   * The source links of several documents at once — the reverse of the
   * `(document_id, memo_id)` key, read forwards.
   *
   * It exists so the topic detail screen resolves "the memos these
   * documents came from" in one query instead of one per document.
   */
  listSourceLinksByDocuments(
    documentIds: readonly DocumentId[],
  ): readonly SourceLink[];
}

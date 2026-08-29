import type { Versioned } from "@repo/core/domain/common/transactionalRepository";
import type { MemoId } from "@repo/core/domain/memo/valueObject";
import type {
  ActiveDocument,
  Document,
  DocumentRevision,
  SourceLink,
} from "../entity";
import type { DocumentId, TopicId } from "../valueObject";

/**
 * Persistence and reads over the `Document` aggregate, its revisions and
 * its source links.
 *
 * Synchronous and `userId`-free on the same terms as `TopicRepository`.
 *
 * **The writes carry the search projection with them.** A document *does*
 * have an index entry, so `insert` and `insertSourceLinks` update
 * `search_entries` / `search_fts` inside the same transaction as the rows
 * they write — the memo side's entries included, because creating a
 * document changes which documents a memo is a source of
 * (`spec/domains/search.md`「インデックスの維持」). There is no port for
 * that projection and there deliberately is none: one could be called from
 * outside the transaction that owns it.
 *
 * **Limit: this is the slice's share of the port.** `save`, `delete`,
 * `deleteSourceLinksByMemo`, the trash reads `listTrashedByTopic` /
 * `listTrashedByUser`, the history reads `listRevisions` / `findRevision`
 * and `recalculatePurgeAfter` declared in `spec/domains/knowledge.md`
 * arrive with the slices that own them.
 *
 * Errors:
 * - a driver failure → `SystemError(DatabaseError)`
 * - a stored row that cannot be rehydrated → `SystemError(DataIntegrityError)`
 * - `insertRevision` against an existing `(documentId, revisionNumber)` →
 *   `ConflictError`
 */
export interface DocumentRepository {
  /**
   * First-time persistence (version 0). No OCC token, and none needed.
   *
   * Writes the document's search entry in the same transaction. Getting
   * that wrong is silent: the document would exist, read back correctly,
   * and never be findable.
   */
  insert(document: ActiveDocument): void;

  /**
   * Appends one revision. Written in the **same** unit of work as the
   * document it belongs to; the unique `(document_id, revision_number)`
   * index is the last line of defence for history being linear, and a
   * violation of it is a `ConflictError` — two edits racing, not a defect.
   */
  insertRevision(revision: DocumentRevision): void;

  /**
   * Registers the links a document was created with, in bulk.
   *
   * Written in the same unit of work as the document, and it is where the
   * projection fans out: the document's own entry gains the memo ids, and
   * every cited memo's entry gains this document's id.
   */
  insertSourceLinks(links: readonly SourceLink[]): void;

  /** Active documents only — a trashed one answers `null` (the AI sees no trash). */
  findById(id: DocumentId): Versioned<ActiveDocument> | null;

  /** Any state. The human UI's read path; never wired to the AI surface. */
  findByIdIncludingTrashed(id: DocumentId): Versioned<Document> | null;

  /**
   * Several documents in any state, in one read — the display side of a
   * source link, where a trashed document still shows as
   * 「削除済みのドキュメント」.
   *
   * **An id that is not there is simply absent from the result**, which is
   * what a hard-deleted document looks like: its links went with it, so
   * nothing is owed a placeholder. The human UI's read path, on the same
   * terms as {@link findByIdIncludingTrashed}.
   */
  listByIdsIncludingTrashed(ids: readonly DocumentId[]): readonly Document[];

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

  /** The source links of one document — the「元になったメモ」area's ids. */
  listSourceLinksByDocument(documentId: DocumentId): readonly SourceLink[];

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

  /** One memo's inbound links — the memo side's「→ ドキュメントX」affordance. */
  listSourceLinksByMemo(memoId: MemoId): readonly SourceLink[];

  /**
   * The same read for a whole page of memos, so a timeline of up to a
   * hundred rows resolves its affordances in one query rather than one per
   * memo.
   */
  listSourceLinksByMemos(memoIds: readonly MemoId[]): readonly SourceLink[];
}

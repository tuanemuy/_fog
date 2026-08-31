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
 * The fields a document list draws. Neither the body nor the OCC token is
 * among them.
 *
 * The convention these projections follow — a `Pick<>` of the entity, kept
 * next to the port that reads it, named `<Entity>Summary`, without
 * `Versioned<>` — is written once in `spec/domains/index.md`
 * (「読み取り射影（サマリ）」).
 */
type DocumentSummaryFields =
  | "id"
  | "topicId"
  | "title"
  | "updatedAt"
  | "status";

/**
 * A summary of an active document. `status` stays in the projection so the
 * literal `"active"` keeps discriminating it: drop it and a
 * {@link DocumentSummary}, which may be trashed, becomes structurally
 * assignable here.
 */
export type ActiveDocumentSummary = Pick<ActiveDocument, DocumentSummaryFields>;

/** A summary of a document in any state. */
export type DocumentSummary = Pick<Document, DocumentSummaryFields>;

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
 * arrive with the slices that own them. {@link
 * DocumentRepository.listActiveByTopic} is the one exception in the other
 * direction: it currently has no caller in implementation code, and is
 * held here ahead of `trashTopic` (#7), which needs the whole entity with
 * an OCC token to settle the set it deletes.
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
   * nothing is owed a placeholder. The order is not part of the contract;
   * the caller holds the ids it asked for.
   *
   * The human UI's read path, on the same terms as
   * {@link findByIdIncludingTrashed}.
   *
   * Summaries: the body is never read, and without a `Versioned<>` wrapper
   * a row read here cannot be handed to {@link save}.
   */
  listSummariesByIdsIncludingTrashed(
    ids: readonly DocumentId[],
  ): readonly DocumentSummary[];

  /**
   * The active documents under one topic, whole and with their OCC tokens
   * — the read a set delete settles its targets with. A topic that is not
   * there — or holds nothing active — answers `[]`, never an error.
   */
  listActiveByTopic(topicId: TopicId): readonly Versioned<ActiveDocument>[];

  /**
   * The active documents under one topic, as summaries — what the topic
   * detail screen draws. **Ordered by `updatedAt` descending, ties broken
   * on `id` ascending** — the screen renders that order — and a topic that
   * is not there, or holds nothing active, answers `[]`, never an error.
   * The body and the OCC token are what separate this from {@link
   * listActiveByTopic}, and dropping the token is what keeps this read from
   * reaching {@link save}.
   *
   * **Limit: that ordering is this read's alone.** {@link
   * listActiveByTopic} declares none, and declaring one belongs to
   * `trashTopic` (#7) along with the read itself.
   */
  listActiveSummariesByTopic(
    topicId: TopicId,
  ): readonly ActiveDocumentSummary[];

  /**
   * The same read for several topics at once, so a topic list costs one
   * query rather than one per topic. Grouping the result by `topicId` is
   * the caller's.
   *
   * **Limit: no ordering is declared here.** The caller groups the rows by
   * `topicId`, so the order of the array as a whole is not part of the
   * contract — and neither is the order within one topic: promising that
   * would need a test to hold it, and {@link listActiveSummariesByTopic}
   * is the read that carries an ordering contract today.
   */
  listActiveSummariesByTopics(
    topicIds: readonly TopicId[],
  ): readonly ActiveDocumentSummary[];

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

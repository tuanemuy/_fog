import type {
  CreateDocumentRpcView,
  DocumentRowView,
  GetTopicRpcView,
  ListDocumentSourceMemosRpcView,
  ListDocumentsReferencingMemoRpcView,
  ListTopicsRpcView,
  ReferencingDocumentRowView,
  RelatedMemoRowView,
  SourceMemoRowView,
  TopicDocumentRowView,
  TopicNameRowView,
  TopicRowView,
  TopicWithDocumentsRowView,
} from "./rpc";

/**
 * The fields every outbound topic shape carries. Primitives only — branded
 * value objects widen to their primitive for free, so projection needs no
 * cast.
 */
type TopicFields = Readonly<{
  id: string;
  name: string;
  description: string | null;
  status: "active" | "archived";
  createdAt: Date;
  updatedAt: Date;
}>;

/**
 * One topic in full.
 *
 * `version` is the row's OCC token, here because the topic output DTO
 * carries it (`spec/usecases/knowledge.md#updateTopic`). **It does not make
 * a round trip** — no update input has a version field, so the token a
 * reader holds is never handed back, and `updateTopic` reads the topic and
 * saves it under the version its own read returned. A caller cannot detect
 * a concurrent edit from this value.
 */
export type TopicView = TopicFields & Readonly<{ version: number }>;

export type TopicDocumentView = Readonly<{
  id: string;
  title: string;
  updatedAt: Date;
}>;

/**
 * A topic as the list draws it.
 *
 * **No `version`, unlike {@link TopicView}.** The projection drops the OCC
 * token the row view carries, because nothing on the list screen reads it:
 * creating a topic is the only mutation there, and it writes a row that
 * does not exist yet.
 */
export type TopicWithDocumentsView = TopicFields &
  Readonly<{ documents: readonly TopicDocumentView[] }>;

export type RelatedMemoView = Readonly<{
  memoId: string;
  snippet: string;
  postedAt: Date;
  /** Soft-deleted: shown as「削除済みのメモ」and not navigable. */
  deleted: boolean;
}>;

function toTopicFields(row: TopicRowView): TopicFields {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    status: row.status,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  };
}

export function toTopicView(row: TopicRowView): TopicView {
  return { ...toTopicFields(row), version: row.version };
}

export function toTopicDocumentView(
  row: TopicDocumentRowView,
): TopicDocumentView {
  return {
    id: row.id,
    title: row.title,
    updatedAt: new Date(row.updatedAt),
  };
}

export function toTopicWithDocumentsView(
  row: TopicWithDocumentsRowView,
): TopicWithDocumentsView {
  return {
    ...toTopicFields(row),
    documents: row.documents.map(toTopicDocumentView),
  };
}

export function toRelatedMemoView(row: RelatedMemoRowView): RelatedMemoView {
  return {
    memoId: row.memoId,
    snippet: row.snippet,
    postedAt: new Date(row.postedAt),
    deleted: row.deleted,
  };
}

export type TopicListView = Readonly<{
  topics: readonly TopicWithDocumentsView[];
}>;

export function toTopicListView(view: ListTopicsRpcView): TopicListView {
  return { topics: view.topics.map(toTopicWithDocumentsView) };
}

export type TopicDetailView = Readonly<{
  topic: TopicView;
  documents: readonly TopicDocumentView[];
  relatedMemos: readonly RelatedMemoView[];
}>;

export function toTopicDetailView(view: GetTopicRpcView): TopicDetailView {
  return {
    topic: toTopicView(view.topic),
    documents: view.documents.map(toTopicDocumentView),
    relatedMemos: view.relatedMemos.map(toRelatedMemoView),
  };
}

/**
 * A topic's display name, on its own.
 *
 * **No `version`, no `description`, no `status`.** The read behind it is a
 * projection that never selected them, so there is nothing here to widen
 * back into a {@link TopicView}: this shape is what a screen drawing the
 * name alone is handed.
 */
export type TopicNameView = Readonly<{ topicId: string; name: string }>;

export function toTopicNameView(row: TopicNameRowView): TopicNameView {
  return { topicId: row.topicId, name: row.name };
}

/**
 * One document in full.
 *
 * `version` is the row's OCC token, carried because an editor opens on it
 * and hands it back as `expectedVersion` when it saves
 * (`spec/usecases/knowledge.md#getDocument`). Nothing on the reading
 * screens uses it.
 */
export type DocumentView = Readonly<{
  id: string;
  topicId: string;
  title: string;
  body: string;
  latestRevision: number;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}>;

export function toDocumentView(row: DocumentRowView): DocumentView {
  return {
    id: row.id,
    topicId: row.topicId,
    title: row.title,
    body: row.body,
    latestRevision: row.latestRevision,
    version: row.version,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  };
}

/** A created document, plus the ids it cites once repeats have collapsed. */
export type CreatedDocumentView = DocumentView &
  Readonly<{ sourceMemoIds: readonly string[] }>;

export function toCreatedDocumentView(
  row: CreateDocumentRpcView,
): CreatedDocumentView {
  return { ...toDocumentView(row), sourceMemoIds: row.sourceMemoIds };
}

/**
 * A memo a document was written from.
 *
 * `snippet` is the memo's text as it stands now, not as it stood when it
 * was cited: a source link points at the memo and never at one of its
 * revisions, so what was there at the time is found in the memo's history.
 */
export type SourceMemoView = Readonly<{
  memoId: string;
  snippet: string;
  postedAt: Date;
  /** Soft-deleted: shown as「削除済みのメモ」and not navigable. */
  deleted: boolean;
  /** When the link was made — the document's creation instant. */
  linkedAt: Date;
}>;

export function toSourceMemoView(row: SourceMemoRowView): SourceMemoView {
  return {
    memoId: row.memoId,
    snippet: row.snippet,
    postedAt: new Date(row.postedAt),
    deleted: row.deleted,
    linkedAt: new Date(row.linkedAt),
  };
}

export type DocumentSourceMemosView = Readonly<{
  sourceMemos: readonly SourceMemoView[];
}>;

export function toDocumentSourceMemosView(
  view: ListDocumentSourceMemosRpcView,
): DocumentSourceMemosView {
  return { sourceMemos: view.sourceMemos.map(toSourceMemoView) };
}

/** A document one memo is a source of — the memo side of the same link. */
export type ReferencingDocumentView = Readonly<{
  documentId: string;
  title: string;
  topicId: string;
  /** Soft-deleted: shown as「削除済みのドキュメント」and not navigable. */
  deleted: boolean;
  linkedAt: Date;
}>;

export function toReferencingDocumentView(
  row: ReferencingDocumentRowView,
): ReferencingDocumentView {
  return {
    documentId: row.documentId,
    title: row.title,
    topicId: row.topicId,
    deleted: row.deleted,
    linkedAt: new Date(row.linkedAt),
  };
}

export type ReferencingDocumentsView = Readonly<{
  documents: readonly ReferencingDocumentView[];
}>;

export function toReferencingDocumentsView(
  view: ListDocumentsReferencingMemoRpcView,
): ReferencingDocumentsView {
  return { documents: view.documents.map(toReferencingDocumentView) };
}

import type {
  GetTopicRpcView,
  ListTopicsRpcView,
  RelatedMemoRowView,
  TopicDocumentRowView,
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

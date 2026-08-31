/**
 * How a knowledge usecase reaches the user's Durable Object.
 *
 * **Why this port exists at all.** `TopicRepository` / `DocumentRepository`
 * are synchronous and live *inside* a Durable Object; the request path is
 * asynchronous and lives outside every one of them. The request container
 * therefore holds no repository and no unit of work — it calls in, and the
 * object runs the transaction on the far side. This port is that call.
 *
 * **Everything crossing it is a primitive** ({@link ./rpc}), and the far
 * side rebuilds the value objects, which is the second of the two
 * input-validation points rather than a third.
 *
 * **`userId` is an argument to every method and never a filter.** It
 * selects the Durable Object, and is consumed doing so: there is no row of
 * another user inside the one it opens, so nothing downstream re-checks
 * ownership.
 *
 * It is not a domain port: no method returns a domain type, and none is
 * synchronous.
 */
import type {
  CreateDocumentRpcInput,
  CreateDocumentRpcView,
  CreateTopicRpcInput,
  DocumentRowView,
  GetDocumentRpcInput,
  GetTopicNameRpcInput,
  GetTopicRpcInput,
  GetTopicRpcView,
  ListDocumentSourceMemosRpcInput,
  ListDocumentSourceMemosRpcView,
  ListDocumentsReferencingMemoRpcInput,
  ListDocumentsReferencingMemoRpcView,
  ListTopicsRpcInput,
  ListTopicsRpcView,
  TopicNameRowView,
  TopicRowView,
  UpdateTopicRpcInput,
} from "./rpc";

export interface KnowledgeGateway {
  /** Writes the topic row. No search entry: a topic has none. */
  createTopic(input: CreateTopicRpcInput): Promise<TopicRowView>;

  /** Applies whichever of name / description / archived was asked for. */
  updateTopic(input: UpdateTopicRpcInput): Promise<TopicRowView>;

  readTopics(
    userId: string,
    input: ListTopicsRpcInput,
  ): Promise<ListTopicsRpcView>;

  readTopicDetail(
    userId: string,
    input: GetTopicRpcInput,
  ): Promise<GetTopicRpcView>;

  /** One topic's name alone — nothing under the topic is read. */
  readTopicName(
    userId: string,
    input: GetTopicNameRpcInput,
  ): Promise<TopicNameRowView>;

  /**
   * Writes the document row, its first revision, its source links and the
   * search entries of both sides — one transaction on the far side.
   */
  createDocument(input: CreateDocumentRpcInput): Promise<CreateDocumentRpcView>;

  readDocument(
    userId: string,
    input: GetDocumentRpcInput,
  ): Promise<DocumentRowView>;

  readDocumentSourceMemos(
    userId: string,
    input: ListDocumentSourceMemosRpcInput,
  ): Promise<ListDocumentSourceMemosRpcView>;

  readDocumentsReferencingMemo(
    userId: string,
    input: ListDocumentsReferencingMemoRpcInput,
  ): Promise<ListDocumentsReferencingMemoRpcView>;
}

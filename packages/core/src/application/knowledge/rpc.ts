/**
 * The User Data Durable Object's knowledge RPC surface, as primitives.
 *
 * **Every field here is a primitive on purpose.** Branded value objects do
 * not survive structured clone, so the far side rebuilds them — and that
 * reconstruction *is* the second of the two input-validation points. The
 * RPC hop is not a third one.
 *
 * Instants cross as epoch milliseconds rather than as `Date`s: the wire
 * carries numbers, and a single spelling of "when" keeps the boundary from
 * having two.
 */

/** One topic, flattened. `TopicView`'s field list before it becomes `Date`s. */
export type TopicRowView = Readonly<{
  id: string;
  name: string;
  description: string | null;
  /** Never `"trashed"`: every read on this surface is a live one. */
  status: "active" | "archived";
  version: number;
  createdAt: number;
  updatedAt: number;
}>;

/** A document as a topic screen lists it — the body is never carried. */
export type TopicDocumentRowView = Readonly<{
  id: string;
  title: string;
  updatedAt: number;
}>;

/**
 * A memo one of the topic's documents was written from.
 *
 * `deleted` is carried rather than filtered out: a trashed memo still
 * appears as「削除済みのメモ」and simply does not lead anywhere. A
 * hard-deleted one has no link left and therefore never appears at all.
 */
export type RelatedMemoRowView = Readonly<{
  memoId: string;
  snippet: string;
  postedAt: number;
  deleted: boolean;
}>;

/**
 * Creating a topic.
 *
 * `topicId` is minted by the caller from `IdGenerator`, because id
 * generation is a port and the object must not have an ambient one.
 * `description` is `null` for "no description"; the empty string is not a
 * value the domain has.
 */
export type CreateTopicRpcInput = Readonly<{
  topicId: string;
  userId: string;
  name: string;
  description: string | null;
}>;

/**
 * Updating a topic.
 *
 * **All three fields are optional, and `undefined` is not `null`.**
 * Omitting `description` leaves it alone; sending `null` removes it. A
 * shape that collapsed the two would make "clear the description"
 * unsayable.
 */
export type UpdateTopicRpcInput = Readonly<{
  userId: string;
  topicId: string;
  name?: string;
  description?: string | null;
  archived?: boolean;
}>;

export type ListTopicsRpcInput = Readonly<{ includeArchived: boolean }>;

export type TopicWithDocumentsRowView = TopicRowView &
  Readonly<{ documents: readonly TopicDocumentRowView[] }>;

export type ListTopicsRpcView = Readonly<{
  topics: readonly TopicWithDocumentsRowView[];
}>;

export type GetTopicRpcInput = Readonly<{ topicId: string }>;

export type GetTopicRpcView = Readonly<{
  topic: TopicRowView;
  documents: readonly TopicDocumentRowView[];
  relatedMemos: readonly RelatedMemoRowView[];
}>;

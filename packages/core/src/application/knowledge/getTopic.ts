import type { ServiceArgs } from "../types";
import {
  type RelatedMemoView,
  type TopicDocumentView,
  type TopicView,
  toTopicDetailView,
} from "./view";

export type GetTopicInput = {
  userId: string;
  topicId: string;
};

export type GetTopicOutput = {
  topic: TopicView;
  documents: readonly TopicDocumentView[];
  relatedMemos: readonly RelatedMemoView[];
};

/**
 * One topic in detail: the topic, the active documents under it, and the
 * memos those documents were written from (S-DT-02).
 *
 * **Human UI only.** The related memos are read including the trashed ones
 * — that is what makes「削除済みのメモ」sayable — and the AI surface must
 * not learn that a trashed memo exists. Nothing at runtime refuses an AI
 * caller: what keeps this entry human is that no AI-facing presentation
 * wires it, and there is no AI surface in the repository to wire it from.
 *
 * A topic that is absent, in the trash or somebody else's is one answer,
 * `NotFoundError` — the detail of a trashed topic belongs to the trash
 * screens, and another user's topic must not be knowable at all.
 *
 * Both lists are read in bulk: the source links of every document in one
 * query, and the memos behind them in one more, so the cost does not grow
 * with the number of documents.
 */
export async function getTopic({
  container,
  input,
}: ServiceArgs<GetTopicInput>): Promise<GetTopicOutput> {
  const view = await container.knowledgeGateway.readTopicDetail(input.userId, {
    topicId: input.topicId,
  });
  return toTopicDetailView(view);
}

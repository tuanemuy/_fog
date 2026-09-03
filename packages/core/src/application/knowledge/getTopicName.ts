import type { ServiceArgs } from "../types";
import { type TopicNameView, toTopicNameView } from "./view";

export type GetTopicNameInput = {
  userId: string;
  topicId: string;
};

export type GetTopicNameOutput = TopicNameView;

/**
 * One topic's name, resolved on its own (S-DT-04 / S-DT-05).
 *
 * **This screen draws the name, so this read reads the name.** The
 * projection behind it never selects the description, and nothing under the
 * topic — no documents, no memos — is touched, which is the whole reason
 * this entry exists beside `getTopic`.
 *
 * **Human UI only, and the reason is the number of published verbs rather
 * than secrecy.** The AI surface is eight usecases against the seven verbs
 * of requirements 4.5, and a topic's name already reaches an AI caller
 * through `list_topics` — so nothing is hidden here. What keeps this entry
 * human is that no AI-facing presentation wires it; the input carries no
 * `actor`, but that only says no branch on who asked is expressible, not
 * that the entry is unreachable.
 *
 * A topic that is absent, in the trash or somebody else's is one answer,
 * `NotFoundError`. **It is raised inside the Durable Object** — by
 * `readTopicName` in `adapters/cloudflare/knowledgeReads.ts` — and passes
 * through here untouched, exactly as `getTopic` and `getDocument` do.
 */
export async function getTopicName({
  container,
  input,
}: ServiceArgs<GetTopicNameInput>): Promise<GetTopicNameOutput> {
  const view = await container.knowledgeGateway.readTopicName(input.userId, {
    topicId: input.topicId,
  });
  return toTopicNameView(view);
}

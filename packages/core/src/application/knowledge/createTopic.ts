import type { ServiceArgs } from "../types";
import { type TopicView, toTopicView } from "./view";

export type CreateTopicInput = {
  userId: string;
  name: string;
  /** Omitted and `null` mean the same thing here: no description. */
  description?: string | null;
};

export type CreateTopicOutput = { topic: TopicView };

/**
 * Creates a topic (S-DT-01).
 *
 * The id is minted here, from the container's `IdGenerator`, because the
 * Durable Object must not carry an ambient generator; the timestamps are
 * read on the far side, from the object's own clock, in the same
 * transaction as the write they date.
 *
 * Neither the name nor the description is checked here. `TopicName.create`
 * and `TopicDescription.create` run inside the object and are the single
 * place their rules live — re-stating them would give the same input two
 * answers the moment one of the two copies drifted.
 *
 * **No `actor`, and that is what makes this entry the same for a person and
 * for an AI client** (`spec/usecases/knowledge.md`: `create_topic` is
 * published to both). There is nothing here that could branch on who
 * asked.
 *
 * **Nothing is written to the search index**, because a topic has no entry
 * — its name is joined from `topics` whenever a result needs it.
 */
export async function createTopic({
  container,
  input,
}: ServiceArgs<CreateTopicInput>): Promise<CreateTopicOutput> {
  const topic = await container.knowledgeGateway.createTopic({
    topicId: container.idGenerator.next(),
    userId: input.userId,
    name: input.name,
    description: input.description ?? null,
  });
  return { topic: toTopicView(topic) };
}

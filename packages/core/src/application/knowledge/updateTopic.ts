import type { ServiceArgs } from "../types";
import { type TopicView, toTopicView } from "./view";

/**
 * What `updateTopic` takes — the three mutable fields independently
 * optional, as `spec/usecases/knowledge.md#updateTopic` defines them.
 *
 * **Its limit: omitting all three is representable here and this layer does
 * not reject it.** That rejection belongs to the transport schema
 * (`spec/testcases/knowledge/updateTopic.md` TC-011), and an empty update
 * reaching this far succeeds — `Topic.touch` advances the version and
 * nothing else changes.
 */
export type UpdateTopicInput = {
  userId: string;
  topicId: string;
  /** Omitted leaves the name as it is. */
  name?: string;
  /**
   * **Omitted and `null` are different.** Omitting leaves the description
   * alone; `null` removes it. Collapsing the two would make "clear the
   * description" unsayable, since the empty string is not a value the
   * domain has.
   */
  description?: string | null;
  /** `true` completes the topic, `false` re-opens it, omitted leaves it. */
  archived?: boolean;
};

export type UpdateTopicOutput = { topic: TopicView };

/**
 * Renames a topic, re-describes it, and completes or re-opens it
 * (S-DT-03) — whichever of the three the caller asked for, composed in
 * that order.
 *
 * **Asking for the state the topic is already in is idempotent but not
 * free.** No transition runs, and the topic comes back unchanged, but the
 * write still happens and the version still advances: a caller that read
 * the topic and then wrote it has taken part in the OCC sequence whether or
 * not its request changed anything, and a write that quietly did not happen
 * would leave a concurrent editor's token valid against a read this one
 * had already made.
 *
 * A topic that is absent, in the trash or somebody else's is one answer,
 * `NotFoundError`: `findById` returns live topics only, and no other user's
 * row exists in this object.
 *
 * **No `actor`** — the AI surface's `update_topic` and the human screen
 * reach the same behaviour because there is nothing here that could branch
 * on who asked.
 */
export async function updateTopic({
  container,
  input,
}: ServiceArgs<UpdateTopicInput>): Promise<UpdateTopicOutput> {
  const topic = await container.knowledgeGateway.updateTopic({
    userId: input.userId,
    topicId: input.topicId,
    // Spread rather than assigned: writing `name: input.name` would put the
    // key on the payload with `undefined`, which reads the same as "leave
    // it alone" today and would stop doing so the moment a field's absence
    // came to mean something else.
    ...(input.name === undefined ? {} : { name: input.name }),
    ...(input.description === undefined
      ? {}
      : { description: input.description }),
    ...(input.archived === undefined ? {} : { archived: input.archived }),
  });
  return { topic: toTopicView(topic) };
}

import type { ServiceArgs } from "../types";
import { type TopicWithDocumentsView, toTopicListView } from "./view";

export type ListTopicsInput = {
  userId: string;
  /**
   * Whether completed topics are part of the answer.
   *
   * The human list asks for `true` and draws the two sections itself:
   * reading twice would cost a second round trip to split a list the screen
   * already holds. The AI surface fixes it at `true` as well, so that a
   * completed topic can be found and re-opened.
   */
  includeArchived: boolean;
};

export type ListTopicsOutput = {
  topics: readonly TopicWithDocumentsView[];
};

/**
 * The topics outside the trash, each with the active documents under it
 * (S-DT-02).
 *
 * The documents are read for every topic in **one** query rather than one
 * per topic; that is the whole point of the second read existing at all.
 *
 * Zero topics is `topics: []` and not an error — an account with nothing in
 * it is a state the screen has a sentence for.
 */
export async function listTopics({
  container,
  input,
}: ServiceArgs<ListTopicsInput>): Promise<ListTopicsOutput> {
  const view = await container.knowledgeGateway.readTopics(input.userId, {
    includeArchived: input.includeArchived,
  });
  return toTopicListView(view);
}

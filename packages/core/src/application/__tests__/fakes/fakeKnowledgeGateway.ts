import type { KnowledgeGateway } from "@repo/core/application/knowledge/gateway";

/**
 * A {@link KnowledgeGateway} whose every entry is a tripwire.
 *
 * Written as a total implementation rather than a partial cast so that a
 * method added to the port turns the suites red here instead of leaving a
 * silently unguarded entry: a test that says "this usecase reaches no
 * Durable Object" is only as strong as the number of entries it covers.
 *
 * `overrides` supplies the entries a given suite expects to be called.
 */
export function trippingKnowledgeGateway(
  trip: (name: string) => never,
  overrides: Partial<KnowledgeGateway> = {},
): KnowledgeGateway {
  return {
    createTopic: async () => trip("knowledgeGateway.createTopic"),
    updateTopic: async () => trip("knowledgeGateway.updateTopic"),
    readTopics: async () => trip("knowledgeGateway.readTopics"),
    readTopicDetail: async () => trip("knowledgeGateway.readTopicDetail"),
    readTopicName: async () => trip("knowledgeGateway.readTopicName"),
    createDocument: async () => trip("knowledgeGateway.createDocument"),
    readDocument: async () => trip("knowledgeGateway.readDocument"),
    readDocumentSourceMemos: async () =>
      trip("knowledgeGateway.readDocumentSourceMemos"),
    readDocumentsReferencingMemo: async () =>
      trip("knowledgeGateway.readDocumentsReferencingMemo"),
    ...overrides,
  };
}

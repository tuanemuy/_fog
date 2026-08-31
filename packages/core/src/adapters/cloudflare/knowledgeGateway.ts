import type { KnowledgeGateway } from "@repo/core/application/knowledge/gateway";
import {
  callDurableObject,
  type DurableObjectBindings,
  userDataStub,
} from "./doStubs";

/**
 * The request-side half of the knowledge contract.
 *
 * Every call selects the user's own Durable Object by name and goes out
 * through {@link callDurableObject}, so an error the object raised comes
 * back inside the value envelope and is rebuilt into the shared contract,
 * while a failure of the stub call itself — the object was unreachable or
 * died — is translated separately.
 *
 * **Selecting the stub is the whole of tenant isolation.** The name *is*
 * the `userId`, so there is no predicate anywhere below this line that
 * could be forgotten.
 */
export function createKnowledgeGateway(
  bindings: DurableObjectBindings,
): KnowledgeGateway {
  return {
    createTopic: (input) =>
      callDurableObject(() =>
        userDataStub(bindings, input.userId).createTopic(input),
      ),

    updateTopic: (input) =>
      callDurableObject(() =>
        userDataStub(bindings, input.userId).updateTopic(input),
      ),

    readTopics: (userId, input) =>
      callDurableObject(() => userDataStub(bindings, userId).readTopics(input)),

    readTopicDetail: (userId, input) =>
      callDurableObject(() =>
        userDataStub(bindings, userId).readTopicDetail(input),
      ),

    readTopicName: (userId, input) =>
      callDurableObject(() =>
        userDataStub(bindings, userId).readTopicName(input),
      ),

    createDocument: (input) =>
      callDurableObject(() =>
        userDataStub(bindings, input.userId).createDocument(input),
      ),

    readDocument: (userId, input) =>
      callDurableObject(() =>
        userDataStub(bindings, userId).readDocument(input),
      ),

    readDocumentSourceMemos: (userId, input) =>
      callDurableObject(() =>
        userDataStub(bindings, userId).readDocumentSourceMemos(input),
      ),

    readDocumentsReferencingMemo: (userId, input) =>
      callDurableObject(() =>
        userDataStub(bindings, userId).readDocumentsReferencingMemo(input),
      ),
  };
}

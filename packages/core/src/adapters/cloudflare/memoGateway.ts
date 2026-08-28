import type { MemoGateway } from "@repo/core/application/memo/gateway";
import {
  callDurableObject,
  type DurableObjectBindings,
  userDataStub,
} from "./doStubs";

/**
 * The request-side half of the memo contract.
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
export function createMemoGateway(
  bindings: DurableObjectBindings,
): MemoGateway {
  return {
    postMemo: (input) =>
      callDurableObject(() =>
        userDataStub(bindings, input.userId).postMemo(input),
      ),

    editMemo: (input) =>
      callDurableObject(() =>
        userDataStub(bindings, input.userId).editMemo(input),
      ),

    rollbackMemo: (input) =>
      callDurableObject(() =>
        userDataStub(bindings, input.userId).rollbackMemo(input),
      ),

    readMemoRevisions: (userId, input) =>
      callDurableObject(() =>
        userDataStub(bindings, userId).readMemoRevisions(input),
      ),

    readRevisionPair: (userId, input) =>
      callDurableObject(() =>
        userDataStub(bindings, userId).readRevisionPair(input),
      ),

    readTimelinePage: (userId, query) =>
      callDurableObject(() =>
        userDataStub(bindings, userId).readTimelinePage(query),
      ),

    readTimelineAroundDate: (userId, input) =>
      callDurableObject(() =>
        userDataStub(bindings, userId).readTimelineAroundDate(input),
      ),

    readTimelineAroundMemo: (userId, input) =>
      callDurableObject(() =>
        userDataStub(bindings, userId).readTimelineAroundMemo(input),
      ),
  };
}

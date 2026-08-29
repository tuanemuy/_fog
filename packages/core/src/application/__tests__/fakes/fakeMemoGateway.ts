import type { MemoGateway } from "@repo/core/application/memo/gateway";

/**
 * A {@link MemoGateway} whose every entry is a tripwire.
 *
 * Written as a total implementation rather than a partial cast so that a
 * method added to the port turns the suites red here instead of leaving a
 * silently unguarded entry: a test that says "this usecase reaches no
 * Durable Object" is only as strong as the number of entries it covers.
 *
 * `overrides` supplies the entries a given suite expects to be called.
 */
export function trippingMemoGateway(
  trip: (name: string) => never,
  overrides: Partial<MemoGateway> = {},
): MemoGateway {
  return {
    postMemo: async () => trip("memoGateway.postMemo"),
    editMemo: async () => trip("memoGateway.editMemo"),
    rollbackMemo: async () => trip("memoGateway.rollbackMemo"),
    readMemoRevisions: async () => trip("memoGateway.readMemoRevisions"),
    readRevisionPair: async () => trip("memoGateway.readRevisionPair"),
    readTimelinePage: async () => trip("memoGateway.readTimelinePage"),
    readTimelineAroundDate: async () =>
      trip("memoGateway.readTimelineAroundDate"),
    readTimelineAroundMemo: async () =>
      trip("memoGateway.readTimelineAroundMemo"),
    ...overrides,
  };
}

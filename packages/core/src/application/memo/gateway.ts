/**
 * How a memo usecase reaches the user's Durable Object.
 *
 * **Why this port exists at all.** `MemoRepository` is synchronous and
 * lives *inside* a Durable Object; the request path is asynchronous and
 * lives outside every one of them. The request container therefore holds
 * no repository and no unit of work — it calls in, and the object runs
 * the transaction on the far side. This port is that call.
 *
 * **Everything crossing it is a primitive** ({@link ./rpc}), and the far
 * side rebuilds the value objects, which is the second of the two
 * input-validation points rather than a third.
 *
 * **`userId` is an argument to every method and never a filter.** It
 * selects the Durable Object, and is consumed doing so: there is no row of
 * another user inside the one it opens, so nothing downstream re-checks
 * ownership.
 *
 * It is not a domain port: no method returns a domain type, and none is
 * synchronous.
 */
import type {
  JumpToDateRpcInput,
  MemoRowView,
  PostMemoRpcInput,
  ShowMemoInTimelineRpcInput,
  ShowMemoInTimelineRpcView,
  TimelineAroundRpcView,
  TimelinePageRpcInput,
  TimelinePageRpcView,
} from "./rpc";

export interface MemoGateway {
  /** Writes the memo, its first revision and its search entry in one go. */
  postMemo(input: PostMemoRpcInput): Promise<MemoRowView>;

  readTimelinePage(
    userId: string,
    query: TimelinePageRpcInput,
  ): Promise<TimelinePageRpcView>;

  readTimelineAroundDate(
    userId: string,
    input: JumpToDateRpcInput,
  ): Promise<TimelineAroundRpcView>;

  readTimelineAroundMemo(
    userId: string,
    input: ShowMemoInTimelineRpcInput,
  ): Promise<ShowMemoInTimelineRpcView>;
}

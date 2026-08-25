import type { UserActor } from "@repo/core/domain/identity/valueObject";
import type { ServiceArgs } from "../types";
import { type MemoView, toMemoView } from "./view";

export type PostMemoInput = {
  body: string;
  /**
   * **`UserActor`, not `Actor`.** An AI client posting through this
   * usecase is a type error rather than a runtime refusal; the AI surface
   * has an entry of its own, and this narrowing is one of the two layers
   * that keep the two apart.
   *
   * Its `userId` is also the one that selects the Durable Object: a
   * separate `userId` field would be a second spelling of the same fact,
   * and the two disagreeing is a state this shape cannot represent.
   */
  actor: UserActor;
};

export type PostMemoOutput = { memo: MemoView };

/**
 * Posts a memo (S-TL-01).
 *
 * The id is minted here, from the container's `IdGenerator`, because the
 * Durable Object must not carry an ambient generator; the timestamp is
 * read on the far side, from the object's own clock, in the same
 * transaction as the write it dates.
 *
 * The body is not checked here. `MemoBody.create` runs inside the object
 * and is the single place the non-empty and 10,000-code-point rules live
 * — re-stating them here would give the same input two answers the moment
 * one of the two copies drifted.
 *
 * The write, the first revision and the search-index entry commit
 * together; a failure leaves none of the three.
 */
export async function postMemo({
  container,
  input,
}: ServiceArgs<PostMemoInput>): Promise<PostMemoOutput> {
  const memo = await container.memoGateway.postMemo({
    memoId: container.idGenerator.next(),
    userId: input.actor.userId,
    body: input.body,
    actor: { kind: input.actor.kind },
  });
  return { memo: toMemoView(memo) };
}

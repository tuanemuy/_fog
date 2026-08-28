import type { UserActor } from "@repo/core/domain/identity/valueObject";
import type { ServiceArgs } from "../types";
import { type MemoView, toMemoView } from "./view";

export type RollbackMemoInput = {
  memoId: string;
  targetRevisionNumber: number;
  /**
   * **`UserActor`, not `Actor`.** Rollback is not in any AI token's scope,
   * and the narrowing is what makes that structural rather than a rule to
   * remember.
   */
  actor: UserActor;
};

export type RollbackMemoOutput = {
  result: "rolledBack" | "unchanged";
  memo: MemoView;
};

/**
 * Restores the content of a past revision (S-TL-05, 「この内容に戻す」).
 *
 * **Nothing is rewound.** The old body is stacked as a *new* revision, so
 * every revision between it and now stays in the history and can be
 * returned to in turn. A target whose content already is the current body
 * writes nothing and answers `"unchanged"`.
 *
 * **No `expectedVersion`, unlike {@link editMemo}.** Rollback is an
 * explicit choice made in front of the history, and a newer edit by
 * somebody else does not change which content was asked for — that edit is
 * kept by the stacking above. What guards the write is the OCC token taken
 * on the read inside the same transaction, so a genuine race still raises
 * `ConflictError("OPTIMISTIC_LOCK_FAILURE")` rather than overwriting.
 */
export async function rollbackMemo({
  container,
  input,
}: ServiceArgs<RollbackMemoInput>): Promise<RollbackMemoOutput> {
  const result = await container.memoGateway.rollbackMemo({
    userId: input.actor.userId,
    memoId: input.memoId,
    targetRevisionNumber: input.targetRevisionNumber,
    actor: { kind: input.actor.kind },
  });
  return { result: result.result, memo: toMemoView(result.memo) };
}

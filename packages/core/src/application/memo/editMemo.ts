import type { UserActor } from "@repo/core/domain/identity/valueObject";
import type { ServiceArgs } from "../types";
import {
  type ConflictView,
  type MemoView,
  toConflictView,
  toMemoView,
} from "./view";

export type EditMemoInput = {
  memoId: string;
  body: string;
  /**
   * The `version` the editor was opened on — `MemoView.version`, carried
   * across the whole time the reader was typing.
   */
  expectedVersion: number;
  /**
   * **`UserActor`, not `Actor`.** The AI surface edits through
   * `update_memo`, and narrowing here is one of the two layers that keep
   * the two entries apart — an AI client reaching this one is a type
   * error rather than a check somebody could forget.
   */
  actor: UserActor;
};

export type EditMemoOutput =
  | { result: "saved" | "unchanged"; memo: MemoView }
  | { result: "conflict"; memo: MemoView; conflict: ConflictView };

/**
 * Edits a memo's body (S-TL-04).
 *
 * **Three results, and only one of them writes.** An identical body stacks
 * no revision and does not advance the version, so re-submitting an
 * untouched editor is free. A `version` that moved while the reader was
 * typing answers `"conflict"` **without writing anything** — the screen
 * shows who edited and when, and "そのまま保存" calls this again with
 * `expectedVersion = conflict.currentVersion`, which re-applies the
 * reader's text on top of the newer state so the interleaved edit stays
 * in the history.
 *
 * **`"conflict"` and `ConflictError("OPTIMISTIC_LOCK_FAILURE")` are
 * different answers to different questions.** The first is the comparison
 * this usecase makes before touching anything; the second is the storage
 * guard losing a race between that comparison and the write, which is rare
 * and is raised rather than reported. Collapsing them would leave the
 * warning UI with nothing to show, and nothing here retries either.
 *
 * The body is not checked here: `MemoBody.create` runs inside the Durable
 * Object and is the single place the non-empty and 10,000-code-point rules
 * live.
 */
export async function editMemo({
  container,
  input,
}: ServiceArgs<EditMemoInput>): Promise<EditMemoOutput> {
  const result = await container.memoGateway.editMemo({
    userId: input.actor.userId,
    memoId: input.memoId,
    body: input.body,
    expectedVersion: input.expectedVersion,
    actor: { kind: input.actor.kind },
  });
  if (result.result === "conflict") {
    return {
      result: "conflict",
      memo: toMemoView(result.memo),
      conflict: toConflictView(result.conflict),
    };
  }
  return { result: result.result, memo: toMemoView(result.memo) };
}

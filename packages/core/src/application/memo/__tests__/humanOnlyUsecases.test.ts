import type {
  AiClientActor,
  UserActor,
} from "@repo/core/domain/identity/valueObject";
import { describe, expect, it } from "vitest";
import type { EditMemoInput } from "../editMemo";
import type { PostMemoInput } from "../postMemo";
import type { RollbackMemoInput } from "../rollbackMemo";

/**
 * The first of the two layers that keep the AI surface out of the human
 * usecases (`spec/usecases/memo.md`「共通事項」).
 *
 * Editing and rolling back take an `actor`, so an AI client reaching them
 * is refused **by the type**: `Actor` is a union and these entries accept
 * only its `UserActor` half. Nothing at runtime turns an `AiClientActor`
 * away, and nothing would — widening `actor` back to `Actor` leaves every
 * other test in the repository green, so this file is what notices.
 *
 * The second layer covers the entries that take no `actor` at all —
 * `listMemoRevisions` / `diffMemoRevisions` — and it is **not a runtime
 * property either**: it is that no AI-facing presentation wires them.
 * There is no AI surface in the repository yet, so there is nothing to
 * assert against and none is invented here (TC-listMemoRevisions-009,
 * TC-diffMemoRevisions-013). What holds those two rows is that the roster
 * of callers is reviewable and empty on the AI side.
 */
describe("the memo usecases the AI surface must not reach", () => {
  it("type-rejects an AI client as the actor of an edit or a rollback", () => {
    const rejected = (aiClient: AiClientActor) => {
      // @ts-expect-error An AI client edits through `update_memo`, not here.
      const _edit: EditMemoInput["actor"] = aiClient;
      // @ts-expect-error Rollback is in no AI token's scope.
      const _rollback: RollbackMemoInput["actor"] = aiClient;
      // @ts-expect-error An AI client posts through `post_memo`, not here.
      const _post: PostMemoInput["actor"] = aiClient;
      return [_edit, _rollback, _post];
    };
    expect(typeof rejected).toBe("function");
  });

  it("accepts the human actor those same entries are for", () => {
    const accepted = (user: UserActor) => {
      const edit: EditMemoInput["actor"] = user;
      const rollback: RollbackMemoInput["actor"] = user;
      return [edit, rollback];
    };
    expect(typeof accepted).toBe("function");
  });
});

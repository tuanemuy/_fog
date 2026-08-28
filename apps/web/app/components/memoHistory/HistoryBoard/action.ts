import { Actor, UserId } from "@repo/core/domain/identity/valueObject";
import { createServerFn } from "@tanstack/react-start";
import { requireUserId } from "@/presentation/currentUser";
import { errorResponseMiddleware } from "@/presentation/errorResponseMiddleware";
import { noStoreMiddleware } from "@/presentation/noStoreMiddleware";
import { loadServerDeps } from "@/presentation/serverAction";
import { validateInput } from "@/presentation/validator";
import { diffRevisionsSchema, rollbackMemoSchema } from "../schema";

/**
 * The full text of two revisions.
 *
 * The diff itself is never asked for: the usecase hands over two
 * snapshots and `diff.ts` compares them in the browser, which is what
 * keeps re-selecting a pair from costing a round trip per rendering
 * decision.
 */
export const loadRevisionPairFn = createServerFn({ method: "GET" })
  .middleware([errorResponseMiddleware, noStoreMiddleware])
  .inputValidator(validateInput(diffRevisionsSchema))
  .handler(async ({ data }) => {
    const { container, module } = await loadServerDeps(
      () => import("@repo/core/application/memo/diffMemoRevisions"),
    );
    const userId = await requireUserId();
    return module.diffMemoRevisions({ container, input: { userId, ...data } });
  });

/**
 * Stacks a past revision's content as a new one.
 *
 * No `expectedVersion` crosses this boundary because the usecase takes
 * none — see `rollbackMemo`. The actor is built from the verified session
 * here, so an AI client reaching this entry is a type error.
 */
export const rollbackMemoFn = createServerFn({ method: "POST" })
  .middleware([errorResponseMiddleware])
  .inputValidator(validateInput(rollbackMemoSchema))
  .handler(async ({ data }) => {
    const { container, module } = await loadServerDeps(
      () => import("@repo/core/application/memo/rollbackMemo"),
    );
    const userId = await requireUserId();
    return module.rollbackMemo({
      container,
      input: { ...data, actor: Actor.user(UserId.create(userId)) },
    });
  });

import { Actor, UserId } from "@repo/core/domain/identity/valueObject";
import { createServerFn } from "@tanstack/react-start";
import { requireUserId } from "@/presentation/currentUser";
import { errorResponseMiddleware } from "@/presentation/errorResponseMiddleware";
import { loadServerDeps } from "@/presentation/serverAction";
import { validateInput } from "@/presentation/validator";
import { editMemoSchema } from "../schema";

/**
 * Rewrites one memo's body.
 *
 * `userId` comes from the verified session and never from the payload; the
 * actor is narrowed to a human here, which is what makes an AI client
 * reaching this entry a type error rather than a check somebody could
 * forget.
 *
 * **`expectedVersion` is the client's to send and is not re-derived
 * here.** It is the version the editor was opened on, and reading the
 * current one server-side instead would make every save win — which is
 * exactly the conflict this carries the token to detect.
 */
export const editMemoFn = createServerFn({ method: "POST" })
  .middleware([errorResponseMiddleware])
  .inputValidator(validateInput(editMemoSchema))
  .handler(async ({ data }) => {
    const { container, module } = await loadServerDeps(
      () => import("@repo/core/application/memo/editMemo"),
    );
    const userId = await requireUserId();
    return module.editMemo({
      container,
      input: { ...data, actor: Actor.user(UserId.create(userId)) },
    });
  });

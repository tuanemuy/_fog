import { Actor, UserId } from "@repo/core/domain/identity/valueObject";
import { createServerFn } from "@tanstack/react-start";
import { requireUserId } from "@/presentation/currentUser";
import { errorResponseMiddleware } from "@/presentation/errorResponseMiddleware";
import { noStoreMiddleware } from "@/presentation/noStoreMiddleware";
import { loadServerDeps } from "@/presentation/serverAction";
import { validateInput } from "@/presentation/validator";
import { loadTimelineSchema, postMemoSchema } from "../schema";

/**
 * Posts one memo.
 *
 * `userId` comes from the verified session and never from the payload:
 * the body is the only thing the client gets to say. The actor is built
 * here because the usecase takes a `UserActor` — narrowing it is what
 * makes an AI client posting through the human entry a type error rather
 * than a check somebody could forget.
 */
export const postMemoFn = createServerFn({ method: "POST" })
  .middleware([errorResponseMiddleware])
  .inputValidator(validateInput(postMemoSchema))
  .handler(async ({ data }) => {
    const { container, module } = await loadServerDeps(
      () => import("@repo/core/application/memo/postMemo"),
    );
    const userId = await requireUserId();
    return module.postMemo({
      container,
      input: {
        userId,
        body: data.body,
        actor: Actor.user(UserId.create(userId)),
      },
    });
  });

/**
 * Reads one more page, in either direction.
 *
 * The cursor is opaque to everything on this side of the boundary; the
 * repository is the only thing that reads it, and refuses one it cannot.
 */
export const loadTimelineFn = createServerFn({ method: "GET" })
  .middleware([errorResponseMiddleware, noStoreMiddleware])
  .inputValidator(validateInput(loadTimelineSchema))
  .handler(async ({ data }) => {
    const { container, module } = await loadServerDeps(
      () => import("@repo/core/application/memo/getTimeline"),
    );
    const userId = await requireUserId();
    return module.getTimeline({ container, input: { userId, ...data } });
  });

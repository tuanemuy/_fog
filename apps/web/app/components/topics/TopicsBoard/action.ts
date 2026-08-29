import { createServerFn } from "@tanstack/react-start";
import { requireUserId } from "@/presentation/currentUser";
import { errorResponseMiddleware } from "@/presentation/errorResponseMiddleware";
import { loadServerDeps } from "@/presentation/serverAction";
import { validateInput } from "@/presentation/validator";
import { createTopicSchema } from "../schema";

/**
 * Creates one topic.
 *
 * `userId` comes from the verified session and never from the payload: the
 * name and the description are the only things the client gets to say.
 *
 * The usecase takes no `actor` — `create_topic` is published to the AI
 * surface as well, and the two reach identical behaviour because there is
 * nothing in it that could branch on who asked.
 */
export const createTopicFn = createServerFn({ method: "POST" })
  .middleware([errorResponseMiddleware])
  .inputValidator(validateInput(createTopicSchema))
  .handler(async ({ data }) => {
    const { container, module } = await loadServerDeps(
      () => import("@repo/core/application/knowledge/createTopic"),
    );
    const userId = await requireUserId();
    return module.createTopic({ container, input: { userId, ...data } });
  });

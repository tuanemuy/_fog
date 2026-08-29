import { createServerFn } from "@tanstack/react-start";
import {
  editTopicSchema,
  setTopicArchivedSchema,
} from "@/components/topics/schema";
import { requireUserId } from "@/presentation/currentUser";
import { errorResponseMiddleware } from "@/presentation/errorResponseMiddleware";
import { loadServerDeps } from "@/presentation/serverAction";
import { validateInput } from "@/presentation/validator";

/**
 * Renames a topic and rewrites its description, as one save.
 *
 * `userId` comes from the verified session and never from the payload, and
 * `topicId` is checked at this boundary because it reached the client from
 * the URL. The name's own rules are the domain's: `TopicName.create` runs
 * inside the Durable Object and is the single place they live.
 *
 * **No `expectedVersion`.** The usecase reads and writes the topic inside
 * one transaction, so the OCC token never leaves the object and there is no
 * window for the client to hold one across.
 */
export const editTopicFn = createServerFn({ method: "POST" })
  .middleware([errorResponseMiddleware])
  .inputValidator(validateInput(editTopicSchema))
  .handler(async ({ data }) => {
    const { container, module } = await loadServerDeps(
      () => import("@repo/core/application/knowledge/updateTopic"),
    );
    const userId = await requireUserId();
    return module.updateTopic({ container, input: { userId, ...data } });
  });

/**
 * Completes a topic, or re-opens it.
 *
 * The domain and the database call this state `archived`; the screen calls
 * it「完了」and this entry is the seam between the two vocabularies
 * (`spec/scenario/document.md#S-DT-03`).
 */
export const setTopicArchivedFn = createServerFn({ method: "POST" })
  .middleware([errorResponseMiddleware])
  .inputValidator(validateInput(setTopicArchivedSchema))
  .handler(async ({ data }) => {
    const { container, module } = await loadServerDeps(
      () => import("@repo/core/application/knowledge/updateTopic"),
    );
    const userId = await requireUserId();
    return module.updateTopic({ container, input: { userId, ...data } });
  });

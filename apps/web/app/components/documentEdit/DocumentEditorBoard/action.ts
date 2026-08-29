import { Actor, UserId } from "@repo/core/domain/identity/valueObject";
import { createServerFn } from "@tanstack/react-start";
import {
  createDocumentSchema,
  SOURCE_MEMO_SEARCH_LIMIT,
  searchSourceMemosSchema,
} from "@/components/document/schema";
import { requireUserId } from "@/presentation/currentUser";
import { errorResponseMiddleware } from "@/presentation/errorResponseMiddleware";
import { noStoreMiddleware } from "@/presentation/noStoreMiddleware";
import { loadServerDeps } from "@/presentation/serverAction";
import { validateInput } from "@/presentation/validator";

/**
 * Creates one document, its first revision and its source links.
 *
 * `userId` comes from the verified session and never from the payload. The
 * actor is built here as a `UserActor`: the usecase accepts either kind
 * because `create_document` is published to the AI surface as well, and
 * this entry is the human half of it.
 *
 * **No `changeReason`.** The create form has no field for one — that is the
 * edit mode's — so the usecase's default「作成」is what the first revision
 * records.
 *
 * **Only the new id crosses back.** The usecase's view carries the body it
 * was just sent — up to 1,000,000 code points — and the caller navigates by
 * id alone, so the projection happens here rather than in the usecase, whose
 * DTO the AI surface shares.
 */
export const createDocumentFn = createServerFn({ method: "POST" })
  .middleware([errorResponseMiddleware])
  .inputValidator(validateInput(createDocumentSchema))
  .handler(async ({ data }) => {
    const { container, module } = await loadServerDeps(
      () => import("@repo/core/application/knowledge/createDocument"),
    );
    const userId = await requireUserId();
    const created = await module.createDocument({
      container,
      input: {
        userId,
        actor: Actor.user(UserId.create(userId)),
        topicId: data.topicId,
        title: data.title,
        body: data.body,
        sourceMemoIds: data.sourceMemoIds,
      },
    });
    return { id: created.id };
  });

/**
 * The memos the source picker offers.
 *
 * **It is the timeline read, filtered by keyword**, and deliberately not
 * full-text search: that is a separate contract with its own matching and
 * ranking (`#10`), and answering this picker from it would give the same
 * word two different sets of memos depending on which screen asked.
 */
export const searchSourceMemosFn = createServerFn({ method: "GET" })
  .middleware([errorResponseMiddleware, noStoreMiddleware])
  .inputValidator(validateInput(searchSourceMemosSchema))
  .handler(async ({ data }) => {
    const { container, module } = await loadServerDeps(
      () => import("@repo/core/application/memo/getTimeline"),
    );
    const userId = await requireUserId();
    return module.getTimeline({
      container,
      input: {
        userId,
        keyword: data.keyword,
        limit: SOURCE_MEMO_SEARCH_LIMIT,
      },
    });
  });

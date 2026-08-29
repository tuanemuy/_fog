import { isNotFoundError } from "@repo/core/application/errors";
import type { GetTopicOutput } from "@repo/core/application/knowledge/getTopic";
import { cache } from "react";
import { TopicDetailBoard } from "@/components/topicDetail/TopicDetailBoard";
import { TopicNotFound } from "@/components/topicDetail/TopicNotFound";
import { requireUserId } from "@/presentation/currentUser";
import { guardStreamedRender } from "@/presentation/errorResponseMiddleware";
import { serverData } from "@/presentation/serverAction";

const loadTopic = cache(
  serverData(
    () => import("@repo/core/application/knowledge/getTopic"),
    async ({ container }, { getTopic }, userId: string, topicId: string) =>
      getTopic({ container, input: { userId, topicId } }),
  ),
);

/**
 * The topic detail screen's data, fetched on the server and handed to the
 * island that owns the edits from there on (P-07).
 *
 * **"The topic is not there" is a state of this screen, not a failure of
 * it** (`spec/pages/index.md#P-07`): a deleted topic and a hand-edited id
 * both land on the same sentence plus a way back to the list, so the
 * usecase's `NotFoundError` is caught here rather than being allowed to
 * replace the whole screen with the shell's error surface. The catch is
 * narrowed to that one kind and everything else travels on — a storage
 * failure must not be reported as a missing topic.
 *
 * A topic in the trash is not a separate case: `findById` answers `null`
 * for it, so it reads as absent, and the trash screens are where it can be
 * seen.
 *
 * This leaf is streamed, so it renders outside `errorResponseMiddleware`
 * and carries its own guard, `requireUserId` included.
 */
export async function TopicDetailFeed({ topicId }: { topicId: string }) {
  const detail = await guardStreamedRender(
    async (): Promise<GetTopicOutput | null> => {
      const userId = await requireUserId();
      try {
        return await loadTopic(userId, topicId);
      } catch (error) {
        if (isNotFoundError(error)) return null;
        throw error;
      }
    },
  );

  if (detail === null) return <TopicNotFound />;

  return (
    <TopicDetailBoard
      topic={detail.topic}
      documents={detail.documents}
      relatedMemos={detail.relatedMemos}
    />
  );
}

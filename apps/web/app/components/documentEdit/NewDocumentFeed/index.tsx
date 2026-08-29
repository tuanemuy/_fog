import { isNotFoundError } from "@repo/core/application/errors";
import { cache } from "react";
import { DocumentEditorBoard } from "@/components/documentEdit/DocumentEditorBoard";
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
 * The new-document screen's data (P-09, new mode).
 *
 * **The topic is read for one reason: to prove it is there.** The document
 * is written against it, so a topic that is absent, in the trash or
 * somebody else's has to become「見つからない」before anything is typed
 * rather than after a save is attempted — which is also why its name is the
 * only thing carried forward.
 *
 * This leaf is streamed, so it renders outside `errorResponseMiddleware`
 * and carries its own guard, `requireUserId` included.
 */
export async function NewDocumentFeed({ topicId }: { topicId: string }) {
  const topicName = await guardStreamedRender(
    async (): Promise<string | null> => {
      const userId = await requireUserId();
      try {
        const detail = await loadTopic(userId, topicId);
        return detail.topic.name;
      } catch (error) {
        if (isNotFoundError(error)) return null;
        throw error;
      }
    },
  );

  if (topicName === null) return <TopicNotFound />;

  return <DocumentEditorBoard topicId={topicId} topicName={topicName} />;
}

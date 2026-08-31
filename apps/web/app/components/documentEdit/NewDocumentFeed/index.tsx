import { isNotFoundError } from "@repo/core/application/errors";
import { cache } from "react";
import { DocumentEditorBoard } from "@/components/documentEdit/DocumentEditorBoard";
import { TopicNotFound } from "@/components/topicDetail/TopicNotFound";
import { requireUserId } from "@/presentation/currentUser";
import { guardStreamedRender } from "@/presentation/errorResponseMiddleware";
import { serverData } from "@/presentation/serverAction";

const loadTopicName = cache(
  serverData(
    () => import("@repo/core/application/knowledge/getTopicName"),
    async ({ container }, { getTopicName }, userId: string, topicId: string) =>
      getTopicName({ container, input: { userId, topicId } }),
  ),
);

/**
 * The new-document screen's data (P-09, new mode).
 *
 * **Proving the topic is there and reading its name are one read** (#113).
 * The document is written against the topic, so one that is absent, in the
 * trash or somebody else's has to become「見つからない」before anything is
 * typed rather than after a save is attempted — and `getTopicName`'s
 * `NotFoundError` *is* that proof, while its one column is the whole of
 * what this screen draws. Nothing under the topic is read.
 *
 * This leaf is streamed, so it renders outside `errorResponseMiddleware`
 * and carries its own guard, `requireUserId` included.
 */
export async function NewDocumentFeed({ topicId }: { topicId: string }) {
  const topicName = await guardStreamedRender(
    async (): Promise<string | null> => {
      const userId = await requireUserId();
      try {
        const result = await loadTopicName(userId, topicId);
        return result.name;
      } catch (error) {
        if (isNotFoundError(error)) return null;
        throw error;
      }
    },
  );

  if (topicName === null) return <TopicNotFound />;

  return <DocumentEditorBoard topicId={topicId} topicName={topicName} />;
}

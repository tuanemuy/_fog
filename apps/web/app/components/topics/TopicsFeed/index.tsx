import { cache } from "react";
import { TopicsBoard } from "@/components/topics/TopicsBoard";
import { requireUserId } from "@/presentation/currentUser";
import { guardStreamedRender } from "@/presentation/errorResponseMiddleware";
import { serverData } from "@/presentation/serverAction";

const loadTopics = cache(
  serverData(
    () => import("@repo/core/application/knowledge/listTopics"),
    async ({ container }, { listTopics }, userId: string) =>
      // Completed topics come with the read and are folded away by the
      // screen: reading twice would cost a second round trip to produce a
      // division this side already holds.
      listTopics({ container, input: { userId, includeArchived: true } }),
  ),
);

/**
 * The topic list's data, fetched on the server and handed to the island
 * that owns the list from there on (P-06).
 *
 * This leaf is streamed, so it renders outside `errorResponseMiddleware`
 * and carries its own guard — `requireUserId` included, since the reads it
 * can fail with are the ones the guard redacts and logs.
 */
export async function TopicsFeed() {
  const { topics } = await guardStreamedRender(async () =>
    loadTopics(await requireUserId()),
  );

  return <TopicsBoard seed={topics} />;
}

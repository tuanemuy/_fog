import { isNotFoundError } from "@repo/core/application/errors";
import type { GetDocumentOutput } from "@repo/core/application/knowledge/getDocument";
import type { ListDocumentSourceMemosOutput } from "@repo/core/application/knowledge/listDocumentSourceMemos";
import { cache } from "react";
import { DocumentBoard } from "@/components/document/DocumentBoard";
import { DocumentNotFound } from "@/components/document/DocumentNotFound";
import { requireUserId } from "@/presentation/currentUser";
import { guardStreamedRender } from "@/presentation/errorResponseMiddleware";
import { serverData } from "@/presentation/serverAction";

const loadDocument = cache(
  serverData(
    () => import("@repo/core/application/knowledge/getDocument"),
    async (
      { container },
      { getDocument },
      userId: string,
      documentId: string,
    ) => getDocument({ container, input: { userId, documentId } }),
  ),
);

const loadSourceMemos = cache(
  serverData(
    () => import("@repo/core/application/knowledge/listDocumentSourceMemos"),
    async (
      { container },
      { listDocumentSourceMemos },
      userId: string,
      documentId: string,
    ) => listDocumentSourceMemos({ container, input: { userId, documentId } }),
  ),
);

const loadTopicName = cache(
  serverData(
    () => import("@repo/core/application/knowledge/getTopicName"),
    async (
      { container },
      { getTopicName },
      userId: string,
      topicId: string,
    ) => {
      try {
        const result = await getTopicName({
          container,
          input: { userId, topicId },
        });
        return result.name;
      } catch (error) {
        // Invariant 7 keeps an active document's topic Live, so this
        // branch is only reached when a `trashTopic` (or a purge) lands
        // between the document read and this one. The narrowing to
        // `NotFoundError` is what makes that race cost only the label —
        // the link above the title falls back to a generic one instead of
        // the page becoming the missing-document state — while a storage
        // failure is not swallowed as a failure to name the topic.
        if (isNotFoundError(error)) return null;
        throw error;
      }
    },
  ),
);

/**
 * The document screen's data (P-08).
 *
 * **"The document is not there" is a state of this screen, not a failure of
 * it** (`spec/pages/index.md#P-08`): a deleted document and a hand-edited
 * id both land on the same sentence plus a way back, so the usecase's
 * `NotFoundError` is caught here rather than replacing the whole screen
 * with the shell's error surface. The catch is narrowed to that one kind
 * and everything else travels on — a storage failure must not be reported
 * as a missing document.
 *
 * A document in the trash is not a separate case: `findById` answers `null`
 * for it, so it reads as absent, and the trash screens are where it can be
 * seen.
 *
 * The two document reads are issued together, because neither depends on
 * the other and the second is the whole of the「元になったメモ」area.
 *
 * **Limit: the topic's name is a second round trip, and stays one.**
 * `getTopicName` (#113) reads one row of three columns, so what the name
 * costs is no longer a topic-detail read — but the `topicId` it is keyed on
 * comes out of the document read, so the two cannot be issued together the
 * way the pair above is. What was won is the size of the second read, not
 * the number of round trips.
 *
 * This leaf is streamed, so it renders outside `errorResponseMiddleware`
 * and carries its own guard, `requireUserId` included.
 */
export async function DocumentFeed({ documentId }: { documentId: string }) {
  const loaded = await guardStreamedRender(
    async (): Promise<{
      document: GetDocumentOutput;
      sources: ListDocumentSourceMemosOutput;
      topicName: string | null;
    } | null> => {
      const userId = await requireUserId();
      try {
        const [document, sources] = await Promise.all([
          loadDocument(userId, documentId),
          loadSourceMemos(userId, documentId),
        ]);
        return {
          document,
          sources,
          topicName: await loadTopicName(userId, document.topicId),
        };
      } catch (error) {
        if (isNotFoundError(error)) return null;
        throw error;
      }
    },
  );

  if (loaded === null) return <DocumentNotFound />;

  return (
    <DocumentBoard
      document={loaded.document}
      topicName={loaded.topicName}
      sourceMemos={loaded.sources.sourceMemos}
    />
  );
}

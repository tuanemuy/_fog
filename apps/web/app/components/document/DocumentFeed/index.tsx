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
    () => import("@repo/core/application/knowledge/getTopic"),
    async ({ container }, { getTopic }, userId: string, topicId: string) => {
      try {
        const detail = await getTopic({
          container,
          input: { userId, topicId },
        });
        return detail.topic.name;
      } catch (error) {
        // A document outlives its topic being hard-deleted, and one whose
        // topic is in the trash still reads: neither is a failure of this
        // page, so the heading falls back to a nameless link.
        if (isNotFoundError(error)) return null;
        throw error;
      }
    },
  ),
);

/**
 * Which of the screen's two outcomes a failed document read is.
 *
 * `"absent"` is a state of the screen; `"failure"` is a failure of it and
 * has to travel on. The two are worth naming apart because widening this
 * to any error would tell a reader their document is gone whenever
 * storage merely could not be reached, and nothing downstream could tell
 * the difference.
 */
export function documentReadOutcome(error: unknown): "absent" | "failure" {
  return isNotFoundError(error) ? "absent" : "failure";
}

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
 * **Limit: the topic's name costs a full topic-detail read.** There is no
 * usecase that resolves a topic's name alone, and `getTopic` also reads the
 * topic's documents and the memos behind them — so this page pays for a
 * list it never draws, in exchange for the heading naming the topic rather
 * than pointing at it namelessly.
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
        if (documentReadOutcome(error) === "absent") return null;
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

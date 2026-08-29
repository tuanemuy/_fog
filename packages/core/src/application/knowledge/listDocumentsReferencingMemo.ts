import type { ServiceArgs } from "../types";
import {
  type ReferencingDocumentView,
  toReferencingDocumentsView,
} from "./view";

export type ListDocumentsReferencingMemoInput = {
  userId: string;
  memoId: string;
};

export type ListDocumentsReferencingMemoOutput = {
  documents: readonly ReferencingDocumentView[];
};

/**
 * The documents one memo is a source of — the memo side's
 *「→ ドキュメントX」affordance (S-TL-07, S-DT-08).
 *
 * **Human UI only**, on the same terms as `listDocumentSourceMemos`: the
 * memo's existence is decided including the trash, and so is the
 * documents' state, because a soft-deleted document keeps its place in the
 * trail as「削除済みのドキュメント」. A hard-deleted one has no link left
 * and never appears (ADR-003).
 *
 * **One memo at a time.** A whole page of the timeline resolves the same
 * affordance in bulk inside `getTimeline`, which is a different read; this
 * one exists for the screens that hold a single memo.
 */
export async function listDocumentsReferencingMemo({
  container,
  input,
}: ServiceArgs<ListDocumentsReferencingMemoInput>): Promise<ListDocumentsReferencingMemoOutput> {
  const view = await container.knowledgeGateway.readDocumentsReferencingMemo(
    input.userId,
    { memoId: input.memoId },
  );
  return toReferencingDocumentsView(view);
}

import type { ServiceArgs } from "../types";
import { type SourceMemoView, toDocumentSourceMemosView } from "./view";

export type ListDocumentSourceMemosInput = {
  userId: string;
  documentId: string;
};

export type ListDocumentSourceMemosOutput = {
  sourceMemos: readonly SourceMemoView[];
};

/**
 * The memos one document was written from (S-DT-05, S-DT-07).
 *
 * **Human UI only.** Existence is decided by `findByIdIncludingTrashed`
 * and the memos are read including the trashed ones — that is what makes
 *「削除済みのメモ」sayable — and the AI surface must not learn that a
 * trashed item exists. Nothing at runtime refuses an AI caller: what keeps
 * this entry human is that no AI-facing presentation wires it, and there
 * is no AI surface in the repository to wire it from.
 *
 * A memo that is not in the result was hard-deleted: its link went with it
 * (ADR-003), so there is nothing to show and no placeholder is owed. That
 * makes an empty answer two different histories — a document written from
 * nothing, and one whose every source has since been erased — and neither
 * is an error.
 *
 * The memos are read in bulk rather than one at a time: the whole list
 * costs `2 + ⌈distinct memo ids / 100⌉` statements — the divisor is
 * SQLite's bind-parameter ceiling, which the store chunks against — so the
 * number of queries does not grow with the length of the list.
 */
export async function listDocumentSourceMemos({
  container,
  input,
}: ServiceArgs<ListDocumentSourceMemosInput>): Promise<ListDocumentSourceMemosOutput> {
  const view = await container.knowledgeGateway.readDocumentSourceMemos(
    input.userId,
    { documentId: input.documentId },
  );
  return toDocumentSourceMemosView(view);
}

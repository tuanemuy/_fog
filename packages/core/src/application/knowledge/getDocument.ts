import type { ServiceArgs } from "../types";
import { type DocumentView, toDocumentView } from "./view";

export type GetDocumentInput = {
  userId: string;
  documentId: string;
};

export type GetDocumentOutput = DocumentView;

/**
 * One document in full (S-DT-05's reading half, S-AI-02's `get`).
 *
 * A document that is absent, in the trash or somebody else's is one
 * answer, `NotFoundError`: `findById` returns active documents only, and
 * no other user's row exists in the object this call reaches — so the AI
 * surface never learns that a trashed document is there.
 *
 * **The source memos are not part of this.** The screen that shows them
 * calls `listDocumentSourceMemos` beside this one
 * (`spec/usecases/knowledge.md#getDocument`), which is what keeps the
 * trash-visible read out of the entry the AI surface is wired to.
 */
export async function getDocument({
  container,
  input,
}: ServiceArgs<GetDocumentInput>): Promise<GetDocumentOutput> {
  const document = await container.knowledgeGateway.readDocument(input.userId, {
    documentId: input.documentId,
  });
  return toDocumentView(document);
}

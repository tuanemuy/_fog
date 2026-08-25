import type { MemoRowView } from "./rpc";

/**
 * Outbound DTO for one memo. Primitives only — branded value objects
 * widen to their primitive for free, so projection needs no cast.
 *
 * `version` is the OCC token an editor holds from the moment it opens
 * until it saves; it is here because the screen has to hand it back, not
 * because it means anything to a reader.
 */
export type MemoView = Readonly<{
  id: string;
  body: string;
  postedAt: Date;
  updatedAt: Date;
  latestRevisionNumber: number;
  version: number;
}>;

/**
 * A document this memo was used as a source for.
 *
 * `isTrashed` is carried rather than filtered out: the trail from a memo
 * to the document it fed still reads as "→ 削除済みのドキュメント", it
 * simply does not lead anywhere. A hard-deleted document has no link left
 * at all and therefore never appears.
 */
export type SourceDocumentView = Readonly<{
  documentId: string;
  title: string;
  isTrashed: boolean;
}>;

export type TimelineItemView = MemoView &
  Readonly<{ sourceDocuments: readonly SourceDocumentView[] }>;

export function toMemoView(row: MemoRowView): MemoView {
  return {
    id: row.id,
    body: row.body,
    postedAt: new Date(row.postedAt),
    updatedAt: new Date(row.updatedAt),
    latestRevisionNumber: row.latestRevisionNumber,
    version: row.version,
  };
}

/**
 * Projects one timeline row.
 *
 * **Limit: `sourceDocuments` is always empty today.** Resolving it means
 * the reverse lookup from memos to the documents they are sources of, and
 * the knowledge side that owns both the link table and that port is a
 * separate slice. The field is in the shape from the start so that the
 * screen's "→ document" affordance is written against the contract it
 * will keep, rather than being added to every projection later.
 */
export function toTimelineItemView(row: MemoRowView): TimelineItemView {
  return { ...toMemoView(row), sourceDocuments: [] };
}

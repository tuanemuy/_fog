import type {
  ActorRpcView,
  ConflictRpcView,
  MemoRowView,
  RevisionRowView,
  RevisionSummaryRowView,
} from "./rpc";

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

/**
 * Who wrote a revision.
 *
 * **The human variant carries no display name, deliberately.** A
 * `UserActor` has a `userId` and nothing a screen would print, so "あなた"
 * is the presentation layer's word and not a value this projection could
 * have got right. The AI variant keeps `clientName` because that name is
 * the only thing distinguishing two clients, and it is a snapshot taken
 * when the revision was written — a connection renamed or revoked later
 * does not rewrite history.
 */
export type ActorView = Readonly<
  { kind: "user" } | { kind: "aiClient"; clientName: string }
>;

/** A revision as the history list shows it: who and when, never the body. */
export type RevisionSummaryView = Readonly<{
  revisionNumber: number;
  actor: ActorView;
  createdAt: Date;
}>;

/**
 * A revision with its full text.
 *
 * Every revision is a whole snapshot and no diff is stored, so computing
 * and rendering one is the presentation layer's — this projection carries
 * the two texts and stops there.
 */
export type RevisionView = RevisionSummaryView & Readonly<{ body: string }>;

/**
 * What an editor is shown when somebody else got there first.
 *
 * `currentVersion` is handed straight back as the next `expectedVersion`
 * when the reader chooses "そのまま保存": re-applying on top of the newer
 * state is what keeps the interleaved edit in the history instead of
 * overwriting it.
 */
export type ConflictView = Readonly<{
  currentBody: string;
  currentVersion: number;
  latestRevision: RevisionSummaryView;
}>;

export function toActorView(actor: ActorRpcView): ActorView {
  return actor.kind === "user"
    ? { kind: "user" }
    : { kind: "aiClient", clientName: actor.clientName };
}

export function toRevisionSummaryView(
  row: RevisionSummaryRowView,
): RevisionSummaryView {
  return {
    revisionNumber: row.revisionNumber,
    actor: toActorView(row.actor),
    createdAt: new Date(row.createdAt),
  };
}

export function toRevisionView(row: RevisionRowView): RevisionView {
  return { ...toRevisionSummaryView(row), body: row.body };
}

export function toConflictView(row: ConflictRpcView): ConflictView {
  return {
    currentBody: row.currentBody,
    currentVersion: row.currentVersion,
    latestRevision: toRevisionSummaryView(row.latestRevision),
  };
}

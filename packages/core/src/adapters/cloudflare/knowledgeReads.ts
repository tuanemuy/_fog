import { NotFoundError } from "@repo/core/application/errors";
import type { UserDataUnitOfWorkContext } from "@repo/core/application/execution/unitOfWork";
import type {
  DocumentRowView,
  GetTopicRpcView,
  ListDocumentSourceMemosRpcView,
  ListDocumentsReferencingMemoRpcView,
  ListTopicsRpcView,
  ReferencingDocumentRowView,
  RelatedMemoRowView,
  SourceMemoRowView,
  TopicDocumentRowView,
  TopicRowView,
} from "@repo/core/application/knowledge/rpc";
import type { SourceDocumentRowView } from "@repo/core/application/memo/rpc";
import { codePointLength } from "@repo/core/domain/common/text";
import type { Versioned } from "@repo/core/domain/common/transactionalRepository";
import type {
  ActiveDocument,
  Document,
  LiveTopic,
} from "@repo/core/domain/knowledge/entity";
import type {
  DocumentId,
  TopicId,
} from "@repo/core/domain/knowledge/valueObject";
import type { Memo } from "@repo/core/domain/memo/entity";
import type { MemoId } from "@repo/core/domain/memo/valueObject";

/**
 * The reads the topic screens are composed of, as pure functions over the
 * unit-of-work context.
 *
 * **They are separate from the Durable Object's entry points on purpose.**
 * What has to hold here is that the cost does not grow with the number of
 * topics or documents — one read for the documents of every topic, one for
 * the links of every document, one for the memos behind them — and that is
 * a property of the composition and not of the storage. Extracted, it can
 * be measured by counting the calls a fake context receives; left inside a
 * DO method, the only way to see a loop creep back in would be to read the
 * code.
 *
 * Each of those reads is one call and not necessarily one statement: the
 * store splits a list of ids into runs of 100 (`stores/bindChunks.ts`), so
 * the statement counts spelled out below are in terms of that ceiling.
 *
 * Everything here runs **inside** `transactionSync`, so every function is
 * synchronous and returns the RPC's own primitive shapes.
 */
export type KnowledgeReadContext = Pick<
  UserDataUnitOfWorkContext,
  "topicRepository" | "documentRepository" | "memoRepository"
>;

/**
 * How much of a memo's body travels with a source link.
 *
 * Cut here, on the object's side, rather than by the screen: a topic whose
 * documents cite a hundred memos would otherwise put a hundred full bodies
 * — up to 10,000 code points each — on the wire so that the list could show
 * two lines of each.
 */
const SNIPPET_MAX_LENGTH = 140;

const ELLIPSIS = "…";

function snippetOf(body: string): string {
  if (codePointLength(body) <= SNIPPET_MAX_LENGTH) return body;
  return `${[...body].slice(0, SNIPPET_MAX_LENGTH).join("")}${ELLIPSIS}`;
}

/**
 * The one answer for "absent", "in the trash" and "somebody else's".
 *
 * Written once so the three cannot drift into three messages, which is what
 * would let a caller tell them apart — the trash is invisible from the AI
 * surface and another user's topic must not be knowable at all.
 */
export function topicNotFound(): NotFoundError {
  return new NotFoundError("TOPIC_NOT_FOUND", "The topic was not found");
}

/** The same one answer, for documents. */
export function documentNotFound(): NotFoundError {
  return new NotFoundError("DOCUMENT_NOT_FOUND", "The document was not found");
}

/**
 * The same one answer, for memos.
 *
 * It never names an id, which matters most where several were asked for at
 * once: telling a caller *which* of the memos it cited was refused would
 * leak the existence of a trashed one as surely as accepting it would
 * (S-AI-03).
 */
export function memoNotFound(): NotFoundError {
  return new NotFoundError("MEMO_NOT_FOUND", "The memo was not found");
}

export function toTopicRowView(topic: LiveTopic): TopicRowView {
  return {
    id: topic.id,
    name: topic.name,
    description: topic.description,
    status: topic.status,
    version: topic.version,
    createdAt: topic.createdAt.getTime(),
    updatedAt: topic.updatedAt.getTime(),
  };
}

function toTopicDocumentRowView(
  document: Versioned<ActiveDocument>,
): TopicDocumentRowView {
  return {
    id: document.entity.id,
    title: document.entity.title,
    updatedAt: document.entity.updatedAt.getTime(),
  };
}

/** Code-unit order, which is the `ORDER BY … id` the stores sort under. */
function compareIds(left: string, right: string): number {
  if (left < right) return -1;
  return left > right ? 1 : 0;
}

function toRelatedMemoRowView(memo: Memo): RelatedMemoRowView {
  return {
    memoId: memo.id,
    snippet: snippetOf(memo.body),
    postedAt: memo.postedAt.getTime(),
    deleted: memo.status === "trashed",
  };
}

/**
 * Every live topic with the active documents under it.
 *
 * **Two reads — `1 + ⌈distinct topic ids / 100⌉` statements — whatever the
 * number of topics.** The document read takes the whole list of ids at
 * once and is split only by the bind ceiling; issuing it per topic is the
 * N+1 this shape exists to rule out.
 */
export function readTopicList(
  ctx: KnowledgeReadContext,
  options: Readonly<{ includeArchived: boolean }>,
): ListTopicsRpcView {
  const topics = ctx.topicRepository.listByUser(options);
  const documents = ctx.documentRepository.listActiveByTopics(
    topics.map((topic) => topic.id),
  );

  const byTopic = new Map<string, TopicDocumentRowView[]>();
  for (const document of documents) {
    const bucket = byTopic.get(document.entity.topicId);
    if (bucket === undefined) {
      byTopic.set(document.entity.topicId, [toTopicDocumentRowView(document)]);
      continue;
    }
    bucket.push(toTopicDocumentRowView(document));
  }

  return {
    topics: topics.map((topic) => ({
      ...toTopicRowView(topic),
      documents: byTopic.get(topic.id) ?? [],
    })),
  };
}

/**
 * One topic, its active documents, and the memos those documents were
 * written from.
 *
 * **Four reads — `2 + ⌈distinct document ids / 100⌉ + ⌈distinct memo ids /
 * 100⌉` statements — whatever the number of documents.** The links of
 * every document are read at once and their memo ids de-duplicated before
 * the memos are read, so two documents citing the same memo cost one row
 * and show one entry.
 *
 * A memo that is not in the result is one that was hard-deleted: its links
 * went with it, so there is nothing to show and no placeholder is owed
 * (ADR-003). A soft-deleted one is present, carrying `deleted: true`.
 */
export function readTopicDetail(
  ctx: KnowledgeReadContext,
  topicId: TopicId,
): GetTopicRpcView {
  const found = ctx.topicRepository.findById(topicId);
  if (found === null) throw topicNotFound();

  const documents = ctx.documentRepository.listActiveByTopic(topicId);
  const links = ctx.documentRepository.listSourceLinksByDocuments(
    documents.map((document) => document.entity.id),
  );
  const memos = ctx.memoRepository.listByIdsIncludingTrashed(
    links.map((link) => link.memoId),
  );

  return {
    topic: toTopicRowView(found.entity),
    documents: documents.map(toTopicDocumentRowView),
    // Newest first, as the timeline these link into is drawn. The id
    // breaks the ties: `listByIdsIncludingTrashed` declares its order to be
    // outside its contract, so two memos posted at the same instant would
    // otherwise swap places between reads.
    relatedMemos: [...memos]
      .sort(
        (a, b) =>
          b.postedAt.getTime() - a.postedAt.getTime() || compareIds(a.id, b.id),
      )
      .map(toRelatedMemoRowView),
  };
}

export function toDocumentRowView(document: Document): DocumentRowView {
  return {
    id: document.id,
    topicId: document.topicId,
    title: document.title,
    body: document.body,
    latestRevision: document.latestRevision,
    version: document.version,
    createdAt: document.createdAt.getTime(),
    updatedAt: document.updatedAt.getTime(),
  };
}

/**
 * One document, read the way the reading screens need it.
 *
 * `findById` answers active documents only, so a document in the trash is
 * "not there" here — which is what keeps the AI surface's `get` from ever
 * seeing one, and leaves the trash screens as the one place it can be read.
 */
export function readDocument(
  ctx: KnowledgeReadContext,
  documentId: DocumentId,
): DocumentRowView {
  const found = ctx.documentRepository.findById(documentId);
  if (found === null) throw documentNotFound();
  return toDocumentRowView(found.entity);
}

function toSourceMemoRowView(memo: Memo, linkedAt: Date): SourceMemoRowView {
  return {
    memoId: memo.id,
    snippet: snippetOf(memo.body),
    postedAt: memo.postedAt.getTime(),
    deleted: memo.status === "trashed",
    linkedAt: linkedAt.getTime(),
  };
}

/**
 * The memos one document was written from.
 *
 * **Three reads — `2 + ⌈distinct memo ids / 100⌉` statements — whatever the
 * number of sources.** Existence is decided by `findByIdIncludingTrashed`
 * rather than by the link list: a document in the trash keeps its sources
 * readable from the human UI, and an empty list would otherwise be
 * indistinguishable from a document that is not there.
 *
 * A memo the bulk read does not return was hard-deleted — its link went
 * with it (ADR-003) — so it is dropped rather than shown as a gap.
 */
export function readDocumentSourceMemos(
  ctx: KnowledgeReadContext,
  documentId: DocumentId,
): ListDocumentSourceMemosRpcView {
  const found = ctx.documentRepository.findByIdIncludingTrashed(documentId);
  if (found === null) throw documentNotFound();

  const links = ctx.documentRepository.listSourceLinksByDocument(documentId);
  const memos = ctx.memoRepository.listByIdsIncludingTrashed(
    links.map((link) => link.memoId),
  );
  const byId = new Map(memos.map((memo) => [memo.id as string, memo]));

  const sourceMemos: SourceMemoRowView[] = [];
  for (const link of links) {
    const memo = byId.get(link.memoId);
    if (memo === undefined) continue;
    sourceMemos.push(toSourceMemoRowView(memo, link.createdAt));
  }
  // Newest first, as the timeline these link into is drawn; the id breaks
  // the ties, since the bulk read declares its order to be outside its
  // contract.
  return {
    sourceMemos: sourceMemos.sort(
      (a, b) => b.postedAt - a.postedAt || compareIds(a.memoId, b.memoId),
    ),
  };
}

/**
 * The documents one memo is a source of.
 *
 * **Three reads — `2 + ⌈distinct document ids / 100⌉` statements.** The
 * memo's own existence is decided including the trash, for the same reason
 * the reverse read decides the document's: a trashed memo still has a trail
 * worth reading from the human UI.
 */
export function readDocumentsReferencingMemo(
  ctx: KnowledgeReadContext,
  memoId: MemoId,
): ListDocumentsReferencingMemoRpcView {
  const found = ctx.memoRepository.findByIdIncludingTrashed(memoId);
  if (found === null) throw memoNotFound();

  const links = ctx.documentRepository.listSourceLinksByMemo(memoId);
  const documents = ctx.documentRepository.listByIdsIncludingTrashed(
    links.map((link) => link.documentId),
  );
  const byId = new Map(
    documents.map((document) => [document.id as string, document]),
  );

  const referencing: ReferencingDocumentRowView[] = [];
  for (const link of links) {
    const document = byId.get(link.documentId);
    if (document === undefined) continue;
    referencing.push({
      documentId: document.id,
      title: document.title,
      topicId: document.topicId,
      deleted: document.status === "trashed",
      linkedAt: link.createdAt.getTime(),
    });
  }
  // Determinism is the whole requirement, unlike the reverse read: there
  // is no timeline here for the order to mirror, and
  // `listByIdsIncludingTrashed` declares its own order to be outside its
  // contract. The id settles it — UUIDv7, so it reads as creation order,
  // which is an implementation detail and not a promise to the screen.
  return {
    documents: referencing.sort((a, b) =>
      compareIds(a.documentId, b.documentId),
    ),
  };
}

/**
 * The「→ ドキュメントX」affordances of a whole page of memos, keyed by memo
 * id.
 *
 * **Two reads — `⌈distinct memo ids / 100⌉ + ⌈distinct document ids / 100⌉`
 * statements — whatever the length of the page.** Resolving it per memo is
 * the N+1 this shape exists to rule out, and a timeline page carries up to
 * a hundred rows.
 *
 * That is a count of statements and not of bytes: the second read pulls
 * whole document rows, `body` and all, to keep three fields of each — so
 * what it moves does grow with the page. Issue #98 tracks the projection
 * that would end it.
 *
 * It is built here rather than by the screen because a hard-deleted
 * document has no link left and must not appear at all, while a
 * soft-deleted one appears carrying `isTrashed` — a distinction only the
 * `IncludingTrashed` read can make.
 */
export function readSourceDocumentsByMemo(
  ctx: KnowledgeReadContext,
  memoIds: readonly MemoId[],
): Map<string, SourceDocumentRowView[]> {
  const byMemo = new Map<string, SourceDocumentRowView[]>();
  if (memoIds.length === 0) return byMemo;

  const links = ctx.documentRepository.listSourceLinksByMemos(memoIds);
  if (links.length === 0) return byMemo;

  const documents = ctx.documentRepository.listByIdsIncludingTrashed(
    links.map((link) => link.documentId),
  );
  const byId = new Map(
    documents.map((document) => [document.id as string, document]),
  );

  for (const link of links) {
    const document = byId.get(link.documentId);
    if (document === undefined) continue;
    const bucket = byMemo.get(link.memoId) ?? [];
    bucket.push({
      documentId: document.id,
      title: document.title,
      isTrashed: document.status === "trashed",
    });
    byMemo.set(link.memoId, bucket);
  }
  // Deterministic on the id, for the reason `readDocumentsReferencingMemo`
  // gives above.
  for (const [memoId, bucket] of byMemo) {
    byMemo.set(
      memoId,
      bucket.sort((a, b) => compareIds(a.documentId, b.documentId)),
    );
  }
  return byMemo;
}

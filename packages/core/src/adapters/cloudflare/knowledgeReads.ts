import { NotFoundError } from "@repo/core/application/errors";
import type { UserDataUnitOfWorkContext } from "@repo/core/application/execution/unitOfWork";
import type {
  GetTopicRpcView,
  ListTopicsRpcView,
  RelatedMemoRowView,
  TopicDocumentRowView,
  TopicRowView,
} from "@repo/core/application/knowledge/rpc";
import { codePointLength } from "@repo/core/domain/common/text";
import type { Versioned } from "@repo/core/domain/common/transactionalRepository";
import type {
  ActiveDocument,
  LiveTopic,
} from "@repo/core/domain/knowledge/entity";
import type { TopicId } from "@repo/core/domain/knowledge/valueObject";
import type { Memo } from "@repo/core/domain/memo/entity";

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

function toDocumentRowView(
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
      byTopic.set(document.entity.topicId, [toDocumentRowView(document)]);
      continue;
    }
    bucket.push(toDocumentRowView(document));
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
    documents: documents.map(toDocumentRowView),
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

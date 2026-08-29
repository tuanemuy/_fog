import { isNotFoundError } from "@repo/core/application/errors";
import type {
  ExpectedVersion,
  Versioned,
} from "@repo/core/domain/common/transactionalRepository";
import { Version } from "@repo/core/domain/common/version";
import { UserId } from "@repo/core/domain/identity/valueObject";
import type {
  ActiveDocument,
  LiveTopic,
  SourceLink,
} from "@repo/core/domain/knowledge/entity";
import { Topic } from "@repo/core/domain/knowledge/entity";
import type { DocumentRepository } from "@repo/core/domain/knowledge/ports/documentRepository";
import type { TopicRepository } from "@repo/core/domain/knowledge/ports/topicRepository";
import {
  DocumentBody,
  DocumentId,
  DocumentTitle,
  RevisionNumber,
  TopicId,
} from "@repo/core/domain/knowledge/valueObject";
import type { Memo } from "@repo/core/domain/memo/entity";
import type { MemoRepository } from "@repo/core/domain/memo/ports/memoRepository";
import {
  MemoBody,
  MemoId,
  RevisionNumber as MemoRevisionNumber,
} from "@repo/core/domain/memo/valueObject";
import { describe, expect, it } from "vitest";
import {
  type KnowledgeReadContext,
  readTopicDetail,
  readTopicList,
} from "../knowledgeReads";

/**
 * The composition behind the two topic screens, measured by **how many
 * times it asks**.
 *
 * That is the only thing that can see the property under test. Turning
 * `listActiveByTopics` back into a loop over `listActiveByTopic`, or
 * reading the memos of each document separately, returns exactly the same
 * documents and memos — every assertion about the *result* stays green.
 * The call counts below are what go red.
 *
 * The context is faked rather than run against a Durable Object because the
 * property belongs to the composition and not to the storage; the storage
 * side of the same rule is pinned in
 * `stores/__tests__/documentRepository.integration.test.ts`, which counts
 * SQL statements.
 */
const USER = UserId.create("user-1");
const NOW = new Date("2026-07-10T09:00:00.000Z");

type Calls = Record<string, number>;

function record(calls: Calls, name: string): void {
  calls[name] = (calls[name] ?? 0) + 1;
}

function trip(name: string): never {
  throw new Error(`the topic reads must not call ${name}`);
}

function liveTopic(id: string, name: string): LiveTopic {
  return Topic.create({ id, userId: USER, name, description: null }, NOW);
}

function activeDocument(
  id: string,
  topicId: string,
): Versioned<ActiveDocument> {
  return {
    entity: {
      id: DocumentId.create(id),
      userId: USER,
      topicId: TopicId.create(topicId),
      title: DocumentTitle.create(`題 ${id}`),
      body: DocumentBody.create(""),
      latestRevision: RevisionNumber.create(1),
      version: Version.initial(),
      createdAt: NOW,
      updatedAt: NOW,
      status: "active",
    },
    expectedVersion: 0 as ExpectedVersion<ActiveDocument>,
  };
}

function sourceLink(documentId: string, memoId: string): SourceLink {
  return {
    documentId: DocumentId.create(documentId),
    memoId: MemoId.create(memoId),
    createdAt: NOW,
  };
}

function memo(
  id: string,
  body: string,
  status: "active" | "trashed",
  postedAt: Date = NOW,
): Memo {
  const base = {
    id: MemoId.create(id),
    userId: USER,
    body: MemoBody.create(body),
    latestRevisionNumber: MemoRevisionNumber.first(),
    postedAt,
    version: Version.initial(),
    updatedAt: postedAt,
  };
  return status === "active"
    ? { ...base, status: "active" }
    : { ...base, status: "trashed", trashedAt: postedAt, purgeAfter: postedAt };
}

type Stored = Readonly<{
  topics: readonly LiveTopic[];
  documents: readonly Versioned<ActiveDocument>[];
  links: readonly SourceLink[];
  memos: readonly Memo[];
}>;

/**
 * A context that answers from the arrays it is handed and counts every
 * call. Written as total implementations of the three ports so that a
 * method added to any of them turns this file red rather than leaving a
 * silently unguarded entry.
 */
function stubContext(stored: Partial<Stored>): {
  ctx: KnowledgeReadContext;
  calls: Calls;
} {
  const topics = stored.topics ?? [];
  const documents = stored.documents ?? [];
  const links = stored.links ?? [];
  const memos = stored.memos ?? [];
  const calls: Calls = {};

  const topicRepository: TopicRepository = {
    insert: () => trip("topicRepository.insert"),
    save: () => trip("topicRepository.save"),
    findById: (id) => {
      record(calls, "findById");
      const found = topics.find((topic) => topic.id === id);
      return found === undefined
        ? null
        : {
            entity: found,
            expectedVersion:
              found.version as number as ExpectedVersion<LiveTopic>,
          };
    },
    listByUser: () => {
      record(calls, "listByUser");
      return topics;
    },
  };

  const documentRepository: DocumentRepository = {
    listActiveByTopic: (topicId) => {
      record(calls, "listActiveByTopic");
      return documents.filter(
        (document) => document.entity.topicId === topicId,
      );
    },
    listActiveByTopics: (topicIds) => {
      record(calls, "listActiveByTopics");
      const wanted = new Set<string>(topicIds);
      return documents.filter((document) =>
        wanted.has(document.entity.topicId),
      );
    },
    listSourceLinksByDocuments: (documentIds) => {
      record(calls, "listSourceLinksByDocuments");
      const wanted = new Set<string>(documentIds);
      return links.filter((link) => wanted.has(link.documentId));
    },
  };

  const memoRepository: MemoRepository = {
    insert: () => trip("memoRepository.insert"),
    insertRevision: () => trip("memoRepository.insertRevision"),
    save: () => trip("memoRepository.save"),
    findById: () => trip("memoRepository.findById"),
    findByIdIncludingTrashed: () =>
      trip("memoRepository.findByIdIncludingTrashed"),
    findTimelinePage: () => trip("memoRepository.findTimelinePage"),
    findTimelineAround: () => trip("memoRepository.findTimelineAround"),
    listRevisions: () => trip("memoRepository.listRevisions"),
    findRevision: () => trip("memoRepository.findRevision"),
    listByIdsIncludingTrashed: (ids) => {
      record(calls, "listByIdsIncludingTrashed");
      const wanted = new Set<string>(ids);
      return memos.filter((item) => wanted.has(item.id));
    },
  };

  return {
    ctx: { topicRepository, documentRepository, memoRepository },
    calls,
  };
}

describe("readTopicList", () => {
  it("groups the documents under the topic each belongs to", () => {
    const { ctx } = stubContext({
      topics: [liveTopic("topic-1", "あ"), liveTopic("topic-2", "い")],
      documents: [
        activeDocument("doc-1", "topic-1"),
        activeDocument("doc-2", "topic-1"),
        activeDocument("doc-3", "topic-2"),
      ],
    });

    const view = readTopicList(ctx, { includeArchived: true });
    expect(
      view.topics.map((topic) => [
        topic.id,
        topic.documents.map((document) => document.id),
      ]),
    ).toEqual([
      ["topic-1", ["doc-1", "doc-2"]],
      ["topic-2", ["doc-3"]],
    ]);
  });

  it("gives a topic that holds nothing an empty list (TC-listTopics-006)", () => {
    const { ctx } = stubContext({ topics: [liveTopic("topic-1", "あ")] });
    expect(readTopicList(ctx, { includeArchived: true }).topics).toEqual([
      expect.objectContaining({ id: "topic-1", documents: [] }),
    ]);
  });

  // TC-listTopics-008. Ten topics, one document read — a loop would make
  // it ten and change nothing about the result.
  it("reads the documents once however many topics there are", () => {
    const topics = Array.from({ length: 10 }, (_, index) =>
      liveTopic(`topic-${index}`, `名前 ${index}`),
    );
    const { ctx, calls } = stubContext({
      topics,
      documents: topics.map((topic, index) =>
        activeDocument(`doc-${index}`, topic.id),
      ),
    });

    const view = readTopicList(ctx, { includeArchived: true });
    expect(view.topics).toHaveLength(10);
    expect(calls.listByUser).toBe(1);
    expect(calls.listActiveByTopics).toBe(1);
    expect(calls.listActiveByTopic).toBeUndefined();
  });
});

describe("readTopicDetail", () => {
  it("raises NotFoundError when the topic is not live (TC-getTopic-010〜012)", () => {
    const { ctx } = stubContext({});
    let raised: unknown = null;
    try {
      readTopicDetail(ctx, TopicId.create("topic-1"));
    } catch (error) {
      raised = error;
    }
    expect(isNotFoundError(raised)).toBe(true);
  });

  it("answers with empty lists for a topic that holds nothing (TC-getTopic-003)", () => {
    const { ctx } = stubContext({ topics: [liveTopic("topic-1", "あ")] });
    const view = readTopicDetail(ctx, TopicId.create("topic-1"));
    expect(view.documents).toEqual([]);
    expect(view.relatedMemos).toEqual([]);
  });

  // TC-getTopic-005. Two documents citing one memo is one entry, not two.
  it("shows a memo two documents share exactly once", () => {
    const { ctx } = stubContext({
      topics: [liveTopic("topic-1", "あ")],
      documents: [
        activeDocument("doc-1", "topic-1"),
        activeDocument("doc-2", "topic-1"),
      ],
      links: [sourceLink("doc-1", "memo-1"), sourceLink("doc-2", "memo-1")],
      memos: [memo("memo-1", "本文", "active")],
    });

    expect(
      readTopicDetail(ctx, TopicId.create("topic-1")).relatedMemos,
    ).toHaveLength(1);
  });

  // TC-getTopic-006 / 007. A soft-deleted memo keeps its place and says
  // so; a hard-deleted one has no row and never appears.
  it("marks a trashed memo and drops one that is not there", () => {
    const { ctx } = stubContext({
      topics: [liveTopic("topic-1", "あ")],
      documents: [activeDocument("doc-1", "topic-1")],
      links: [
        sourceLink("doc-1", "memo-1"),
        sourceLink("doc-1", "memo-2"),
        sourceLink("doc-1", "memo-gone"),
      ],
      memos: [
        memo("memo-1", "生きている", "active"),
        memo("memo-2", "捨てた", "trashed"),
      ],
    });

    expect(
      readTopicDetail(ctx, TopicId.create("topic-1")).relatedMemos.map(
        (related) => [related.memoId, related.deleted],
      ),
    ).toEqual([
      ["memo-1", false],
      ["memo-2", true],
    ]);
  });

  it("orders the related memos newest first", () => {
    const { ctx } = stubContext({
      topics: [liveTopic("topic-1", "あ")],
      documents: [activeDocument("doc-1", "topic-1")],
      links: [sourceLink("doc-1", "memo-old"), sourceLink("doc-1", "memo-new")],
      memos: [
        memo("memo-old", "古い", "active", new Date("2026-07-01T00:00:00Z")),
        memo("memo-new", "新しい", "active", new Date("2026-07-09T00:00:00Z")),
      ],
    });

    expect(
      readTopicDetail(ctx, TopicId.create("topic-1")).relatedMemos.map(
        (related) => related.memoId,
      ),
    ).toEqual(["memo-new", "memo-old"]);
  });

  // The supplier declares its order to be outside its contract
  // (`MemoRepository.listByIdsIncludingTrashed`), so without a tie-break
  // the two below keep whatever order the rows arrived in — which is what
  // makes the ids the assertion here, and the input deliberately reversed.
  it("orders memos posted at the same instant by their id", () => {
    const sameInstant = new Date("2026-07-09T00:00:00Z");
    const { ctx } = stubContext({
      topics: [liveTopic("topic-1", "あ")],
      documents: [activeDocument("doc-1", "topic-1")],
      links: [sourceLink("doc-1", "memo-b"), sourceLink("doc-1", "memo-a")],
      memos: [
        memo("memo-b", "後", "active", sameInstant),
        memo("memo-a", "先", "active", sameInstant),
      ],
    });

    expect(
      readTopicDetail(ctx, TopicId.create("topic-1")).relatedMemos.map(
        (related) => related.memoId,
      ),
    ).toEqual(["memo-a", "memo-b"]);
  });

  // TC-getTopic-008. Ten documents, one link read and one memo read.
  it("reads the links and the memos once however many documents there are", () => {
    const documents = Array.from({ length: 10 }, (_, index) =>
      activeDocument(`doc-${index}`, "topic-1"),
    );
    const { ctx, calls } = stubContext({
      topics: [liveTopic("topic-1", "あ")],
      documents,
      links: documents.map((document, index) =>
        sourceLink(document.entity.id, `memo-${index}`),
      ),
      memos: Array.from({ length: 10 }, (_, index) =>
        memo(`memo-${index}`, `本文 ${index}`, "active"),
      ),
    });

    const view = readTopicDetail(ctx, TopicId.create("topic-1"));
    expect(view.relatedMemos).toHaveLength(10);
    expect(calls.findById).toBe(1);
    expect(calls.listActiveByTopic).toBe(1);
    expect(calls.listSourceLinksByDocuments).toBe(1);
    expect(calls.listByIdsIncludingTrashed).toBe(1);
  });

  // The cut is made on this side so a topic citing many memos does not put
  // that many full bodies on the wire.
  it("cuts a long body down to a snippet", () => {
    const body = "あ".repeat(400);
    const { ctx } = stubContext({
      topics: [liveTopic("topic-1", "あ")],
      documents: [activeDocument("doc-1", "topic-1")],
      links: [sourceLink("doc-1", "memo-1")],
      memos: [memo("memo-1", body, "active")],
    });

    const snippet = readTopicDetail(ctx, TopicId.create("topic-1"))
      .relatedMemos[0]?.snippet;
    expect(snippet).toBe(`${"あ".repeat(140)}…`);
  });

  it("leaves a short body whole", () => {
    const { ctx } = stubContext({
      topics: [liveTopic("topic-1", "あ")],
      documents: [activeDocument("doc-1", "topic-1")],
      links: [sourceLink("doc-1", "memo-1")],
      memos: [memo("memo-1", "短い本文", "active")],
    });

    expect(
      readTopicDetail(ctx, TopicId.create("topic-1")).relatedMemos[0]?.snippet,
    ).toBe("短い本文");
  });
});

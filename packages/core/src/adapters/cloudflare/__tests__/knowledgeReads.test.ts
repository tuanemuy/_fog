import { isNotFoundError } from "@repo/core/application/errors";
import type {
  ExpectedVersion,
  Versioned,
} from "@repo/core/domain/common/transactionalRepository";
import { Version } from "@repo/core/domain/common/version";
import { UserId } from "@repo/core/domain/identity/valueObject";
import type {
  ActiveDocument,
  Document,
  LiveTopic,
  SourceLink,
  TrashedDocument,
} from "@repo/core/domain/knowledge/entity";
import { Topic } from "@repo/core/domain/knowledge/entity";
import {
  DocumentBody,
  DocumentId,
  DocumentTitle,
  RevisionNumber,
  TopicId,
} from "@repo/core/domain/knowledge/valueObject";
import type { Memo } from "@repo/core/domain/memo/entity";
import {
  MemoBody,
  MemoId,
  RevisionNumber as MemoRevisionNumber,
} from "@repo/core/domain/memo/valueObject";
import { describe, expect, it } from "vitest";
import {
  type KnowledgeReadContext,
  readDocumentSourceMemos,
  readDocumentsReferencingMemo,
  readSourceDocumentsByMemo,
  readTopicDetail,
  readTopicList,
  readTopicName,
} from "../knowledgeReads";

/**
 * The composition behind the two topic screens, measured by **how many
 * times it asks**.
 *
 * That is the only thing that can see the property under test. Turning
 * `listActiveSummariesByTopics` back into a loop over
 * `listActiveSummariesByTopic`, or reading the memos of each document
 * separately, returns exactly the same documents and memos — every
 * assertion about the *result* stays green. The call counts below are what
 * go red.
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

function trashedDocument(id: string, topicId: string): TrashedDocument {
  return {
    ...activeDocument(id, topicId).entity,
    status: "trashed",
    trashedAt: NOW,
    purgeAfter: NOW,
    trashedWith: null,
  };
}

type Stored = Readonly<{
  topics: readonly LiveTopic[];
  documents: readonly Versioned<ActiveDocument>[];
  /** Documents in the trash — what the `IncludingTrashed` reads add. */
  trashed: readonly TrashedDocument[];
  links: readonly SourceLink[];
  memos: readonly Memo[];
}>;

/**
 * A context that answers from the arrays it is handed and counts every
 * call.
 *
 * It implements exactly the methods {@link KnowledgeReadContext} exposes —
 * which is fewer than the three ports declare, on purpose: the reads must
 * not be able to reach a whole-entity list read. A method added to a port
 * therefore does **not** turn this file red. What goes red when the
 * exposure changes is the `Pick` list in `knowledgeReads.ts` and the
 * `@ts-expect-error` below it.
 */
function stubContext(stored: Partial<Stored>): {
  ctx: KnowledgeReadContext;
  calls: Calls;
} {
  const topics = stored.topics ?? [];
  const documents = stored.documents ?? [];
  const links = stored.links ?? [];
  const memos = stored.memos ?? [];
  const storedDocuments: readonly Document[] = [
    ...documents.map((document) => document.entity),
    ...(stored.trashed ?? []),
  ];
  const calls: Calls = {};

  const topicRepository: KnowledgeReadContext["topicRepository"] = {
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
    listSummariesByIds: (ids) => {
      record(calls, "listTopicSummariesByIds");
      const wanted = new Set<string>(ids);
      return topics.filter((topic) => wanted.has(topic.id));
    },
  };

  const documentRepository: KnowledgeReadContext["documentRepository"] = {
    listActiveSummariesByTopic: (topicId) => {
      record(calls, "listActiveSummariesByTopic");
      return documents
        .filter((document) => document.entity.topicId === topicId)
        .map((document) => document.entity);
    },
    listActiveSummariesByTopics: (topicIds) => {
      record(calls, "listActiveSummariesByTopics");
      const wanted = new Set<string>(topicIds);
      return documents
        .filter((document) => wanted.has(document.entity.topicId))
        .map((document) => document.entity);
    },
    findById: (id) => {
      record(calls, "documentFindById");
      return documents.find((document) => document.entity.id === id) ?? null;
    },
    findByIdIncludingTrashed: (id) => {
      record(calls, "documentFindByIdIncludingTrashed");
      const found = storedDocuments.find((document) => document.id === id);
      return found === undefined
        ? null
        : {
            entity: found,
            expectedVersion:
              found.version as number as ExpectedVersion<Document>,
          };
    },
    listSummariesByIdsIncludingTrashed: (ids) => {
      record(calls, "listDocumentsByIdsIncludingTrashed");
      const wanted = new Set<string>(ids);
      return storedDocuments.filter((document) => wanted.has(document.id));
    },
    listSourceLinksByDocument: (documentId) => {
      record(calls, "listSourceLinksByDocument");
      return links.filter((link) => link.documentId === documentId);
    },
    listSourceLinksByDocuments: (documentIds) => {
      record(calls, "listSourceLinksByDocuments");
      const wanted = new Set<string>(documentIds);
      return links.filter((link) => wanted.has(link.documentId));
    },
    listSourceLinksByMemo: (memoId) => {
      record(calls, "listSourceLinksByMemo");
      return links.filter((link) => link.memoId === memoId);
    },
    listSourceLinksByMemos: (memoIds) => {
      record(calls, "listSourceLinksByMemos");
      const wanted = new Set<string>(memoIds);
      return links.filter((link) => wanted.has(link.memoId));
    },
  };

  const memoRepository: KnowledgeReadContext["memoRepository"] = {
    findByIdIncludingTrashed: (id) => {
      record(calls, "memoFindByIdIncludingTrashed");
      const found = memos.find((item) => item.id === id);
      return found === undefined
        ? null
        : {
            entity: found,
            expectedVersion: found.version as number as ExpectedVersion<Memo>,
          };
    },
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

describe("what the read composition can reach", () => {
  // The directive below is the whole assertion. Nothing else here would
  // fail if `KnowledgeReadContext` started exposing the whole-entity list
  // read again: the fakes would still satisfy it and every count would
  // still be 1. Add `listActiveByTopic` to the `Pick` in
  // `knowledgeReads.ts` and the directive suppresses nothing, which is
  // TS2578 and a failing type check. Written against the context a read
  // actually takes, so a deliberate cast still gets through — this is the
  // type boundary only.
  it("cannot reach the whole-entity list read", () => {
    const reach = (ctx: KnowledgeReadContext) =>
      // @ts-expect-error the read composition must not reach a whole-entity list read
      ctx.documentRepository.listActiveByTopic;
    void reach;
  });
});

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

  // Ten topics, one document read — a loop would make it ten and change
  // nothing about the result.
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
    expect(calls.listActiveSummariesByTopics).toBe(1);
    expect(calls.listActiveSummariesByTopic).toBeUndefined();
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

  // A soft-deleted memo keeps its place and says so; a hard-deleted one
  // has no row and never appears.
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
    expect(calls.listActiveSummariesByTopic).toBe(1);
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

describe("readTopicName", () => {
  it("answers the name of the topic it was asked for", () => {
    const { ctx, calls } = stubContext({
      topics: [liveTopic("topic-1", "あ"), liveTopic("topic-2", "い")],
    });

    const view = readTopicName(ctx, TopicId.create("topic-2"));

    expect(view).toEqual({ topicId: "topic-2", name: "い" });
    // The projection read and nothing else: neither the whole-entity
    // lookup nor any read of what is under the topic.
    expect(calls.listTopicSummariesByIds).toBe(1);
    expect(calls.findById).toBeUndefined();
    expect(calls.listActiveSummariesByTopic).toBeUndefined();
  });

  // Absent, in the trash and somebody else's fold into this one answer;
  // the store's live-only predicate is what makes them indistinguishable
  // here.
  it("raises NotFoundError when the read comes back empty", () => {
    const { ctx } = stubContext({ topics: [liveTopic("topic-1", "あ")] });
    let raised: unknown = null;
    try {
      readTopicName(ctx, TopicId.create("topic-2"));
    } catch (error) {
      raised = error;
    }
    expect(isNotFoundError(raised)).toBe(true);
  });
});

describe("readDocumentSourceMemos", () => {
  // Five sources, one memo read — a loop returns the same memos and would
  // pass every assertion but this one.
  it("reads the memos once however many sources there are", () => {
    const memoIds = Array.from({ length: 5 }, (_, index) => `memo-${index}`);
    const { ctx, calls } = stubContext({
      documents: [activeDocument("doc-1", "topic-1")],
      links: memoIds.map((memoId) => sourceLink("doc-1", memoId)),
      memos: memoIds.map((memoId) => memo(memoId, `本文 ${memoId}`, "active")),
    });

    const view = readDocumentSourceMemos(ctx, DocumentId.create("doc-1"));
    expect(view.sourceMemos).toHaveLength(5);
    expect(calls.listByIdsIncludingTrashed).toBe(1);
    expect(calls.listSourceLinksByDocument).toBe(1);
  });

  // A soft-deleted memo keeps its place and says so; a hard-deleted one
  // has no row and never appears.
  it("marks a trashed source and drops one that is not there", () => {
    const { ctx } = stubContext({
      documents: [activeDocument("doc-1", "topic-1")],
      links: [
        sourceLink("doc-1", "memo-gone"),
        sourceLink("doc-1", "memo-2"),
        sourceLink("doc-1", "memo-1"),
      ],
      memos: [
        memo("memo-1", "生きている", "active", new Date(NOW.getTime() + 1000)),
        memo("memo-2", "捨てた", "trashed"),
      ],
    });

    expect(
      readDocumentSourceMemos(ctx, DocumentId.create("doc-1")).sourceMemos.map(
        (source) => [source.memoId, source.deleted],
      ),
    ).toEqual([
      ["memo-1", false],
      ["memo-2", true],
    ]);
  });

  // The links arrive in whatever order the rows did and the bulk read
  // declares its own order to be outside its contract, so the input of the
  // two below is deliberately reversed: without the sort the answer keeps
  // the order it was handed.
  it("orders the sources newest first", () => {
    const { ctx } = stubContext({
      documents: [activeDocument("doc-1", "topic-1")],
      links: [sourceLink("doc-1", "memo-old"), sourceLink("doc-1", "memo-new")],
      memos: [
        memo("memo-old", "古い", "active", new Date("2026-07-01T00:00:00Z")),
        memo("memo-new", "新しい", "active", new Date("2026-07-09T00:00:00Z")),
      ],
    });

    expect(
      readDocumentSourceMemos(ctx, DocumentId.create("doc-1")).sourceMemos.map(
        (source) => source.memoId,
      ),
    ).toEqual(["memo-new", "memo-old"]);
  });

  it("orders sources posted at the same instant by their id", () => {
    const sameInstant = new Date("2026-07-09T00:00:00Z");
    const { ctx } = stubContext({
      documents: [activeDocument("doc-1", "topic-1")],
      links: [sourceLink("doc-1", "memo-b"), sourceLink("doc-1", "memo-a")],
      memos: [
        memo("memo-b", "後", "active", sameInstant),
        memo("memo-a", "先", "active", sameInstant),
      ],
    });

    expect(
      readDocumentSourceMemos(ctx, DocumentId.create("doc-1")).sourceMemos.map(
        (source) => source.memoId,
      ),
    ).toEqual(["memo-a", "memo-b"]);
  });

  // The document's own state is read including the trash, so a document in
  // the bin still answers with its sources instead of reading as absent.
  it("answers for a document that is in the trash", () => {
    const { ctx } = stubContext({
      trashed: [trashedDocument("doc-1", "topic-1")],
      links: [sourceLink("doc-1", "memo-1")],
      memos: [memo("memo-1", "本文", "active")],
    });

    expect(
      readDocumentSourceMemos(ctx, DocumentId.create("doc-1")).sourceMemos.map(
        (source) => source.memoId,
      ),
    ).toEqual(["memo-1"]);
  });

  it("raises NotFoundError for a document that is not there (TC-listDocumentSourceMemos-009)", () => {
    const { ctx } = stubContext({});
    let raised: unknown = null;
    try {
      readDocumentSourceMemos(ctx, DocumentId.create("doc-gone"));
    } catch (error) {
      raised = error;
    }
    expect(isNotFoundError(raised)).toBe(true);
  });
});

describe("readDocumentsReferencingMemo", () => {
  it("reads the documents once however many references there are", () => {
    const documentIds = Array.from({ length: 5 }, (_, index) => `doc-${index}`);
    const { ctx, calls } = stubContext({
      documents: documentIds.map((id) => activeDocument(id, "topic-1")),
      links: documentIds.map((id) => sourceLink(id, "memo-1")),
      memos: [memo("memo-1", "本文", "active")],
    });

    const view = readDocumentsReferencingMemo(ctx, MemoId.create("memo-1"));
    expect(view.documents).toHaveLength(5);
    expect(calls.listDocumentsByIdsIncludingTrashed).toBe(1);
    expect(calls.listSourceLinksByMemo).toBe(1);
  });

  it("marks a trashed reference and drops one that is not there", () => {
    const { ctx } = stubContext({
      documents: [activeDocument("doc-1", "topic-1")],
      trashed: [trashedDocument("doc-2", "topic-1")],
      links: [
        sourceLink("doc-gone", "memo-1"),
        sourceLink("doc-2", "memo-1"),
        sourceLink("doc-1", "memo-1"),
      ],
      memos: [memo("memo-1", "本文", "active")],
    });

    expect(
      readDocumentsReferencingMemo(ctx, MemoId.create("memo-1")).documents.map(
        (document) => [document.documentId, document.deleted],
      ),
    ).toEqual([
      ["doc-1", false],
      ["doc-2", true],
    ]);
  });

  // Nothing here mirrors a timeline, so the id is the whole of the order —
  // and the input is deliberately reversed, since without the sort the
  // answer keeps the order the links arrived in.
  it("orders the referencing documents by their id", () => {
    const { ctx } = stubContext({
      documents: [
        activeDocument("doc-b", "topic-1"),
        activeDocument("doc-a", "topic-1"),
      ],
      links: [sourceLink("doc-b", "memo-1"), sourceLink("doc-a", "memo-1")],
      memos: [memo("memo-1", "本文", "active")],
    });

    expect(
      readDocumentsReferencingMemo(ctx, MemoId.create("memo-1")).documents.map(
        (document) => document.documentId,
      ),
    ).toEqual(["doc-a", "doc-b"]);
  });

  // The memo's own state is read including the trash.
  it("answers for a memo that is in the trash", () => {
    const { ctx } = stubContext({
      documents: [activeDocument("doc-1", "topic-1")],
      links: [sourceLink("doc-1", "memo-1")],
      memos: [memo("memo-1", "本文", "trashed")],
    });

    expect(
      readDocumentsReferencingMemo(ctx, MemoId.create("memo-1")).documents.map(
        (document) => document.documentId,
      ),
    ).toEqual(["doc-1"]);
  });

  it("raises NotFoundError for a memo that is not there (TC-listDocumentsReferencingMemo-007)", () => {
    const { ctx } = stubContext({});
    let raised: unknown = null;
    try {
      readDocumentsReferencingMemo(ctx, MemoId.create("memo-gone"));
    } catch (error) {
      raised = error;
    }
    expect(isNotFoundError(raised)).toBe(true);
  });
});

describe("readSourceDocumentsByMemo", () => {
  // A page of ten memos costs two reads, not twenty: the reverse lookup
  // and the documents behind it.
  it("resolves a whole page in two reads", () => {
    const memoIds = Array.from({ length: 10 }, (_, index) => `memo-${index}`);
    const { ctx, calls } = stubContext({
      documents: [activeDocument("doc-1", "topic-1")],
      links: memoIds.map((memoId) => sourceLink("doc-1", memoId)),
    });

    const byMemo = readSourceDocumentsByMemo(
      ctx,
      memoIds.map((memoId) => MemoId.create(memoId)),
    );
    expect(byMemo.size).toBe(10);
    expect(calls.listSourceLinksByMemos).toBe(1);
    expect(calls.listDocumentsByIdsIncludingTrashed).toBe(1);
    expect(calls.listSourceLinksByMemo).toBeUndefined();
  });

  // A soft-deleted document stays in the trail and says so; a hard-deleted
  // one leaves no trace at all.
  it("keeps a trashed document and drops one that is not there", () => {
    const { ctx } = stubContext({
      documents: [activeDocument("doc-1", "topic-1")],
      trashed: [trashedDocument("doc-2", "topic-1")],
      links: [
        sourceLink("doc-gone", "memo-1"),
        sourceLink("doc-2", "memo-1"),
        sourceLink("doc-1", "memo-1"),
      ],
    });

    expect(
      readSourceDocumentsByMemo(ctx, [MemoId.create("memo-1")]).get("memo-1"),
    ).toEqual([
      { documentId: "doc-1", title: "題 doc-1", isTrashed: false },
      { documentId: "doc-2", title: "題 doc-2", isTrashed: true },
    ]);
  });

  // Each memo's own bucket is ordered by the document id, and the input is
  // deliberately reversed: without the sort the trail keeps the order the
  // links arrived in.
  it("orders each memo's trail by document id", () => {
    const { ctx } = stubContext({
      documents: [
        activeDocument("doc-b", "topic-1"),
        activeDocument("doc-a", "topic-1"),
      ],
      links: [sourceLink("doc-b", "memo-1"), sourceLink("doc-a", "memo-1")],
    });

    expect(
      readSourceDocumentsByMemo(ctx, [MemoId.create("memo-1")])
        .get("memo-1")
        ?.map((document) => document.documentId),
    ).toEqual(["doc-a", "doc-b"]);
  });

  it("asks nothing at all for an empty page", () => {
    const { ctx, calls } = stubContext({});
    expect(readSourceDocumentsByMemo(ctx, []).size).toBe(0);
    expect(calls.listSourceLinksByMemos).toBeUndefined();
  });
});

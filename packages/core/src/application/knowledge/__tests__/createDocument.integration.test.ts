import { runInDurableObject } from "cloudflare:test";
import { codePointLength } from "@repo/core/domain/common/text";
import { isBusinessRuleError } from "@repo/core/domain/error";
import {
  Actor,
  AiClientConnectionId,
  ClientName,
  UserId,
} from "@repo/core/domain/identity/valueObject";
import { Topic } from "@repo/core/domain/knowledge/entity";
import { KnowledgeErrorCode } from "@repo/core/domain/knowledge/errorCode";
import { TopicId } from "@repo/core/domain/knowledge/valueObject";
import { describe, expect, it } from "vitest";
import { createTopicRepository } from "../../../adapters/cloudflare/stores/topicRepository";
import { isConflictError, isNotFoundError, isSystemError } from "../../errors";
import { postMemo } from "../../memo/postMemo";
import { createDocument } from "../createDocument";
import { createTopic } from "../createTopic";
import { updateTopic } from "../updateTopic";
import {
  capture,
  countRowsOf,
  documentRowOf,
  hideTable,
  inUserDataStorage,
  revisionRowsOf,
  searchHits,
  seedMemo,
  sourceIdsOf,
  sourceMemoIdsOf,
  topicRowOf,
  trashMemo,
  trashTopic,
  userDataStub,
  withAccount,
} from "./helpers";

const BODY = "トップは制作の姿勢を見せる";

function userActor(userId: string): Actor {
  return Actor.user(UserId.create(userId));
}

function aiActor(userId: string): Actor {
  return Actor.aiClient(
    UserId.create(userId),
    AiClientConnectionId.create("conn-1"),
    ClientName.create("Claude"),
  );
}

/** An account with one active topic, ready to be written under. */
async function withTopic() {
  const { container, userId } = await withAccount();
  const topic = await createTopic({
    container,
    input: { userId, name: "ブランド刷新" },
  });
  return { container, userId, topicId: topic.id };
}

/** The body the search projection holds for one entry, normalised. */
async function searchEntryBodyOf(userId: string, id: string): Promise<string> {
  return inUserDataStorage(
    userId,
    (storage) =>
      storage.sql
        .exec<{ body: string }>(
          "SELECT body FROM search_entries WHERE id = ?",
          id,
        )
        .toArray()[0]?.body ?? "",
  );
}

/**
 * Dates a topic's row back.
 *
 * The clock is the system one, so the topic's own creation and the
 * creation of a document under it can share a millisecond; without a gap,
 * a stamp the touch wrote is indistinguishable from the one it replaced.
 */
async function backdateTopic(userId: string, topicId: string): Promise<void> {
  await inUserDataStorage(userId, (storage) => {
    storage.sql.exec(
      "UPDATE topics SET updated_at = updated_at - 60000 WHERE id = ?",
      topicId,
    );
  });
}

/** Posts a memo through its own usecase, so its search entry is real. */
async function postSourceMemo(
  container: Awaited<ReturnType<typeof withAccount>>["container"],
  userId: string,
  body: string,
): Promise<string> {
  const { memo } = await postMemo({
    container,
    input: { body, actor: Actor.user(UserId.create(userId)) },
  });
  return memo.id;
}

describe("createDocument", () => {
  // TC-createDocument-001.
  it("writes the document, its first revision and its links in one go", async () => {
    const { container, userId, topicId } = await withTopic();
    const first = await postSourceMemo(
      container,
      userId,
      "ワイヤーフレームの構成",
    );
    const second = await postSourceMemo(container, userId, "事例ページの方針");

    const created = await createDocument({
      container,
      input: {
        userId,
        actor: userActor(userId),
        topicId,
        title: "サイト構成の方針",
        body: BODY,
        sourceMemoIds: [first, second],
        changeReason: "初稿",
      },
    });

    expect(created.topicId).toBe(topicId);
    expect(created.title).toBe("サイト構成の方針");
    expect(created.body).toBe(BODY);
    expect(created.latestRevision).toBe(1);
    expect(created.version).toBe(0);
    expect([...created.sourceMemoIds].sort()).toEqual([first, second].sort());
    expect(created.updatedAt).toEqual(created.createdAt);

    expect(await documentRowOf(userId, created.id)).toEqual(
      expect.objectContaining({
        topic_id: topicId,
        title: "サイト構成の方針",
        body: BODY,
        latest_revision_number: 1,
        status: "active",
        version: 0,
      }),
    );
    expect(await revisionRowsOf(userId, created.id)).toEqual([
      {
        revision_number: 1,
        title: "サイト構成の方針",
        body: BODY,
        actor_type: "user",
        actor_client_name: null,
        change_reason: "初稿",
      },
    ]);
    expect(await sourceMemoIdsOf(userId, created.id)).toEqual(
      [first, second].sort(),
    );
  });

  // AC-7 / TC-createDocument-001's index half. Written in the same
  // `transactionSync` as the rows, and invisible to anything but a search:
  // a document indexed nowhere raises nothing and is simply never found.
  it("indexes the document and names it on each source memo's entry", async () => {
    const { container, userId, topicId } = await withTopic();
    const memoId = await postSourceMemo(
      container,
      userId,
      "ワイヤーフレームの構成",
    );

    const created = await createDocument({
      container,
      input: {
        userId,
        actor: userActor(userId),
        topicId,
        title: "サイト構成の方針",
        body: BODY,
        sourceMemoIds: [memoId],
      },
    });

    expect(await searchHits(userId, BODY)).toEqual([created.id]);
    expect(await searchHits(userId, "サイト構成の方針")).toEqual([created.id]);
    expect(await sourceIdsOf(userId, created.id)).toEqual([memoId]);
    expect(await sourceIdsOf(userId, memoId)).toEqual([created.id]);
    // The memo goes on being found by its own words: the fan-out remakes
    // its entry rather than replacing what it stood for.
    expect(await searchHits(userId, "ワイヤーフレームの構成")).toEqual([
      memoId,
    ]);
  });

  // TC-createDocument-002.
  it("creates a document that cites nothing", async () => {
    const { container, userId, topicId } = await withTopic();

    const created = await createDocument({
      container,
      input: {
        userId,
        actor: userActor(userId),
        topicId,
        title: "覚書",
        body: BODY,
        sourceMemoIds: [],
      },
    });

    expect(created.sourceMemoIds).toEqual([]);
    expect(await countRowsOf(userId, "source_links")).toBe(0);
  });

  // TC-createDocument-003 / 004. The default lives in the usecase, not in
  // `ChangeReason`, and it is substituted whoever asked — the AI row is
  // there because `spec/usecases/knowledge.md#createDocument` calls the
  // substitution 人間 UI / AI 共通, and only `editDocumentByAi` demands one.
  it.each<
    [string, (userId: string) => Actor, { changeReason?: string }, string]
  >([
    ["omitted", userActor, {}, "user"],
    ["whitespace only", userActor, { changeReason: "   " }, "user"],
    ["omitted by an AI client", aiActor, {}, "ai_client"],
  ])(
    "records「作成」when the reason is %s",
    async (_label, actorOf, reason, actorType) => {
      const { container, userId, topicId } = await withTopic();

      const created = await createDocument({
        container,
        input: {
          userId,
          actor: actorOf(userId),
          topicId,
          title: "覚書",
          body: BODY,
          sourceMemoIds: [],
          ...reason,
        },
      });

      expect(await revisionRowsOf(userId, created.id)).toEqual([
        expect.objectContaining({
          actor_type: actorType,
          change_reason: "作成",
        }),
      ]);
    },
  );

  // TC-createDocument-005.
  it("collapses a memo cited twice into one link", async () => {
    const { container, userId, topicId } = await withTopic();
    const memoId = await postSourceMemo(container, userId, "一度きりの引用");

    const created = await createDocument({
      container,
      input: {
        userId,
        actor: userActor(userId),
        topicId,
        title: "覚書",
        body: BODY,
        sourceMemoIds: [memoId, memoId],
      },
    });

    expect(created.sourceMemoIds).toEqual([memoId]);
    expect(await sourceMemoIdsOf(userId, created.id)).toEqual([memoId]);
  });

  // TC-createDocument-006. Archiving is not deletion: `findById` answers
  // for live topics, archived among them.
  it("writes under an archived topic", async () => {
    const { container, userId, topicId } = await withTopic();
    await updateTopic({
      container,
      input: { userId, topicId, archived: true },
    });

    const created = await createDocument({
      container,
      input: {
        userId,
        actor: userActor(userId),
        topicId,
        title: "覚書",
        body: BODY,
        sourceMemoIds: [],
      },
    });

    expect(created.id).toEqual(expect.any(String));
    expect((await topicRowOf(userId, topicId))?.status).toBe("archived");
  });

  // TC-createDocument-008. The character is U+20BB7, four bytes in UTF-8 —
  // the worst case the maximum was worked back from. What this confirms is
  // that the domain accepts a body at the ceiling in that encoding and that
  // the writes into `documents`, `document_revisions` and `search_entries`
  // complete in the one transaction, the ~1.6 MB body reaching SQLite as a
  // single bind value in a single statement. **It is not a net under the
  // byte arithmetic**: the development runtime does not enforce the
  // documented 2 MB per row — `SQLITE_TOOBIG` appears only at ≈2.2 MB — so
  // no assertion here can fail on a row-size overrun. The three rows the
  // one transaction writes are all checked, because the body is copied into
  // every one of them.
  it("accepts a body of exactly 400,000 four-byte code points", async () => {
    const { container, userId, topicId } = await withTopic();
    const body = "𠮷".repeat(400_000);

    const created = await createDocument({
      container,
      input: {
        userId,
        actor: userActor(userId),
        topicId,
        title: "長文",
        body,
        sourceMemoIds: [],
      },
    });

    // `.length` counts UTF-16 code units and would read 800,000 here; the
    // bound is code points.
    expect(
      codePointLength((await documentRowOf(userId, created.id))?.body ?? ""),
    ).toBe(400_000);
    expect(
      codePointLength(
        (await revisionRowsOf(userId, created.id))[0]?.body ?? "",
      ),
    ).toBe(400_000);
    // `𠮷` does not expand under NFKC, so the projection row happens to fit
    // at this length. That is a property of this input, not a guarantee
    // about `search_entries`: its body is stored normalised, and a code
    // point that expands under NFKC puts that row past the row cap while
    // the two above stay inside it (Issue #107).
    expect(codePointLength(await searchEntryBodyOf(userId, created.id))).toBe(
      400_000,
    );
  });

  // TC-createDocument-007 / 011 / 013 — the accepted edges.
  it.each([
    ["an empty body", { title: "覚書", body: "" }],
    ["a 200-character title", { title: "あ".repeat(200), body: BODY }],
    [
      "a 200-character change reason",
      { title: "覚書", body: BODY, changeReason: "あ".repeat(200) },
    ],
  ])("accepts %s", async (_label, fields) => {
    const { container, userId, topicId } = await withTopic();

    const created = await createDocument({
      container,
      input: {
        userId,
        actor: userActor(userId),
        topicId,
        sourceMemoIds: [],
        ...fields,
      },
    });

    expect(await documentRowOf(userId, created.id)).toBeDefined();
    expect(created.body).toBe(fields.body);
  });

  // TC-createDocument-009 / 010 / 012 — the refused edges. Every one of
  // them rolls the whole transaction back, so the topic is not touched
  // either.
  it.each([
    [
      "a 400,001-character body",
      { title: "覚書", body: "あ".repeat(400_001) },
      KnowledgeErrorCode.DocumentBodyTooLong,
    ],
    [
      "an empty title",
      { title: "", body: BODY },
      KnowledgeErrorCode.EmptyDocumentTitle,
    ],
    [
      "a whitespace-only title",
      { title: "   ", body: BODY },
      KnowledgeErrorCode.EmptyDocumentTitle,
    ],
    [
      "a multiline title",
      { title: "サイト\n構成", body: BODY },
      KnowledgeErrorCode.DocumentTitleMultiline,
    ],
    [
      "a 201-character title",
      { title: "あ".repeat(201), body: BODY },
      KnowledgeErrorCode.DocumentTitleTooLong,
    ],
    [
      "a multiline change reason",
      { title: "覚書", body: BODY, changeReason: "初稿\n二稿" },
      KnowledgeErrorCode.ChangeReasonMultiline,
    ],
    [
      "a 201-character change reason",
      { title: "覚書", body: BODY, changeReason: "あ".repeat(201) },
      KnowledgeErrorCode.ChangeReasonTooLong,
    ],
  ])("refuses %s and writes nothing", async (_label, fields, code) => {
    const { container, userId, topicId } = await withTopic();
    const before = (await topicRowOf(userId, topicId))?.version;

    const raised = await capture(() =>
      createDocument({
        container,
        input: {
          userId,
          actor: userActor(userId),
          topicId,
          sourceMemoIds: [],
          ...fields,
        },
      }),
    );

    expect(isBusinessRuleError(raised)).toBe(true);
    if (!isBusinessRuleError(raised)) throw new Error("unreachable");
    expect(raised.code).toBe(code);
    expect(await countRowsOf(userId, "documents")).toBe(0);
    expect(await countRowsOf(userId, "document_revisions")).toBe(0);
    expect((await topicRowOf(userId, topicId))?.version).toBe(before);
  });

  // TC-createDocument-014 / 015 / 016. The three are one answer on
  // purpose: a caller must not be able to tell "not there" from "in the
  // trash" from "somebody else's".
  it("refuses a topic that is not there", async () => {
    const { container, userId } = await withTopic();

    const raised = await capture(() =>
      createDocument({
        container,
        input: {
          userId,
          actor: userActor(userId),
          topicId: "topic-gone",
          title: "覚書",
          body: BODY,
          sourceMemoIds: [],
        },
      }),
    );

    expect(isNotFoundError(raised)).toBe(true);
    expect(await countRowsOf(userId, "documents")).toBe(0);
  });

  it("refuses a topic that is in the trash", async () => {
    const { container, userId, topicId } = await withTopic();
    await trashTopic(userId, topicId);

    const raised = await capture(() =>
      createDocument({
        container,
        input: {
          userId,
          actor: userActor(userId),
          topicId,
          title: "覚書",
          body: BODY,
          sourceMemoIds: [],
        },
      }),
    );

    expect(isNotFoundError(raised)).toBe(true);
    expect(await countRowsOf(userId, "documents")).toBe(0);
  });

  // Tenant isolation is structural: the other user's topic is in another
  // Durable Object, which no code path here can reach, so it reads as
  // absent without a `userId` predicate anywhere.
  it("refuses a topic that belongs to somebody else", async () => {
    const stranger = await withTopic();
    const { container, userId } = await withTopic();

    const raised = await capture(() =>
      createDocument({
        container,
        input: {
          userId,
          actor: userActor(userId),
          topicId: stranger.topicId,
          title: "覚書",
          body: BODY,
          sourceMemoIds: [],
        },
      }),
    );

    expect(isNotFoundError(raised)).toBe(true);
    expect(await countRowsOf(userId, "documents")).toBe(0);
  });

  // TC-createDocument-017 / 018 / 019. One bad citation fails the whole
  // creation — a half-cited document is not a state this may produce — and
  // the three causes answer alike so the trash stays invisible.
  it.each([
    ["absent", async () => "memo-gone"],
    [
      "in the trash",
      async (userId: string) => {
        await seedMemo(userId, { id: "memo-trashed" });
        await trashMemo(userId, "memo-trashed");
        return "memo-trashed";
      },
    ],
  ])(
    "refuses a citation that is %s and writes nothing",
    async (_label, prepare) => {
      const { container, userId, topicId } = await withTopic();
      const good = await postSourceMemo(container, userId, "生きているメモ");
      const bad = await prepare(userId);
      const before = (await topicRowOf(userId, topicId))?.version;

      const raised = await capture(() =>
        createDocument({
          container,
          input: {
            userId,
            actor: userActor(userId),
            topicId,
            title: "覚書",
            body: BODY,
            sourceMemoIds: [good, bad],
          },
        }),
      );

      expect(isNotFoundError(raised)).toBe(true);
      expect(await countRowsOf(userId, "documents")).toBe(0);
      expect(await countRowsOf(userId, "source_links")).toBe(0);
      expect((await topicRowOf(userId, topicId))?.version).toBe(before);
    },
  );

  it("refuses a citation that belongs to somebody else", async () => {
    const stranger = await withTopic();
    const strangerMemo = await postSourceMemo(
      stranger.container,
      stranger.userId,
      "他人のメモ",
    );
    const { container, userId, topicId } = await withTopic();

    const raised = await capture(() =>
      createDocument({
        container,
        input: {
          userId,
          actor: userActor(userId),
          topicId,
          title: "覚書",
          body: BODY,
          sourceMemoIds: [strangerMemo],
        },
      }),
    );

    expect(isNotFoundError(raised)).toBe(true);
    expect(await countRowsOf(userId, "documents")).toBe(0);
  });

  // TC-createDocument-020. A blank id is a broken value and not a missing
  // row, so it is a `BusinessRuleError` rather than a `NotFoundError`.
  it("refuses a blank memo id as a value violation", async () => {
    const { container, userId, topicId } = await withTopic();

    const raised = await capture(() =>
      createDocument({
        container,
        input: {
          userId,
          actor: userActor(userId),
          topicId,
          title: "覚書",
          body: BODY,
          sourceMemoIds: [""],
        },
      }),
    );

    expect(isBusinessRuleError(raised)).toBe(true);
    expect(await countRowsOf(userId, "documents")).toBe(0);
  });

  // TC-createDocument-023 / AC-8. The touch is invisible in the document it
  // wrote: only the topic's own row shows it happened. `updated_at` travels
  // with the `version` and carries the instant the document was written — a
  // topic that gained a document is a topic that was updated — so
  // "unchanged" means the content: name, description and status.
  it("advances the topic's version, restamps it, and leaves its content alone", async () => {
    const { container, userId, topicId } = await withTopic();
    await backdateTopic(userId, topicId);
    const before = await topicRowOf(userId, topicId);

    const created = await createDocument({
      container,
      input: {
        userId,
        actor: userActor(userId),
        topicId,
        title: "覚書",
        body: BODY,
        sourceMemoIds: [],
      },
    });

    const after = await topicRowOf(userId, topicId);
    expect(after?.version).toBe((before?.version ?? 0) + 1);
    expect(after?.updated_at).toBe(created.updatedAt.getTime());
    expect(after?.name).toBe(before?.name);
    expect(after?.description).toBe(before?.description ?? null);
    expect(after?.status).toBe(before?.status);
  });

  // TC-createDocument-021 / AC-8. The version the touch spends is what
  // invalidates a token held across a transaction boundary. Only a direct
  // `TopicRepository` call can hold one: every usecase reads and writes the
  // topic inside one `transactionSync`, so the repository is driven
  // directly here rather than through a usecase that cannot express it.
  it("spends the topic's version, so a writer holding the older token loses", async () => {
    const { container, userId, topicId } = await withTopic();
    const stale = await inTopicRepository(userId, (repository) => {
      const found = repository.findById(TopicId.create(topicId));
      if (found === null) throw new Error("expected the topic");
      return found;
    });

    await createDocument({
      container,
      input: {
        userId,
        actor: userActor(userId),
        topicId,
        title: "覚書",
        body: BODY,
        sourceMemoIds: [],
      },
    });

    const raised = await inTopicRepository(userId, (repository) => {
      try {
        repository.save(
          Topic.touch(stale.entity, new Date()),
          stale.expectedVersion,
        );
      } catch (error) {
        return error;
      }
      return null;
    });
    expect(isConflictError(raised)).toBe(true);
    if (!isConflictError(raised)) throw new Error("unreachable");
    expect(raised.code).toBe("OPTIMISTIC_LOCK_FAILURE");
  });

  // TC-createDocument-022 / AC-8. What excludes the race is the
  // serialisation, not the token the touch spends: the unit of work is one
  // `transactionSync`, so a creation and an update of the same topic run
  // one after the other, and whichever goes second reads the version the
  // first advanced and stacks onto it. Neither conflicts, in either order.
  it("serialises with updateTopic and stacks the topic's version", async () => {
    const { container, userId, topicId } = await withTopic();
    const before = (await topicRowOf(userId, topicId))?.version;

    const created = await createDocument({
      container,
      input: {
        userId,
        actor: userActor(userId),
        topicId,
        title: "覚書",
        body: BODY,
        sourceMemoIds: [],
      },
    });
    const renamed = await updateTopic({
      container,
      input: { userId, topicId, name: "刷新の記録" },
    });

    expect(before).toBe(0);
    expect(renamed.version).toBe(2);
    expect(renamed.name).toBe("刷新の記録");
    expect(await topicRowOf(userId, topicId)).toEqual(
      expect.objectContaining({ name: "刷新の記録", version: 2 }),
    );
    expect(await documentRowOf(userId, created.id)).toEqual(
      expect.objectContaining({ topic_id: topicId, status: "active" }),
    );

    // The other order: the creation is the one that goes second now, and
    // it touches the version the rename left behind rather than the one it
    // would have read before it.
    const after = await createDocument({
      container,
      input: {
        userId,
        actor: userActor(userId),
        topicId,
        title: "二通目",
        body: BODY,
        sourceMemoIds: [],
      },
    });

    expect(await topicRowOf(userId, topicId)).toEqual(
      expect.objectContaining({ name: "刷新の記録", version: 3 }),
    );
    expect(await documentRowOf(userId, after.id)).toEqual(
      expect.objectContaining({ topic_id: topicId, status: "active" }),
    );
  });

  // TC-createDocument-022 / AC-8. The same pair dispatched at once rather
  // than one after the other. The type rejects an `await` inside a unit of
  // work, but not a writer that reads in one unit of work and saves in
  // another carrying the version it read; only overlapping calls tell that
  // shape apart from serialisation. Which of the two lands first is not
  // decided here, so nothing asserted below depends on it.
  it("stacks the topic's version when both are dispatched at once", async () => {
    const { container, userId, topicId } = await withTopic();

    const [created, renamed] = await Promise.all([
      createDocument({
        container,
        input: {
          userId,
          actor: userActor(userId),
          topicId,
          title: "覚書",
          body: BODY,
          sourceMemoIds: [],
        },
      }),
      updateTopic({
        container,
        input: { userId, topicId, name: "刷新の記録" },
      }),
    ]);

    expect(created.version).toBe(0);
    expect(renamed.name).toBe("刷新の記録");
    expect(await topicRowOf(userId, topicId)).toEqual(
      expect.objectContaining({ name: "刷新の記録", version: 2 }),
    );
    expect(await documentRowOf(userId, created.id)).toEqual(
      expect.objectContaining({ topic_id: topicId, status: "active" }),
    );
  });

  // TC-createDocument-024. The AI path reaches the same entry and produces
  // the same shapes; the one thing that differs is the author the revision
  // names, which is why the roster of clients is worth recording at all.
  it("records an AI client as the author when one asked", async () => {
    const { container, userId, topicId } = await withTopic();

    const created = await createDocument({
      container,
      input: {
        userId,
        actor: aiActor(userId),
        topicId,
        title: "AI が書いた覚書",
        body: BODY,
        sourceMemoIds: [],
        changeReason: "初稿",
      },
    });

    expect(await revisionRowsOf(userId, created.id)).toEqual([
      expect.objectContaining({
        actor_type: "ai_client",
        actor_client_name: "Claude",
        change_reason: "初稿",
      }),
    ]);
    expect(created.version).toBe(0);
  });

  // TC-createDocument-025. The links are written last, so a failure there
  // has to unwind the document, the revision, the search entries and the
  // topic's touch — everything the callback did.
  it("rolls the whole unit of work back when the links cannot be written", async () => {
    const { container, userId, topicId } = await withTopic();
    const memoId = await postSourceMemo(container, userId, "引用元");
    const before = (await topicRowOf(userId, topicId))?.version;
    await hideTable(userId, "source_links");

    const raised = await capture(() =>
      createDocument({
        container,
        input: {
          userId,
          actor: userActor(userId),
          topicId,
          title: "覚書",
          body: BODY,
          sourceMemoIds: [memoId],
        },
      }),
    );

    expect(isSystemError(raised)).toBe(true);
    if (!isSystemError(raised)) throw new Error("unreachable");
    expect(raised.code).toBe("DATABASE_ERROR");
    expect(await countRowsOf(userId, "documents")).toBe(0);
    expect(await countRowsOf(userId, "document_revisions")).toBe(0);
    expect(await searchHits(userId, BODY)).toEqual([]);
    expect((await topicRowOf(userId, topicId))?.version).toBe(before);
  });
});

/** Runs a `TopicRepository` call inside the user's own Durable Object. */
async function inTopicRepository<R>(
  userId: string,
  fn: (repository: ReturnType<typeof createTopicRepository>) => R,
): Promise<R> {
  return runInDurableObject(userDataStub(userId), (_instance, state) =>
    fn(createTopicRepository(state.storage.sql)),
  );
}

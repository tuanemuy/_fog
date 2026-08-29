import { isBusinessRuleError } from "@repo/core/domain/error";
import { KnowledgeErrorCode } from "@repo/core/domain/knowledge/errorCode";
import { describe, expect, it } from "vitest";
import { isNotFoundError, isSystemError } from "../../errors";
import { createTopic } from "../createTopic";
import { getTopic } from "../getTopic";
import { updateTopic } from "../updateTopic";
import {
  capture,
  hardDeleteMemo,
  hideTable,
  seedDocument,
  seedMemo,
  seedSourceLink,
  trashTopic,
  withAccount,
} from "./helpers";

async function withTopic() {
  const account = await withAccount();
  const { topic } = await createTopic({
    container: account.container,
    input: { userId: account.userId, name: "読書メモ", description: "説明" },
  });
  return { ...account, topicId: topic.id };
}

describe("getTopic", () => {
  // TC-getTopic-001.
  it("returns the topic, its documents and the memos they came from", async () => {
    const { container, userId, topicId } = await withTopic();
    await seedDocument(userId, { id: "doc-1", topicId, title: "文書1" });
    await seedDocument(userId, { id: "doc-2", topicId, title: "文書2" });
    await seedMemo(userId, { id: "memo-1", body: "一つ目のメモ" });
    await seedMemo(userId, { id: "memo-2", body: "二つ目のメモ" });
    await seedSourceLink(userId, "doc-1", "memo-1");
    await seedSourceLink(userId, "doc-2", "memo-2");

    const result = await getTopic({ container, input: { userId, topicId } });

    expect(result.topic).toEqual(
      expect.objectContaining({
        id: topicId,
        name: "読書メモ",
        description: "説明",
        status: "active",
        version: 0,
      }),
    );
    expect(result.documents.map((document) => document.title).sort()).toEqual([
      "文書1",
      "文書2",
    ]);
    expect(
      result.relatedMemos.map((memo) => [memo.memoId, memo.snippet]).sort(),
    ).toEqual([
      ["memo-1", "一つ目のメモ"],
      ["memo-2", "二つ目のメモ"],
    ]);
    expect(result.relatedMemos[0]?.postedAt).toBeInstanceOf(Date);
  });

  // TC-getTopic-002. A completed topic is live, so it reads normally.
  it("returns a completed topic", async () => {
    const { container, userId, topicId } = await withTopic();
    await updateTopic({
      container,
      input: { userId, topicId, archived: true },
    });

    const result = await getTopic({ container, input: { userId, topicId } });

    expect(result.topic.status).toBe("archived");
  });

  it("answers with empty lists for a topic that holds nothing (TC-getTopic-003)", async () => {
    const { container, userId, topicId } = await withTopic();

    const result = await getTopic({ container, input: { userId, topicId } });

    expect(result.documents).toEqual([]);
    expect(result.relatedMemos).toEqual([]);
  });

  it("answers with no related memos when nothing was cited (TC-getTopic-004)", async () => {
    const { container, userId, topicId } = await withTopic();
    await seedDocument(userId, { id: "doc-1", topicId });

    const result = await getTopic({ container, input: { userId, topicId } });

    expect(result.documents).toHaveLength(1);
    expect(result.relatedMemos).toEqual([]);
  });

  // TC-getTopic-005.
  it("shows a memo two documents share exactly once", async () => {
    const { container, userId, topicId } = await withTopic();
    await seedDocument(userId, { id: "doc-1", topicId });
    await seedDocument(userId, { id: "doc-2", topicId });
    await seedMemo(userId, { id: "memo-1" });
    await seedSourceLink(userId, "doc-1", "memo-1");
    await seedSourceLink(userId, "doc-2", "memo-1");

    const result = await getTopic({ container, input: { userId, topicId } });

    expect(result.relatedMemos.map((memo) => memo.memoId)).toEqual(["memo-1"]);
  });

  // TC-getTopic-006 / 007. A soft-deleted memo keeps its place and says
  // so; a hard-deleted one has no row and no link, and nothing stands in
  // for it (ADR-003).
  it("marks a trashed memo and drops one whose row is gone", async () => {
    const { container, userId, topicId } = await withTopic();
    await seedDocument(userId, { id: "doc-1", topicId });
    await seedMemo(userId, { id: "memo-1", body: "生きている" });
    await seedMemo(userId, { id: "memo-2", body: "捨てた", status: "trashed" });
    await seedSourceLink(userId, "doc-1", "memo-1");
    await seedSourceLink(userId, "doc-1", "memo-2");

    const result = await getTopic({ container, input: { userId, topicId } });

    expect(
      result.relatedMemos.map((memo) => [memo.memoId, memo.deleted]).sort(),
    ).toEqual([
      ["memo-1", false],
      ["memo-2", true],
    ]);
  });

  it("shows nothing at all for a memo that was hard-deleted", async () => {
    const { container, userId, topicId } = await withTopic();
    await seedDocument(userId, { id: "doc-1", topicId });
    await seedMemo(userId, { id: "memo-1", body: "残る" });
    await seedMemo(userId, { id: "memo-2", body: "消える" });
    await seedSourceLink(userId, "doc-1", "memo-1");
    await seedSourceLink(userId, "doc-1", "memo-2");
    await hardDeleteMemo(userId, "memo-2");

    const result = await getTopic({ container, input: { userId, topicId } });

    expect(result.relatedMemos.map((memo) => memo.memoId)).toEqual(["memo-1"]);
  });

  // TC-getTopic-009.
  it("leaves out a document in the trash", async () => {
    const { container, userId, topicId } = await withTopic();
    await seedDocument(userId, { id: "doc-1", topicId, title: "生きている" });
    await seedDocument(userId, {
      id: "doc-2",
      topicId,
      title: "捨てた",
      status: "trashed",
    });

    const result = await getTopic({ container, input: { userId, topicId } });

    expect(result.documents.map((document) => document.title)).toEqual([
      "生きている",
    ]);
  });

  // TC-getTopic-010 / 011 / 012. Three ways to be absent, one answer.
  it("raises NotFoundError for a topic that is not there", async () => {
    const { container, userId } = await withAccount();

    const raised = await capture(() =>
      getTopic({ container, input: { userId, topicId: "no-such-topic" } }),
    );

    expect(isNotFoundError(raised)).toBe(true);
  });

  it("raises NotFoundError for a topic in the trash", async () => {
    const { container, userId, topicId } = await withTopic();
    await trashTopic(userId, topicId);

    const raised = await capture(() =>
      getTopic({ container, input: { userId, topicId } }),
    );

    expect(isNotFoundError(raised)).toBe(true);
  });

  it("raises NotFoundError for another user's topic", async () => {
    const owner = await withTopic();
    const stranger = await withAccount();

    const raised = await capture(() =>
      getTopic({
        container: stranger.container,
        input: { userId: stranger.userId, topicId: owner.topicId },
      }),
    );

    expect(isNotFoundError(raised)).toBe(true);
  });

  it("refuses an empty topicId (TC-getTopic-013)", async () => {
    const { container, userId } = await withAccount();

    const raised = await capture(() =>
      getTopic({ container, input: { userId, topicId: "" } }),
    );

    expect(isBusinessRuleError(raised)).toBe(true);
    if (!isBusinessRuleError(raised)) throw new Error("unreachable");
    expect(raised.code).toBe(KnowledgeErrorCode.InvalidTopicId);
  });

  // TC-getTopic-014.
  it("translates a storage failure into SystemError(DatabaseError)", async () => {
    const { container, userId, topicId } = await withTopic();
    await seedDocument(userId, { id: "doc-1", topicId });
    await seedMemo(userId, { id: "memo-1" });
    await seedSourceLink(userId, "doc-1", "memo-1");
    // The memo read is the last of the four, so hiding this table is what
    // makes the failure `MemoRepository.listByIdsIncludingTrashed`'s.
    await hideTable(userId, "memos");

    const raised = await capture(() =>
      getTopic({ container, input: { userId, topicId } }),
    );

    expect(isSystemError(raised)).toBe(true);
    if (!isSystemError(raised)) throw new Error("unreachable");
    expect(raised.code).toBe("DATABASE_ERROR");
  });
});

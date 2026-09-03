import { isBusinessRuleError } from "@repo/core/domain/error";
import { KnowledgeErrorCode } from "@repo/core/domain/knowledge/errorCode";
import { describe, expect, it } from "vitest";
import { isNotFoundError } from "../../errors";
import { createTopic } from "../createTopic";
import { getTopicName } from "../getTopicName";
import { updateTopic } from "../updateTopic";
import { capture, trashTopic, withAccount } from "./helpers";

async function withTopic() {
  const account = await withAccount();
  const topic = await createTopic({
    container: account.container,
    input: { userId: account.userId, name: "読書メモ", description: "説明" },
  });
  return { ...account, topicId: topic.id };
}

describe("getTopicName", () => {
  it("returns the topic's id and name and nothing else", async () => {
    const { container, userId, topicId } = await withTopic();

    const result = await getTopicName({
      container,
      input: { userId, topicId },
    });

    expect(result).toEqual({ topicId, name: "読書メモ" });
  });

  // A completed topic is live, so it resolves the same way — the read is
  // live-only, not active-only.
  it("returns the name of a completed topic", async () => {
    const { container, userId, topicId } = await withTopic();
    await updateTopic({
      container,
      input: { userId, topicId, archived: true },
    });

    const result = await getTopicName({
      container,
      input: { userId, topicId },
    });

    expect(result.name).toBe("読書メモ");
  });

  // Three ways to be absent, one answer.
  it("raises NotFoundError for a topic that is not there", async () => {
    const { container, userId } = await withAccount();

    const raised = await capture(() =>
      getTopicName({ container, input: { userId, topicId: "no-such-topic" } }),
    );

    expect(isNotFoundError(raised)).toBe(true);
  });

  it("raises NotFoundError for a topic in the trash", async () => {
    const { container, userId, topicId } = await withTopic();
    await trashTopic(userId, topicId);

    const raised = await capture(() =>
      getTopicName({ container, input: { userId, topicId } }),
    );

    expect(isNotFoundError(raised)).toBe(true);
  });

  // The stranger's Durable Object holds no row of the owner's, so
  // reachability alone is what refuses this.
  it("raises NotFoundError for another user's topic", async () => {
    const owner = await withTopic();
    const stranger = await withAccount();

    const raised = await capture(() =>
      getTopicName({
        container: stranger.container,
        input: { userId: stranger.userId, topicId: owner.topicId },
      }),
    );

    expect(isNotFoundError(raised)).toBe(true);
  });

  it("refuses an empty topicId", async () => {
    const { container, userId } = await withAccount();

    const raised = await capture(() =>
      getTopicName({ container, input: { userId, topicId: "" } }),
    );

    expect(isBusinessRuleError(raised)).toBe(true);
    if (!isBusinessRuleError(raised)) throw new Error("unreachable");
    expect(raised.code).toBe(KnowledgeErrorCode.InvalidTopicId);
  });
});

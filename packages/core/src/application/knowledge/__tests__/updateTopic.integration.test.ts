import { isBusinessRuleError } from "@repo/core/domain/error";
import { KnowledgeErrorCode } from "@repo/core/domain/knowledge/errorCode";
import { describe, expect, it } from "vitest";
import { isNotFoundError, isSystemError } from "../../errors";
import { createTopic } from "../createTopic";
import { updateTopic } from "../updateTopic";
import {
  capture,
  countRowsOf,
  hideTable,
  topicRowOf,
  trashTopic,
  withAccount,
} from "./helpers";

async function withTopic(description: string | null = "本の要約置き場") {
  const account = await withAccount();
  const topic = await createTopic({
    container: account.container,
    input: { userId: account.userId, name: "読書メモ", description },
  });
  return { ...account, topicId: topic.id };
}

describe("updateTopic", () => {
  it("renames without touching the status (TC-updateTopic-001)", async () => {
    const { container, userId, topicId } = await withTopic();

    const topic = await updateTopic({
      container,
      input: { userId, topicId, name: "新しい名前" },
    });

    expect(topic.name).toBe("新しい名前");
    expect(topic.status).toBe("active");
    expect(topic.version).toBe(1);
    expect((await topicRowOf(userId, topicId))?.name).toBe("新しい名前");
  });

  // TC-updateTopic-001 / 002 / `spec/domains/knowledge.md#Topic`, whose
  // index column reads "なし" for `rename` and for `archive` alike.
  // Renaming is reflected in search results by the join, so there is
  // nothing to re-project.
  it("writes nothing to the search index", async () => {
    const { container, userId, topicId } = await withTopic();

    await updateTopic({
      container,
      input: { userId, topicId, name: "新しい名前" },
    });
    await updateTopic({
      container,
      input: { userId, topicId, archived: true },
    });

    expect(await countRowsOf(userId, "search_entries")).toBe(0);
    expect(await countRowsOf(userId, "search_fts")).toBe(0);
  });

  it("replaces the description (TC-updateTopic-002)", async () => {
    const { container, userId, topicId } = await withTopic();

    const topic = await updateTopic({
      container,
      input: { userId, topicId, description: "新しい説明" },
    });

    expect(topic.description).toBe("新しい説明");
    expect(topic.version).toBe(1);
  });

  // TC-updateTopic-003. Omitting and passing `null` are different
  // instructions, and collapsing them would make "clear it" unsayable.
  it("removes the description for an explicit null and leaves it when omitted", async () => {
    const { container, userId, topicId } = await withTopic();

    const renamed = await updateTopic({
      container,
      input: { userId, topicId, name: "別の名前" },
    });
    expect(renamed.description).toBe("本の要約置き場");

    const cleared = await updateTopic({
      container,
      input: { userId, topicId, description: null },
    });
    expect(cleared.description).toBeNull();
    expect((await topicRowOf(userId, topicId))?.description).toBeNull();
  });

  it("completes the topic (TC-updateTopic-004)", async () => {
    const { container, userId, topicId } = await withTopic();

    const topic = await updateTopic({
      container,
      input: { userId, topicId, archived: true },
    });

    expect(topic.status).toBe("archived");
    expect(topic.version).toBe(1);
    expect((await topicRowOf(userId, topicId))?.status).toBe("archived");
  });

  it("re-opens a completed topic (TC-updateTopic-005)", async () => {
    const { container, userId, topicId } = await withTopic();
    await updateTopic({
      container,
      input: { userId, topicId, archived: true },
    });

    const topic = await updateTopic({
      container,
      input: { userId, topicId, archived: false },
    });

    expect(topic.status).toBe("active");
  });

  it("advances the version once per step of a round trip (TC-updateTopic-006)", async () => {
    const { container, userId, topicId } = await withTopic();

    await updateTopic({
      container,
      input: { userId, topicId, archived: true },
    });
    const topic = await updateTopic({
      container,
      input: { userId, topicId, archived: false },
    });

    expect(topic.status).toBe("active");
    expect(topic.version).toBe(2);
  });

  // TC-updateTopic-007 / 008. Idempotent is not "nothing happened": no
  // transition runs, and the write still does, so the version advances.
  // Reading this as an early return is exactly what these two catch.
  it.each([
    ["an active topic asked to re-open", false, "active"],
    ["a completed topic asked to complete", true, "archived"],
  ])(
    "leaves the state of %s and still advances the version",
    async (_label, archived, expected) => {
      const { container, userId, topicId } = await withTopic();
      if (archived) {
        await updateTopic({
          container,
          input: { userId, topicId, archived: true },
        });
      }
      const before = await topicRowOf(userId, topicId);

      const topic = await updateTopic({
        container,
        input: { userId, topicId, archived },
      });

      expect(topic.status).toBe(expected);
      expect(topic.version).toBe((before?.version ?? 0) + 1);
      expect((await topicRowOf(userId, topicId))?.version).toBe(topic.version);
    },
  );

  it("applies a rename and a completion together (TC-updateTopic-009)", async () => {
    const { container, userId, topicId } = await withTopic();

    const topic = await updateTopic({
      container,
      input: { userId, topicId, name: "新しい名前", archived: true },
    });

    expect(topic.name).toBe("新しい名前");
    expect(topic.status).toBe("archived");
    // Two transitions, two steps.
    expect(topic.version).toBe(2);
  });

  // TC-updateTopic-010. A completed topic is still live and can be
  // renamed; narrowing `rename` to the active variant would refuse this.
  it("renames a completed topic without re-opening it", async () => {
    const { container, userId, topicId } = await withTopic();
    await updateTopic({
      container,
      input: { userId, topicId, archived: true },
    });

    const topic = await updateTopic({
      container,
      input: { userId, topicId, name: "新しい名前" },
    });

    expect(topic.status).toBe("archived");
    expect(topic.name).toBe("新しい名前");
  });

  // TC-updateTopic-012 / 013 / 014. Absent, in the trash and somebody
  // else's are one answer, and the caller cannot tell them apart.
  it("raises NotFoundError for a topic that is not there", async () => {
    const { container, userId } = await withAccount();

    const raised = await capture(() =>
      updateTopic({
        container,
        input: { userId, topicId: "no-such-topic", name: "新しい名前" },
      }),
    );

    expect(isNotFoundError(raised)).toBe(true);
  });

  it("raises NotFoundError for a topic in the trash", async () => {
    const { container, userId, topicId } = await withTopic();
    await trashTopic(userId, topicId);

    const raised = await capture(() =>
      updateTopic({
        container,
        input: { userId, topicId, name: "新しい名前" },
      }),
    );

    expect(isNotFoundError(raised)).toBe(true);
  });

  it("raises NotFoundError for another user's topic", async () => {
    const owner = await withTopic();
    const stranger = await withAccount();

    const raised = await capture(() =>
      updateTopic({
        container: stranger.container,
        input: {
          userId: stranger.userId,
          topicId: owner.topicId,
          name: "新しい名前",
        },
      }),
    );

    expect(isNotFoundError(raised)).toBe(true);
    // And the owner's topic is untouched, which is the other half of it.
    expect((await topicRowOf(owner.userId, owner.topicId))?.name).toBe(
      "読書メモ",
    );
  });

  it("refuses an empty topicId (TC-updateTopic-015)", async () => {
    const { container, userId } = await withAccount();

    const raised = await capture(() =>
      updateTopic({ container, input: { userId, topicId: "", name: "名前" } }),
    );

    expect(isBusinessRuleError(raised)).toBe(true);
    if (!isBusinessRuleError(raised)) throw new Error("unreachable");
    expect(raised.code).toBe(KnowledgeErrorCode.InvalidTopicId);
  });

  it.each([
    ["an empty name", { name: "" }, KnowledgeErrorCode.EmptyTopicName],
    [
      "a name with a newline",
      { name: "読書\nメモ" },
      KnowledgeErrorCode.TopicNameMultiline,
    ],
    [
      "a 101-character name",
      { name: "あ".repeat(101) },
      KnowledgeErrorCode.TopicNameTooLong,
    ],
    [
      "an empty description",
      { description: "" },
      KnowledgeErrorCode.EmptyTopicDescription,
    ],
    [
      "a 501-character description",
      { description: "あ".repeat(501) },
      KnowledgeErrorCode.TopicDescriptionTooLong,
    ],
  ])(
    "refuses %s and leaves the topic as it was (TC-updateTopic-016 / 018)",
    async (_label, patch, code) => {
      const { container, userId, topicId } = await withTopic();

      const raised = await capture(() =>
        updateTopic({ container, input: { userId, topicId, ...patch } }),
      );

      expect(isBusinessRuleError(raised)).toBe(true);
      if (!isBusinessRuleError(raised)) throw new Error("unreachable");
      expect(raised.code).toBe(code);
      expect(await topicRowOf(userId, topicId)).toEqual(
        expect.objectContaining({
          name: "読書メモ",
          description: "本の要約置き場",
          version: 0,
        }),
      );
    },
  );

  it.each([
    ["a 100-character name", { name: "あ".repeat(100) }],
    ["a 500-character description", { description: "あ".repeat(500) }],
  ])("accepts %s (TC-updateTopic-017 / 019)", async (_label, patch) => {
    const { container, userId, topicId } = await withTopic();

    const topic = await updateTopic({
      container,
      input: { userId, topicId, ...patch },
    });

    expect(topic.version).toBe(1);
  });

  // TC-updateTopic-022.
  it("translates a storage failure into SystemError(DatabaseError)", async () => {
    const { container, userId, topicId } = await withTopic();
    await hideTable(userId, "topics");

    const raised = await capture(() =>
      updateTopic({
        container,
        input: { userId, topicId, name: "新しい名前" },
      }),
    );

    expect(isSystemError(raised)).toBe(true);
    if (!isSystemError(raised)) throw new Error("unreachable");
    expect(raised.code).toBe("DATABASE_ERROR");
  });
});

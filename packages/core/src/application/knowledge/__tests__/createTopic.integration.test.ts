import { isBusinessRuleError } from "@repo/core/domain/error";
import { KnowledgeErrorCode } from "@repo/core/domain/knowledge/errorCode";
import { describe, expect, it } from "vitest";
import { isSystemError } from "../../errors";
import { createTopic } from "../createTopic";
import {
  capture,
  countRowsOf,
  hideTable,
  topicRowOf,
  withAccount,
} from "./helpers";

describe("createTopic", () => {
  it("writes an active topic at version 0 and projects it back", async () => {
    const { container, userId } = await withAccount();

    const topic = await createTopic({
      container,
      input: { userId, name: "読書メモ", description: "本の要約置き場" },
    });

    expect(topic.name).toBe("読書メモ");
    expect(topic.description).toBe("本の要約置き場");
    expect(topic.status).toBe("active");
    expect(topic.version).toBe(0);
    expect(topic.createdAt).toBeInstanceOf(Date);
    expect(topic.updatedAt).toEqual(topic.createdAt);
    expect((await topicRowOf(userId, topic.id))?.name).toBe("読書メモ");
  });

  // TC-createTopic-001 / `spec/domains/knowledge.md#Topic`, whose index
  // column reads "なし" for `create`. A topic has no index entry at all:
  // the name a search result shows is joined from `topics`, so an entry
  // written here would put topics into results they must never appear in.
  it("writes nothing to the search index", async () => {
    const { container, userId } = await withAccount();

    await createTopic({ container, input: { userId, name: "読書メモ" } });

    expect(await countRowsOf(userId, "search_entries")).toBe(0);
    expect(await countRowsOf(userId, "search_fts")).toBe(0);
  });

  // TC-createTopic-002. The field is optional and its `null` means the
  // same thing, because there is no third state to distinguish: unlike an
  // update, a creation has no prior description to leave alone.
  it("stores no description when the field is omitted", async () => {
    const { container, userId } = await withAccount();

    const topic = await createTopic({
      container,
      input: { userId, name: "読書メモ" },
    });

    expect(topic.description).toBeNull();
    expect((await topicRowOf(userId, topic.id))?.description).toBeNull();
  });

  it("stores no description when it is explicitly null", async () => {
    const { container, userId } = await withAccount();

    const topic = await createTopic({
      container,
      input: { userId, name: "読書メモ", description: null },
    });

    expect(topic.description).toBeNull();
    expect((await topicRowOf(userId, topic.id))?.description).toBeNull();
  });

  it("trims the surrounding whitespace off a name (TC-createTopic-003)", async () => {
    const { container, userId } = await withAccount();

    const topic = await createTopic({
      container,
      input: { userId, name: "  読書メモ  " },
    });

    expect(topic.name).toBe("読書メモ");
  });

  it("gives two topics of the same name two ids (TC-createTopic-012)", async () => {
    const { container, userId } = await withAccount();

    const first = await createTopic({
      container,
      input: { userId, name: "読書メモ" },
    });
    const second = await createTopic({
      container,
      input: { userId, name: "読書メモ" },
    });

    expect(second.id).not.toBe(first.id);
    expect(await countRowsOf(userId, "topics")).toBe(2);
  });

  it.each([
    ["an empty name", "", KnowledgeErrorCode.EmptyTopicName],
    ["a whitespace-only name", "   ", KnowledgeErrorCode.EmptyTopicName],
    [
      "a name with a newline",
      "読書\nメモ",
      KnowledgeErrorCode.TopicNameMultiline,
    ],
    [
      "a 101-character name",
      "あ".repeat(101),
      KnowledgeErrorCode.TopicNameTooLong,
    ],
  ])(
    "refuses %s and writes no row (TC-createTopic-004〜008)",
    async (_label, name, code) => {
      const { container, userId } = await withAccount();

      const raised = await capture(() =>
        createTopic({ container, input: { userId, name } }),
      );

      expect(isBusinessRuleError(raised)).toBe(true);
      if (!isBusinessRuleError(raised)) throw new Error("unreachable");
      expect(raised.code).toBe(code);
      expect(await countRowsOf(userId, "topics")).toBe(0);
    },
  );

  it.each([
    ["an empty description", "", KnowledgeErrorCode.EmptyTopicDescription],
    [
      "a 501-character description",
      "あ".repeat(501),
      KnowledgeErrorCode.TopicDescriptionTooLong,
    ],
  ])(
    "refuses %s and writes no row (TC-createTopic-009 / 011)",
    async (_label, description, code) => {
      const { container, userId } = await withAccount();

      const raised = await capture(() =>
        createTopic({
          container,
          input: { userId, name: "読書メモ", description },
        }),
      );

      expect(isBusinessRuleError(raised)).toBe(true);
      if (!isBusinessRuleError(raised)) throw new Error("unreachable");
      expect(raised.code).toBe(code);
      expect(await countRowsOf(userId, "topics")).toBe(0);
    },
  );

  it.each([
    ["a 100-character name", { name: "あ".repeat(100) }],
    [
      "a 500-character description",
      { name: "読書メモ", description: "あ".repeat(500) },
    ],
  ])("accepts %s (TC-createTopic-007 / 010)", async (_label, input) => {
    const { container, userId } = await withAccount();

    const topic = await createTopic({
      container,
      input: { userId, ...input },
    });

    expect(topic.id).toEqual(expect.any(String));
    expect(await countRowsOf(userId, "topics")).toBe(1);
  });

  // TC-createTopic-014. The transaction rolls back, so the failure leaves
  // nothing behind — there is no half-written topic to find.
  it("translates a storage failure into SystemError(DatabaseError)", async () => {
    const { container, userId } = await withAccount();
    await hideTable(userId, "topics");

    const raised = await capture(() =>
      createTopic({ container, input: { userId, name: "読書メモ" } }),
    );

    expect(isSystemError(raised)).toBe(true);
    if (!isSystemError(raised)) throw new Error("unreachable");
    expect(raised.code).toBe("DATABASE_ERROR");
  });
});

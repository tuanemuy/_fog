import { describe, expect, it } from "vitest";
import {
  createTopicSchema,
  editTopicSchema,
  isDisplayableTopicId,
  setTopicArchivedSchema,
  TOPIC_DESCRIPTION_MAX_LENGTH,
  TOPIC_ID_MAX_LENGTH,
  TOPIC_NAME_MAX_LENGTH,
  toDescription,
  topicDetailSchema,
} from "../schema";

describe("createTopicSchema", () => {
  it("accepts a name with an explicit null description", () => {
    expect(
      createTopicSchema.safeParse({ name: "読書メモ", description: null })
        .success,
    ).toBe(true);
  });

  it("requires the description key — 'no description' is null, not absent", () => {
    expect(createTopicSchema.safeParse({ name: "読書メモ" }).success).toBe(
      false,
    );
  });

  it.each([
    ["an empty name", { name: "", description: null }],
    ["a missing name", { description: null }],
    [
      "a name past the transport ceiling",
      { name: "a".repeat(TOPIC_NAME_MAX_LENGTH + 1), description: null },
    ],
    [
      "a description past the transport ceiling",
      {
        name: "読書メモ",
        description: "a".repeat(TOPIC_DESCRIPTION_MAX_LENGTH + 1),
      },
    ],
  ])("refuses %s", (_label, input) => {
    expect(createTopicSchema.safeParse(input).success).toBe(false);
  });

  // The domain's 100-character rule is `TopicName`'s and must surface as a
  // `BusinessRuleError`; this boundary only keeps a huge payload away from
  // the Durable Object, so a 101-character name passes it.
  it("lets a name past the domain's bound through to the domain", () => {
    expect(
      createTopicSchema.safeParse({ name: "あ".repeat(101), description: null })
        .success,
    ).toBe(true);
  });

  // The same split on the other field: the 500-character rule is
  // `TopicDescription`'s, so a 501-character description has to cross this
  // boundary to fail as a `BusinessRuleError`. Moving the ceiling under the
  // domain's bound turns that answer into a transport failure.
  it("lets a description past the domain's bound through to the domain", () => {
    expect(
      createTopicSchema.safeParse({
        name: "読書メモ",
        description: "あ".repeat(501),
      }).success,
    ).toBe(true);
  });

  // A whitespace-only name reaches `TopicName.create` and fails there,
  // which is what makes it a business rule and not a transport failure.
  it("lets a whitespace-only name through", () => {
    expect(
      createTopicSchema.safeParse({ name: "   ", description: null }).success,
    ).toBe(true);
  });
});

describe("editTopicSchema", () => {
  it("carries the id, the name and the description together", () => {
    expect(
      editTopicSchema.safeParse({
        topicId: "topic-1",
        name: "読書メモ",
        description: "説明",
      }).success,
    ).toBe(true);
  });

  // `null` erases the description and is a different instruction from
  // leaving it out, which `updateTopic` reads as "do not change it" — so
  // the edit payload has to carry it.
  it("accepts an explicit null description", () => {
    expect(
      editTopicSchema.safeParse({
        topicId: "topic-1",
        name: "読書メモ",
        description: null,
      }).success,
    ).toBe(true);
  });

  it.each([
    ["an empty id", { topicId: "", name: "n", description: null }],
    [
      "an id past the ceiling",
      {
        topicId: "a".repeat(TOPIC_ID_MAX_LENGTH + 1),
        name: "n",
        description: null,
      },
    ],
    // The name is required here, unlike a create's description: a save
    // carries both fields because the form edits them as one.
    ["a missing name", { topicId: "topic-1", description: null }],
    ["an empty name", { topicId: "topic-1", name: "", description: null }],
    [
      "a name past the transport ceiling",
      {
        topicId: "topic-1",
        name: "a".repeat(TOPIC_NAME_MAX_LENGTH + 1),
        description: null,
      },
    ],
    ["a missing description key", { topicId: "topic-1", name: "n" }],
    [
      "a description past the transport ceiling",
      {
        topicId: "topic-1",
        name: "n",
        description: "a".repeat(TOPIC_DESCRIPTION_MAX_LENGTH + 1),
      },
    ],
  ])("refuses %s", (_label, input) => {
    expect(editTopicSchema.safeParse(input).success).toBe(false);
  });

  // The save boundary reads the same ceiling as the create boundary: a
  // 501-character description belongs to `TopicDescription` and has to
  // reach it.
  it("lets a description past the domain's bound through to the domain", () => {
    expect(
      editTopicSchema.safeParse({
        topicId: "topic-1",
        name: "読書メモ",
        description: "あ".repeat(501),
      }).success,
    ).toBe(true);
  });
});

describe("setTopicArchivedSchema", () => {
  it.each([true, false])("accepts archived: %s", (archived) => {
    expect(
      setTopicArchivedSchema.safeParse({ topicId: "topic-1", archived })
        .success,
    ).toBe(true);
  });

  it("refuses a non-boolean", () => {
    expect(
      setTopicArchivedSchema.safeParse({ topicId: "topic-1", archived: "yes" })
        .success,
    ).toBe(false);
  });
});

describe("topicDetailSchema", () => {
  it("accepts an id and refuses an empty one", () => {
    expect(topicDetailSchema.safeParse({ topicId: "topic-1" }).success).toBe(
      true,
    );
    expect(topicDetailSchema.safeParse({ topicId: "" }).success).toBe(false);
  });
});

describe("isDisplayableTopicId", () => {
  it("accepts an id the schema accepts", () => {
    expect(isDisplayableTopicId("topic-1")).toBe(true);
  });

  // Stricter than the schema in one direction only: a blank id would pass
  // `.min(1)` and then die inside the Durable Object, past the read's
  // not-found catch, so it is settled here as a state of the screen.
  it.each([
    ["empty", ""],
    ["whitespace only", "   "],
  ])("refuses a %s id the schema would let through", (_label, raw) => {
    expect(isDisplayableTopicId(raw)).toBe(false);
    expect(topicDetailSchema.safeParse({ topicId: raw }).success).toBe(
      raw.length > 0,
    );
  });

  it("refuses an id past the ceiling", () => {
    expect(isDisplayableTopicId("a".repeat(TOPIC_ID_MAX_LENGTH + 1))).toBe(
      false,
    );
  });
});

describe("toDescription", () => {
  it("turns a blank field into null, because the domain has no empty description", () => {
    expect(toDescription("")).toBeNull();
    expect(toDescription("   ")).toBeNull();
  });

  it("trims what was typed", () => {
    expect(toDescription("  本の要約置き場  ")).toBe("本の要約置き場");
  });
});

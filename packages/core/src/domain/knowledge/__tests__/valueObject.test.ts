import { describe, expect, it } from "vitest";
import { isBusinessRuleError } from "../../error";
import { KnowledgeErrorCode } from "../errorCode";
import {
  DocumentId,
  TopicDescription,
  TopicId,
  TopicName,
} from "../valueObject";

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    if (!isBusinessRuleError(error)) throw error;
    return error.code;
  }
  throw new Error("expected the factory to reject");
}

describe("TopicId", () => {
  it("trims and accepts an opaque non-empty string", () => {
    expect(TopicId.create("  01JQ  ")).toBe("01JQ");
  });

  it.each([
    ["empty", ""],
    ["whitespace only", "   "],
  ])("refuses a %s id (TC-updateTopic-015)", (_label, raw) => {
    expect(codeOf(() => TopicId.create(raw))).toBe(
      KnowledgeErrorCode.InvalidTopicId,
    );
  });
});

describe("DocumentId", () => {
  it("refuses an empty id with its own code", () => {
    expect(codeOf(() => DocumentId.create(""))).toBe(
      KnowledgeErrorCode.InvalidDocumentId,
    );
  });
});

describe("TopicName", () => {
  // TC-createTopic-003: padding decides nothing but emptiness, and the
  // stored name is the trimmed one — two names differing only in their
  // padding would read as duplicates while sorting apart.
  it("stores the trimmed name", () => {
    expect(TopicName.create("  読書メモ  ")).toBe("読書メモ");
  });

  it.each([
    ["empty", ""],
    ["whitespace only", "   "],
  ])("refuses a %s name (TC-createTopic-004 / 005)", (_label, raw) => {
    expect(codeOf(() => TopicName.create(raw))).toBe(
      KnowledgeErrorCode.EmptyTopicName,
    );
  });

  it.each([
    ["a newline", "読書\nメモ"],
    ["a carriage return", "読書\rメモ"],
  ])("refuses a name containing %s (TC-createTopic-006)", (_label, raw) => {
    expect(codeOf(() => TopicName.create(raw))).toBe(
      KnowledgeErrorCode.TopicNameMultiline,
    );
  });

  it("accepts exactly 100 code points (TC-createTopic-007)", () => {
    const name = "あ".repeat(100);
    expect(TopicName.create(name)).toBe(name);
  });

  it("refuses 101 code points (TC-createTopic-008)", () => {
    expect(codeOf(() => TopicName.create("あ".repeat(101)))).toBe(
      KnowledgeErrorCode.TopicNameTooLong,
    );
  });

  // `String.prototype.length` counts a surrogate pair twice, which would
  // refuse this name at half the stated bound.
  it("counts a surrogate pair as one character", () => {
    const name = "🙂".repeat(100);
    expect(name.length).toBe(200);
    expect(TopicName.create(name)).toBe(name);
  });

  // The bound is measured on the trimmed value, so padding cannot push a
  // legal name over it.
  it("measures the bound after trimming", () => {
    const name = "あ".repeat(100);
    expect(TopicName.create(`   ${name}   `)).toBe(name);
  });
});

describe("TopicDescription", () => {
  it("stores the trimmed description", () => {
    expect(TopicDescription.create("  本の要約置き場  ")).toBe(
      "本の要約置き場",
    );
  });

  it.each([
    ["empty", ""],
    ["whitespace only", "   "],
  ])(
    "refuses a %s description — 'no description' is the entity's null (TC-createTopic-009)",
    (_label, raw) => {
      expect(codeOf(() => TopicDescription.create(raw))).toBe(
        KnowledgeErrorCode.EmptyTopicDescription,
      );
    },
  );

  it("accepts exactly 500 code points (TC-createTopic-010)", () => {
    const description = "あ".repeat(500);
    expect(TopicDescription.create(description)).toBe(description);
  });

  it("refuses 501 code points (TC-createTopic-011)", () => {
    expect(codeOf(() => TopicDescription.create("あ".repeat(501)))).toBe(
      KnowledgeErrorCode.TopicDescriptionTooLong,
    );
  });

  // Unlike a name, a description is allowed to wrap.
  it("keeps line breaks", () => {
    expect(TopicDescription.create("一行目\n二行目")).toBe("一行目\n二行目");
  });
});

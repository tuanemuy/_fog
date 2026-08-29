import { describe, expect, it } from "vitest";
import { isBusinessRuleError } from "../../error";
import { KnowledgeErrorCode } from "../errorCode";
import {
  ChangeReason,
  DocumentBody,
  DocumentId,
  DocumentRevisionId,
  DocumentTitle,
  RevisionNumber,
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

describe("DocumentRevisionId", () => {
  it("trims and accepts an opaque non-empty string", () => {
    expect(DocumentRevisionId.create("  01JQ  ")).toBe("01JQ");
  });

  it.each([
    ["empty", ""],
    ["whitespace only", "   "],
  ])("refuses a %s id with its own code", (_label, raw) => {
    expect(codeOf(() => DocumentRevisionId.create(raw))).toBe(
      KnowledgeErrorCode.InvalidRevisionId,
    );
  });
});

describe("RevisionNumber", () => {
  it("starts a history at 1", () => {
    expect(RevisionNumber.first()).toBe(1);
  });

  it("steps by exactly one", () => {
    expect(RevisionNumber.next(RevisionNumber.first())).toBe(2);
    expect(RevisionNumber.next(RevisionNumber.create(41))).toBe(42);
  });

  it.each([
    ["zero", 0],
    ["negative", -1],
    ["fractional", 1.5],
  ])("refuses a %s revision number", (_label, raw) => {
    expect(codeOf(() => RevisionNumber.create(raw))).toBe(
      KnowledgeErrorCode.InvalidRevisionNumber,
    );
  });
});

describe("DocumentTitle", () => {
  it("stores the trimmed title", () => {
    expect(DocumentTitle.create("  サイト構成の方針  ")).toBe(
      "サイト構成の方針",
    );
  });

  // TC-createDocument-011: 200 code points is accepted, 201 is not.
  it("accepts exactly 200 code points", () => {
    expect(DocumentTitle.create("あ".repeat(200))).toHaveLength(200);
  });

  it.each([
    ["empty", "", KnowledgeErrorCode.EmptyDocumentTitle],
    ["whitespace only", "   ", KnowledgeErrorCode.EmptyDocumentTitle],
    ["multiline", "サイト\n構成", KnowledgeErrorCode.DocumentTitleMultiline],
    [
      "201 characters",
      "あ".repeat(201),
      KnowledgeErrorCode.DocumentTitleTooLong,
    ],
  ])("refuses a %s title (TC-createDocument-010)", (_label, raw, code) => {
    expect(codeOf(() => DocumentTitle.create(raw))).toBe(code);
  });
});

describe("DocumentBody", () => {
  // TC-createDocument-007: a document that has been created and not yet
  // written is a legitimate state, so the empty string is a value here.
  it("accepts an empty body and keeps its padding", () => {
    expect(DocumentBody.create("")).toBe("");
    expect(DocumentBody.create("  書きかけ  ")).toBe("  書きかけ  ");
  });

  // TC-createDocument-008 / 009.
  it("accepts exactly 1,000,000 code points and refuses 1,000,001", () => {
    expect(DocumentBody.create("あ".repeat(1_000_000))).toHaveLength(1_000_000);
    expect(codeOf(() => DocumentBody.create("あ".repeat(1_000_001)))).toBe(
      KnowledgeErrorCode.DocumentBodyTooLong,
    );
  });
});

describe("ChangeReason", () => {
  it("stores the trimmed reason", () => {
    expect(ChangeReason.create("  初稿  ")).toBe("初稿");
  });

  // TC-createDocument-013: 200 code points is accepted, 201 is not.
  it("accepts exactly 200 code points", () => {
    expect(ChangeReason.create("あ".repeat(200))).toHaveLength(200);
  });

  // The domain always demands a reason: the default「作成」is supplied by
  // the usecase, so an empty one reaching here is a violation.
  it.each([
    ["empty", "", KnowledgeErrorCode.EmptyChangeReason],
    ["whitespace only", "   ", KnowledgeErrorCode.EmptyChangeReason],
    ["multiline", "初稿\n二稿", KnowledgeErrorCode.ChangeReasonMultiline],
    [
      "201 characters",
      "あ".repeat(201),
      KnowledgeErrorCode.ChangeReasonTooLong,
    ],
  ])("refuses a %s reason (TC-createDocument-012)", (_label, raw, code) => {
    expect(codeOf(() => ChangeReason.create(raw))).toBe(code);
  });
});

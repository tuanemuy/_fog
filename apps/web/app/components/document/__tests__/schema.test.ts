import { DOCUMENT_BODY_MAX_CODE_POINTS } from "@repo/core/domain/knowledge/valueObject";
import { describe, expect, it } from "vitest";
import {
  createDocumentSchema,
  DOCUMENT_BODY_MAX_LENGTH,
  DOCUMENT_ID_MAX_LENGTH,
  documentDetailSchema,
  isDisplayableDocumentId,
  SOURCE_MEMO_IDS_MAX,
  searchSourceMemosSchema,
} from "@/components/document/schema";

describe("isDisplayableDocumentId", () => {
  it("accepts an ordinary id", () => {
    expect(isDisplayableDocumentId("01JQ")).toBe(true);
  });

  // Stricter than the schema in one direction only: a blank id would pass
  // `.min(1)` and then die on `DocumentId.create` inside the Durable
  // Object, past the read's `isNotFoundError` catch — so it is settled here
  // as the「見つからない」state instead.
  it.each(["", "   "])(
    "refuses %o, which the schema would let through",
    (raw) => {
      expect(isDisplayableDocumentId(raw)).toBe(false);
      expect(documentDetailSchema.safeParse({ documentId: raw }).success).toBe(
        raw.length > 0,
      );
    },
  );

  it("refuses an id past the shared ceiling", () => {
    expect(isDisplayableDocumentId("a".repeat(DOCUMENT_ID_MAX_LENGTH))).toBe(
      true,
    );
    expect(
      isDisplayableDocumentId("a".repeat(DOCUMENT_ID_MAX_LENGTH + 1)),
    ).toBe(false);
  });
});

describe("createDocumentSchema", () => {
  const valid = {
    topicId: "topic-1",
    title: "サイト構成の方針",
    body: "本文",
    sourceMemoIds: ["memo-1"],
  };

  it("accepts a filled form", () => {
    expect(createDocumentSchema.safeParse(valid).success).toBe(true);
  });

  // A document written from nothing, and one that has been created and not
  // yet written, are both legitimate.
  it("accepts an empty body and no sources", () => {
    expect(
      createDocumentSchema.safeParse({ ...valid, body: "", sourceMemoIds: [] })
        .success,
    ).toBe(true);
  });

  it("refuses an empty title with the message the field shows", () => {
    const parsed = createDocumentSchema.safeParse({ ...valid, title: "" });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.message).toBe("タイトルを入力してください");
  });

  // **The trimmed rules are not restated here.** A 201-character title has
  // to reach `DocumentTitle` and fail there as a `BusinessRuleError`; this
  // ceiling only keeps a multi-megabyte payload away from the object, and
  // it counts UTF-16 code units, so it sits above twice the domain's bound.
  it("lets an over-long-by-the-domain title through to the domain", () => {
    expect(
      createDocumentSchema.safeParse({ ...valid, title: "あ".repeat(201) })
        .success,
    ).toBe(true);
  });

  it("lets an over-long-by-the-domain body through to the domain", () => {
    const overLong = "🙂".repeat(DOCUMENT_BODY_MAX_CODE_POINTS + 1);
    expect(overLong.length).toBe((DOCUMENT_BODY_MAX_CODE_POINTS + 1) * 2);
    expect(
      createDocumentSchema.safeParse({ ...valid, body: overLong }).success,
    ).toBe(true);
  });

  // The case above is the worst one a single ceiling has to clear, so the
  // ceiling is pinned rather than only sampled: at exactly twice the bound
  // that body would fail here instead of reaching `DocumentBody`.
  //
  // Keep one side of each comparison below a literal in `schema.ts`:
  // deriving both sides from the same constant would make them pass by
  // construction, and moving the domain's bound alone would stay green.
  it("holds the body ceiling at four times the domain's bound", () => {
    expect(DOCUMENT_BODY_MAX_LENGTH).toBe(DOCUMENT_BODY_MAX_CODE_POINTS * 4);
  });

  // The invariant `schema.ts` states, as opposed to the slack it currently
  // carries: a decision to spend less slack has to keep this one. The
  // smallest body the domain refuses is `bound + 1` code points, which is
  // twice that in code units when none of them is BMP.
  it("keeps the body ceiling at or above twice the domain's bound plus one", () => {
    expect(DOCUMENT_BODY_MAX_LENGTH).toBeGreaterThanOrEqual(
      (DOCUMENT_BODY_MAX_CODE_POINTS + 1) * 2,
    );
  });

  // The other side of that ceiling: past it the request is refused here,
  // with the transport's own wording rather than the domain's.
  it("refuses a body past the ceiling with the transport's message", () => {
    const parsed = createDocumentSchema.safeParse({
      ...valid,
      body: "a".repeat(DOCUMENT_BODY_MAX_LENGTH + 1),
    });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.message).toBe("本文が長すぎます");
  });

  it("refuses more sources than a page of them", () => {
    const ids = Array.from(
      { length: SOURCE_MEMO_IDS_MAX + 1 },
      (_, i) => `m${i}`,
    );
    expect(
      createDocumentSchema.safeParse({ ...valid, sourceMemoIds: ids }).success,
    ).toBe(false);
    expect(
      createDocumentSchema.safeParse({
        ...valid,
        sourceMemoIds: ids.slice(0, SOURCE_MEMO_IDS_MAX),
      }).success,
    ).toBe(true);
  });
});

describe("searchSourceMemosSchema", () => {
  // Blank and absent are the same thing downstream, but the field is
  // nullable rather than optional so the picker always says which it means.
  it("accepts a keyword and its explicit absence", () => {
    expect(searchSourceMemosSchema.safeParse({ keyword: "構成" }).success).toBe(
      true,
    );
    expect(searchSourceMemosSchema.safeParse({ keyword: null }).success).toBe(
      true,
    );
    expect(searchSourceMemosSchema.safeParse({}).success).toBe(false);
  });
});

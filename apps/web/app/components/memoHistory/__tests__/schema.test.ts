import { describe, expect, it } from "vitest";
import { MEMO_ID_MAX_LENGTH } from "@/components/timeline/schema";
import { isDisplayableMemoId, memoHistorySchema } from "../schema";

describe("isDisplayableMemoId", () => {
  it("refuses an id that is only whitespace", () => {
    expect(isDisplayableMemoId(" ")).toBe(false);
    expect(isDisplayableMemoId("\n\t")).toBe(false);
  });

  it("accepts the ceiling and refuses one past it", () => {
    expect(isDisplayableMemoId("a".repeat(MEMO_ID_MAX_LENGTH))).toBe(true);
    expect(isDisplayableMemoId("a".repeat(MEMO_ID_MAX_LENGTH + 1))).toBe(false);
  });

  // One direction only: what the route displays, the transport boundary
  // accepts. The converse is deliberately false — `" "` passes the schema's
  // untrimmed `.min(1)` and is still refused here.
  it("accepts nothing the transport schema would reject", () => {
    const inputs = [
      "m",
      "memo-1",
      " padded ",
      "a".repeat(MEMO_ID_MAX_LENGTH),
      "a".repeat(MEMO_ID_MAX_LENGTH + 1),
      "",
      " ",
      "\n\t",
    ];
    for (const raw of inputs) {
      if (isDisplayableMemoId(raw)) {
        expect(memoHistorySchema.safeParse({ memoId: raw }).success).toBe(true);
      }
    }
  });
});

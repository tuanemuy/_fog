import {
  ConflictError,
  NotFoundError,
  SystemError,
} from "@repo/core/application/errors";
import { describe, expect, it } from "vitest";
import { documentReadOutcome } from "@/components/document/DocumentFeed";

describe("documentReadOutcome", () => {
  it("treats a missing document as a state of the screen", () => {
    expect(
      documentReadOutcome(
        new NotFoundError("DOCUMENT_NOT_FOUND", "The document was not found"),
      ),
    ).toBe("absent");
  });

  // The screen says「削除されたか、URL が正しくない可能性があります」, so
  // anything that is not a missing document must not reach it: a reader
  // whose storage was unreachable would be told their document is gone.
  it.each([
    ["a storage failure", new SystemError("DATABASE_ERROR", "boom")],
    ["a conflict", new ConflictError("OPTIMISTIC_LOCK_FAILURE", "boom")],
    ["a plain error", new Error("boom")],
    ["a decoded payload wearing the wrong kind", { kind: "notFound" }],
    ["nothing at all", undefined],
  ])("passes %s on as a failure of it", (_label, error) => {
    expect(documentReadOutcome(error)).toBe("failure");
  });
});

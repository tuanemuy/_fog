import {
  isNotFoundError,
  isSystemError,
  isValidationError,
} from "@repo/core/application/errors";
import { isBusinessRuleError } from "@repo/core/domain/error";
import { describe, expect, it } from "vitest";
import { diffMemoRevisions } from "../diffMemoRevisions";
import { editMemo } from "../editMemo";
import { postMemo } from "../postMemo";
import {
  actorOf,
  applyAiEdit,
  capture,
  hideTable,
  trashMemo,
  withAccount,
} from "./helpers";

/** A memo carrying revisions 1..3, all written by the human. */
async function withThreeRevisions() {
  const account = await withAccount();
  const { container, userId } = account;
  const { memo } = await postMemo({
    container,
    input: { body: "初版の本文", actor: actorOf(userId) },
  });
  const second = await editMemo({
    container,
    input: {
      memoId: memo.id,
      body: "二版の本文",
      expectedVersion: memo.version,
      actor: actorOf(userId),
    },
  });
  await editMemo({
    container,
    input: {
      memoId: memo.id,
      body: "三版の本文",
      expectedVersion: second.memo.version,
      actor: actorOf(userId),
    },
  });
  return { ...account, memoId: memo.id };
}

describe("diffMemoRevisions (integration)", () => {
  it("answers both snapshots in full (TC-diffMemoRevisions-001)", async () => {
    const { container, userId, memoId } = await withThreeRevisions();

    const result = await diffMemoRevisions({
      container,
      input: {
        userId,
        memoId,
        baseRevisionNumber: 1,
        targetRevisionNumber: 3,
      },
    });

    expect(result.base).toEqual({
      revisionNumber: 1,
      body: "初版の本文",
      actor: { kind: "user" },
      createdAt: expect.any(Date),
    });
    expect(result.target).toEqual({
      revisionNumber: 3,
      body: "三版の本文",
      actor: { kind: "user" },
      createdAt: expect.any(Date),
    });
  });

  it("keeps the order it was asked in (TC-diffMemoRevisions-002)", async () => {
    const { container, userId, memoId } = await withThreeRevisions();

    const result = await diffMemoRevisions({
      container,
      input: {
        userId,
        memoId,
        baseRevisionNumber: 3,
        targetRevisionNumber: 1,
      },
    });

    // Sorting the pair would silently change which side of a rendered
    // diff counts as "before".
    expect(result.base.revisionNumber).toBe(3);
    expect(result.base.body).toBe("三版の本文");
    expect(result.target.revisionNumber).toBe(1);
    expect(result.target.body).toBe("初版の本文");
  });

  it("carries the AI client's name on its revision (TC-diffMemoRevisions-003)", async () => {
    const { container, userId } = await withAccount();
    const { memo } = await postMemo({
      container,
      input: { body: "人が書いた", actor: actorOf(userId) },
    });
    await applyAiEdit(userId, memo.id, {
      body: "AI が書いた",
      clientName: "Claude Code",
    });

    const result = await diffMemoRevisions({
      container,
      input: {
        userId,
        memoId: memo.id,
        baseRevisionNumber: 1,
        targetRevisionNumber: 2,
      },
    });

    expect(result.base.actor).toEqual({ kind: "user" });
    expect(result.target.actor).toEqual({
      kind: "aiClient",
      clientName: "Claude Code",
    });
  });

  it("compares the smallest possible pair (TC-diffMemoRevisions-004)", async () => {
    const { container, userId } = await withAccount();
    const { memo } = await postMemo({
      container,
      input: { body: "初版の本文", actor: actorOf(userId) },
    });
    await editMemo({
      container,
      input: {
        memoId: memo.id,
        body: "二版の本文",
        expectedVersion: memo.version,
        actor: actorOf(userId),
      },
    });

    const result = await diffMemoRevisions({
      container,
      input: {
        userId,
        memoId: memo.id,
        baseRevisionNumber: 1,
        targetRevisionNumber: 2,
      },
    });

    expect([result.base.body, result.target.body]).toEqual([
      "初版の本文",
      "二版の本文",
    ]);
  });

  it("still reads a trashed memo's revisions (TC-diffMemoRevisions-005)", async () => {
    const { container, userId, memoId } = await withThreeRevisions();
    await trashMemo(userId, memoId);

    const result = await diffMemoRevisions({
      container,
      input: {
        userId,
        memoId,
        baseRevisionNumber: 1,
        targetRevisionNumber: 2,
      },
    });

    expect(result.base.body).toBe("初版の本文");
  });

  it("refuses a revision compared with itself (TC-diffMemoRevisions-006)", async () => {
    const { container, userId, memoId } = await withThreeRevisions();

    const error = await capture(() =>
      diffMemoRevisions({
        container,
        input: {
          userId,
          memoId,
          baseRevisionNumber: 2,
          targetRevisionNumber: 2,
        },
      }),
    );

    expect(isValidationError(error) && error.code).toBe("SAME_REVISION_NUMBER");
  });

  it("reports a revision past the last one as not found (TC-diffMemoRevisions-007)", async () => {
    const { container, userId, memoId } = await withThreeRevisions();

    const error = await capture(() =>
      diffMemoRevisions({
        container,
        input: {
          userId,
          memoId,
          baseRevisionNumber: 1,
          targetRevisionNumber: 4,
        },
      }),
    );

    expect(isNotFoundError(error) && error.code).toBe(
      "MEMO_REVISION_NOT_FOUND",
    );
  });

  it("reports an absent memo as not found (TC-diffMemoRevisions-008)", async () => {
    const { container, userId } = await withAccount();

    const error = await capture(() =>
      diffMemoRevisions({
        container,
        input: {
          userId,
          memoId: "memo-gone",
          baseRevisionNumber: 1,
          targetRevisionNumber: 2,
        },
      }),
    );

    expect(isNotFoundError(error) && error.code).toBe(
      "MEMO_REVISION_NOT_FOUND",
    );
  });

  it("reports another user's memo as not found (TC-diffMemoRevisions-009)", async () => {
    const stranger = await withThreeRevisions();
    const { container, userId } = await withAccount();

    const error = await capture(() =>
      diffMemoRevisions({
        container,
        input: {
          userId,
          memoId: stranger.memoId,
          baseRevisionNumber: 1,
          targetRevisionNumber: 2,
        },
      }),
    );

    expect(isNotFoundError(error) && error.code).toBe(
      "MEMO_REVISION_NOT_FOUND",
    );
  });

  it("refuses an empty memoId (TC-diffMemoRevisions-012)", async () => {
    const { container, userId } = await withAccount();

    const error = await capture(() =>
      diffMemoRevisions({
        container,
        input: {
          userId,
          memoId: "",
          baseRevisionNumber: 1,
          targetRevisionNumber: 2,
        },
      }),
    );

    expect(isBusinessRuleError(error) && error.code).toBe("MEMO_INVALID_ID");
  });

  it("reports a storage failure as a system error (TC-diffMemoRevisions-014)", async () => {
    const { container, userId, memoId } = await withThreeRevisions();
    await hideTable(userId, "memo_revisions");

    const error = await capture(() =>
      diffMemoRevisions({
        container,
        input: {
          userId,
          memoId,
          baseRevisionNumber: 1,
          targetRevisionNumber: 2,
        },
      }),
    );

    expect(isSystemError(error) && error.code).toBe("DATABASE_ERROR");
  });
});

import { isNotFoundError, isSystemError } from "@repo/core/application/errors";
import { isBusinessRuleError } from "@repo/core/domain/error";
import { describe, expect, it } from "vitest";
import { editMemo } from "../editMemo";
import { listMemoRevisions } from "../listMemoRevisions";
import { postMemo } from "../postMemo";
import { rollbackMemo } from "../rollbackMemo";
import {
  actorOf,
  applyAiEdit,
  capture,
  hideTable,
  trashMemo,
  withAccount,
} from "./helpers";

describe("listMemoRevisions (integration)", () => {
  it("answers every revision ascending, without bodies (TC-listMemoRevisions-001)", async () => {
    const { container, userId } = await withAccount();
    const { memo } = await postMemo({
      container,
      input: { body: "初版", actor: actorOf(userId) },
    });
    const second = await editMemo({
      container,
      input: {
        memoId: memo.id,
        body: "二版",
        expectedVersion: memo.version,
        actor: actorOf(userId),
      },
    });
    await editMemo({
      container,
      input: {
        memoId: memo.id,
        body: "三版",
        expectedVersion: second.memo.version,
        actor: actorOf(userId),
      },
    });

    const result = await listMemoRevisions({
      container,
      input: { userId, memoId: memo.id },
    });

    expect(result.memoId).toBe(memo.id);
    expect(result.latestRevisionNumber).toBe(3);
    expect(result.revisions.map((r) => r.revisionNumber)).toEqual([1, 2, 3]);
    for (const revision of result.revisions) {
      expect(revision.actor).toEqual({ kind: "user" });
      expect(revision.createdAt).toBeInstanceOf(Date);
      // The list is "who and when": a body here would put every snapshot
      // of the memo on the wire to draw a column of timestamps.
      expect(Object.keys(revision).sort()).toEqual([
        "actor",
        "createdAt",
        "revisionNumber",
      ]);
    }
  });

  it("tells a human's revision from an AI client's (TC-listMemoRevisions-002)", async () => {
    const { container, userId } = await withAccount();
    const { memo } = await postMemo({
      container,
      input: { body: "人が書いた", actor: actorOf(userId) },
    });
    await applyAiEdit(userId, memo.id, {
      body: "AI が書いた",
      clientName: "Claude Code",
    });

    const result = await listMemoRevisions({
      container,
      input: { userId, memoId: memo.id },
    });

    expect(result.revisions.map((r) => r.actor)).toEqual([
      { kind: "user" },
      { kind: "aiClient", clientName: "Claude Code" },
    ]);
  });

  it("answers a freshly posted memo with its first revision alone (TC-listMemoRevisions-003)", async () => {
    const { container, userId } = await withAccount();
    const { memo } = await postMemo({
      container,
      input: { body: "投稿しただけ", actor: actorOf(userId) },
    });

    const result = await listMemoRevisions({
      container,
      input: { userId, memoId: memo.id },
    });

    expect(result.latestRevisionNumber).toBe(1);
    expect(result.revisions.map((r) => r.revisionNumber)).toEqual([1]);
  });

  it("still reads the history of a trashed memo (TC-listMemoRevisions-004)", async () => {
    const { container, userId } = await withAccount();
    const { memo } = await postMemo({
      container,
      input: { body: "ゴミ箱の中", actor: actorOf(userId) },
    });
    await trashMemo(userId, memo.id);

    const result = await listMemoRevisions({
      container,
      input: { userId, memoId: memo.id },
    });

    expect(result.revisions.map((r) => r.revisionNumber)).toEqual([1]);
  });

  it("keeps the earlier revisions after a rollback (TC-listMemoRevisions-005)", async () => {
    const { container, userId } = await withAccount();
    const { memo } = await postMemo({
      container,
      input: { body: "初版", actor: actorOf(userId) },
    });
    await editMemo({
      container,
      input: {
        memoId: memo.id,
        body: "二版",
        expectedVersion: memo.version,
        actor: actorOf(userId),
      },
    });
    await rollbackMemo({
      container,
      input: {
        memoId: memo.id,
        targetRevisionNumber: 1,
        actor: actorOf(userId),
      },
    });

    const result = await listMemoRevisions({
      container,
      input: { userId, memoId: memo.id },
    });

    // Linear and gapless: the rollback stacked a third revision rather
    // than removing the second.
    expect(result.revisions.map((r) => r.revisionNumber)).toEqual([1, 2, 3]);
    expect(result.latestRevisionNumber).toBe(3);
  });

  it("reports an absent memo as not found (TC-listMemoRevisions-006)", async () => {
    const { container, userId } = await withAccount();

    const error = await capture(() =>
      listMemoRevisions({ container, input: { userId, memoId: "memo-gone" } }),
    );

    expect(isNotFoundError(error) && error.code).toBe("MEMO_NOT_FOUND");
  });

  it("reports another user's memo as not found (TC-listMemoRevisions-007)", async () => {
    const stranger = await withAccount();
    const { memo } = await postMemo({
      container: stranger.container,
      input: { body: "他人のメモ", actor: actorOf(stranger.userId) },
    });
    const { container, userId } = await withAccount();

    const error = await capture(() =>
      listMemoRevisions({ container, input: { userId, memoId: memo.id } }),
    );

    expect(isNotFoundError(error) && error.code).toBe("MEMO_NOT_FOUND");
  });

  it("refuses an empty memoId (TC-listMemoRevisions-008)", async () => {
    const { container, userId } = await withAccount();

    const error = await capture(() =>
      listMemoRevisions({ container, input: { userId, memoId: "" } }),
    );

    expect(isBusinessRuleError(error) && error.code).toBe("MEMO_INVALID_ID");
  });

  it("reports a storage failure as a system error (TC-listMemoRevisions-010)", async () => {
    const { container, userId } = await withAccount();
    const { memo } = await postMemo({
      container,
      input: { body: "読めなくなる", actor: actorOf(userId) },
    });
    await hideTable(userId, "memo_revisions");

    const error = await capture(() =>
      listMemoRevisions({ container, input: { userId, memoId: memo.id } }),
    );

    expect(isSystemError(error) && error.code).toBe("DATABASE_ERROR");
  });
});

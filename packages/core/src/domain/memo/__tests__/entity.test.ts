import { describe, expect, it } from "vitest";
import { isBusinessRuleError, isRehydrationError } from "../../error";
import { Actor, UserId } from "../../identity/valueObject";
import { Memo, MemoRevision } from "../entity";
import { MemoErrorCode } from "../errorCode";

const USER_ID = "user-1";
const ACTOR = Actor.user(UserId.create(USER_ID));
const NOW = new Date("2026-07-22T01:30:00.000Z");

function createMemo(body = "最初の本文") {
  return Memo.create(
    { id: "memo-1", userId: USER_ID, body, actor: ACTOR },
    NOW,
  );
}

describe("Memo.create", () => {
  // TC-postMemo-002: the memo and its first revision are returned
  // together, so no caller can persist one and forget the other.
  it("is born active, at version 0, with its first revision", () => {
    const { memo, initialRevision } = createMemo();

    expect(memo).toEqual({
      id: "memo-1",
      userId: USER_ID,
      body: "最初の本文",
      latestRevisionNumber: 1,
      postedAt: NOW,
      version: 0,
      updatedAt: NOW,
      status: "active",
    });
    expect(initialRevision).toEqual({
      memoId: "memo-1",
      revisionNumber: 1,
      actor: ACTOR,
      body: "最初の本文",
      createdAt: NOW,
    });
  });

  it("refuses an empty body before anything is built", () => {
    try {
      createMemo("   ");
    } catch (error) {
      expect(isBusinessRuleError(error) && error.code).toBe(
        MemoErrorCode.EmptyBody,
      );
      return;
    }
    throw new Error("expected the factory to reject");
  });
});

describe("Memo.edit", () => {
  const LATER = new Date(NOW.getTime() + 60_000);

  it("stacks a revision and advances the version", () => {
    const { memo } = createMemo();
    const result = Memo.edit(memo, { body: "書き直した", actor: ACTOR }, LATER);

    expect(result.memo.body).toBe("書き直した");
    expect(result.memo.latestRevisionNumber).toBe(2);
    expect(result.memo.version).toBe(1);
    expect(result.memo.updatedAt).toBe(LATER);
    // The timeline position is fixed at posting and an edit never moves it.
    expect(result.memo.postedAt).toBe(NOW);
    expect(result.newRevision?.revisionNumber).toBe(2);
  });

  // S-TL-04: saving without changing anything is not a change, so neither
  // a revision nor the OCC version moves.
  it("does nothing when the body is unchanged", () => {
    const { memo } = createMemo();
    const result = Memo.edit(memo, { body: "最初の本文", actor: ACTOR }, LATER);

    expect(result.memo).toBe(memo);
    expect(result.newRevision).toBeNull();
  });

  it("treats a difference in padding as a change", () => {
    const { memo } = createMemo();
    const result = Memo.edit(
      memo,
      { body: "最初の本文 ", actor: ACTOR },
      LATER,
    );

    expect(result.newRevision).not.toBeNull();
  });
});

describe("Memo.rollback", () => {
  const LATER = new Date(NOW.getTime() + 60_000);
  const LATEST = new Date(NOW.getTime() + 120_000);

  it("stacks the old content as a new revision rather than rewinding", () => {
    const { memo, initialRevision } = createMemo();
    const edited = Memo.edit(memo, { body: "二版", actor: ACTOR }, LATER).memo;

    const result = Memo.rollback(
      edited,
      { targetRevision: initialRevision, actor: ACTOR },
      LATEST,
    );

    expect(result.memo.body).toBe("最初の本文");
    expect(result.memo.latestRevisionNumber).toBe(3);
    expect(result.newRevision?.revisionNumber).toBe(3);
  });

  it("does nothing when the target already is the current body", () => {
    const { memo, initialRevision } = createMemo();

    const result = Memo.rollback(
      memo,
      { targetRevision: initialRevision, actor: ACTOR },
      LATEST,
    );

    expect(result.newRevision).toBeNull();
  });

  it("refuses a revision belonging to another memo", () => {
    const { memo } = createMemo();
    const stranger = Memo.create(
      { id: "memo-2", userId: USER_ID, body: "別のメモ", actor: ACTOR },
      NOW,
    ).initialRevision;

    try {
      Memo.rollback(memo, { targetRevision: stranger, actor: ACTOR }, LATEST);
    } catch (error) {
      expect(isBusinessRuleError(error) && error.code).toBe(
        MemoErrorCode.RevisionMismatch,
      );
      return;
    }
    throw new Error("expected the rollback to reject");
  });
});

describe("Memo.softDelete / Memo.restore", () => {
  const TRASHED_AT = new Date(NOW.getTime() + 60_000);
  const PURGE_AFTER = new Date(NOW.getTime() + 30 * 86_400_000);
  const RESTORED_AT = new Date(NOW.getTime() + 120_000);

  it("carries the retention deadline only while trashed", () => {
    const { memo } = createMemo();
    const trashed = Memo.softDelete(memo, PURGE_AFTER, TRASHED_AT);

    expect(trashed.status).toBe("trashed");
    expect(trashed.trashedAt).toBe(TRASHED_AT);
    expect(trashed.purgeAfter).toBe(PURGE_AFTER);
    expect(trashed.version).toBe(1);

    const restored = Memo.restore(trashed, RESTORED_AT);
    expect(restored.status).toBe("active");
    expect(restored).not.toHaveProperty("purgeAfter");
    expect(restored).not.toHaveProperty("trashedAt");
    // S-TR-02: the memo returns to where it was, not to the top.
    expect(restored.postedAt).toBe(NOW);
    expect(restored.version).toBe(2);
  });
});

describe("Memo.reconstruct", () => {
  const ROW = {
    id: "memo-1",
    userId: USER_ID,
    body: "本文",
    latestRevisionNumber: 1,
    postedAt: NOW,
    version: 0,
    updatedAt: NOW,
    status: "active",
    trashedAt: null,
    purgeAfter: null,
  } as const;

  it("rebuilds an active row", () => {
    expect(Memo.reconstruct(ROW).status).toBe("active");
  });

  it("rebuilds a trashed row", () => {
    const memo = Memo.reconstruct({
      ...ROW,
      status: "trashed",
      trashedAt: NOW,
      purgeAfter: NOW,
    });
    expect(memo.status).toBe("trashed");
  });

  // Stored data that violates an invariant is drift, not invalid input:
  // adapters translate this into `SystemError(DataIntegrityError)`, never
  // into a client-visible business failure.
  it.each([
    ["an unknown status", { status: "archived" }],
    ["an active row carrying trash columns", { trashedAt: NOW }],
    ["a trashed row missing them", { status: "trashed" }],
    ["an empty body", { body: "" }],
    ["a revision number of zero", { latestRevisionNumber: 0 }],
  ])("wraps %s in a RehydrationError", (_label, patch) => {
    try {
      Memo.reconstruct({ ...ROW, ...patch });
    } catch (error) {
      expect(isRehydrationError(error)).toBe(true);
      return;
    }
    throw new Error("expected rehydration to reject");
  });
});

describe("MemoRevision.reconstruct", () => {
  const ROW = {
    memoId: "memo-1",
    revisionNumber: 1,
    actor: ACTOR,
    body: "本文",
    createdAt: NOW,
  } as const;

  it("rebuilds a stored revision", () => {
    expect(MemoRevision.reconstruct(ROW)).toEqual(ROW);
  });

  it.each([
    ["an empty body", { body: "" }],
    ["a revision number of zero", { revisionNumber: 0 }],
  ])("wraps %s in a RehydrationError", (_label, patch) => {
    try {
      MemoRevision.reconstruct({ ...ROW, ...patch });
    } catch (error) {
      expect(isRehydrationError(error)).toBe(true);
      return;
    }
    throw new Error("expected rehydration to reject");
  });
});

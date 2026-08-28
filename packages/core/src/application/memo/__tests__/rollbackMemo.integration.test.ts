import { isNotFoundError, isSystemError } from "@repo/core/application/errors";
import { isBusinessRuleError } from "@repo/core/domain/error";
import { describe, expect, it } from "vitest";
import { editMemo } from "../editMemo";
import { postMemo } from "../postMemo";
import { rollbackMemo } from "../rollbackMemo";
import {
  actorOf,
  applyAiEdit,
  capture,
  countRowsOf,
  indexedRowids,
  inUserDataStorage,
  markSearchEntry,
  PROJECTION_MARK,
  revisionRowsOf,
  searchIndexHits,
  trashMemo,
  withAccount,
} from "./helpers";

type SearchEntryRow = Readonly<{
  rowid: number;
  body: string;
  timestamp: number;
}>;

async function searchEntryOf(
  userId: string,
  id: string,
): Promise<SearchEntryRow | undefined> {
  return inUserDataStorage(
    userId,
    (storage) =>
      storage.sql
        .exec<SearchEntryRow>(
          "SELECT rowid, body, timestamp FROM search_entries WHERE id = ?",
          id,
        )
        .toArray()[0],
  );
}

async function memoBodyOf(
  userId: string,
  id: string,
): Promise<string | undefined> {
  return inUserDataStorage(
    userId,
    (storage) =>
      storage.sql
        .exec<{ body: string }>("SELECT body FROM memos WHERE id = ?", id)
        .toArray()[0]?.body,
  );
}

/** A memo whose revisions 1..3 read アルパカ / キリン / ゾウ. */
async function withThreeRevisions() {
  const account = await withAccount();
  const { container, userId } = account;
  const { memo } = await postMemo({
    container,
    input: { body: "アルパカの記録", actor: actorOf(userId) },
  });
  const second = await editMemo({
    container,
    input: {
      memoId: memo.id,
      body: "キリンの記録",
      expectedVersion: memo.version,
      actor: actorOf(userId),
    },
  });
  const third = await editMemo({
    container,
    input: {
      memoId: memo.id,
      body: "ゾウの記録",
      expectedVersion: second.memo.version,
      actor: actorOf(userId),
    },
  });
  return { ...account, memo: third.memo, postedAt: memo.postedAt };
}

describe("rollbackMemo (integration)", () => {
  it("stacks the old content as a new revision (TC-rollbackMemo-001)", async () => {
    const { container, userId, memo } = await withThreeRevisions();

    const result = await rollbackMemo({
      container,
      input: {
        memoId: memo.id,
        targetRevisionNumber: 1,
        actor: actorOf(userId),
      },
    });

    expect(result.result).toBe("rolledBack");
    expect(result.memo.body).toBe("アルパカの記録");
    expect(result.memo.latestRevisionNumber).toBe(4);
    // History is never rewound: 1..3 are all still there.
    const revisions = await revisionRowsOf(userId, memo.id);
    expect(revisions.map((row) => [row.revision_number, row.body])).toEqual([
      [1, "アルパカの記録"],
      [2, "キリンの記録"],
      [3, "ゾウの記録"],
      [4, "アルパカの記録"],
    ]);
    // memo writes no Outbox event: `spec/async/index.md` declares the User
    // Data DO's roster of event types as empty.
    await expect(countRowsOf(userId, "outbox_events")).resolves.toBe(0);
  });

  it("remakes the index and advances the version, leaving postedAt (TC-rollbackMemo-002)", async () => {
    const { container, userId, memo, postedAt } = await withThreeRevisions();

    const result = await rollbackMemo({
      container,
      input: {
        memoId: memo.id,
        targetRevisionNumber: 2,
        actor: actorOf(userId),
      },
    });

    expect(result.memo.version).toBe(memo.version + 1);
    expect(result.memo.postedAt).toEqual(postedAt);
    const revisions = await revisionRowsOf(userId, memo.id);
    expect(revisions[3]).toEqual({
      memo_id: memo.id,
      revision_number: 4,
      actor_type: "user",
      actor_connection_id: null,
      actor_client_name: null,
      body: "キリンの記録",
      created_at: result.memo.updatedAt.getTime(),
    });
    // What the index answers, not which statements were issued.
    await expect(searchIndexHits(userId, "キリン")).resolves.toEqual([memo.id]);
    await expect(searchIndexHits(userId, "ゾウの")).resolves.toEqual([]);
    await expect(indexedRowids(userId, "ゾウの")).resolves.toEqual([]);
  });

  // The index half is measured with a mark the projection would erase —
  // see TC-editMemo-004 for why comparing the entry cannot.
  it("writes nothing when the target already is the current body (TC-rollbackMemo-003)", async () => {
    const { container, userId } = await withAccount();
    const { memo } = await postMemo({
      container,
      input: { body: "唯一の本文", actor: actorOf(userId) },
    });
    await markSearchEntry(userId, memo.id);

    const result = await rollbackMemo({
      container,
      input: {
        memoId: memo.id,
        targetRevisionNumber: 1,
        actor: actorOf(userId),
      },
    });

    expect(result.result).toBe("unchanged");
    expect(result.memo.version).toBe(0);
    expect(result.memo.latestRevisionNumber).toBe(1);
    await expect(countRowsOf(userId, "memo_revisions")).resolves.toBe(1);
    await expect(searchEntryOf(userId, memo.id)).resolves.toMatchObject({
      body: PROJECTION_MARK,
    });
  });

  it("rolls back over an AI client's edit without asking (TC-rollbackMemo-004)", async () => {
    const { container, userId } = await withAccount();
    const { memo } = await postMemo({
      container,
      input: { body: "人が書いた本文", actor: actorOf(userId) },
    });
    await applyAiEdit(userId, memo.id, {
      body: "AI が書き換えた本文",
      clientName: "Claude Code",
    });

    const result = await rollbackMemo({
      container,
      input: {
        memoId: memo.id,
        targetRevisionNumber: 1,
        actor: actorOf(userId),
      },
    });

    // No conflict is reported and no `expectedVersion` was owed: the
    // explicit intent stands, and the AI's revision is kept.
    expect(result.result).toBe("rolledBack");
    expect(result.memo.body).toBe("人が書いた本文");
    const revisions = await revisionRowsOf(userId, memo.id);
    expect(
      revisions.map((row) => [row.revision_number, row.actor_type]),
    ).toEqual([
      [1, "user"],
      [2, "ai_client"],
      [3, "user"],
    ]);
  });

  it("does nothing when the latest revision is the target (TC-rollbackMemo-005)", async () => {
    const { container, userId, memo } = await withThreeRevisions();

    const result = await rollbackMemo({
      container,
      input: {
        memoId: memo.id,
        targetRevisionNumber: 3,
        actor: actorOf(userId),
      },
    });

    expect(result.result).toBe("unchanged");
    expect(result.memo.latestRevisionNumber).toBe(3);
    await expect(countRowsOf(userId, "memo_revisions")).resolves.toBe(3);
  });

  it("restores the first revision (TC-rollbackMemo-006)", async () => {
    const { container, userId, memo } = await withThreeRevisions();

    const result = await rollbackMemo({
      container,
      input: {
        memoId: memo.id,
        targetRevisionNumber: 1,
        actor: actorOf(userId),
      },
    });

    expect(result.memo.body).toBe("アルパカの記録");
  });

  it("reports a revision past the last one as not found (TC-rollbackMemo-007)", async () => {
    const { container, userId, memo } = await withThreeRevisions();

    const error = await capture(() =>
      rollbackMemo({
        container,
        input: {
          memoId: memo.id,
          targetRevisionNumber: 4,
          actor: actorOf(userId),
        },
      }),
    );

    expect(isNotFoundError(error) && error.code).toBe(
      "MEMO_REVISION_NOT_FOUND",
    );
    await expect(countRowsOf(userId, "memo_revisions")).resolves.toBe(3);
  });

  it("reports an absent memo as not found (TC-rollbackMemo-009)", async () => {
    const { container, userId } = await withAccount();

    const error = await capture(() =>
      rollbackMemo({
        container,
        input: {
          memoId: "memo-gone",
          targetRevisionNumber: 1,
          actor: actorOf(userId),
        },
      }),
    );

    expect(isNotFoundError(error) && error.code).toBe("MEMO_NOT_FOUND");
  });

  it("reports a trashed memo as not found (TC-rollbackMemo-010)", async () => {
    const { container, userId, memo } = await withThreeRevisions();
    await trashMemo(userId, memo.id);

    const error = await capture(() =>
      rollbackMemo({
        container,
        input: {
          memoId: memo.id,
          targetRevisionNumber: 1,
          actor: actorOf(userId),
        },
      }),
    );

    // A trashed memo's history is readable but not editable, so this is
    // the one place the two read paths must not be swapped.
    expect(isNotFoundError(error) && error.code).toBe("MEMO_NOT_FOUND");
  });

  it("reports another user's memo as not found (TC-rollbackMemo-011)", async () => {
    const stranger = await withThreeRevisions();
    const { container, userId } = await withAccount();

    const error = await capture(() =>
      rollbackMemo({
        container,
        input: {
          memoId: stranger.memo.id,
          targetRevisionNumber: 1,
          actor: actorOf(userId),
        },
      }),
    );

    expect(isNotFoundError(error) && error.code).toBe("MEMO_NOT_FOUND");
    await expect(countRowsOf(stranger.userId, "memo_revisions")).resolves.toBe(
      3,
    );
  });

  it("refuses an empty memoId (TC-rollbackMemo-013)", async () => {
    const { container, userId } = await withAccount();

    const error = await capture(() =>
      rollbackMemo({
        container,
        input: {
          memoId: "",
          targetRevisionNumber: 1,
          actor: actorOf(userId),
        },
      }),
    );

    expect(isBusinessRuleError(error) && error.code).toBe("MEMO_INVALID_ID");
  });

  /**
   * TC-rollbackMemo-016. The failure has to land **after** the memo row
   * and its index entry were rewritten, or the rollback being asserted
   * would have nothing to undo — so it is provoked with a revision row
   * already occupying the number this rollback is about to take, rather
   * than by taking the table away (which would fail on the read before
   * anything was written).
   */
  it("rolls the body, the revision and the index back together (TC-rollbackMemo-016)", async () => {
    const { container, userId, memo } = await withThreeRevisions();
    await inUserDataStorage(userId, (storage) => {
      storage.sql.exec(
        `INSERT INTO memo_revisions (
           memo_id, revision_number, actor_type,
           actor_connection_id, actor_client_name, body, created_at
         ) VALUES (?, 4, 'user', NULL, NULL, '先客', ?)`,
        memo.id,
        Date.now(),
      );
    });

    const error = await capture(() =>
      rollbackMemo({
        container,
        input: {
          memoId: memo.id,
          targetRevisionNumber: 1,
          actor: actorOf(userId),
        },
      }),
    );

    expect(isSystemError(error) && error.code).toBe("DATABASE_ERROR");
    await expect(memoBodyOf(userId, memo.id)).resolves.toBe("ゾウの記録");
    await expect(searchIndexHits(userId, "ゾウの")).resolves.toEqual([memo.id]);
    await expect(indexedRowids(userId, "アルパカ")).resolves.toEqual([]);
  });
});

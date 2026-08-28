import { isNotFoundError, isSystemError } from "@repo/core/application/errors";
import { isBusinessRuleError } from "@repo/core/domain/error";
import { describe, expect, it } from "vitest";
import { editMemo } from "../editMemo";
import { postMemo } from "../postMemo";
import {
  actorOf,
  applyAiEdit,
  capture,
  countRowsOf,
  hideTable,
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
  id: string;
  type: string;
  title: string;
  body: string;
  timestamp: number;
  source_ids: string;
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
          "SELECT rowid, id, type, title, body, timestamp, source_ids FROM search_entries WHERE id = ?",
          id,
        )
        .toArray()[0],
  );
}

async function memoRowOf(userId: string, id: string) {
  return inUserDataStorage(
    userId,
    (storage) =>
      storage.sql
        .exec<{
          body: string;
          version: number;
          latest_revision_number: number;
        }>(
          "SELECT body, version, latest_revision_number FROM memos WHERE id = ?",
          id,
        )
        .toArray()[0],
  );
}

describe("editMemo (integration)", () => {
  it("stacks a revision and advances the version (TC-editMemo-001)", async () => {
    const { container, userId } = await withAccount();
    const { memo } = await postMemo({
      container,
      input: { body: "最初の本文", actor: actorOf(userId) },
    });

    const result = await editMemo({
      container,
      input: {
        memoId: memo.id,
        body: "書き換えた本文",
        expectedVersion: memo.version,
        actor: actorOf(userId),
      },
    });

    expect(result.result).toBe("saved");
    expect("conflict" in result).toBe(false);
    expect(result.memo.body).toBe("書き換えた本文");
    expect(result.memo.version).toBe(1);
    expect(result.memo.latestRevisionNumber).toBe(2);
    // memo writes no Outbox event: `spec/async/index.md` declares the User
    // Data DO's roster of event types as empty.
    await expect(countRowsOf(userId, "outbox_events")).resolves.toBe(0);
  });

  /**
   * TC-editMemo-002. The index half is asserted as what a search *finds*:
   * an external-content FTS5 table left holding the old terms raises
   * nothing and still answers for the row, so only a query tells the
   * difference — never the statements that were issued.
   */
  it("records the revision and remakes the index entry in the same transaction", async () => {
    const { container, userId } = await withAccount();
    const { memo } = await postMemo({
      container,
      input: { body: "アルパカの観察記録", actor: actorOf(userId) },
    });

    const result = await editMemo({
      container,
      input: {
        memoId: memo.id,
        body: "キリンの観察記録",
        expectedVersion: memo.version,
        actor: actorOf(userId),
      },
    });

    const revisions = await revisionRowsOf(userId, memo.id);
    expect(revisions.map((row) => row.revision_number)).toEqual([1, 2]);
    expect(revisions[1]).toEqual({
      memo_id: memo.id,
      revision_number: 2,
      actor_type: "user",
      actor_connection_id: null,
      actor_client_name: null,
      body: "キリンの観察記録",
      created_at: result.memo.updatedAt.getTime(),
    });

    await expect(searchIndexHits(userId, "キリン")).resolves.toEqual([memo.id]);
    await expect(searchIndexHits(userId, "アルパカ")).resolves.toEqual([]);
    // Asked of the index alone as well: a stale term over a surviving
    // entry is invisible through the join, which is exactly the failure
    // the external-content delete command exists to prevent.
    await expect(indexedRowids(userId, "アルパカ")).resolves.toEqual([]);
  });

  it("leaves postedAt where it was (TC-editMemo-003)", async () => {
    const { container, userId } = await withAccount();
    const { memo } = await postMemo({
      container,
      input: { body: "位置は動かない", actor: actorOf(userId) },
    });

    const result = await editMemo({
      container,
      input: {
        memoId: memo.id,
        body: "本文だけ変わる",
        expectedVersion: memo.version,
        actor: actorOf(userId),
      },
    });

    expect(result.memo.postedAt).toEqual(memo.postedAt);
    expect(result.memo.updatedAt.getTime()).toBeGreaterThanOrEqual(
      memo.updatedAt.getTime(),
    );
  });

  /**
   * TC-editMemo-004.
   *
   * **The index half is measured with a mark the projection would erase.**
   * Re-running `upsertSearchEntry` for an unchanged memo keeps the same
   * rowid and writes back the same text, so comparing the entry before and
   * after cannot tell a projection that ran from one that did not; a
   * sentinel written into the column the projection owns can, because only
   * a re-run overwrites it.
   */
  it("writes nothing when the body is unchanged (TC-editMemo-004)", async () => {
    const { container, userId } = await withAccount();
    const { memo } = await postMemo({
      container,
      input: { body: "そのままの本文", actor: actorOf(userId) },
    });
    await markSearchEntry(userId, memo.id);

    const result = await editMemo({
      container,
      input: {
        memoId: memo.id,
        body: "そのままの本文",
        expectedVersion: memo.version,
        actor: actorOf(userId),
      },
    });

    expect(result.result).toBe("unchanged");
    expect("conflict" in result).toBe(false);
    expect(result.memo.version).toBe(0);
    expect(result.memo.latestRevisionNumber).toBe(1);
    await expect(countRowsOf(userId, "memo_revisions")).resolves.toBe(1);
    await expect(searchEntryOf(userId, memo.id)).resolves.toMatchObject({
      body: PROJECTION_MARK,
    });
  });

  it("answers conflict for an AI client's interleaved edit, writing nothing (TC-editMemo-006)", async () => {
    const { container, userId } = await withAccount();
    const { memo } = await postMemo({
      container,
      input: { body: "人が書いた本文", actor: actorOf(userId) },
    });
    const aiRevisionNumber = await applyAiEdit(userId, memo.id, {
      body: "AI が書き換えた本文",
      clientName: "Claude Code",
    });

    const result = await editMemo({
      container,
      input: {
        memoId: memo.id,
        body: "自分の続き",
        expectedVersion: memo.version,
        actor: actorOf(userId),
      },
    });

    expect(result.result).toBe("conflict");
    if (result.result !== "conflict") throw new Error("expected a conflict");
    expect(result.memo.body).toBe("AI が書き換えた本文");
    expect(result.conflict).toEqual({
      currentBody: "AI が書き換えた本文",
      currentVersion: 1,
      latestRevision: {
        revisionNumber: aiRevisionNumber,
        actor: { kind: "aiClient", clientName: "Claude Code" },
        createdAt: expect.any(Date),
      },
    });
    // Nothing was written: the reader's text is not in the memo and no
    // revision was stacked for it.
    await expect(memoRowOf(userId, memo.id)).resolves.toMatchObject({
      body: "AI が書き換えた本文",
      version: 1,
      latest_revision_number: 2,
    });
    await expect(countRowsOf(userId, "memo_revisions")).resolves.toBe(2);
  });

  it("re-applies on top of the newer state when saved anyway (TC-editMemo-007)", async () => {
    const { container, userId } = await withAccount();
    const { memo } = await postMemo({
      container,
      input: { body: "人が書いた本文", actor: actorOf(userId) },
    });
    await applyAiEdit(userId, memo.id, {
      body: "AI が書き換えた本文",
      clientName: "Claude Code",
    });
    const conflicted = await editMemo({
      container,
      input: {
        memoId: memo.id,
        body: "自分の続き",
        expectedVersion: memo.version,
        actor: actorOf(userId),
      },
    });
    if (conflicted.result !== "conflict")
      throw new Error("expected a conflict");
    const conflict = conflicted.conflict;

    const result = await editMemo({
      container,
      input: {
        memoId: memo.id,
        body: "自分の続き",
        expectedVersion: conflict.currentVersion,
        actor: actorOf(userId),
      },
    });

    expect(result.result).toBe("saved");
    expect(result.memo.body).toBe("自分の続き");
    expect(result.memo.latestRevisionNumber).toBe(3);
    // The AI's edit is still in the history rather than overwritten.
    const revisions = await revisionRowsOf(userId, memo.id);
    expect(revisions.map((row) => [row.revision_number, row.body])).toEqual([
      [1, "人が書いた本文"],
      [2, "AI が書き換えた本文"],
      [3, "自分の続き"],
    ]);
  });

  it("names a human when another session got there first (TC-editMemo-008)", async () => {
    const { container, userId } = await withAccount();
    const { memo } = await postMemo({
      container,
      input: { body: "最初の本文", actor: actorOf(userId) },
    });
    await editMemo({
      container,
      input: {
        memoId: memo.id,
        body: "別セッションの編集",
        expectedVersion: memo.version,
        actor: actorOf(userId),
      },
    });

    const result = await editMemo({
      container,
      input: {
        memoId: memo.id,
        body: "こちらの編集",
        expectedVersion: memo.version,
        actor: actorOf(userId),
      },
    });

    expect(result.result).toBe("conflict");
    if (result.result !== "conflict") throw new Error("expected a conflict");
    expect(result.conflict.latestRevision.actor).toEqual({ kind: "user" });
    expect(result.conflict.currentVersion).toBe(1);
  });

  it("reports an absent memo as not found (TC-editMemo-013)", async () => {
    const { container, userId } = await withAccount();

    const error = await capture(() =>
      editMemo({
        container,
        input: {
          memoId: "memo-absent",
          body: "書けない",
          expectedVersion: 0,
          actor: actorOf(userId),
        },
      }),
    );

    expect(isNotFoundError(error) && error.code).toBe("MEMO_NOT_FOUND");
  });

  it("reports a trashed memo as not found (TC-editMemo-014)", async () => {
    const { container, userId } = await withAccount();
    const { memo } = await postMemo({
      container,
      input: { body: "ゴミ箱行き", actor: actorOf(userId) },
    });
    await trashMemo(userId, memo.id);

    const error = await capture(() =>
      editMemo({
        container,
        input: {
          memoId: memo.id,
          body: "編集できない",
          expectedVersion: memo.version,
          actor: actorOf(userId),
        },
      }),
    );

    expect(isNotFoundError(error) && error.code).toBe("MEMO_NOT_FOUND");
  });

  it("reports another user's memo as not found (TC-editMemo-015)", async () => {
    const stranger = await withAccount();
    const { memo } = await postMemo({
      container: stranger.container,
      input: { body: "他人のメモ", actor: actorOf(stranger.userId) },
    });
    const { container, userId } = await withAccount();

    const error = await capture(() =>
      editMemo({
        container,
        input: {
          memoId: memo.id,
          body: "覗けない",
          expectedVersion: memo.version,
          actor: actorOf(userId),
        },
      }),
    );

    expect(isNotFoundError(error) && error.code).toBe("MEMO_NOT_FOUND");
    // The stranger's memo is untouched, which is the half a `notFound`
    // alone would not prove.
    await expect(memoRowOf(stranger.userId, memo.id)).resolves.toMatchObject({
      body: "他人のメモ",
      version: 0,
    });
  });

  it("refuses an empty memoId (TC-editMemo-016)", async () => {
    const { container, userId } = await withAccount();

    const error = await capture(() =>
      editMemo({
        container,
        input: {
          memoId: "",
          body: "書けない",
          expectedVersion: 0,
          actor: actorOf(userId),
        },
      }),
    );

    expect(isBusinessRuleError(error) && error.code).toBe("MEMO_INVALID_ID");
  });

  it.each([
    ["negative", -1],
    ["fractional", 1.5],
  ])("refuses a %s expectedVersion (TC-editMemo-017)", async (_label, raw) => {
    const { container, userId } = await withAccount();
    const { memo } = await postMemo({
      container,
      input: { body: "版は整数", actor: actorOf(userId) },
    });

    const error = await capture(() =>
      editMemo({
        container,
        input: {
          memoId: memo.id,
          body: "書き換え",
          expectedVersion: raw,
          actor: actorOf(userId),
        },
      }),
    );

    expect(isBusinessRuleError(error) && error.code).toBe("INVALID_VERSION");
    await expect(countRowsOf(userId, "memo_revisions")).resolves.toBe(1);
  });

  /**
   * TC-editMemo-019. `memo_revisions` is the table taken away rather than
   * `memos`, because the claim worth making is that the row and the index
   * entry — both already rewritten by the time the revision insert fails —
   * are back as they were afterwards.
   */
  it("rolls the body, the revision and the index back together (TC-editMemo-019)", async () => {
    const { container, userId } = await withAccount();
    const { memo } = await postMemo({
      container,
      input: { body: "アルパカの観察記録", actor: actorOf(userId) },
    });
    await hideTable(userId, "memo_revisions");

    const error = await capture(() =>
      editMemo({
        container,
        input: {
          memoId: memo.id,
          body: "キリンの観察記録",
          expectedVersion: memo.version,
          actor: actorOf(userId),
        },
      }),
    );

    expect(isSystemError(error) && error.code).toBe("DATABASE_ERROR");
    await expect(memoRowOf(userId, memo.id)).resolves.toMatchObject({
      body: "アルパカの観察記録",
      version: 0,
      latest_revision_number: 1,
    });
    await expect(searchIndexHits(userId, "アルパカ")).resolves.toEqual([
      memo.id,
    ]);
    await expect(indexedRowids(userId, "キリン")).resolves.toEqual([]);
  });
});

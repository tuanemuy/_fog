import { isSystemError } from "@repo/core/application/errors";
import { isBusinessRuleError } from "@repo/core/domain/error";
import { Actor, UserId } from "@repo/core/domain/identity/valueObject";
import { describe, expect, it } from "vitest";
import { postMemo } from "../postMemo";
import {
  capture,
  countRowsOf,
  indexedRowids,
  inUserDataStorage,
  searchIndexHits,
  withAccount,
} from "./helpers";

function actorOf(userId: string) {
  return Actor.user(UserId.create(userId));
}

describe("postMemo (integration)", () => {
  it("returns the posted memo at version 0 with its first revision number (TC-postMemo-001)", async () => {
    const { container, userId } = await withAccount();
    const before = Date.now();

    const { memo } = await postMemo({
      container,
      input: { body: "今日の気づき", actor: actorOf(userId) },
    });

    expect(memo.body).toBe("今日の気づき");
    expect(memo.latestRevisionNumber).toBe(1);
    expect(memo.version).toBe(0);
    expect(memo.postedAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(memo.postedAt).toEqual(memo.updatedAt);
  });

  it("records the first revision in the same unit of work (TC-postMemo-002)", async () => {
    const { container, userId } = await withAccount();

    const { memo } = await postMemo({
      container,
      input: { body: "初版を伴って生まれる", actor: actorOf(userId) },
    });

    const revisions = await inUserDataStorage(userId, (storage) =>
      storage.sql
        .exec<{
          revision_number: number;
          actor_type: string;
          actor_connection_id: string | null;
          actor_client_name: string | null;
          body: string;
          created_at: number;
        }>("SELECT * FROM memo_revisions WHERE memo_id = ?", memo.id)
        .toArray(),
    );

    expect(revisions).toEqual([
      {
        memo_id: memo.id,
        revision_number: 1,
        actor_type: "user",
        actor_connection_id: null,
        actor_client_name: null,
        body: "初版を伴って生まれる",
        created_at: memo.postedAt.getTime(),
      },
    ]);
  });

  // TC-postMemo-003. The assertion is what a search *finds*, not which
  // statements were issued: an index written the wrong way raises nothing
  // and still returns the row, so only a query can tell the difference.
  it("makes the memo findable through the index immediately after posting", async () => {
    const { container, userId } = await withAccount();

    const { memo } = await postMemo({
      container,
      input: { body: "検索対象になる本文", actor: actorOf(userId) },
    });

    await expect(searchIndexHits(userId, "検索対象")).resolves.toEqual([
      memo.id,
    ]);
    const entry = await inUserDataStorage(
      userId,
      (storage) =>
        storage.sql
          .exec<{
            id: string;
            type: string;
            topic_id: string | null;
            title: string;
            timestamp: number;
            source_ids: string;
          }>("SELECT * FROM search_entries WHERE id = ?", memo.id)
          .toArray()[0],
    );
    expect(entry?.type).toBe("memo");
    expect(entry?.topic_id).toBeNull();
    expect(entry?.title).toBe("");
    expect(entry?.timestamp).toBe(memo.postedAt.getTime());
    expect(entry?.source_ids).toBe("[]");
  });

  it("stores the body as typed, padding included (TC-postMemo-004 / 005)", async () => {
    const { container, userId } = await withAccount();

    const { memo } = await postMemo({
      container,
      input: {
        body: "  # 前後空白あり\n- 項目  ",
        actor: actorOf(userId),
      },
    });

    const stored = await inUserDataStorage(
      userId,
      (storage) =>
        storage.sql
          .exec<{ body: string }>(
            "SELECT body FROM memos WHERE id = ?",
            memo.id,
          )
          .toArray()[0]?.body,
    );
    expect(stored).toBe("  # 前後空白あり\n- 項目  ");
  });

  it.each([
    ["empty", "", "MEMO_EMPTY_BODY"],
    ["whitespace only", "   ", "MEMO_EMPTY_BODY"],
    ["over the ceiling", "a".repeat(10_001), "MEMO_BODY_TOO_LONG"],
  ])(
    "refuses a %s body and writes nothing (TC-postMemo-008 / 009 / 010)",
    async (_label, body, code) => {
      const { container, userId } = await withAccount();

      const error = await capture(() =>
        postMemo({
          container,
          input: { body, actor: actorOf(userId) },
        }),
      );

      expect(isBusinessRuleError(error) && error.code).toBe(code);
      await expect(countRowsOf(userId, "memos")).resolves.toBe(0);
      await expect(countRowsOf(userId, "search_entries")).resolves.toBe(0);
    },
  );

  // TC-postMemo-012: the "do not stack an identical body" rule is about
  // editing one memo, and says nothing about two memos that read alike.
  it("keeps two identical bodies as two memos", async () => {
    const { container, userId } = await withAccount();
    const input = {
      body: "同じ本文を二回投稿する",
      actor: actorOf(userId),
    };

    const first = await postMemo({ container, input });
    const second = await postMemo({ container, input });

    expect(first.memo.id).not.toBe(second.memo.id);
    await expect(countRowsOf(userId, "memos")).resolves.toBe(2);
    await expect(searchIndexHits(userId, "同じ本文")).resolves.toEqual(
      [first.memo.id, second.memo.id].sort(),
    );
  });

  /**
   * TC-postMemo-013. `memo_revisions` is the table taken away rather than
   * `memos`, because the interesting claim is that the memo row and the
   * index entry — both already written by the time the revision fails —
   * are gone again afterwards. Removing `memos` instead would fail on the
   * first statement and prove nothing about the rollback.
   *
   * The index is asked on its own rather than through `search_entries`:
   * the failure worth catching is the one where only the `search_fts`
   * write escapes the transaction, and a join would answer `[]` for that
   * too, since the entry it needs is exactly what rolled back.
   */
  it("rolls the memo, the revision and the index entry back together", async () => {
    const { container, userId } = await withAccount();
    await inUserDataStorage(userId, (storage) => {
      storage.sql.exec("ALTER TABLE memo_revisions RENAME TO revisions_hidden");
    });

    const error = await capture(() =>
      postMemo({
        container,
        input: { body: "巻き戻る本文", actor: actorOf(userId) },
      }),
    );

    expect(isSystemError(error)).toBe(true);
    expect(isSystemError(error) && error.code).toBe("DATABASE_ERROR");
    await expect(countRowsOf(userId, "memos")).resolves.toBe(0);
    await expect(countRowsOf(userId, "search_entries")).resolves.toBe(0);
    await expect(indexedRowids(userId, "巻き戻る")).resolves.toEqual([]);
  });
});

# PR Review #008 — [実装] タイムライン: メモ投稿・閲覧・絞り込み・日付ジャンプ (#2)

**PR:** #88
**Date:** 2026-08-26
**Round:** 8回目（**確認ラウンド** — General Review 1体。休止した3観点を全復帰させる代わりの横断確認）

## Summary

- Blockers: 0
- Warnings: 0
- Verdict: **APPROVED（完了）**

## レイヤー別ファイル

- General Review: review-008-general.md（B: 0 / W: 0）

## シナリオの縦方向の成立確認

- **S-TL-01（メモを投稿する）: 成立** — コンポーザー `<form action>` → `postMemoFn` → `postMemo` usecase（id 採番）→ `MemoGateway` → DO の `postMemo`（VO 再構築＝検証2点目）→ 同期 `runUnitOfWork` で `memos` + `memo_revisions` + `search_entries` / `search_fts` → SQLite。エラーは値エンベロープ → `extractSerializedError` → 日本語表示まで通る
- **S-TL-02（タイムラインを閲覧する）: 成立** — `validateSearch` → 未解決 promise 転送 → `<Suspense>` + `TimelineSkeleton` → `TimelineFeed` → `getTimeline` → `findTimelinePage`（`memos_timeline_idx` に載ることを `EXPLAIN QUERY PLAN` が固定）→ 島が日付グルーピング＋センチネルで継続
- **S-TL-03（絞り込み・日付ジャンプ）: 成立** — URL 3値 → `toTimelineView` の排他直和 → `showMemoInTimeline` / `jumpToDate` / `getTimeline` → `LIKE ESCAPE`（FTS5 不使用）／`resolveAnchor` の二段規則。UI の `dayJumpAnchor` とリポジトリの距離式が一致することを式で突き合わせ済み

## 受け入れ基準の充足確認

**AC-1〜AC-7 のうち充足 7/7**（未充足なし）。

- AC-6 は `search_entries` / `search_fts` への SQL がリポジトリ全体で `projection.ts` と DDL のみ（他はテストの検証クエリ）であることを grep で確認
- AC-7 は実測: `pnpm typecheck` 通過、`pnpm lint` / `pnpm format:check` ともに 0 fixes、`pnpm test` は unit 1145 / integration 328 すべて green

## 指摘一覧

なし。

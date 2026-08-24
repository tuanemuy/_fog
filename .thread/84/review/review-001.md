# PR Review #001 — [修正] claim の SELECT が実行可能集合の索引を選ぶようにする (#84)

**PR:** #86
**Date:** 2026-08-25
**Round:** 1回目

## Summary

- Blockers: 3（重複を1件に畳むと 2）
- Warnings: 5（重複を1件に畳むと 4）
- Verdict: **BLOCKED**

## レイヤー別ファイル

- Adapter / Infrastructure: review-001-adapter.md（B: 1 / W: 3）
- Documentation / 断定の真偽: review-001-docs.md（B: 2 / W: 2）

## カバレッジ

- 確認申告ゼロのファイル: なし（両観点とも一覧10件すべてを「確認」で申告）

## 指摘一覧

- [B-001] `rowRunner.ts:claimRows/JSDoc帰属` — `claimCandidatesQuery` を JSDoc と宣言のあいだへ差し込んだため `claimRows` の doc が空（両観点が独立に TS checker で実測。AC-13 未達）
- [B-002] `.thread/84/plan.md:P-001/追跡漏れ` — spec 側整備 Issue が未起票（docs B-002 / adapter W-003 の同一指摘）
- [W-001] `rowRunner.integration.test.ts:next_run_at/アサーション強度` — 部分一致が SEARCH 行全部の連結に掛かり期待索引名の行に限定されていない（adapter W-001。AC-3）
- [W-002] `schema/plan.ts:実測マトリクス/ドキュメント複製` — マトリクスが3箇所へ全文複製され整合を守る機構が無い（adapter W-002）
- [W-003] `rowRunner.integration.test.ts:10-11/断定の射程` — 「only」が無限定で再武装アサーションの検知を無視（docs W-001）
- [W-004] `docs/runtime_cloudflare.md:907/未改訂の派生記述` — 「proportional to the backlog」が `:904` の「runnable ∧ due」と食い違う（docs W-002）

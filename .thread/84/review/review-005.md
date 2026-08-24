# PR Review #005 — [修正] claim の SELECT が実行可能集合の索引を選ぶようにする (#84)

**PR:** #86
**Date:** 2026-08-25
**Round:** 5回目

## Summary

- Blockers: 1
- Warnings: 0
- Verdict: **BLOCKED**

## レイヤー別ファイル

- Adapter / Infrastructure: review-005-adapter.md（B: 1 / W: 0）
- Documentation / 断定の真偽: review-005-docs.md（B: 0 / W: 0）

## カバレッジ

- 確認申告ゼロのファイル: `.thread/84/review/*` — Phase 7 で削除される中間成果物のため意図的な除外
- `.thread/84/steps.md` / `testing.md` は adapter 観点が部分確認・docs 観点が観点外と申告。いずれも計画側の成果物で、受け入れ基準の判定材料は plan.md にある。追加レビュアーは立てない
- それ以外はすべて確認申告あり

## docs 観点の検証結果

7.2 節の表11行を DDL / SQL 文を1シナリオずつ書き換えて**全行実測し、11行すべてがセルと一致**。両列 green の3行が書き換えの残存による偽の緑でないことも前後で確認。`spec/` 不変（AC-7）、`spec/database/index.md:457` / `:564` / `:1026` / `:1029` が実測プランにより真であることも確認済み。**指摘ゼロ。**

## 指摘一覧

- [B-001] `rowRunner.integration.test.ts:92-101/検知力` — EQP の補助条件が「due の上限が索引制約から落ちたこと」を検知せず、`docs/runtime_cloudflare.md` 12.5 が名指しした保証（走査は「実行可能集合 ∧ due」に比例）を支えていない。文中に `next_run_at` の項が2つ（`IS NOT NULL` 由来の下限と due 由来の上限）あるため、部分一致 `next_run_at` は下限だけで満たされる。DO プールで実測: due を索引制約から外した形でも2ケースとも緑

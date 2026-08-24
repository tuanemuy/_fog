# PR Review #002 — [修正] claim の SELECT が実行可能集合の索引を選ぶようにする (#84)

**PR:** #86
**Date:** 2026-08-25
**Round:** 2回目

## Summary

- Blockers: 2（重複を1件に畳むと 1）
- Warnings: 4
- Verdict: **BLOCKED**

## レイヤー別ファイル

- Adapter / Infrastructure: review-002-adapter.md（B: 1 / W: 1）
- Documentation / 断定の真偽: review-002-docs.md（B: 1 / W: 3）

## カバレッジ

- 確認申告ゼロのファイル: `.thread/84/review/*`（5件）— レビューの中間成果物で Phase 7 で削除されるため、両観点にスキップを明示的に許可した意図的な除外。追加レビュアーは立てない
- それ以外の10件はすべて両観点が「確認」で申告

## 指摘一覧

- [B-001] `rowRunner.integration.test.ts:14-16/断定の帰属` — 「索引の削除・改名では本テストは赤にならない」が実測で偽（両観点が独立に DO プールで `DROP INDEX` / 改名を実測し、2ケースとも赤を確認）。1周目の修正で入れた断定
- [W-001] `rowRunner.ts:RowTableDescriptor/JSDoc の射程` — 「いずれかの field を `string` へ広げると補間の安全性が壊れる」が、補間されない `completedStatus` / `failedStatus`（実際はバインド）まで含む（adapter W-001）
- [W-002] `docs/runtime_cloudflare.md:439/射程の広げすぎ` — 「EQP アサーションだけが検知する」3種のうち `a deleted redundant term` は claim 側では検知されない（docs W-001）
- [W-003] `rowRunner.ts:191-193/1表ぶんの述語` — 2表共有の JSDoc が `*_runnable_idx` の述語を `jobs` の実体だけで書いている（docs W-002）
- [W-004] `schema.integration.test.ts:51-58/案内の追随漏れ` — 「どのプランになるかは `alarmSchedule.integration.test.ts`」が2本目の追加後も1本目だけを指す（docs W-003）

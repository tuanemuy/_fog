# PR Review #006 — [修正] claim の SELECT が実行可能集合の索引を選ぶようにする (#84)

**PR:** #86
**Date:** 2026-08-25
**Round:** 6回目

## Summary

- Blockers: 1
- Warnings: 2
- Verdict: **BLOCKED**

## 起動した観点

- Adapter / Infrastructure: review-006-adapter.md（B: 1 / W: 2）
- Documentation / 断定の真偽: **休止**（R5 で fix ゼロ）

## カバレッジ

- 確認申告ゼロのファイル: `.thread/84/review/*` — Phase 7 で削除される中間成果物のため意図的な除外
- それ以外の10件はすべて確認申告あり

## 指摘一覧

- [B-001] `Limits:検知しているのは索引名だけ/断定の非限定` — 「検知しているのは選ばれた索引名だけ」という断定が、同ファイル3本目の `next_run_at<` アサーション（索引**制約**を見る）と実測に反する。`rowRunner.integration.test.ts:29-30,47-50` / `schema/plan.ts:118-121` / `docs/runtime_cloudflare.md:457,459` の3箇所にあり、`docs` 12.5 の `:921` とは同一文書内で矛盾。ADR-009 が禁じた形式の4回目
- [W-001] `rowRunner.integration.test.ts:100-105/SEARCH 行スコープの理由づけ` — 理由づけが `next_run_at<` へ狭めた現在の綴りでは未実測かつ実測に反する（ブロード照合時代の残骸）
- [W-002] `rowRunner.integration.test.ts:90/not.toContain("SCAN") の形骸化` — この文形では単独赤になる変異が1つも無い（コメントは "secondary only" と断っており偽ではないので対応は任意）

# PR Review #003 — [修正] claim の SELECT が実行可能集合の索引を選ぶようにする (#84)

**PR:** #86
**Date:** 2026-08-25
**Round:** 3回目

## Summary

- Blockers: 2（重複を1件に畳むと 1）
- Warnings: 4（重複を1件に畳むと 3）
- Verdict: **BLOCKED**

## レイヤー別ファイル

- Adapter / Infrastructure: review-003-adapter.md（B: 1 / W: 2）
- Documentation / 断定の真偽: review-003-docs.md（B: 1 / W: 2）

## カバレッジ

- 確認申告ゼロのファイル: `.thread/84/review/*`（8件）— レビューの中間成果物で Phase 7 で削除されるため、両観点にスキップを明示的に許可した意図的な除外
- それ以外の10件はすべて両観点が「確認」で申告

## 指摘一覧

- [B-001] `docs/runtime_cloudflare.md:439/未実測の断定` — 「each of those two changes turns both assertions red」が索引を限定しておらず、`*_lease_idx` に対しては claim アサーションが緑のまま（両観点が独立に DO プールで実測）。同文書 `:449` の表・`schema/plan.ts:116` と食い違い、progress.md にも裏取りが無い。2周目の修正で入れた断定
- [W-001] `rowRunner.integration.test.ts:95-100/コメントの事実誤り` — 「`USE TEMP B-TREE FOR ORDER BY` の行に列名が出る」が PR 自身の記録出力でも sqlite3 3.51.0 でも成立しない（adapter W-001）
- [W-002] `docs/runtime_cloudflare.md:441/行番号参照` — 参照 `rowRunner.integration.test.ts:88-96` が説明対象の部分一致実装を含まない（adapter W-002 / docs W-001 の同一指摘）
- [W-003] `rowRunner.integration.test.ts:21-25/断定の射程` — 「A narrowed partial predicate is shared ground too」が直後の自分の1例目（`status = 'pending'` は caught here alone）と食い違う（docs W-002）

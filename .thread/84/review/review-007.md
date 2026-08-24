# PR Review #007 — [修正] claim の SELECT が実行可能集合の索引を選ぶようにする (#84)

**PR:** #86
**Date:** 2026-08-25
**Round:** 7回目

## Summary

- Blockers: 1
- Warnings: 2
- Verdict: **BLOCKED**

## 起動した観点

- Adapter / Infrastructure: review-007-adapter.md（B: 1 / W: 2）
- Documentation / 断定の真偽: **休止**（R5 で fix ゼロ）

## カバレッジ

- 確認申告ゼロのファイル: `.thread/84/progress.md` / `steps.md` / `testing.md`（adapter 観点が「実測記録・手順書で観点外」とスキップ申告）、`.thread/84/review/*`（Phase 7 で削除）
- コード・docs の5件はすべて確認申告あり
- スキップされた3件のうち `progress.md` は AC-9 の判定材料だが、adapter 観点が「DO プール上で測り直して裏取り済み」と申告しており、実質的な確認は行われている。追加レビュアーは立てない

## adapter 観点の検証結果

claim の6発行形 × 索引定義6パターンを DO プール上で実測。**索引名アサーションと `next_run_at<` アサーションは実際に検知力を持ち、コード・runbook の断定は事実としてはすべて実測と一致**。DDL 不変、統合テスト 17 files / 232 tests 緑。

つまり今ラウンドの指摘は「断定が偽」ではなく「**規則と実装が食い違っている**」型である。

## 指摘一覧

- [B-001] `ADR-010:規則と実装の食い違い` — ADR-010 が禁じた「ガードの検知範囲」の記述がコード側コメントに3ブロック残っており、同一 PR 内で規則が偽になっている（R6 が落としたのは負の全称6文だけで、狭め方マトリクス本体は据え置いた）。`schema/plan.ts` / 両 EQP テスト / `rowRunner.ts`
- [W-001] `両EQPテスト:削除の副作用/指示語の宙吊り` — 「cannot carry **that** on its own」の先行詞が R6 の削除で消えている（`alarmSchedule.integration.test.ts:129-137` / `rowRunner.integration.test.ts:26-33`）
- [W-002] `.thread/84/adr.md:ADR-009 と ADR-010 の矛盾` — ADR-009 末尾の「射程は 7.2 に限る（コード側コメントには掛けない）」という免除と、ADR-010 の禁止が矛盾したまま並んでいる

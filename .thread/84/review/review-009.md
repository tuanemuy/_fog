# PR Review #009 — [修正] claim の SELECT が実行可能集合の索引を選ぶようにする (#84)

**PR:** #86
**Date:** 2026-08-25
**Round:** 9回目（確認ラウンド — General Review 1体）

## Summary

- Blockers: 0
- Warnings: 2（いずれも `fix-editorial`。適用済み）
- **受け入れ基準: 満たされている 13 / 満たされていない 0**
- Verdict: **APPROVED**

## 起動した観点

- General Review: review-009-general.md（B: 0 / W: 2）
- Adapter / Infrastructure: 休止（R8 で fix ゼロ）
- Documentation / 断定の真偽: 休止（R5 で fix ゼロ）

## カバレッジ

- 確認申告ゼロのファイル: `.thread/84/review/*` のみ（Phase 7 で削除される中間成果物）
- **前ラウンドまでの観点がスキップしていた `.thread/84/adr.md` / `steps.md` / `testing.md` / `progress.md` を、このラウンドで確認済み**

## 指摘一覧

- [W-001] `.thread/84/testing.md:73,87/検証手順の精度` — 確認項目1の grep 期待件数が最終状態と合わず追試で偽の赤になる → 適用済み
- [W-002] `.thread/84/testing.md:279,290/検証手順の精度` — 確認項目8手順5の検索語が JSDoc の折り返しで改行をまたぎ 0 件になる → 適用済み

適用時に全15 `api` 項目を実行して突き合わせ、**8箇所**を実測値へ訂正した。**コード側の問題はゼロ**（食い違いはすべて testing.md の期待値が古いことに起因）。

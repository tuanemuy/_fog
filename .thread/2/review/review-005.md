# PR Review #005 — [実装] タイムライン: メモ投稿・閲覧・絞り込み・日付ジャンプ (#2)

**PR:** #88
**Date:** 2026-08-26
**Round:** 5回目

## Summary

- Blockers: 0
- Warnings: 1
- Verdict: **APPROVED**（Blocker ゼロ。ただし fix 1件があるため完了ではない）

## レイヤー別ファイル

- Domain: review-005-domain.md（B: 0 / W: 0）
- Use Case: review-005-usecase.md（B: 0 / W: 0）
- Infrastructure: review-005-infrastructure.md（B: 0 / W: 0）
- Frontend: review-005-frontend.md（B: 0 / W: 1）

## カバレッジ

- 確認申告ゼロのファイル: なし（`.thread/2/review/` 配下は全員に意図的にスキップさせている）

## 網羅性の確認結果

- **Use Case: `spec/testcases/memo/` の 67 件すべてが実効的なテストで守られている（67/67）。** 出典導線の6件（TC-getTimeline-011〜014 / TC-jumpToDate-009 / TC-showMemoInTimeline-006）は plan.md のスコープどおり「出典0件で `sourceDocuments: []`」までを実測している
- **Frontend: `spec/pages/index.md#P-04` の機能 7/7 成立・状態 6/6 成立。** 機能6（操作メニュー）・7（メモ編集）・8（出典導線）は plan.md でスコープ外（Issue #3 / #5 / #7〜#9 の持ち分）
- **Domain: `MemoBody` の上限はコードポイント判定で4境界がテスト済み。** transport 40,000 とドメイン 10,000 の分担は TC-postMemo-007 / 008 / 011 を満たす。`resolveAnchor` と `dayJumpAnchor` は半開区間・古い側基準 `at - DAY_MS + 1`・等距離は新しい側まで式レベルで一致
- **Infrastructure: 指摘ゼロ**（FTS5 の書き込み点の単一性、同一トランザクションのロールバック、索引プラン、OCC、cursor のタイブレーカー、RPC 入口の値エンベロープをすべて確認）

## 指摘一覧

### Warnings

- [W-001] `TimelineBoard/index.tsx:loadMore/ビュー切替中の応答混入` — 飛行中の追加読み込みの応答がビュー切替後のリストへ無条件に取り込まれ、絞り込み結果に非該当メモが並び、カーソルが別母集団のものに書き換わって欠落が生じる（Frontend）

## メインの仕分け（方針フェーズは省略）

新規指摘1件・独立・fix 系のため、`_shared/references/review-loop.md` の省略条件（2件以下・互いに独立・すべて fix 系）に該当。メインが直接 `fix` と仕分けた。

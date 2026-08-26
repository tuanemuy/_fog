# PR Review #006 — [実装] タイムライン: メモ投稿・閲覧・絞り込み・日付ジャンプ (#2)

**PR:** #88
**Date:** 2026-08-26
**Round:** 6回目（**Frontend のみ**。Domain / Use Case / Infrastructure は R5 の fix ゼロにより休止中）

## Summary

- Blockers: 0
- Warnings: 1
- Verdict: **APPROVED**（Blocker ゼロ。ただし fix 1件があるため完了ではない）

## レイヤー別ファイル

- Frontend: review-006-frontend.md（B: 0 / W: 1）

## R5 修正の検証結果

- **`appendPage` のキーガード: 問題あり** — R5 が閉じた「切替中の混入」は閉じているが、`staleTime: Infinity` でキャッシュされたルートを A→B→A と往復すると同じキーが復活し、飛行中だった応答が素通りする（ABA）。正当な応答を捨てる経路は無い
- **`LoadError` のキー付き化: 正しい** — 切替後の残留も握り潰しもなく、切替後に着地した失敗はセンチネルが armed のままなので自動復帰する
- **`setLoading(null)` が `finally`: 正しい** — 入口の `loading !== null` で飛行中1本が保たれ、埋まったままになる経路は無い

## P-04 の成立確認

- 機能 7/7 成立（本スライス持ち分。操作メニュー・メモ編集は ADR-008 / Issue #3・#7 で対象外）
- 状態 6/6 成立

## 指摘一覧

### Warnings

- [W-001] `listState.ts:appendPage/ABA` — ビューキー・ガードが A→B→A を通し、飛行中だったページが戻ってきたビューへ着地してリスト途中が欠落する（Frontend）

## メインの仕分け（方針フェーズは省略）

新規指摘1件・独立・fix 系のため、`_shared/references/review-loop.md` の省略条件に該当。メインが直接 `fix` と仕分けた。

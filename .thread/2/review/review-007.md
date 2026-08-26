# PR Review #007 — [実装] タイムライン: メモ投稿・閲覧・絞り込み・日付ジャンプ (#2)

**PR:** #88
**Date:** 2026-08-26
**Round:** 7回目（**Frontend のみ**。Domain / Use Case / Infrastructure は R5 の fix ゼロにより休止中）

## Summary

- Blockers: 0
- Warnings: 0
- Verdict: **APPROVED**（アクティブ観点で fix ゼロ。休止中の観点があるため、次に General Review 1体の確認ラウンドを行う）

## レイヤー別ファイル

- Frontend: review-007-frontend.md（B: 0 / W: 0）

## R6 修正の検証結果

- **`epoch` が進む条件: 正しい** — 進める点は `rebaseList` の1箇所のみで、判別式は「キー変更 / 空 seed / `held === false`」。`mergeTimelineItems` が保持分を落とすのは「交わらないので seed だけを返す」ときに限られ部分脱落は起こり得ないため、`held` は「保持分を捨てたか」と完全一致する。進め漏れ・進め過ぎとも無し。`epoch` は 0 から `+1` でしか動かず値へ戻らないので ABA は構造的に閉じている
- **上位集合のときに進めない判断: 成り立つ（穴は空かない）** — `held === true` なら `appendPage` の `known` が全保持分を含み、飛行中ページとリストの交わりは必ずページの接頭辞になるため `fresh` は末尾と連続し中抜けを作れない。`olderCursor` が1ページ戻るのは「seed がリスト末尾まで届いた」場合だけで、次の読みが既知範囲を再読して空振りするのみ。`nextCursor` は必ず古い側へ進むので固着も無限ループも無い
- **`loadMore` の依存配列: 正しい** — 本体が読む外部値7つが全て入っている。`viewKey` を落としても、キー変更時は `rebaseList` が必ず `epoch` を進めるので `epoch` が `viewKey` の変化を包含する

## P-04 の成立確認

- 機能 7/7 成立（母集団は spec の9項目から他スライス持ち分の「操作メニュー」「メモ編集」を除いた7項目。出典導線は本スライス範囲の `sourceDocuments: []` まで成立）
- 状態 6/6 成立

## 指摘一覧

なし。

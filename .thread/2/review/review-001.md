# PR Review #001 — [実装] タイムライン: メモ投稿・閲覧・絞り込み・日付ジャンプ (#2)

**PR:** #88
**Date:** 2026-08-26
**Round:** 1回目

## Summary

- Blockers: 3
- Warnings: 27
- Verdict: **BLOCKED**

## レイヤー別ファイル

- Domain: review-001-domain.md（B: 1 / W: 6）
- Use Case: review-001-usecase.md（B: 1 / W: 4）
- Infrastructure: review-001-infrastructure.md（B: 0 / W: 5）
- Frontend: review-001-frontend.md（B: 1 / W: 12）

## カバレッジ

- 確認申告ゼロのファイル: なし（変更ファイル57件すべてに1体以上の「確認」申告あり）

## 指摘一覧

### Blockers

- [B-001] `format.ts:endOfDay / memoRepository.ts:findTimelineAround` — 日付ジャンプが「指定日の位置」に着地しない（Domain）
- [B-002] `TimelineFeed/TimelineBoard:showMemoInTimeline` — `targetState: "trashed" / "notFound"` で通常タイムラインへフォールバックせず空リスト表示（Use Case）
- [B-003] `TimelineBoard/index.tsx:202-245/状態管理` — 読み込み失敗後に IntersectionObserver が再武装し無限リトライループ（Frontend）

### Warnings

- [W-001] `memoRepository.ts:resolveAnchor` — 最近接規則に「その日にメモが無ければ」条件が無い（Domain）
- [W-002] `domain/memo/ports/memoRepository.ts:findById` — 呼び出し元もテストもゼロで契約が未検証（Domain）
- [W-003] `domain/memo/entity.ts:MemoRevision.reconstruct` — 未使用コード（Domain）
- [W-004] `application/memo/postMemo.ts:PostMemoInput` — userId と actor.userId の二重表現（Domain）
- [W-005] `domain/memo/valueObject.ts:MemoBody.maxLength` — 未使用の公開 API、transport 側と二重管理（Domain）
- [W-006] `application/memo/__tests__/helpers.ts:seedTimeline` — JSDoc が実装と不一致（Domain）
- [W-007] `TimelineFeed/TimelineBoard:keyword` — 位置指定遷移で初期ページは keyword を捨てるのに追加読み込みでは効かせている（Use Case）
- [W-008] `jumpToDate.integration.test.ts:テスト有効性` — TC-jumpToDate-003/004/005 が「最も近い」規則を検証していない（Use Case）
- [W-009] `memo/__tests__/helpers.ts:JSDoc` — `seedTimeline` の説明が実装と食い違う（Use Case・W-006 と同一 Key）
- [W-010] `getTimeline.ts/TimelineBoard:定数重複` — 既定ページサイズ 50 が core と島で別リテラル（Use Case）
- [W-011] `memoRepository.ts:readSide/readNearest` — `EXPLAIN QUERY PLAN` テストが無い（Infrastructure）
- [W-012] `memoRepository.ts:resolveAnchor` — アンカーが `keyword` を無視し JSDoc と不一致（Infrastructure・W-001 と近縁）
- [W-013] `search/projection.ts:144` — 素の `Error` を投げており翻訳されずに抜ける（Infrastructure）
- [W-014] `memoRepository.ts:mapDbError/ownerId/toActiveMemo` — `SystemError(DataIntegrityError)` の分岐が全て未テスト（Infrastructure）
- [W-015] `schema/userData.ts:USER_DATA_TABLES` — 用途制限が名前にも JSDoc にも無い（Infrastructure）
- [W-016] `TimelineFeed/index.tsx:72/セキュリティ` — `requireUserId()` が `guardStreamedRender` の外（Frontend）
- [W-017] `TimelineBoard/index.tsx:147/パフォーマンス` — 投稿欄の draft をリスト所有者が持ち打鍵ごとに全メモ再パース（Frontend）
- [W-018] `routes/_app/index.tsx:15/バリデーション` — `validateInput` を経由せず不正ペイロードが 500（Frontend）
- [W-019] `schema.ts:29/状態モデル` — URL 3状態が独立 optional で排他規則が島に伝わらない（Frontend）
- [W-020] `TimelineBoard/index.tsx:281/状態遷移` — 日付ジャンプが keyword を落とす（Frontend）
- [W-021] `TimelineBoard/index.tsx:362/UX` — 日付入力が onChange 毎に遷移（Frontend）
- [W-022] `TimelineBoard/index.tsx:184/UX` — 絞り込み・ジャンプ中の楽観 prepend が出てから消える（Frontend）
- [W-023] `TimelineBoard/index.tsx:159/状態管理` — seed 変化のたびに読み込み済みページを捨てリストが縮む（Frontend）
- [W-024] `routes/_app/index.tsx:42/UX` — 絞り込み・ジャンプ遷移中のフィードバックが皆無（Frontend）
- [W-025] `TimelineBoard/index.tsx:77/テスト` — groupByDay の保証と状態6分岐に実効的なテストがない（Frontend）
- [W-026] `errorDisplay.ts:25/i18n` — 本文超過が英語メッセージのまま表示される（Frontend）
- [W-027] `TimelineBoard/index.tsx:501/デザイン整合` — 投稿欄アイコン配置のモック乖離が ADR に未記録（Frontend）

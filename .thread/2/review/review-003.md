# PR Review #003 — [実装] タイムライン: メモ投稿・閲覧・絞り込み・日付ジャンプ (#2)

**PR:** #88
**Date:** 2026-08-26
**Round:** 3回目

## Summary

- Blockers: 0
- Warnings: 16
- Verdict: **APPROVED**（Blocker ゼロ。ただし完了判定は台帳の fix ゼロなので、Warning を仕分けて修正する）

## レイヤー別ファイル

- Domain: review-003-domain.md（B: 0 / W: 2）
- Use Case: review-003-usecase.md（B: 0 / W: 3）
- Infrastructure: review-003-infrastructure.md（B: 0 / W: 5）
- Frontend: review-003-frontend.md（B: 0 / W: 6）

## カバレッジ

- 確認申告ゼロのファイル: なし（`.thread/2/review/` 配下は全員に意図的にスキップさせている）

## 重点確認項目の判定（Domain）

- ADR-006 の「第1段の窓判定は第2段と常に同じ結果になる」— **成立**（反例なし）
- `MemoBody` の上限はコードポイント数、trim は空判定のみ、`MemoRepository` は全同期・`findById` は `userId` を取らず trashed を返さない — **すべて spec 一致**
- ドメイン層に I/O・ambient clock/ID・`instanceof` 判定なし。コード内に弁明・修正経緯の残骸なし

## 指摘一覧

### Warnings

- [W-001] `memoRepository.ts:resolveAnchor + format.ts:dayJumpAnchor/correctness` — フォールバック距離が 1ms 非対称で「等距離なら新しい側」が真の等距離では成り立たない。テストも実装自身の距離定義で書かれており検出できない（Domain）
- [W-002] `timeline/schema.ts:MEMO_BODY_MAX_LENGTH/validation-boundary` — transport 上限が UTF-16 コード単位でドメインのコードポイント上限とすれ違い、非 BMP 本文では `BusinessRuleError` に到達しない（Domain）
- [W-003] `memoRepository.ts:findTimelineAround/端アンカーのページ充填` — 端アンカーでページが半分しか埋まらず、境界値 TC が件数を固定していない（Use Case）
- [W-004] `jumpToDate.integration.test.ts:limit検査順/test-gap` — limit 検査がアンカー解決より前であることを固定するテストが無い（showMemoInTimeline 側は固定済み）（Use Case）
- [W-005] `application/memo/jumpToDate.ts + rpc.ts:ADR参照/doc-reference` — `(ADR-006)` 参照が `spec/adr/006-memo-fulltext-update.md` と番号衝突（Use Case）
- [W-006] `search/projection.ts:module-JSDoc/docs-accuracy` — 「通常の `DELETE FROM search_fts` は必ず索引を壊す」は実測と不一致（このモジュールの発行順序では壊れず、テストも通る）（Infrastructure）
- [W-007] `application/memo/__tests__/helpers.ts:searchIndexHits/test-effectiveness` — ロールバック検証が孤児 FTS 項目に盲目な JOIN probe を使い、JSDoc の説明も同 PR 内の記述と正反対（Infrastructure）
- [W-008] `memoRepository.ts:timelineSideStatement/docs-accuracy` — literal `status = 'active'` の根拠を、同 PR のテストコメントの実測が否定している（Infrastructure）
- [W-009] `docs/runtime_cloudflare.md:365/docs-staleness` — 「`EXPLAIN QUERY PLAN` テストは2本」の全数記述が、本 PR の3本目追加で陳腐化（Infrastructure）
- [W-010] `durableObject.integration.test.ts:9-12/docs-accuracy` — 「`dateMs` が唯一の非 VO 入力」は誤り（`limit` / `keyword` / `direction` も非 VO で、`limit` の検証深度は入口とリポジトリで揃っていない）（Infrastructure）
- [W-011] `MemoEntry/index.tsx:memoElementId` — 要素 id を `memoElementId()` を通さず自前テンプレートで生成しており、スクロール先の規則が二重定義（Frontend）
- [W-012] `TimelineBoard/index.tsx:layout` — 伸縮する `<textarea>` に対しリスト末尾スペーサーが `h-[130px]` 固定で、長い下書き中は最後のメモが隠れて出せない（Frontend）
- [W-013] `TimelineBoard/index.tsx:keyword-input` — 絞り込み欄が `key={keyword}` でリマウントし確定直後にフォーカスが落ちる（同ファイルの `DateField` は逆の作法）（Frontend）
- [W-014] `TimelineBoard/index.tsx:rebaseList/appendPage` — カーソル生存と重複除去を決める純関数が非 export のままテストゼロ（穴・重複が生まれる箇所そのもの）（Frontend）
- [W-015] `routes/_app/index.tsx:staleTime` — 「MANDATORY」と書いたコメントに反して DEV では `0` を取り、理由の記述が無い（browser 確認は dev で行うため観測が本番と異なる）（Frontend）
- [W-016] `TimelineBoard/index.tsx:draft-state` — 下書き state がリスト所有者に同居し、1打鍵ごとに全リスト再レンダー＋自動リサイズの同期レイアウトが走る（Frontend）

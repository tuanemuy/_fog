# PR Review #002 — [実装] タイムライン: メモ投稿・閲覧・絞り込み・日付ジャンプ (#2)

**PR:** #88
**Date:** 2026-08-26
**Round:** 2回目

## Summary

- Blockers: 3
- Warnings: 19
- Verdict: **BLOCKED**

## レイヤー別ファイル

- Domain: review-002-domain.md（B: 0 / W: 4）
- Use Case: review-002-usecase.md（B: 0 / W: 3）
- Infrastructure: review-002-infrastructure.md（B: 1 / W: 3）
- Frontend: review-002-frontend.md（B: 2 / W: 9）

## カバレッジ

- 確認申告ゼロのファイル: なし（`.thread/2/review/` 配下はレビューの中間成果物のため全員に意図的にスキップさせている）

## 指摘一覧

### Blockers

- [B-001] `apps/web/app/components/timeline/schema.ts:89-97/repo-hygiene` — 生の NUL バイトが埋め込まれ git が binary 判定、トランスポート境界のスキーマが差分から完全に消えている（Infrastructure）※メインで実在確認済み
- [B-002] `TimelineBoard/index.tsx:composer/spec-conformance` — 投稿欄が単一行 `<input type="text">` で改行を含むメモを作れず、`memoText.tsx` のブロック解析が UI から到達不能（Frontend）
- [B-003] `memoText.tsx:parseMemoBody/spec-conformance` — コードブロック（``` 囲み・インラインコード）を解釈せず記号が生テキストで出る（Frontend）

### Warnings

- [W-001] `memoRepository.ts:resolveAnchor/フォールバック最近接の非対称` — 第2段の「最も近い」を両側とも選択日の終端から測っているため古い側に24時間が上乗せされ、隣接日が両側にあると必ず新しい側へ落ちる（Domain）
- [W-002] `memoRepository.ts:resolveAnchor/24時間窓の境界テスト欠落` — `< DAY_MS` を `<=` に取り違えても全テストが緑（Domain）
- [W-003] `application/memo/jumpToDate.ts:JumpToDateInput.date/呼び出し規約の未記載` — 「日の終端を渡す」規約が application 層の公開入口に無く、日の先頭を渡すと黙って前日を見る（Domain）
- [W-004] `jumpToDate.integration.test.ts:TC-jumpToDate-003/コメントの数値相違` — 「two days and a millisecond behind」が実測（2日−1ms）と逆（Domain）
- [W-005] `application/memo/__tests__/:limit境界/test-coverage` — limit の上限100と既定50が実効的に検証されていない（フィクスチャ3件で `Math.min(limit,3)` を期待しているため内部で丸める実装でも緑）（Use Case）
- [W-006] `format.ts:endOfDay ↔ memoRepository.ts:resolveAnchor/合成経路のテスト欠落` — 「選択日に着地する」保証が2モジュールの合成に乗るが合成経路のテストが無く、片方だけ変えても両スイート緑のまま着地日が1日ずれる（Use Case）
- [W-007] `application/memo/postMemo.ts + userDataDurableObject.ts:spec-drift` — `now` の解決点と postMemo 入力 DTO の `userId` が `spec/usecases/memo.md` と食い違い、spec にも issue にも反映されていない（Use Case）
- [W-008] `search/__tests__/projection.integration.test.ts:removeSearchEntry/test-effectiveness` — テストが join 経由なので壊れた FTS 削除を観測できない（Infrastructure）
- [W-009] `userDataDurableObject.ts:dateMs/input-validation` — `dateMs` だけが DO 入口で無検証、NaN は例外にならず静かに0件になる（Infrastructure）
- [W-010] `schema/userData.ts:(memo_id, revision_number)/test-coverage` — 一意制約を破ったときに落ちるテストも型も無い（Infrastructure）
- [W-011] `TimelineBoard/index.tsx:scrolledTo/state-model` — 着地スクロールの ref がビュー変更で初期化されず、戻るで同じアンカーへ再訪するとスクロールしない（Frontend）
- [W-012] `TimelineBoard/index.tsx:loadError/retryLoad` — `loadError` が方向を持たず、newer の失敗でも「もう一度読み込む」が older を読む（Frontend）
- [W-013] `TimelineBoard/index.tsx:formState.error/UX` — 投稿失敗エラーがリスト上部、投稿欄は下端 fixed でスクロール中の失敗が画面外（Frontend）
- [W-014] `format.ts:selectTimelineBody/state-model` — キーワード無しの日付ジャンプで 0 件のとき「空」を「絞り込み結果0件」として表示する（Frontend）
- [W-015] `format.ts:mergeTimelineItems/list-integrity` — 連続性検査が無く、seed と既読が重ならない再読でリストに恒久的な穴が空く（Frontend）
- [W-016] `TimelineBoard/index.tsx:useOptimistic/timing` — 楽観行の寿命がアクション終了に紐づき、未 await の RSC promise 経由で届く seed と同期していない（Frontend）
- [W-017] `TimelineBoard/index.tsx:newer-load/spec-conformance` — 新しい側の継続がボタンのみで TC-07「上下へスクロール」の期待と非対称（Frontend）
- [W-018] `format.ts:DAY_LABEL` — 日付見出しに年が無く、過去年のメモが一意にならない（Frontend）
- [W-019] `TimelineBoard/index.tsx:jumpTo/DateField` — 範囲外の日付（6桁年）がそのまま URL に載り、フィールド表示と実ビューが食い違う（Frontend）

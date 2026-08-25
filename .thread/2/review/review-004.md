# PR Review #004 — [実装] タイムライン: メモ投稿・閲覧・絞り込み・日付ジャンプ (#2)

**PR:** #88
**Date:** 2026-08-26
**Round:** 4回目

## Summary

- Blockers: 0
- Warnings: 7（重複統合で 6 Key）
- Verdict: **APPROVED**（Blocker ゼロ。完了判定は台帳の fix ゼロなので、fix を潰して次ラウンドへ）

## レイヤー別ファイル

- Domain: review-004-domain.md（B: 0 / W: 2）
- Use Case: review-004-usecase.md（B: 0 / W: 1）
- Infrastructure: review-004-infrastructure.md（B: 0 / W: 2）
- Frontend: review-004-frontend.md（B: 0 / W: 2）

## カバレッジ

- 確認申告ゼロのファイル: なし（`.thread/2/review/` 配下は全員に意図的にスキップさせている）

## 指摘一覧

### Warnings

- [W-001] `jumpToDate.integration.test.ts + listShape.test.ts:equidistant/test-accuracy` — 「等距離」を名乗るテストが R3 の `+1` 補正後は実際には 1ms ずれており、タイブレーク分岐を通っていない（真の等距離は隣に追加した別テストが押さえている）（Domain W-001 / Frontend W-001 は同一）
- [W-002] `.thread/2/progress.md:staleness` — 反映済みレビューの列挙が R2 で止まっており R3 が抜けている（Domain）
- [W-003] `jumpToDate.integration.test.ts + showMemoInTimeline.integration.test.ts:limit100/test-coverage` — `limit: 100` の上限テストが3件フィクスチャのままで、`findTimelineAround` の予算配分に頭打ちが入っても緑。`getTimeline` だけ R3 で101件 seed により塞がれており非対称（Use Case）
- [W-004] `memoRepository.ts:timelineSideStatement/jsdoc-partial-index` — R3 で「literal は要件ではなく可読性」へ弱めた結論が今度は実測を超えている。SQLite 3.51 の実測では、バインド版が部分索引に当たるのは**束縛値が `'active'` のときだけ**で、値なし prepare・別値では `SCAN` + `TEMP B-TREE` へ落ちる（Infrastructure）
- [W-005] `spec/database/index.md:search_fts/delete-claim` — 通常 `DELETE` が索引を壊すという無条件記述が spec に残り、R3 で訂正した `projection.ts` の JSDoc と食い違う（Infrastructure）
- [W-006] `TimelineBoard/index.tsx + schema.ts:keyword上限/リテラル重複` — キーワード欄の `maxLength={200}` が `keywordField.max(200)` と独立リテラル。ずれると `.catch(undefined)` で絞り込みが静かに脱落する（Frontend）

## メインの仕分け（方針フェーズは省略）

Blocker ゼロ・7件・いずれも判定が一意に決まるため、方針フェーズのサブエージェントは立てず、メインが直接仕分けた。

| 通番 | 判定 | 理由 |
|---|---|---|
| W-001 | fix-editorial | テスト名が検証内容と食い違っている。真の等距離は隣のテストが押さえているので、名前を実態へ合わせる（またはフィクスチャを真の等距離にする） |
| W-002 | fix-editorial | `progress.md` の記録漏れ |
| W-003 | fix | `getTimeline` だけ塞がれた非対称。テストの実効性の問題 |
| W-004 | fix-editorial | R3 の訂正が振れすぎた。実測（束縛値が `'active'` のときだけ当たる）へ合わせる |
| W-005 | **wont-fix** | **既に Issue #89 へ defer 済み**（R3 の判定。#89 にコメント追記済みであることをメインが確認した）。レビュアーが「未追記」と書いたのは、メインが `triage-keys.md` にこの Key を載せ忘れたため。**`triage-keys.md` へ追加して再指摘を止める** |
| W-006 | fix | 独立リテラルのずれが `.catch(undefined)` で静かに脱落する |

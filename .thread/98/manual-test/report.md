# 動作検証レポート — Issue #98: 本文を読まない射影をポートに置く

**PR:** #111
**ブランチ:** `issue/98/body-free-projections`
**実行日:** 2026-08-31 〜 2026-09-01
**テストソース:** `.thread/98/testing.md`
**検証環境:** ローカル（`pnpm dev` = `dev:cf` / workerd / http://localhost:3000）。デプロイなし（#73 により request Worker は現状デプロイ不可）

## 結果

**15件すべて PASS（FAIL 0 / 起票した Issue なし）。**

| 検証手段 | 件数 | PASS | FAIL |
|---|---|---|---|
| browser | 9 | 9 | 0 |
| api | 6 | 6 | 0 |

詳細は `results/summary.md`、個票は `results/TC-*.md` と `results/api-verdicts.md`、観測ログは `api-results.md`。

## この Issue の目的が達成されているかの確認

| 確認したこと | 根拠 |
|---|---|
| SELECT の列から本文が外れた | `countingSql` が記録した文に `body` が現れないテストが3経路で緑（TC-api-2）。変異（`DOCUMENT_SUMMARY_COLUMNS` / `REVISION_SUMMARY_COLUMNS` に `body` を戻す）で red になることを実装時に確認済み |
| 値オブジェクト再構築の走査が一覧経路から消えた | 射影経路が `MemoBody.create` を通らない（TC-api-2 / TC-api-6） |
| プランが索引を選び続ける | `EXPLAIN QUERY PLAN` のアサーションが `docs_topic_active_idx` を名指しして緑（`documentRepository.integration.test.ts:498,516`）。懸念していた `docs_updated_idx` への切り替わりは起きていない |
| 外から見た振る舞いが変わっていない | P-04 / P-05 / P-06 / P-07 / P-08 の表示・導線・並び順・件数が事前データどおり（TC-005〜009・TC-E02・TC-E04）。application 層の統合テストは無改修で緑、`apps/` の差分はゼロ |
| 射影を広げすぎていない | 本文が要る経路が生きている — P-08 の本文が全文表示（TC-007）、差分表示に実際の本文が出る（TC-E01）、`findRevision` は `body=''` の行で `DataIntegrityError`（TC-api-6） |

## 手順書の訂正（2件・いずれも手順書起因）

コードには触れていないため、**検証サイクルは消費せず、Phase 3 のレビューにも戻していない。**

1. **エッジケース5（api）** — 「射影読みは成功する」「`findRevision` は失敗する」を独立した `it` 2本として期待していたが、対比そのものが1ケースなので `memoRepository.integration.test.ts:617` の1本にまとまっているのが正しい。期待結果を「両方が検証されていて緑」に訂正
2. **エッジケース3（browser）** — 版が1件のとき「2つの版を選ぶと差分が表示されます」の案内が出たままと期待していたが、`spec/pages/index.md#P-05` は「リビジョンが1件のみ: 差分・ロールバック操作を非表示」と決めており、実装（`HistoryBoard` の `comparable` フラグ）は案内文も同時に出し分けている。spec を正として期待結果を訂正。`apps/` は本 PR で無変更なので、この挙動は変更起因ではない

## 検証できなかった状態（testing.md「実機で作れない状態」のとおり）

いずれも統合テストで担保している。本 Issue の変更起因の未検証ではない。

- **ゴミ箱入りのドキュメント / メモ** — 削除 UI がリポジトリに無く、`documents.status = 'trashed'` の行を画面から作れない（`/trash` はプレースホルダ）。`listSummariesByIdsIncludingTrashed` が付ける `isTrashed` はアダプター統合テストが担保
- **本文が値オブジェクトの制約を満たさない行** — DO の SQLite へ任意の SQL を発行する手段が無い。統合テストで確認（エッジケース5）
- **ドキュメント100件超のトピック**（`bindChunks` の分割）— 画面から100件作るのは非現実的。統合テストが担保

## 環境上の制約

**シードデータの一括投入手段がリポジトリに存在しない**（[#82](https://github.com/tuanemuy/fog/issues/82) オープン）。事前データ（メモ3件・メモA の版3つ・トピック3件・ドキュメント3件・出典リンク3件）はすべて画面から手作業で作成した。内容は `seed-data.md` に記録。

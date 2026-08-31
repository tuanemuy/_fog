# ブラウザ動作検証 観測記録 — Issue #101

**実行日**: 2026-08-31
**テストソース**: `.thread/101/testing.md` の `検証手段: browser` の確認項目（1 / 2 / 3 / 13 / 14）
**ブランチ**: `issue/101/lower-document-body-limit`
**サーバー**: `pnpm --filter @repo/web dev:cf --port 3200`（http://localhost:3200）
**前処理**: `rm -rf apps/web/.wrangler/state`（実行時点で state ディレクトリは未作成）
**注**: `検証手段: api` の項目 4〜12 は本記録の対象外（`api-results.md` を参照）

判定（PASS / FAIL）は付けていない。期待結果と観測を並べただけの記録である。

| 項目 | 期待結果（testing.md より） | 実際の観測 |
|---|---|---|
| 1 | 注入スニペットの出力が `{maxLength:1600000, codeUnits:800000, codePoints:400000}`。保存で `/documents/{id}` へ遷移し本文つきで表示。`role="alert"` が一度も出ない | `{"maxLength":1600000,"codeUnits":800000,"codePoints":400000}`。`/documents/01a05845-01fb-7377-a6b7-4b9d1d200189` へ遷移。詳細に `上限ちょうど` と 𠮷 × 400,000。`[role=alert]` 0 件、`システムエラーが発生しました` ヒットせず |
| 2 | URL は `/documents/new` のまま。バナーに `本文は400,000文字以内で入力してください`、フォーカスがバナーへ。タイトル・本文 400,001 文字・出典 1 件が保持 | URL は `/topics/{topicId}/documents/new` のまま。`alerts:["本文は400,000文字以内で入力してください"]`、`activeElement` role = `alert`。`title:"上限超過"` / `bodyLen:400001` / 出典 `出典用メモ` 1 件が保持 |
| 3 | バナーが `本文は400,000文字以内で入力してください` であり `本文が長すぎます` ではない（注入は `codePoints:400001` / `codeUnits:800002`） | `{"maxLength":1600000,"codeUnits":800002,"codePoints":400001}`。`alerts:["本文は400,000文字以内で入力してください"]`。`本文が長すぎます` は 1 度も出ず |
| 13 | 詳細リロード / トピック詳細 / `/topics` / `/trash` のいずれでも `システムエラーが発生しました` が出ず、`上限ちょうど` が期待どおりの場所に出る。コンソールに未処理エラーなし | 4 経路すべて `sysErr:false` / `[role=alert]` 0 件 / `errors` 出力なし。詳細に `上限ちょうど` + 𠮷 本文、トピック詳細に `上限ちょうど`、`/topics` に `上限確認 1 件のドキュメント`、`/trash` は `準備中です` |
| 14 | 注入の出力が `{maxLength:1600000, codeUnits:1600001, codePoints:1600001}`。バナーが `本文が長すぎます`（ドメイン文言ではない） | `{"maxLength":1600000,"codeUnits":1600001,"codePoints":1600001}`。`alerts:["本文が長すぎます"]`。`本文は400,000文字以内で入力してください` は 1 度も出ず |

## 観測方法についての注記

- 本文の注入は testing.md の「本文注入スニペット」と同じ方式（`HTMLTextAreaElement.prototype` の native `value` setter + `input` イベント）を agent-browser の `eval` で実行した。
- agent-browser のツール呼び出しの間に長い待ち時間が入ると、ブラウザが再起動してアプリのルート `/` に戻る事象が繰り返し発生した（各コマンドが `restore: loaded` を出力する）。そのため確認項目 2 / 3 / 13 / 14 は**手順一式を1回の連続実行にまとめて**観測している。確認項目 1 のみサブエージェント実行で、遷移先 URL 取得後にこの事象が起きたため、ドキュメント URL を開き直して詳細を観測した。
- 保存押下の直後（送信中）は `[role=alert]` が 0 件で、その 2〜4 秒後にバナーが現れる。バナー出現を待たずに 1 回だけ確認すると「バナーなし」と誤って観測されるため、全項目で複数回ポーリングしている。
- DevTools Network の `_serverFn` POST のステータスコードは取得していない（agent-browser の network 記録に該当リクエストが現れなかった）。確認項目 1 は遷移成功とエラーバナー不在で代替観測している。

## 個別記録

- `results/browser-01.md` / `results/browser-02.md` / `results/browser-03.md` / `results/browser-13.md` / `results/browser-14.md`
- シードデータ: `seed-data.md`

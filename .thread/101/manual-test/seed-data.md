# シードデータ（browser 項目用）

**作成日時**: 2026-08-31
**サーバー**: http://localhost:3200（`pnpm --filter @repo/web dev:cf --port 3200`。ポート 3000 / 3100 は別ワークツリーの dev サーバーが占有していたため 3200 を使用）
**前処理**: `rm -rf apps/web/.wrangler/state` を実行済み（実行時点で state ディレクトリは未作成だった）

## 用意した内容（すべて UI から作成。シードスクリプトは存在しない）

| 種別 | 値 |
|---|---|
| アカウント | `test-user@example.com` / `Passw0rd!test`（`/signup` の項目はメールアドレスとパスワードのみ。メール確認なしでログイン完了） |
| メモ | 本文 `出典用メモ`（タイムライン `/` に表示を確認） |
| トピック | `上限確認` — topicId `01a05841-6eb1-728a-a453-349e4965be60` |
| 新規ドキュメント画面 | `http://localhost:3200/topics/01a05841-6eb1-728a-a453-349e4965be60/documents/new` |

## 画面要素（観測値）

- タイトル欄: textbox `タイトル`
- 本文欄: textbox `本文（Ctrl+Enter / ⌘+Enter で保存）`
- 出典: region `出典メモ` / heading `出典` / button `出典を追加`
- 保存: button `保存`

## ブラウザセッション

すべての browser 項目で agent-browser のセッション `verify-101` を共有する（testing.md の確認項目 2 / 13 が確認項目 1 の成果物に依存するため）。

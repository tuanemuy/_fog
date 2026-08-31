# 確認項目 1: 400,000 コードポイント（4 バイト/コードポイント）の本文が実機で保存でき、読み返せる

**検証手段**: browser
**セッション**: verify-101
**サーバー**: http://localhost:3200
**実行時間**: 約 145 秒

## 実行ログ

| # | 操作 | 期待結果 | 実際の観測 |
|---|------|---------|-----------|
| 1 | `/topics/01a05841-.../documents/new` を開く | 「新しいドキュメント」画面 | `heading "新しいドキュメント"` / `button "保存"` / `textbox "タイトル"` / `textbox "本文（Ctrl+Enter / ⌘+Enter で保存）"` / `region "出典メモ"` |
| 2 | タイトル欄に `上限ちょうど` を入力 | タイトルが入る | `✓ Done`、URL は `/topics/.../documents/new` のまま |
| 3 | 本文注入スニペット（`"𠮷".repeat(400000)`）を eval | JSON が返る | `{"maxLength":1600000,"codeUnits":800000,"codePoints":400000}` |
| 4 | 手順3 の出力を読む | `{ maxLength: 1600000, codeUnits: 800000, codePoints: 400000 }` | 完全一致 |
| 5 | 「保存」を押す | `/documents/{documentId}` へ遷移。詳細が本文つきで表示。`role="alert"` が一度も出ない | `get url` = `http://localhost:3200/documents/01a05845-01fb-7377-a6b7-4b9d1d200189`。詳細ページに `heading "ドキュメント"` / `link "上限確認"` / `heading "上限ちょうど"`。本文 = `document.body.innerText` が 800091 code unit / 400091 code point、U+20BB7（𠮷）の出現回数 400000 |

## エラー文言の探索（保存直後とドキュメント詳細の両方で実行）

| 探索文字列 | 結果 |
|---|---|
| `システムエラーが発生しました` | ヒットせず |
| `本文は400,000文字以内で入力してください` | ヒットせず |
| `本文が長すぎます` | ヒットせず |

`[role=alert]` の直接列挙: 0 件。`errors` コマンドの出力にコンソールエラーの記載なし。

## 補足（観測環境の事象）

- `eval` / `snapshot` を挟んだ後に画面がタイムライン `/` に戻る事象が 2 回発生（agent-browser 側の挙動）。ドキュメント URL を直接 `open` し直して詳細を観測している。詳細ページ上でもエラー文言 3 種はヒットしていない。
- DevTools Network の `_serverFn` POST のステータスコードは取得していない（遷移成功・エラーバナー不在で代替）。

## 後続テスト用の情報

- 保存されたドキュメント: `http://localhost:3200/documents/01a05845-01fb-7377-a6b7-4b9d1d200189`

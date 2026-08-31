# テストデータ — Issue #113

作成日: 2026-09-01
環境: http://localhost:3000（`pnpm dev` / 起動済みのものを使用）
agent-browser セッション名: `seed-113`

`.thread/113/testing.md`「テストデータの準備」の手順どおりにブラウザ操作で作成した。

## アカウント

| 項目 | 値 |
| --- | --- |
| メールアドレス | `test-user-113@example.com` |
| パスワード | `TestUser113Pass!` |

`/signup` から新規登録。登録と同時にセッションが張られ `/` へ遷移した。

## トピック

| 項目 | 値 |
| --- | --- |
| 名前 | `読書ノート` |
| topicId | `01a059fd-b9e0-726c-9373-9e17ea0060d8` |
| URL | http://localhost:3000/topics/01a059fd-b9e0-726c-9373-9e17ea0060d8 |

説明は未入力。

## ドキュメント

| 項目 | 値 |
| --- | --- |
| タイトル | `読書メモまとめ` |
| documentId | `01a059fe-06fc-771c-924e-047b220a7a94` |
| URL | http://localhost:3000/documents/01a059fe-06fc-771c-924e-047b220a7a94 |

本文・出典メモは未入力（本 Issue の確認には不要）。

## 実行した準備作業

1. `/signup` で `test-user-113@example.com` を登録 → `/` へ遷移
2. `/topics` で「新しいトピックの名前」に `読書ノート` を入力し「追加」 → 一覧に `読書ノート` が出現
3. 一覧の `読書ノート` を選択 → `/topics/01a059fd-b9e0-726c-9373-9e17ea0060d8`（topicId を取得）
4. 「新しいドキュメント」を選択 → `/topics/01a059fd-b9e0-726c-9373-9e17ea0060d8/documents/new`
5. タイトル欄に `読書メモまとめ` を入力し「保存」 → `/documents/01a059fe-06fc-771c-924e-047b220a7a94`（documentId を取得）

## 作成後に観測した状態

- `/documents/{documentId}`: `読書メモまとめ`（`heading` level=3）と、その上にリンク `読書ノート`（`href="/topics/01a059fd-b9e0-726c-9373-9e17ea0060d8"`）。フォールバック文言 `所属トピック` は出ていない
- `/topics/{topicId}`: 見出し `読書ノート`、ドキュメント一覧に `読書メモまとめ 9月1日 更新`、`新しいドキュメント` の導線あり
- `/topics/{topicId}/documents/new`: 「保存」ボタンの下にリンク `読書ノート`。ヘッダー左に `トピックへ戻る` の戻り矢印（別リンク）

## 備考

- 準備手順で想定外の挙動は発生しなかった
- `agent-browser` の `batch` に渡す JS はシングルクォートが剥がれるため、`eval` の単独実行に切り替えて href を確認した（アプリ側の問題ではない）

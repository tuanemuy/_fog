# PR Review #009 — [実装] タイムライン: メモ投稿・閲覧・絞り込み・日付ジャンプ (#2)

**PR:** #88
**Date:** 2026-08-26
**Round:** 9回目（**スコープラウンド・Phase 4 の動作検証からの戻り**）

**対象:** `apps/web/app/presentation/errorDisplay.ts` / `apps/web/app/presentation/__tests__/errorDisplay.test.ts`

## Summary

- Blockers: 0
- Warnings: 0
- Verdict: **APPROVED**（スコープラウンドで fix ゼロ。再検証へ進む）

## 直した不具合

動作検証のエッジケース3 で、10,001 文字のメモ投稿時の画面文言が `エラーが発生しました` という汎用文言になっており、「本文が長すぎる」旨が伝わらなかった。

**原因:** `displayError` は `extractSerializedError`（thrown value から `kind` 付きペイロードを読む関数）を通していたが、UI が握っているのは既に抽出済みの `SerializedError`。抽出済みの値をもう一度通すと `kind: "unknown"` へ落ち、種別ごとの文言テーブルが既定の1文へ潰れる。`LogoutButton` も同じ形。

**修正:** 表示層の入口に `toDisplayError(error) = asSerializedError(error) ?? extractSerializedError(error)` を置き、`displayError` と `sanitizeRouteError` の両方をそこへ通して冪等にした。

## 修正の検証結果

- **`asSerializedError` の判定の安全性: 正しい** — `kind` は8種の allow-list 照合で、`code` / `message` / `retryable` / `fieldErrors` まで検査して既知キーから再構築する。`Error` / `CodedError`（判別子は `serializedKind`）/ `AppServerError`（`kind` を持たず `serialized` を持つ）はいずれも `null` を返して従来経路へ落ちる。外部入力由来の値が届いても、この段が決めるのは文言だけ（status・redaction・ログは transport 境界のまま）
- **`extractSerializedError` の invariant: 正しい** — 当該関数も `asSerializedError` も `toClientError` も middleware も無変更。追加されたのは表示層入口の一段だけ
- **`sanitizeRouteError` への適用: 妥当** — 片方だけ冪等だと同型バグが戻るという理由づけが成立し、DEV/prod のログ分岐も redaction 責務も後退していない
- **追加テストの実効性: 正しい** — 一続きのテストは `MemoBody.create` の実物の throw → `serializeError` → `redactForClient` → `AppServerError` → `extractSerializedError` → `displayError` を実物で通す。修正を戻すと 3 failed / 21 passed、戻すと 24 passed を実測で確認

## 指摘一覧

なし。

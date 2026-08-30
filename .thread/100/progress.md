# 残存課題 — Issue #100

**作成日:** 2026-08-30

計画（`plan.md`）のスコープ内は AC-1〜AC-11 まで全て実装済み。以下はスコープ外として意図的に残した既知の制限とフォローアップ。

## 既知の制限（`docs/test.md` の DOM 節にも記載）

### 1. ルート loader 経路の `isDisplayableDocumentId` → `DocumentNotFound` が未カバー

- **内容:** AC-6 が検証するのは `DocumentFeed`（leaf）が不在を判定して `DocumentNotFound` を返す経路のみ。ルートの loader が `isDisplayableDocumentId` で弾いて `DocumentNotFound` に落とす経路は DOM テストが無い。
- **理由:** ハーネスはメモリ履歴のスタブルートで組んでおり、production のルート定義（`validateSearch` を含む）を再現しない。ルート定義ごと読み込む形はテスト基盤の設計判断（ADR-002 のレンダリング境界）を越える。
- **影響範囲:** ルート側で不在判定を壊しても DOM テストは緑のまま。

### 2. ハーネスが `validateSearch` と search のシリアライズを再現しない

- **内容:** `renderWithRouter` のスタブルートは production の `/` ルートが持つ `timelineSearchSchema.parse` を持たない。AC-4 が主張する href の値は、production ではなくハーネスが組んだ URL を見ている。
- **理由:** production のルートツリーを丸ごと読み込むとサーバー専用モジュールのグラフに入る（ADR-002）。
- **影響範囲:** search パラメータのスキーマ変更は DOM テストでは検出できない。`renderWithRouter` の JSDoc に明記済み。

### 3. `DocumentFeed` 内 `loadTopicName` の `isNotFoundError` フォールバックが未カバー

- **内容:** `DocumentFeed` には同形の `if (isNotFoundError(error)) return null;` が2箇所ある（leaf 自身の catch と `loadTopicName` のもの）。後者を変異させてもどのテストも red にならない（実装時の変異スポットチェックで確認）。
- **理由:** トピック名の取得失敗時のフォールバックは Issue #100 が名指しした4分岐に含まれず、`plan.md` のスコープ外。
- **影響範囲:** トピック名のフォールバック分岐は引き続きテストで守られていない。

## フォローアップ（Phase 5 で起票を検討する）

- 上の制限1・3を含め、新設した Norm（「描画分岐を追加・変更したら DOM テストを添える」）が含意するのにまだ覆われていない分岐: ルート loader の `isDisplayableDocumentId`、`TimelineBoard` / `TopicDetailBoard` / `HistoryBoard` の同型分岐。
- 操作系（クリック・入力）の分岐検証には `@testing-library/user-event` の追加が要る。本 Issue は描画結果の検証に絞ったため入れていない。
- `CLAUDE.md` から DOM テスト層への直接の導線。現状の到達経路は `CLAUDE.md` → `docs/frontend_implementation_example.md` の preamble → `docs/test.md` の DOM 節で、1ホップ挟まる（`plan.md`「実装後にユーザーへ提案すること」の項目）。

# 残存課題 — Issue #4: トピック管理（作成・一覧・詳細・編集・完了）

steps.md のステップ 1〜16 はすべて完了し、`pnpm typecheck` / `lint` / `format:check` / `test`（unit 1258・integration 480）はいずれも緑。以下は**完了はしているが、後続スライスへ引き渡す前提や意図的な制限**として記録する。

## 1. `spec/domains/knowledge.md#Topic` の振る舞い表に `touch` の行が無い

- **内容:** `updateTopic` の冪等指定（現状態と同じ `archived` の指定）でも `version` を進める必要がある（TC-updateTopic-007 / 008）ため、ドメインに `Topic.touch` を足した。経緯と代替案の却下理由は `adr.md` ADR-003。
- **理由:** spec の振る舞い表は `create` / `rename` / `changeDescription` / `archive` / `unarchive` / `softDelete` / `restore` の 7 つで、内容を変えずに `version` だけ進める関数を持たない。一方 `spec/usecases/knowledge.md#createDocument` の手順 6 は「作成先トピックを **touch する**」と既に書いており、表の側の漏れと読むのが自然。
- **影響範囲:** #5（ドキュメント作成スライス）が同じ `touch` を要る。spec-sync で `spec/domains/knowledge.md#Topic` の振る舞い表に 1 行足すのが片付けとして残る。
- **フォローアップ:** spec-sync の対象。本 Issue のスコープ（実装スライス）を越えるため、ここでは spec を書き換えていない。

## 2. `documents` / `source_links` に書き込み経路が無く、P-07 の配下ドキュメント・関連メモは実機で常に 0 件

- **内容:** 本スライスが `documents` / `document_revisions` / `source_links` に持つのは**スキーマと読み取りポート 3 本だけ**で、書き込み経路を 1 つも作っていない（plan.md スコープ）。
- **影響範囲:** Phase 4 の動作検証で実機確認できるのは 0 件側の表示だけ。非 0 件側は統合テスト（`getTopic` / `listTopics` の各 integration スイート）が行を直接組み立てて担保している。
- **フォローアップ:** #5 以降のドキュメントスライスが書き込み経路を足した時点で、P-07 の非 0 件表示が実機で確認可能になる。

## 3. P-07 のドキュメント行がリンクではなく、「新しいドキュメント」ボタンも無い

- **内容:** 配下ドキュメント一覧は表示するが、行を P-08（ドキュメント詳細）へのリンクにしていない。0 件時の案内も、リンクではなく 2 行の説明文にとどめている。
- **理由:** 遷移先の P-08 / P-09 がスコープ外（`PAGE-topic-detail-004` / `005`）で未実装のため、押せるのに何も起きない導線（dead affordance）を置くより無いほうがよいと判断した。steps.md はこの見せ方を「実装フェーズが決める」としている。
- **影響範囲:** `spec/design/pages/topic-detail.html` のモックとは見た目が食い違う（モックにはドキュメント導線がある）。
- **フォローアップ:** #5 以降でドキュメント画面が来たら、行をリンクにし 0 件時の案内を P-09 新規モードへの導線に差し替える。

## 4. P-07 に OCC 競合の UI が無い

- **内容:** `updateTopic` は読み取りと `save` を同一 `transactionSync` の中で行うため、クライアントが `expectedVersion` を持つ必要がなく、競合が UI に露出する窓が開かない。メモ編集（#3）が競合 UI を持つのと対照的。
- **理由:** 競合はドメイン側で発生しうるが、リクエスト側からは観測不能。`ConflictError("OPTIMISTIC_LOCK_FAILURE")` の契約自体はリポジトリ層のテストで固定してある（`adr.md` ADR-005 / `.thread/3/adr.md` ADR-005 と同じ理由）。
- **影響範囲:** plan.md AC-5 のうち OCC 部分は実機で観測できず、統合テストが担保する。testing.md もそう書いてある。

## 5. `RevisionNumber` を `domain/knowledge/valueObject.ts` に足した（steps.md は「不要」としていた）

- **内容:** steps.md ステップ 2 は `RevisionNumber` を本スライスでは不要としていたが、`spec/domains/knowledge.md` の `DocumentBase.latestRevision` が `RevisionNumber` 型であり、読み取りポートの返り値を spec どおりの形にするには必要だった。
- **理由:** knowledge は memo のブランド型を import しない規約のため、独自ブランドで定義した。
- **影響範囲:** なし（型の追加のみ。振る舞いは足していない）。

## 6. トピックを一括投入する手段が無い

- **内容:** シードスクリプトも開発用 RPC も存在せず、複数トピック・完了済みと進行中の混在は画面から手作業で作るしかない。
- **影響範囲:** Phase 4 の動作検証のコストが項目数に比例して増える。
- **フォローアップ:** 既存の Issue #82（オープン）が同じ課題を扱っている。本 Issue で新規起票しない。

# 実装手順 — Issue #5

本 Issue は spec-slice の縦スライスであり、**新規設計はしない**。各行の定義は spec 側が持ち、ここは実装順とその参照先を並べる。spec が持たない実装詳細（DTO のフィールド名・エラー分岐の書き方・境界値の実装形・コンポーネント分割）は**実装フェーズがコードを読んで決める** — ここで先取りしない。

## 設計

### ドメインモデルへの影響

| 対象 | 定義場所 | 現状 |
|---|---|---|
| `DocumentId` / `DocumentRevisionId` | spec/domains/knowledge.md#TopicId / DocumentId / DocumentRevisionId | `DocumentId` は実装済み、`DocumentRevisionId` が無い |
| `RevisionNumber`（knowledge） | spec/domains/knowledge.md#RevisionNumber | `create` のみ実装済み。`first()` / `next(n)` が無い |
| `DocumentTitle` / `DocumentBody` | spec/domains/knowledge.md#DocumentTitle / #DocumentBody | 実装済み |
| `ChangeReason` | spec/domains/knowledge.md#ChangeReason | 未実装。ドメインは常に非空を要求し、既定値の補完は application 層 |
| `Document`（集約ルート） | spec/domains/knowledge.md#Document | `reconstruct` のみ。本スライスは `create` を足す（`edit` / `rollback` / トラッシュ遷移は後続スライス） |
| `DocumentRevision` | spec/domains/knowledge.md#DocumentRevision | 未実装。生成は `Document` の振る舞い内部のみ（公開ファクトリを持たない） |
| `SourceLink` | spec/domains/knowledge.md#SourceLink | `reconstruct` のみ。`(documentId, memoId)` の同一性・重複除去は `Document.create` の責務 |
| `DocumentRepository`（本スライス分） | spec/domains/knowledge.md#DocumentRepository | 読み取り 3 メソッドのみ実装済み |
| `MemoRepository.listActiveByIds` | spec/domains/memo.md#MemoRepository | 未実装 |

不変条件は spec/domains/knowledge.md「不変条件」1〜4・10 が本スライスの範囲（5〜9 は編集・トラッシュのスライス）。

### ユースケース / アプリケーションロジック

| ユースケース | 定義場所 | 公開面 |
|---|---|---|
| `createDocument` | spec/usecases/knowledge.md#createDocument | 両方（本 Issue では人間 UI のみ配線） |
| `getDocument` | spec/usecases/knowledge.md#getDocument | 両方（同上） |
| `listDocumentSourceMemos` | spec/usecases/knowledge.md#listDocumentSourceMemos | 人間 UI ★ |
| `listDocumentsReferencingMemo` | spec/usecases/knowledge.md#listDocumentsReferencingMemo | 人間 UI ★ |
| `getTimeline` ほかの `sourceDocuments` 充填 | spec/usecases/memo.md#getTimeline 手順 2〜4 | 人間 UI |

配置は `packages/core/src/application/knowledge/` の既存ユースケース（`createTopic.ts` / `getTopic.ts`）と同じ形。DO への到達は `application/knowledge/gateway.ts`（ポート）＋ `application/knowledge/rpc.ts`（プリミティブのみの RPC 型）＋ `adapters/cloudflare/knowledgeGateway.ts`（実装）＋ `adapters/cloudflare/userDataDurableObject.ts`（RPC 入口）の 4 点セットを既存 topic 系に倣って増やす。出力射影は `application/knowledge/view.ts`。

### アダプター / 永続化 / 外部連携

- テーブル `documents` / `document_revisions` / `source_links` の DDL と索引は `packages/core/src/adapters/cloudflare/schema/userData.ts` に**既にある**（`spec/database/index.md#documents` / `#document_revisions` / `#source_links` が正本）。`schema_version` は v1 のまま（`schema/plan.ts` の JSDoc）。新しいマイグレーション段は起こさない
- ストアは `adapters/cloudflare/stores/documentRepository.ts`（読み取り 3 メソッドのみの既存ファイル）と `stores/memoRepository.ts` を拡張する
- 検索 projection は `adapters/cloudflare/search/projection.ts` が唯一の書き込み点（`upsertSearchEntry` / `rebuildSearchEntry` / `removeSearchEntry` / `currentSourceIds`）。`search_fts` へ直接 SQL を書かない
- 実装パターンの参照先: `docs/backend_implementation_example.md` の「Repository (OCC implementation)」「Unit of Work」「Durable Object entry points」

### UI / プレゼンテーション

**新規画面が 2 つ、既存画面の変更が 2 つ。**

| 画面 | 種別 | パス | デザイン |
|---|---|---|---|
| P-08 ドキュメント | **新規画面**（新規ルート＋新規コンポーネント一式） | `/documents/:id` | `spec/design/pages/document.html` |
| P-09 ドキュメント編集（**新規モードのみ**） | **新規画面**（新規ルート＋新規コンポーネント一式） | `/topics/:id/documents/new` | `spec/design/pages/document-edit.html` |
| P-07 トピック詳細 | 既存画面の変更 | `/topics/:id` | `spec/design/pages/topic-detail.html` |
| P-04 タイムライン | 既存画面の変更 | `/` | `spec/design/pages/timeline.html` |

- **デザインの新規作成は不要** — 上の 2 画面の HTML デザインは `spec/design/pages/` に既に存在する。実装はそれに忠実に行い、トークンは `spec/design/tokens.md`
- ルートは `apps/web/app/routes/_app/` に置く。既存の非ネストルートの命名（`topics_.$topicId.tsx`）に倣う。正確なファイル名は TanStack Router の規約に照らして実装時に決める
- 画面の要件・状態は `spec/pages/index.md#P-08` / `#P-09` / `#P-07` / `#P-04` が正本
- 実装パターンの参照先: `docs/frontend_implementation_example.md` — 「Streaming variant: defer the payload and show a skeleton」（P-08 の読み取り）、「Server Function (mutation)」「Form submission uses `useActionState`」（P-09 の保存）、「Held by the client (optimistic list updates)」（P-09 の出典メモ選択リスト）、「Error / Not Found」（不在時表示）
- **P-09 の保存は `useActionState` を伴う三層構成**（サーバーコンポーネント → `"use client"` の島 → React 19 プリミティブ）。フォームにサーバー関数を直結して pending / エラー UI を持たない形は CLAUDE.md が名指しで禁じている既定の失敗形
- **P-09 の出典メモ検索は新しい読み取りを起こさない** — 既存のタイムライン読み取り（`getTimeline` の `keyword` 絞り込み）を使う。全文検索ユースケースは #10 の担当

### 既存ドキュメントへの影響

- `spec/` の更新は不要（本 Issue は spec の転記であり、spec の持ち分を変えない）
- `spec/manual-tests/document.md` は P-08 / P-09 を含む完成形の手順書として既に存在する。本 Issue の範囲（S-DT-04 / 05 の閲覧側 / 07、S-TL-07）に該当する TC は本 Issue 完了時点で通るはずで、編集モード・履歴・削除に触れる TC は後続 Issue まで通らない。**手順書は書き換えない**
- コード側の「Limit:」JSDoc（`domain/knowledge/entity.ts` の `Document`、`ports/documentRepository.ts`、`domain/memo/ports/memoRepository.ts`）は、本スライスが持ち込んだ分を差し引いた記述へ更新する

## 実装ステップ

依存方向の順（domain → adapter → usecase → frontend → test）。**チェックリスト 99 行はすべてどこかのステップに属する。**

### 1. knowledge の値オブジェクトを補完する

- **台帳:** DOM-knowledge-002, DOM-knowledge-003, DOM-knowledge-006, DOM-knowledge-007, DOM-knowledge-008, DOM-knowledge-009
- **対象ファイル:** `packages/core/src/domain/knowledge/valueObject.ts`, `packages/core/src/domain/knowledge/errorCode.ts`
- **参照:** spec/domains/knowledge.md#TopicId / DocumentId / DocumentRevisionId、#RevisionNumber、#DocumentTitle、#DocumentBody、#ChangeReason
- **変更内容:** `DocumentRevisionId`（trim 後非空 / `InvalidRevisionId`）と `ChangeReason`（trim 後非空・改行なし・200 文字以内）を追加する。`RevisionNumber` に `first()` / `next(n)` を足す。`DocumentId` / `DocumentTitle` / `DocumentBody` は実装済みのため、spec の規則（境界値・エラーコード）との一致を確認するにとどめる
- **理由:** `Document.create` がリビジョン ID と変更理由を値オブジェクトとして受け取るため、これが無いとエンティティが書けない

### 2. Document / DocumentRevision / SourceLink を作成できるようにする

- **台帳:** DOM-knowledge-012, DOM-knowledge-013, DOM-knowledge-014
- **対象ファイル:** `packages/core/src/domain/knowledge/entity.ts`
- **参照:** spec/domains/knowledge.md#Document（`create` の行）、#DocumentRevision、#SourceLink
- **変更内容:** `Document.create` を追加する（`ActiveDocument`（`version: 0` / `latestRevision: 1`）＋リビジョン #1 の全文スナップショット＋重複除去済み SourceLink 群を返す。`sourceMemoIds` は空配列可）。`DocumentRevision` の型と内部ファクトリ、`SourceLink` の生成を足す。トピック・出典メモの実在検証はここでは**行わない**（application 層の責務）。`Document` の「Limit:」JSDoc を本スライスの持ち分に合わせて更新する
- **理由:** 作成の起点。不変条件 1〜4 をこの純関数で担保する

### 3. ポート契約に本スライス分のメソッドを足す

- **台帳:** DOM-knowledge-037, DOM-knowledge-040, DOM-knowledge-041, DOM-knowledge-042, DOM-knowledge-047, DOM-knowledge-050, DOM-knowledge-051, DOM-knowledge-053, DOM-knowledge-054, DOM-memo-020
- **対象ファイル:** `packages/core/src/domain/knowledge/ports/documentRepository.ts`, `packages/core/src/domain/memo/ports/memoRepository.ts`
- **参照:** spec/domains/knowledge.md#DocumentRepository、spec/domains/memo.md#MemoRepository
- **変更内容:** `DocumentRepository` に `insert` / `findById`（active のみ）/ `findByIdIncludingTrashed` / `listByIdsIncludingTrashed` / `insertRevision` / `insertSourceLinks` / `listSourceLinksByDocument` / `listSourceLinksByMemo` / `listSourceLinksByMemos` を追加。`MemoRepository` に `listActiveByIds`（`Versioned<ActiveMemo>[]`）を追加。**全メソッド同期契約（`Promise` を返さない）**。両ファイルの「Limit:」JSDoc を更新する
- **理由:** アダプターとユースケースの双方がこの契約に依存する

### 4. DOM-knowledge-022（document.created イベント）を見送り、理由を残す

- **台帳:** DOM-knowledge-022
- **対象:** Issue #5 のコメント（コードは変更しない）
- **参照:** spec/domains/knowledge.md 冒頭（「knowledge ドメインはイベントを定義しない」）、spec/async/index.md 全数表（「User Data DO のイベント型: 0 件」）、spec/inventory/domain.md（DOM-knowledge-015〜027 は存在しない）
- **変更内容:** チェックを付けず、上記 3 点を根拠に見送る旨を Issue にコメントする。詳細は `.thread/5/adr.md` ADR-001
- **理由:** 実装すると spec の 3 ファイルに反する。Issue の完了条件が定める「見送る行の扱い」に従う

### 5. MemoRepository.listActiveByIds をアダプターに実装する

- **台帳:** ADP-memo-008
- **対象ファイル:** `packages/core/src/adapters/cloudflare/stores/memoRepository.ts`
- **参照:** spec/domains/memo.md#memorepository、spec/database/index.md#memos
- **変更内容:** ID 群を `status = 'active'` に限って `Versioned<ActiveMemo>` で一括取得する。trashed・不在は区別せず結果から除外する。`user_id` の述語は置かない。バインドパラメータ 100 個の上限があるため、既存の `stores/bindChunks.ts` に従ってチャンクする
- **理由:** `createDocument` の出典メモ検証がこのメソッド 1 本に乗る（`listByIdsIncludingTrashed` は使わない — ゴミ箱内の存在事実を漏らさないため）

### 6. DocumentRepository の書き込みを実装する（projection 込み）

- **台帳:** ADP-knowledge-009, ADP-knowledge-019, ADP-knowledge-022
- **対象ファイル:** `packages/core/src/adapters/cloudflare/stores/documentRepository.ts`
- **参照:** spec/database/index.md#documents / #document_revisions / #source_links、spec/domains/search.md「インデックスの維持」、Issue #5 のコメント（#37 からの引き継ぎ）、`packages/core/src/adapters/cloudflare/search/projection.ts`
- **変更内容:** `insert` / `insertRevision` / `insertSourceLinks` を実装する。`insert` は**同じトランザクションで**当該ドキュメントのエントリを作り、出典メモのエントリも作り直す（`currentSourceIds` で既存 `source_ids` を持ち越す）。`insertRevision` は `(document_id, revision_number)` の一意制約違反を `ConflictError` に翻訳する。`insertSourceLinks` は複合 PK に任せて一括登録し、100 バインドパラメータ上限に沿ってチャンクする。DB 例外は `SystemError(DatabaseError)`
- **理由:** 検索索引の維持義務の履行者はここ。`search_fts` への直接 SQL は書かない

### 7. DocumentRepository の読み取りを実装する

- **台帳:** ADP-knowledge-012, ADP-knowledge-013, ADP-knowledge-014, ADP-knowledge-023, ADP-knowledge-025, ADP-knowledge-026
- **対象ファイル:** `packages/core/src/adapters/cloudflare/stores/documentRepository.ts`
- **参照:** spec/domains/knowledge.md#documentrepository、spec/database/index.md#source_links（`source_links_memo_idx` / PK 前方一致）
- **変更内容:** `findById`（PK 引き＋`status = 'active'`）/ `findByIdIncludingTrashed` / `listByIdsIncludingTrashed`（不在 ID は含めない）/ `listSourceLinksByDocument`（複合 PK の前方一致）/ `listSourceLinksByMemo`（`source_links_memo_idx`）/ `listSourceLinksByMemos`（1 クエリの一括逆引き）。JOIN によるユーザースコープは行わない
- **理由:** 3 つの読み取りユースケースとタイムラインの出典導線がこれらに乗る

### 8. createDocument ユースケースと DO の RPC 入口を作る

- **台帳:** UC-knowledge-006
- **対象ファイル:** `packages/core/src/application/knowledge/createDocument.ts`（新規）, `application/knowledge/rpc.ts`, `application/knowledge/gateway.ts`, `application/knowledge/view.ts`, `adapters/cloudflare/knowledgeGateway.ts`, `adapters/cloudflare/userDataDurableObject.ts`
- **参照:** spec/usecases/knowledge.md#createDocument（入力 DTO・出力 DTO・処理フロー 1〜8・エラーケース）
- **変更内容:** 処理フローどおりに実装する — トピックを OCC トークン付きで `findById`（Live のみ、`null` は `NotFoundError`）→ `sourceMemoIds` を重複除去して `listActiveByIds` で検証（要求 ID のうち欠けが 1 件でもあれば `NotFoundError` で全体失敗）→ `changeReason` 省略・trim 後空なら「作成」を補完 → `Document.create` → **作成先トピックを touch（`TopicRepository.save`、既存の `Topic.touch` を使う）** → `insert` / `insertRevision` / `insertSourceLinks` と projection を同一 `transactionSync` で確定。RPC 型はプリミティブのみ、値オブジェクトの再構築は DO 側で行う
- **理由:** S-DT-04 の中核。touch がレース排除の唯一の仕組み

### 9. getDocument ユースケースを作る

- **台帳:** UC-knowledge-011
- **対象ファイル:** `packages/core/src/application/knowledge/getDocument.ts`（新規）＋ステップ 8 と同じ 4 点セット
- **参照:** spec/usecases/knowledge.md#getDocument
- **変更内容:** `DocumentId.create` → `findById`（active のみ）→ `null` は `NotFoundError` → ビュー射影。**出典メモ一覧は含めない**
- **理由:** P-08 の本文表示。`version` は編集モード（S6）の `expectedVersion` の出所になる

### 10. listDocumentSourceMemos / listDocumentsReferencingMemo を作る

- **台帳:** UC-knowledge-014, UC-knowledge-015
- **対象ファイル:** `packages/core/src/application/knowledge/listDocumentSourceMemos.ts` / `listDocumentsReferencingMemo.ts`（新規）＋ステップ 8 と同じ 4 点セット
- **参照:** spec/usecases/knowledge.md#listDocumentSourceMemos / #listDocumentsReferencingMemo
- **変更内容:** それぞれ処理フローどおり — 存在確認は `findByIdIncludingTrashed`（人間 UI の読み取り経路）→ リンク取得 → 相手側を `listByIdsIncludingTrashed` で 1 クエリ一括取得 → `deleted` フラグ付きで射影。結果に含まれない ID（ハードデリート済み）は一覧に載せない。**いずれも人間 UI ★ なので AI 側 presentation には配線しない**
- **理由:** S-DT-07 と S-TL-07 の表示データ

### 11. タイムラインの出典導線（sourceDocuments）を埋める

- **台帳:** PAGE-timeline-009
- **対象ファイル:** `packages/core/src/application/memo/view.ts`（`toTimelineItemView` の「Limit: always empty today」JSDoc）, `application/memo/rpc.ts`, `adapters/cloudflare/userDataDurableObject.ts` のタイムライン読み取り, `apps/web/app/components/timeline/MemoEntry/index.tsx`
- **参照:** spec/usecases/memo.md#getTimeline（出力 DTO の `sourceDocuments` と処理フロー 2〜4）、spec/pages/index.md#P-04、spec/scenario/timeline.md#S-TL-07
- **変更内容:** DO のタイムライン読み取りの中で `listSourceLinksByMemos` → `listByIdsIncludingTrashed` を通し、`{ documentId, title, isTrashed }` を各行に載せる。DO 側で埋めることで `getTimeline` / `jumpToDate` / `showMemoInTimeline` の 3 経路が揃う。UI は「→ ドキュメントX」導線を複数並べ、`isTrashed` は「削除済みのドキュメント」表示で遷移不可にする
- **理由:** 受け口（`sourceDocuments`）は #2 が空配列で用意済みで、埋めるのが本スライスの持ち分だと JSDoc に明記されている

### 12. P-07 トピック詳細に P-08 / P-09 への導線を出す

- **台帳:** PAGE-topic-detail-004, PAGE-topic-detail-005
- **対象ファイル:** `apps/web/app/components/topicDetail/TopicDetailBoard/index.tsx`
- **参照:** spec/pages/index.md#P-07、spec/design/pages/topic-detail.html
- **変更内容:** 配下ドキュメント行を P-08 へのリンクにする（現在は「後続スライスなのでリンクにしない」というコメント付きの非リンク要素になっている。そのコメントも消す）。「新しいドキュメント」導線を `/topics/:id/documents/new` へ向ける（配下 0 件の空状態からも辿れること）
- **理由:** S-DT-04 の入口と S-DT-05 の入口

### 13. P-08 ドキュメントページを作る（新規画面）

- **台帳:** PAGE-document-001, PAGE-document-002, PAGE-document-003
- **対象ファイル:** `apps/web/app/routes/_app/`（新規ルート）, `apps/web/app/components/document/`（新規コンポーネント一式）
- **参照:** spec/pages/index.md#P-08、spec/design/pages/document.html、docs/frontend_implementation_example.md（streaming + skeleton、Error / Not Found）
- **変更内容:** `getDocument` と `listDocumentSourceMemos` を読み、本文を整形表示し、「元になったメモ」を本文と別領域に投稿日時付きで並べる（出典 0 件なら領域ごと非表示）。所属トピック（P-07）への導線、出典メモ選択でタイムラインの該当位置への遷移、ソフトデリート済みメモは「削除済みのメモ」表示で遷移不可。ドキュメント不在は「見つからない」表示＋所属トピックまたはトピック一覧への導線。`documentId` は URL 由来の外部入力なのでルートの transport 境界で検証する（既存 `topics_.$topicId.tsx` の `validateInput` / `isDisplayableTopicId` に倣う）
- **理由:** S-DT-05（閲覧側）と S-DT-07 の画面

### 14. P-09 ドキュメント編集ページの新規モードを作る（新規画面）

- **台帳:** PAGE-document-edit-001, PAGE-document-edit-002, PAGE-document-edit-003
- **対象ファイル:** `apps/web/app/routes/_app/`（新規ルート `/topics/:id/documents/new`）, `apps/web/app/components/documentEdit/`（新規コンポーネント一式）
- **参照:** spec/pages/index.md#P-09、spec/design/pages/document-edit.html、docs/frontend_implementation_example.md（Server Function (mutation) / `useActionState` / client-held optimistic list）
- **変更内容:** タイトル・本文の入力、出典メモの検索・選択による紐付け（任意・複数・選択解除可）、保存で `createDocument` を呼び成功時に P-08 へ遷移。タイトル空は保存不可、保存失敗は入力内容を保持してエラー＋リトライ、作成先トピック不在は「見つからない」表示＋トピック一覧への導線。出典メモの検索は既存のタイムライン読み取りの `keyword` 絞り込みを使う。選択済みリストは client 島が所有し、追加・削除は親状態の変更として扱う。**編集モード（`/documents/:id/edit`）・変更理由欄・競合警告は作らない**（S6）
- **理由:** S-DT-04 の入力画面

### 15. テストを実装する

- **台帳:** TC-createDocument-001〜025、TC-getDocument-001〜009、TC-listDocumentSourceMemos-001〜012、TC-listDocumentsReferencingMemo-001〜010（計 56 行）
- **対象ファイル:** `packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts` / `getDocument.integration.test.ts` / `listDocumentSourceMemos.integration.test.ts` / `listDocumentsReferencingMemo.integration.test.ts`（新規）, `packages/core/src/adapters/cloudflare/stores/__tests__/documentRepository.integration.test.ts`（新規）, `packages/core/src/domain/knowledge/__tests__/`（追記）, `apps/web/app/components/*/__tests__/`（追記）
- **参照:** spec/testcases/knowledge/createDocument.md / getDocument.md / listDocumentSourceMemos.md / listDocumentsReferencingMemo.md、plan.md「テスト方針」
- **変更内容:** 各テストケース表の 1 行を 1 テストに落とす。既存の `createTopic.integration.test.ts` / `getTopic.integration.test.ts` と `__tests__/helpers.ts` の作法に合わせる。projection の検証は「新値でヒットする / 旧値でヒットしない」という検索結果ベースで書く（発行 SQL の本数では書かない）
- **理由:** チェックリストの TC 行の実装そのものであり、AC-6 / AC-7 / AC-8 の唯一の担保

### 仕上げ

`pnpm typecheck && pnpm lint:fix && pnpm format` を通し、`pnpm test` を green にする。ステップ 4 の見送り理由を Issue #5 にコメントし、実装できた行にチェックを付ける。

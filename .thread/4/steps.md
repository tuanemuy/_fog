# 実装手順 — Issue #4

本 Issue は spec-slice のため、**設計は新規に起こさず、チェックリスト各行の定義場所への参照で埋める。** spec が持たない実装詳細（DTO のフィールド名、エラー分岐の具体、スニペットの作り方、ファイル名、コンポーネントの分割）は**ここで先取りせず、実装フェーズがコードを読んで決める**。

## 設計

### ドメインモデルへの影響

`packages/core/src/domain/knowledge/` は**まだ存在しない**（`domain/` 配下は `common/` / `identity/` / `memo/` のみ）。本 Issue がこのディレクトリを作る。ファイル構成・命名・ブランド型の作法は `packages/core/src/domain/memo/{valueObject,entity,errorCode}.ts` と `memo/ports/memoRepository.ts` に倣う（`spec/domains/knowledge.md` 冒頭の「コード規約」が `docs/backend_implementation_example.md` を指している）。

値オブジェクト:

| 台帳 ID | 追加するもの | 定義場所（正本） |
|---|---|---|
| DOM-knowledge-001 | `TopicId` / `DocumentId` / `DocumentRevisionId` | `spec/domains/knowledge.md#TopicId / DocumentId / DocumentRevisionId` |
| DOM-knowledge-004 | `TopicName` | `spec/domains/knowledge.md#TopicName` |
| DOM-knowledge-005 | `TopicDescription` | `spec/domains/knowledge.md#TopicDescription` |

`KnowledgeErrorCode` は `spec/domains/knowledge.md#エラーコード` が全数を持つ。**本スライスで使うのは `InvalidTopicId` / `InvalidDocumentId` / `EmptyTopicName` / `TopicNameMultiline` / `TopicNameTooLong` / `EmptyTopicDescription` / `TopicDescriptionTooLong` 周辺**だが、コードの定義そのものは spec の列挙をそのまま置いてよい（`memo/errorCode.ts` と同じ形）。

エンティティ:

| 台帳 ID | 追加するもの | 定義場所（正本） |
|---|---|---|
| DOM-knowledge-011 | `Topic`（`ActiveTopic` / `ArchivedTopic` / `TrashedTopic` / `LiveTopic` の直和 + `create` / `rename` / `changeDescription` / `archive` / `unarchive`） | `spec/domains/knowledge.md#Topic`、`spec/inventory/domain.md` L100 |

- `softDelete` / `restore` は**足さない**（削除スライスの持ち分。plan.md スコープ）。ただし `TrashedTopic` バリアントは行の再構築に必要なので型としては置く
- `rename` / `changeDescription` は `<T extends LiveTopic>(topic: T, ...) => T` で status を保存する（archived の rename が通る必要がある。TC-updateTopic-010）
- `Document` は**振る舞いを足さず**、`ActiveDocument` / `TrashedDocument` / `DocumentBase` の型と行からの再構築だけを置く（読み取りポートの返り値の型として必要。plan.md スコープ）。`SourceLink` も同様に型のみ
- `DocumentTitle` / `DocumentBody` は `ActiveDocument` の型を成立させるのに要る範囲で置く。`ChangeReason` / `DocumentPatch` / `RevisionNumber` / `DocumentRevision` は本スライスでは不要（`document_revisions` は**スキーマだけ**が対象）

ポート宣言（**本スライスが使う分だけ**。残りは所有スライスと共に来る旨を JSDoc に書く。`memo/ports/memoRepository.ts` の冒頭 JSDoc が取っている形）:

| 台帳 ID | 追加するもの | 定義場所（正本） |
|---|---|---|
| DOM-knowledge-029 | `TopicRepository.insert(topic)` | `spec/domains/knowledge.md#TopicRepository` |
| DOM-knowledge-030 | `TopicRepository.save(topic, expectedVersion)` | 同上 |
| DOM-knowledge-032 | `TopicRepository.findById(id)` — Live のみ | 同上 |
| DOM-knowledge-034 | `TopicRepository.listByUser({ includeArchived })` | 同上 |
| DOM-knowledge-043 | `DocumentRepository.listActiveByTopic(topicId)` | `spec/domains/knowledge.md#DocumentRepository` |
| DOM-knowledge-044 | `DocumentRepository.listActiveByTopics(topicIds)` | 同上 |
| DOM-knowledge-052 | `DocumentRepository.listSourceLinksByDocuments(documentIds)` | 同上 |
| DOM-memo-019 | `MemoRepository.listByIdsIncludingTrashed(ids)` | `spec/domains/memo.md#MemoRepository`、`spec/inventory/domain.md` L77 |

同期契約（`Promise` を返さない）・`userId` を引数に取らない（テナント分離）・`ExpectedVersion<T>` / `Versioned<T>` の扱いは `spec/domains/knowledge.md#ポート` の規約段落、および `packages/core/src/domain/common/transactionalRepository.ts` に従う。

**`DOM-knowledge-015` / `016` / `017` / `018`（topic.* イベント）は裁定待ち** — plan.md「スコープ / 裁定待ち」と `adr.md` ADR-001 を参照。転記元の spec 4 点が「knowledge はイベントを定義しない」で一致しており、実装するとその 4 点すべてと矛盾する。

### ユースケース / アプリケーションロジック

| 台帳 ID | ユースケース | 定義場所（正本） |
|---|---|---|
| UC-knowledge-001 | `createTopic`（公開面: 両方） | `spec/usecases/knowledge.md#createTopic` |
| UC-knowledge-002 | `updateTopic`（公開面: 両方） | `spec/usecases/knowledge.md#updateTopic` |
| UC-knowledge-003 | `listTopics`（公開面: 両方） | `spec/usecases/knowledge.md#listTopics` |
| UC-knowledge-004 | `getTopic` ★（人間 UI 専用） | `spec/usecases/knowledge.md#getTopic` |

入力 DTO・出力 DTO・処理フロー・エラーケースは上記 spec の各節が全部持っているので**転記する**。射影（`TopicView` / `TopicWithDocumentsView` / `RelatedMemoView`）も同じ節が定義する。**出力 DTO の日時は `Date`**（`spec/usecases/knowledge.md`「共通事項」の DTO 規約。ISO 文字列化は presentation の責務）。

- **★ は人間 UI 専用の印**である。`getTopic` は `actor` を持たないので、AI 側 presentation に配線しないことで排除する（`spec/usecases/knowledge.md`「共通事項」の二層の保証のうち配線分離側）。AI 側 presentation は本スライスに存在しないので、実装としては「作らない」で閉じる
- `createTopic` / `updateTopic` / `listTopics` は公開面「両方」だが、本スライスで配線するのは人間 UI だけである。**3 本とも `actor` を入力に持たない**ので、AI 経路が来ても振る舞いは同一になる（plan.md テスト方針の「AI 経路の TC」がこれを根拠にしている）
- **既存の分担に従う**: ドメイン遷移と `UnitOfWorkProvider.run` は Durable Object のメソッドの中で走り、usecase は Gateway 経由で RPC を打つ（`packages/core/src/adapters/cloudflare/userDataDurableObject.ts` の `postMemo` の JSDoc、`packages/core/src/application/memo/{gateway,rpc,view}.ts` の 3 点セット）。この形は #2 が確立したもので、本 Issue で変えない

### アダプター / 永続化 / 外部連携

スキーマ（**本 Issue が DDL を足す**。#3 は 1 行も足さなかったが本 Issue は足す側である）:

| 台帳 ID | 実装するもの | 定義場所（正本） |
|---|---|---|
| ADP-topics-001 | `topics` テーブル + `topics_live_idx` / `topics_trash_idx` / `topics_purge_idx` | `spec/database/index.md#topics`、`spec/inventory/adapter.md` L15 |
| ADP-documents-001 | `documents` テーブル + `docs_topic_active_idx` / `docs_topic_trashed_idx` / `docs_trash_idx` / `docs_purge_idx` / `docs_updated_idx` | `spec/database/index.md#documents`、`spec/inventory/adapter.md` L16 |
| ADP-document-revisions-001 | `document_revisions` テーブル + `doc_revs_doc_rev_uq` | `spec/database/index.md#document_revisions`、`spec/inventory/adapter.md` L17 |
| ADP-source-links-001 | `source_links` テーブル（複合 PK）+ `source_links_memo_idx` | `spec/database/index.md#source_links`、`spec/inventory/adapter.md` L18 |

- 置き場は `packages/core/src/adapters/cloudflare/schema/userData.ts` の `applyV1` の中。**`targetVersion` を動かさず v1 をその場で拡張する**（同ファイルと `schema/plan.ts` の JSDoc が定める規則）。`USER_DATA_TABLES` のロースターにも 4 テーブルを足す
- **`applyMemoTables` の後に置く** — `source_links.memo_id` が `memos.id` を FK 参照する
- `user_id` 列を持たず、索引名からも `user` を落とす（テナント分離は物理境界が担う）
- `documents.topic_id` に **FK を張らない**（`spec/database/index.md#documents` の設計判断。ADR-001）

リポジトリ実装（置き場と命名は `adapters/cloudflare/stores/{portName}.ts` に `create{PortName}(sql)` を置く既存規約に倣う）:

| 台帳 ID | 実装するもの | 定義場所（正本） |
|---|---|---|
| ADP-knowledge-001 | `TopicRepository.insert` | `spec/inventory/adapter.md` L105 |
| ADP-knowledge-002 | `TopicRepository.save`（OCC 条件付き更新） | `spec/inventory/adapter.md` L106 |
| ADP-knowledge-004 | `TopicRepository.findById`（Live のみ） | `spec/inventory/adapter.md` L108 |
| ADP-knowledge-006 | `TopicRepository.listByUser`（`topics_live_idx`） | `spec/inventory/adapter.md` L110 |
| ADP-knowledge-015 | `DocumentRepository.listActiveByTopic`（`docs_topic_active_idx`） | `spec/inventory/adapter.md` L119 |
| ADP-knowledge-016 | `DocumentRepository.listActiveByTopics`（1 クエリ） | `spec/inventory/adapter.md` L120 |
| ADP-knowledge-024 | `DocumentRepository.listSourceLinksByDocuments`（1 クエリ） | `spec/inventory/adapter.md` L128 |
| ADP-memo-007 | `MemoRepository.listByIdsIncludingTrashed` | `spec/inventory/adapter.md` L92 |

踏襲する既存パターン:

- OCC の条件付き `UPDATE` — `adapters/cloudflare/rowRunner.ts` の `updateMatchedRow` で一致行数を読み戻し、0 なら `ConflictError("OPTIMISTIC_LOCK_FAILURE")`。実例は `stores/memoRepository.ts` の `save` と `stores/userSettingsRepository.ts` の `save`
- エラー変換 — `stores/memoRepository.ts` の `mapDbError`（`RehydrationError → SystemError(DataIntegrityError)`、その他 `DatabaseError`）
- ID 群を受ける一括読み取り — **バインドパラメータ 100 個の上限**（CLAUDE.md「Storage limits」）があるのでチャンク分割が要る。`listActiveByTopics` / `listSourceLinksByDocuments` / `listByIdsIncludingTrashed` の 3 本が該当する。既存のチャンク実装が `stores/` にあるか確認して合わせる
- **`projection.ts` は呼ばない** — トピックはインデックスエントリを持たない（plan.md AC-7 / リスク）。`DocumentRepository` 側も本スライスは読み取りのみなので呼ぶ場面が無い

UoW コンテキスト:

- `packages/core/src/application/execution/unitOfWork.ts` の `UserDataUnitOfWorkContext` に `topicRepository` / `documentRepository` を足す
- 実装側 `packages/core/src/adapters/cloudflare/unitOfWork.ts` の `createContext()` に `createTopicRepository(sql)` / `createDocumentRepository(sql)` を足す（`now` は UoW ごとに 1 回だけ読んで共有する既存規約）
- **search projection は意図的にコンテキストに載せない**（既存 JSDoc の決定。トランザクション外から呼べてしまうため）

### UI / プレゼンテーション

**Phase 1.5 のデザインゲートはここを見る。デザインモックは `spec/design/pages/` に既存で、新規に描く必要は無い。**

#### 新規画面 — P-06 トピック一覧 `/topics`（**既存ルートは 17 行のプレースホルダなので、実質は新規**）

| 台帳 ID | 内容 | 定義場所（正本） |
|---|---|---|
| PAGE-topics-001 | トピック一覧ページ（進行中を説明文付きで一覧。読み込み中スケルトン、空は案内＋作成導線） | `spec/pages/index.md#P-06 トピック一覧`、`spec/inventory/frontend.md` L31 |
| PAGE-topics-002 | 完了済みセクションの開閉（0 件なら非表示） | 同 L32 |
| PAGE-topics-003 | トピック作成（名前必須・説明文任意。名前空はエラー表示） | 同 L33 |
| PAGE-topics-004 | トピック選択で P-07（`/topics/:id`）へ遷移 | 同 L34 |

- **デザインモック: `spec/design/pages/topics.html`**（既存。トークンは `spec/design/tokens.md`）
- 現状は `apps/web/app/routes/_app/topics.tsx` が「準備中です」の `<p>` だけを描いている。**中身を差し替える**。グローバルナビには既に登録済み（`components/layout/AppShell/navItems.ts` の `NAV_ITEMS`）なので `navTitle("/topics")` がそのまま使える
- 状態（`spec/pages/index.md#P-06`）: 読み込み中スケルトン / 空は案内＋作成導線 / 作成フォームエラーは名前空 / 完了済みセクションは 0 件なら非表示
- **所有権**: トピック作成は**リスト membership を変える**ので、CLAUDE.md「Frontend」の規則どおり**ローダーで種を撒いたクライアント島がリストを所有**し、作成フォームの action からサーバー関数を走らせる（フォームはリストの外にあり round trip を生き延びる）。`router.invalidate()` で再ベースする。参考実装は `apps/web/app/components/timeline/TimelineBoard/index.tsx`（リスト所有 + `useOptimistic` + `useActionState`）
- **ストリーミング**: 一覧は URL と 1:1 の内容なので、ローダーは `renderServerComponent(...)` の promise を**await せずに**渡し、`<Suspense fallback={<Skeleton/>}>` の下で流す（既存の `_app/index.tsx` / `_app/memos.$memoId.history.tsx` と同じ定型）
- **完了済みセクションの開閉はクライアント状態**であって `validateSearch` には載せない（plan.md リスク）
- **長押しメニューからの削除（PAGE-topics-005）は本スライスで足さない**（モックには導線があるが別スライスの持ち分）

#### 新規画面 — P-07 トピック詳細 `/topics/:id`

| 台帳 ID | 内容 | 定義場所（正本） |
|---|---|---|
| PAGE-topic-detail-001 | トピック詳細ページ（名前・説明文・配下ドキュメント・関連メモ。配下 0 件は作成導線、関連メモ 0 件はセクションを控えめ表示または非表示。トピック不在は「見つからない」＋一覧への導線） | `spec/pages/index.md#P-07 トピック詳細`、`spec/inventory/frontend.md` L36 |
| PAGE-topic-detail-002 | トピック名・説明文の編集（名前空は保存不可） | 同 L37 |
| PAGE-topic-detail-003 | 「完了にする」/「完了を解除」のワンアクション | 同 L38 |
| PAGE-topic-detail-006 | 関連メモ選択でタイムラインの該当位置へ（ソフトデリート済みは「削除済みのメモ」表示で遷移不可、ハードデリート済みは表示しない） | 同 L41 |

- **デザインモック: `spec/design/pages/topic-detail.html`**（既存）。ただし**ドキュメント関連の導線と削除メニューは本スライスの持ち分ではない**（`PAGE-topic-detail-004` / `005` / `007` はスコープ外）
- ルートは新規（`/topics/$topicId`）。**グローバルナビに属さない**ので `navTitle` は使えず、`head` は `apps/web/app/presentation/head.ts` の `routeHead` を直接呼ぶ（#3 の P-05 と同じ）
- **`topicId` は URL パラメータとして外部入力**になる。transport 境界（route の `params` 検証、またはサーバー関数の `inputValidator`）で検証する。`serverData` は internal-only なので外部入力を通さない（CLAUDE.md「Input validation」）
- 状態（`spec/pages/index.md#P-07`）: 読み込み中 → 表示 / 配下 0 件はドキュメント作成への導線 / 関連メモ 0 件はセクションを控えめ表示または非表示 / 編集フォームエラーは名前空 / **トピック不在は「見つからない」表示＋一覧への導線**
- **所有権**: 名前・説明文の編集と完了切替は、この画面の中では**リスト membership を変えない**ので、ページ側が `useOptimistic` とエラー UI を持つ（参考: `apps/web/app/components/timeline/MemoEntry/index.tsx` の item-local な形）。完了切替は P-06 のセクション配置を変えるが P-06 は別ページであり、`router.invalidate()` による再ベースで足りる
- **関連メモの遷移先は「タイムラインの該当位置」**であり、既存の指定メモ位置表示の経路（`spec/pages/index.md#P-04` の「指定メモ位置の表示」、#3 が実装した `showMemoInTimeline`）へ繋ぐ。ソフトデリート済み（`deleted: true`）は遷移させない
- **配下ドキュメント一覧は表示するが、本スライスに作成経路が無いので実機では常に 0 件**である（plan.md スコープ）。0 件時の作成導線は「P-09 の新規モードへ」だが、その遷移先（`PAGE-topic-detail-005`）はスコープ外なので、**導線の見せ方は実装フェーズが決める**（案内文だけに留めるか、リンク先が来るまでの扱いをどうするか）
- **UI 用語として「アーカイブ」を出さない**（`spec/scenario/document.md#S-DT-03` 補足）。ボタンは「完了にする」/「完了を解除」

### 既存ドキュメントへの影響

無し。`spec/manual-tests/document.md` の TC-01〜06 / 08 / 20 / 21 / 28 / 29 / 34 / 35 / 36 は未実装機能の手順書として既に書かれており、本 Issue の実装がそれに追いつく側なので stale にならない。

---

## 実装ステップ

チェックリスト 101 行をレイヤーの依存順（domain → adapter → usecase → RPC / DO → frontend → test）に並べ替えて束ねたもの。各ステップの「対象ファイル」は現状のコードから見た**予想であって固定ではない** — 実装フェーズが現物を読んで確定する。

### 1. knowledge の値オブジェクトとエラーコードを起こす

- **台帳:** DOM-knowledge-001 / 004 / 005
- **spec:** `spec/domains/knowledge.md#値オブジェクト`、`#エラーコード`
- **対象ファイル:** `packages/core/src/domain/knowledge/valueObject.ts`（新規）、`packages/core/src/domain/knowledge/errorCode.ts`（新規）
- **変更内容:** `TopicId` / `DocumentId` / `DocumentRevisionId`（trim 後非空）、`TopicName`（trim 後非空・改行なし・100 文字以内）、`TopicDescription`（trim 後非空・500 文字以内）を unique symbol ブランド型 + `create` ファクトリで置き、違反は `BusinessRuleError<KnowledgeErrorCode>` を throw する。`KnowledgeErrorCode` は spec の列挙をそのまま置く。作法は `packages/core/src/domain/memo/{valueObject,errorCode}.ts` に倣う
- **理由:** これ以降すべての土台。`domain/knowledge/` ディレクトリ自体が存在しないので、ここが起点になる

### 2. `Topic` エンティティと、読み取りに要る `Document` / `SourceLink` の型を起こす

- **台帳:** DOM-knowledge-011
- **spec:** `spec/domains/knowledge.md#Topic`、`#Document`、`#SourceLink`、`spec/inventory/domain.md` L100
- **対象ファイル:** `packages/core/src/domain/knowledge/entity.ts`（新規）
- **変更内容:** `ActiveTopic` / `ArchivedTopic` / `TrashedTopic` / `LiveTopic` / `Topic` の直和と、`create` / `rename` / `changeDescription` / `archive` / `unarchive` を純関数で置く（`now: Date` と `id` は引数で受け、`version + 1` と `updatedAt` を進め、不正遷移は引数型で表現不能にする）。行からの再構築（`reconstruct`）も `memo/entity.ts` の形に倣って足す。**`softDelete` / `restore` は足さない。** `ActiveDocument` / `TrashedDocument` / `SourceLink` は読み取りポートの返り値として必要な**型と再構築だけ**を置き、振る舞いを足さない
- **理由:** `createTopic` / `updateTopic` が呼ぶ遷移そのもの。読み取り側の型もここで揃わないとポートが書けない

### 3. ポートを宣言する（`TopicRepository` / `DocumentRepository` / `MemoRepository` への 1 本追加）

- **台帳:** DOM-knowledge-029 / 030 / 032 / 034 / 043 / 044 / 052、DOM-memo-019
- **spec:** `spec/domains/knowledge.md#TopicRepository` / `#DocumentRepository`、`spec/domains/memo.md#MemoRepository`
- **対象ファイル:** `packages/core/src/domain/knowledge/ports/topicRepository.ts`（新規）、`packages/core/src/domain/knowledge/ports/documentRepository.ts`（新規）、`packages/core/src/domain/memo/ports/memoRepository.ts`
- **変更内容:** 上表の 8 メソッドを spec のシグネチャどおり宣言する。**同期契約**（`Promise` を返さない）、**`userId` 引数を取らない**、`save` は `ExpectedVersion<Topic>` を必須引数に取る（「読まずに書く」を型エラーにする）。**本スライスが使わないメソッドは宣言しない**で、その旨と所有スライスへの言及を冒頭 JSDoc に書く（`memo/ports/memoRepository.ts` が取っている形）
- **理由:** これ以降のすべてのステップの型の土台。ポートが無いと adapter も usecase も書けない

### 4. `topics` / `documents` / `document_revisions` / `source_links` の DDL を v1 に足す

- **台帳:** ADP-topics-001 / ADP-documents-001 / ADP-document-revisions-001 / ADP-source-links-001
- **spec:** `spec/database/index.md#topics` 〜 `#source_links`、`spec/inventory/adapter.md` L15〜18
- **対象ファイル:** `packages/core/src/adapters/cloudflare/schema/userData.ts`
- **変更内容:** `applyKnowledgeTables(sql)` を足し、`applyV1` の中の **`applyMemoTables` の後**（`source_links.memo_id` の FK が `memos` を要る）に呼ぶ。直和 CHECK・`trashed_with IS NULL OR trashed_with = topic_id` の CHECK・`doc_revs_doc_rev_uq`・複合 PK・FK ON DELETE CASCADE と、spec が列挙する索引をすべて置く。`user_id` 列を持たず索引名からも `user` を落とす。`documents.topic_id` に **FK を張らない**。`USER_DATA_TABLES` に 4 テーブルを足す。**`targetVersion` は 1 のまま動かさない**（同ファイル JSDoc の規則）
- **理由:** 以降のリポジトリ実装と統合テストの前提。既存の `applyMemoTables` の記述スタイル（テーブルごとに関数を分け、JSDoc で「なぜその CHECK / 部分索引か」を書く）に倣う

### 5. `TopicRepository` を実装する

- **台帳:** ADP-knowledge-001 / 002 / 004 / 006
- **spec:** `spec/inventory/adapter.md` L105 / 106 / 108 / 110、`spec/database/index.md#topics`
- **対象ファイル:** `packages/core/src/adapters/cloudflare/stores/topicRepository.ts`（新規）
- **変更内容:** `createTopicRepository(sql: SqlStorage): TopicRepository` を置き、`insert` / `save`（OCC 条件付き `UPDATE` を `updateMatchedRow` で書き、0 行更新は `ConflictError("OPTIMISTIC_LOCK_FAILURE")`）/ `findById`（Live のみ。trashed は `null`）/ `listByUser`（`topics_live_idx` を使い `includeArchived` に応じた安定順序）を実装する。行 ↔ エンティティの変換とブランド再構築はアダプター境界の責務で、不整合な行は `mapDbError` 経由で `SystemError(DataIntegrityError)` へ。**`projection.ts` を呼ばない**（トピックはインデックスエントリを持たない）
- **理由:** チェックリストの ADP 4 行。AC-5（可視性と OCC）と AC-7（projection を呼ばないこと）の実体

### 6. `DocumentRepository` の読み取り 3 本を実装する

- **台帳:** ADP-knowledge-015 / 016 / 024
- **spec:** `spec/inventory/adapter.md` L119 / 120 / 128、`spec/database/index.md#documents` / `#source_links`
- **対象ファイル:** `packages/core/src/adapters/cloudflare/stores/documentRepository.ts`（新規）
- **変更内容:** `listActiveByTopic`（`docs_topic_active_idx`。`Versioned<ActiveDocument>[]`。不在トピックは空配列）/ `listActiveByTopics`（複数トピック分を **1 クエリ**で）/ `listSourceLinksByDocuments`（documentId 群 → 出典リンクを **1 クエリ**で逆引き）を実装する。**バインドパラメータ 100 個の上限**を超える ID 群はチャンク分割する（CLAUDE.md「Storage limits」）。書き込みメソッドは足さない
- **理由:** `listTopics` / `getTopic` の N+1 回避（TC-listTopics-008 / TC-getTopic-008）がこの 3 本に乗る

### 7. `MemoRepository.listByIdsIncludingTrashed` を実装する

- **台帳:** ADP-memo-007
- **spec:** `spec/inventory/adapter.md` L92、`spec/domains/memo.md#MemoRepository`
- **対象ファイル:** `packages/core/src/adapters/cloudflare/stores/memoRepository.ts`
- **変更内容:** ID 群を trashed 含め一括取得する（存在しない = ハードデリート済み ID は結果に含めない）。バインドパラメータ上限のチャンク分割は同上。既存の行 → `Memo` 変換を再利用する
- **理由:** `getTopic` の `relatedMemos`（本文抜粋・投稿日時・削除済みフラグ）がこれ 1 本で成立する（TC-getTopic-005 / 006 / 007 / 008）

### 8. UoW コンテキストに `topicRepository` / `documentRepository` を足す

- **spec:** CLAUDE.md「Unit of Work」（コンテキストが公開するのは集約リポジトリ・非集約ストア・在トランザクションの副作用登録点）、`spec/database/index.md`（DO クラスごとのロースター）
- **対象ファイル:** `packages/core/src/application/execution/unitOfWork.ts`、`packages/core/src/adapters/cloudflare/unitOfWork.ts`
- **変更内容:** `UserDataUnitOfWorkContext` に 2 つのリポジトリを足し、実装側 `createContext()` で `createTopicRepository(sql)` / `createDocumentRepository(sql)` を生成する（`now` は UoW ごとに 1 回だけ読んで共有する既存規約）。**search projection はコンテキストに載せない**（既存 JSDoc の決定）
- **理由:** DO の `transactionSync` の中からリポジトリへ到達する唯一の経路

### 9. `application/knowledge` の view / rpc / gateway を起こす

- **spec:** `spec/usecases/knowledge.md`「共通事項」（DTO 規約・日時は `Date`）、各ユースケース節の出力 DTO、CLAUDE.md「Errors cross the request Worker ↔ Durable Object boundary as a value envelope」
- **対象ファイル:** `packages/core/src/application/knowledge/{view,rpc,gateway}.ts`（すべて新規）
- **変更内容:** `TopicView` / `TopicWithDocumentsView` / `RelatedMemoView` と `to*View` の射影、`*RpcInput` / `*RpcView`（**primitive のみ。`Date` は epoch ms**）、`interface KnowledgeGateway` を置く。3 点セットの構造は `packages/core/src/application/memo/{view,rpc,gateway}.ts` に倣う
- **理由:** UC 4 本の出力がこれを共有し、RPC 境界の型もここで決まる

### 10. `createTopic` / `updateTopic` / `listTopics` / `getTopic` を実装する

- **台帳:** UC-knowledge-001 / 002 / 003 / 004
- **spec:** `spec/usecases/knowledge.md#createTopic` / `#updateTopic` / `#listTopics` / `#getTopic`
- **対象ファイル:** `packages/core/src/application/knowledge/{createTopic,updateTopic,listTopics,getTopic}.ts`（すべて新規）
- **変更内容:** 入力 DTO・出力 DTO・処理フロー・エラーケースを spec の各節から転記する。`findById` の `null` → `NotFoundError` の変換はユースケースの責務。`updateTopic` は `name` / `description` / `archived` を入力に応じて合成適用し、**現状態と同じ `archived` 指定は遷移を呼ばないが `save` は走る**（TC-updateTopic-007 / 008）。`description` の `undefined`（変更しない）と `null`（削除）を潰さない。`listTopics` は `listByUser` + `listActiveByTopics` の 2 クエリ、`getTopic` は `findById` + `listActiveByTopic` + `listSourceLinksByDocuments` + `listByIdsIncludingTrashed` で、いずれも**トピック件数・ドキュメント件数分の N+1 にしない**。`getTopic` は ★ なので AI 側へ配線しない
- **理由:** 4 つの AC（AC-2〜AC-5）の中核

### 11. Durable Object の RPC 入口と Gateway・DI・fake を配線する

- **spec:** CLAUDE.md「Errors cross the request Worker ↔ Durable Object boundary as a value envelope」、既存の `postMemo` の JSDoc、CLAUDE.md「Input validation」（RPC は 3 番目の検証点ではなく、DO 内の VO 再構築が 2 番目の検証点）
- **対象ファイル:** `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`、`packages/core/src/adapters/cloudflare/knowledgeGateway.ts`（新規）、`packages/core/src/application/di/types.ts`、`packages/core/src/application/di/serverCloudflare.ts`、`packages/core/src/application/__tests__/fakes/fakeKnowledgeGateway.ts`（新規）
- **変更内容:** `createTopic` / `updateTopic` / `listTopics` / `getTopic` の 4 メソッドを DO に `this.envelope(...)` で包んで足し、**ドメイン遷移と `UnitOfWorkProvider.run` は DO の中**で走らせる（`postMemo` と同じ形）。VO の再構築が 2 番目の入力検証点。`createKnowledgeGateway(bindings)` を `memoGateway.ts` に倣って書き、`RequestContainer` に `knowledgeGateway` を足して `createRequestContainer()` で渡す。fake gateway も同じメソッドを持たせる
- **理由:** リクエスト側コンテナは UoW を持たないので、この経路以外に書き込みの手段が無い

### 12. P-06 トピック一覧ページを実装する

- **台帳:** PAGE-topics-001 / 002 / 003 / 004
- **spec:** `spec/pages/index.md#P-06 トピック一覧`、`spec/inventory/frontend.md` L31〜34、デザイン `spec/design/pages/topics.html`、トークン `spec/design/tokens.md`
- **対象ファイル:** `apps/web/app/routes/_app/topics.tsx`（プレースホルダを差し替え）、`apps/web/app/components/` 配下の新規コンポーネント群（Feed / Board / action / schema）
- **変更内容:** 進行中トピックを説明文付きで一覧し、完了済みを下部の開閉セクションへ畳む（0 件なら非表示）。名前必須・説明文任意の作成フォーム（名前空はエラー表示）。トピック選択で `/topics/:id` へ。4 状態（読み込み中スケルトン / 空は案内＋作成導線 / 作成フォームエラー / 完了済み 0 件で非表示）。**ローダーは `renderServerComponent(...)` を await せずに渡し**、`<Suspense>` の下で流す。**リスト所有はクライアント島**（作成は membership を変えるため）。`listTopics` は `includeArchived: true` で 1 回だけ引き、UI 側で進行中 / 完了済みに分ける。**長押し削除は足さない**
- **理由:** S-DT-01 の入口であり、P-07 への唯一の導線

### 13. P-07 トピック詳細ページを実装する

- **台帳:** PAGE-topic-detail-001 / 002 / 003 / 006
- **spec:** `spec/pages/index.md#P-07 トピック詳細`、`spec/inventory/frontend.md` L36〜38 / L41、デザイン `spec/design/pages/topic-detail.html`
- **対象ファイル:** `apps/web/app/routes/_app/` 配下の新規ルート（`/topics/$topicId`）、`apps/web/app/components/` 配下の新規コンポーネント群、`apps/web/app/routeTree.gen.ts`（生成物）
- **変更内容:** トピック名・説明文の表示と編集（名前空は保存不可）、「完了にする」/「完了を解除」のワンアクション（**「アーカイブ」という語を出さない**）、配下ドキュメント一覧、関連メモ一覧（選択でタイムラインの該当位置へ。ソフトデリート済みは「削除済みのメモ」表示で遷移不可、ハードデリート済みは表示しない）。5 状態（読み込み中 / 配下 0 件は作成導線 / 関連メモ 0 件は控えめ表示または非表示 / 編集フォームエラー / **トピック不在は「見つからない」＋一覧への導線**）。`head` は `routeHead` を直接呼ぶ。**`topicId` は transport 境界で検証する**。編集・完了切替は**ページ所有の in-item mutation**として `useOptimistic` とエラー UI を持ち、`router.invalidate()` で再ベースする。**削除メニュー・ドキュメント作成遷移は足さない**
- **理由:** S-DT-02 の詳細側と S-DT-03 の実体

### 14. ドメイン層のユニットテストを書く

- **台帳:** TC-createTopic-003〜011、TC-updateTopic-004〜010 / 015〜019 の値オブジェクト・遷移部分
- **spec:** `spec/testcases/knowledge/createTopic.md`、`spec/testcases/knowledge/updateTopic.md`
- **対象ファイル:** `packages/core/src/domain/knowledge/__tests__/{valueObject,entity}.test.ts`（新規）
- **変更内容:** `TopicName`（空 / 空白のみ / 改行 / 100 / 101）・`TopicDescription`（空文字 / 500 / 501）・`TopicId`（空文字）の境界と、`Topic` の遷移（`create` が `version: 0` / `active`、`rename` / `changeDescription` / `archive` / `unarchive` が `version + 1` と `updatedAt` を進めること、archived の rename が status を保存すること、往復が成立すること）を固定する。書き方は `packages/core/src/domain/memo/__tests__/{valueObject,entity}.test.ts` に倣う。**同じ境界をユニットと統合の両方で二重に書かない**（plan.md テスト方針）
- **理由:** 値オブジェクトと遷移は I/O を持たないので、node pool のユニットで足りる

### 15. アダプター / ユースケースの統合テストとスキーマテストを書く

- **台帳:** TC 行 61 件のうちステップ 14 に属さないもの、AC-6 / AC-7
- **spec:** `spec/testcases/knowledge/{createTopic,updateTopic,listTopics,getTopic}.md`、`spec/database/index.md#topics` 〜 `#source_links`
- **対象ファイル:** `packages/core/src/application/knowledge/__tests__/{createTopic,updateTopic,listTopics,getTopic}.integration.test.ts`（新規）、`packages/core/src/adapters/cloudflare/stores/__tests__/{topicRepository,documentRepository}.integration.test.ts`（新規）、`packages/core/src/adapters/cloudflare/stores/__tests__/memoRepository.integration.test.ts`、`packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts`
- **変更内容:** plan.md「テスト方針」の振り分けに従って書く。
  - `documents` / `source_links` に**書き込み経路が無い**ので、`getTopic` / `listTopics` の非 0 件ケースは行を直接組み立てて投入する
  - **N+1 の検証は呼び出し回数（または SQL 発行回数）で固定する** — 件数を増やしても増えないことが検出点
  - **projection を呼ばないことの検証**は、トピックの作成・更新・アーカイブ切替の後に `search_entries` / `search_fts` に行が増えていないことで見る
  - スキーマは既存の `schema.integration.test.ts` の実測比較（テーブル名一覧・索引名一覧・列数）へ 4 テーブル分を足し、CHECK 制約の効き（直和違反・`trashed_with != topic_id`・`doc_revs_doc_rev_uq` の重複）を直接 INSERT で確かめる
  - OCC の契約（`save` の 0 行更新 → `ConflictError`）は、`.thread/3/adr.md` ADR-005 と同じ理由でリポジトリ層のテストに置く（読み取り・判定・`save` が同一 `transactionSync` の中にあるため、ユースケース経由では窓が開かない）
  - ヘルパーは既存の `packages/core/src/adapters/cloudflare/__tests__/helpers.ts`・`packages/core/src/application/memo/__tests__/helpers.ts`（`withAccount()`）を使う
- **理由:** チェックリストの TC 行の大半と AC-5 / AC-6 / AC-7 がここで閉じる

### 16. AI 経路の 3 行を配線分離で満たし、静的ゲートを通す

- **台帳:** TC-createTopic-013、TC-listTopics-010、TC-updateTopic-021
- **spec:** `spec/usecases/knowledge.md`「共通事項」の二層の保証、同「ユースケース一覧と公開面」
- **対象ファイル:** ステップ 10 の usecase、テスト
- **変更内容:** 3 行が要求する「人間 UI と同一の振る舞い」は、`createTopic` / `updateTopic` / `listTopics` が **`actor` を入力に持たない**（分岐しようがない）ことをもって満たす。`getTopic` は ★ なので AI 側 presentation に配線しない — **AI 側 presentation はまだ存在しないので、実行時に確かめる対象を持たない**ことを記録して閉じる。最後に `pnpm --filter @repo/web cf:types` → `pnpm typecheck && pnpm lint:fix && pnpm format && pnpm test`
- **理由:** AC-8。3 行は実行時テストで満たすものではないので、無理に作らない

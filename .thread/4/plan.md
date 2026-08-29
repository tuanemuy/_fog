# 実装計画 — Issue #4: トピック管理（作成・一覧・詳細・編集・完了）

**Issue:** #4
**作成日:** 2026-08-29
**規模:** 通常
**実装方針:** steps.md

---

本 Issue は spec-slice（`spec-to-issues` が起票した縦スライス）である。**要件の正本は Issue #4 本文の実装チェックリスト 101 行と、その各行が指す `spec/`** であり、本ファイルはそれを検証可能な単位へ束ねたものである（再導出ではない）。

## 目的

トピック一覧（P-06）とトピック詳細（P-07）で、トピックの作成・一覧・名前/説明の編集・完了切替・関連メモ表示を動かす。knowledge 系テーブル（`topics` / `documents` / `document_revisions` / `source_links`）のスキーマもここで用意する。

## 受け入れ基準

| # | 基準（検証可能な形で） | 由来 | 対応ステップ |
|---|---|---|---|
| AC-1 | **実装チェックリスト 97 行の実装**（Issue #4 本文参照。スタブ・仮実装・部分実装は不可）。全 101 行のうち `DOM-knowledge-015` / `016` / `017` / `018`（topic.* イベント）4 行は**ユーザー裁定により「実装しない」で確定**し分母から外している（下の「スコープ / 裁定済み」） | Issue 本文「完了条件」 | 1〜16 |
| AC-2 | **S-DT-01（トピックを作成する）** が end-to-end で動く: `/topics`（P-06）の「新しいトピック」から名前（必須）と説明文（任意）を入力して作成でき、作成したトピックが一覧に現れる。名前が空・空白のみでは作成できずエラーが出る。説明文は省略できる | spec/scenario/document.md#S-DT-01、spec/pages/index.md#P-06、spec/usecases/knowledge.md#createTopic | 1, 2, 3, 5, 10, 12 |
| AC-3 | **S-DT-02（トピック一覧・詳細を閲覧する）** が end-to-end で動く: `/topics` に進行中トピックが説明文付きで並び、完了済みトピックは下部の「完了済み」セクションに畳まれて開閉できる（0 件なら非表示）。トピックが 1 件も無ければ空状態の案内＋作成導線が出る。トピックを選ぶと `/topics/:id`（P-07）へ遷移し、トピック名・説明文・配下ドキュメント一覧・関連メモ一覧が表示される。配下 0 件ならドキュメント作成への案内が出る。関連メモを選ぶとタイムラインの該当位置へ遷移し、ソフトデリート済みメモは「削除済みのメモ」表示で遷移できない。トピック不在（削除済み・ID 不正）は「見つからない」表示＋一覧への導線 | spec/scenario/document.md#S-DT-02、spec/pages/index.md#P-06 / #P-07、spec/usecases/knowledge.md#listTopics / #getTopic | 1〜13 |
| AC-4 | **S-DT-03（トピックを編集・完了にする）** が end-to-end で動く: P-07 から名前・説明文を変更して保存でき、名前を空にはできない。「完了にする」でトピックが P-06 の「完了済み」セクションへ移り、「完了を解除」で進行中へ戻る。**UI に「アーカイブ」という語を出さない**。完了と削除が並ぶ選択場面を作らない | spec/scenario/document.md#S-DT-03、spec/pages/index.md#P-07、spec/usecases/knowledge.md#updateTopic | 1〜11, 13 |
| AC-5 | **読み取りの可視性契約が透けて出る**: `TopicRepository.findById` は Live（active / archived）のみを返し trashed は `null`、`listByUser` はゴミ箱外のみ、`listActiveByTopic(s)` は active ドキュメントのみを返す。ユースケースは `null` を `NotFoundError` に変換し、不存在・ゴミ箱内・他ユーザー所有を区別しない。`updateTopic` の `save` 0 行更新は `ConflictError("OPTIMISTIC_LOCK_FAILURE")` として usecase → transport 境界まで届き、アプリ層でリトライされない | spec/domains/knowledge.md#TopicRepository、spec/usecases/knowledge.md 共通事項、CLAUDE.md「Retry strategy」、TC-updateTopic-012/013/014/020、TC-getTopic-010/011/012 | 3, 5, 6, 10, 15 |
| AC-6 | **knowledge 4 テーブルのスキーマが spec どおりに存在する**: `topics` / `documents` / `document_revisions` / `source_links` が直和 CHECK・`trashed_with` の一致 CHECK・`doc_revs_doc_rev_uq`・複合 PK・FK ON DELETE CASCADE と、`spec/database/index.md` が列挙する索引をすべて備える。`user_id` 列を持たない。`documents.topic_id` に FK を張らない。既存の `schema.integration.test.ts` の実測比較（テーブル名一覧・索引名一覧・列数）が更新されたうえで緑である | Issue 本文 ADP-topics-001 / ADP-documents-001 / ADP-document-revisions-001 / ADP-source-links-001、spec/database/index.md#topics 〜 #source_links | 4, 15 |
| AC-7 | **トピックは検索インデックスのエントリを持たないので、`TopicRepository` は `projection.ts` を呼ばない。** 作成・更新・アーカイブ切替のいずれでも `search_entries` / `search_fts` に行が生まれない。トピック名は projection に複製せず join で解決する契約が実装でも保たれる | Issue #4 コメント（#37 引き継ぎ）、spec/domains/knowledge.md#Topic の「インデックスへの影響」欄、TC-createTopic-001、TC-updateTopic-001/002 | 5, 15 |
| AC-8 | `pnpm typecheck && pnpm lint:fix && pnpm format && pnpm test` が通り、TC 行 61 件（createTopic 14 / getTopic 14 / listTopics 11 / updateTopic 22）に対応するテストが実際に走って緑である | CLAUDE.md「Development Commands」、Issue 本文 TC 行 | 14, 15, 16 |

## スコープ

### 裁定済み — spec と Issue 本文の矛盾（**2026-08-29 ユーザー裁定: 実装しない**）

**`DOM-knowledge-015` / `016` / `017` / `018`（`topic.created` / `topic.updated` / `topic.archived` / `topic.unarchived` イベント — `spec/domains/knowledge.md#ドメインイベント`）** は、参照先を含め spec 側に実体がない。転記元が 4 点とも「knowledge はイベントを定義しない」で一致している:

- `spec/inventory/domain.md`（台帳の正本）に **`DOM-knowledge-015`〜`018` の行自体が存在しない** — `DOM-knowledge-014` の次が `DOM-knowledge-028` へ飛んでいる
- `spec/domains/knowledge.md` に **「ドメインイベント」という見出しが無く**（チェックリストが指すアンカーが解決しない）、冒頭が「**検索インデックスについては配送しない。knowledge ドメインはイベントを定義しない** — consumer が無く、業務上の変更履歴は `document_revisions` が持つからである」と明記する
- `spec/usecases/knowledge.md`「共通事項」が「**knowledge のユースケースはイベントを1つも発行しない**」と明記する
- `spec/async/index.md`（3類型の全数表の正本）の最終行が「**User Data DO のイベント型: 0件**」と宣言する

Issue #2（`DOM-memo-007 memo.created`）・Issue #3（`DOM-memo-008 memo.edited`）で同型の矛盾が**ユーザー裁定により「実装しない」で確定**しており（`.thread/2/adr.md` ADR-002、`.thread/3/adr.md` ADR-001）、本件も 2026-08-29 に**同じく「実装しない」で裁定された**。経緯・選択肢は `adr.md` ADR-001 に置いた。この 4 行にはチェックを付けず、理由を Issue #4 へコメントする（Issue 本文「完了条件」が定める見送り行の手順）。

### 対象シナリオ ID のラベル不一致（実害なし。正しい ID で読む）

Issue 本文「対象シナリオ」の ID と見出しの対応が `spec/scenario/document.md` と入れ替わっている（本文は S-DT-02 を「完了にする / 解除」、S-DT-03 を「一覧・詳細」としているが、spec では S-DT-02 が「トピック一覧・詳細を閲覧する」、S-DT-03 が「トピックを編集・完了にする」）。**覆う集合は同一**（作成 / 一覧・詳細 / 編集・完了切替 の 3 本）なので実装範囲は変わらない。本ファイル以降は `spec/scenario/document.md` の ID を正として使う。

### 含まれないもの

- **ドキュメントの作成・閲覧・編集・履歴（S-DT-04〜08、P-08 / P-09 / P-10、`createDocument` / `editDocument` / `getDocument` 等、`PAGE-topic-detail-004` / `005`）** — Issue #5 以降の担当。本スライスが `documents` / `document_revisions` / `source_links` に持つのは**スキーマと読み取りポート 3 本だけ**（`listActiveByTopic` / `listActiveByTopics` / `listSourceLinksByDocuments`）で、**書き込み経路を 1 つも作らない**。したがって実機の P-07 では配下ドキュメント 0 件・関連メモ 0 件が常態であり、非 0 件の経路は統合テストで行を直接組み立てて検証する
- **トピック・ドキュメントの削除とゴミ箱（S-DT-09、`PAGE-topics-005`、`PAGE-topic-detail-007`、`trashTopic` / `TopicTrashService` / `TrashedTopic` への遷移）** — 別スライスの担当。**P-06 の長押しメニューと P-07 の削除メニューは本スライスで足さない**（`spec/design/pages/topics.html` / `topic-detail.html` のモックには削除の導線があるが、それは別スライスの持ち分）。ただし `topics` / `documents` のスキーマは trashed 状態を含む直和 CHECK ごと spec どおりに置く（AC-6）
- **`TopicRepository` / `DocumentRepository` のうちチェックリストに無いメソッド**（`delete` / `findByIdIncludingTrashed` / `listTrashedByUser` / `listByIds` / `recalculatePurgeAfter` / `insert` / `save` / `insertRevision` / `listRevisions` / `findRevision` / `insertSourceLinks` / `listSourceLinksByDocument` / `listSourceLinksByMemo(s)` / `deleteSourceLinksByMemo` / `listByIdsIncludingTrashed` / `listTrashedByTopic` ほか） — 所有スライスと共に来る。ポート宣言も**本スライスが使う分だけ**にとどめ、その旨をポートの JSDoc に書く（#2 / #3 が `MemoRepository` で取った形と同じ）
- **`Document` / `DocumentRevision` / `SourceLink` エンティティと `TopicTrashService`**（`DOM-knowledge-012` / `013` / `014` / `028`） — チェックリストに無い。**ただし読み取りポートが `ActiveDocument` / `SourceLink` を返す**ため、返り値の型として必要な最小限のエンティティ定義（判別可能ユニオンと行からの再構築）は本スライスに入る。`create` / `edit` / `rollback` / `softDelete` 等の**振る舞いは足さない**
- **AI 経路（MCP `create_topic` / `update_topic` / `list_topics`）** — presentation がまだ存在しない。`createTopic` / `updateTopic` / `listTopics` は公開面「両方」だが、本スライスで配線するのは人間 UI だけである。`getTopic` は ★（人間 UI 専用）なので AI 側へは恒久的に配線しない
- **検索（P-11、`SearchIndexPort.query`）** — #10 の担当。本スライスは projection に**書き込まない**（AC-7）
- **`spec/manual-tests/document.md` のうち本スライスの範囲外の TC** — TC-07（検索ヒット）は #10、TC-09〜19 / 22〜27 / 30 / 33 / 37〜41 はドキュメント側、TC-19 / 31 / 32 は削除・ゴミ箱側。本スライスが対象にするのは TC-01 / 02 / 03 / 04 / 05 / 06 / 08 / 20 / 21 / 28 / 29 / 34 / 35 / 36

## リスクと注意点

- **Issue #4 コメント（#37 引き継ぎ）の projection 義務は、本スライスでは「呼ばないこと」として現れる。** 規約は「`memos` / `documents` / `topics` の**本体行を書く**リポジトリ実装は同じ `transactionSync` で `projection.ts` を呼ぶこと」だが、`spec/domains/knowledge.md#Topic` の「インデックスへの影響」欄は `create` / `rename` / `changeDescription` / `archive` / `unarchive` のすべてで「**なし**（トピックはエントリを持たない）」であり、`spec/database/index.md#search_entries` にもトピック行は無い。**`TopicRepository.insert` / `save` から `projection.ts` を呼ぶと余分なエントリが生まれ、検索結果に本来出ないトピックが混ざる。** 本体行を書く実装であっても projection を呼ぶとは限らない、という例外がここに1つある（AC-7）。`documents` の本体行を書く実装は本スライスに存在しないので、義務の履行者は #5 以降に渡る
- **`documents` / `document_revisions` / `source_links` は本スライスで作られるが、書き込み経路を持たない。** 統合テストは行を直接組み立てて投入することになる（#3 が AI actor のリビジョン行でやったのと同じ）。`getTopic` の TC-001 / 003〜009、`listTopics` の TC-001 / 006 / 007 / 008 がこれに当たる
- **スキーマ追加は v1 のその場拡張であって v2 ではない。** `packages/core/src/adapters/cloudflare/schema/plan.ts` / `userData.ts` の JSDoc が「**初回本番デプロイまでは v2 を足さず v1 をその場で拡張する**」と規則を置いている。`targetVersion` を動かさず `applyV1` を拡張し、`USER_DATA_TABLES` のロースターにもテーブル名を足す。`schema.integration.test.ts` が実測比較しているので、足し忘れると赤くなる（それが検知点である）
- **`documents.topic_id` に FK を張らないのは意図的な設計判断である**（`spec/database/index.md#documents`、ADR-001）。「NOT NULL なのに FK が無い」を不備と見て足すと、トピックのハードデリートを阻害するか、ユーザーが明示していない不可逆削除を招く
- **`source_links` は `memos` へも FK を張る。** `memos` は #2 が置いたテーブルなので、`applyV1` 内の適用順が `applyMemoTables` の**後**でなければ FK 参照が解決しない。`applyKnowledgeTables` を置く位置に注意する
- **`getTopic` の `relatedMemos` は memo ドメインを跨いで読む。** `DocumentRepository.listSourceLinksByDocuments` → `memoId` を重複除去 → `MemoRepository.listByIdsIncludingTrashed` の 2 段で、**N+1 にしない**（TC-getTopic-008）。ハードデリート済みメモは結果に含まれず一覧に載らない（ADR-003。TC-getTopic-007）。`listByIdsIncludingTrashed` は人間 UI 専用の読み取りであり、AI 向けユースケースからは使わない
- **`updateTopic` の「冪等」は「保存しない」ではない。** 現状態と同じ `archived` 指定はドメインの遷移を呼ばないが、`save` 自体は走り `version` は進む（TC-updateTopic-007 / 008 が「状態は変わらず、`save` により `version` のみ規約どおり進む」と明示している）。「何もしない」と読んで早期 return を書くと TC が赤くなる
- **`description` の「省略」と「`null` 明示」は別物である**（TC-updateTopic-003）。入力 DTO で `undefined`（変更しない）と `null`（説明文を削除）を潰さないこと。`TopicDescription` は空文字を許さず、「説明なし」はエンティティ側の `null` で表す（`spec/domains/knowledge.md#TopicDescription`）
- **`archived` トピックも `LiveTopic` であり、rename できる**（TC-updateTopic-010）。`Topic.rename` / `changeDescription` は `<T extends LiveTopic>(topic: T, ...) => T` で status を保存する — `ActiveTopic` に狭めると archived の rename が型で通らなくなる
- **既存の分担に従う**: ドメイン遷移と `UnitOfWorkProvider.run` は Durable Object のメソッドの中で走り、usecase は Gateway 経由で RPC を打つ（`packages/core/src/adapters/cloudflare/userDataDurableObject.ts` の `postMemo` の JSDoc、`packages/core/src/application/memo/gateway.ts`）。**リクエスト側コンテナは UoW を持たない**ので、usecase から `UnitOfWorkProvider.run` を呼ぶ形にはならない。`UserDataUnitOfWorkContext`（`packages/core/src/application/execution/unitOfWork.ts`）に `topicRepository` / `documentRepository` を足し、実装側 `adapters/cloudflare/unitOfWork.ts` の `createContext()` にも足す
- **RPC 境界は primitive のみ。** ブランド型は structured clone を越えないので、`Date` は epoch ms で渡し、VO は DO の中で再構築する（それが 2 番目の入力検証点。CLAUDE.md「Input validation」）
- **`/topics` は現在プレースホルダである**（`apps/web/app/routes/_app/topics.tsx`、17 行の「準備中です」）。中身を差し替える形になる。`/topics/$topicId` は新規ルートで、**グローバルナビに属さない**ので `navTitle(path: NavPath)` の型が通らず、`head` は `routeHead`（`apps/web/app/presentation/head.ts`）を直接呼ぶ（#3 の P-05 と同じ）
- **`topicId` は URL パラメータとして外部入力になる。** transport 境界での検証が要る。`serverData` は internal-only であり外部入力を通さない（CLAUDE.md「Input validation」）
- **フロントの所有権はミューテーションの種類で分かれる**（CLAUDE.md「Frontend」）。**P-06 のトピック作成はリスト membership を変える**ので、ローダーで種を撒いたクライアント島がリストを所有し、フォームの action からサーバー関数を走らせる。**P-07 の名前・説明文の編集と完了切替は、その画面の中ではリスト membership を変えない**ので、ページ側が `useOptimistic` とエラー UI を持つ。完了切替は P-06 のセクション配置を変えるが P-06 は別ページであり、`router.invalidate()` による再ベースで足りる
- **完了済みセクションの開閉状態はクライアント状態であって URL 状態ではない。** `spec/pages/index.md#P-06` は「畳んで表示（開閉可）」としか言っておらず、`validateSearch` に載せる要求は無い。載せると transport 境界の検証対象が 1 つ増える
- **`listTopics` の `includeArchived` は人間 UI が指定する。** P-06 は完了済みを畳んで出す必要があるので `true` で取得して UI 側で分ける（`spec/usecases/knowledge.md#listTopics` の「presentation ごとの指定」）。`false` で 2 回引くと N+1 側に寄る
- **デザインモックは `spec/design/pages/topics.html` / `topic-detail.html` に既存**（新規に描く必要は無い）。ただし `topic-detail.html` にはドキュメント関連と削除の導線が含まれており、**それらは本スライスの持ち分ではない**（スコープ参照）
- **UI 用語として「アーカイブ」を出さない**（`spec/scenario/document.md#S-DT-03` 補足、`spec/pages/index.md#P-07`）。ドメイン・DB 側は `archived` のままで、翻訳は presentation の責務。**完了と削除を並べる選択場面を作らない**（S-DT-03 補足）ことは、本スライスで削除を実装しない以上は自動的に満たされるが、将来の配置の制約として残る

## テスト方針

チェックリストの TC 行 61 件が要求する期待結果を、性質に応じて振り分ける。置き場・書き方は既存に倣う（`packages/core/src/domain/memo/__tests__/`、`packages/core/src/adapters/cloudflare/stores/__tests__/*.integration.test.ts`、`packages/core/src/application/memo/__tests__/*.integration.test.ts` と `helpers.ts` の `withAccount()`）。

- **ユニット（`pnpm test:unit` / node pool）** — 値オブジェクトとエンティティの境界。`TopicName`（空 / 空白のみ / 改行 / 100 / 101）・`TopicDescription`（空文字 / 500 / 501）・`TopicId`（空文字）・`Topic` の遷移（`rename` / `changeDescription` / `archive` / `unarchive` が `version + 1` と `updatedAt` を進め status を正しく扱うこと、不正遷移が型で表現不能であること）。対応 TC: createTopic-003〜011、updateTopic-015〜019 の値オブジェクト部分、updateTopic-004〜010 の遷移部分。**新規ファイルなので既存との重複は生じないが、同じ境界をユニットと統合の両方で二重に書かない** — 値オブジェクト単体の境界はユニット、ユースケース経由の失敗（トピックが変更されないこと）は統合に置く
- **統合（`pnpm test:integration` の `durable-objects` プロジェクト）** — リポジトリ実装と usecase の大半。
  - createTopic: 正常系・`description` 省略・前後空白・不正各種のロールバック・同名許容・DB 例外（TC-createTopic-001〜003、012、014、および 004〜011 のうち「トピックが作成されない」の確認）
  - updateTopic: rename・description 変更・`null` 明示・アーカイブ遷移・解除・往復・冪等 2 種・同時指定・archived の rename・NotFound（不在 / trashed / 他ユーザー）・空文字・OCC 競合・DB 例外（TC-updateTopic-001〜006、009、010、012〜014、020、022、および 007 / 008 の `version` 前進の確認）
  - listTopics: `includeArchived` の真偽・trashed 除外・0 件・配下 0 件・trashed ドキュメント除外・一括取得・テナント分離・DB 例外（TC-listTopics-001〜009、011）
  - getTopic: 正常系・archived の取得・配下 0 件・出典 0 件・重複除去・ソフトデリート済み出典・ハードデリート済み出典・一括取得・trashed ドキュメント除外・NotFound 3 種・空文字・DB 例外（TC-getTopic-001〜014）
- **N+1 の検証（TC-getTopic-008 / TC-listTopics-008）** — 期待結果は「1 クエリで一括取得される」である。**呼び出し回数を数える形で固定する**（リポジトリのメソッド呼び出しを数えるか、SQL の発行回数をカウントする）。件数を増やしても呼び出しが増えないことが検出点であり、単に結果が正しいことでは満たされない
- **projection を呼ばないことの検証（AC-7）** — トピックの作成・更新・アーカイブ切替の後に `search_entries` / `search_fts` に行が増えていないことを確認する。#3 の `markSearchEntry` / `PROJECTION_MARK`（`packages/core/src/application/memo/__tests__/helpers.ts`）と同じ発想だが、**ここは「エントリが無いこと」を見るので番兵は要らない**
- **スキーマの検証（AC-6）** — 既存の `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts` がテーブル名一覧・索引名一覧・列数を実測比較しているので、そこへ 4 テーブル分を足す。CHECK 制約の効き（直和の違反行が拒否されること、`trashed_with != topic_id` が拒否されること、`doc_revs_doc_rev_uq` の重複が拒否されること）は、既存テストの書き方に倣って直接 INSERT で確かめる
- **AI 経路の TC（TC-createTopic-013、TC-listTopics-010、TC-updateTopic-021）** — AI 側 presentation が存在しないので**実行時に確かめる対象を持たない**。3 行が要求しているのは「人間 UI と同一の振る舞い」であり、ユースケースが `actor` で分岐しない（`createTopic` / `updateTopic` / `listTopics` は `actor` を入力に持たない）ことがその実体である。**入力に `actor` を持たせない**ことをもって満たし、実行時テストを無理に作らない（#3 の「到達不可の TC 行」と同じ扱い）
- **フロント** — 既存の方針（`apps/web/app/components/*/[__tests__]` は純関数のみ、tsx コンポーネント自体のテストは無い）に倣う。zod スキーマ・完了済み / 進行中の振り分け・空状態の判定など、純関数に切り出せるものはユニットテストの対象にする
- **手動テスト** — `.thread/4/testing.md` に展開する。母集団は `spec/manual-tests/document.md` の TC-01 / 02 / 03 / 04 / 05 / 06 / 08 / 20 / 21 / 28 / 29 / 34 / 35 / 36（スコープ参照）。**TC-04 と TC-29 は配下ドキュメント・関連メモを前提とするが、本スライスに作成経路が無い**ので、確認できるのは 0 件側だけである（非 0 件側は統合テストが引き受ける）

# 実装手順 — Issue #98

## 設計

### 決める規約（1回だけ）

**本文（や、その読み取りに含まれる重い列）を画面が描かない読み取りは、エンティティではなく射影型を返す。** その射影型の作り方を次の5点で固定する。置き場は `spec/domains/index.md`「共通の横断事項」1箇所で、各ポートの JSDoc はそこを参照する。

1. **射影型はエンティティのフィールドの部分集合として定義する。** 実装では `Pick<Entity, ...>` で書き、新しいフィールド名も新しい語彙も作らない。`status: "active" | "trashed"` を `deleted: boolean` に読み替えるのは application 層の View の仕事であって、ポートの仕事ではない
2. **置き場所はそのポートを定義するファイル**（`domain/{domain}/ports/*.ts`）。エンティティのファイルには置かない。射影は「このポートがどう読むか」であってドメインの語彙ではない（`ports/memoRepository.ts` の `TimelinePage` / `TimelineAnchor` と同じ扱い）
3. **命名は型名とメソッド名の両方を決める。** 型名は `<Entity>Summary`（エンティティ側にライフサイクルの直和があるなら接頭辞をそのまま引き継ぐ。`ActiveDocument` → `ActiveDocumentSummary`）。メソッド名は既存の entity 読みの名前のうち、エンティティを指す名詞を `<名詞>Summaries` に置き換える（`listActiveByTopic` → `listActiveSummariesByTopic` / `listByIdsIncludingTrashed` → `listSummariesByIdsIncludingTrashed` / `listRevisions` → `listRevisionSummaries`）。**この規則が及ぶのはポート側だけである。** application 層の View 名（`RevisionSummaryRowView` / `TopicDocumentRowView` など）は用途由来のままで、ポート側の `<Entity>` とは揃わないし揃えない
4. **射影は `Versioned<>` を持たない。** OCC トークンを発行しないので、射影で読んだ行を `save` に渡すことは型エラーになる。「読まずに書く」を型で塞ぐ既存規約の裏返しで、「本文を読まずに書く」も同じ仕組みで塞がる
5. **列は「その射影を使う読み取り全体が描くもの」で決め、呼び出し元ごとには切らない。** 落とすのは本文と OCC トークンであって、呼び出し元ごとの最小化ではない（最小化すると射影が呼び出し元の数だけ増え、ポートの読み口が増殖する）。ただし**引数から決まる列は射影に含めない**（`listRevisionSummaries(memoId)` の `memoId` は呼び出し元が必ず持っている）

**既存メソッドを残すか置き換えるかは、次の基準でメソッド1本ずつに決める。**

> **entity 全体を要る呼び出し元が存在する（将来ぶんを含む）メソッドだけ、現状の契約のまま残す。存在しないメソッドは返り値を射影に置き換える。**

単数形 / 複数形の対で判定しない。根拠と各メソッドへの適用結果、Issue への書き戻し、この基準が spec 上の未実装宣言2件（`DocumentRepository.listRevisions` / `TopicRepository.listByIds`）に当たることは adr.md ADR-002。

### ドメインモデルへの影響

エンティティ・値オブジェクト・不変条件・ドメインサービスに変更は無い。ポート契約だけが変わる。

**`domain/knowledge/ports/documentRepository.ts`**

```ts
/** 一覧が描く分の Document。本文も OCC トークンも持たない。 */
type DocumentSummaryFields = "id" | "topicId" | "title" | "updatedAt" | "status";
export type ActiveDocumentSummary = Pick<ActiveDocument, DocumentSummaryFields>;
export type DocumentSummary = Pick<Document, DocumentSummaryFields>;

interface DocumentRepository {
  // 追加（listActiveByTopic は #7 のため現行契約のまま残す）
  listActiveSummariesByTopic(topicId: TopicId): readonly ActiveDocumentSummary[];
  // listActiveByTopics（複数形）を置き換える
  listActiveSummariesByTopics(topicIds: readonly TopicId[]): readonly ActiveDocumentSummary[];
  // listByIdsIncludingTrashed を置き換える
  listSummariesByIdsIncludingTrashed(ids: readonly DocumentId[]): readonly DocumentSummary[];
}
```

- **両方の射影型が `status` を持つ。** `ActiveDocument["status"]` はリテラル `"active"` なので `ActiveDocumentSummary` にも判別子が残り、`DocumentSummary`（trashed を含みうる）を active 限定の口に代入できない。`status` を落とすと構造的部分型により逆向きに代入が通ってしまう（entity 側にある保護を射影でだけ落とすことになる）。判断は adr.md ADR-003
- 列集合が2つの射影型で完全に一致するので、SQL の列リストは1つで済む
- 既存メソッドと同じ契約を引き継ぐ: トピック配下は `updatedAt` 降順・`id` でタイブレーク、ID 群は順序が契約外・不在 ID は結果に含まれない・空リストは statement を発行しない
- JSDoc に書くこと: 本文を読まないこと、`Versioned<>` を持たないので書き込みに接続できないこと、`listActiveByTopic`（単数形）を残す理由（#7 の `trashTopic` が entity 全体 + OCC トークンを要る）

**`domain/memo/ports/memoRepository.ts`**

```ts
/** 履歴一覧が描く分の MemoRevision。本文を持たない。 */
export type MemoRevisionSummary = Pick<MemoRevision, "revisionNumber" | "actor" | "createdAt">;

interface MemoRepository {
  // listRevisions を置き換える
  listRevisionSummaries(memoId: MemoId): readonly MemoRevisionSummary[];
  // findRevision は現行のまま（差分・ロールバックは本文が要る）
}
```

- `memoId` は射影に含めない（規約5点目の但し書き「引数から決まる列は射影に含めない」の適用。Issue 本文の `SELECT revision_number, actor_*, created_at` と一致する）
- 契約は現行の `listRevisions` を引き継ぐ: `revisionNumber` 昇順、メモ不在は空配列（存在確認は呼び出し側の責務）

### ユースケース / アプリケーションロジック

**変更しない。** `listTopics` / `getTopic` / `getTimeline` / `jumpToDate` / `listDocumentsReferencingMemo` / `listMemoRevisions` の入出力 DTO も、`application/{knowledge,memo}/{rpc,view}.ts` の型も、そのままである。射影がポートまで降りることで、application 層の `RevisionSummaryRowView` / `TopicDocumentRowView` などが「本文を捨てる場所」ではなく「本文を最初から受け取らない場所」に変わるだけで、形は変わらない。

唯一の型の追随が `userDataDurableObject.ts` の `toRevisionSummaryRowView` の引数型（`MemoRevision` → `MemoRevisionSummary`）。`MemoRevision` は `MemoRevisionSummary` を構造的に満たすので、本文込みの経路（`editMemo` の競合表示・`toRevisionRowView`）はそのまま通る。

### アダプター / 永続化 / 外部連携

スキーマ・マイグレーション・インデックスに変更は無い。読む列が減るだけである。

**`adapters/cloudflare/stores/documentRepository.ts`**

- 射影用の列リストと行型を足す（`DOCUMENT_COLUMNS` は据え置き。既存の本文込み読みが使い続ける）

  ```
  DOCUMENT_SUMMARY_COLUMNS = "id, topic_id, title, status, updated_at"
  ```
- `toActiveDocumentSummary` / `toDocumentSummary` を足す。**エンティティの `reconstruct` は通さず**、`DocumentId.create` / `TopicId.create` / `DocumentTitle.create` と `status` の再構築だけを行い、失敗を `RehydrationError` で包んで `mapDbError` に `DataIntegrityError` として拾わせる。同ファイルの `toDocument` ではなく `memoRepository.ts` の `toActor` が先例
- **`status` の扱いを書き下す**: `toDocumentSummary` は `"active"` / `"trashed"` 以外の値を `RehydrationError` にする。`toActiveDocumentSummary` は加えて `"active"` 以外を `RehydrationError` にする（既存 `toActiveDocument` と同じ防御）。**ただしこれは二重化であって、この Issue が新たに背負う検査ではない** — `documents.status` には `CHECK (status IN ('active','trashed'))` があり（`schema/userData.ts:277` / `spec/database/index.md:288`。マイグレーションは v1 単一なのでこの CHECK を持たない `documents` は存在しない）、未知の値の行は**そもそも書き込めない**。型の側も `DocumentSummary = Pick<Document, ...>` である以上リテラル集合は entity から導出されるので、二重管理があるのはアダプターの実行時ガード1箇所だけである。**したがって「未知 `status` の行を書いて射影読みが落ちる」テストは書けない**（CHECK 違反で行を用意できない）。代わりに step 11 でスキーマの CHECK 文字列を権威として固定する。読まない列（`trashed_at` / `purge_after` / `trashed_with` / `version` / `latest_revision_number`）の検査は射影経路から消える — 実質的に無防備になるのは DB 側に CHECK が無い `version` だけである（adr.md ADR-006 の限界）
- **既存の共通ヘルパー `readActiveByTopics(topicIds)`（`:182`）はそのまま残し**、射影用に `readActiveSummariesByTopics(topicIds)` を1本足す（`bindChunks` / `placeholders` / `status = 'active'` はリテラル / `ORDER BY updated_at DESC, id` は同形）
- `listActiveByTopics`（複数形、`:487`）を削除し、`listActiveSummariesByTopics` に置き換える。**`listActiveByTopic`（単数形、`:482`）は #7 のため据え置く。この単数形が `readActiveByTopics([topicId])` を呼んでいるので、複数形メソッドを消すときにヘルパーごと消さないこと** — ヘルパー（本文込み）の呼び出し元は単数形1本になる
- `listByIdsIncludingTrashed` を `listSummariesByIdsIncludingTrashed` に置き換える（`SELECT DOCUMENT_SUMMARY_COLUMNS … WHERE id IN (…)`）
- ファイル頭の JSDoc の「Limit: every document comes back whole, `body` included … issue #98 tracks that」を書き直す。残る Limit は `listActiveByTopic`（単数形）が entity を返すこと（#7 のため）だけで、その1文に絞る。**`#98` の文字列が残らないこと**（AC-13）

**`adapters/cloudflare/stores/memoRepository.ts`**

- 行型を分解して射影の行型を作る

  ```
  RevisionActorRow = { revision_number, actor_type, actor_connection_id, actor_client_name }
  RevisionSummaryRow = RevisionActorRow & { created_at }
  RevisionRow = RevisionSummaryRow & { memo_id, body }   // 既存
  REVISION_SUMMARY_COLUMNS = "revision_number, actor_type, actor_connection_id, actor_client_name, created_at"
  ```
- `toActor(row: RevisionActorRow, memoId: string)` に署名を変える（エラーメッセージの `memoId=` は引数から取る。メッセージの文面は変えない）。`toRevision` は `toActor(row, row.memo_id)` を渡す
- `toRevisionSummary(row, memoId)` を足す（`RevisionNumber.create` と `toActor` を `RehydrationError` で包む）
- `listRevisions` を `listRevisionSummaries` に置き換える。JSDoc の「Limit: every revision comes back whole, `body` included」は不要になるので消す
- `RevisionNumber` を値として import する（現在は型のみ）

**`adapters/cloudflare/knowledgeReads.ts`（読み取り合成）**

- `KnowledgeReadContext` をメソッド単位に絞り、**本文込みの一覧読み**（`listActiveByTopic`）を型として到達不能にする。**絞り込みはポート型を直接 import せず `UserDataUnitOfWorkContext` 経由で書く** — 現行の `Pick<UserDataUnitOfWorkContext, ...>` が持っている「読み取り合成が使うのは UoW コンテキストの一部である」という結線を切らないため（UoW 側でリポジトリが差し替わったときに黙って古い型に固定されるのを防ぐ）

  ```ts
  export type KnowledgeReadContext = Readonly<{
    topicRepository: Pick<UserDataUnitOfWorkContext["topicRepository"],
      "findById" | "listByUser">;
    documentRepository: Pick<UserDataUnitOfWorkContext["documentRepository"],
      | "findById" | "findByIdIncludingTrashed"
      | "listActiveSummariesByTopic" | "listActiveSummariesByTopics"
      | "listSummariesByIdsIncludingTrashed"
      | "listSourceLinksByDocument" | "listSourceLinksByDocuments"
      | "listSourceLinksByMemo" | "listSourceLinksByMemos">;
    memoRepository: Pick<UserDataUnitOfWorkContext["memoRepository"],
      "findByIdIncludingTrashed" | "listByIdsIncludingTrashed">;
  }>;
  ```
  （`findById` / `findByIdIncludingTrashed` は P-08 が本文を描くので残る。`memoRepository.listByIdsIncludingTrashed` は本文からスニペットを作るので残る。塞がるのは本文込みの一覧読みだけで、本文を読むこと一般ではない）
- `toTopicDocumentRowView(document: ActiveDocumentSummary)` にし、`document.entity.x` → `document.x` に直す（`readTopicList` のグルーピング、`readTopicDetail` の `listSourceLinksByDocuments` に渡す ID も同様）
- `readDocumentsReferencingMemo` / `readSourceDocumentsByMemo` を `listSummariesByIdsIncludingTrashed` に切り替える（`document.status === "trashed"` はそのまま）
- JSDoc の更新: `readSourceDocumentsByMemo` の「the second read pulls whole document rows, `body` and all … Issue #98 tracks the projection that would end it」を削除し、「射影を読むので移動量はページ長に対して行数分の固定列だけ」の趣旨に書き換える。ファイル頭の「statement 数」の説明は変わらない。**`#98` の文字列が残らないこと**（AC-13）

**`adapters/cloudflare/userDataDurableObject.ts`**

- `readMemoRevisions` を `listRevisionSummaries(memoId)` に切り替える
- `toRevisionSummaryRowView(revision: MemoRevisionSummary)` に引数型を変える
- `createDocument` の JSDoc にある `listActiveByTopic` への言及は**そのまま**（#7 のためにメソッドが残るので記述は正しい）

### UI / プレゼンテーション

変更なし。RPC ビュー・出力 DTO の形が変わらないため、`apps/web` に差分は出ない。

**`DocumentFeed` / `NewDocumentFeed` の Limit JSDoc も触らない。** ADR-004 のフォローアップ Issue の番号をこれらの JSDoc に書き込むと `apps/web` への差分になり、AC-10（`git diff --stat apps/` が空）と直接ぶつかる。JSDoc の更新はフォローアップ Issue 側の作業に含め、参照は「フォローアップ Issue → JSDoc」の一方向にする（adr.md ADR-004）。

### 既存ドキュメントへの影響

ポート契約の変更なので spec を先に更新する（Issue 本文「やること」の柱書き「ポート契約の変更なので **spec-revise が先**」）。触るファイルと箇所:

| ファイル | 変更 |
|---|---|
| `spec/domains/index.md` | 「共通の横断事項」に射影の規約（上の5点 + 残す/置き換えるの判定基準）を新設。**規約はここにだけ書く**。**旧名→新名の対応（`listActiveByTopic` → `listActiveSummariesByTopic` / `listByIdsIncludingTrashed` → `listSummariesByIdsIncludingTrashed` / `listRevisions` → `listRevisionSummaries`）を書いてよいのもここだけ**で、1対1行の3行にする（ポートの JSDoc にも他の spec ファイルにも旧名を書かない。理由は step 1 と AC-4(ii) / AC-11） |
| `spec/domains/knowledge.md` | `DocumentRepository` の TS ブロックに射影型2つと射影読み3本（`:455` の `listByIdsIncludingTrashed` と `:464` の `listActiveByTopics` を置き換え、`:458` の `listActiveByTopic` のシグネチャは据え置き）。**TS ブロック内の用途 JSDoc 2箇所を訂正する**（どちらも grep のヒット行ではないので取りこぼしやすい）: `:457`（`listActiveByTopic` の「（トピック詳細画面・セット削除の対象取得用）」）→ **セット削除の対象取得用だけにする**（トピック詳細は射影読みに移るため）。**残す理由はこの既存行の訂正として書き切り、新規行は作らない。#7 も「呼び出し元を持たない」ことも `spec/` には書かない** — 契約上の用途だけを書き、`#7` を名指しする一文はコード側（`ports/documentRepository.ts` の Limit 段落 / step 6）だけに置く。`:460-462`（`listActiveByTopics` の「（`listTopics` の…用）」）→ 射影メソッド側へ移す。`:494` / `:504`（`listSourceLinksByDocuments` / `listSourceLinksByMemos` の「`listByIdsIncludingTrashed` と同水準」）の参照名と `:522`（AI 経路を排除する補足行）の `listByIdsIncludingTrashed` を射影名に、`:540`（`listTopics` のユースケース概要の `listActiveByTopics`）を更新。**`:525`（`Versioned<...>` を返す一覧系の列挙）は追記のみ** — 実物の列挙は `listActiveByTopic` / `listTrashedByTopic` / `listTrashedByUser` の3つで**複数形 `listActiveByTopics` は含まれていない**（grep 実測）。**既存の3メソッドを1つも落とさず**、「射影読みは書き込みに接続しないので `Versioned<...>` を持たない」を対句で並べる。**`:541` / `:542` は `MemoRepository.listByIdsIncludingTrashed` への言及（knowledge のファイルに現れる memo 側のヒット）なので据え置き** |
| `spec/domains/memo.md` | `:298` の `listRevisions` を `listRevisionSummaries` に置き換え、`MemoRevisionSummary` を定義。`:326` のメソッド仕様表の行を差し替え（本文を含まないことを明記）。`:270` / `:322` の `listByIdsIncludingTrashed`（memo 側）と `:299` / `:327` の `findRevision` は本文が要るので**変えない**。**その理由は新規行としてではなく、`:322`（`listByIdsIncludingTrashed`）と `:327`（`findRevision`）の既存のメソッド仕様表の行に書き足す** — 名前を含む行を新たに作らないことで、step 5 の件数ゲートが変更前の仕分けだけで決まる（AC-4(ii)） |
| `spec/usecases/knowledge.md` | `:176`（`listTopics` 手順2 の `listActiveByTopics`）/ `:223`（`getTopic` 手順3 の `listActiveByTopic`）を射影読みに。`:783`（`listDocumentsReferencingMemo` 手順4 の document 側 `listByIdsIncludingTrashed`）を `listSummariesByIdsIncludingTrashed` に。`:13` の共通事項「`findByIdIncludingTrashed` / `listByIdsIncludingTrashed` を使えるのは人間 UI・trash 系のみ」に射影読みも含まれることを明示。**`:266`（`trashTopic` 手順3）・`:322`（`createDocument` 手順6）は `listActiveByTopic` のまま据え置き。`:225` / `:319` / `:732` は memo 側なので据え置き** |
| `spec/usecases/memo.md` | `:100`（`getTimeline` 手順3）/ `:138`（`jumpToDate` 手順2）の `listByIdsIncludingTrashed`（document 側）を射影読みに。`:273`（`listMemoRevisions` 手順2）を `listRevisionSummaries` に |
| `spec/database/index.md` | `:236`（`memo_revisions` の「`listRevisions` / `findRevision` は PK 前方一致」— memo 側。`listRevisions` → `listRevisionSummaries`、`findRevision` は据え置き）、`:314`（`docs_topic_active_idx` の用途欄）。**`:314` は「1つ落として2つ足す」で3メソッドになる**: `listActiveByTopics` を落とし、`listActiveSummariesByTopic` / `listActiveSummariesByTopics` を足し、**`listActiveByTopic` は #7 の `trashTopic` がこのインデックスで引き続けるので残す**（このインデックスを引くのが3メソッドであることを用途欄に書き下す）。`:318`（`docs_updated_idx` の「一覧系の安定順序」）は担い手が射影読みに移るが、用途欄の文面はメソッド名を持たないので**記述変更は不要**（実測で選択プランが変わった場合のみ step 11 の結果に合わせて見直す）。**`:343`（`doc_revs_doc_rev_uq` の `listRevisions`）は document 側 = #6 の持ち分なので据え置き** |
| `spec/inventory/domain.md` | DOM-memo-023（`listRevisions`）/ DOM-knowledge-042（`listByIdsIncludingTrashed`）/ DOM-knowledge-044（`listActiveByTopics`）を差し替え。トピック配下の射影読み（単数形）の行を **DOM-knowledge-058** として追加。**DOM-knowledge-043（`listActiveByTopic`）は据え置き。DOM-memo-019（memo 側 `listByIdsIncludingTrashed`）/ DOM-knowledge-048（document 側 `listRevisions`、#6）も据え置き** |
| `spec/inventory/adapter.md` | ADP-memo-011 / ADP-knowledge-014 / ADP-knowledge-016（`listActiveByTopics`）を差し替え。単数形の射影読みの行を **ADP-knowledge-030** として追加。**ADP-knowledge-015（`listActiveByTopic`）は据え置き。ADP-memo-007 / ADP-knowledge-020（#6）も据え置き** |
| `spec/inventory/usecase.md` | UC-knowledge-003（listTopics の `listActiveByTopics`）/ UC-knowledge-015（document 側 `listByIdsIncludingTrashed`）/ UC-memo-002（getTimeline の document 側）/ UC-memo-006（`listRevisions`）のメソッド名。**UC-knowledge-005（trashTopic）は `listActiveByTopic` のまま。UC-knowledge-004（getTopic）/ UC-knowledge-014（listDocumentSourceMemos）の `listByIdsIncludingTrashed` は memo 側なので据え置き** — 台帳の文面からはどちらのリポジトリか判別できないので、この2行は名指しで据え置き側に置く。UC-knowledge-012（#6）も据え置き |
| `spec/inventory/test.md` | TC-listDocumentsReferencingMemo-005（`:412`）の「`listByIdsIncludingTrashed` の 1 クエリ」、**TC-listTopics-008（`:425`）の `listActiveByTopics`**。**TC-listDocumentSourceMemos-007（`:402`）は memo 側、TC-listDocumentRevisions-008（`:395`）は #6 なので据え置き** |
| `spec/testcases/knowledge/listDocumentsReferencingMemo.md` | `:11` のメソッド名（document 側） |
| `spec/testcases/knowledge/listTopics.md` | **`:14` の「配下ドキュメントは `listActiveByTopics` の 1 クエリで一括取得される」** |
| `spec/testcases/knowledge/getTopic.md` | **`:15`「`documents` には active のみ含まれる（`listActiveByTopic`）」は document 側なので射影読みに更新する。** 同ファイルの `:14` / `:20` は `MemoRepository.listByIdsIncludingTrashed`（memo 側）なので据え置き |

`spec/testcases/knowledge/listDocumentSourceMemos.md`（`:13` / `:18`）と `spec/usecases/trash.md:154` は据え置き（前者は memo 側、後者は `listActiveByTopic` = #7 の持ち分）。`spec/pages/index.md` と `spec/manual-tests/` は画面の挙動が変わらないため触らない。`spec/domains/knowledge.md:417`（`TopicRepository.listByIds`）と `:476`（document 側 `listRevisions`）は規約に非適合になるが本 Issue では触らない — 行き先は adr.md ADR-002 の「spec 上の既存宣言」（前者はフォローアップ Issue、後者は #6）。

## 実装ステップ

### 1. 射影の規約を spec に1回だけ書く

- **対象ファイル:** `spec/domains/index.md`
- **変更内容:** 「共通の横断事項」に「読み取り射影（サマリ）」の項を新設し、設計節の5点と「残す/置き換えるの判定基準」を書く。`spec/domains/{knowledge,memo}.md` からはここを参照する形にする
- **旧名を書いてよいのはこのファイルだけ（件数ゲートの前提）:** 命名規則（3点目）の新旧対応は **1対1行の3行**で書く — `listActiveByTopic` → `listActiveSummariesByTopic` / `listByIdsIncludingTrashed` → `listSummariesByIdsIncludingTrashed` / `listRevisions` → `listRevisionSummaries`。**複数形の `listActiveByTopics` は例示に含めない**（削除するメソッドなので規約の例示に残す意味が無く、`spec/` 全体で0件のゲートもそのまま通る）。**ADR-002 の適用結果表（メソッド1本ずつの判定）は転記しない** — 転記するのは判定基準の一文だけで、どのメソッドがどちらに落ちたかは各ポートの記述と `.thread/98/adr.md` が持つ。この2つを守ることで、step 5 の件数ゲートが「`spec/domains/index.md` を除いた件数（変更前の 64 行の仕分けから決まる）」と「`spec/domains/index.md` 単体の件数（各1件）」に分離できる
- **理由:** Issue の第一の目的が「規約を1回だけ決める」こと。#6 が document 側のリビジョン一覧を書くときに、追加の判断なしに同じ形へ到達できる置き場が要る

### 2. `spec/domains/knowledge.md#DocumentRepository` を更新する

- **対象ファイル:** `spec/domains/knowledge.md`
- **変更内容:** 設計節の「既存ドキュメントへの影響」表のとおり。`ActiveDocumentSummary` / `DocumentSummary` の定義、射影読み3本、`listByIdsIncludingTrashed` と `listActiveByTopics`（複数形）の置き換え、TS ブロック内の用途 JSDoc 2箇所の訂正、`:525` への対句（「射影読みは書き込みに接続しないので `Versioned<...>` を持たない」）の追加
- **`listActiveByTopic`（単数形）を残す理由の書き方:** `:457` の**既存の用途 JSDoc を「セット削除の対象取得用」に絞る**ところまでで書き切る。**新規行を足さず、`#7` も「呼び出し元を持たない」ことも `spec/` には書かない** — `spec/` に置くのは契約上の用途だけで、実装ポートの現状についての事実はコード側の Limit 段落（step 6）が持つ（CLAUDE.md「gap は docs に記録しない」/ step 13 の方針）。旧名を含む新規行を作らないことは step 5 の件数ゲートの前提でもある
- **理由:** ポート契約が spec の持ち分だから（AC-2 / AC-11）

### 3. `spec/domains/memo.md#MemoRepository` を更新する

- **対象ファイル:** `spec/domains/memo.md`
- **変更内容:** `MemoRevisionSummary` の定義、`listRevisions` → `listRevisionSummaries` の置き換え、メソッド仕様表の行の差し替え、`findRevision` と memo 側 `listByIdsIncludingTrashed` を変えない理由。**理由は新規行ではなく、既存のメソッド仕様表の行（`:322` / `:327`）への書き足しとして書く** — 名前を含む行を増やさないことで step 5 の件数ゲートが変更前の仕分けだけで決まる
- **理由:** 同上（AC-3）

### 4. spec の呼び出し元（処理フロー）を追随させる

- **対象ファイル:** `spec/usecases/knowledge.md`, `spec/usecases/memo.md`
- **変更内容:** `listTopics` / `getTopic` / `listDocumentsReferencingMemo` / `getTimeline` / `jumpToDate` / `listMemoRevisions` の処理フローのメソッド名。共通事項の「IncludingTrashed 系は人間 UI・trash 系のみ」に射影読みが含まれることを明示
- **理由:** ポート名が変わると処理フローの記述が事実と食い違うため（AC-4）

### 5. spec の台帳とインデックス対応を追随させる

- **対象ファイル:** `spec/inventory/{domain,adapter,usecase,test}.md`, `spec/database/index.md`, `spec/testcases/knowledge/{listDocumentsReferencingMemo,listTopics,getTopic}.md`
- **変更内容:** 表のとおり。新規行の採番は **DOM-knowledge-058**（トピック配下の射影読み・単数形）/ **ADP-knowledge-030** を取る（既存の末尾は DOM-knowledge-057 / ADP-knowledge-029）。既存 ID の意味を差し替えるのは DOM-knowledge-042 / 044・DOM-memo-023・ADP-knowledge-014 / 016・ADP-memo-011 の6行で、それ以外は追加ではなく据え置き。**あわせて `spec/inventory/{domain,adapter,usecase,test}.md` のヘッダ「生成元: …（最終同期: 2026-08-16）」の日付を本 Issue の作業日に更新する**（台帳は spec からの生成物なので、行を書き換えたら同期日も動かす。4ファイルとも1行の書き換え）。**これは Issue 由来ではなく、既存の慣行とも異なる作業である**（2026-08-23 の identity 系コミットは `spec/inventory/domain.md` を編集しつつ日付を据え置いている）。宣言として plan.md「スコープ / 含まれるが Issue 由来ではないもの」に1項として並べてある — 日付を動かすことが「spec 全体を再同期した」という意味にはならない、という限界も同じ場所に書いた
- **閉じる条件（仕分け表・変更前に作る）:** step 2〜5 の spec 編集をまとめて閉じるゲートである（バケットは `spec/` 全体に掛かり、step 5 の対象ファイルには限らない）。**変更前**に `grep -rn "listRevisions\|listByIdsIncludingTrashed\|listActiveByTopic" spec/` を実行し、**ヒット全 64 行を1行ずつ次の3バケットに1対1で仕分けした表**を作る。未分類・重複計上が0件であること。バケットの定義は行の運命であって、リポジトリの持ち分ではない:
  - **置き換え（30 行）** — その行に現れる対象メソッド名が射影読みの名前に書き換わる
  - **変更（3 行）** — その行は編集するが、現れている対象メソッド名はそのまま残る。`spec/database/index.md:314`（`listActiveByTopics` を落として射影2本を足し、`listActiveByTopic` は残す）/ `spec/domains/knowledge.md:525`（対句の追記のみ。既存の3メソッドの列挙は変えない）/ `spec/usecases/knowledge.md:13`（共通事項に射影読みを併記。`listByIdsIncludingTrashed` は memo 側を含む一般記述として残る）の3行**ちょうど**
  - **据え置き（31 行）** — その行は編集しない。内訳は下記3群で 16 + 8 + 7
- **据え置き 31 行の全数:**
  - **memo 側 `listByIdsIncludingTrashed`（16 行）**: `spec/domains/knowledge.md:541,542` / `spec/domains/memo.md:270,322` / `spec/inventory/domain.md:77`（DOM-memo-019）/ `spec/inventory/adapter.md:92`（ADP-memo-007）/ `spec/inventory/usecase.md:27`（UC-knowledge-004 getTopic）/ `spec/inventory/usecase.md:37`（UC-knowledge-014）/ `spec/usecases/knowledge.md:225,319,732` / `spec/testcases/knowledge/getTopic.md:14,20` / `spec/testcases/knowledge/listDocumentSourceMemos.md:13,18` / `spec/inventory/test.md:402`（TC-listDocumentSourceMemos-007）
  - **#6（document 側 `listRevisions`、8 行）**: `spec/domains/knowledge.md:476` / `spec/inventory/domain.md:124`（DOM-knowledge-048）/ `spec/inventory/adapter.md:124`（ADP-knowledge-020）/ `spec/inventory/usecase.md:35`（UC-knowledge-012）/ `spec/inventory/test.md:395`（TC-listDocumentRevisions-008）/ `spec/testcases/knowledge/listDocumentRevisions.md:14` / `spec/usecases/knowledge.md:631` / `spec/database/index.md:343`
  - **#7（`listActiveByTopic` 単数形、7 行）**: `spec/domains/knowledge.md:458` / `spec/inventory/domain.md:119`（DOM-knowledge-043）/ `spec/inventory/adapter.md:119`（ADP-knowledge-015）/ `spec/inventory/usecase.md:28`（UC-knowledge-005）/ `spec/usecases/knowledge.md:266,322` / `spec/usecases/trash.md:154`
- **閉じる条件（件数・変更後に走らせる）:** 行番号は編集でずれるので、変更後は file:line ではなく**件数**で突き合わせる。**ゲートは2本立てにする** — 期待値の 0 / 8 / 9 / 17 は**変更前の 64 行の運命だけ**から導かれた数であり、step 1〜3 が旧名を含む行を書き足すと素直に実装しても赤になる。書き足しを `spec/domains/index.md`（規約）1箇所に閉じ込め（step 1〜3 の各項）、ゲートをそのファイルの内と外に分けることで、期待値が「規約の説明行」と混ざらなくなる。
  - **(a) 規約ファイルを除いた `spec/`**（`grep -rn "<名前>" spec/ | grep -v "^spec/domains/index.md:" | wc -l`）
    - `listActiveByTopics` → **0**（変更前 9）
    - `listRevisions` → **8**（変更前 15。残ってよいのは #6 の8行**ちょうど**。memo 側 `listRevisions` 7行が未変換のまま残ると9以上になる。**規約の説明行はこのカウントに入らないので、9 は変換漏れ以外の理由では出ない**）
    - `listActiveByTopic` → **9**（変更前 19。#7 の7行 + 「変更」バケットの `spec/database/index.md:314` と `spec/domains/knowledge.md:525`）
    - `listByIdsIncludingTrashed` → **17**（変更前 30。memo 側 16行 + 「変更」バケットの `spec/usecases/knowledge.md:13`）
  - **(b) 規約ファイル単体**（`grep -c "<名前>" spec/domains/index.md`。変更前はいずれも 0 件＝このファイルに対象名の記述は無い、を実測済み）
    - `listActiveByTopic` / `listByIdsIncludingTrashed` / `listRevisions` → **各 1**（命名規則の新旧対応3行。1行に1対で書く）
    - `listActiveByTopics` → **0**（例示に含めない。`grep -c` は0件で終了ステータス1を返すので、`|| true` を付けるか出力の数字を見る）
- **理由:** 台帳が同じ事実を持つので、片方だけ直すと乖離が残る（AC-4）。**同名メソッドが document 側と memo 側の両方にある**ため、仕分けを機械的にしないと据え置き対象を書き換える。取り違えやすい実例は2つ — `spec/testcases/knowledge/getTopic.md` は L15 が document 側・L14 / L20 が memo 側の混在ファイルであり、`spec/domains/knowledge.md:541,542` は **knowledge のファイルに現れる memo 側のヒット**である。バケットを「memo 側 = 据え置き」で切らないのも同じ理由で、memo 側の `listRevisions` は置き換え対象だから件数ゲートを名前ごとに置く

### 6. ポート契約を更新する

- **対象ファイル:** `packages/core/src/domain/knowledge/ports/documentRepository.ts`, `packages/core/src/domain/memo/ports/memoRepository.ts`
- **変更内容:** 設計節のとおり射影型とメソッドを定義。JSDoc に「本文を読まない」「`Versioned<>` を持たないので書き込みに接続できない」「`listActiveByTopic`（単数形）を残す理由（#7）」を書く。`documentRepository.ts` の `listByIdsIncludingTrashed` と `listActiveByTopics`、`memoRepository.ts` の `listRevisions` を**削除する**
- **新しいメソッドの JSDoc に旧名を書かない**（「（旧 `listActiveByTopics`）」のような対応書きを含む）。AC-11 の0件ゲートは1語でも赤くなり、それは変換漏れではないのに赤い。新旧対応の置き場は `spec/domains/index.md` の規約1箇所（step 1）に限る
- **あわせて `ports/documentRepository.ts` のファイル頭の Limit 段落（`:26` の「**Limit: this is the slice's share of the port.**」）に1文足す:** step 9 の完了時点で `listActiveByTopic` は実装コードからの呼び出し元がゼロになり（現在の唯一の呼び出し元は `knowledgeReads.ts:152`、以降は統合テストのみ）、**呼び出し元を持たないメソッドは実装ポートに載っていない**というこの段落の宣言に抵触する。「`listActiveByTopic` は現時点で呼び出し元を持たず、#7 の `trashTopic` がセット削除対象を OCC トークン付きで確定するために先行して保持している」を書く。ADR-002 の判定基準にある「将来ぶんを含む」がコード側にも現れる形にするためであり、`spec/` には書かない（step 13 の方針と矛盾しない）
- **理由:** 設計はレイヤーの内側から。ここを変えると以降のステップはコンパイルエラーが道案内になる（AC-2 / AC-3 / AC-11）

### 7. `DocumentRepository` のアダプターを実装する

- **対象ファイル:** `packages/core/src/adapters/cloudflare/stores/documentRepository.ts`
- **変更内容:** 設計節のとおり（`DOCUMENT_SUMMARY_COLUMNS`、行型、未知 `status` を `RehydrationError` にする `toActiveDocumentSummary` / `toDocumentSummary`、`readActiveSummariesByTopics`、`listSummariesByIdsIncludingTrashed`、`listByIdsIncludingTrashed` と `listActiveByTopics` の削除、ファイル頭の Limit JSDoc の書き直し）
- **理由:** SELECT の列から本文を外すのがこの Issue の実体（AC-5 / AC-11 / AC-13）

### 8. `MemoRepository` のアダプターを実装する

- **対象ファイル:** `packages/core/src/adapters/cloudflare/stores/memoRepository.ts`
- **変更内容:** 設計節のとおり（行型の分解、`REVISION_SUMMARY_COLUMNS`、`toActor` の署名変更、`toRevisionSummary`、`listRevisionSummaries`、`listRevisions` の削除、Limit JSDoc の削除、`RevisionNumber` の値 import）
- **理由:** 同上（AC-6）。`MemoBody.create` のコードポイント走査もここで消える

### 9. 読み取り合成を射影に切り替え、コンテキスト型を絞る

- **対象ファイル:** `packages/core/src/adapters/cloudflare/knowledgeReads.ts`
- **変更内容:** 設計節のとおり（`UserDataUnitOfWorkContext` 経由の `Pick` によるメソッド単位の絞り込み、4関数の切り替え、`document.entity.x` → `document.x`、JSDoc の Limit 記述の書き換え）
- **理由:** 射影を使うことに加え、本文込みの一覧読みを読み取り合成から**型として**到達不能にする（AC-7 / AC-13）

### 10. Durable Object の入口を追随させる

- **対象ファイル:** `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`
- **変更内容:** `readMemoRevisions` を `listRevisionSummaries` に、`toRevisionSummaryRowView` の引数型を `MemoRevisionSummary` に。RPC ビューの形は変えない
- **理由:** 本文を捨てる場所を無くす。ここで形が変わらないことが AC-10 の根拠になる

### 11. テストを更新・追加する

- **対象ファイル:** `packages/core/src/adapters/cloudflare/stores/__tests__/documentRepository.integration.test.ts`, `.../memoRepository.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/knowledgeReads.test.ts`
- **変更内容:** plan.md「テスト方針」のとおり。既存の `listByIdsIncludingTrashed` / `listActiveByTopics` / `listRevisions` の describe は射影読みへ移し替え、本文に触れていたアサーション（`revisions[1]?.body`）は `findRevision` 側へ移す。新規に足すのは次の4件:
  1. 発行 SQL に `body` が現れないことの固定（両ファイル、`countingSql` の記録を使う）
  2. `body = ''` の行に対する射影読み成功 / `findRevision` の `DataIntegrityError` の対比（memo）。`memo_revisions.body` に CHECK は無く `MemoBody.create` が空を拒むので、この行は実際に書ける
  3. **`status` のリテラル集合の権威をスキーマに置く固定**（`documentRepository.integration.test.ts`）。`SELECT sql FROM sqlite_master WHERE name = 'documents'` の結果に `status IN ('active','trashed')` が含まれることをアサートする。**「未知の `status` を書いた行を射影読みすると `DataIntegrityError` になる」テストは書かない** — `documents` の CHECK 制約により行を用意できず（`UPDATE documents SET status = 'archived'` は CHECK 違反で失敗する。既存の `title = ''` テストが成立するのは `title` に CHECK が無いからで、同じ手は使えない）、workerd の `SqlStorage` は `PRAGMA ignore_check_constraints` を通さない。CHECK 側にリテラルが増えたときに射影型の追随漏れが落ちる、という向きだけを固定する（限界は adr.md ADR-006）
  4. `knowledgeReads.test.ts` の fake を `KnowledgeReadContext` に合わせて書き直す。内訳は次のとおり:
     - **3つの fake の型注釈を差し替える**（これをしないと完全実装が要求されたままで、以下の削除がコンパイルエラーになる）: `:163` `const topicRepository: TopicRepository` → `KnowledgeReadContext["topicRepository"]`、`:183` `const documentRepository: DocumentRepository` → `KnowledgeReadContext["documentRepository"]`、`:240` `const memoRepository: MemoRepository` → `KnowledgeReadContext["memoRepository"]`。3つのポート型の `import type`（`:16` / `:17` / `:26`）は未使用になるので消す
     - **余剰プロパティになるエントリを全数削除する。** `trip()` を持つもの: `:164`（`topicRepository.insert`）/ `:165`（`topicRepository.save`）/ `:184-186`（`documentRepository` の `insert` / `insertRevision` / `insertSourceLinks`）/ `:241-244`（`memoRepository` の `insert` / `insertRevision` / `save` / `findById`）/ `:255-258`（`findTimelinePage` / `findTimelineAround` / `listRevisions` / `findRevision`）。**`trip()` ではなく実装を持つものが1つある**: `:264` の `memoRepository.listActiveByIds`（`KnowledgeReadContext` の memo 側は `findByIdIncludingTrashed` / `listByIdsIncludingTrashed` の2本だけなので余剰になる）。**結果として `trip()` の呼び出し元が1つも残らないので、ヘルパー本体（`:67`）も削除する**（残すと Biome の未使用検査で落ちる）。`listActiveByTopic`（`:187-192`）は AC-7 のとおり fake から外し、`listActiveByTopics` は `listActiveSummariesByTopics` に置き換える
     - **型レベルのアサーションを1つ置く**（AC-7 の検出装置）。`// @ts-expect-error` を付けた `type _NoEntityListRead = KnowledgeReadContext["documentRepository"]["listActiveByTopic"];` の形にする。**裸の式文にはしない** — 値を捨てる式は lint の未使用式・未使用変数の扱いに依存する。同じ意図の先例が `packages/core/src/application/di/__tests__/requestContainerConfig.test.ts:61-74` にあり（`// @ts-expect-error` + 宣言、そして「ディレクティブそのものが assertion である」ことを説明するコメント）、その形に揃える。`Pick` の並びに `listActiveByTopic` が足された瞬間、ディレクティブが未使用になり TS2578 で `pnpm typecheck` が落ちる
     - **JSDoc を新しい事実に合わせて書き直す。** `:47` の「Turning `listActiveByTopics` back into a loop over `listActiveByTopic`」は旧名のままなので射影読みの名前にする。`:143-148` の「Written as **total implementations of the three ports** so that a method added to any of them turns this file red」は、`Pick` で絞った時点で**事実として偽になる**（ポートにメソッドが増えても fake は赤くならない — それが ADR-005 の狙いである）ので、「fake が実装するのは `KnowledgeReadContext` が露出するメソッドちょうどで、露出が増えたときに赤くなるのは `Pick` の並びの diff と上の `@ts-expect-error` である」に書き換える
     - これらは合わせて「実行時ガード（`trip()`）を型が引き継ぐ置き換え」であって、ガードを外す変更ではない。diff 上は「ガードを消した」ように見えるので、コミットメッセージ / PR 本文にもこの1文を入れる
- **plan アサーションの手順:** `EXPLAIN QUERY PLAN` を射影読みに足す前に**実測する**。述語と `ORDER BY` は据え置きの `listActiveByTopic` と同一なので `docs_topic_active_idx` が選ばれる見込みだが、`docs_updated_idx`（`(updated_at DESC) WHERE status='active'`）はソートを解ける形なので版によっては選ばれうる。実測した結果でアサーションを書く
- **理由:** 「本文を読まない」は返り値からは見えない性質なので、SQL 文と rehydration の失敗のしかたでしか固定できない（AC-5 / AC-6 / AC-7 / AC-8 / AC-9）

### 12. 全体検証

- **対象ファイル:** なし
- **変更内容:** `pnpm typecheck && pnpm lint:fix && pnpm format` と `pnpm test`。application 層の統合テスト（`getTopic` / `listTopics` / `getTimeline` / `jumpToDate` / `listDocumentsReferencingMemo` / `listMemoRevisions` / `diffMemoRevisions` / `editMemo`）が**無改修で緑**であること、`git diff --stat apps/` が空であること、`grep -rn "#98" packages apps spec docs` が0件であることを確認する
- **理由:** 外から見た振る舞いが変わっていないことの確認（AC-7 / AC-10 / AC-13）

### 13. 追随をトラッカーに残す

- **対象ファイル:** なし（GitHub Issue / コメント）
- **変更内容:** 2件。どちらも `spec/` には書かない（CLAUDE.md「never recorded in the docs」）
  1. **フォローアップ Issue を起票する**（AC-12）。骨子は adr.md ADR-004 のとおり — 対象は `getTopic` 経由の P-08 所属トピック名と `NewDocumentFeed`（P-09）の同型、併せて P-07 も見る。解の候補は (a) `getDocument` の出力 DTO に `topicName` を足す / (b) トピック名だけを解決するユースケースを新設する（`TopicRepository.listByIds` の実装 + DO の RPC 入口 + `spec/usecases/knowledge.md` のユースケース一覧・公開面の表の更新を伴う）。**`TopicRepository.listByIds` の返り値が `Versioned<Topic>` で規約4点目に反する**ことを1項として含める。参照は `.thread/5/adr.md` ADR-005 / `apps/web/app/components/document/DocumentFeed/index.tsx:74` の Limit JSDoc。起票後、#98 にコメントで番号を残す。**`DocumentFeed` / `NewDocumentFeed` の JSDoc への番号の書き込みは行わない**（`apps/web` 無変更・AC-10）
  2. **#6 にコメントする**（AC-14）。`spec/domains/index.md` に置いた規約と、それに合わせて直す必要がある spec 上の宣言を列挙する: `spec/domains/knowledge.md:476`（`DocumentRepository.listRevisions`）/ `spec/inventory/domain.md:124`（DOM-knowledge-048）/ `spec/inventory/adapter.md:124`（ADP-knowledge-020）/ `spec/inventory/usecase.md:35`（UC-knowledge-012）/ `spec/inventory/test.md:395`（TC-listDocumentRevisions-008）/ `spec/testcases/knowledge/listDocumentRevisions.md:14` / `spec/database/index.md:343`
- **理由:** スコープ外に出した合意済み要件と、規約が新たに非適合にした既存宣言は、閉じるかトラッカーに載せるかのどちらかでなければならない（CLAUDE.md）。**ADR-002 の判定基準そのものの書き戻しは Issue コメント済みなので、ここでは行わない**

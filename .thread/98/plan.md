# 実装計画 — Issue #98: 本文を読まない射影をポートに置く（DocumentRepository のトピック配下一覧 / MemoRepository の履歴一覧）

**Issue:** #98
**作成日:** 2026-08-30
**規模:** 通常
**実装方針:** steps.md

---

## 目的

画面が描かない本文（`documents.body` / `memo_revisions.body`）まで読み戻している4つの読み取り経路に対して、「本文を読まない射影をポートにどう置くか」という規約を1回だけ決め、`DocumentRepository` と `MemoRepository` の両方に適用する。規約はポート契約の変更なので、spec を先に更新してから実装を追随させる。

## 受け入れ基準

| # | 基準（検証可能な形で） | 由来 | 対応ステップ |
|---|---|---|---|
| AC-1 | 射影の規約（何を射影にするか・型の置き場・命名・`Versioned<>` を持たないこと・列の決め方）が `spec/domains/index.md` に**1回だけ**書かれており、他のファイルはそれを参照する。命名の項には**規約が及ぶ範囲の限界**が書かれている — Issue 本文の「ポート側の名前も `RevisionSummaryRowView` 系に揃える」は `Summary` の語幹までの一致であって、`<Entity>` 部（ポートの `MemoRevisionSummary` と application 層の `RevisionSummaryRowView`）は揃わないし揃えない（ADR-001） | Issue 本文「決めること（共通）」/ コメント3 | 1 |
| AC-2 | `spec/domains/knowledge.md#DocumentRepository` に本文を含まない射影読みが定義され、**`listActiveByTopic`（単数形）だけ**が `Versioned<ActiveDocument>[]` の現行契約のまま残っている（#7 の `trashTopic` 用）。`listActiveByTopics`（複数形）と **`listByIdsIncludingTrashed`（document 側）はどちらも射影に置き換わっている**（前者は `listActiveSummariesByTopics`、後者は `listSummariesByIdsIncludingTrashed`。ポートから消えたことの検証は AC-11） | Issue やること2 / コメント1 / ADR-002 | 2 |
| AC-3 | `spec/domains/memo.md#MemoRepository` の履歴一覧が本文を含まない要約読みになっており、`findRevision` は現行契約のまま | Issue やること3 / コメント3 | 3 |
| AC-4 | spec の呼び出し元記述（`spec/usecases/knowledge.md` の `listTopics` / `getTopic` / `listDocumentsReferencingMemo`、`spec/usecases/memo.md` の `getTimeline` / `jumpToDate` / `listMemoRevisions`）と台帳（`spec/inventory/{domain,adapter,usecase,test}.md`）・`spec/database/index.md`・`spec/testcases/knowledge/{getTopic,listTopics,listDocumentsReferencingMemo}.md` が新しいポート契約と一致している。**検証は2時点に分ける。** (i) **変更前**: `grep -rn "listRevisions\|listByIdsIncludingTrashed\|listActiveByTopic" spec/` のヒット全 64 行を「置き換え / 変更 / 据え置き」の3バケットに1対1で仕分けした表を作り、steps.md step 5 のロスターと一致すること（未分類・重複計上が0件。バケットは行の運命で切り、リポジトリの持ち分では切らない — memo 側の `listRevisions` は置き換え対象なので「memo 側 = 据え置き」と切ると素通りする）。(ii) **変更後**: 行番号は編集でずれるので file:line ではなく**件数**で突き合わせる。**旧名→新名の対応を書いてよい場所は `spec/domains/index.md` の命名規則1箇所だけ**と決めてある（step 1 / AC-11 と同じ規則）ので、ゲートはそのファイルを分けて2本立てにする — こうしないと「規約の説明行1本」と「変換漏れ1行」が同じ数字になり、ゲートの識別能力が失われる。**(ii-a)** `grep -rn "<名前>" spec/ | grep -v "^spec/domains/index.md:" | wc -l` が `listActiveByTopics` **0** / `listRevisions` **8**（#6 の分ちょうど）/ `listActiveByTopic` **9** / `listByIdsIncludingTrashed` **17**（内訳は steps.md step 5）。**(ii-b)** `grep -c "<名前>" spec/domains/index.md` が `listActiveByTopic` **1** / `listByIdsIncludingTrashed` **1** / `listRevisions` **1**（命名規則が例示する新旧対応3行）、`listActiveByTopics` **0**（削除するメソッドなので例示に含めない）。**step 1〜3 は `spec/domains/index.md` の外に旧名を含む行を新たに作らない** — 据え置き理由は新規行ではなく既存行（`spec/domains/knowledge.md:457` の用途 JSDoc / `spec/domains/memo.md` のメソッド仕様表の該当行）への書き足しとして書くので、(ii-a) の4つの数は変更前の 64 行の仕分けだけから決まる | CLAUDE.md「spec の持ち分」 | 4, 5 |
| AC-5 | `DocumentRepository` の射影読み（トピック配下 active / ID 群 trashed 込み）が実装され、発行 SQL の列に `body` が現れない | Issue やること4・6 / コメント1 | 6, 7, 11 |
| AC-6 | `MemoRepository` の履歴一覧の射影読みが実装され、発行 SQL の列に `body` が現れない（`SELECT revision_number, actor_*, created_at`） | Issue やること5・6 / コメント3 | 6, 8, 11 |
| AC-7 | 本文込みの `documents` の**一覧**読み（`listActiveByTopic`）が `knowledgeReads.ts` の読み取り合成から**型として**到達不能である（`KnowledgeReadContext` が `Pick<UserDataUnitOfWorkContext["documentRepository"], ...>` でそれを露出しない）。単体読み `findById` / `findByIdIncludingTrashed` は P-08 が本文を描くので到達可能なまま。**検証**: `knowledgeReads.test.ts` の fake から `listActiveByTopic` を除いても型が通ること、および同ファイルに**型レベルのアサーション**が置かれていること — `// @ts-expect-error` を付けた `type _NoEntityListRead = KnowledgeReadContext["documentRepository"]["listActiveByTopic"];`。`Pick` の並びに `listActiveByTopic` が足されるとディレクティブが未使用になり TS2578 で `pnpm typecheck` が落ちるので、意図的に壊したコードを都度書かなくても CI に残る検出装置になる。**裸の式文（`ctx.documentRepository.listActiveByTopic;`）にはしない** — 値を捨てる式は lint の未使用式・未使用変数の扱いに依存する。リポジトリには同じ意図の先例があり（`packages/core/src/application/di/__tests__/requestContainerConfig.test.ts:61-74`。「ディレクティブそのものがアサーションである」ことをコメントで説明する形も含めて）、そこに揃える | CLAUDE.md「型で表現してから実行時チェック」（Issue 由来ではない。スコープ節を参照） | 9, 11, 12 |
| AC-8 | メモ履歴の射影読みは、本文が `MemoBody` の制約を満たさない行があっても成功する（＝本文を読まず検証もしない）。同じ行を `findRevision` で読むと `SystemError(DataIntegrityError)` になる。**document 側に対称のテストは置かない** — `DocumentBody.create` は空文字を許し上限だけを見る（1,000,000 コードポイント / `valueObject.ts:221-231`）ので、`documents.body` に CHECK が無くても安価に用意できる不正値が存在しないため（memo 側は `MemoBody.create` が空を拒むので `body = ''` の1行で足りる） | AC-6 の behavioural な裏取り | 11 |
| AC-9 | 既存の N+1 不在の保証（発行 statement 数がトピック数・ドキュメント数・ページ長に比例しないこと）と `docs_topic_active_idx` からの解決が、射影読みでも維持されている | `knowledgeReads.ts` / 既存統合テストの契約 | 11 |
| AC-10 | application 層の DTO / RPC ビュー（`TopicDocumentRowView` / `SourceDocumentRowView` / `ReferencingDocumentRowView` / `RevisionSummaryRowView`）と `apps/web` に差分が無く、既存の application 統合テストが無改修で緑。**検証**: `git diff --stat apps/` が空 | 「振る舞いを変えない改善」であること | 10, 12 |
| AC-11 | **entity 全体を要る呼び出し元を持たないメソッドがポートから消えている**: `DocumentRepository` に `listActiveByTopics` と `listByIdsIncludingTrashed` が、`MemoRepository` に `listRevisions` が存在しない（`spec/domains/{knowledge,memo}.md` と `packages/core/src/domain/*/ports/*.ts` の両方で）。一方 `DocumentRepository.listActiveByTopic`（#7）・`MemoRepository.findRevision`・`MemoRepository.listByIdsIncludingTrashed`（スニペット）は残っている。**検証**: `grep -rn "listActiveByTopics\|listByIdsIncludingTrashed" packages/core/src/domain/knowledge/ports/documentRepository.ts` と `grep -n "listRevisions" packages/core/src/domain/memo/ports/memoRepository.ts` がいずれも0件。**この0件ゲートが成り立つのは AC-4(ii) と同じ規則による** — 新旧対応（「旧 `listActiveByTopics`」のような対応書き）を置いてよいのは `spec/domains/index.md` の命名規則1箇所だけで、ポートの JSDoc には旧名を書かない（書くとゲートが赤くなるが、それは変換漏れではない。書く場所を1つに絞ることで両方のゲートが素直に通る） | ADR-002 | 2, 3, 6 |
| AC-12 | `getTopic` の射影のフォローアップ Issue が起票されており（P-07 / P-08 / P-09 の併読 + `TopicRepository.listByIds` の `Versioned<>` 非適合を1項として含む）、#98 のコメントから参照されている | Issue コメント2 / ADR-004 | 13 |
| AC-13 | リポジトリ内に本 Issue を追跡対象として名指しする Limit 記述が残っていない。**検証**: `grep -rn "#98" packages apps spec docs` が0件（現在は `knowledgeReads.ts:314` と `stores/documentRepository.ts:116` の2箇所） | CLAUDE.md「gap は閉じるか課題管理に載せる」 | 7, 9, 12 |
| AC-14 | `spec/domains/knowledge.md#DocumentRepository.listRevisions`（未実装宣言）が新規約に非適合であることが #6 にコメントで引き渡されており、連動する台帳行（DOM-knowledge-048 / ADP-knowledge-020 / UC-knowledge-012 / TC-listDocumentRevisions-008 / `spec/testcases/knowledge/listDocumentRevisions.md` / `spec/database/index.md:343`）が列挙されている。本 Issue ではこれらの spec 行を**変更しない** | ADR-002「spec 上の既存宣言」 | 13 |

## スコープ

### 含まれるが Issue 由来ではないもの

- **`KnowledgeReadContext` のメソッド単位の絞り込み（AC-7 / ADR-005）** — Issue 本文・コメントのどこも要求していない、本計画で唯一のスコープ追加。本 Issue の目的を型で固定する最短の手段であり、作業量が型定義1つとテスト fake の書き換えに収まるので含める。判断と限界（塞がるのは本文込みの一覧読みだけで、`findById` 系は残る）は adr.md ADR-005
- **`spec/inventory/*` のヘッダ「最終同期」日の更新（steps.md step 5）** — Issue 由来ではなく、既存の慣行とも異なる（2026-08-23 の identity 系コミット `46f3d64`〜`30f29ab` は `spec/inventory/domain.md` の行を編集しつつ日付を 2026-08-16 のまま据え置いている）。それでも含めるのは、台帳が spec からの生成物であり、行を書き換えた事実と同期日が食い違ったままになるのを避けるため。**限界: 日付を動かすことは「spec 全体を再同期した」という宣言ではない** — 本 Issue が触るのは射影に関わる行だけである。この限界を承知のうえで4ファイル1行ずつを更新する

### 含まれないもの

- **P-08 / P-09 の所属トピック名（Issue コメント2 / `.thread/5/adr.md` ADR-005）** — 別 Issue に切る。原因の粒度がカラムではなくユースケースの返り値であり、解くには `getDocument` の出力 DTO に `topicName` を足すか、トピック名だけを解決するユースケースを新設する（未実装の `TopicRepository.listByIds` の実装 + DO の RPC 入口 + `spec/usecases/knowledge.md` のユースケース一覧・公開面の表の更新を伴う）かの二択で、いずれも本 Issue が決める「ポートの読み取り射影」の規約とは別の判断になる。加えて `NewDocumentFeed`（P-09）も同型で `getTopic` を使っており、決めるなら P-07 / P-08 / P-09 をまとめて見る必要がある。本 Issue で決める規約は、そのどちらの選択肢も縛らない。**スコープ外に出すが起票は本 Issue の作業である**（step 13 / AC-12）。理由と起票内容の骨子は adr.md ADR-004
- **`TopicRepository.listByIds` の返り値（`Versioned<Topic>`）の規約非適合** — 上のフォローアップ Issue に1項として含める。本 Issue では spec も実装も触らない（未実装メソッドであり、用途は検索結果のトピック名解決＝別スライスの持ち分）
- **#6 が新設する `DocumentRepository.listRevisions` / `listDocumentRevisions`** — 本 Issue は規約を決めるところまでを持ち分とし、document 側のリビジョン一覧の spec と実装は #6 が規約に沿って書く。**`spec/domains/knowledge.md:476` の未実装宣言と連動する台帳行も #6 が直す** — 規約を書いた時点でこの宣言は非適合になるが、本 Issue では変更せず、非適合であることと直す対象の一覧を #6 にコメントで引き渡す（step 13 / AC-14）。AC-4 の「一致している」の範囲からは明示的に除外する
- **#7 の `trashTopic`** — `listActiveByTopic`（単数形）を現行契約のまま残すのはそのため。本 Issue はこのメソッドの中身に触らない。複数形の `listActiveByTopics` は #7 が使わないので射影に置き換える（ADR-002）
- **`MemoRepository.listByIdsIncludingTrashed` / `findRevision`** — 出典メモ表示は本文からスニペットを作り、差分・ロールバックは本文が要るので、本文を読むのが正しい。射影しない（対称性のために射影を作らない）
- 検索（FTS5 projection）・エクスポート・ゴミ箱の読み取り経路
- UI・画面・デザインの変更（返り値の形が変わらないため `apps/web` は無変更）。**`DocumentFeed` / `NewDocumentFeed` の Limit JSDoc へのフォローアップ Issue 番号の書き込みも行わない** — `apps/web` への差分になり AC-10 とぶつかるため、JSDoc 更新はフォローアップ Issue 側の作業に含める（ADR-004）

## リスクと注意点

- **3本のメソッド（`listActiveByTopics` / `DocumentRepository.listByIdsIncludingTrashed` / `MemoRepository.listRevisions`）は「足す」ではなく「置き換える」。** Issue 本文の共通規約（「既存メソッドの返り値は変えず射影メソッドを別に足す」）と結論が異なるので、**レビューで最初に確認されるべき点**である。判定基準と各メソッドへの適用は adr.md ADR-002、Issue への書き戻しは同 ADR に記載のコメント。契約としては AC-11 が固定する（この AC が無いと、既存メソッドを残したまま射影を足した実装でも他の全 AC を満たしてしまう）
- ポート契約の変更なので spec 側の波及が広い。**同名メソッドが document 側と memo 側の両方にある**（`listByIdsIncludingTrashed`）ため、grep 結果の仕分けを間違えると据え置き対象を書き換えてしまう。`grep` のヒット全件を1行ずつ仕分けしてから閉じる（AC-4 / steps.md step 5）。取りこぼしやすい具体例は steps.md の「既存ドキュメントへの影響」表に列挙した（`spec/testcases/knowledge/getTopic.md:15` は document 側、同 L14 / L20 は memo 側、など）
- `documents` / `memo_revisions` の読み取りに使う列が減ることで `EXPLAIN QUERY PLAN` の文字列が変わりうる。射影読みの述語と `ORDER BY` は現行の `listActiveByTopic` と同一（`WHERE status='active' AND topic_id IN (...) ORDER BY updated_at DESC, id`）なので列を減らすこと自体でプランは変わらない見込みだが、`spec/database/index.md:318` の `docs_updated_idx`（`(updated_at DESC) WHERE status='active'`）はソートを解ける形をしており、SQLite の版によってはこちらが選ばれうる。**射影版の plan アサーションを書く前に、どちらのインデックスが選ばれたかを実測してから固定する**（既存テストのコメントが「Neither read is claimed to avoid a sort」と書いているとおり、現状は `docs_topic_active_idx` が選ばれている）。実測してから書けば、赤くなったときに「射影のせいではない」と即断できる
- **一覧経路が失う検査は本文検証だけではない。ただし DB の CHECK と重なる分は「失う」に数えない。** 今は一覧が全行を `Document.reconstruct` に通すため、読んだ列すべてが再検証されている。射影が読まなくなる列と、その検査が消えたときに何が無防備になるかは3通りに分かれる: (a) **本文** — `documents.body` / `memo_revisions.body` に CHECK が無いので、`DocumentBody` / `MemoBody` が持てない値の検出が `findById` / `findRevision` だけに残る。(b) **`version`** — `Version.create` が整数 ≥0 を要求するのに対し DB 側は `version INTEGER NOT NULL` だけで CHECK が無い。**射影後に本当に無防備になるのはこの1項目**で、検出は `findById` / `findByIdIncludingTrashed` だけになる。(c) **trash 列（`trashed_at` / `purge_after` / `trashed_with`）・`latest_revision_number`・未知の `status`** — いずれも `documents` の CHECK 制約が同じ不変条件を持っているので、消えるのは二重防御の片方だけである。この3分類と受け入れの根拠は adr.md ADR-006。AC-8 は (a) を memo 側で固定するテストである
- `memoRepository.ts` の `toActor` はエラーメッセージに `memo_id` / `revision_number` を使っており、行型を射影に絞ると署名の調整が要る。`findRevision`（据え置き）にも波及するので、メッセージの内容が変わっていないことを確認する
- `knowledgeReads.test.ts` のポート fake は手書きなので、ポートのメソッドを増減させるとコンパイルが通らなくなる。これは検出装置として正しい挙動であり、fake を新しい契約に合わせて書き直す

## テスト方針

- **アダプター統合テスト（`stores/__tests__/documentRepository.integration.test.ts`）**
  - 射影読み3本の返り値（フィールドが射影型ちょうど・`updated_at DESC, id` の順序・空リストで statement 0 本・ID 100 件超のチャンク分割・存在しない ID は結果に含まれない・trashed の `status` が返ること）
  - `countingSql` が記録した SELECT 文に `body` が現れないこと（AC-5 の直接の固定）
  - `EXPLAIN QUERY PLAN` が `docs_topic_active_idx` / SEARCH を含むこと（既存の plan テストの射影版）。**先に実測し、`docs_updated_idx` が選ばれていないことを確かめてからアサーションを書く**
  - `title = ''` の行が `SystemError(DataIntegrityError)` になること（射影も読んだ列は検証する。`title` に CHECK が無いのでこの行は実際に書ける）
  - **`status` のリテラル集合の権威をスキーマに置く固定**: `SELECT sql FROM sqlite_master WHERE name = 'documents'` に `status IN ('active','trashed')` が含まれること。**未知の `status`（例: `'archived'`）の行を書いて射影読みが落ちることを見るテストは書かない** — `documents` の CHECK 制約により行を用意できず、実行不能だから（ADR-006）
- **アダプター統合テスト（`stores/__tests__/memoRepository.integration.test.ts`）**
  - 射影読みの返り値（`revisionNumber` 昇順・user / aiClient の actor 再構築・不在メモは空配列）
  - 発行 SELECT 文に `body` が現れないこと
  - `body = ''` の行（`MemoBody` が持てない値。列に CHECK は無い）を書いたうえで、射影読みは成功し `findRevision` は `SystemError(DataIntegrityError)` になること（AC-8）
  - **document 側にこの対比の対称テストは置かない**（理由は AC-8。`DocumentBody` は空文字を許し上限しか見ないので、安価に用意できる不正な本文が無い）。document 側で「読んだ列は検証する」を固定するのは上記の `title = ''` テストである
  - `actor_client_name = ''` の行が射影読みでも `DataIntegrityError` になること（既存テストの移し替え）
- **読み取り合成（`__tests__/knowledgeReads.test.ts`）**
  - 既存の呼び出し回数アサーションを射影読みの名前で維持する（AC-9）
  - fake の `documentRepository` を `KnowledgeReadContext` が要求するメソッドだけで構成し、`listActiveByTopic` を持たない fake で型が通ることを示す（AC-7）
  - **fake の JSDoc を新しい事実に合わせて書き直す**（`:47` の「`listActiveByTopics` back into a loop over `listActiveByTopic`」の旧名、`:143-148` の「Written as total implementations of the three ports so that a method added to any of them turns this file red」）。後者は `KnowledgeReadContext` をメソッド単位に絞った時点で**偽になる** — ポートにメソッドが増えても fake は赤くならず、それは ADR-005 の狙いそのものである。CLAUDE.md の「保証は型かテストで裏を取り、限界は同じ場所に書く」に従い、赤くする役目が呼び出し回数から `Pick` の並びへ移ったことを同じ JSDoc に書く
- **application 層の既存統合テスト**（`getTopic` / `listTopics` / `getTimeline` / `jumpToDate` / `listDocumentsReferencingMemo` / `listMemoRevisions` / `diffMemoRevisions` / `editMemo` の競合パス）は**無改修で緑**であること。これが「外から見た振る舞いが変わっていない」ことの証明（AC-10）
- `pnpm typecheck && pnpm lint:fix && pnpm format` と `pnpm test`

## 未解決事項

なし。3周のレビュー（各周2視点）で挙がった 46 件はすべて反映済みで、上限到達時点で持ち越した問題は無い。実装フェーズで**測ってから決める**ことが1つだけ残るが、これは未解決の問題ではなく手順に落ちている — 射影読みの `EXPLAIN QUERY PLAN` が `docs_topic_active_idx` を選ぶか `docs_updated_idx` を選ぶかは実測してからアサーションを書く（steps.md step 11 / 上記「リスクと注意点」）。

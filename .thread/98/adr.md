# ADR — Issue #98: 本文を読まない射影をポートに置く

## ADR-001: 射影型はポートファイルに置き、エンティティの部分集合として定義する

### Context

「本文を読まない射影をポートにどう置くか」を1回だけ決める必要がある。決めるのは4点 — 何を射影にするか / 型をどのファイルに置くか / 名前 / 列の決め方。

置き場所の候補は (a) `domain/{domain}/entity.ts`（エンティティの隣）、(b) `domain/{domain}/ports/*.ts`（ポートの隣）、(c) application 層の `view.ts`。命名の候補は (i) エンティティ由来（`DocumentSummary`）、(ii) 用途由来（`TopicDocumentSummary` / `LinkedDocumentSummary`）。列の決め方は (x) 呼び出し元ごとに最小化、(y) その射影を使う読み取り全体で1つの列集合。

application 層には既に `RevisionSummaryRowView`（RPC）/ `RevisionSummaryView`（出力 DTO）がある。ただし**これはポート側の名前の下地にはならない**: memo 側は `MemoRevisionSummary`（ポート）に対して `RevisionSummaryRowView`（`<X>` が `MemoRevision` と `Revision` でずれる）、document 側は `TopicDocumentRowView` / `SourceDocumentRowView` / `ReferencingDocumentRowView` で `Summary` を含む名前が1つも無い。命名規則はポート側だけで閉じる形に決める必要がある。

### Decision

**(b) ポートファイル・(i) エンティティ由来の名前・(y) 1つの列集合。** 規約を次の5点として `spec/domains/index.md`「共通の横断事項」に1回だけ書く。

1. 射影型はエンティティのフィールドの部分集合として定義する（実装では `Pick<Entity, ...>`）。新しいフィールド名も語彙も作らない。`status` を `deleted: boolean` に読み替えるのは application 層の View の仕事
2. 置き場所はそのポートを定義するファイル。`ports/memoRepository.ts` が既に `TimelinePageQuery` / `TimelinePage` / `TimelineAnchor` を持っており、「読み取りの付随型はポートの隣」は先例がある
3. **命名は型名とメソッド名の両方を決める。** 型名は `<Entity>Summary`（ライフサイクルの直和があるなら接頭辞を引き継ぐ。`ActiveDocument` → `ActiveDocumentSummary`）。メソッド名は既存の entity 読みの名前のうち、エンティティを指す名詞を `<名詞>Summaries` に置き換える（`listActiveByTopic` → `listActiveSummariesByTopic` / `listByIdsIncludingTrashed` → `listSummariesByIdsIncludingTrashed` / `listRevisions` → `listRevisionSummaries`）。**限界: この対応は application 層には及ばない。** application 層の View 名（`RevisionSummaryRowView` / `RevisionSummaryView` / `TopicDocumentRowView` / `SourceDocumentRowView` / `ReferencingDocumentRowView`）は用途由来のままで、ポート側の `<Entity>` とは揃わないし、揃えない
4. 射影は `Versioned<>` を持たない
5. 列は「その射影を使う読み取り全体が描くもの」で決める。**引数から決まる列は射影に含めない。それ以外は射影単位で1つの列集合にする**

(a) を採らないのは、射影が「このポートがどう読むか」であってドメインの語彙ではないから。ドメインの不変条件はどれも射影について何も言わない。(c) を採らないのは、application の View はプリミティブへの射影であって、ブランド VO を保つポートの返り値とは別物だから（本 Issue は「その射影をポートと SQL まで降ろす」作業である）。

(x) を採らないのは、呼び出し元ごとに列を最小化すると射影が呼び出し元の数だけ増え、ポートの読み口が増殖するから。落とすのは本文と OCC トークンであって、呼び出し元ごとの最小化ではない。具体的には `updatedAt` を ID 群の読み（`listSummariesByIdsIncludingTrashed`）にも含める — 現在の呼び出し元は使わないが、整数1列であり、削る利得は型が2つに割れる不利益に釣り合わない。

一方 `MemoRevisionSummary` が `memoId` を持たないのは、逆向きの判断に見えて同じ5点目の帰結である（後半の「引数から決まる列は射影に含めない」）。`listRevisionSummaries(memoId)` の呼び出し元は必ず `memoId` を手に持っているので、行に載せても誰も読まない。5点目に但し書きを置いたのは、この2つが規約から導けるようにするためで、#6 が `DocumentRepository.listRevisionSummaries(documentId)` を書くときに同じ問いに当たる。

### Consequences

- 良い点: 射影型がエンティティの部分集合であることが `Pick` によって型で決まる。フィールドが増えたり名前が変わったりする余地が無い
- 良い点: 4点目が効く。射影は OCC トークンを発行しないので、射影で読んだ行を `save` に渡すのは型エラーになる。「読まずに書く」を型で塞ぐ既存規約の裏返しで、「本文を読まずに書く」も同じ仕組みで塞がる
- 良い点: 規約が `spec/domains/index.md` の1箇所にあるので、#6 が document 側のリビジョン一覧を書くときに追加の判断が要らない
- トレードオフ: `Pick` は各フィールドに JSDoc を付けにくい。型の意味は型名と、そのフィールドを持つエンティティ側の記述に預ける
- トレードオフ: 5点目により、ID 群の読みは使われない `updatedAt` を1列運ぶ
- トレードオフ: 3点目の限界により、ポートの型名と application 層の View 名を機械的に辿ることはできない。対応を追うには呼び出し元を1段読む必要がある（既存の View 名を改名しない代償として受け入れる）

---

## ADR-002: 「残す」か「置き換える」かは、entity 全体を要る呼び出し元の有無でメソッド1本ずつに決める

### Context

Issue コメント3の合意は「既存メソッドの返り値は変えない。射影メソッドを別に足す」で、その根拠として `listActiveByTopic` に**性質の違う2種類の呼び出し元**があること — 読み取り合成（title / updatedAt だけ）と #7 の `trashTopic`（entity 全体 + OCC 用 `version`）— が挙げられている。返り値を射影に変えると #7 で巻き戻しが確定する、という論である。

この根拠を他のメソッドに当てると、答えが揃わない。そして当てる単位は**メソッド1本**であって、対になった単数形 / 複数形の組ではない — #7 の `trashTopic` が使うのは単数形の `listActiveByTopic` だけである（`spec/usecases/knowledge.md:266`）。

### Decision

**判定基準を次の一文に一般化し、メソッド1本ずつに適用する。**

> **entity 全体を要る呼び出し元が存在する（将来ぶんを含む）メソッドだけ、現状の契約のまま残す。存在しないメソッドは返り値を射影に置き換える。**

「将来ぶんを含む」は、#7 の `trashTopic` のようにまだ実装されていないが spec 上に呼び出し元が確定しているものを数に入れる、という意味である。「器としてあとで要るかもしれない」は数に入れない — それを数に入れると基準が何も切らなくなる。

適用結果:

| メソッド | entity 全体を要る呼び出し元 | 判定 | 出典 |
|---|---|---|---|
| `DocumentRepository.listActiveByTopic`（単数形） | **ある** — #7 の `trashTopic` がセット削除メンバーを OCC トークン付きで確定する | **現状の契約のまま残す**（射影は `listActiveSummariesByTopic` として別に足す） | `spec/usecases/knowledge.md:266` / `userDataDurableObject.ts` の `createDocument` JSDoc |
| `DocumentRepository.listActiveByTopics`（複数形） | **無い** — spec 上の呼び出し元は `listTopics`（`spec/usecases/knowledge.md:176`）1本だけで、本 Issue でそれが射影読みに移る | **`listActiveSummariesByTopics` に置き換える** | `spec/usecases/knowledge.md:176` / `spec/domains/knowledge.md:460-464` |
| `DocumentRepository.listByIdsIncludingTrashed` | **無い** — spec 上の呼び出し元は `getTimeline` / `jumpToDate` / `listDocumentsReferencingMemo` の3つで、spec 自身が用途を「タイトル＋削除済みフラグ」と書いている | **`listSummariesByIdsIncludingTrashed` に置き換える** | `spec/domains/knowledge.md:449-455` / `spec/usecases/memo.md:100,138` / `spec/usecases/knowledge.md:783` |
| `MemoRepository.listRevisions` | **無い** — 呼び出し元は `listMemoRevisions` だけで、spec が「一覧は『誰が・いつ』のみで本文を含めない」と決めている。エクスポートはリビジョン履歴を含まず専用ポートを持つ | **`listRevisionSummaries` に置き換える** | `spec/usecases/memo.md:273` / `spec/domains/memo.md:326` / `spec/domains/export.md` |
| `MemoRepository.findRevision` | **ある** — 差分表示・ロールバックが本文を要る | **現状の契約のまま残す**（射影を足さない） | `spec/usecases/memo.md#diffMemoRevisions` |
| `MemoRepository.listByIdsIncludingTrashed` | **ある** — スニペットを本文から作る | **現状の契約のまま残す**（射影を足さない） | `knowledgeReads.ts` の `snippetOf(memo.body)` |

「置き換える」はメソッドの削除と射影メソッドの追加であって、既存メソッドの返り値の変更ではない。合意が禁じているのは後者である。

残さない理由は2つ。第一に、呼び出し元の無い本文読みをポートに残すと、次に一覧を書く人が最初に見つけるのがその本文読みになる — 本 Issue が閉じようとしている負債の再生産である。第二に、実装済みポートは「そのスライスが使うメソッドだけを持つ」というのが既存の規約で、各ポートの JSDoc に「Limit: this is the slice's share of the port. … arrive with the slices that own them」と明記されている。呼び出し元の無いメソッドはこの規約の下では存在してはいけない。

**この第二の理由は、据え置き側の `listActiveByTopic` に跳ね返る。** 現在の唯一の呼び出し元（`knowledgeReads.ts:152`）が射影読みに移ると、`listActiveByTopic` は実装コードからの呼び出し元がゼロになり、統合テストだけが呼ぶメソッドになる。判定基準の「将来ぶんを含む」で残すと決めた以上、**その事実は `ports/documentRepository.ts` のファイル頭 Limit 段落に1文で記録する** — 「#7 の `trashTopic` のために先行して保持しており、現時点では呼び出し元を持たない」。規約を根拠に3本を消しておいて、同じ規約に無記録で抵触する1本を残すと、規約の権威そのものが弱くなる。記録先をコードの JSDoc にするのは、これが実装ポートの現状についての事実であり、`spec/` に書くべき gap ではないからである（CLAUDE.md「never recorded in the docs」/ step 13 の方針）。

### 合意からの逸脱は Issue に書き戻し済み

Issue 本文は「既存メソッドの返り値は変えず、射影メソッドを別に足す」を A / B 両方に掛かる共通規約として宣言しており、統合済みの #92 のコメントも memo 側への適用を名指ししている。上の基準はその共通規約と3件（`listActiveByTopics` / `DocumentRepository.listByIdsIncludingTrashed` / `MemoRepository.listRevisions`）で異なる結論を出す。**この判断は Issue にコメントで書き戻し済みである**（<https://github.com/tuanemuy/fog/issues/98#issuecomment-5467572691>）。`.thread/` の ADR だけに置かず、トラッカー側に記録が残っている状態で実装に入る。実装ステップで再度の起票・コメントは行わない。

### この基準が spec 上の既存宣言に当たること

規約を `spec/domains/index.md` に書いた時点で、**まだ実装されていない spec 上の宣言2件が新基準に非適合になる**。どちらも本 Issue のスライスの外なので、直すのではなく行き先を決める。spec 側に TODO を書き足すことはしない（CLAUDE.md「never recorded in the docs」）。

1. `spec/domains/knowledge.md:476` の `DocumentRepository.listRevisions(documentId): readonly DocumentRevision[]` — 呼び出し元は `spec/usecases/knowledge.md:631` の `listDocumentRevisions` だけで、その台帳行（`spec/inventory/usecase.md:35` UC-knowledge-012）が「メタデータのみ（actor 射影 / changeReason / createdAt。全文は含めない）」と書いている。基準を当てれば「置き換える」になる。連動する行は `spec/inventory/domain.md:124`（DOM-knowledge-048）/ `spec/inventory/adapter.md:124`（ADP-knowledge-020）/ `spec/testcases/knowledge/listDocumentRevisions.md:14` / `spec/inventory/test.md:395`（TC-listDocumentRevisions-008）/ `spec/database/index.md:343`。**行き先は #6**（document 側のリビジョン一覧の持ち分）で、本 Issue はこの一覧をコメントで引き渡す
2. `spec/domains/knowledge.md:417` の `TopicRepository.listByIds(ids): readonly Versioned<Topic>[]` — JSDoc が用途を「表示用の名前解決」と書いているのに `Versioned<Topic>` を返しており、規約4点目（射影は `Versioned<>` を持たない）に真正面から反する。**行き先は ADR-004 のフォローアップ Issue**（そこが名指しで使おうとしているメソッドそのものなので、1項として含める）

### Consequences

- 良い点: 判定基準が1つになり、#6 が document 側のリビジョン一覧を書くときにも同じ問いで答えが出る
- 良い点: 本文（または OCC トークン）を読む `documents` の読みがポートに3本（`findById` / `findByIdIncludingTrashed` / `listActiveByTopic`）だけになり、そのすべてに「なぜ要るか」の答えがある
- トレードオフ: 合意の字面（「既存メソッドを別に足す」）と、置き換えの3件が衝突して見える。書き戻し済みだが、レビューで最初に確認される点であることは変わらない
- トレードオフ: `listActiveByTopics`（複数形）が消えるので、将来「複数トピック配下を entity 全体で引きたい」スライス（例: 複数トピックへ広がったセット削除）が現れたら、そのスライスがメソッドを足すことになる。ID 群を entity 全体で引きたいスライス（例: ドキュメントの一括操作）も同じ。既存規約どおりの動きなので、ここでは先取りしない

---

## ADR-003: 削除フラグは `status` としてそのまま射影し、boolean に読み替えない

### Context

`listSummariesByIdsIncludingTrashed` は「削除済みのドキュメント」表示のために削除状態を返す必要がある（Issue コメント1）。呼び出し元の RPC ビューは `SourceDocumentRowView.isTrashed` と `ReferencingDocumentRowView.deleted` で、名前が2つに割れている。射影の形の候補は (a) `status: "active" | "trashed"` をそのまま持つ、(b) `isTrashed: boolean` を持つ、(c) 呼び出し元ごとに `deleted` / `isTrashed` を持つ2つの型を作る。

また `ActiveDocumentSummary` に `status` を持たせるかも決める必要がある。ここで働くのは TypeScript の**構造的部分型**であり、直感と向きが逆になる。`status` を落とすと `ActiveDocumentSummary` は `DocumentSummary` よりフィールドが少ない型になるので、**`DocumentSummary`（trashed を含みうる射影）が `ActiveDocumentSummary` を受ける口にそのまま代入できてしまう**。エンティティ側では `ActiveDocument.status: "active"` が判別子として効き、`TrashedDocument` は代入できない — つまり `status` を落とすことは「active 限定を型に出す」どころか、射影に降りるところでだけ判別可能性を1段落とす選択になる。

### Decision

**(a) `status` をそのまま持つ。`ActiveDocumentSummary` も `status` を持つ。** `status` は共通のフィールド集合 `DocumentSummaryFields`（= `"id" | "topicId" | "title" | "updatedAt" | "status"`）に含め、両方の射影型を同じ `Pick` で書く（`Pick<ActiveDocument, DocumentSummaryFields>` / `Pick<Document, DocumentSummaryFields>`）。`ActiveDocument["status"]` はリテラル `"active"` に潰れるので、共通集合に入れても active 側の判別子は失われない。

(a) は ADR-001 の1点目（エンティティの語彙をそのまま使い、新しい語彙を作らない）の直接の帰結である。`deleted` / `isTrashed` はどちらも画面の語彙で、その分岐は application 層の View が持つ。ポートが片方を選ぶと、もう片方の呼び出し元が二重に読み替えることになる。(c) は射影の増殖（ADR-001 の5点目）を招く。

`ActiveDocumentSummary` に `status` を残すのは、上の Context のとおり判別可能性を entity 側と同じ形で写すためである。リテラル `"active"` が判別子として残るので `DocumentSummary` は `ActiveDocumentSummary` に代入できず、entity 側の `ActiveDocument` / `Document` の関係がそのまま射影に写る。列の追加コストは無い — `DOCUMENT_SUMMARY_COLUMNS` は「削除済みのドキュメント」表示のために既に `status` を含んでおり、両方の射影が同一の列集合になる（ADR-001 の5点目とも噛み合う）。アダプター側の `toActiveDocumentSummary` は読んだ `status` が `"active"` 以外なら `DataIntegrityError` にする既存の防御をそのまま持ち、その防御が型の絞り込みとしても効く。

### Consequences

- 良い点: 射影型がエンティティのフィールドの部分集合であるという規約が例外なく成り立つ
- 良い点: 「active 限定の読み」が構造的部分型のうえでも entity と同じ強さで守られる。trashed を含む射影を active 限定の口に渡すのは型エラーになる
- 良い点: 2つの射影型の列集合が完全に一致するので、SQL の列リストが1つで済む
- トレードオフ: `ActiveDocumentSummary` は常に `"active"` という定数を1フィールド運ぶ。列は元から読んでいるので実行コストの増分はゼロ

---

## ADR-004: P-08 / P-09 の所属トピック名（`getTopic` の射影）は本 Issue のスコープ外にする

### Context

Issue コメント2 が、P-08（ドキュメントページ）が所属トピック名の表示だけのために `getTopic` を1本読んでおり、描かない配下ドキュメント一覧・関連メモの読み取り代を払っている点を検討対象に挙げている（判断は PR #99 の `.thread/5/adr.md` ADR-005、`DocumentFeed` の JSDoc に Limit 明記）。「カラム単位とメソッド単位で原因の粒度は違うが、解決の方向は同じ」というのがコメントの論拠である。

調査で分かったこと: **同じ形がもう1本ある。** `NewDocumentFeed`（P-09 新規作成）も `getTopic` を「実在確認 + 名前」だけに使っている。また、解決に使えそうな `TopicRepository.listByIds` は spec にはあるが**未実装**（別スライスの持ち分）である。

### Decision

**本 Issue のスコープ外とし、フォローアップ Issue に切る。**

理由は3つ。

1. **決めるべきことが別の層にある。** 本 Issue が決めるのは「ポートが返す行の列」で、`getTopic` の問題は「ユースケースが返す範囲」である。解くには (a) `getDocument` の出力 DTO に `topicName` を足す、(b) トピック名だけを解決するユースケースを新設する、のどちらかで、(b) は `TopicRepository` の未実装メソッドの実装 + DO の RPC 入口 + `spec/usecases/knowledge.md` のユースケース一覧と公開面の表の更新を伴う。どちらもユースケース設計の判断であって、射影の規約からは導けない
2. **対象が P-08 だけではない。** P-09 も同型なので、決めるなら P-07（`getTopic` 本来の呼び出し元）を含めて3画面まとめて見る必要がある。本 Issue に混ぜると、ポート射影のレビューとユースケース DTO のレビューが1つの PR に同居する
3. **後回しにしても負債が増えない。** 本 Issue で決める射影の規約は (a) (b) のどちらも縛らない。むしろ規約が決まっている状態で判断したほうが、(b) を選んだ場合の返り値の形が揃う

`.thread/5/adr.md` ADR-005 の「追随」（トピック名だけを解決する軽い読み取りを spec 側で検討する余地がある。実装を先に変えず、spec-sync の題材として残す）はこの Issue でも解消されないので、フォローアップ Issue に引き継ぐ。

**スコープ外に出す以上、起票は「あとで気付いた人がやる」ものではなく手順にする。** CLAUDE.md の「A gap … is closed, or tracked on the issue tracker — never recorded in the docs」により、`.thread/98/adr.md` に書いただけでは足りない。起票は steps.md の実装ステップ（末尾）に落とし、plan.md の受け入れ基準で検証する。

起票内容の骨子:

- 対象: P-08（`DocumentFeed`）と P-09（`NewDocumentFeed`）が所属トピック名の表示だけのために `getTopic` を1本読んでいること。P-07（`getTopic` 本来の呼び出し元）も併せて見る
- 解の候補: (a) `getDocument` の出力 DTO に `topicName` を足す、(b) トピック名だけを解決するユースケースを新設する（`TopicRepository.listByIds` の実装 + DO の RPC 入口 + `spec/usecases/knowledge.md` のユースケース一覧・公開面の表の更新を伴う）
- 併せて直す: `TopicRepository.listByIds` の返り値が `Versioned<Topic>` で、本 Issue が決める規約の4点目（射影は `Versioned<>` を持たない）に反すること（ADR-002 の「spec 上の既存宣言」2件目）
- 参照: `.thread/5/adr.md` ADR-005 / `apps/web/app/components/document/DocumentFeed/index.tsx:74` の Limit JSDoc / 本 ADR

**`DocumentFeed` / `NewDocumentFeed` の JSDoc に起票した Issue 番号を書き込むことはしない。** それは `apps/web` への差分そのもので、本 Issue の「返り値の形が変わらないので `apps/web` は無変更」というスコープと AC-10 に直接ぶつかる。JSDoc の更新はフォローアップ Issue 側の作業に含める（そちらは `apps/web` を触る Issue なので矛盾しない）。したがって本 Issue の期間中、`DocumentFeed` の Limit JSDoc は Issue 番号を持たないままである — その限界を承知のうえで、参照の向きを「フォローアップ Issue → JSDoc」の一方向にする。

### Consequences

- 良い点: 本 Issue が「1つの規約を2つのポートに適用する」形のまま閉じる
- 良い点: `apps/web` 無変更というスコープが AC-10 の検証（差分ゼロ）と矛盾しない
- トレードオフ: P-08 / P-09 の余分な読み取りは残る。`DocumentFeed` の JSDoc の Limit も、Issue 番号を持たないまま残る
- 追随: 実装ステップの末尾でフォローアップ Issue を起票する（AC-12 が検証する）

---

## ADR-005: 読み取り合成のコンテキスト型をメソッド単位に絞る

### Context

`knowledgeReads.ts` の `KnowledgeReadContext` は現在 `Pick<UserDataUnitOfWorkContext, "topicRepository" | "documentRepository" | "memoRepository">` で、リポジトリを丸ごと露出している。射影読みを足しても、本文を読む `listActiveByTopic` を呼ぶことは型として可能なままである。

いま「読み取り合成が本文を読まない」を守っているのは `knowledgeReads.test.ts` の呼び出し回数アサーション（`expect(calls.listActiveByTopic).toBeUndefined()`）だけで、これは `readTopicList` にしか掛かっていない。

**この項は Issue 由来ではない。** Issue 本文・コメントのどこも `KnowledgeReadContext` の絞り込みを要求しておらず、本 Issue に持ち込んだ唯一のスコープ追加である。含める判断の根拠は、本 Issue の目的（読み取り合成が本文を読まない）を型で固定する最短の手段がこれであること、作業量が型定義1つとテスト fake の書き換えに収まること、そして CLAUDE.md が保証にテストか型のどちらかを要求していること。plan.md の「スコープ」にも Issue 外の追加であることを明記する。

### Decision

**`KnowledgeReadContext` を、各リポジトリの `Pick<...>` でメソッド単位に絞る。** 射影読み・リンク読み・本文が要る単体読み（`findById` / `findByIdIncludingTrashed`、P-08 が本文を描く）・memo 側の `listByIdsIncludingTrashed`（スニペットに本文が要る）だけを露出し、`listActiveByTopic` は含めない。

**絞り込みは `UserDataUnitOfWorkContext` 経由で書く** — ポート型を直接 import した `Pick<DocumentRepository, ...>` ではなく、`Pick<UserDataUnitOfWorkContext["documentRepository"], ...>` の形にする。現行の `Pick<UserDataUnitOfWorkContext, "topicRepository" | ...>` は「読み取り合成が使うのは UoW コンテキストの一部である」ことを型で言っており、ポート型を直接指すとその結線が切れて、UoW コンテキスト側でリポジトリが差し替わったときに `knowledgeReads.ts` が黙って古い型に固定される。UoW 経由なら、メソッド単位の絞り込みと UoW への結線の両方が型に残る。

CLAUDE.md の「Make illegal states unrepresentable at the type level before falling back to runtime checks」と「Any guarantee … needs either a test or a type that fails when it breaks」に沿う。

### Consequences

- 良い点: 「読み取り合成は本文込みのドキュメント一覧を読まない」が型の性質になる。テストの呼び出し回数アサーションは N+1 の側（statement 数）に専念できる
- 良い点: `knowledgeReads.test.ts` の fake が、必要なメソッドだけの小さいオブジェクトで済む
- 良い点: UoW 経由の `Pick` により、UoW コンテキストの変更が `knowledgeReads.ts` に伝わり続ける
- トレードオフ: 露出を広げるのは `Pick` の並びに名前を1つ足すだけなので、**壁ではなく速度制限である**。ただしその1行は diff に現れ、契約の変更としてレビューに掛かる。plan.md の AC-7 もこの強さに合わせた文言にする
- トレードオフ: DO 側は完全な UoW コンテキストを渡すので、構造的部分型により呼び出し側は何も変わらない
- 限界: 絞り込みが塞ぐのは**本文込みの一覧読み**であって、本文を読むこと一般ではない。`findById` / `findByIdIncludingTrashed` は P-08 が本文を描くために残る

---

## ADR-006: 射影は読んだ列だけを検証する（一覧が失う検査の範囲を明記して受け入れる）

### Context

現在の一覧読みは全行を `Document.reconstruct` / `MemoRevision.reconstruct` に通すので、副作用として**読み込んだ全列**を再検証している。射影に切り替えると、読まなくなった列に対する検査はその経路から消える。消えるのは本文検証だけではないが、**DB の CHECK が同じ不変条件を持つ列については「消える」のは二重防御の片方だけ**である。`Document.reconstruct`（`packages/core/src/domain/knowledge/entity.ts:411-453`）が通す検査を、射影が読む列 / 読まない列で分けたうえで DB 側の担保と突き合わせると次の3群になる。

`userId` は列ではなく `_meta.self_locator` 由来なので、この3群（行ごとの検査）には入らない。**ただし「影響なし」ではない。** `toDocument` は `DocumentEntity.reconstruct` に `userId: ownerId()` を渡しており、`ownerId()` は `_meta.self_locator` を読んで不在なら `SystemError(DataIntegrityError)` を投げる（`stores/documentRepository.ts:125-136`）。`toDocumentSummary` / `toActiveDocumentSummary` は `ownerId()` を呼ばない設計なので、**document の一覧読みからは DO 自身の locator の存在確認も経路から消える**（memo 側は `toActor` が `ownerId()` を呼ぶので残る。`memoRepository.ts:367,375`）。これは受け入れる — テナント分離を担保しているのは到達可能性（他ユーザーの DO スタブを取得できる経路が無い）という構造であって、この読み出しではない。消えるのは「locator の無い DO で読んだ」ことに気付く機会だけで、それは `findById` / `findByIdIncludingTrashed` に残る。

1. **DB に担保が無く、射影後に本当に無防備になるもの — `version` だけ。** `Version.create` は整数 ≥0 を要求する（`domain/common/version.ts:15-20`）のに対し、DB 側は `version INTEGER NOT NULL` で CHECK が無い（`spec/database/index.md:292` / `schema/userData.ts:281`）。射影は `version` を読まない（OCC トークンを持たないため）ので、不正な `version` を検出する経路は `findById` / `findByIdIncludingTrashed` だけになる
2. **DB に担保が無く、本文だけを読む経路に検出が残るもの — 本文。** `documents.body` / `memo_revisions.body` に長さや非空の CHECK は無いため、`DocumentBody` / `MemoBody` が持てない値が格納されている可能性は型でも DB でも排除されていない。検出は `findById` / `findRevision` に残る
3. **DB の CHECK と二重化されているもの — trash 列の相互整合・`latest_revision_number`・未知の `status`。** `documents` は `CHECK ((status='active' AND trashed_at IS NULL AND purge_after IS NULL AND trashed_with IS NULL) OR (status='trashed' AND trashed_at IS NOT NULL AND purge_after IS NOT NULL))` と `CHECK (latest_revision_number >= 1)`、`CHECK (status IN ('active','trashed'))` を持つ（`schema/userData.ts:277,284-291` / spec の権威は `spec/database/index.md:288-306`）。マイグレーションは v1 単一なので、これらの CHECK を持たない `documents` は存在しない。射影経路から消えるのは entity 側の二重チェックであって、不変条件そのものではない

未知の `status` については、**射影型の側に二重管理は生じない** — `DocumentSummary = Pick<Document, ...>` である以上、リテラル集合は entity から導出される。二重管理があるのはアダプターの実行時ガード（`toDocumentSummary` / `toActiveDocumentSummary`）1箇所だけで、しかもそれが働く行は DB の CHECK により存在しえない。

### Decision

**受け入れる。射影は読んだ列だけを検証する。ただし読んだ列の検査は entity と同じ強さで残す。**

不整合の検出は本文・`version`・ライフサイクル列を読む経路（`findById` / `findByIdIncludingTrashed` / `findRevision`）が担う。壊れた行を早く見つけるために一覧が全列を読むのは、本 Issue が消そうとしているコストそのものであり、しかも「一覧を開いた人だけが気付く」という当てにならない検出である。

射影が読む列（`id` / `topic_id` / `title` / `status` / `updated_at`、リビジョンは `revision_number` / `actor_*` / `created_at`）は従来どおり VO を通して再構築し、失敗は `RehydrationError` → `SystemError(DataIntegrityError)` になる。**`status` については、`toDocumentSummary` が未知の文字列を `RehydrationError` にする**（`toActiveDocumentSummary` は加えて `"active"` 以外を弾く）。**ただしこれは defense-in-depth であって、この決定が新たに背負う保証ではない** — 実データに対して `status` のリテラル型を真にしているのは DB の CHECK である。

この性質のうち**テストで固定できるもの**は次の2つで、いずれも実行可能であることを確認済み:

- `body = ''`（`MemoBody` が持てない値。`memo_revisions.body` に CHECK は無い）の行に対して射影読みは成功し、同じ行を `findRevision` で読むと `DataIntegrityError` になる
- `title = ''` の行が射影読みでも `DataIntegrityError` になる（`documents.title` にも CHECK は無い。読んだ列は検証する）

**「`status = 'archived'` の行を射影読みすると `DataIntegrityError` になる」は書かない。** `documents` の CHECK により `UPDATE documents SET status = 'archived'` が失敗し、テスト対象の行を用意できないからである（workerd の `SqlStorage` は `PRAGMA ignore_check_constraints` を通さない）。代わりに、リテラル集合の権威が DB の CHECK にあることを固定する — `SELECT sql FROM sqlite_master WHERE name = 'documents'` に `status IN ('active','trashed')` が含まれることをアサートする。これは「CHECK 側にリテラルが増えたのに射影型（＝ entity の `status`）が追随していない」方向の drift を落とす。

### Consequences

- 良い点: 「本文を読まない」が返り値からは見えない性質であるのに対し、対比テストは振る舞いとして観測できる。SQL 文のアサーションと合わせて2重に固定される
- 良い点: `DocumentSummary` を `Pick<Document, ...>` として定義したので、`status` のリテラル集合に型レベルの二重管理は生じない
- **限界（トレードオフ）: 射影後に検出経路が本当に無くなるのは `version` である。** `Version.create`（整数 ≥0）に対応する CHECK が DB に無く、射影は `version` を読まない。不正な `version` を検出するのは `findById` / `findByIdIncludingTrashed` だけになる。**このまま受け入れる** — `version` はアダプターだけが書く列で、外部入力から直接値が入る経路が無いからである。DB 側に CHECK を足すのはスキーマ変更（マイグレーション）になり、本 Issue の持ち分（ポートの読み取り射影）から外れる
- 限界（トレードオフ）: 壊れた本文の行の検出が `findById` / `findRevision` に寄る。ただし現状でも検出は偶発的で、リカバリ経路があるわけではない
- 限界（トレードオフ）: trash 列の相互整合・`latest_revision_number`・未知の `status` は射影経路で検査されなくなるが、**同じ不変条件を `documents` の CHECK が持つので、失うのは二重防御の片方だけ**である
- 限界（トレードオフ）: アダプターの `status` 実行時ガードは、それが働く行が DB の CHECK により存在しえないため、**振る舞いとしてテストできない**。テストで固定できるのは CHECK 文字列のほう（上記）だけで、「ガードを消しても赤くならない」という限界が残る
- トレードオフ: 既存テスト（`listRevisions` が `revisions[1]?.body` を検証しているもの）は `findRevision` 側へ移す必要がある

## ADR-007: `ActiveDocumentSummary` は `status` を再宣言して返す

### Context

`toActiveDocumentSummary` は `toDocumentSummary` の結果を受け、`status !== "active"` なら `SystemError(DataIntegrityError)` を投げてから `ActiveDocumentSummary` を返す。ところが `DocumentSummary = Pick<Document, DocumentSummaryFields>` は**直和型ではない** — `Pick<T, K>` は `{[P in K]: T[P]}` であり homomorphic ではないので union 上で分配されず、`{ …; status: "active" | "trashed" }` という単一のオブジェクト型になる。TypeScript は `summary.status !== "active"` というチェックでプロパティの型は絞るが、それを読んだオブジェクト変数そのものは絞らない。したがって `return summary;` は `DocumentSummary` を `ActiveDocumentSummary` に代入する型エラーになる。

なお、この「分配されない」性質は ADR-003 の前提そのものでもある — `DocumentSummary` が active 限定の口に代入できないのは、`status` が `"active" | "trashed"` のまま1つの型に潰れているからである。

### Decision

`return { ...summary, status: summary.status };` と書き、絞り込み済みのプロパティを明示的に載せ直す。`as` によるキャストは使わない（実行時ガードと型の対応が切れる）。理由は同行のコメントに1文で置いた。

### Consequences

- 型アサーションを1つも増やさずにガードと型が対応する
- 射影型を1つ増やすたびに同じ書き方が要る。代替（射影型自体を直和にする）は規約1点目「エンティティのフィールドの部分集合として定義する」から外れるので採らない

## ADR-008: AC-7 の型レベルアサーションは既存の先例の形（`const` + `void`）で書く

### Context

steps.md step 11 / AC-7 は検出装置の形を「`// @ts-expect-error` を付けた `type _NoEntityListRead = KnowledgeReadContext["documentRepository"]["listActiveByTopic"];`」と指定していた。実装したところ、この形はそのままでは通らない:

1. トップレベルの未使用型エイリアスは `noUnusedLocals` により TS6196 になる（`_` 接頭辞は型エイリアスには効かない）
2. `export` を付けると Biome の `lint/suspicious/noExportsInTest` が発火する

一方、同じ AC-7 が「同じ意図の先例」として名指ししている `packages/core/src/application/di/__tests__/requestContainerConfig.test.ts:61-74` は、型エイリアスではなく `it()` の中の `const reach = (args) => …;` + `void reach;` の形をとっている。

### Decision

先例の形に揃える。`describe("what the read composition can reach")` / `it("cannot reach the whole-entity list read")` の中に

```ts
const reach = (ctx: KnowledgeReadContext) =>
  // @ts-expect-error the read composition must not reach a whole-entity list read
  ctx.documentRepository.listActiveByTopic;
void reach;
```

を置く。ディレクティブはプロパティアクセスの行の直前に置く（`const` 宣言の直前に置くと、エラーは2行目に出るので抑制されない）。

### Consequences

- 検出力は指定された形と同じであることを実測で確認した: `KnowledgeReadContext` の `Pick` に `listActiveByTopic` を足すと **TS2578（未使用ディレクティブ）** に加えて **TS2741（fake がそのメソッドを実装していない）** も出る。装置は2重になった
- AC-7 の文面（「型レベルのアサーションが置かれていること」）は満たすが、**リテラルな形は AC-7 の記述と異なる**。AC を検証する側は文面の `type _NoEntityListRead` ではなく `@ts-expect-error` + `listActiveByTopic` の存在で見ること
- 「裸の式文にしない」という AC-7 の制約は守られている（`void reach;` は先例と同じ形で、Biome の未使用式検査を通る）

## ADR-009: 規約5の適用単位は「読み」ではなく「射影」

### Context

`spec/domains/index.md` の射影規約5は、前半で「列はその射影を使う読み取り**全体**が描くもので決め、呼び出し元ごとには切らない」と決めておきながら、後半の「ただし引数から決まる列は射影に含めない」だけが読み1本を単位に読めた。この2つの単位が食い違うと、同じ規約から相反する結論が出る。実際にレビュー（backend-knowledge B-002）はこの矛盾を突いた: `ActiveDocumentSummary.topicId` は単数トピックの読みにとっては引数から決まる列であり、`DocumentSummary.id` は「ID を引数に取る読みのその ID」そのものなので、後半を読み1本で判定すると両方を落とせという指示になる。しかし複数トピックを一度に読む呼び出し元は `topicId` をグルーピングに使い、ID 群の読みは欠落 ID がありうるので呼び出し元が `id` で行を突き合わせる。一方 memo 側は `MemoRevisionSummary.memoId` を落としており、規約1本に対して2つのポートが別の解釈で並んでいた。#6 の document リビジョン一覧が同じ問いに当たるため、曖昧なまま次のスライスへ渡すとどちらにも倒せる。

判定できる形は2つあった。**選択肢A**: 規約の文言を実態（射影単位）に合わせ、実装は無変更。**選択肢B**: 規約の字面（読み単位）を正とし、`topicId` / `id` を落として呼び出し元側で復元する。

### Decision

**選択肢A を採る。規約5の適用単位は読み1本ではなく射影1つであると明記する。** 具体的な文言は「その射影を返す**すべての読み**において、引数が当該列の値を全行ぶん決めるときだけ落とす。集合を引数に取る読みが1つでもあれば、引数は行ごとの値を決めないので、その列は結合・グルーピングのために残す」。前半とあわせて、規約5は全体が射影単位の規約になる。実装（ポート・アダプター・テスト）は1行も変えない。

理由は3つある。(1) 前半が既に射影単位で決まっている以上、後半だけ読み単位で読むのは規約1本の中の不整合であって、実態の側の誤りではない。(2) 選択肢B は落とした列を呼び出し元が復元する経路を要求するが、集合を引数に取る読みでは引数と返り値の行が1対1に対応しない（欠落 ID・複数トピック）ので、復元は呼び出し元ごとの結合コードになる — これは前半が禁じた「呼び出し元ごとの最小化」を後半が強制する形で、規約が自分と衝突する。(3) 落とす対象の本来の目的は重い列と OCC トークンであって、ID 相当のスカラー列を削ることではない。

この読み方は #6 の `listRevisionSummaries(documentId)` もそのまま導く: その射影を返す読みが単一の `DocumentId` を引数に取るもの1本だけなら `documentId` は落とす。

### Consequences

- 規約5は射影単位で一意に判定できるようになり、`ActiveDocumentSummary.topicId` / `DocumentSummary.id` を残すことと `MemoRevisionSummary.memoId` を落とすことが、同じ1本の規約から導ける。2つのポートが別解釈で並ぶ状態は解消する。
- 判定に「その射影を返す読みの全数」が要る。射影に新しい読みを足すときは、既に落とした列がその新しい読みでも引数から決まるかを確認する必要がある — 集合を引数に取る読みを後から足すと、落としていた列を戻す変更になりうる。これは規約が射影単位である以上避けられないコストで、読み単位より判定に見る範囲が広い。
- 実装は無変更なので、本 PR のテストと型による保証は動かない。変更したのは `spec/domains/index.md` の規約5の文言だけである。
- **この規約が守られていることを赤くする自動ゲートは無い** — 射影型のフィールドとそれを返す読みの引数の関係は型でも lint でも表現していないので、担保はレビューだけである。

---

## ADR-010: ライフサイクルの直和を判別する列は、呼び出し元が描かなくても射影に残す

### Context

R2 のレビューが、`spec/domains/index.md` の規約5前半（列は呼び出し元が描くもので決める）が `ActiveDocumentSummary.status` と逆を指したままだと指摘した。`status` を持つ形自体は ADR-003 で決着している（`Pick` は union 上で分配されないため、`ActiveDocumentSummary` から `status` を落とすと構造的部分型で active 限定の口が守れなくなる）。

問題は規約の側にある。ADR-009 が「規約5は射影単位で一意に判定できる」と宣言した直後に、その前半が実装と逆を指していると、規約を唯一の権威として読む次のスライス（#6）が `status` を落とす判断に導かれる。

「規約は判断の指針であって導出器ではない。`status` の根拠は ADR-003 に置いたままでよい」という線引きも検討した。採らなかった理由は、これが実装1件の写しではなく**ライフサイクルの直和を持つ全エンティティに掛かる一般則**だから — 将来 `ActiveMemoSummary` 等が同じ問いに当たったとき、`.thread/98/adr.md` は権威ではない。

### Decision

規約5の前半に、次の趣旨の一般則を1文足す。

> ライフサイクルの直和を判別する列は、呼び出し元が描かなくても残す（構造的部分型で active 限定の口を守るため）

実装・テストは変更しない。ADR-003 の判断も動かさない。

### Consequences

- 良い点: `spec/domains/index.md` だけを読んだ次のスライスが、判別子を落とす判断に導かれなくなる
- 良い点: 規約が「呼び出し元が描く列」と「型の健全性のために要る列」を区別する形になり、規約5後半（引数から決まる列の射影単位判定・ADR-009）と同じ粒度で読める
- トレードオフ: 規約が1文長くなる。自動ゲートは無く、規約と実装の一致は引き続きレビューが担保する

## ADR-011: ADR-007 の「読み取り経路」は、再水和を通る読みと射影を通る読みに割る

### Context

main のマージで `spec/adr/007-rehydration-revalidates-stored-rows.md`（不変条件を締める変更は保存済みの行に対する破壊的変更である）が入った。この ADR は「詳細表示・一覧・逆引きの導線・エクスポートの全件読みは、どれも同じ `reconstruct` を通る」と列挙し、前提が破れたことの signal を「読み取り経路または削除経路から `SystemError(DataIntegrityError)` が出ること」としていた。

一方このブランチの射影の規約（`spec/domains/index.md`「読み取り射影（サマリ）」）のもとでは、本文のような重い列を描かない一覧と逆引きの導線は `reconstruct` を通らず、読んだ列だけを値オブジェクトに通す。実コードでも、トピック配下のドキュメント一覧・リビジョン履歴・メモから引くドキュメントの逆引きは射影のビルダーを通り、詳細表示・タイムライン・スニペットを伴う逆引き・リビジョンの二点取得・削除前の取り直しは `reconstruct` を通る。ADR-007 の列挙と signal の射程が、現状を過大に述べている。

### Decision

ADR-007 の**決定そのもの（締める変更は破壊的として扱い、確認か緩和のどちらかを済ませる）は変えず**、射程の記述だけを現在形で直す。

1. 「読み取り経路」の箇条を2本に割る — その列を読む読みは `reconstruct` を通る、本文を読まない一覧と逆引きは射影を通り読んだ列だけを検証する（規約の置き場所へリンクする）
2. signal の射程を「その列を読む経路から出る」に一般化し、本文についてその経路が詳細表示・リビジョンの二点取得・削除の取り直しであることを名指す
3. その帰結を限界として書く — 締めた不変条件に違反する行も一覧には出せるので、一覧に出ていることは行が新しい不変条件を満たしている根拠にならない

`reconstruct` を通る／通らないの境界は「一覧か詳細か」ではなく「その列を読むか」なので、記述の軸も画面の種類ではなく列に置く。

### Consequences

- 良い点: ADR-007 が保証を過大に述べなくなり、締める変更を入れる側が「一覧が通ったから安全」と読み違えなくなる
- 良い点: ADR-007 の決定（確認か緩和のどちらか）は無傷のまま残る。射影は検出の位置を動かしただけで、破壊的変更の扱いを緩めてはいない
- トレードオフ: 検出が本文を読む経路まで遅れる。違反する行は一覧に出た後、開いた時点で初めて落ちる。これは射影が本文を読まないことの帰結であり、ADR-007 が要求する事前の確認（または緩和）の重みが増す
- 名指しの制約: ADR-007 側でもポートのメソッド名は使わず、役割（本文を読む読み・本文を読まない一覧と逆引き）で書く

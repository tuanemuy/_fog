# 実装計画 — Issue #113: 所属トピック名だけのために getTopic を読んでいる（P-08 / P-09）

**Issue:** #113
**作成日:** 2026-09-01
**規模:** 通常
**実装方針:** steps.md

---

## 目的

所属トピック名 1 個を描くためだけに `getTopic`（配下ドキュメント一覧・出典リンク逆引き・関連メモ本文の 4 読み）を呼んでいる P-08 / P-09 を、名前だけを解決する軽い読みに載せ替える。あわせて、`spec/domains/index.md` の読み取り射影の規約に反したまま宣言されている `TopicRepository.listByIds` を規約どおりの形にする。

## 受け入れ基準

| # | 基準（検証可能な形で） | 観測方法 | 由来 | 対応ステップ |
|---|---|---|---|---|
| AC-1 | `TopicRepository` に射影読み `listSummariesByIds` が宣言され、返り値は `Versioned<>` を持たない `LiveTopicSummary`（`id` / `name` / `status`）である。ポート JSDoc の `Limit:` 列挙から `listByIds` が消えている | 型 + 目視 / ポート宣言の返り値が `readonly LiveTopicSummary[]` であること（宣言の目視。**`Versioned<T>` は `T` に制約の無い素の型エイリアスなので「射影型に `Versioned<>` を付けると `pnpm typecheck` が落ちる」という保証は存在しない** — アダプターは既存の `as` キャストでトークンを鋳造できてしまう）＋ `LiveTopicSummary` の値を `TopicRepository.save(topic, expectedVersion)` に渡す式が型エラーになること（射影は `Topic` でもなく、渡せる `ExpectedVersion<Topic>` も持たない）＋ ポート JSDoc の `Limit:` の記述 | Issue「併せて直す」 | 1 |
| AC-2 | `listSummariesByIds` が Cloudflare の store に実装され、ゴミ箱内・ハードデリート済みの ID は結果に含まれない。`description` は SELECT しない | 自動テスト / integration（結果に含まれないこと）＋ `LiveTopicSummary` の型と store の SELECT 列（`description` を読まないこと） | Issue「併せて直す」 | 2, 9 |
| AC-3 | 人間 UI 専用のユースケース `getTopicName` が存在し、`{ userId, topicId }` から `{ topicId, name }` を返す。不在・ゴミ箱内・他ユーザー所有は `NotFoundError`、`TopicId.create` を通らない入力は `BusinessRuleError(InvalidTopicId)` | 自動テスト / integration | Issue 解の候補 (b) | 3, 4, 5, 6, 9 |
| AC-4 | `GetTopicNameInput` が `actor` を持たない | 自動テスト / `publicSurface.test.ts`（型で押さえる） | `spec/usecases/knowledge.md` の公開面 8 本固定 | 6, 9 |
| AC-5 | `getDocument` の入出力 DTO が変更されていない | 自動テスト / `getDocument.integration.test.ts` が無変更で green | ADR-001 | 17 |
| AC-6 | `getTopic` の入出力・処理フロー・spec 記述が変更されていない。P-07（`TopicDetailFeed`）に差分が無い | 自動テスト / `getTopic.ts`・`TopicDetailFeed/index.tsx`・`getTopic.integration.test.ts` の `git diff` が空、かつ `getTopic.integration.test.ts` が無変更で green（`knowledgeReads.ts` と `spec/usecases/knowledge.md` は追加のみで、`readTopicDetail` と `## getTopic ★` 節に差分が無いことを diff 本文で見る） | Issue「P-07 との整合」 | 12, 17 |
| AC-7 | P-08（ドキュメントページ）で所属トピック名が従来どおり**リンク**として描かれ、`/topics/:id` へ遷移できる（`DocumentBoard` ではトピック名は `<p>` の中の `Link` であり、`heading` ロールを持つのはドキュメントタイトルの `<h3>` の方である） | browser / `spec/manual-tests/document.md` TC-11 手順 3（「所属トピックへの導線を確認する」）をそのまま実行し、リンクのラベルがトピック名で、遷移先が `/topics/:id` であることを見る | Issue 対象 P-08 | 7 |
| AC-8 | P-09 新規作成（`/topics/:id/documents/new`）でトピック名が戻りリンクに描かれ、存在しない / ゴミ箱内のトピック ID では「トピックが見つかりませんでした」表示になる | browser / 名前側は `spec/manual-tests/document.md` TC-09 手順 1（P-07 から「新しいドキュメント」）の延長で戻りリンクのラベルを見る。不在側は**手順書に対応手順が無い** — 同ファイル「ユースケースエラーケース対応表」の createDocument「作成先トピックが不存在・ゴミ箱内」行が「対象外」と宣言している — ので、TC-31 と同型の直 URL アクセス（`/topics/{ゴミ箱内 または 存在しない ID}/documents/new`）で確認する | Issue 対象 P-09 | 8 |
| AC-9 | `@repo/core/application/knowledge/getTopic` を参照する行が `TopicDetailFeed`（P-07）の 2 行だけになり、P-08 / P-09 とその DOM テストは `getTopicName` を参照している | 自動テスト対象外 / **検索範囲を `apps/ packages/` に限定した**、末尾を `"` で固定した検索（`knowledge/getTopic"` の完全一致。`getTopicName` には掛からない）が `apps/web/app/components/topicDetail/TopicDetailFeed/index.tsx` の 2 行だけを返す。`.thread/` はこの検索式そのものをリテラルで含むファイルがあるので範囲に入れない（ワークツリー全体で撃つと作業後も 5 行返る） | Issue 対象 | 7, 8, 10, 11, 12 |
| AC-10 | `DocumentFeed` の「トピック名が解決できないとき総称ラベルでリンクし、ドキュメント本文は描かれたまま」という分岐が DOM テストで両側とも押さえられている | 自動テスト / `pnpm test:unit --project dom` | Issue コメント（オーナー） | 10 |
| AC-11 | `NewDocumentFeed` の「トピックがある / 無い」の 2 分岐が DOM テストで押さえられている | 自動テスト / `pnpm test:unit --project dom` | `docs/test.md` の Norm（ステップ 8 がこの分岐の駆動元を差し替えるので Norm が掛かる。根拠は adr.md ADR-004） | 11 |
| AC-12 | この Issue が触った JSDoc / コメントが実装と一致する。(i) `DocumentFeed` / `NewDocumentFeed` は #113 への参照を持ち、解消済みの限界（トピック詳細 1 本ぶんの読み）が残っていない。**`DocumentFeed` の `loadTopicName` の catch 直上のインラインコメントも `heading` ではなく `link` を指している**（フォールバックするのは `DocumentBoard` の `<p>` 内の `Link` であって `<h3>` ではない。ステップ 10 の DOM テストが同じ分岐を `getByRole("link", …)` で押さえるので、放置すると同じ分岐にコメントとテストで真逆の語が並ぶ）。(ii) `knowledgeReads.ts` のモジュール JSDoc の読みの列挙に「1 トピックの名前だけ」が入り、`readTopicName` 自身も JSDoc を持つ。(iii) DO の `readTopicName` RPC 入口の JSDoc が、隣の `readTopicDetail` / `readDocument` が持つ「AI 配線の可否」の宣言を写していない（`getTopicName` にその根拠は無い — ADR-001） | 自動テスト対象外 / 該当 JSDoc・コメントの記述 | Issue「JSDoc の追随」＋ `knowledgeReads.ts` 自身が読みを数え上げていること | 4, 13 |
| AC-13 | `spec/` 全体に `TopicRepository.listByIds` の綴りが 1 箇所も残っていない（`spec/domains/knowledge.md` / `spec/usecases/search.md` / `spec/testcases/search/search.md` / `spec/inventory/{domain,adapter,usecase,test}.md` の 7 箇所がすべて `listSummariesByIds` に更新されている） | 自動テスト対象外 / `spec/` の `listByIds` 検索から `listByIdsIncludingTrashed`（memo / document 側の正当な残存）を除いた結果が 0 件 | Issue「併せて直す」 | 14, 15 |
| AC-14 | `docs/test.md` の DOM 節 Limits が、(i) 増えた DOM テストファイルを含む roster になっており、(ii)「the document is not there」の被覆を述べた記述が、`DocumentFeed` が持つ 2 つの `isNotFoundError` catch（外側 = ドキュメント不在 / 内側 = トピック名解決）のどちらを指すか曖昧でなく、(iii)「トピックが見つからない」表示も同じ二経路構造（ルートの `isDisplayableTopicId` → feed なし → `TopicNotFound` / feed の `NotFoundError`）を持ち新設テストが覆うのは後者だけであることが、既存の「ドキュメントが見つからない」と同じ書きぶりで記録されている | 自動テスト対象外 / `docs/test.md` の記述 | `docs/test.md` 自身の自己申告 | 16 |
| AC-15 | `pnpm typecheck && pnpm lint:fix && pnpm format` と `pnpm test` が通る | 自動テスト | CLAUDE.md | 17 |
| AC-16 | `getTopicName` が AI 向け presentation から配線されない。**これを担保するのは型でもテストでもない** — リポジトリに AI surface が 1 つも無いことと、公開面表の ★ とレビューである | 自動テスト対象外 / **`apps/web` の中で** `getTopicName` を import しているのが `DocumentFeed` / `NewDocumentFeed` とその DOM テスト 2 本だけであること（AI 面が生まれる場所は `apps/web` の presentation なので範囲をそこに絞る。`packages/core` 側の import 元は `getTopicName.integration.test.ts` と `publicSurface.test.ts` の 2 本で、これは想定内 — `getTopic` も現に同じ 2 本を持つ）＋`spec/usecases/knowledge.md` 公開面表の ★ | `publicSurface.test.ts` の JSDoc が明示する限界 | 6, 7, 8, 14 |
| AC-17 | `getTopicName` が `spec/usecases/knowledge.md` の公開面表に「人間 UI ★」として載り、専用節（概要 / 入力DTO / 出力DTO / 処理フロー / エラーケース）を持つ。`spec/domains/knowledge.md`「ユースケース（概要）」の knowledge ドメイン application 層の一覧にも `getTopicName` ★ の行がある。`spec/testcases/knowledge/getTopicName.md` と `spec/inventory/usecase.md`（UC-knowledge-016）/ `spec/inventory/test.md` の行が対応している | 自動テスト対象外 / `spec/` の該当箇所の目視（`spec/domains/knowledge.md` は「knowledge ドメインの application 層:」で始まるユースケース名簿。ここはユースケースの全数を持つ唯一の名簿ではないが、AC-13 の `listByIds` 検索では拾えない） | Issue 解の候補 (b)（ユースケース一覧・公開面は `spec/` の持ち分） | 14, 15 |
| AC-18 | ユースケース数を自称している 2 つの名簿が `getTopicName` の追加に追随している。(i) `spec/manual-tests/document.md`「ユースケースエラーケース対応表」に `getTopicName` の行がある（この表は knowledge の全ユースケースを 1 本残らず並べた完全名簿で、現状 15 のユースケース名が `spec/usecases/knowledge.md` 公開面表の 15 行と完全一致する）。(ii) `spec/index.md` の「54ユースケース」3 箇所がすべて「55ユースケース」になっている | 自動テスト対象外 / (i) 同表に現れるユースケース名の集合が `spec/usecases/knowledge.md` 公開面表の行と一致すること。**新規 TC を起こさず「対象外」行にすれば `spec/manual-tests/index.md` の件数（document.md 41 / 合計 208）は動かない** — 動かす判断にした場合は同じ変更でその 2 数字も更新する。(ii) `spec/index.md` に `54ユースケース` が 0 件、`55ユースケース` が 3 件（実測: `spec/inventory/usecase.md` の `UC-*` 行がちょうど 54、`spec/testcases/` のユースケース単位ファイルも async / rotation / recovery を除いてちょうど 54 で、本 Issue が両方を 1 ずつ増やす） | AC-13 / AC-17 と同種の名簿追随（AC-8 の観測方法が (i) の表を根拠として引いている） | 14 |

## スコープ

### 含まれないもの

- **`getDocument` の出力 DTO への `topicName` 追加**（解の候補 (a)）。採らない理由は adr.md ADR-001
- **`getTopic` の変更**。P-07 が全出力を描いており、動かすものが無い（ADR-003）
- **search ユースケースの実装**。`listSummariesByIds` は search が来たときにそのまま使える形で置くが、search 自体は別スライス
- **`TopicRepository` の他の未実装メソッド**（`delete` / `findByIdIncludingTrashed` / `listTrashedByUser` / `recalculatePurgeAfter`）。ポート JSDoc の `Limit:` に残す
- **`TopicRepository.listByUser` の射影化**。呼び出し元（トピック一覧）は `description` を描くので射影の判定に掛からない
- **`DocumentBoard` / `DocumentEditorBoard` の描画変更**。受け取る props の型も値も変えない
- **ルート（`apps/web/app/routes/_app/*.tsx`）の変更**。`renderServerComponent` に渡す props が変わらない
- **`#114`（未カバー分岐の追跡）の他の項目**。本 Issue が触った 2 つの分岐だけを決着させる
- **`spec/pages/index.md` P-08 へのトピック名フォールバックの明文化**。既存の挙動を変えないので本 Issue の持ち分ではない
- **`docs/test.md` の fake roster に `trippingKnowledgeGateway` が載っていない件**。本 Issue の変更で生じた乖離ではない
- **`spec/index.md` の「976ケース」の補正**。同じ行の「54ユースケース」は本 Issue が 1 本足すので AC-18 で 55 に直すが、ケース数のほうは実測で既に `spec/inventory/test.md` の `TC-*` 行（978）とずれており、**本 Issue 由来ではない**。触ると新設する `getTopicName.md` のケース数まで含めた全数え直しになり、Issue のスコープを越える。ユースケース数だけを直してケース数は現状のまま残す

### 実装のあとに行うこと（コード変更ではない）

- **#114 に、`DocumentFeed` の `loadTopicName` の catch が #113 で covered になった旨のコメントを 1 本残す。** #114 の本文は該当項目に「#113 の解によってはこの分岐ごと消える。#113 を先に見ること」と条件付きで書いているが、本 Issue は (b) を採ったので分岐は消えずに残り、DOM テストで覆われるという第 3 の結末になった。記録先を issue tracker に置くのは CLAUDE.md の規律（閉じた穴を `docs/` に残さない）どおりで、#114 の本文を書き換えるステップは設けない

## リスクと注意点

- **`KnowledgeGateway` は全域実装のフェイク（`fakes/fakeKnowledgeGateway.ts`）を持つ。** メソッドを 1 本足すと型エラーになる — これは設計どおりの挙動で、同じ変更でフェイクにエントリを足す必要がある。
- **`KnowledgeReadContext.topicRepository` は `Pick<..., "findById" | "listByUser">` で絞られている。** `Pick` を広げると `knowledgeReads.test.ts` の部分フェイクが型エラーになる。同じ変更で追随する。
- **射影の再水和は「再水和」ではない。** `spec/domains/index.md`「再水和の再検証」の限界どおり、射影読みは読んだ列だけを値オブジェクトに通す。`Topic.reconstruct` を呼んではならない（`description` を読んでいないので呼べない）。`documentRepository.ts` の `toDocumentSummary` が既にこの形で、そこに合わせる。
- **`status` を射影から落とすと型の穴になる。** 落とすと trashed を含む広い射影がこの読み口へ構造的に代入できてしまう（`ActiveDocumentSummary.status` と同じ理由）。誰も描かないが残す。
- **`DocumentFeed` の外側 catch と内側 catch は役割が違う。** 内側（`loadTopicName`）を消すとトピック不在がページ全体の「ドキュメントが見つかりませんでした」に化ける。この二層構造を崩さない。
- **P-08 の往復は 2 ラウンドのまま残る。** `topicId` はドキュメントの読み結果から出るので原理的に直列。速くなるのは 2 本目の中身であって往復数ではない。
- **`getTopicName` を AI 公開面に載せてはならない。** AI 公開は 8 ユースケース固定で requirements 4.5 の 7 動詞と 1:1。9 本目を足すとその対応が壊れる。
- **`renderWithRouter` のスタブルートツリー**は `/`, `/topics`, `/topics/$topicId`, `/documents/$documentId`, `/memos/$memoId/history`。`NewDocumentFeed` の DOM テストが辿るリンク（`/topics/$topicId`）はこの中にあるが、ハーネスが `href` を全数チェックするので、`TopicNotFound` / `DocumentEditorBoard` が別の `to` を持っていた場合はスタブの追加が要る。
- **`spec/inventory/` は 4 ファイルに跨る**（domain / adapter / usecase / test）。1 つ落とすと台帳が実装とずれる。

## テスト方針

- **DOM（`pnpm test:unit --project dom`）**
  - `documentFeed.dom.test.tsx` — モックを `getTopic` から `getTopicName` に差し替え、(i) トピック名が `getByRole("link", { name: <トピック名> })` で取れて `href` が `/topics/$topicId` になる、(ii) `getTopicName` が `NotFoundError` を投げたとき同じリンクのラベルが「所属トピック」になり同じ `href` を持ち、**ドキュメントのタイトル / 本文が描かれたまま**である（= not-found 画面に化けていない）、の 2 ケースを追加する。**トピック名はリンクであって見出しではない** — `DocumentBoard` で `heading` ロールを持つのはドキュメントタイトルの `<h3>` の方なので、`getByRole("heading", ...)` で書くと赤くなる（既存ケースが `getByRole("heading", { name: TITLE })` をタイトルに使っている）。「両側を assert する」「不在の assertion は present 側から同じ文字列を取る」という DOM 節の規律に従う
  - `newDocumentFeed.dom.test.tsx`（新規） — (i) トピックがあるとき編集フォームが描かれ（`getByRole("button", { name: "保存" })`）、戻りリンク（`DocumentEditorBoard` の `<p>` 内の `Link`。`getByRole("link", { name: <トピック名> })`、`href` は `/topics/$topicId`）にトピック名が出る、(ii) `getTopicName` が `NotFoundError` を投げたとき `TopicNotFound`（「トピックが見つかりませんでした」＋ `href="/topics"` の「トピック一覧へ戻る」）が描かれ、**フォームが無い**（present 側と同じ文字列を `queryByRole("button", { name: "保存" })` で取って null を見る）、の 2 ケース。**「フォームが無い」を `queryByRole("form")` で書かない** — `DocumentEditorBoard` の `<form action={submit} aria-busy={saving}>` は accessible name を持たず `form` ロールとして公開されないので、present 側でも常に null が返り分岐の片側が空振りする。これは上の「不在の assertion は present 側から同じ文字列を取る」規律そのものの適用である
- **Integration（`pnpm test:integration`）**
  - `getTopicName.integration.test.ts`（新規、`packages/core/src/application/knowledge/__tests__/`） — active トピック → 名前が返る / archived トピック → 名前が返る / ゴミ箱内 → `NotFoundError` / 存在しない ID → `NotFoundError` / `topicId` が空文字 → `BusinessRuleError(InvalidTopicId)` / 他ユーザーの DO には行が無い（到達可能性）
  - `TopicRepository.listSummariesByIds` の store 契約 — **既存の `packages/core/src/adapters/cloudflare/stores/__tests__/topicRepository.integration.test.ts` に `describe("TopicRepository.listSummariesByIds")` を足す**（store の契約テストはこのディレクトリに集約されている。`cloudflare/__tests__/` に同名ファイルを新設すると同じポートのスイートが 2 ディレクトリに割れ、どちらも走るのでテストは赤くならない）。ケースは 複数 ID を 1 回で引く / 不在 ID は結果に含めない / ゴミ箱内の ID は結果に含めない / 空配列を渡すと空配列が返る（クエリを撃たない。この振る舞いを与えるのは `bindChunks` の「空入力はチャンクを 1 つも生まない」契約であって実装側の早期 return ではない — adr.md ADR-007）の 4 つ。「他ユーザーの ID」は DO の中に他ユーザーの行が原理的に存在しないため「不在 ID」と同一のケースにしかならないので、store 契約には置かない（到達可能性による構造的保証。`spec/domains/index.md`「テナント分離」）
- **既存テストの無変更 green**
  - `getDocument.integration.test.ts` / `getTopic.integration.test.ts` は差分ゼロで通る（AC-5 / AC-6 の裏付け）
  - `publicSurface.test.ts` に `getTopicName` の行を足し、`actor` を持たないことを型で押さえる（**このテストの射程はそこまで**で、「AI 向け presentation から配線されない」ことは押さえられない — AC-16）
- **型が押さえるぶん**
  - `LiveTopicSummary` に `Versioned<>` が付かないので、射影で読んだ行を `save(topic: Topic, expectedVersion: ExpectedVersion<Topic>)` に渡すと型エラーになる（AC-1）。**逆向きは押さえられない** — `Versioned<T>` は `T` に制約の無い素の型エイリアスなので、「射影型に `Versioned<>` を付ける」書き方自体は型検査を通ってしまう。それを止めるのはレビューと規約であって型ではない
  - `fakeKnowledgeGateway` が全域実装なので、gateway にメソッドを足すと配線漏れが型エラーになる

## 未解決事項

**なし。** 3 周の計画レビュー（各周 2 視点）で挙がった指摘は全件取り込んだ。見送りはゼロで、実装フェーズに持ち越す判断も残っていない。

なお「未解決」ではないが、**本 Issue のスコープ外として意図的に据え置いたもの**は上の「スコープ > 含まれないもの」に全て列挙してある（`spec/index.md` の「976ケース」のずれ、`docs/test.md` の fake roster、`#114` の他項目など）。いずれも本 Issue が作った乖離ではない。

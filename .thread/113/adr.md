# ADR — Issue #113: 所属トピック名だけのために getTopic を読んでいる（P-08 / P-09）

## ADR-001: 解は (b) — トピック名だけを解決するユースケース `getTopicName` を新設する

### Context

Issue が挙げた候補は 2 つ。

- **(a)** `getDocument` の出力 DTO に `topicName` を足す
- **(b)** トピック名だけを解決するユースケースを新設する

調査で決定的だったのは、**P-09（`NewDocumentFeed`）にはドキュメントが存在しない**ことである。ルートは `/topics/:topicId/documents/new` で、画面は URL のトピック ID だけを持ち、作成対象のドキュメントはまだ書かれていない。`getDocument` は呼びようがないので、**(a) は P-09 を1ミリも解かない**。Issue は P-08 と P-09 の両方を対象に挙げているので、(a) 単独は要件を満たさない。

(a) を採ったうえで P-09 だけ (b) で解く折衷も検討した。これは「出力 DTO の変更」と「新ユースケース」の両方を同時に入れることになり、変更面が最大になる。

さらに (a) には固有の問題が 3 つある。

1. **`getDocument` は AI 公開面である**（`spec/usecases/knowledge.md` の公開面表: 両方 / MCP `get`）。`topicName` を出力に足すと AI にも渡る。`spec/usecases/search.md` は同じ「所属トピック名」について「AI 向け presentation の出力は従来どおり `topicId` のみで `topicName` は露出しない」と明示的に決めており、getDocument だけ逆向きに倒すのは整合しない。presentation で剥がす手はあるが、それは「出力 DTO に足したものを出力しない」という自己矛盾した契約になる。
2. **集約をまたぐ読みが Document 集約の取得に混入する。** 現在の `getDocument` は `documentRepository.findById` 1 読みで、`readDocument` は `knowledgeReads.ts` で 5 行の純関数である。`topicName` を足すと Topic 集約の読みが常に付いてくる — AI の `get` 呼び出しでも、描かない相手に対しても。
3. **P-08 の逐次性は (a) でも完全には消えない。** `DocumentFeed` は `listDocumentSourceMemos` も呼んでおり、往復数は 2 → 1 ではなく 2 → 1 ラウンド（`Promise.all` 2 本）になるだけ。得られるのは 1 ラウンドぶんで、失うのは上の 1〜2 である。

### Decision

**(b) を採る。人間 UI 専用（★）のユースケース `getTopicName` を新設し、P-08 / P-09 の両方をそれに載せ替える。`getDocument` の出力 DTO は変更しない。**

- 入力 `GetTopicNameInput { userId: string; topicId: string }`
- 出力 `GetTopicNameOutput { topicId: string; name: string }`
- トピックが不在・ゴミ箱内・他ユーザー所有なら `NotFoundError`（`getTopic` / `findById` と同じ 1 つの答え）
- 公開面は **人間 UI ★**。AI 公開は 8 ユースケース固定で requirements 4.5 の 7 動詞と 1:1 に対応しており、9 本目を足すとその対応が壊れる

**★ の理由は「面の本数」であって「情報の秘匿」ではない。** `spec/usecases/knowledge.md`「共通事項」の ★ は「AI トークンのスコープに存在しない」という定義で、`getTopic` が ★ なのは trashed を含む読みを AI に見せないという**能力**の話である。`getTopicName` が返すのはトピック名だけで、AI は既に `list_topics`（AI 公開）で全トピックの名前を取れるので、隠している情報は 1 つもない。この区別を spec に書かないと、後から読む人が「トピック名は AI に見せてはいけない情報だ」と誤読し、`spec/usecases/search.md` の `topicName` 非露出（あれは「AI の出力に要約・言い換えを混ぜない」文脈の決定）と結び付けて別の結論を導きうる。

**★ を担保するのは型でもテストでもない。** `publicSurface.test.ts` が押さえられるのは `"actor" extends keyof T` が偽であること（型のみ）で、同ファイルの JSDoc が「配線が排除の根拠であり、リポジトリにまだ AI surface が無いので assert するものは無い」と限界を明言している。したがって「AI 向け presentation から配線されない」ことを持つのは、AI surface が 1 つも存在しないことと、公開面表の ★ と、レビューである（plan.md AC-4 / AC-16 がこの 2 段に対応する）。この限界は `## getTopicName ★` の節にも 1 文で置く。

読みの実体は下位で `TopicRepository.listSummariesByIds`（ADR-002）1 本になる。P-08 は `getDocument` → `getTopicName` の 2 ラウンドのままだが、2 本目が読むのは 1 行 3 列になる。

### Consequences

- 良い点: P-08 / P-09 の両方が同じ 1 本で解決し、画面が描くものと読むものが一致する
- 良い点: `getDocument` の契約（AI 公開面を含む）が動かない。P-07 との整合も自動的に取れる（ADR-003）
- 良い点: 「トピック名だけを解決する軽い読み取り」は `.thread/5/adr.md` ADR-005 が「追随」として残した宿題そのもので、これで閉じる
- トレードオフ: P-08 は往復が 2 ラウンドのまま（`topicId` がドキュメントの読み結果から出るので、原理的に直列である）。(a) ならここが 1 ラウンドになった
- トレードオフ: ユースケース 1 本ぶんの面が増える（ポート → アダプター → RPC 入口 → ゲートウェイ → ユースケース → spec / inventory / testcases）
- 追随: `DocumentFeed` の残存する限界は「2 ラウンド目が残る」ことだけになるので、Limit JSDoc をその内容に書き換える（ADR-004）

---

## ADR-002: `TopicRepository.listByIds` は射影の形に直して**実装する**（宣言ごと削らない）

### Context

`spec/domains/knowledge.md:418` の `listByIds(ids: readonly TopicId[]): readonly Versioned<Topic>[]` は、#98 が `spec/domains/index.md` に置いた読み取り射影の規約の 4 点目（射影は `Versioned<>` を持たない）に反する。実装コードには存在せず、`packages/core/src/domain/knowledge/ports/topicRepository.ts` の JSDoc が `Limit:` として「所有スライスと一緒に来る」と宣言している。

Issue はこれを「(a) を採って `listByIds` が不要になる場合でも決着させること」と指定している。決着の候補は次の 3 つ。

1. **宣言ごと削る** — spec の唯一の呼び出し元は search ユースケース（未実装）なので、search スライスが自分で決めればよいという整理
2. **射影の形に spec だけ直し、実装は search スライスに委ねる**
3. **射影の形に直したうえで、本 Issue で実装する**

本 Issue は (b) を採ったので（ADR-001）、「ID からトピック名を引く読み」の呼び出し元が今ここに 1 つ生まれる。`findById` を流用する手もあるが、それは `description`（最大 500 文字）と OCC トークンを一緒に読むことで、規約 4 点目が型で塞ごうとしている「読んだ行をうっかり `save` に渡す」経路をわざわざ開けることになる。

### Decision

**(3) を採る。`listSummariesByIds(ids: readonly TopicId[]): readonly LiveTopicSummary[]` として spec を書き直し、本 Issue で実装する。**

規約の 5 点から機械的に導いた形は次のとおり。

- **型名**（規約 3）: `LiveTopic` にライフサイクルの直和の接頭辞があるので `LiveTopicSummary`。`ActiveDocument` → `ActiveDocumentSummary` と同じ導き方
- **メソッド名**（規約 3）: `listByIds` は置き換える名詞を持たないので、動詞 `list` の直後に `Summaries` を挿入して `listSummariesByIds`
- **置き場所**（規約 2）: `packages/core/src/domain/knowledge/ports/topicRepository.ts`
- **`Versioned<>` を持たない**（規約 4）
- **列**（規約 1・5）: `Pick<LiveTopic, "id" | "name" | "status">`
  - `name` — この射影を使う読み全体（search のトピック名解決 / `getTopicName`）が描く唯一の列
  - `id` — ID 群を引数に取る読みで欠落 ID がありうるため、呼び出し元が行を突き合わせるのに要る（規約 5 が `DocumentSummary.id` について明示している理由と同じ）
  - `status` — 直和の判別列。誰も描かないが、落とすと将来 `TopicSummary`（trashed を含む広い側）が構造的にここへ代入できてしまう（規約 5、および `ActiveDocumentSummary.status` の JSDoc と同じ理由）
  - `description` は落とす。これがこの射影の実利である

**返すのは Live（active / archived）のみとし、名前に `IncludingTrashed` を付けない。** このリポジトリでは Live が無標の既定で（`findById` は Live のみ、`listByUser` は `LiveTopic[]` を無標で返す）、ゴミ箱込みの読みだけが `IncludingTrashed` を名乗る。spec の元の記述「存在しない（ハードデリート済み）ID は結果に含めない」は、ここでは「ハードデリート済みもゴミ箱内も結果に含めない」に狭まる。`getTopicName` はゴミ箱内を `NotFoundError` にしたいので、むしろこの形が要る。

**search 側でこの狭まりが害にならない根拠は「search はゴミ箱内をヒットさせない」ではない。** それはヒットする側（ドキュメント）の話であって、その**所属トピック**が Live であることまでは言っていない。実際に効いているのは、**active なドキュメントの所属トピックは必ず Live である**という不変のほうである。

- `trashTopic` はその時点で active な配下ドキュメントを `TopicTrashService.trashTopicSet` でセット削除する（`spec/usecases/knowledge.md` の `trashTopic` / 不変条件 7）ので、トピックがゴミ箱に入った瞬間に配下の active は残らない
- `createDocument` は作成先トピックを `findById`（Live のみ）で確定する
- `restoreDocument` の 3 分岐はいずれも復元先を Live に揃える（`spec/usecases/trash.md`）— `restoreAlone` / `selectDestination` の `kind: "existing"` は `findById`（Live のみ、null は現況再判定 / `NotFoundError`）、`restoreWithTopic` はトピックごとセット復元、`kind: "new"` は新規作成トピック

search がヒットさせるのは active なドキュメントなので、`listSummariesByIds` が Live に狭まっても `spec/usecases/search.md` の出力 DTO が宣言する `topicName: string`（**非 null**）が欠けることはない。この根拠を `spec/usecases/search.md` に 1 文で置かないと、search スライスの実装者が「解決できなかった `topicId` の `topicName` をどうするか」を再検討するところから始めることになる。

**`DocumentFeed` の総称ラベルのフォールバックが残るのは、この不変と矛盾しない。** あちらが守っているのは「モデル上ありうる状態」ではなく「行が壊れていても画面が壊れない」ことであり、押さえているのは leaf の描画分岐（ADR-004）である。search の `topicName` 非 null は不変が保証するもので、レイヤーも根拠も別である。

### Consequences

- 良い点: spec 上の矛盾が「宣言を直した」ではなく「規約どおりの実装が存在する」形で消える。ポート JSDoc の `Limit:` リストが 1 項目短くなる
- 良い点: `getTopicName` が読む列が、画面が描くものと一致する
- **限界: 規約 4 点目（射影は `Versioned<>` を持たない）を型は片側しか押さえない。** `Versioned<T>` は `{ entity: T; expectedVersion: ExpectedVersion<T> }` という `T` に制約の無い素の型エイリアスなので、`listSummariesByIds(...): readonly Versioned<LiveTopicSummary>[]` と宣言してもアダプターは既存の `as` キャストでトークンを鋳造でき、型検査は通ってしまう。型が実際に押さえるのは逆向きの「射影で読んだ値は `save(topic: Topic, expectedVersion: ExpectedVersion<Topic>)` に渡せない」ことだけであり、宣言をこの形に保つのはレビューと規約の仕事である（plan.md AC-1 の観測方法はこの区別どおりに書いてある）
- トレードオフ: 呼び出し元が 1 件しか無い段階で複数形の読みを実装することになる（`getTopicName` は 1 要素の配列を渡す）。単数形の読みを別に足すのは読み口の増殖なので採らない
- トレードオフ: Live 限定にしたことで、spec の元の文言（trashed の扱いに沈黙していた）より契約が狭くなる。`spec/usecases/search.md` 手順 4 には、狭まっても `topicName` が欠けない根拠（active なドキュメントの所属トピックは必ず Live）を 1 文で添える
- 追随: search スライスが来たときは、この 1 本をそのまま使う（実装を書き足す必要がない）

---

## ADR-003: P-07 との整合は「`getTopic` を変えない」で取る

### Context

Issue は「P-07（`getTopic` 本来の呼び出し元）との整合も同時に決めること」と指定している。`getTopic` の返り値を軽くする / 分割する余地があるかを確認する必要があった。

調査の結果、`getTopic` の出力（`topic` / `documents` / `relatedMemos`）を**全部描いている呼び出し元は `TopicDetailFeed`（P-07）だけ**であり、そこでは 3 つとも実際に `TopicDetailBoard` に渡って描かれている。P-08 / P-09 が抜けたあとの `getTopic` の呼び出し元は P-07 のみになる。

### Decision

**`getTopic` の入出力・処理フロー・spec 記述を一切変更しない。**

P-08 / P-09 が抜けることで、`getTopic` は「その全出力を描く画面が 1 つだけある読み」になる。これは spec の記述（トピック詳細 = 配下ドキュメント一覧 + 関連メモ）そのままの姿であり、整合を取るために動かすものが無い。「重い読みを 2 つの軽い読みが誤用していた」という状態が解消される、というのがこの Issue における P-07 との整合の内容である。

### Consequences

- 良い点: P-07 に一切の差分が出ない。`TopicDetailFeed` と `getTopic.integration.test.ts` は無変更
- 良い点: `getTopic` の JSDoc が言う「Human UI only」の根拠（AI 向け presentation が配線しない）が、呼び出し元が 1 つに絞られたことでよりレビューしやすくなる
- トレードオフ: なし

---

## ADR-004: `loadTopicName` の `isNotFoundError` catch は残し、DOM テストを添える

### Context

Issue のコメントが指摘するとおり、`DocumentFeed` の `loadTopicName` にある `isNotFoundError` catch はどのテストにも守られていない（変異注入で実測済み）。潰すと `NotFoundError` が leaf 本体の外側 catch に捕まり、`loaded === null` 経由でページ全体が「ドキュメントが見つかりませんでした」に化ける。コメントは「(a) を採れば `loadTopicName` ごと消えるので追加テスト不要、残すなら `docs/test.md` の DOM 節の Norm に従って DOM テストを添えること」と条件を分けている。

本 Issue は (b) を採ったので `loadTopicName` は残る（呼ぶユースケースが `getTopic` → `getTopicName` に変わるだけ）。

catch そのものを別の形に置き換える案も検討した。`getTopicName` が `NotFoundError` を投げず「見つからなければ結果に含めない」複数形の契約にすれば、UI 側は catch ではなく値の分岐になり、テストが素直になる。ただしそれは `spec/usecases/knowledge.md`「共通事項」の「`findById` 系の `null` を `NotFoundError` に変換するのはユースケースの責務」に逆らう形で、しかも P-09 側は不在をそのまま「見つからない」表示にしたいので、結局どちらかの呼び出し元が変換を持つことになる。

**変換が実際に起きる場所は spec の文言とずれている。** spec は「ユースケースの責務」と書くが、実装は `packages/core/src/adapters/cloudflare/knowledgeReads.ts` の `readTopicDetail` が DO の中で `throw topicNotFound()` しており（`readDocument` も同型）、`getTopic.ts` / `getDocument.ts` は変換を一切持たない。本 Issue の `readTopicName` も同じ場所で投げるので、**実装としては既存に揃っている**。この乖離は本 Issue が作ったものではないので、ここで直す対象ではない — ただし `getTopicName.ts` の JSDoc を読んだ人が「変換はこのファイルにある」と誤解しないよう、投げるのは DO 内であることを 1 文で書く（steps.md ステップ 6）。

**`NewDocumentFeed` に DOM テストを添える根拠は Issue コメントではない。** コメントが条件付きで要求しているのは `DocumentFeed` の `loadTopicName` の catch だけで、`NewDocumentFeed` には触れていない。#114 の未カバー分岐の列挙（ルート loader / `DocumentFeed` / `TimelineBoard` / `TopicDetailBoard` / `HistoryBoard`）にも入っていない。根拠は `docs/test.md` の DOM 節の Norm 単独である — ステップ 8 がこの分岐の駆動元（`getTopic` → `getTopicName`）を差し替える以上、「描画分岐を追加・変更したら DOM テストを添える」が掛かる。

### Decision

**`getTopicName` は不在を `NotFoundError` にする（既存のユースケース規約どおり）。`DocumentFeed` は `isNotFoundError` catch を残し、そのフォールバック描画に DOM テストを添える。**

添えるのは 2 ケースで、`docs/test.md` の DOM 節が要求する「分岐の両側」を満たす。

- トピック名が解決できたとき: **リンク**がその名前をラベルにして `/topics/$topicId` へ向かう
- `getTopicName` が `NotFoundError` を投げたとき: 同じリンクのラベルが総称ラベル「所属トピック」になって同じ URL へ向かい、**ドキュメントのタイトルと本文が描かれたままである**（= 「ドキュメントが見つかりませんでした」に化けていない）

**トピック名は見出しではない。** `DocumentBoard` はトピック名を `<p>` の中の `Link` として描いており、`heading` ロールを持つのはドキュメントタイトルの `<h3>` の方である（既存の `documentFeed.dom.test.tsx` が `getByRole("heading", { name: TITLE })` をタイトルに使っている）。DOM 節の「アクセシビリティ優先のクエリ + `closest("a")` / `getAttribute("href")`」に従うと、ここは `getByRole("link", { name: … })` になる。`DocumentEditorBoard` の戻りリンクも同じ形（`<p>` 内の `Link`）である。

2 つ目の後半が、Issue のコメントが「変異注入で潰れる」と言った当の主張を押さえる assertion である。

**`NewDocumentFeed` にも同じ理由で DOM テストを新設する。** こちらは catch を残すのではなく、catch が捕まえる相手（`getTopic` → `getTopicName`）を差し替える変更であり、差し替え先が `NotFoundError` を投げなくなれば「トピック不在なのに編集フォームが出る」という無言の退行になる。分岐の両側（`TopicNotFound` / `DocumentEditorBoard`）を押さえる。#114 が持つのは未カバー分岐の一般的な追跡であって、本 Issue が触った分岐はここで決着させる。

DOM テストファイルを 1 本増やすので、`docs/test.md` の DOM 節 Limits にある「実際にカバーされている分岐はここに挙げた 4 ファイルが覆うぶんだけ」という自己申告を同じ変更で更新する。

### Consequences

- 良い点: `.thread/5/adr.md` ADR-005 が JSDoc にだけ書いていた「トピックが消えていても画面が壊れない」が、初めてテストで守られる
- 良い点: `NewDocumentFeed` の描画分岐が初めてテストに載る
- **追随: #114 の該当項目は第 3 の結末になるので、完了後に #114 へその旨のコメントを 1 本残す。** #114 は当該項目に「#113 の解によってはこの分岐ごと消える。#113 を先に見ること」と条件付きで書いており（二重管理を避けるため #114 側は本 Issue を参照するだけにしてある）、想定していたのは「消える」か「未カバーのまま残る」かの 2 つだった。本 Issue は (b) を採ったので分岐は残り、DOM テストで覆われる。何も書かないと次に #114 を開く人が plan / PR を読み直すところからやり直すことになる。記録先は issue tracker であって `docs/` ではない（CLAUDE.md）。#114 の本文を書き換えるステップは設けず、plan.md「スコープ > 実装のあとに行うこと」に 1 項目として置く
- トレードオフ: catch は残るので「エラーを握り潰す分岐」自体は消えない。消すには ADR-004 Context の複数形契約に倒す必要があり、それはユースケース規約の変更になる
- 限界: DOM テストが押さえるのは「この分岐が何を描くか」だけで、`getTopicName` が本当に `NotFoundError` を投げるかは integration テストの側が持つ

---

## ADR-005: JSDoc に書き込む #113 は「残った限界」への参照にする

### Context

Issue は「`DocumentFeed` / `NewDocumentFeed` の Limit JSDoc に、この Issue 番号（#113）を書き込む」と指定している。これは #98 の ADR-004 が「JSDoc の更新はフォローアップ Issue 側の作業に含める」として本 Issue に送った宿題である。

ただし本 Issue はその限界そのものを解消する。解消済みの限界に Issue 番号を書き足すのは、CLAUDE.md の「A gap where the code has not caught up with a documented rule is closed, or tracked on the issue tracker — never recorded in the docs」に反する（閉じた穴をドキュメントに残すことになる）。

調査で分かった事実がもう 1 つある。**`NewDocumentFeed` には `Limit` とラベルされた JSDoc ブロックが存在しない**（Issue 本文の記述は、該当する説明ブロック「The topic is read for one reason: to prove it is there.」を指している）。

### Decision

**「Limit JSDoc に #113 を書き込む」を「#113 で何がどう決着したかを、その JSDoc が今も真であるように書き直す」と解する。**

- `DocumentFeed` — 現在の Limit 本文（「トピック名がトピック詳細 1 本ぶんの読みを要する」）は偽になるので削除する。残る限界は「`topicId` がドキュメントの読み結果から出るため、トピック名の解決は 2 ラウンド目として直列に残る」ことなので、これを新しい Limit として書き、決定の出どころとして #113 を挙げる
- `NewDocumentFeed` — Limit は残らない（読むものと描くものが一致する）。既存の説明ブロックから `getTopic` を前提にした含意を外し、「実在確認と名前がひとつの名前解決の読みになったこと」を #113 参照つきで書く

どちらも「まだ閉じていない穴」を書くのではなく、「なぜこの読み方なのか」を書く。

### Consequences

- 良い点: JSDoc が実装と一致したまま、#113 の決定に辿れる
- 良い点: 閉じた限界がドキュメントに残らない
- トレードオフ: Issue 本文の字面（「Limit JSDoc に Issue 番号を書き込む」）とは一致するが、`NewDocumentFeed` については `Limit` ラベルを新設しない点で解釈が入っている

---

## ADR-006: 射影の再水和の失敗形は 2 段に分ける（`RehydrationError` 経由と直接 `SystemError` を畳まない）

### Context

`toLiveTopicSummary` は `Topic.reconstruct` を通らない（`description` を読んでいないので通せない）ので、読んだ列を自分で値オブジェクトに通す。その失敗をどう翻訳するかを決める必要がある。素直に書くと「値オブジェクト構築の失敗も、`status` が Live でないことも、まとめて `SystemError(DataIntegrityError)`」の 1 段になる。

手本である `documentRepository.ts` は 2 段に書き分けている。

1. 未知の `status` と値オブジェクト構築の失敗は `try { … } catch { throw new RehydrationError(...) }` に包み、`mapDbError` が `SystemError(DataIntegrityError)`（「保存済みの行が不変条件に違反している」旨）へ翻訳する（`toDocumentSummary`）
2. 「active 限定の読みが trashed を返した」という直和の破れだけは、`toActiveDocumentSummary` が `SystemError(DataIntegrityError)` を直接投げる（「An active read returned a document that is in the trash」）

この 2 段は偶然ではない。`spec/domains/index.md`「再水和の再検証」は、値オブジェクトの不変条件を締める変更の前提が破れたことの **signal は 1 つだけ**であり、それは「アダプターが `RehydrationError` に付けるメッセージ」がその列を読む経路から出ることだ、と書いている。1 段に畳むと、`TopicName` の不変条件を将来締めたときにその signal が出る経路が 1 本減る。

### Decision

**`documentRepository.ts` の 2 段をそのまま写す。** `TopicId.create` / `TopicName.create` の失敗と未知の `status` は `RehydrationError` に包んで `mapDbError` に翻訳させ、LIVE 述語を通ったのに `status` が `"trashed"` だったケースだけ `SystemError(DataIntegrityError)` を直接投げる。

区別の根拠は「どちらの前提が破れたか」である。前者は行そのものが不変条件に違反していて（signal を出すべき相手）、後者は行は正しいのに `WHERE` 述語と返り値型の対応が壊れている（コードの側の破れ）。

**手本の限界の JSDoc も一緒に写す。** `toDocumentSummary` は失敗形とセットで「**Limit: only the columns read are checked.**」を宣言しており、再検証されない列（`version` など）と、`ownerId()` が行う `_meta.self_locator` の存在確認がこの経路から落ちることを名指しし、それらが `findById` / `findByIdIncludingTrashed` に残ることまで書いている。トピック側では `description` / `version` / `created_at` / `updated_at` / trash 列がこの経路で再検証されなくなり、残る検証経路は `findById` / `listByUser` である。P-09 は**この読み 1 本だけ**の画面になるので、限界を書く動機はドキュメント側より強い（CLAUDE.md「保証には限界を並記する」）。

### Consequences

- 良い点: `TopicName` の不変条件を締めるときの signal 経路が、トピック側の射影読みにも通る
- 良い点: 失敗メッセージが 2 種類に分かれるので、どちらの前提が破れたかが運用者に読める
- 良い点: 限界の JSDoc が付くので、「射影読みで読めたから行は健全」と読み違える余地が残らない
- トレードオフ: 1 段で書くより冗長になる。トピック側には `DocumentSummary`（trashed 込み）に相当する広い射影型が無いので、`documentRepository.ts` のように関数を 2 つに割る必要はなく、`toLiveTopicSummary` 1 本の中で `try / catch` の内と外に分けて済む

---

## ADR-007: 射影読みの空配列は `bindChunks` の契約に委ね、明示ガードを置かない

### Context

`listSummariesByIds([])` が空配列を返す（= クエリを 1 本も撃たない）ことは plan.md の契約テストが押さえる。実装側でこれをどう与えるかに 2 つの書き方がある — 関数の頭で `if (ids.length === 0) return []` と早期 return するか、`bindChunks` の返り値をそのまま `for` で回して自然にループが 0 周になるのに任せるか。

`stores/bindChunks.ts` の JSDoc は「An empty input yields no chunks at all, which is how a caller skips the query entirely.」と宣言しており、**空入力の扱いは `bindChunks` 側の契約として明示されている**。`documentRepository.ts` の一括読み（`listActiveSummariesByTopics` / `listSourceLinksByDocuments` / `listSummariesByIdsIncludingTrashed` など）はいずれも明示の空ガードを持たず、この契約に乗っている。

### Decision

**明示ガードを置かない。`bindChunks(ids)` をそのまま回す。**

早期 return を足すと、`bindChunks` が自分の JSDoc で引き受けている責務を呼び出し元が二重に持つことになり、既存の一括読み 3 本の書き方からも外れる。契約テスト（「空配列を渡すと空配列が返る」）はそのまま置く — 押さえたいのは振る舞いであって、どちらが与えているかではない。

### Consequences

- 良い点: トピック側の一括読みがドキュメント側と同じ形で読める
- 良い点: 空入力の扱いの記述が `bindChunks` の 1 箇所に留まる
- 限界: 契約テストが赤くなったとき、原因が `listSummariesByIds` にあるのか `bindChunks` にあるのかはテスト名からは分からない。`bindChunks` 側の振る舞いを変えれば全一括読みが同時に動くので、そのときは 1 箇所を見ればよい

---

## ADR-008: `newDocumentFeed.dom.test.tsx` は `DocumentEditorBoard/action` をモックしない

### Context

新設する DOM テストは `NewDocumentFeed` を通して `DocumentEditorBoard` を描画する。あちらは `"use client"` の島で、`useServerFn(createDocumentFn)` / `useServerFn(searchSourceMemosFn)` を通じて `./action` の `createServerFn` 由来の値を 2 つ受け取る。`./action` は `errorResponseMiddleware` / `validateInput` / `loadServerDeps` を静的 import しており、jsdom の中で読み込むこと自体が失敗しうる、という予想があった。

そこで最初は `vi.mock("@/components/documentEdit/DocumentEditorBoard/action", …)` で 2 本の server function をスタブして書いた。

### Decision

**モックを置かない。** 実測したところ、モックを外しても 2 ケースとも green である。`createServerFn` はモジュール読み込み時に呼び出し可能な値を組み立てるだけで、`useServerFn` はそれをラップするだけであり、実際に transport が使われるのはフォームが submit されたときだけである。本テストの 2 ケースはどちらも submit しない（描かれるものを見るだけである）。

plan.md「テスト方針」DOM 節が要求しているのは「present 側と同じ文字列で不在を assert する」ことであって、依存の差し替え本数ではない。モックは少ないほど、テストが実物を通す範囲が広がる — `DocumentEditorBoard` の島がそのまま描画されるので、`<form>` の中身（保存ボタン・戻りリンク）は本物である。

### Consequences

- 良い点: 「トピックがあるとき編集フォームが描かれる」の assertion が、本物の `DocumentEditorBoard` の描画を見ている
- 良い点: 差し替えるのが `getContainer` / `requireUserId` / ユースケースモジュールの 3 つだけになり、`documentFeed.dom.test.tsx` の構成とそろう
- 限界: この判断が成り立つのは「submit しない」限りである。将来このファイルに保存を走らせるケースを足すときは、そこで初めて `./action` の差し替えが要る。テストファイルの JSDoc にその条件を書いてある

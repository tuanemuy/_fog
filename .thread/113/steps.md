# 実装手順 — Issue #113

## 設計

### ドメインモデルへの影響

エンティティ・値オブジェクト・不変条件に変更は無い。変わるのは `TopicRepository` の読み口 1 本だけである。

`packages/core/src/domain/knowledge/ports/topicRepository.ts` に、`documentRepository.ts` の `DocumentSummaryFields` / `ActiveDocumentSummary` と同じ形で射影型と読みを足す。

```ts
/** The fields a topic-name resolution draws. Neither the description nor the OCC token is among them. */
type TopicSummaryFields = "id" | "name" | "status";

/**
 * A summary of a topic outside the trash. `status` stays in the projection
 * so the `"active" | "archived"` union keeps discriminating it: drop it and
 * a summary that may be trashed becomes structurally assignable here.
 */
export type LiveTopicSummary = Pick<LiveTopic, TopicSummaryFields>;

// interface TopicRepository の中
listSummariesByIds(ids: readonly TopicId[]): readonly LiveTopicSummary[];
```

型名・メソッド名・置き場所・`Versioned<>` を持たないこと・列の選び方は、すべて `spec/domains/index.md`「読み取り射影（サマリ）」の 5 点から導いた（導出の内訳は adr.md ADR-002）。ポート JSDoc の `Limit:` の列挙から `listByIds` を落とす。

契約（JSDoc に書く内容）:

- ゴミ箱内・ハードデリート済み・要求していない ID は結果に含めない。欠落は呼び出し元が `id` で突き合わせる
- 並び順は契約に含めない（呼び出し元が要求した ID を持っているため。`listSummariesByIdsIncludingTrashed` と同じ整理で、`spec/domains/knowledge.md` の「射影読みの並び順は契約である」の限界の記述に合わせる）
- 空の `ids` は空配列（クエリを撃たない）
- `Versioned<>` を持たないので、ここで読んだ行は `save` に渡せない

### ユースケース / アプリケーションロジック

**新設: `getTopicName`（人間 UI ★）。** `packages/core/src/application/knowledge/getTopicName.ts`。

```ts
export type GetTopicNameInput = { userId: string; topicId: string };
export type GetTopicNameOutput = TopicNameView; // { topicId: string; name: string }
```

処理は他の読み取りユースケースと同じ 2 行 — `container.knowledgeGateway.readTopicName(input.userId, { topicId: input.topicId })` を呼び、`view.ts` の変換に通して返す。ドメインポートには触れない（container はリポジトリを持たない）。

エラー分岐:

| 条件 | エラー |
|---|---|
| `topicId` が空文字など `TopicId.create` を通らない | `BusinessRuleError(InvalidTopicId)`（DO 側の `TopicId.create` が投げ、envelope 経由で戻る） |
| トピックが不在・ゴミ箱内・他ユーザー所有 | `NotFoundError`（`topicNotFound()`。3 つを 1 つの答えに畳むのは `getTopic` と同じ） |

`actor` は取らない。AI 公開面には載せない。

**`getTopic` / `getDocument` は無変更。**

RPC 境界の型（`packages/core/src/application/knowledge/rpc.ts`）:

```ts
export type GetTopicNameRpcInput = Readonly<{ topicId: string }>;
/** A topic's display name, resolved on its own. No `Date`, so the view is the row. */
export type TopicNameRowView = Readonly<{ topicId: string; name: string }>;
```

ゲートウェイポート（`packages/core/src/application/knowledge/gateway.ts`）に 1 メソッド:

```ts
readTopicName(userId: string, input: GetTopicNameRpcInput): Promise<TopicNameRowView>;
```

DTO 射影（`packages/core/src/application/knowledge/view.ts`）に `TopicNameView` と `toTopicNameView` を足す。`Date` 化する列が無いので変換は素通しに近いが、他の読みと同じく「RPC の行ビュー → DTO」の 1 段を通す形を崩さない。

### アダプター / 永続化 / 外部連携

スキーマ変更・マイグレーションは無い。`topics` テーブルの既存 3 列を読むだけである。

1. **store**（`packages/core/src/adapters/cloudflare/stores/topicRepository.ts`）
   - `TopicSummaryRow = Readonly<{ id: string; name: string; status: string }>` と `TOPIC_SUMMARY_COLUMNS = "id, name, status"` を足す
   - `toLiveTopicSummary(row)` — **`Topic.reconstruct` を呼ばない**。読んだ列だけを `TopicId.create` / `TopicName.create` に通す。失敗形は `documentRepository.ts` の 2 段をそのまま写す（adr.md ADR-006）: (a) `TopicId.create` / `TopicName.create` の失敗と未知の `status` は `try / catch` で `RehydrationError` に包み、既存の `mapDbError` が `SystemError(DataIntegrityError)` に翻訳する（`toDocumentSummary` と同型）。(b) LIVE 述語を通ったのに `status` が `"trashed"` だったという直和の破れだけは、`SystemError(DataIntegrityError)` を直接投げる（`toActiveDocumentSummary` と同型）。この 2 段を 1 つに畳むと、`spec/domains/index.md`「再水和の再検証」が唯一の signal と呼んでいる「アダプターが `RehydrationError` に付けるメッセージ」の出る経路が 1 本減る
   - `toLiveTopicSummary` の JSDoc には、手本の `toDocumentSummary` が持つのと同じ形で **限界**を書く（adr.md ADR-006）: 「読んだ列しか検証しない」— `description` / `version` / `created_at` / `updated_at` / trash 列はこの経路で再検証されず、`ownerId()` が行う `_meta.self_locator` の存在確認もこの経路からは落ちる。残る検証経路は `findById` / `listByUser` である。P-09 はこの読み 1 本だけの画面になるので、限界を書く動機はドキュメント側より強い
   - `listSummariesByIds` — `bindChunks`（`stores/bindChunks.ts`）で ID を 100 件ごとに分割し、`SELECT ${TOPIC_SUMMARY_COLUMNS} FROM topics WHERE id IN (...) AND status IN ('active','archived')`。既存の `LIVE` 定数を使う。**空配列の明示ガード（早期 `return []`）は置かない** — `bindChunks` の JSDoc が「空入力はチャンクを 1 つも生まない、それが呼び出し元のクエリ省略の手段である」と宣言しており、`documentRepository.ts` の一括読み 3 本もいずれも明示ガードを持たないため（adr.md ADR-007）。ドライバ例外は既存の `mapDbError` を通す
2. **読み取り純関数**（`packages/core/src/adapters/cloudflare/knowledgeReads.ts`）
   - `KnowledgeReadContext.topicRepository` の `Pick` に `"listSummariesByIds"` を足す
   - `readTopicName(ctx, topicId): TopicNameRowView` — `listSummariesByIds([topicId])` の 1 読み。結果が空なら `throw topicNotFound()`。`transactionSync` の中で動くので同期関数
   - **モジュール JSDoc の読みの列挙を更新する。** 冒頭の「The reads the knowledge screens are composed of … : the topic list and one topic, one document and the memos behind it, …」は現在ちょうど 6 本の読みを数え上げており（`readTopicList` / `readTopicDetail` / `readDocument` / `readDocumentSourceMemos` / `readDocumentsReferencingMemo` / `readSourceDocumentsByMemo`）、7 本目を足すとこの列挙が不完全になる。「1 トピックの名前だけ」を同じ文に足す
   - **`readTopicName` 自身にも JSDoc を書く。** 手本は同じ「単一読み」の `readDocument` である — こちらは読み数 / ステートメント数を宣言していない（宣言しているのは複数読みの `readTopicList` / `readTopicDetail` / `readDocumentSourceMemos` / `readDocumentsReferencingMemo` / `readSourceDocumentsByMemo` の 5 本）ので、`readTopicName` にも数の宣言は要らない。書くのは `readDocument` と同じ「この読みが何を答え、何を答えないか」— `listSummariesByIds` を 1 要素の配列で呼ぶこと、結果が空なら `topicNotFound()` を投げること（ゴミ箱内・ハードデリート済み・他ユーザー所有が 1 つの答えに畳まれること）、`description` を読まないこと
3. **DO の RPC 入口**（`packages/core/src/adapters/cloudflare/userDataDurableObject.ts`）
   - `readTopicDetail` / `readDocument` と同一形で `readTopicName(input: GetTopicNameRpcInput): Promise<RpcEnvelope<TopicNameRowView>>` を足す。`TopicId.create(input.topicId)`（= 2 つ目の入力検証点）→ `this.runUnitOfWork((ctx) => readTopicName(ctx, topicId))`
   - **JSDoc は隣の 2 本の書きぶりを写さない。** `readTopicDetail` は「That read is why this entry is never wired to an AI surface.」、`readDocument` は「which is what keeps the AI surface's `get` from seeing it」と、**どちらも「この読みの内容ゆえに AI に配線しない / 配線してよい」**を宣言している。`readTopicName` にその理由は無い — ADR-001 が「★ は公開動詞の本数の話であって情報の秘匿ではなく、AI は `list_topics` で同じ名前を既に取れる」と決めたので、隣の形をコピーすると**偽の根拠が 1 つ増える**。書くのは「トピック名 1 個を Live 限定で解決する読みであること」と「不在・ゴミ箱内・他ユーザー所有が 1 つの `NotFoundError` に畳まれること」に留め、AI 配線の可否には触れない（★ の理由はユースケース側 JSDoc と公開面表が持つ。ステップ 6）
4. **ゲートウェイ実装**（`packages/core/src/adapters/cloudflare/knowledgeGateway.ts`）
   - `readTopicName: (userId, input) => callDurableObject(() => userDataStub(bindings, userId).readTopicName(input))` の 1 行
5. **フェイク**（`packages/core/src/application/__tests__/fakes/fakeKnowledgeGateway.ts`）
   - `readTopicName: async () => trip("knowledgeGateway.readTopicName")` を足す（全域実装を維持する）

DI（`packages/core/src/application/di/`）は変更しない。ユースケースは container に登録されず、`apps/web` が動的 import で結線する。

### UI / プレゼンテーション

ルートは無変更（`renderServerComponent` に渡す props が変わらない）。`DocumentBoard` / `DocumentEditorBoard` / `TopicNotFound` / `DocumentNotFound` も無変更（props の型も値も変わらない）。変えるのは leaf 2 つの読み口だけである。

- `apps/web/app/components/document/DocumentFeed/index.tsx`
  - `loadTopicName` の動的 import を `@repo/core/application/knowledge/getTopic` → `@repo/core/application/knowledge/getTopicName` に差し替え、`detail.topic.name` → `result.name` にする。`isNotFoundError` → `null` の catch は残す（adr.md ADR-004）
  - 外側の catch / `loaded === null` → `<DocumentNotFound />` の二層構造は崩さない
  - `topicName` を `Promise.all` に入れることはできない（`document.topicId` に依存するため）。逐次のまま
- `apps/web/app/components/documentEdit/NewDocumentFeed/index.tsx`
  - `loadTopic` を `loadTopicName` に差し替え、`detail.topic.name` → `result.name`。`isNotFoundError` → `null` → `<TopicNotFound />` の分岐はそのまま
- P-07（`apps/web/app/components/topicDetail/TopicDetailFeed/index.tsx`）は**触らない**

JSDoc は adr.md ADR-005 の方針で書き直す（解消済みの限界を残さず、残る限界と決定の出どころ #113 を書く）。**射程はブロック JSDoc だけでなく `loadTopicName` の catch 直上のインラインコメントも含む** — 「so the **heading** falls back to a nameless link.」の `heading` は `link` の誤りである（ステップ 13）。

### 既存ドキュメントへの影響

| ファイル | 変更 |
|---|---|
| `spec/domains/index.md` | 変更なし（規約は正） |
| `spec/domains/knowledge.md` | `TopicRepository` の `listByIds` 宣言を `LiveTopicSummary` + `listSummariesByIds` に置換（JSDoc も Live 限定・射影であることを書く）。射影型の定義を同じコードブロックに置く。**`Versioned<>` と並び順の 2 文は `TopicRepository` 節の箇条書き（`findById` は Live のみ / `recalculatePurgeAfter` … が並んでいる場所、`エラーケース: 共通のみ` の手前）に新設する** — (a)「射影読み（`listSummariesByIds`）は書き込みに接続しないので `Versioned<...>` を持たない（domains/index.md 4 点目）」、(b)「並び順は契約に含めない（呼び出し元が要求した ID を持っているため。`listSummariesByIdsIncludingTrashed` と同じ整理）」。**`DocumentRepository` 節の「射影読みの並び順は契約である」とその**限界**の文は、ドキュメント側の読みを数え上げた文なので跨がせず、触らない**。ユースケース（概要）に `getTopicName` ★ を追加 |
| `spec/usecases/knowledge.md` | 公開面の表に `getTopicName` を追加（公開面「人間 UI ★」、**対応列は `S-DT-04, S-DT-05`** — P-09 が S-DT-04/05、P-08 が S-DT-05/07/08 で、この読みが載るのはその 2 つ。`spec/pages/index.md` の画面一覧）。`## getTopicName ★` の節（概要 / 入力DTO / 出力DTO / 処理フロー / エラーケース）を `getDocument` の隣に追加。概要に 2 文を置く: (i)「AI には `list_topics` で同じ情報が既に届く。★ なのは公開動詞を増やさないためであって、トピック名を秘匿するためではない」（adr.md ADR-001）、(ii)「★ を担保するのは AI 向け presentation が配線しないことであり、`actor` を持たない入力型はそこまでを押さえない」（adr.md ADR-001 / plan.md AC-16） |
| `spec/usecases/search.md` | 手順 4 の `TopicRepository.listByIds(topicIds)` を `listSummariesByIds(topicIds)` に。返るのが Live のみの射影であることと、**それでも出力 DTO の `topicName: string`（非 null）が欠けない根拠**を 1 文で添える。根拠は「search はゴミ箱内をヒットさせない」**ではなく**（それはヒットする側の話で、所属トピックが Live であることまでは言っていない）、**active なドキュメントの所属トピックは必ず Live である**こと — `trashTopic` が配下 active をセット削除し（不変条件 7）、`createDocument` の作成先が `findById`（Live のみ）で確定し、`restoreDocument` の 3 分岐がいずれも復元先を Live に揃える（adr.md ADR-002 / `spec/usecases/trash.md`）。この 1 文が無いと search スライスの実装者が「解決できなかった `topicId` の `topicName` をどうするか」の再検討から始めることになる |
| `spec/testcases/knowledge/getTopicName.md` | 新規。plan.md「テスト方針」の integration ケースを表にする |
| `spec/testcases/search/search.md` | `TopicRepository.listByIds` の言及をメソッド名の更新 |
| `spec/manual-tests/document.md` | 「ユースケースエラーケース対応表」に `getTopicName` の行を 1 本足す。この表は knowledge の**全ユースケースを 1 本残らず並べた完全名簿**で、現に並んでいる 15 のユースケース名は `spec/usecases/knowledge.md` の公開面表 15 行と完全一致する（`listTopics` に `（固有エラーなし）` の行がわざわざ置かれているのが、固有エラーの有無ではなく全数を意図した表である証拠）。16 本目を足して行を足さないと、この名簿が「knowledge のユースケースはこれで全部」と嘘をつく。`getTopic` 行の隣に置き、4 列は「ユースケース = `getTopicName`」「エラーケース = トピックが不存在・ゴミ箱内（NotFoundError）」「対応TC = **対象外**」「備考 = 名前解決の呼び出し元は P-08 / P-09 で、UI から不正なトピックを指定できない。表示の確認は AC-8 の直 URL アクセスで行う」とする。**新規 TC を起こさないので `spec/manual-tests/index.md` の件数（document.md 41 / 合計 208）は動かない** — 新規 TC を起こす判断に倒す場合は、同じ変更でその 2 つの数字も更新すること |
| `spec/index.md` | 自称している「54ユースケース」を **55ユースケース**にする。**3 箇所ある** — Phase 3 の成果物欄（`spec/testcases/（54ユースケース + …）`）、`spec/usecases/` の説明（`6ドメイン・54ユースケース`）、`spec/testcases/` の説明（`54ユースケース + …`）。本 Issue は `UC-knowledge-016` と `spec/testcases/knowledge/getTopicName.md` を 1 本ずつ足すので 3 箇所とも 55 が正になる（実測: `spec/inventory/usecase.md` の `UC-*` 行がちょうど 54 = export 1 / identity 16 / knowledge 15 / memo 14 / search 1 / trash 7、`spec/testcases/` のユースケース単位ファイルも async / rotation / recovery を除いてちょうど 54）。**同じ行の「976ケース」は触らない** — 実測で `spec/inventory/test.md` の `TC-*` 行は 978 で既にずれており、本 Issue 由来ではない（plan.md「含まれないもの」に置いた） |
| `spec/inventory/domain.md` | `DOM-knowledge-036` を `TopicRepository.listSummariesByIds` に更新（射影・`Versioned<>` なし・Live のみ） |
| `spec/inventory/adapter.md` | `ADP-knowledge-008` を同様に更新（`description` を SELECT しない・`bindChunks` で分割） |
| `spec/inventory/usecase.md` | `getTopicName` の行を追加（既存の knowledge 系は `UC-knowledge-015` まで埋まっているので `UC-knowledge-016`）。`UC-search-001` の説明中の `listByIds` を更新 |
| `spec/inventory/test.md` | `TC-search-002` の参照メソッド名を更新。`getTopicName` のテストケース行を追加 |
| `docs/test.md` | DOM 節 Limits の「カバーされているのはここに挙げた 4 ファイルぶんだけ」の roster に `newDocumentFeed.dom.test.tsx` を足して 5 ファイルにする。同節の「"the document is not there" の被覆は `DocumentFeed` 自身の `isNotFoundError` catch **のみ**」の記述は、本 Issue の後 `DocumentFeed` に catch が 2 つ（外側 = ドキュメント不在 / 内側 = トピック名解決）残るので、どちらを指すかが曖昧にならないよう名指しに直す。さらに「トピックが見つからない」表示についても同じ書きぶりで 1 項目足す — `TopicNotFound` はドキュメント側と同型の二経路構造（`routes/_app/topics_.$topicId_.documents.new.tsx` の `isDisplayableTopicId` → feed なし → `TopicNotFound` / feed の `NotFoundError`）を持ち、新設する `newDocumentFeed.dom.test.tsx` が覆うのは後者だけである |
| `spec/pages/index.md` | 変更なし（画面の挙動は変わらない） |
| `spec/inventory/frontend.md` | 変更なし（PAGE-document-002 / PAGE-document-edit-001 の内容は変わらない） |

## 実装ステップ

依存方向の順（内側が先）に並べる。

### 1. `TopicRepository` に射影型と `listSummariesByIds` を宣言する

- **対象ファイル:** `packages/core/src/domain/knowledge/ports/topicRepository.ts`
- **変更内容:** `TopicSummaryFields` / `LiveTopicSummary` を `documentRepository.ts` と同じ形で定義し、`listSummariesByIds(ids: readonly TopicId[]): readonly LiveTopicSummary[]` を interface に足す。契約（欠落 ID は含めない / 並び順は契約外 / 空配列は空配列 / `Versioned<>` を持たないので `save` に渡せない）を JSDoc に書く。ポート JSDoc の `Limit:` 列挙から `listByIds` を削る
- **理由:** 依存の最内側。ここで型が決まらないとアダプターもユースケースも書けない。`Versioned<>` を持たない形にすることが Issue の「併せて直す」の実体

### 2. store に `listSummariesByIds` を実装する

- **対象ファイル:** `packages/core/src/adapters/cloudflare/stores/topicRepository.ts`
- **変更内容:** `TopicSummaryRow` / `TOPIC_SUMMARY_COLUMNS` / `toLiveTopicSummary` を足し、`bindChunks` を使って `WHERE id IN (...) AND status IN ('active','archived')` で引く。`toLiveTopicSummary` は読んだ列だけを値オブジェクトに通す（`Topic.reconstruct` は使わない）。失敗形は上の「設計 > アダプター」1. の 2 段どおり — VO 構築の失敗と未知の `status` は `RehydrationError` に包んで `mapDbError` に翻訳させ、LIVE 述語を通ったのに trashed だったケースだけ `SystemError(DataIntegrityError)` を直接投げる。ドライバ例外は既存の `mapDbError` を通す
- **理由:** ポートの唯一の実装。`description` を読まないことがこの Issue の読み取り削減の実体

### 3. RPC 境界の型を足す

- **対象ファイル:** `packages/core/src/application/knowledge/rpc.ts`
- **変更内容:** `GetTopicNameRpcInput` と `TopicNameRowView` を、`GetTopicRpcInput` / `DocumentRowView` の近くに足す
- **理由:** DO 境界を渡るのはプリミティブだけという契約。ゲートウェイと DO 入口の双方がこの型を参照する

### 4. DO 側の読み取り純関数と RPC 入口を足す

- **対象ファイル:** `packages/core/src/adapters/cloudflare/knowledgeReads.ts` / `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`
- **変更内容:** `KnowledgeReadContext.topicRepository` の `Pick` に `"listSummariesByIds"` を追加。`readTopicName(ctx, topicId)` を足す（1 読み。空なら `topicNotFound()`）。DO に `readTopicName` RPC を `readTopicDetail` と同一形で足す（`TopicId.create` → `runUnitOfWork`）。**その入口の JSDoc は隣の `readTopicDetail` / `readDocument` の書きぶりを写さない** — あの 2 本はどちらも「この読みの内容ゆえに AI に配線しない / 配線してよい」を宣言しているが、`readTopicName` にその理由は無い（ADR-001）ので、コピーすると偽の根拠が増える（上の「設計 > アダプター」3. のとおり）。**同じステップで `knowledgeReads.ts` のモジュール JSDoc の読みの列挙に「1 トピックの名前だけ」を足し、`readTopicName` 自身の JSDoc を `readDocument` と同じ形で書く**（上の「設計 > アダプター」2. のとおり。列挙は 6 本を数え上げているので、7 本目を足して放置すると不正確な記述が残る）。**同じステップで `packages/core/src/adapters/cloudflare/__tests__/knowledgeReads.test.ts` の部分フェイクに `listSummariesByIds` を足す**（`Pick` を広げた瞬間に型エラーになるため。ここで足すのは型を通すぶんだけで、`readTopicName` の 2 ケースはステップ 9）
- **理由:** `transactionSync` の中で動く読みと、その入口。`TopicId.create` が 2 つ目の入力検証点になる。フェイクの追随をステップ 5 と同じくステップ内に閉じることで、途中で止めても各ステップ単位で型が通る。JSDoc も同じステップに置くのは AC-12 (ii) が求める「列挙が実装と一致する」を、読みを足したその場で満たすため

### 5. ゲートウェイのポートと実装に 1 メソッド足す

- **対象ファイル:** `packages/core/src/application/knowledge/gateway.ts` / `packages/core/src/adapters/cloudflare/knowledgeGateway.ts` / `packages/core/src/application/__tests__/fakes/fakeKnowledgeGateway.ts`
- **変更内容:** ポートに `readTopicName`、Cloudflare 実装に `callDurableObject(...)` の 1 行、フェイクに `trip("knowledgeGateway.readTopicName")` を足す
- **理由:** ユースケースから DO へ入る唯一の口。フェイクは全域実装なので、ここで足さないと既存スイートが型エラーで赤くなる

### 6. ユースケース `getTopicName` を足す

- **対象ファイル:** `packages/core/src/application/knowledge/view.ts` / `packages/core/src/application/knowledge/getTopicName.ts`（新規）
- **変更内容:** `view.ts` に `TopicNameView` と `toTopicNameView`。`getTopicName.ts` に `GetTopicNameInput` / `GetTopicNameOutput` / `getTopicName({ container, input })`。JSDoc に「人間 UI 専用である根拠は AI 向け presentation が配線しないこと（`actor` を持たない入力型が押さえるのはそこまでではない）」「不在・ゴミ箱内・他ユーザー所有は 1 つの答え `NotFoundError`。**ただしそれを投げるのは DO 内の `readTopicName`（`knowledgeReads.ts`）で、このユースケースは素通しにする** — `getTopic` / `getDocument` と同じ形である」「この画面が描くのは名前だけなので、読むのも名前だけである」を書く
- **理由:** Issue の解 (b) の本体

### 7. `DocumentFeed`（P-08）を `getTopicName` に載せ替える

- **対象ファイル:** `apps/web/app/components/document/DocumentFeed/index.tsx`
- **変更内容:** `loadTopicName` の動的 import と戻り値の取り出しを差し替える。`isNotFoundError` → `null` の catch と、外側の catch / `loaded === null` の二層構造は維持
- **理由:** P-08 が配下ドキュメント一覧・関連メモの読み取り代を払うのをやめる

### 8. `NewDocumentFeed`（P-09）を `getTopicName` に載せ替える

- **対象ファイル:** `apps/web/app/components/documentEdit/NewDocumentFeed/index.tsx`
- **変更内容:** `loadTopic` を `loadTopicName` に差し替える。`isNotFoundError` → `null` → `<TopicNotFound />` の分岐はそのまま
- **理由:** P-09 は「実在確認 + 名前」しか要らない。`getTopicName` の `NotFoundError` がその実在確認そのものになる

### 9. バックエンドのテストを足す

- **対象ファイル:** `packages/core/src/application/knowledge/__tests__/getTopicName.integration.test.ts`（新規） / `packages/core/src/adapters/cloudflare/stores/__tests__/topicRepository.integration.test.ts`（**既存ファイル**。`TopicRepository.insert` / `findById` / `save` / `listByUser` のメソッド単位 `describe` が並んでいるので、その並びに `describe("TopicRepository.listSummariesByIds")` を足す。`cloudflare/__tests__/` に同名ファイルを新設しない — 同じポートの契約テストが 2 ディレクトリに割れ、どちらも `vitest.config.do.ts` の include 配下なので実行はされ、赤くならずに分裂だけが残る） / `packages/core/src/adapters/cloudflare/__tests__/knowledgeReads.test.ts` / `packages/core/src/application/knowledge/__tests__/publicSurface.test.ts`
- **変更内容:** plan.md「テスト方針」の integration ケースを実装する。`knowledgeReads.test.ts` は `readTopicName` の「見つかる / 空 → `topicNotFound()`」を押さえる（部分フェイクへの `listSummariesByIds` 追加はステップ 4 で済んでいる）。`publicSurface.test.ts` に `GetTopicNameInput` が `actor` を持たない行を足す
- **理由:** AC-2 / AC-3 / AC-4。ユースケースの振る舞いは fake ではなく実 DB の integration が持つ（`docs/test.md` の Fake policy）

### 10. `documentFeed.dom.test.tsx` を差し替え・拡張する

- **対象ファイル:** `apps/web/app/components/document/__tests__/documentFeed.dom.test.tsx`
- **変更内容:** `vi.mock` の対象を `getTopic` モジュールから `getTopicName` モジュールに差し替える。既存 3 ケースを通したうえで、(i) トピック名が `getByRole("link", { name: <トピック名> })` で取れて `href` が `/topics/$topicId` になる、(ii) `getTopicName` が `NotFoundError` を投げたとき同じリンクのラベルが「所属トピック」になり同じ `href` を持ち、**ドキュメントのタイトル / 本文が描かれたままで not-found の文言が無い**、の 2 ケースを足す。**トピック名は `heading` ではなく `link` である** — `DocumentBoard` はトピック名を `<p>` 内の `Link` として描き、`<h3>` はドキュメントタイトルなので（既存ケースが `getByRole("heading", { name: TITLE })` をタイトルに使っている）、`getByRole("heading", ...)` でトピック名を取ると赤くなる。不在の assertion は present 側から同じ文字列を取ってから書く
- **理由:** AC-10（および AC-9 の付け替え側 — `vi.mock` の対象が `getTopic` モジュールでなくなることが、読み替えが起きた証拠そのものになる）。Issue のコメントが「どのテストにも守られていない」と実測した分岐を、この Issue の作業で決着させる

### 11. `newDocumentFeed.dom.test.tsx` を新設する

- **対象ファイル:** `apps/web/app/components/documentEdit/__tests__/newDocumentFeed.dom.test.tsx`（新規）
- **変更内容:** `getContainer` / `requireUserId` / `getTopicName` をモックし、(i) トピックがあるとき編集フォームが描かれ（`getByRole("button", { name: "保存" })`）、戻りリンク（`getByRole("link", { name: <トピック名> })`、`href` は `/topics/$topicId`）にトピック名が出る、(ii) `NotFoundError` のとき `TopicNotFound`（`getByText("トピックが見つかりませんでした")` と `href="/topics"` の「トピック一覧へ戻る」）が描かれ、**フォームが無い**（present 側と同じ文字列を `queryByRole("button", { name: "保存" })` で取って null を見る）、を assert する。**`queryByRole("form")` で書かない** — `DocumentEditorBoard` の `<form action={submit} aria-busy={saving}>` は accessible name を持たず `form` ロールとして公開されないので、**present 側でも常に null が返り、分岐の片側が空振りする**。plan.md「テスト方針」DOM 節の「不在の assertion は present 側から同じ文字列を取る」規律がそのままこの回避策である。`renderWithRouter` を通す。辿る 2 つのリンク先（`/topics/$topicId` と `/topics`）はどちらも既にスタブツリーにあるのでスタブ追加は不要だが、増やす必要が出たら `renderWithRouter.tsx` に同じ変更で足す
- **理由:** AC-11。この Issue で catch が捕まえる相手を差し替える以上、差し替え先が `NotFoundError` を投げなくなったときに赤くなるものが要る

### 12. `getTopic` の呼び出し元が P-07 だけになったことを確認する

- **対象ファイル:** （確認のみ）
- **変更内容:** **検索範囲を `apps/ packages/` に限定して**、末尾を `"` で固定した検索（`knowledge/getTopic"` の完全一致。部分文字列検索だと新モジュール `getTopicName` に必ず誤ヒットする）が `apps/web/app/components/topicDetail/TopicDetailFeed/index.tsx` の **2 行**（`GetTopicOutput` の型 import と動的 import）だけを返すことを確認する。作業前は同じ範囲で 5 行（+ `DocumentFeed` / `NewDocumentFeed` / `documentFeed.dom.test.tsx`）を返す。`.thread/` を範囲に入れないこと — `.thread/113/{plan,steps}.md` と `.thread/100/manual-test/api-results.md` がこの検索式そのものをリテラルで含んでおり、作業後も残るのでワークツリー全体で撃つと 5 行返って判定できない。`getTopic.ts` / `readTopicDetail` / `TopicDetailFeed` は無変更
- **理由:** AC-9 / AC-6。P-07 との整合は「変えない」ことで取る（adr.md ADR-003）。**ステップ 10 より後に置くのは、`documentFeed.dom.test.tsx` の `vi.mock` を差し替えるのがステップ 10 だからである** — ステップ 7・8 の直後だと 3 行残っており、この確認は必ず失敗する

### 13. 2 つの leaf の JSDoc を書き直す

- **対象ファイル:** `apps/web/app/components/document/DocumentFeed/index.tsx` / `apps/web/app/components/documentEdit/NewDocumentFeed/index.tsx`
- **変更内容:** adr.md ADR-005 のとおり。`DocumentFeed` は「トピック詳細 1 本ぶんの読み」という偽になった Limit を削り、残る限界（`topicId` がドキュメントの読み結果から出るのでトピック名の解決が 2 ラウンド目として直列に残る）を #113 参照つきで書く。`NewDocumentFeed` は `getTopic` を前提にした含意を外し、実在確認と名前が 1 本の名前解決になったことを #113 参照つきで書く。**ブロック JSDoc だけでなく、`loadTopicName` の catch 直上のインラインコメントも同じステップで直す** — 現在「… so the **heading** falls back to a nameless link.」と書かれているが、実際にフォールバックするのは `DocumentBoard` の `<p>` 内の `Link` で、`heading` ロールを持つのはドキュメントタイトルの `<h3>` の方である。`heading` → `link` の 1 語を直す
- **理由:** AC-12。解消済みの限界をドキュメントに残さない（CLAUDE.md）。インラインコメントを射程に入れるのは、ステップ 10 が同じ分岐を `getByRole("link", { name: "所属トピック" })` で押さえた直後に、隣のコメントがその分岐を「heading」と呼び続ける状態を残さないため（ADR-004 が 1 段落を割いて潰した誤解が実装ファイル側に生き残る）

### 14. `spec/` のポート・ユースケース・search を更新する

- **対象ファイル:** `spec/domains/knowledge.md` / `spec/usecases/knowledge.md` / `spec/usecases/search.md` / `spec/testcases/knowledge/getTopicName.md`（新規） / `spec/testcases/search/search.md` / `spec/manual-tests/document.md` / `spec/index.md`
- **変更内容:** 「既存ドキュメントへの影響」の表のとおり。**名簿の追随を落とさないこと** — `spec/manual-tests/document.md`「ユースケースエラーケース対応表」は knowledge の全ユースケースを並べた完全名簿なので `getTopicName` の行（対象外）を足し、`spec/index.md` の「54ユースケース」は 3 箇所すべてを 55 に直す。plan.md AC-8 の観測方法が前者の表（createDocument 行）を根拠として引いているので、計画自身が権威として読んでいる表を計画が更新しない状態を残さない
- **理由:** AC-13 / AC-16 / AC-17 / AC-18。ポート契約・ユースケース一覧・公開面は `spec/` の持ち分であり、ユースケース数を自称している名簿は同じ変更で追随しないと嘘になる（CLAUDE.md「保証はテストか型を持つか、限界を並記する」— この 2 つはどちらも持たない自己申告なので、追随以外に保つ手段がない）

### 15. `spec/inventory/` の 4 台帳を更新する

- **対象ファイル:** `spec/inventory/domain.md` / `spec/inventory/adapter.md` / `spec/inventory/usecase.md` / `spec/inventory/test.md`
- **変更内容:** `DOM-knowledge-036` / `ADP-knowledge-008` の更新、`getTopicName` のユースケース行（`UC-knowledge-016`）の追加、`TC-search-002` の参照更新、`getTopicName` のテストケース行の追加。**`TC-getTopicName-001…` は `spec/inventory/test.md` の表全体の末尾に append する**（同ファイル冒頭の採番規約: 新しい slug は表全体の末尾に append し、新しい表を設けない。`TC-getTopic-*` の隣に差し込むと規約違反）
- **理由:** AC-13 / AC-17。台帳が実装とずれると spec-sync の基準が壊れる

### 16. `docs/test.md` の DOM 節を更新する

- **対象ファイル:** `docs/test.md`
- **変更内容:** (i) Limits の DOM テストファイル roster（現在「the four files named here」として 4 ファイルを名指し）に `newDocumentFeed.dom.test.tsx` を足して 5 ファイルにする。(ii)「"the document is not there" の被覆は `DocumentFeed` 自身の `isNotFoundError` catch のみ」という記述を、**どの catch を指すかが曖昧でない形に直す** — 本 Issue の後 `DocumentFeed` には catch が 2 つ（外側 = ドキュメント不在、内側 = トピック名解決）残り、うち内側が新たに covered になるので、「`DocumentFeed` 自身の catch」という指示語が両方に読めてしまう。(iii)「トピックが見つからない」表示についても、既存の「ドキュメントが見つからない」と同じ書きぶりで 1 項目足す — `TopicNotFound` も二経路構造（ルートの `isDisplayableTopicId` → feed なし → `TopicNotFound` / feed の `NotFoundError`）を持ち、`newDocumentFeed.dom.test.tsx` が覆うのは後者だけで、前者から描画までの接続は手動テストのままである
- **理由:** AC-14。この節は「どこまでカバーされているか」を自称しているので、増やしたら同じ変更で更新しないと嘘になる。(iii) を足さないと、ドキュメント側にはある非対称の自己申告がトピック側だけ欠けた状態で残る

### 17. 全体ゲート

- **対象ファイル:** （なし）
- **変更内容:** `pnpm typecheck && pnpm lint:fix && pnpm format` を通し、`pnpm test`（unit / dom / integration）を green にする
- **理由:** AC-15。CLAUDE.md の「After changes」

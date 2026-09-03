# 動作確認計画 — Issue #113: 所属トピック名だけのために getTopic を読んでいる（P-08 / P-09）

**Issue:** #113
**作成日:** 2026-09-01

## 確認環境

### 検証環境の起動

`README.md` / ルート `package.json` / `apps/web/package.json` / `apps/web/vite.config.cloudflare.ts` で実在を確認したコマンドのみ。

```bash
pnpm install
```

シークレット（`SESSION_SECRET` ほか）は `apps/web/.dev.vars` に読み込まれる。**このワークツリーには `apps/web/.dev.vars` が既に存在するため、通常は次の 2 行は不要。** 無い場合だけ実行する。

```bash
cp apps/web/.dev.vars.example apps/web/.dev.vars
openssl rand -base64 48    # 出力を .dev.vars の SESSION_SECRET に貼る
```

```bash
pnpm dev        # = pnpm dev:cf = vite dev --config vite.config.cloudflare.ts
```

`apps/web/vite.config.cloudflare.ts` の `server.port` は `3000`。ブラウザは **http://localhost:3000** を開く。

**マイグレーションは実行しない。** ユーザーデータは Durable Object に入り、DO のスキーマは最初の RPC で遅延適用される（`README.md`「Durable Objects — lazy, no command」）。`pnpm db:migrate` は D1 用で、ランタイムは D1 を読まないため起動にも本 Issue の確認にも不要。

**シードコマンドは存在しない。** ルート / `apps/web` の `package.json` に seed 系スクリプトは無く、`apps/web/scripts/` は `render-wrangler.ts` のみ。テストデータは下の「テストデータの準備」でブラウザ操作から作る。

**`pnpm start` / `pnpm preview` は本 Issue の確認には使わない。** `pnpm start`（`wrangler dev`）は TanStack Start の仮想モジュールを解決できず起動しない（README、#73）。`pnpm preview` はビルド出力を配信するが `APP_URL` が `http://localhost:3000` に固定されているためポートが食い違う。`pnpm dev` を使う。

### テストデータの準備

確認項目 1 / 2 はトピック 1 件とドキュメント 1 件を必要とする。`spec/manual-tests/document.md` の TC-01 / TC-09 と同じ名前を使う。

1. http://localhost:3000/signup を開き、メールアドレスとパスワード（8文字以上128文字以下）を入力して「登録する」を押す。登録と同時にセッションが張られる（`SignupForm/action.ts` が `startSession` を呼ぶ）。既にユーザーがある場合は http://localhost:3000/login からログインする
2. http://localhost:3000/topics を開き、「新しいトピックの名前」欄に `読書ノート` と入力して「追加」を押す
3. 一覧の `読書ノート` を選び P-07 トピック詳細を開く。アドレスバーの `/topics/{topicId}` から **topicId を控える**
4. P-07 で「新しいドキュメント」を選び、タイトル欄（`aria-label="タイトル"`）に `読書メモまとめ` と入力して「保存」を押す。出典メモの紐付けは本 Issue の確認には不要
5. 保存後 `/documents/{documentId}` へ遷移する。**documentId を控える**

### デプロイ方法

**ステージング / 本番へのデプロイは、この Issue の確認では行わない。**

`README.md` と `apps/web/package.json` の実測どおり、リクエスト Worker のデプロイは現状失敗する（`pnpm deploy:staging` / `pnpm deploy:production` は `pnpm start` と同じ TanStack Start 仮想モジュールの解決失敗で落ちる。tracking: #73）。本 Issue の変更点（P-08 / P-09 の描画）はリクエスト Worker 側にあるため、ステージング / 本番では観測できない。ローカルの `pnpm dev` が唯一の検証環境である。

参考として、実在し成功するデプロイコマンドは state Worker 側のみ:

```bash
pnpm deploy:staging:state        # wrangler deploy --config wrangler.state.staging.toml
pnpm deploy:production:state     # wrangler deploy --config wrangler.state.production.toml
```

（`wrangler.state.staging.toml` は `pnpm cf:render:staging` で `.tpl` から生成する。本 Issue の確認では実行しない）

## 確認項目

### 1. P-08 ドキュメント画面で所属トピック名がリンクとして描かれる

- **対応する受け入れ基準:** AC-7
- **目的:** `getTopic` から `getTopicName` への載せ替え後も、所属トピック名が従来どおりトピック名そのもので描かれ、`/topics/:id` への導線として機能することを確認する（`spec/manual-tests/document.md` TC-11 手順 3「所属トピックへの導線を確認する」と同じ観測）
- **手順:**
  1. 「テストデータの準備」で控えた documentId を使い http://localhost:3000/documents/{documentId} を開く（P-07 トピック詳細から `読書メモまとめ` を選んでもよい）
  2. ドキュメントタイトル `読書メモまとめ` の**すぐ上の行**に表示されているテキストを読む
  3. そのテキストの `href` を確認する
  4. そのテキストを選んで遷移する
- **期待結果:**
  - 手順 2 で、タイトルの上の行に **`読書ノート`**（準備で付けたトピック名そのもの）がリンクとして表示される
  - 手順 3 で、その `href` が **`/topics/{topicId}`**（準備で控えた topicId）である
  - 手順 4 で P-07 トピック詳細に遷移し、見出しに `読書ノート` が表示される
- **確認ポイント:**
  - **トピック名はリンクであって見出しではない。** `DocumentBoard` はトピック名を `<p>` の中の `<Link>` として描き、`heading` ロールを持つのはドキュメントタイトルの `<h3>` の方（`apps/web/app/components/document/DocumentBoard/index.tsx`）。見出しとして探すと空振りする
  - フォールバック文言 **`所属トピック`** が出ていたら FAIL。これはトピック名が解決できなかったときの表示で、正常な状態では出ない
  - ページ全体が「ドキュメントが見つかりませんでした」に化けていないこと（トピック名解決の失敗をドキュメント不在に昇格させていないことの目視確認）

### 2. P-09 新規作成画面の戻りリンクにトピック名が描かれる

- **対応する受け入れ基準:** AC-8（名前側）
- **目的:** 新規ドキュメント作成画面が `getTopicName` の 1 列だけでトピック名を描き、`spec/manual-tests/document.md` TC-09 手順 1 の延長としてトピック名が戻りリンクに出ることを確認する
- **手順:**
  1. http://localhost:3000/topics を開き `読書ノート` を選んで P-07 トピック詳細を開く
  2. 「新しいドキュメント」を選ぶ
  3. 画面上部の「保存」ボタンのすぐ下の行に表示されているテキストと、その `href` を読む
  4. そのテキストを選んで遷移する
- **期待結果:**
  - 手順 2 で `/topics/{topicId}/documents/new` に遷移し、見出し「新しいドキュメント」とタイトル入力欄（プレースホルダ `タイトル`）・本文入力欄（プレースホルダ `本文を書く…`）・「保存」ボタン・「出典を追加」ボタンが表示される
  - 手順 3 で、「保存」ボタンの下の行に **`読書ノート`** がリンクとして表示され、その `href` が **`/topics/{topicId}`** である
  - 手順 4 で P-07 トピック詳細（`読書ノート`）に遷移する
- **確認ポイント:**
  - **この画面には `/topics/{topicId}` を指すリンクが 2 本ある。** 1 本はルートが描くヘッダー左の戻り矢印（`aria-label="トピックへ戻る"`、ラベルはトピック名ではない）、もう 1 本が本項目の対象（ラベルがトピック名そのもの）。**ラベルが `読書ノート` である方**を見ること
  - 戻り矢印はスケルトン中も出ているので、それだけを見て PASS にしない。トピック名が出るのはフォームがストリーミングで届いたあと

## エッジケース・異常系

### 1. 存在しないトピック ID で新規作成画面に直アクセスする

- **対応する受け入れ基準:** AC-8（不在側）
- **目的:** `getTopicName` の `NotFoundError` が P-09 の「トピックが見つかりません」状態になり、エラー画面にもフォームにもならないことを確認する。`spec/manual-tests/document.md`「ユースケースエラーケース対応表」の `getTopicName` 行が「対象外（TC-31 と同型の直 URL アクセスで行う）」と宣言している確認そのもの
- **手順:**
  1. http://localhost:3000/topics/nonexistent-topic-113/documents/new に直接アクセスする
  2. 画面に表示される文言と、「保存」ボタンの有無を確認する
  3. 「トピック一覧へ戻る」を選ぶ
- **期待結果:**
  - 手順 2 で次が表示される（`TopicNotFound` の実文言）:
    - `トピックが見つかりませんでした`
    - `削除されたか、URL が正しくない可能性があります。`
    - `トピック一覧へ戻る`（`href="/topics"`）
  - **「保存」ボタンが存在しない**（フォームが描かれていない）
  - ヘッダーの見出し「新しいドキュメント」と戻り矢印はそのまま残る（ルートが描いているため）
  - シェルのエラー画面（500 系の表示）に化けていない
  - 手順 3 で `/topics` トピック一覧に遷移する
- **注記:** 受け入れ基準は「存在しない / ゴミ箱内」の両方を挙げているが、**ゴミ箱内トピックはブラウザから作れない** — トピック削除の導線が UI に無く、`/trash`（`apps/web/app/routes/_app/trash.tsx`）は「準備中です」のプレースホルダである。ゴミ箱内側の担保は `getTopicName.integration.test.ts` の `raises NotFoundError for a topic in the trash` に置く（下の「対象外の受け入れ基準」参照）。ブラウザで確認するのは「存在しない ID」側のみ

## 既存機能への影響確認

- **P-07 トピック詳細（`/topics/{topicId}`）** — 本 Issue は `getTopic` を P-07 だけの読みに戻す変更なので、P-07 が従来どおり描かれることを見る。確認項目 1 / 2 の遷移先として毎回開くため、そこで「トピック名・説明文・配下ドキュメント一覧に `読書メモまとめ` が並ぶ・『新しいドキュメント』の導線がある」を目視すれば足りる（AC-6 の裏付けは `getTopic.integration.test.ts` の無変更 green 側にある）
- **ドキュメント作成の一気通貫（TC-09 相当）** — `NewDocumentFeed` の読み口が差し替わったため、その先の保存が壊れていないことを見る。「テストデータの準備」手順 4〜5 がそのまま該当し、保存後に `/documents/{documentId}` へ遷移してタイトル `読書メモまとめ` が表示されれば PASS

## 対象外の受け入れ基準

- **AC-1**: ポート宣言の返り値型と JSDoc の `Limit:` 記述。ブラウザに現れない。担保先は `packages/core/src/domain/knowledge/ports/topicRepository.ts` の目視と `pnpm typecheck`
- **AC-2**: store の SELECT 列とゴミ箱内 ID の除外。担保先は `packages/core/src/adapters/cloudflare/stores/__tests__/topicRepository.integration.test.ts` の `describe("TopicRepository.listSummariesByIds")`（`pnpm test:integration`）
- **AC-3**: ユースケースの入出力とエラー分岐。担保先は `packages/core/src/application/knowledge/__tests__/getTopicName.integration.test.ts`（`returns the topic's id and name and nothing else` / `returns the name of a completed topic` / `raises NotFoundError for a topic that is not there` / `raises NotFoundError for a topic in the trash` / `raises NotFoundError for another user's topic` / `refuses an empty topicId`）
- **AC-4**: `GetTopicNameInput` が `actor` を持たないこと。型のみ。担保先は `packages/core/src/application/knowledge/__tests__/publicSurface.test.ts` の `gives the human-only reads none either — the exclusion is the wiring`
- **AC-5**: `getDocument` の DTO 無変更。担保先は `packages/core/src/application/knowledge/__tests__/getDocument.integration.test.ts` が無変更で green（`pnpm test:integration`）
- **AC-6**: `getTopic` / `TopicDetailFeed` の無変更。担保先は `git diff` が空であることと `getTopic.integration.test.ts` の無変更 green
- **AC-9**: 参照箇所の検索式。担保先は `rg 'knowledge/getTopic"' apps/ packages/` が `apps/web/app/components/topicDetail/TopicDetailFeed/index.tsx` の 2 行だけを返すこと
- **AC-10**: `DocumentFeed` のトピック名解決失敗フォールバック分岐。**ブラウザからは再現できない**（トピックのハードデリート / ゴミ箱入りを起こす UI 導線が無い）。担保先は `apps/web/app/components/document/__tests__/documentFeed.dom.test.tsx` の `names the topic on the link back into it` と `falls back to a generic label when the topic name cannot be resolved`（`pnpm test:unit --project dom`）
- **AC-11**: `NewDocumentFeed` の 2 分岐。担保先は `apps/web/app/components/documentEdit/__tests__/newDocumentFeed.dom.test.tsx` の `draws the editor and names the topic on the way back` と `draws the missing-topic state instead of the editor when the read answers NotFound`
- **AC-12**: JSDoc / インラインコメントの記述。担保先は `DocumentFeed/index.tsx`・`NewDocumentFeed/index.tsx`・`knowledgeReads.ts`・`userDataDurableObject.ts` の該当箇所の目視
- **AC-13**: `spec/` に `TopicRepository.listByIds` が残っていないこと。担保先は `rg 'listByIds' spec/ | rg -v 'listByIdsIncludingTrashed'` が 0 件
- **AC-14**: `docs/test.md` の DOM 節 Limits の記述。担保先は同ファイルの目視
- **AC-15**: 静的検査とテスト全体。担保先は `pnpm typecheck && pnpm lint:fix && pnpm format` と `pnpm test`
- **AC-16**: `getTopicName` が AI 向け presentation から配線されないこと。**型でもテストでも押さえられないとプラン自身が宣言している。** 担保先は `rg 'getTopicName' apps/web` が `DocumentFeed` / `NewDocumentFeed` とその DOM テスト 2 本だけを返すことと、`spec/usecases/knowledge.md` 公開面表の ★ のレビュー
- **AC-17**: `spec/usecases/knowledge.md` / `spec/domains/knowledge.md` / `spec/testcases/knowledge/getTopicName.md` / `spec/inventory/{usecase,test}.md` の記述。担保先は該当箇所の目視
- **AC-18**: 名簿の件数追随。担保先は `spec/manual-tests/document.md`「ユースケースエラーケース対応表」の目視と、`rg '54ユースケース' spec/index.md` が 0 件・`rg '55ユースケース' spec/index.md` が 3 件であること

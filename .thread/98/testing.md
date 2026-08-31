# 動作確認計画 — Issue #98: 本文を読まない射影をポートに置く

**Issue:** #98
**作成日:** 2026-08-30

---

**本 Issue は「返り値の形を変えずに読む列だけを減らす」改善である。** したがって実機で見るべきことは1つ — **P-04 / P-05 / P-06 / P-07 / P-08 の表示が射影に切り替えたあとも同じであること**。それ以外（SQL の列・プラン・ポートからのメソッド消失・spec の追随）は自動テストと grep で機械的に判定するので、`api` の項目に集約する。

**変更前との比較は必要ない。** 各 `browser` 項目の期待結果は、下の「事前データ」から**一意に決まる形**で書いてある（トピック名・ドキュメント件数・タイトル文字列・版番号）。実装後の1回の実行だけで判定できる。

---

## 確認環境

このIssueの変更を確認するために必要な手順のみ記載（プロジェクト全体のセットアップは省略）。

**コマンドはすべてこの worktree のルート（`/Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_013v2vKpXfMQZCgjdrdSPoLm`）で実行する。**

### 秘密の投入

`apps/web/.dev.vars` が無い場合のみ `apps/web/.dev.vars.example` をコピーする（出典: `README.md` L66-67、`apps/web/.dev.vars.example`）。

```bash
cp apps/web/.dev.vars.example apps/web/.dev.vars
openssl rand -base64 48    # 各キーの値を生成する
```

`.dev.vars.example` が宣言する秘密は5件（`SESSION_SECRET` / `MAIL_PROVIDER_API_KEY` / `DIRECTORY_ROUTING_SECRET` / `IDENTITY_MAIL_ENCRYPTION_KEY` / `PROVIDER_IDEMPOTENCY_KEY`）。本 Issue は秘密を増やさない。ローカルでは `.dev.vars` の全項目が両 Worker に渡る（同ファイルの注記）ので、`MAIL_PROVIDER_API_KEY` 以外の4件に 32 文字以上の値を入れる。`SESSION_SECRET` が空だと Worker が全リクエストを拒否する。

### DB マイグレーション

**不要。** `README.md` L72 のとおり、ランタイムは D1 を読まない（`pnpm db:migrate` はランタイムが誰も読まないデータベースに対するもの）。Durable Object のスキーマは各 DO の migration ゲートが初回 RPC で遅延適用し、実行するコマンドは存在しない。

**ローカル DO 状態の破棄も不要。** 本 Issue は DDL を1行も変えない（steps.md「アダプター / 永続化 / 外部連携」冒頭「スキーマ・マイグレーション・インデックスに変更は無い。読む列が減るだけである」）。判定は次で行う。

```bash
git diff main -- packages/core/src/adapters/cloudflare/schema/userData.ts
```

これに `CREATE TABLE` / `CREATE INDEX` / `ALTER TABLE` の追加が出た場合にのみ破棄する。

```bash
rm -rf apps/web/.wrangler/state
```

### 検証環境の起動

```bash
pnpm dev        # = dev:cf（vite dev --config vite.config.cloudflare.ts）→ workerd 上で http://localhost:3000
```

出典: ルート `package.json` の `scripts.dev` → `pnpm --filter @repo/web dev` → `dev:cf`、`README.md` L69。

**`pnpm start`（`wrangler dev`）は使わない。** `README.md` L112-115 のとおり `wrangler` が TanStack Start の仮想モジュール（`#tanstack-start-entry` / `#tanstack-router-entry` / `tanstack-start-manifest:v`）を解決できず**現状 boot しない**（[#73](https://github.com/tuanemuy/fog/issues/73)）。ビルド出力側で見る場合は `pnpm build` → `pnpm preview`。

### 型チェック・lint・テスト

型生成を先に走らせる（生成物が古いと DO 側の env が型無しになる）。

```bash
pnpm --filter @repo/web cf:types    # = wrangler types ×2（apps/web の cf:types）
pnpm typecheck                      # tsgo + pnpm -r typecheck
pnpm lint                           # biome lint（書き込み無し）
pnpm lint:fix                       # biome check --write
pnpm format:check                   # biome format（書き込み無し）
pnpm format                         # biome format --write
pnpm test                           # = pnpm test:unit && pnpm test:integration
pnpm test:unit                      # vitest run（node プール）
pnpm test:integration               # = test:integration:cf（projects: d1 / durable-objects）
pnpm test:integration:cf <path>     # 末尾のパスは vitest のファイル名フィルタ
```

出典: ルート `package.json` の `scripts`、`apps/web/package.json` の `cf:types`、`vitest.config.integration.ts`（`projects: ["vitest.config.d1.ts", "vitest.config.do.ts"]`）、`vitest.config.do.ts`（include に `packages/core/src/adapters/cloudflare/**/*.integration.test.ts`）。`pnpm test:integration:cf <パス>` で1ファイルだけを走らせられることは `.thread/84/testing.md` に実測記録がある。

### 確認用アカウント

**シードスクリプトはこのリポジトリに存在しない。** `http://localhost:3000/signup` からアカウントを作る。過去スライスの確認に合わせ `test@example.com` / `password123` を使う。登録後はタイムライン（`/`）へ遷移する。ログアウトは `/settings`、再ログインは `/login`。

### 事前データ（画面からの手作業。以降の全 `browser` 項目が前提にする）

1. `/signup` で `test@example.com` / `password123` を作る（既にあれば `/login`）
2. タイムライン（`/`）の入力欄（`aria-label="メモを入力（Ctrl+Enter / ⌘+Enter で投稿）"`）から**メモを3件**投稿する
   - `メモA: 打ち合わせの決定事項`
   - `メモB: 参考リンクの記録`
   - `メモC: アイデアの走り書き`
3. **メモA を2回編集して版を3つにする。** メモA の「メモの操作」メニュー →「編集」→ 本文末尾に追記 →「保存」を2回繰り返す
   - 1回目の追記後: `メモA: 打ち合わせの決定事項（追記1）`
   - 2回目の追記後: `メモA: 打ち合わせの決定事項（追記1）（追記2）`
4. `/topics` の作成行（`aria-label="新しいトピックの名前"` / `aria-label="新しいトピックの説明（任意）"`）で**トピックを3件**作る
   - `読書ノート` / 説明 `読んだ本の要点をまとめるトピック`
   - `会議録` / 説明 `定例の記録`
   - `空トピック` / 説明なし（ドキュメントを1件も作らない）
5. `読書ノート` を開き（URL を控える。以降 **`{読書ノートURL}`**）、「新しいドキュメント」から**2件**作る。出典メモは「出典を追加」→ 検索欄（`aria-label="出典にするメモを検索"`）から選ぶ
   - タイトル `第1章の要点` / 本文 `第1章のまとめ本文` / 出典 = メモA
   - タイトル `第2章の要点` / 本文 `第2章のまとめ本文` / 出典 = メモB
   - **作成順は `第1章の要点` → `第2章の要点`**（`updatedAt` 降順の確認に使う）
6. `会議録` を開き（URL を控える。以降 **`{会議録URL}`**）、**1件**作る
   - タイトル `定例の決定事項` / 本文 `決定事項の本文` / 出典 = メモC

### 実機で作れない状態（本計画の対象外）

- **ゴミ箱入りのドキュメント / メモ。** 削除の UI がこのリポジトリに無く（`/trash` は「準備中です」のプレースホルダ、`apps/web` に `trashDocument` / `trashMemo` の呼び出し元は0件）、`documents.status = 'trashed'` の行を画面から作れない。`listSummariesByIdsIncludingTrashed` が trashed 行に付ける `isTrashed`（P-04 の破線ラベル・P-07 の「削除済みのメモ」）は**アダプター統合テストが担保する**（確認項目2）
- **`MemoBody` / `DocumentBody` の制約を満たさない本文の行。** DO の SQLite へ任意の SQL を発行する手段がこのリポジトリに無い。AC-8 はアダプター統合テストでのみ確認する（エッジケース5）
- **ドキュメント100件超のトピック（`bindChunks` の分割）。** 画面から100件作るのは現実的でないため、統合テストが担保する（確認項目2）

### 要確認

- **要確認: メモ・トピック・ドキュメント・出典リンクを一括投入する手段。** リポジトリにシードスクリプトも開発用 RPC も無く、DO への書き込み手順は `docs/runtime_cloudflare.md` にも無い（[#82](https://github.com/tuanemuy/fog/issues/82) オープン）。
  - **影響:** 上の「事前データ」はすべて画面から手作業で作る。本計画はそれ以外の投入手段を仮定していない。

### デプロイ方法

**なし。** 本 Issue の確認はローカルで閉じる。`README.md` L86 / L115 のとおり **request Worker は現状デプロイできない**（`pnpm deploy:<stage>` は `pnpm start` と同じ未解決の仮想モジュールで失敗する。[#73](https://github.com/tuanemuy/fog/issues/73)）。本 Issue は DDL も秘密も増やさないので、デプロイ手順に足すコマンドは無い。

---

## 確認項目

### 1. 静的ゲートと自動テストの通過

- **対応する受け入れ基準:** AC-5 / AC-6 / AC-7 / AC-8 / AC-9 / AC-10
- **検証手段:** api
- **目的:** 射影への差し替えが型・lint・format を通り、既存の application 層統合テスト（`getTopic` / `listTopics` / `getTimeline` / `jumpToDate` / `listDocumentsReferencingMemo` / `listMemoRevisions` / `diffMemoRevisions` / `editMemo`）が**無改修で緑**であることを確認する。これが「外から見た振る舞いが変わっていない」ことの証明である（AC-10）
- **手順:**
  1. 型生成を先に走らせる

     ```bash
     pnpm --filter @repo/web cf:types
     ```
  2. 4つのゲートを順に流す

     ```bash
     pnpm typecheck
     pnpm lint
     pnpm format:check
     pnpm test
     ```
  3. `git status --porcelain packages/core/src/application` が空であること（application 層のテストが1文字も書き換わっていないこと）
- **期待結果:** 手順2の4コマンドがすべて **exit 0**。手順3の出力が空
- **確認ポイント:**
  - `pnpm typecheck` は `tsgo` + `pnpm -r typecheck` の2段なので出力を最後まで見る。**AC-7 の `// @ts-expect-error` が TS2578 で落ちていないこと** — `knowledgeReads.test.ts` の型レベルアサーションは、`KnowledgeReadContext` の `Pick` に `listActiveByTopic` が足された瞬間に赤くなる検出装置であり、実装が正しければディレクティブは使用済みのまま通る
  - **テスト件数が減ったまま緑になっていないこと。** `listByIdsIncludingTrashed` / `listActiveByTopics` / `listRevisions` の describe は削除ではなく射影読みへ**移し替え**る（steps.md step 11）。実行前後で integration の件数を比べる

### 2. 発行 SQL に `body` が現れず、プランが索引を選ぶ

- **対応する受け入れ基準:** AC-5 / AC-6 / AC-8 / AC-9
- **検証手段:** api
- **目的:** 本 Issue の実体である「SELECT の列から本文が外れたこと」と、N+1 不在・索引解決が維持されていることを、アダプター統合テストの実行で確認する。返り値からは見えない性質なので、これが唯一の直接の固定である
- **手順:**
  1. 対象の2ファイルを個別に走らせる

     ```bash
     pnpm test:integration:cf packages/core/src/adapters/cloudflare/stores/__tests__/documentRepository.integration.test.ts
     pnpm test:integration:cf packages/core/src/adapters/cloudflare/stores/__tests__/memoRepository.integration.test.ts
     pnpm test:integration:cf packages/core/src/adapters/cloudflare/__tests__/knowledgeReads.test.ts
     ```

     （`knowledgeReads.test.ts` は unit プール側にあり `pnpm test:unit` で走る。上のコマンドで一致が0件なら `pnpm test:unit knowledgeReads` で走らせる）
  2. `countingSql` が記録した SELECT に `body` が無いことのテスト、`EXPLAIN QUERY PLAN` のテスト、`SELECT sql FROM sqlite_master WHERE name = 'documents'` に `status IN ('active','trashed')` が含まれることのテストが**実際に実行されている**ことを、テスト名の一覧で確認する
- **期待結果:** 3ファイルとも failed 0 / skipped 0。SQL 文の固定・プランの固定・スキーマ CHECK の固定・呼び出し回数（N+1 不在）の4種のテストが出力のテスト名に現れる
- **確認ポイント:**
  - **`EXPLAIN QUERY PLAN` のアサーションは実測に基づいて書かれていること。** 射影読みの述語と `ORDER BY` は据え置きの `listActiveByTopic` と同一なので `docs_topic_active_idx` が選ばれる見込みだが、`docs_updated_idx`（`(updated_at DESC) WHERE status='active'`）はソートを解ける形なので版によっては選ばれうる（plan.md「リスクと注意点」）。**アサーションが `docs_topic_active_idx` を名指ししていて緑**なら実測どおり。赤い場合は「射影のせいではない」— どちらの索引が選ばれたかを出力で確かめる
  - 呼び出し回数のアサーションが**射影読みの名前**（`listActiveSummariesByTopics` / `listSummariesByIdsIncludingTrashed`）で維持されていること。名前だけ変えて回数の上限が緩んでいないこと

### 3. 旧メソッドがポートと spec から消えている

- **対応する受け入れ基準:** AC-2 / AC-3 / AC-4 / AC-11
- **検証手段:** api
- **目的:** entity 全体を要る呼び出し元を持たないメソッドが「残したまま射影を足す」形になっていないこと、spec 側の追随に漏れが無いことを件数で確認する
- **手順:**
  1. ポートの0件ゲート

     ```bash
     grep -n "listActiveByTopics\|listByIdsIncludingTrashed" packages/core/src/domain/knowledge/ports/documentRepository.ts
     grep -n "listRevisions" packages/core/src/domain/memo/ports/memoRepository.ts
     ```
  2. 残っているべきものの存在確認

     ```bash
     grep -n "listActiveByTopic\b" packages/core/src/domain/knowledge/ports/documentRepository.ts
     grep -n "findRevision\|listByIdsIncludingTrashed" packages/core/src/domain/memo/ports/memoRepository.ts
     ```
  3. spec の件数ゲート（規約ファイルの外）

     ```bash
     for n in listActiveByTopics listRevisions listActiveByTopic listByIdsIncludingTrashed; do
       echo -n "$n: "
       grep -rn "$n" spec/ | grep -v "^spec/domains/index.md:" | wc -l
     done
     ```
  4. spec の件数ゲート（規約ファイル単体）

     ```bash
     for n in listActiveByTopic listByIdsIncludingTrashed listRevisions listActiveByTopics; do
       echo -n "$n: "
       grep -c "$n" spec/domains/index.md || true
     done
     ```
- **期待結果:**
  - 手順1: どちらも**0件**
  - 手順2: `listActiveByTopic`（単数形）が `documentRepository.ts` に存在し、`findRevision` と memo 側 `listByIdsIncludingTrashed` が `memoRepository.ts` に存在する
  - 手順3: `listActiveByTopics` **0** / `listRevisions` **8** / `listActiveByTopic` **9** / `listByIdsIncludingTrashed` **17**（plan.md AC-4(ii-a)）
  - 手順4: `listActiveByTopic` **1** / `listByIdsIncludingTrashed` **1** / `listRevisions` **1** / `listActiveByTopics` **0**（plan.md AC-4(ii-b)）
- **確認ポイント:** 手順3で `listRevisions` が **9以上**なら memo 側の未変換が残っている（8は #6 の document 側ぶんちょうど）。手順4が2以上なら、旧名→新名の対応が `spec/domains/index.md` の外に書かれているか、規約の例示が1対1行になっていない

### 4. `apps/web` に差分が無く、`#98` の Limit 記述が残っていない

- **対応する受け入れ基準:** AC-10 / AC-13
- **検証手段:** api
- **目的:** UI を1文字も触らずに済んだこと（＝返り値の形が変わっていないこと）と、本 Issue を追跡対象として名指しする記述が閉じられたことを確認する
- **手順:**

  ```bash
  git diff --stat main -- apps/
  grep -rn "#98" packages apps spec docs
  ```
- **期待結果:** 1つ目の出力が**空**。2つ目が**0件**（変更前は `knowledgeReads.ts:314` と `stores/documentRepository.ts:116` の2箇所）
- **確認ポイント:** `DocumentFeed` / `NewDocumentFeed` の Limit JSDoc にフォローアップ Issue 番号が書き込まれていないこと（書くと `apps/` に差分が出て AC-10 とぶつかる。JSDoc 更新はフォローアップ Issue 側の作業）

### 5. P-06 トピック一覧の表示が変わらない

- **対応する受け入れ基準:** AC-5 / AC-10
- **検証手段:** browser
- **目的:** `listTopics` → `listActiveSummariesByTopics`（射影）に切り替えた結果でも、トピック行のドキュメント件数が正しく出ることを確認する。**この画面が描くのは射影の返り値の件数そのもの**なので、トピックへのグルーピングが射影行の `topicId` で正しく行われていることが直接見える
- **手順:**
  1. `http://localhost:3000/topics` を開く
  2. スケルトンが消えるまで待つ
  3. 3つのトピック行を読む
- **期待結果:**
  - `読書ノート` の行に名前と件数 **2**、説明 `読んだ本の要点をまとめるトピック` が出る
  - `会議録` の行に名前と件数 **1**、説明 `定例の記録` が出る
  - `空トピック` の行に名前だけが出て、**件数のバッジが出ない**（0件のトピックは数字を出さない）
  - エラー表示・空表示にならない
- **確認ポイント:** 件数がトピック間で入れ替わっていないこと（`読書ノート` が 1、`会議録` が 2 になっていたら射影行のグルーピングが `topicId` を取り違えている）。件数が全トピックで同じ値になっていたら、グルーピング前に全件が1バケットに落ちている

### 6. P-07 トピック詳細のドキュメント一覧と関連メモが変わらない

- **対応する受け入れ基準:** AC-5 / AC-10
- **検証手段:** browser
- **目的:** `getTopic` の documents 読みが `listActiveSummariesByTopic`（射影・単数形）に変わっても、タイトル・更新日時・並び順・遷移先が同じであることを確認する。あわせて据え置きの `memoRepository.listByIdsIncludingTrashed`（本文からスニペットを作る）が壊れていないことを見る
- **手順:**
  1. `{読書ノートURL}` を開く
  2. ドキュメント一覧を上から読む
  3. `第1章の要点` の行をクリックする
  4. ブラウザバックで戻り、`関連メモ` の一覧を読む
- **期待結果:**
  - ドキュメントが**2件**、**`第2章の要点` → `第1章の要点` の順**で並ぶ（`updatedAt` 降順・後から作った方が上）
  - 各行にタイトルと更新日時ラベルが出る（タイトルが空・`undefined`・ID 文字列になっていない）
  - 手順3で `/documents/{id}` へ遷移し、`第1章の要点` のページが開く
  - `関連メモ` に **メモA** と **メモB** の本文スニペットが出る（「削除済みのメモ」にならない）
  - 「新しいドキュメント」リンクが一覧の下に出る
- **確認ポイント:** 更新日時が「Invalid Date」や 1970 年になっていないこと（射影が `updated_at` を読んで再構築している）。関連メモのスニペットが空になっていないこと（memo 側は本文込みの読みを据え置いたので、空なら切り替えすぎている）

### 7. P-08 ドキュメントページの表示が変わらない

- **対応する受け入れ基準:** AC-5 / AC-10
- **検証手段:** browser
- **目的:** P-08 は本文を `getDocument`（`findById`・据え置き）で描き、**所属トピック名を `getTopic` 経由で解決する**（`DocumentFeed` の Limit JSDoc）。つまり射影に切り替えた読みと本文込みの読みが同じ画面に同居する。両方が同時に正しいことを確認する
- **手順:**
  1. `{読書ノートURL}` から `第1章の要点` を開く
  2. タイトル・本文・所属トピック名・「元になったメモ」領域を読む
  3. 所属トピックへ戻るリンクをたどる
- **期待結果:**
  - タイトル `第1章の要点`、本文 `第1章のまとめ本文` が全文表示される（**本文が空にならない** — ここは射影に切り替えない経路）
  - 所属トピック名として **`読書ノート`** が出る（`getTopic` 経由。空・`null`・ID 文字列になっていない）
  - 「元になったメモ」に **メモA** が出る
  - 手順3で `{読書ノートURL}` に戻る
- **確認ポイント:** **本文の欠落が最も重大な失敗**である。射影を `findById` 側にまで適用してしまうと、この画面の本文だけが空になる。トピック名が消えていたら `getTopic` の射影切り替えが RPC ビューの形を変えている

### 8. P-04 タイムラインの「→ ドキュメント」導線が変わらない

- **対応する受け入れ基準:** AC-5 / AC-10
- **検証手段:** browser
- **目的:** `getTimeline` が1ページぶんの導線を作る読み（`readSourceDocumentsByMemo` → `listSummariesByIdsIncludingTrashed`）を射影に切り替えても、ラベル（ドキュメントタイトル）と遷移先が同じであることを確認する。**ページ長に比例して本文を運んでいた経路がここである**
- **手順:**
  1. `http://localhost:3000/` を開き、スケルトンが消えるまで待つ
  2. メモA / メモB / メモC の各行の下を見る
  3. メモA の下の導線をクリックする
- **期待結果:**
  - メモA の下に **`第1章の要点`** への導線が1つ出る
  - メモB の下に **`第2章の要点`**、メモC の下に **`定例の決定事項`** への導線が1つずつ出る
  - どの導線も**リンクとして押せる**（破線・グレーアウトの静的ラベルになっていない。静的になるのはゴミ箱入りのドキュメントだけで、事前データには存在しない）
  - 手順3で `/documents/{id}` の `第1章の要点` へ遷移する
- **確認ポイント:** 導線のラベルがドキュメント ID や空文字になっていないこと（射影が `title` を読んで再構築している）。導線が1つのメモに重複して出ていないこと（ID の de-dup が効いている）

### 9. P-05 メモ履歴の一覧表示が変わらない

- **対応する受け入れ基準:** AC-6 / AC-10
- **検証手段:** browser
- **目的:** `listMemoRevisions` → `listRevisionSummaries`（`SELECT revision_number, actor_*, created_at`）に切り替えても、版番号・作成者ラベル・日時・並び順が同じであることを確認する。**本文を読まなくなる代わりに `toActor` の署名が変わる**ので、作成者ラベルが最も壊れやすい
- **手順:**
  1. タイムラインでメモA の「メモの操作」メニューから「履歴」を開く（`/memos/{memoId}/history`）
  2. スケルトンが消えるまで待つ
  3. 版の一覧を上から読む
- **期待結果:**
  - 版が**3件**出る（第1版 / 第2版 / 第3版）
  - 各行に日時ラベルと「第N版 ・ {作成者ラベル}」が出る。作成者ラベルが**空・`undefined`・`[object Object]` にならない**
  - 並び順が `revisionNumber` 昇順のまま（画面の描画順が事前データの編集順と対応する）
  - 「2つの版を選ぶと差分が表示されます」の案内が出る
- **確認ポイント:** 一覧に本文が出ていないこと（元から本文は描かない画面なので、見た目は変わらないのが正しい）。版が1件しか出ない・0件になる場合は `listRevisionSummaries` の `WHERE memo_id` が落ちている

### 10. フォローアップの起票が残っている

- **対応する受け入れ基準:** AC-12 / AC-14
- **検証手段:** api
- **目的:** スコープ外に出した合意済み要件（`getTopic` の射影・`TopicRepository.listByIds` の `Versioned<>` 非適合）と、規約が新たに非適合にした既存宣言（#6 の `DocumentRepository.listRevisions`）が、docs ではなくトラッカーに載っていることを確認する
- **手順:**

  ```bash
  gh issue list --search "getTopic 射影" --state open
  gh issue view 98 --comments | tail -40
  gh issue view 6 --comments | tail -40
  ```
- **期待結果:**
  - フォローアップ Issue が1件存在し、本文に P-07 / P-08 / P-09 の併読と `TopicRepository.listByIds` の項が含まれる
  - #98 のコメントにその Issue 番号が書かれている
  - #6 のコメントに、規約と、直す対象の spec 行7件（`spec/domains/knowledge.md:476` / `spec/inventory/domain.md:124` / `spec/inventory/adapter.md:124` / `spec/inventory/usecase.md:35` / `spec/inventory/test.md:395` / `spec/testcases/knowledge/listDocumentRevisions.md:14` / `spec/database/index.md:343`）が列挙されている
- **確認ポイント:** これらの内容が `spec/` に書かれていないこと（CLAUDE.md「gap は docs に記録しない」）。確認項目3の件数ゲートが通っていれば、#6 の分は `spec/` 側で据え置き8行のまま残っている

---

## エッジケース・異常系

### 1. 履歴の差分表示とロールバックが従来どおり動く

- **検証手段:** browser
- **目的:** 一覧を射影に切り替えても、**本文が要る経路（`findRevision`）は据え置き**であることを確認する（AC-6 の裏。射影を広げすぎていないことの検出）
- **手順:**
  1. メモA の履歴（`/memos/{memoId}/history`）で第1版と第3版を選ぶ
  2. 差分が表示されたら内容を読む
  3. 第1版を基準にしたロールバック確認を開き、実行する
  4. タイムライン（`/`）に戻ってメモA の本文を読む
- **期待結果:** 手順2で第1版 → 第3版の差分が本文の中身として表示される（「この2つの版に違いはありません」にならない）。手順3の後、履歴に第4版が積まれ、手順4のメモA の本文が `メモA: 打ち合わせの決定事項` に戻っている
- **確認ポイント:** 差分が空・エラーになる場合は `findRevision` まで射影に切り替わっている

### 2. ドキュメントが0件のトピック

- **検証手段:** browser
- **目的:** 射影読みが空リストに対して statement を発行しない契約（据え置き）が、画面の空状態として正しく出ることを確認する（AC-5）
- **手順:** `/topics` から `空トピック` を開く
- **期待結果:** ドキュメント一覧が空状態の文言になり、「新しいドキュメント」リンクが出る。エラーにならない。`/topics` 側では `空トピック` の行に件数バッジが出ない
- **確認ポイント:** 空配列を渡した結果が `undefined` としてクラッシュしていないこと

### 3. 版が1つだけのメモの履歴

- **検証手段:** browser
- **目的:** 射影一覧の最小ケース（AC-6）
- **手順:** 一度も編集していないメモC の「履歴」を開く（タイムラインの操作メニュー経由。メモC の行が当日ビューで見つからない場合は履歴 URL に直接遷移してよい — この項目が見るのは履歴の描画であって導線ではない）
- **期待結果:** 第1版だけが1行出て、作成者ラベルと日時が付く。**差分・ロールバック操作は非表示**（`spec/pages/index.md#P-05`「リビジョンが1件のみ: 差分・ロールバック操作を非表示」）。したがって「2つの版を選ぶと差分が表示されます」の案内も**出ない**（案内は比較可能なときだけ描かれる）
- **確認ポイント:** 1件でも `revisionNumber` の再構築（`RevisionNumber.create`）が通っていること

### 4. 日付ジャンプ経由でも「→ ドキュメント」導線が出る

- **検証手段:** browser
- **目的:** `getTimeline` と `jumpToDate` は**別々のユースケース**でありながら同じ導線読みを共有する。片方だけ射影に切り替わっていないことを確認する（AC-5）
- **手順:** タイムラインの日付入力（`aria-label="日付を指定して移動"`）に、事前データを作った当日の日付を入れて移動する
- **期待結果:** ジャンプ後のタイムラインでも、メモA / メモB / メモC の下に確認項目8と同じ導線が同じラベルで出る
- **確認ポイント:** ジャンプ後だけ導線が消える／ラベルが変わる場合、`jumpToDate` 側の合成が古い読みに残っている

### 5. 本文が `MemoBody` の制約を満たさない行

- **検証手段:** api
- **目的:** AC-8 — 射影読みは本文を読まないので `body = ''` の行でも成功し、同じ行を `findRevision` で読むと `SystemError(DataIntegrityError)` になる、という対比を確認する。**実機では作れない**（DO の SQLite へ任意の SQL を発行する手段が無い）ので統合テストで見る
- **手順:**

  ```bash
  pnpm test:integration:cf packages/core/src/adapters/cloudflare/stores/__tests__/memoRepository.integration.test.ts
  ```
- **期待結果:** `body = ''` の行に対する「射影読みは成功する」「`findRevision` は `DataIntegrityError` になる」の**両方が検証されていて緑**（対比そのものが1つのケースなので、`it` は1本にまとまっていてよい。実際 `memoRepository.integration.test.ts:617` の `it("reads past a body no MemoBody could hold, which findRevision cannot")` が両方を持つ）
- **確認ポイント:** document 側に対称のテストが**無い**こと（`DocumentBody.create` は空文字を許すので、安価に用意できる不正値が存在しない。document 側で「読んだ列は検証する」を固定するのは `title = ''` のテスト）

---

## 既存機能への影響確認

- **P-08 の本文表示と「元になったメモ」**（`getDocument` の `findById` / `listDocumentSourceMemos` の memo 側 `listByIdsIncludingTrashed`）— どちらも据え置きの本文込み読み。確認項目7 で本文とメモの両方が出ることを見る。ここが空になるのが「射影を広げすぎた」ときの最初の症状
- **メモ編集の競合表示**（`editMemo` → `toRevisionRowView`、本文込み）— `toRevisionSummaryRowView` の引数型だけを `MemoRevisionSummary` に変えるので、本文込みの経路が巻き添えになりうる。確認項目1 の application 統合テスト（`editMemo` の競合パス）が無改修で緑であることで確認する
- **ドキュメントの新規作成（P-09）** — 作成後に P-07 の一覧へ射影経由で現れることを、事前データ作成の手順5・6 がそのまま確認になっている。作成直後に一覧へ出なければ射影読みの述語（`status = 'active'`）が壊れている
- **トピックのアーカイブ表示（P-06 の「完了済み」セクション）** — `listTopics` は `includeArchived: true` で読み、画面側が畳む。射影は documents 側だけなのでトピック行の分類は変わらないはずだが、確認項目5 で3件すべてが「完了済み」に落ちていないことを見る
- **検索（P-11）・ゴミ箱（P-12）** — どちらもプレースホルダのままで、本 Issue の読み取り経路を持たない。確認対象外

# 動作確認計画 — Issue #2: タイムライン: メモ投稿・閲覧・絞り込み・日付ジャンプ

**Issue:** #2
**作成日:** 2026-08-26

---

**自動テストで閉じる基準は実機に展開しない。** AC-1（チェックリスト 96 行の実装）と AC-6 の索引整合の大半は、steps.md ステップ21〜24 が置く unit / integration テストが担保する。実機で見るのは、テストプロセスの中では観測できないもの — ブラウザ上の投稿から表示までの往復、日付見出しのグルーピングと Markdown 軽装飾、スクロール由来の追加読み込み、絞り込みと日付ジャンプの操作、そして **v1 をその場で拡張した DDL が実際に走った DO に載っているか** — に限る。

---

## 確認環境

このIssueの変更を確認するために必要な手順のみ記載（プロジェクト全体のセットアップは省略）。

**コマンドはすべてリポジトリルート（`/Users/hikaru/github.com/tuanemuy/fog`）で実行する。**

### 秘密の投入

`apps/web/.dev.vars` は既にこの作業コピーに存在する。無い場合のみ `apps/web/.dev.vars.example` をコピーし、`SESSION_SECRET`（32文字以上。空だと Worker が全リクエストを拒否する）と `DIRECTORY_ROUTING_SECRET`（サインアップ・ログインが読む）に値を入れる。

```bash
cp apps/web/.dev.vars.example apps/web/.dev.vars
openssl rand -base64 48    # SESSION_SECRET / DIRECTORY_ROUTING_SECRET の各値
```

**本 Issue は新しい秘密を増やさない。** `MAIL_PROVIDER_API_KEY` / `IDENTITY_MAIL_ENCRYPTION_KEY` / `PROVIDER_IDEMPOTENCY_KEY` は本 Issue の確認経路では読まれない。

### ローカル Durable Object 状態の破棄（**必須**）

```bash
rm -rf apps/web/.wrangler/state
```

`docs/runtime_cloudflare.md`「Discarding local DO state」の手順（専用の npm script は無い）。**本 Issue は `targetVersion` を上げず v1 の DDL を拡張する**（`memos` / `memo_revisions` / `search_entries` / `search_fts`）。既に v1 で初期化済みのローカル DO は `schema_version = 1` を持っているためゲートが v1 のステップを飛ばし、**追加した DDL が一度も発行されない**。破棄しないと「テーブルが無い」系のエラーになるか、静かに古いスキーマのまま動く。

### D1 マイグレーション

**不要。** README「Database migrations」のとおり、Durable Object のスキーマは各 DO の初回 RPC で遅延適用され、実行するコマンドは存在しない。`pnpm db:migrate`（D1）はランタイムが誰も読まないデータベースに対するもので、本 Issue の確認手順には含めない。

### 検証環境の起動

```bash
pnpm dev        # = dev:cf（vite dev --config vite.config.cloudflare.ts）→ http://localhost:3000
```

ビルド出力側で確認する場合:

```bash
pnpm build      # = build:cf
pnpm preview    # vite preview（起動ログに出る URL。APP_URL は wrangler.toml で 3000 に固定されているため og:url と食い違うが、README のとおりこれは想定内）
```

**`pnpm start`（`wrangler dev`）は使わない。** README「Development commands」のとおり、`wrangler` が TanStack Start の仮想モジュール（`#tanstack-start-entry` / `#tanstack-router-entry` / `tanstack-start-manifest:v`）を解決できず**現状 boot しない**（[#73](https://github.com/tuanemuy/fog/issues/73)）。

### 確認用アカウント

**シードスクリプトはこのリポジトリに存在しない。** `/signup` から作る。`spec/manual-tests/timeline.md` の前提に合わせ `test@example.com` / `password123` を使う。

### DO の中身を読む（確認項目8・エッジケース7 で使用）

`docs/runtime_cloudflare.md`「Reading what is inside a DO」の手順。**`sqlite3` はこのリポジトリの依存ではない** — 使う環境のパッケージマネージャで入れる。

```bash
# 1. locator → ファイルの対応表を作る（User Data DO は userId がそのまま name になる）
for f in apps/web/.wrangler/state/v3/do/*/*.sqlite; do
  printf '%s\t%s\n' "$(sqlite3 "$f" "SELECT name FROM __miniflare_do_name" 2>/dev/null)" "$f"
done

# 2. そのファイルのテーブル・索引を列挙する
sqlite3 <file> "SELECT name FROM sqlite_master WHERE type IN ('table','index') ORDER BY 1"
```

`__miniflare_do_name` だけを持つファイルは「stub は選ばれたが migration ゲートを通っていない DO」であり、異常ではない（同ドキュメントの注記）。

### 要確認

- **要確認: 投稿日時が過去のメモを Durable Object へ投入する手順。** `spec/manual-tests/timeline.md`「事前準備」3 は「開発環境ではテストユーザーの Durable Object へ投稿日時が過去のメモを直接投入する（DO 単位のシード投入、または開発用の RPC）」と書き、「**手段の実体は運用ドキュメントが定める**」としているが、`docs/runtime_cloudflare.md` が定めているのは DO の SQLite を**読む**手順だけで、書き込み・シード投入の手順は無い。npm script も無い。手段の用意は [#82](https://github.com/tuanemuy/fog/issues/82)（オープン）の持ち分。
  - **影響**: 複数日にまたがる日付見出しの確認（確認項目3 の一部）と、複数日をまたぐ日付ジャンプ（確認項目6 の一部）が実施できない。当日データだけで確認できる範囲を各項目に明記してあり、それを超える部分はスキップして実行記録に残す。
- **要確認: User Data DO の `schema_version` を診断エンドポイントから読む経路。** `GET /__diagnostics/schema-version` は `locator` に Identity Directory bucket の形式（`dir:g{世代}:b{番号}`）しか受け付けず、`userId` 形式は拒否される（`docs/runtime_cloudflare.md`）。User Data DO のスキーマ確認は上の `sqlite3` 経路で代替する（確認項目8）。

### デプロイ方法

**なし。** 本 Issue の確認はローカルで閉じる。README「Development commands」のとおり **request Worker は現状デプロイできない**（`pnpm deploy:<stage>` は `pnpm start` と同じ未解決の仮想モジュールで失敗する。[#73](https://github.com/tuanemuy/fog/issues/73)）。state Worker 単体の `pnpm deploy:staging:state` は成功するが、本 Issue が追加する DDL は DO の遅延マイグレーションで適用されるため、デプロイ手順に新しいコマンドは足さない。

---

## 確認項目

### 1. 静的ゲートと自動テストの通過

- **対応する受け入れ基準:** AC-1 / AC-6 / AC-7
- **検証手段:** api
- **目的:** 型・lint・format・テストの4つが実装後の全ファイルで通ること、TC-postMemo / TC-getTimeline / TC-jumpToDate / TC-showMemoInTimeline の 67 行と projection の統合テストが実際に走って緑であることを確認する
- **手順:**
  1. 型生成を先に走らせる（生成物が古いと DO 側の env が型無しになる）
     ```bash
     pnpm --filter @repo/web cf:types
     ```
  2. ```bash
     pnpm typecheck && pnpm lint:fix && pnpm format && pnpm test
     ```
- **期待結果:** 4 コマンドすべてが終了コード 0。`pnpm test`（= `test:unit` → `test:integration`）の出力に、新設した `packages/core/src/domain/memo/__tests__/`・`packages/core/src/application/memo/__tests__/`・`packages/core/src/adapters/cloudflare/search/__tests__/projection.integration.test.ts` の各スイートが現れ、いずれも failed 0
- **確認ポイント:** `schema.integration.test.ts` が緑であること（テーブル名の全リストを突き合わせるので、`USER_DATA_TABLES` への `memos` / `memo_revisions` / `search_entries` / `search_fts` の追記漏れはここで落ちる）。`lint:fix` が差分を生んだ場合はコミットに含めること

### 2. メモを投稿するとタイムライン最新位置に即座に出る

- **対応する受け入れ基準:** AC-2
- **検証手段:** browser
- **目的:** 投稿 → タイムスタンプ自動付与 → 最新位置への即時表示 → 入力欄クリア、という S-TL-01 の往復が成立することを確認する（`spec/manual-tests/timeline.md` TC-01 / TC-02 相当）
- **手順:**
  1. `pnpm dev` を起動し `http://localhost:3000/` を開く（未ログインなら `/login` へ飛ぶので `/signup` で `test@example.com` / `password123` を作る）
  2. タイムライン画面の投稿欄に `今日の気づきメモ` と入力する
  3. 投稿を実行する
  4. 続けて `2件目のメモ` と入力して投稿する
  5. ブラウザを再読み込み（F5）する
- **期待結果:** 手順3 で画面遷移やリロードなしにタイムライン最新位置（今日の日付見出しの先頭）へ `今日の気づきメモ` が現れ、投稿欄が空に戻る。表示されたメモに現在時刻が付いている。手順4 で `2件目のメモ` がその上に積まれる。手順5 の再読み込み後も 2 件とも残っている
- **確認ポイント:** 投稿ボタン押下から表示までに**画面全体のローディングが挟まらない**こと（楽観更新が効いていること）。送信中はボタンが無効化され進行表示が出ること。再読み込み後の並び順が楽観表示時と一致すること（楽観リストが再取得データへ正しく再ベースされている）

### 3. メモが新しい順に日付見出しでグルーピング表示される

- **対応する受け入れ基準:** AC-3
- **検証手段:** browser
- **目的:** 一覧の並び・日付見出し・Markdown 軽装飾・空状態・スケルトンという P-04 の表示契約を確認する（`spec/manual-tests/timeline.md` TC-03 相当）
- **手順:**
  1. 新しいシークレットウィンドウで別アカウントを作り、投稿前の `/` を見る（空状態の確認）
  2. 手順1 のウィンドウを閉じ、確認項目2 のアカウントに戻る
  3. 箇条書き（`- 項目A` / `- 項目B`）とコードブロック（``` で囲んだ行）を含むメモを 1 件投稿する
  4. `/settings` へ移動してから `/` へ戻る（クライアントナビゲーション経由の初期表示を見る）
- **期待結果:** 手順1 では「最初のメモを促す案内」が出る（メモ 0 件の空状態）。手順3 のメモは箇条書きとコードブロックとして整形表示される。手順4 では読み込み中にスケルトンが出てから実データに差し替わり、**レイアウトのずれ（表示がガタつく）が起きない**。メモは新しい順に並び、今日の日付見出し（例:「2026年8月26日」）の下にまとまっている
- **確認ポイント:** 出典導線（「→ ドキュメントX」）が**どのメモにも表示されないこと** — 本スライスは出典 0 件で検証する（plan.md スコープ）。knowledge 側が未実装なので導線が出たらそれは誤り。スケルトンの形が実 DOM と揃っていること（差し替わった瞬間に行の高さが変わらない）
- **備考:** **複数日にまたがる日付見出し**の確認は、過去日付のメモを投入する手段が無いため実施しない（確認環境「要確認」）。当日分の見出しが1つ出ることまでを確認範囲とし、スキップした旨を実行記録に残す

### 4. スクロールで過去分が追加読み込みされる

- **対応する受け入れ基準:** AC-3
- **検証手段:** browser
- **目的:** カーソルページングの継続が UI から駆動され、末尾ローディングと終端の停止が効くことを確認する（`spec/manual-tests/timeline.md` TC-04 相当）
- **手順:**
  1. 1 ページの既定件数（50 件）を超えるよう、`メモ連番テスト 001` 〜 `メモ連番テスト 060` を投稿する（同日でよい）
  2. `/` を再読み込みし、最下部までスクロールする
  3. さらにスクロールして全件を出し切る
- **期待結果:** 手順2 で末尾にローディング表示が出てから次の分が継ぎ足される。手順3 で最古のメモまで到達したらローディングが消え、それ以上読み込まれない。**連番に重複も欠落も無い**（001〜060 がちょうど1回ずつ現れる）
- **確認ポイント:** 追加読み込みの継ぎ目でスクロール位置が飛ばないこと。重複・欠落はカーソルの行値比較の誤りを示すので、連番を目視で通しで数えること
- **備考:** 60 件の投稿は投稿欄からの手作業になる（一括投入手段は無い。確認環境「要確認」）。件数を用意できなければ本項目はスキップし、実行記録に残す

### 5. キーワードで絞り込み、解除できる

- **対応する受け入れ基準:** AC-4
- **検証手段:** browser
- **目的:** 本文部分一致の絞り込みと解除が UI から駆動されることを確認する（`spec/manual-tests/timeline.md` TC-05 / TC-06 相当）
- **手順:**
  1. 本文に `検索対象キーワード` を含むメモを 2 件、含まないメモを 2 件投稿する
  2. 絞り込み欄に `検索対象キーワード` を入力して絞り込む
  3. 絞り込みを解除する
- **期待結果:** 手順2 で本文に一致する 2 件だけが表示され、含まない 2 件は消える。手順3 で全件表示に戻る
- **確認ポイント:** 絞り込み中もタイムラインの並び（新しい順）と日付見出しが保たれること。絞り込み状態が URL に載る実装なら、その URL を直接開いても同じ結果になること

### 6. 日付指定でその位置へジャンプできる

- **対応する受け入れ基準:** AC-4
- **検証手段:** browser
- **目的:** `jumpToDate` が UI から駆動され、返った両方向カーソルから閲覧を継続できることを確認する（`spec/manual-tests/timeline.md` TC-07 相当）
- **手順:**
  1. `/` を開き、日付指定 UI で**今日**を指定してジャンプする
  2. ジャンプ後の位置から上方向（新しい側）へスクロールする
  3. 下方向（古い側）へスクロールする
- **期待結果:** 手順1 で今日のメモの位置が初期ページとして表示される。手順2・手順3 のどちらへスクロールしても追加読み込みが働き、**重複・欠落なく**閲覧を継続できる
- **確認ポイント:** ジャンプ直後の表示がアンカー位置を含んでいること（アンカーが画面外に飛んでいない）。両方向のどちらか一方でしか読めない場合は `olderCursor` / `newerCursor` の配線漏れ
- **備考:** **複数日をまたぐジャンプ**（過去の特定日を指定してその日の位置へ飛ぶ）は、過去日付のメモを投入する手段が無いため実施しない（確認環境「要確認」）。当日データで確認できる範囲に限り、スキップした旨を実行記録に残す

### 7. 他画面からの位置指定遷移で該当メモへスクロール＋ハイライトされる

- **対応する受け入れ基準:** AC-5
- **検証手段:** browser
- **目的:** `showMemoInTimeline` の `targetState: "found"` 経路が UI に届き、ハイライトとスクロールが働くことを確認する
- **手順:**
  1. 確認項目4 で投稿した `メモ連番テスト 001`（最も古い側）の `id` を確認する（DevTools で該当要素の属性、または位置指定遷移の URL 生成元から取る）
  2. 位置指定遷移の URL（steps.md ステップ16 が定める形式）でタイムラインを開く
  3. 表示位置とハイライトを確認する
- **期待結果:** 対象メモを含む前後ページが表示され、対象メモの位置まで自動でスクロールし、ハイライト表示される。そこから上下どちらへもスクロールで閲覧を継続できる
- **確認ポイント:** ハイライトが対象メモ**だけ**に付いていること。対象が最古・最新のとき、その方向の追加読み込みが即座に終端になること

### 8. 投稿したメモが同一トランザクションで検索索引に入っている

- **対応する受け入れ基準:** AC-6
- **検証手段:** api
- **目的:** v1 に足した `search_entries` / `search_fts` が実際に走った DO に載っており、`MemoRepository.insert` が同じトランザクションで projection を書いていることを、実機の DO ファイルで確認する
- **前提:** 確認項目2 を実施済み（`今日の気づきメモ` が投稿されている）。`pnpm dev` を停止してから実行する（起動中のプロセスと同じ SQLite ファイルを読まない）
- **手順:**
  1. User Data DO のファイルを特定する（`name` が `userId` そのままの行）
     ```bash
     for f in apps/web/.wrangler/state/v3/do/*/*.sqlite; do
       printf '%s\t%s\n' "$(sqlite3 "$f" "SELECT name FROM __miniflare_do_name" 2>/dev/null)" "$f"
     done
     ```
  2. そのファイルのテーブル・索引を列挙する
     ```bash
     sqlite3 <file> "SELECT name FROM sqlite_master WHERE type IN ('table','index') ORDER BY 1"
     ```
  3. 本体行と索引行の件数を突き合わせる
     ```bash
     sqlite3 <file> "SELECT (SELECT count(*) FROM memos), (SELECT count(*) FROM memo_revisions), (SELECT count(*) FROM search_entries)"
     ```
  4. 全文索引から実際に引けることを確認する
     ```bash
     sqlite3 <file> "SELECT e.id FROM search_fts f JOIN search_entries e ON e.rowid = f.rowid WHERE search_fts MATCH '気づき'"
     ```
- **期待結果:**
  - 手順2 の出力に `memos` / `memo_revisions` / `search_entries` / `search_fts` の 4 テーブルと、`memos_timeline_idx` / `memos_trash_idx` / `memos_purge_idx` / `search_entries_id_uq` / `search_entries_topic_idx` / `search_entries_order_idx` の 6 索引が現れる
  - 手順3 の 3 つの件数が**すべて等しい**（投稿したメモ数と一致）。`search_entries` だけ少なければ projection の呼び忘れ
  - 手順4 が手順2 で投稿したメモの `id` を 1 行返す
- **確認ポイント:** 手順4 が 0 行なら、`search_entries` に行があっても **`search_fts` 側が同期していない**（external-content の書き方の誤り）。この壊れ方は例外を出さないので、件数の一致だけで満足しないこと

---

## エッジケース・異常系

### 1. 空文字・空白のみでは投稿できない

- **対応する受け入れ基準:** AC-2
- **検証手段:** browser
- **目的:** 空判定が UI と `MemoBody.create` の両方で効くことを確認する
- **手順:**
  1. 投稿欄を空のまま投稿しようとする
  2. 半角スペースだけ（`   `）を入力して投稿しようとする
  3. 改行だけを入力して投稿しようとする
- **期待結果:** いずれも投稿できない（ボタンが無効、またはエラー表示）。タイムラインに空のメモが増えない

### 2. 投稿失敗時に入力内容が失われない

- **対応する受け入れ基準:** AC-2
- **検証手段:** browser
- **目的:** S-TL-01 異常系「通信に失敗した場合、入力内容は失われず、失敗した旨とリトライ手段が表示される」を確認する
- **手順:**
  1. 投稿欄に `失敗テスト用メモ` と入力する
  2. DevTools の Network タブでオフライン（またはスロットリングで Offline）に切り替える
  3. 投稿を実行する
  4. オンラインに戻して再投稿する
- **期待結果:** 手順3 で失敗した旨が表示され、**入力内容 `失敗テスト用メモ` が投稿欄に残る**。楽観表示したメモがあればリストから取り消される。手順4 で正常に投稿できる
- **確認ポイント:** エラーメッセージが日本語であること（英語の生メッセージが出ていないこと）。楽観追加した行が失敗後もリストに残り続けないこと

### 3. 本文 10,000 文字ちょうどは通り、10,001 文字は弾かれる

- **対応する受け入れ基準:** AC-2
- **検証手段:** browser
- **目的:** `MemoBody` の上限がコードポイント数で判定され、境界のちょうどが許容されることを確認する
- **手順:**
  1. 10,000 文字の文字列を用意する（`python3 -c "print('あ' * 10000, end='')"` — `spec/manual-tests/timeline.md`「テストデータ」の手順）
  2. それを投稿欄に貼って投稿する
  3. 10,001 文字（`'あ' * 10001`）で同じことをする
- **期待結果:** 手順2 は正常に投稿される。手順3 は投稿できず、本文が長すぎる旨のエラーが表示される
- **確認ポイント:** 手順3 でメモが**作成されていない**こと（再読み込みして増えていない）

### 4. 絞り込み結果が 0 件のとき「見つからなかった」＋解除導線が出る

- **対応する受け入れ基準:** AC-4
- **検証手段:** browser
- **目的:** 0 件をエラーにせず空状態として表示する契約を確認する
- **手順:**
  1. 絞り込み欄にどのメモにも含まれない文字列（例: `zzz該当なしzzz`）を入力する
  2. 表示された解除導線を押す
- **期待結果:** 手順1 で「見つからなかった」旨と解除導線が表示される（エラー画面にならない）。手順2 で全件表示に戻る
- **確認ポイント:** メモ 0 件の空状態（「最初のメモを書く」案内）とは**別の表示**であること — 両者が同じ文言だと、絞り込み中であることがユーザーに伝わらない

### 5. メモが無い日付へジャンプすると前後で最も近い位置が出る

- **対応する受け入れ基準:** AC-4
- **検証手段:** browser
- **目的:** S-TL-03 エッジケース「指定した日付にメモがない場合、その日付の前後で最も近い位置が表示される」を確認する
- **手順:**
  1. どのメモよりも過去の日付（例: 1 年前）を指定してジャンプする
  2. どのメモよりも未来の日付（例: 1 年後）を指定してジャンプする
- **期待結果:** 手順1 では最古付近のメモの位置が表示される。手順2 では最新付近の位置が表示される。いずれもエラーにならず、空表示にもならない
- **確認ポイント:** 手順1 の後、古い側へさらにスクロールしても何も出ない（終端）こと。手順2 の後、新しい側が終端であること

### 6. 位置指定遷移で対象が不在なら通知して通常表示へフォールバックする

- **対応する受け入れ基準:** AC-5
- **検証手段:** browser
- **目的:** `targetState: "notFound"` がエラーではなく案内表示として扱われることを確認する（`spec/pages/index.md#P-04` の「指定メモ不在」状態）
- **手順:**
  1. 位置指定遷移の URL の ID 部分を、存在しない文字列（例: `does-not-exist`）に書き換えて開く
  2. 表示を確認する
- **期待結果:** 「見つからない」旨が通知され、**通常のタイムライン表示にフォールバックする**。エラー画面（`errorComponent`）にも 404 ページにもならない
- **確認ポイント:** フォールバック後のタイムラインが通常どおり操作できる（投稿・スクロール・絞り込みが効く）こと
- **備考:** `targetState: "trashed"` の分岐はソフトデリート（#7）が未実装のため実機で作れない。統合テスト（TC-showMemoInTimeline-007）で担保し、実機確認は行わない

### 7. 古いローカル DO 状態のまま起動すると新テーブルが来ないことを確認する（回帰の予防）

- **対応する受け入れ基準:** AC-6 / AC-1
- **検証手段:** api
- **目的:** v1 その場拡張の性質上、`rm -rf apps/web/.wrangler/state` を忘れると新 DDL が一度も発行されないことを確認し、確認環境の手順が必須であることを実地で裏付ける
- **手順:**
  1. `git stash`（または実装前のコミット）で本 Issue の変更を外した状態で `pnpm dev` を起動し、サインアップして DO を初期化する。サーバーを止める
  2. 変更を戻し（`git stash pop`）、**`rm -rf apps/web/.wrangler/state` を実行せずに** `pnpm dev` を起動し、ログインしてタイムラインを開く
  3. 手順2 の DO ファイルに対して確認項目8 の手順2 を実行する
  4. `rm -rf apps/web/.wrangler/state` してから `pnpm dev` を起動し、サインアップし直して手順3 を繰り返す
- **期待結果:** 手順3 の出力に `memos` / `search_entries` が**現れない**（`_meta.schema_version` が既に 1 なのでゲートが v1 を飛ばす）。手順4 の出力には 4 テーブルすべてが現れる
- **確認ポイント:** 手順2 のタイムライン表示で出るエラーが、`SystemError` として画面に伝わり **Worker がクラッシュしない**こと。この状態は開発環境固有であり、本番では「そのバージョンを理解するコードをデプロイする」ことが復旧手段である（`docs/runtime_cloudflare.md`）

---

## 既存機能への影響確認

- **`/`（タイムライン）のプレースホルダー置き換え** — これまで `apps/web/app/routes/_app/index.tsx` は空状態テキストだけだった。置き換え後も **未ログインで `/` を開くと `/login` へリダイレクトされる**こと、グローバルナビ（タイムライン / トピック / 検索 / ゴミ箱 / 設定）が引き続き表示され各項目へ遷移できることを確認する（確認項目2・3 の操作中に併せて見る）
- **User Data DO の v1 スキーマ拡張** — `applyV1` に 4 テーブルを追記するため、**サインアップ（`initializeAccount`）とログインが同じ初期化トランザクションを通る**。確認項目2 の冒頭でアカウントを新規作成し、`/settings` でメールアドレスと認証方式が表示され、ログアウト → 再ログインができることを確認する（identity 経路の回帰）
- **`UserDataUnitOfWorkContext` への `memoRepository` 追加** — 既存の `userSettingsRepository` / `accountStore` / `credentialLocatorStore` と `recordOperation` / `updateOperation` が同じコンテキスト上に残ることを、確認項目1 の `pnpm test` で担保する（`unitOfWork.integration.test.ts` / `durableObject.integration.test.ts`）
- **`search_entries` / `search_fts` の新設** — 索引が増えるぶん DO の書き込みコストと容量が増える（trigram は索引行数が最も多い部類）。本 Issue の確認では容量測定までは行わないが、確認項目4 で 60 件投稿した後に投稿の体感が明らかに遅くなっていないかを見る

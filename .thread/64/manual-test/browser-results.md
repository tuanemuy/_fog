# ブラウザ動作検証 観測ログ — Issue #64 credential-foundation-login

- 実行日: 2026-08-23
- 作業ディレクトリ: `/Users/hikaru/github.com/tuanemuy/fog`
- ブランチ: `issue/64/credential-foundation-login`
- サーバー: `pnpm dev` → http://localhost:3000（起動前に `rm -rf apps/web/.wrangler/state` 実施）
- 環境: Darwin / Node v24.14.1 / agent-browser 0.33.2

本ドキュメントは**観測結果のみ**を記録する。PASS / FAIL の判定は行わない。

## 使用アカウント

| メールアドレス | パスワード | 備考 |
| --- | --- | --- |
| `manual-test-64@example.com` | `TestPass1234` | 項目3 で作成。以降の全項目で使用 |
| `probe-ws-64@example.com` | `TestPass1234` | server function のリクエスト形式を捕捉するために作成（副作用として1件増えた） |

## 前提整備

`rm -rf apps/web/.wrangler/state` は D1 のローカル状態も一緒に消すため、起動後に `pnpm db:migrate` を実行して `users` 表を復元した（`0000_initial.sql` / `0001_drop_d1_outbox.sql` の2件を適用）。

---

## 項目2: schema v1 のまま3表が増え、Identity Directory bucket が初期化される

| # | 操作 | 期待結果 | 実際の観測 |
| --- | --- | --- | --- |
| 1 | `rm -rf apps/web/.wrangler/state` → `pnpm dev` | 起動する | Vite v8.1.5 ready、`http://localhost:3000/` で待受。`/` は 307 |
| 2 | `curl -s 'http://localhost:3000/__diagnostics/schema-version?locator=dir:g1:b0'` | `{"locator":"dir:g1:b0","schemaVersion":null}` | `{"locator":"dir:g1:b0","schemaVersion":null}`（**b0〜b15 の16個すべてが `schemaVersion: null`**） |
| 3 | `/signup` から `manual-test-64@example.com` / `TestPass1234` で登録 | 登録できる | 項目3 参照（登録成功） |
| 4 | 同じ診断を再度叩く | いずれかの bucket が `1`（`2` ではない） | **`{"locator":"dir:g1:b1","schemaVersion":1}`**。`b0` は `null` のまま。`b1` 以外の15個は `null` |

補足の観測（手順4 以降、他の項目の実行で追加された分）:

- `probe-ws-64@example.com` のサインアップ後 → `dir:g1:b5` が `1` になった
- `not-registered-64@example.com`（未登録）でのログイン試行後 → `dir:g1:b12` が `1` になった
- 最終的に `1` を返したのは `b1` / `b5` / `b12` の3個。すべて `1` で、`2` を返した bucket は無い

---

## 項目3: 新規登録が DO 経路で完走し、D1 の `users` が増えない

| # | 操作 | 期待結果 | 実際の観測 |
| --- | --- | --- | --- |
| 1 | 登録前の D1 行数 | — | `SELECT count(*) AS n FROM users;` → `{"n": 0}` |
| 2 | `/signup` を開く | サインアップ画面 | ページタイトル「アカウント登録」。snapshot: `heading "アカウント登録" [level=1]` / `textbox "メールアドレス" [required]` / `textbox "パスワード" [required]` / `button "登録する"` / `link "ログイン"`。**確認用パスワード欄は存在しない** |
| 3 | `manual-test-64@example.com` / `TestPass1234` で登録 | エラーにならずログイン済み画面へ遷移 | エラー表示なし、`errors` の出力は空。送信後 `get url` → `http://localhost:3000/`。snapshot に `heading "タイムライン" [level=1]`、`navigation "グローバルナビゲーション"`（`タイムライン` / `トピック` / `検索` / `ゴミ箱` / `設定`） |
| 4 | `/settings` を開く | 登録したメールアドレスがそのまま表示される | URL `http://localhost:3000/settings`、タイトル「設定」。本文に `メールアドレス` / `manual-test-64@example.com` / `認証方式` / `メールアドレスとパスワード` / `ログアウト` |
| 5 | 登録後の D1 行数 | 手順1 と同じ | `{"n": 0}`（**手順1 と同じ 0**） |
| — | ターミナルの DO 側例外ログ | 出ない | `error` / `exception` / `✘` を grep しても、Vite の型出力・CSRF 注意書き以外のヒット無し |

---

## 項目4: パスワードログインが到達性検査を通って成立する

| # | 操作 | 期待結果 | 実際の観測 |
| --- | --- | --- | --- |
| 1 | ログアウトする | 未ログイン | 新規ブラウザセッションのため開始時点で未ログイン。`/settings` を開くと `http://localhost:3000/login?redirect=%2Fsettings` へリダイレクトされ `heading "ログイン"` が出た |
| 2 | `manual-test-64@example.com` をそのまま入力してログイン | ログイン成功 | 送信後 `get url` → `http://localhost:3000/`。`heading "タイムライン" [level=1]` とグローバルナビゲーションが表示 |
| 3 | 大文字混在・前後空白付きの同じメールでログイン | ログイン成功 | **ブラウザ経由では前後空白を再現できなかった**（下記「観測が成立しなかった点」参照）。大文字混在のみ（`Manual-Test-64@Example.COM`）ではログイン成功、`get url` → `http://localhost:3000/`。<br>**前後空白付きは server function への直接 POST で観測**: `"  Manual-Test-64@Example.COM  "` / `TestPass1234` → **HTTP 200**、`set-cookie: fog_session=...; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`、レスポンス本文 `{"result":{"ok":true}}` 相当 |
| 4 | 未登録メール `not-registered-64@example.com` でログイン試行 | エラー表示 | `get url` は `http://localhost:3000/login` のまま。画面文言: **`メールアドレスまたはパスワードが正しくありません`** |
| 5 | 正しいメール + 誤パスワード `WrongPass9999` でログイン試行 | 手順4 と同一のエラー表示 | `get url` は `http://localhost:3000/login` のまま。画面文言: **`メールアドレスまたはパスワードが正しくありません`**。main 本文は `ログイン` / `メールアドレスまたはパスワードが正しくありません` / `メールアドレス` / `パスワード` / `ログイン` / `アカウント登録` / `パスワードを忘れた` |

### 手順4 と手順5 のエラー文言（原文）

手順4:

```
メールアドレスまたはパスワードが正しくありません
```

手順5:

```
メールアドレスまたはパスワードが正しくありません
```

両者は同一文字列（差分なし）。

### 応答時間

ブラウザ経由（送信 click + `wait --load networkidle` 区間、Time::HiRes 計測）:

- 手順4: 736 ms
- 手順5: 712 ms

server function への直接 POST（`curl -w time_total`、3往復）:

| 回 | 未登録メール | 誤パスワード |
| --- | --- | --- |
| 1 | 0.065479 s | 0.065016 s |
| 2 | 0.056533 s | 0.069289 s |
| 3 | 0.054505 s | 0.055079 s |

いずれも HTTP 422、レスポンス本文はバイト単位で同一:

```
kind="validation" / code="INVALID_CREDENTIALS" / message="Invalid email or password" / retryable=false
```

---

## 項目5: 設定画面が email と credentials 配列を表示する

| # | 操作 | 期待結果 | 実際の観測 |
| --- | --- | --- | --- |
| 1 | ログインして `/settings` を開く | 設定画面が表示される | URL `http://localhost:3000/settings`、タイトル「設定」。`heading "設定" [level=1]` / `heading "アカウント" [level=2]` |
| 2 | 表示されているメールアドレス | `manual-test-64@example.com` | `メールアドレス` / `manual-test-64@example.com` が表示 |
| 3 | パスワード変更フォーム（またはその導線） | 表示される | **無し**。main 内の操作可能要素は `button "ログアウト"` 1件のみ。`パスワード` の文字列は `認証方式` の値 `メールアドレスとパスワード` に含まれるのみ。パスワード変更のフォーム・リンク・ボタンは存在しない |
| 4 | SSO 連携の解除操作 | 0件 | `find text 解除 text` → `✗ No element found by text '解除'.`。main 全文に `解除` / `連携` / `Google` の語なし |
| 5 | ゴミ箱保持日数が `30` で表示される | `30` が表示される | **無し**。main 全文に `30` も `ゴミ箱` も `保持` も含まれない。`find text 30` のヒットは TanStack Router Devtools の `<style>` 要素内 CSS（`z-index:99999` 等）のみで設定画面の内容ではない |

`/settings` 本体の表示テキスト全文（`get text main`、原文）:

```
アカウント
メールアドレス
manual-test-64@example.com
認証方式
メールアドレスとパスワード
ログアウト
```

`/settings` の snapshot（操作可能要素）:

```
- link "fog" [ref=e1]
- navigation "グローバルナビゲーション" [ref=e2]
  - link "タイムライン" [ref=e5]
  - link "トピック" [ref=e6]
  - link "検索" [ref=e7]
  - link "ゴミ箱" [ref=e8]
  - link "設定" [ref=e9]
- heading "設定" [level=1, ref=e3]
- heading "アカウント" [level=2, ref=e10]
- button "ログアウト" [ref=e11]
- button "Open TanStack Router Devtools" [ref=e4]
```

`/settings/...` 配下のサブページへのリンクは0件（ページ内の `<a>` は `/` / `/topics` / `/search` / `/trash` / `/settings` のみ）。

---

## エッジ1: 未初期化の User Data DO へ到達したときに空 DO を作らない

| # | 操作 | 期待結果 | 実際の観測 |
| --- | --- | --- | --- |
| 1 | ログイン済みタブを残したまま `pnpm dev` を停止 | — | ログイン済みで `/settings` に `manual-test-64@example.com` が出ている状態でサーバー停止 |
| 2 | `rm -rf apps/web/.wrangler/state` | — | 実施（D1 も消えるため再起動後に `pnpm db:migrate` を実行） |
| 3 | `pnpm dev` 再起動（cookie は消さない） | — | 再起動後、`cookies get --json` で `fog_session`（`httpOnly: true`, `sameSite: Lax`, `path: /`）が残存していることを確認。再起動直後の診断は **b0〜b15 すべて `schemaVersion: null`** |
| 4 | 残しておいたタブで `/settings` を再読み込み | エラー扱い、または `/login` へリダイレクト。空の設定画面が描画されない | **`/login` へリダイレクトされた**。`get url` → `http://localhost:3000/login?redirect=%2F`。`get text main` → `ログイン` / `メールアドレス` / `パスワード` / `ログイン` / `アカウント登録` / `パスワードを忘れた`。**設定画面の内容（メールアドレス・認証方式・保持日数・ログアウト）は一切描画されていない**。<br>URL 直打ちで `/settings` を再度開いても `http://localhost:3000/login?redirect=%2Fsettings` へリダイレクトされ、同じログイン画面本文 |
| 5 | 診断エントリで bucket を確認 | `schemaVersion: null` | `{"locator":"dir:g1:b0","schemaVersion":null}`。**b0〜b15 の16個すべて `null`** |
| 5' | 手順4 の後にもう一度手順5 | `null` のまま | **b0〜b15 の16個すべて `null` のまま** |
| — | サーバーログ | — | 再起動後のログに `error` / `exception` / `uncaught` のヒット無し |

---

## エッジ2: 登録済みメールでの再登録が予約の獲得で弾かれる

| # | 操作 | 期待結果 | 実際の観測 |
| --- | --- | --- | --- |
| 1 | 同じメール `manual-test-64@example.com` で `/signup` から登録 | `EMAIL_ALREADY_REGISTERED` 相当の明示エラー（自動リンクなし） | `get url` は `http://localhost:3000/signup` のまま。画面文言 **`このメールアドレスは登録済みです`**、その直下に `link "このメールアドレスでログインする"` が出現。グローバルナビゲーションは表示されず（ログイン状態になっていない） |
| 2 | 大文字混在・前後空白付きの同じメールで登録 | 同じく明示エラー | **ブラウザ経由では前後空白を再現できず**、大文字混在のみ（`Manual-Test-64@Example.COM`）で送信 → 手順1 と同一の文言 **`このメールアドレスは登録済みです`** ＋ `link "このメールアドレスでログインする"`。`get url` は `http://localhost:3000/signup` のまま。<br>**前後空白付きは server function への直接 POST で観測**: `"  Manual-Test-64@Example.COM  "` → **HTTP 409**、`kind="conflict"` / `code="EMAIL_ALREADY_REGISTERED"` / `message="That credential is already registered"` / `retryable=false` |
| 3 | `manual-test-64@example.com` / `TestPass1234` で `/login` からログイン | ログインできる | `get url` → `http://localhost:3000/`。`heading "タイムライン" [level=1]` とグローバルナビゲーションが表示 |

手順1・2 の画面本文（原文、`read` 出力の該当部分）:

```
# アカウント登録

メールアドレス

このメールアドレスは登録済みです

このメールアドレスでログインする

パスワード8文字以上128文字以下

登録する

ログイン
```

手順表に記載のない要素として、エラー表示と同時に `このメールアドレスでログインする` というリンクが出る。

---

## エッジ3: ログアウト後に保護画面へ到達できない

| # | 操作 | 期待結果 | 実際の観測 |
| --- | --- | --- | --- |
| 1 | ログイン状態で `/settings` が開ける | 開ける | `get url` → `http://localhost:3000/settings`。`get text main` → `アカウント` / `メールアドレス` / `manual-test-64@example.com` / `認証方式` / `メールアドレスとパスワード` / `ログアウト` |
| 2 | ログアウトする | ログアウトされる | `button "ログアウト"` クリック後 `get url` → `http://localhost:3000/login`。main 本文はログイン画面 |
| 3a | ブラウザの戻る操作 | `/login` へリダイレクトされ、設定内容が1つも描画されない | `get url` → `http://localhost:3000/login?redirect=%2F`。main 本文は `ログイン` / `メールアドレス` / `パスワード` / `ログイン` / `アカウント登録` / `パスワードを忘れた`。`manual-test-64@example.com` / `認証方式` / `ログアウト` / `アカウント` / `メールアドレスとパスワード` は本文・snapshot のいずれにも出現しない。さらにもう一度 `back` すると `about:blank`（履歴先頭）に到達 |
| 3b | URL 直打ちで `/settings` | 同上 | `get url` → `http://localhost:3000/login?redirect=%2Fsettings`。main 本文は 3a と同一。設定画面の文言は1つも出現しない |

---

## 観測が成立しなかった点

**メールアドレスの「前後に空白」をブラウザの入力欄から送信することは再現できなかった。**

- 対象: 項目4 手順3、エッジ2 手順2
- 事象: メール入力欄は `type="email"` / `name="email"` のため、`fill @eN "  Manual-Test-64@Example.COM  "` の後の `get value` は `Manual-Test-64@Example.COM`（前後空白が落ちる）。`eval` で `input.type='text'` に変更してからネイティブ setter で代入する回避も試みたが、読み出し値は同じく `Manual-Test-64@Example.COM` だった
- 代替の観測: 該当の server function（`/_serverFn/...` への POST）へ、実際のフォーム送信と同じ本文形式で前後空白付きのメールを直接投げて観測した（上記の項目4 手順3 / エッジ2 手順2 に記載）

その他:

- 項目4 手順1 の「ログアウトする」は、新規ブラウザセッションのため開始時点で未ログインであり、ログアウト操作自体は実施していない
- 項目4 手順5 は手順4 のエラー画面のままフォームを入力し直して実施した（手順書が「ログアウト（またはそのまま）」を許容）
- 項目3 手順3 の「確認用パスワード欄があれば同じ値を入れる」は、サインアップ画面に確認用パスワード欄が存在しないため該当なし

## 環境に残した副作用

- Identity Directory DO / User Data DO: エッジ1 で `rm -rf apps/web/.wrangler/state` により全消去済み（`manual-test-64@example.com` / `probe-ws-64@example.com` はもう存在しない）
- D1: エッジ1 の後に `pnpm db:migrate` を再適用済み。`users` は0行
- サーバープロセス: 停止済み（`http://localhost:3000` 応答なし）
- agent-browser セッション: `close --all` 実施済み、残存プロセスも終了済み

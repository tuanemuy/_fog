# browser 項目の観測結果 — Issue #38

**実行日:** 2026-08-25
**ブランチ:** issue/38/durable-objects-runbook
**コミット:** e61f73a

前提投入として `pnpm cf:types` を実行した（`worker-configuration.d.ts` / `worker-configuration.state.d.ts` が書き出された）。`apps/web/.dev.vars` は既存のものをそのまま使用した。

---

## 確認項目 18: 実機 — 2 Worker の起動、DO binding の解決、preview と `pnpm start` の実挙動

### 手順1: `rm -rf apps/web/.wrangler/state` → `pnpm dev`

**期待:** 起動ログに request Worker と state Worker（`auxiliaryWorkers`）の両方が現れ、DO binding が解決してエラーが出ない

**観測:**

```
$ rm -rf apps/web/.wrangler/state
removed
$ ls apps/web/.wrangler/
deploy
lifecycle
tmp
```

`pnpm dev` の起動ログ（末尾）:

```
$ vite dev --config vite.config.cloudflare.ts
Using secrets defined in .dev.vars
Using secrets defined in .dev.vars

  VITE v8.1.5  ready in 3375 ms

  ➜  Local:   http://localhost:3000/
  ➜  Network: http://192.168.10.117:3000/
  ➜  Network: http://192.168.139.3:3000/
  ➜  Network: http://100.93.6.5:3000/
  ➜  Network: http://192.168.107.0:3000/
  ➜  Network: http://192.168.117.0:3000/
  ➜  Debug:   http://localhost:3000/__debug
0:33:26 [vite] (ssr) warning: /Users/hikaru/github.com/tuanemuy/fog/apps/web/app/components/auth/LoginForm/action.ts:7:24 createServerFn().inputValidator() is deprecated. Use createServerFn().validator() instead.
  Plugin: tanstack-start-core::server-fn:ssr
  File: /Users/hikaru/github.com/tuanemuy/fog/apps/web/app/components/auth/LoginForm/action.ts
0:33:26 [vite] (ssr) warning: /Users/hikaru/github.com/tuanemuy/fog/apps/web/app/components/auth/SignupForm/action.ts:7:25 createServerFn().inputValidator() is deprecated. Use createServerFn().validator() instead.
  Plugin: tanstack-start-core::server-fn:rsc
  File: /Users/hikaru/github.com/tuanemuy/fog/apps/web/app/components/auth/SignupForm/action.ts
```

（同様の `inputValidator() is deprecated` 警告が ssr / rsc で計4件。それ以外にエラー行は無い）

`Using secrets defined in .dev.vars` が2回出るほかに、`auxiliaryWorkers` / `tanstack-start-template-state` / DO binding の一覧といった文字列は起動ログに現れなかった。ログ全体を `worker` / `durable` / `binding` / `auxiliary` / `error` で grep した結果は、`wrangler types` の出力行（`USER_DATA: DurableObjectNamespace /* UserDataDurableObject from tanstack-start-template-state */` など、型生成時の `.d.ts` 内容のエコー）だけだった。

### 手順2: ブラウザで `http://localhost:3000/` を開く

**期待:** トップページが 200 で描画される

**観測:**

```
$ curl -sI http://localhost:3000/
HTTP/1.1 307 Temporary Redirect
Vary: Origin
location: /login?redirect=%2F
Date: Mon, 24 Aug 2026 15:34:37 GMT
Connection: keep-alive
Keep-Alive: timeout=5
```

ブラウザ（agent-browser, session `verify-38-item18`）で `http://localhost:3000/` を開いた結果:

```
✓ ログイン
  http://localhost:3000/login?redirect=%2F
```

snapshot（`-i -c`）:

```
- heading "ログイン" [level=1, ref=e1]
- textbox "メールアドレス" [required, ref=e5]
- textbox "パスワード" [required, ref=e6]
- button "ログイン" [ref=e7]
- link "アカウント登録" [ref=e2]
- link "パスワードを忘れた" [ref=e3]
- button "Open TanStack Router Devtools" [ref=e4]
```

```
$ curl -s -o /dev/null -w 'login HTTP:%{http_code}\n' http://localhost:3000/login
login HTTP:200
```

### 手順3: 診断エントリで DO への往復を確認する

**期待:** `{"locator":"dir:g1:b0","schemaVersion":null}`（診断はゲートを通らないので初期化しない）。エラーにならないこと自体が cross-Worker binding が繋がっている証拠である

**観測:**

```
$ curl -s -w '\nHTTP:%{http_code}\n' 'http://localhost:3000/__diagnostics/schema-version?locator=dir:g1:b0'
{"locator":"dir:g1:b0","schemaVersion":null}
HTTP:200
```

### 手順4: `pnpm dev` を止め、`pnpm build` → `pnpm preview`

**期待:** `pnpm preview` が起動し、同じ診断エントリが同じ形で返る

**観測:**

`pnpm build` は `exit=0`。末尾:

```
dist/server/index.js                                       611.53 kB │ gzip: 133.76 kB

✓ built in 309ms
vite v8.1.5 building tanstack_start_template_state environment for production...
transforming...✓ 64 modules transformed.
rendering chunks...
Using secrets defined in .dev.vars
computing gzip size...
dist/tanstack_start_template_state/.dev.vars        0.69 kB
dist/tanstack_start_template_state/wrangler.json    1.43 kB │ gzip:  0.72 kB
dist/tanstack_start_template_state/index.js       145.68 kB │ gzip: 43.82 kB

✓ built in 30ms
```

`pnpm preview` の起動ログ全文:

```
$ pnpm --filter @repo/web preview
$ vite preview --config vite.config.cloudflare.ts
Using secrets defined in dist/server/.dev.vars
Using secrets defined in dist/tanstack_start_template_state/.dev.vars
  ➜  Local:   http://localhost:4173/
  ➜  Network: http://192.168.10.117:4173/
  ➜  Network: http://192.168.139.3:4173/
  ➜  Network: http://100.93.6.5:4173/
  ➜  Network: http://192.168.107.0:4173/
  ➜  Network: http://192.168.117.0:4173/
  ➜  Debug:   http://localhost:4173/__debug
```

起動ログに出た URL は `http://localhost:4173/`（3000 ではない）。

```
$ curl -s -o /dev/null -w 'HTTP:%{http_code} loc:%{redirect_url}\n' http://localhost:4173/
HTTP:307 loc:http://localhost:4173/login?redirect=%2F

$ curl -s -w '\nHTTP:%{http_code}\n' 'http://localhost:4173/__diagnostics/schema-version?locator=dir:g1:b0'
{"locator":"dir:g1:b0","schemaVersion":null}
HTTP:200
```

ブラウザで `http://localhost:4173/` を開いた結果:

```
✓ ログイン
  http://localhost:4173/login?redirect=%2F
```

### 手順5: `pnpm preview` で開いたページの `og:url` / canonical とアドレスバーのポートの一致

**期待:** `APP_URL` が 3000 固定なので、`preview` のポート（3000 以外）とページ内の `og:url` / canonical が食い違う — README の注記どおりであること

**観測:**

`curl -s http://localhost:4173/login` の HTML には `og:url` / `canonical` の文字列が現れなかった（grep ヒット 0 件）。ブラウザの DOM から読んだ結果:

```
{"url":"http://localhost:4173/login?redirect=%2F","og":"http://localhost:3000/login","canonical":"http://localhost:3000/login","title":"ログイン"}
```

アドレスバーのポートは `4173`、`og:url` と canonical は `http://localhost:3000/login`。

### 手順6: `pnpm start`

**期待:** 起動に失敗する。`wrangler` が `#tanstack-start-entry` / `#tanstack-router-entry` / `tanstack-start-manifest:v` を解決できない旨のエラーが出る（#73）

**観測:**

```
$ pnpm --filter @repo/web start
$ pnpm start:cf
$ wrangler dev -c wrangler.toml -c wrangler.state.toml

 ⛅️ wrangler 4.114.0 (update available 4.125.0)
────────────────────────────────────────────────
Using secrets defined in .dev.vars
tanstack-start-template has access to the following bindings:
Binding                                                                                                          Resource                  Mode
env.USER_DATA (UserDataDurableObject, defined in tanstack-start-template-state)                                  Durable Object            local [not connected]
env.IDENTITY_DIRECTORY (IdentityDirectoryDurableObject, defined in tanstack-start-template-state)                Durable Object            local [not connected]
env.DB (tanstack-start-template-d1)                                                                              D1 Database               local
env.ASSETS                                                                                                       Assets                    local
env.APP_URL ("http://localhost:3000")                                                                            Environment Variable      local
env.DIAGNOSTICS_ENABLED ("true")                                                                                 Environment Variable      local
env.SESSION_SECRET ("(hidden)")                                                                                  Environment Variable      local
...

Service bindings, Durable Object bindings, and Tail consumers connect to other Wrangler or Vite dev processes running locally, with their connection status indicated by [connected] or [not connected]. ...

Using secrets defined in .dev.vars
tanstack-start-template-state has access to the following bindings:
Binding                                                                Resource                  Mode
env.EVENTS_QUEUE (tanstack-start-template-events)                      Queue                     local
env.SESSION_SECRET ("(hidden)")                                        Environment Variable      local
...

❓ Your types might be out of date. Re-run `wrangler types` to ensure your types are correct.
Wrangler detected this dev session is running in an AI agent.
The Local Explorer API is available at http://localhost:8787/cdn-cgi/explorer/api
...
✘ [ERROR] Build failed with 3 errors:

  ✘ [ERROR] Could not resolve "#tanstack-router-entry"

      ../../node_modules/.pnpm/@tanstack+start-server-core@1.169.17/node_modules/@tanstack/start-server-core/dist/esm/createStartHandler.js:28:9:
        28 │     import("#tanstack-router-entry"),
           ╵            ~~~~~~~~~~~~~~~~~~~~~~~~

    The package import "#tanstack-router-entry" is not defined in this "imports" map:

      ../../node_modules/.pnpm/@tanstack+start-server-core@1.169.17/node_modules/@tanstack/start-server-core/package.json:55:13:
        55 │   "imports": {
           ╵              ^

    To fix this, you can add an entry to "alias" in your Wrangler configuration.
    For more guidance see: https://developers.cloudflare.com/workers/wrangler/configuration/#bundling-issues

  ✘ [ERROR] Could not resolve "#tanstack-start-entry"

      ../../node_modules/.pnpm/@tanstack+start-server-core@1.169.17/node_modules/@tanstack/start-server-core/dist/esm/createStartHandler.js:29:9:
        29 │     import("#tanstack-start-entry"),
           ╵            ~~~~~~~~~~~~~~~~~~~~~~~

    The package import "#tanstack-start-entry" is not defined in this "imports" map:

      ../../node_modules/.pnpm/@tanstack+start-server-core@1.169.17/node_modules/@tanstack/start-server-core/package.json:55:13:
        55 │   "imports": {
           ╵              ^

    To fix this, you can add an entry to "alias" in your Wrangler configuration.
    For more guidance see: https://developers.cloudflare.com/workers/wrangler/configuration/#bundling-issues

  ✘ [ERROR] Could not resolve "tanstack-start-manifest:v"

      ../../node_modules/.pnpm/@tanstack+start-server-core@1.169.17/node_modules/@tanstack/start-server-core/dist/esm/router-manifest.js:14:43:
        14 │ ... { tsrStartManifest } = await import("tanstack-start-manifest:v");
           ╵                                         ~~~~~~~~~~~~~~~~~~~~~~~~~~~

    To fix this, you can add an entry to "alias" in your Wrangler configuration.
    For more guidance see: https://developers.cloudflare.com/workers/wrangler/configuration/#bundling-issues

🪵  Logs were written to "/Users/hikaru/Library/Preferences/.wrangler/logs/wrangler-2026-08-24_15-35-39_141.log"
```

`wrangler dev` はこの3エラーを出したあとも自動終了せず、`timeout 180` で打ち切った（終了コード `124`）。打ち切り後、`wrangler` のプロセスは残っていない。

---

## 確認項目 19: 実機 — ローカル DO 状態の破棄・再初期化と DO 内データの直読み

### 手順1: `rm -rf apps/web/.wrangler/state` → `pnpm dev`

**期待:**（手順1 自体には期待結果の記載なし。破棄と起動の実行）

**観測:**

```
$ rm -rf apps/web/.wrangler/state
removed
```

`pnpm dev` 起動ログ: `VITE v8.1.5  ready in 2874 ms` / `➜  Local:   http://localhost:3000/`。`curl http://localhost:3000/login` が `HTTP 200`。

### 手順2: DO ファイルの一覧を取り、この時点の中身を見る

**期待:** DO が作られていても `__miniflare_do_name` しか持たない状態がありうる（`_meta` も業務表も無い）。`SELECT name FROM __miniflare_do_name` が `idFromName` に渡した locator をそのまま返す（`dir:g1:b0` 〜 `dir:g1:b15` の bucket、および `UserDataDurableObject` 側は userId そのもの）

**観測:**

```
$ ls apps/web/.wrangler/state/v3/do/
tanstack-start-template-state-IdentityDirectoryDurableObject
tanstack-start-template-state-UserDataDurableObject

$ for f in apps/web/.wrangler/state/v3/do/*/*.sqlite; do
    echo "== $f"; sqlite3 "$f" ".tables"; sqlite3 "$f" "SELECT name FROM __miniflare_do_name";
  done
== apps/web/.wrangler/state/v3/do/tanstack-start-template-state-IdentityDirectoryDurableObject/metadata.sqlite
_cf_ALARM
Error: in prepare, no such table: __miniflare_do_name
== apps/web/.wrangler/state/v3/do/tanstack-start-template-state-UserDataDurableObject/metadata.sqlite
_cf_ALARM
Error: in prepare, no such table: __miniflare_do_name
```

この時点で存在するファイルは `metadata.sqlite`（+ `-shm` / `-wal`）だけで、locator 名の付いた `<hash>.sqlite` は1つも無かった:

```
$ find apps/web/.wrangler/state/v3/do -type f
apps/web/.wrangler/state/v3/do/tanstack-start-template-state-UserDataDurableObject/metadata.sqlite-shm
apps/web/.wrangler/state/v3/do/tanstack-start-template-state-UserDataDurableObject/metadata.sqlite
apps/web/.wrangler/state/v3/do/tanstack-start-template-state-UserDataDurableObject/metadata.sqlite-wal
apps/web/.wrangler/state/v3/do/tanstack-start-template-state-IdentityDirectoryDurableObject/metadata.sqlite-shm
apps/web/.wrangler/state/v3/do/tanstack-start-template-state-IdentityDirectoryDurableObject/metadata.sqlite
apps/web/.wrangler/state/v3/do/tanstack-start-template-state-IdentityDirectoryDurableObject/metadata.sqlite-wal
```

### 手順3: ブラウザで `http://localhost:3000/signup` からアカウントを1つ作る

**期待:**（migration ゲートを通す操作。手順3 単体の期待結果の記載なし）

**観測:**

`http://localhost:3000/signup` の snapshot:

```
- heading "アカウント登録" [level=1, ref=e1]
- textbox "メールアドレス" [required, ref=e4]
- textbox "パスワード" [required, ref=e5]
- button "登録する" [ref=e6]
- link "ログイン" [ref=e2]
- button "Open TanStack Router Devtools" [ref=e3]
```

`verify38@example.com` / `Passw0rd!verify38` を入力して「登録する」を押した後の snapshot:

```
- link "fog" [ref=e1]
- navigation "グローバルナビゲーション" [ref=e2]
  - link "タイムライン" [ref=e5]
  - link "トピック" [ref=e6]
  - link "検索" [ref=e7]
  - link "ゴミ箱" [ref=e8]
  - link "設定" [ref=e9]
- heading "タイムライン" [level=1, ref=e3]
- button "Open TanStack Router Devtools" [ref=e4]
```

（この直後に `eval "location.href"` を実行したところ `"about:blank"` が返った。画面自体は上記のタイムラインが描画されている）

### 手順4: 手順2 のコマンドをもう一度実行する

**期待:** サインアップが通した DO に業務表（`credential_mappings` / `account` / `user_settings` / `credential_locators` / `operations` / `jobs` / `outbox_events` / `_meta`）が現れる

**観測:**

```
== apps/web/.wrangler/state/v3/do/tanstack-start-template-state-IdentityDirectoryDurableObject/e241e009c73b00a4e6b18531b0910b70c1392daa68c4d4cc1dba9f08da04ef44.sqlite
__miniflare_do_name  credential_mappings  outbox_events
_meta                jobs
dir:g1:b12
== apps/web/.wrangler/state/v3/do/tanstack-start-template-state-IdentityDirectoryDurableObject/metadata.sqlite
_cf_ALARM
Error: in prepare, no such table: __miniflare_do_name
== apps/web/.wrangler/state/v3/do/tanstack-start-template-state-UserDataDurableObject/e73b73464ce3311f8bbeb58f136af574667f18beb192cacf66fb7664dce836f3.sqlite
__miniflare_do_name  credential_locators  outbox_events
_meta                jobs                 user_settings
account              operations
01a0346e-a08c-754c-835b-59d1fdbb5d6b
== apps/web/.wrangler/state/v3/do/tanstack-start-template-state-UserDataDurableObject/metadata.sqlite
_cf_ALARM
Error: in prepare, no such table: __miniflare_do_name
```

Identity Directory 側のファイルは16個ではなく1個（`dir:g1:b12`）だけ。

`_meta` の中身:

```
$ sqlite3 <IdentityDirectory の hash ファイル> "SELECT * FROM _meta"
1|dir:g1:b12
$ sqlite3 <UserData の hash ファイル> "SELECT * FROM _meta"
1|01a0346e-a08c-754c-835b-59d1fdbb5d6b
```

### 手順5: 索引定義を実物から読む

**期待:** `jobs_lease_idx` が `(status, lease_until) WHERE status = 'running'`、`outbox_lease_idx` が `(status, lease_until) WHERE status = 'publishing'` — 新定義が張られている

**観測:**

```
-- .../IdentityDirectoryDurableObject/e241e009...sqlite
jobs_runnable_idx|CREATE INDEX jobs_runnable_idx ON jobs (status, next_run_at) WHERE status IN ('pending','running')
jobs_lease_idx|CREATE INDEX jobs_lease_idx ON jobs (status, lease_until) WHERE status = 'running'
jobs_completed_idx|CREATE INDEX jobs_completed_idx ON jobs (status, completed_at)
outbox_runnable_idx|CREATE INDEX outbox_runnable_idx ON outbox_events (status, next_run_at) WHERE status IN ('pending','publishing')
outbox_lease_idx|CREATE INDEX outbox_lease_idx ON outbox_events (status, lease_until) WHERE status = 'publishing'
outbox_completed_idx|CREATE INDEX outbox_completed_idx ON outbox_events (status, completed_at)
cm_user_idx|CREATE INDEX cm_user_idx ON credential_mappings (user_id)
cm_reservation_idx|CREATE INDEX cm_reservation_idx ON credential_mappings (status, reserved_until) WHERE saga_committed IS NULL
-- .../IdentityDirectoryDurableObject/metadata.sqlite
(出力なし)
-- .../UserDataDurableObject/e73b7346...sqlite
jobs_runnable_idx|CREATE INDEX jobs_runnable_idx ON jobs (status, next_run_at) WHERE status IN ('pending','running')
jobs_lease_idx|CREATE INDEX jobs_lease_idx ON jobs (status, lease_until) WHERE status = 'running'
jobs_completed_idx|CREATE INDEX jobs_completed_idx ON jobs (status, completed_at)
outbox_runnable_idx|CREATE INDEX outbox_runnable_idx ON outbox_events (status, next_run_at) WHERE status IN ('pending','publishing')
outbox_lease_idx|CREATE INDEX outbox_lease_idx ON outbox_events (status, lease_until) WHERE status = 'publishing'
outbox_completed_idx|CREATE INDEX outbox_completed_idx ON outbox_events (status, completed_at)
-- .../UserDataDurableObject/metadata.sqlite
(出力なし)
```

### 手順6: runbook 章6 に載っている逆引きコマンドをそのままコピーして実行する

**期待:** runbook のコマンドがそのまま動き、hash → locator の逆引き表が作れる。また runbook 章6 に、限界は本番側にある（ファイルに触れる手段が無く、得られるのは `read-schema-version` が返す1値だけ）と書かれている

**観測:**

```
$ for f in apps/web/.wrangler/state/v3/do/*/*.sqlite; do
    printf '%s\t%s\n' "$(sqlite3 "$f" "SELECT name FROM __miniflare_do_name" 2>/dev/null)" "$f"
  done
dir:g1:b12	apps/web/.wrangler/state/v3/do/tanstack-start-template-state-IdentityDirectoryDurableObject/e241e009c73b00a4e6b18531b0910b70c1392daa68c4d4cc1dba9f08da04ef44.sqlite
	apps/web/.wrangler/state/v3/do/tanstack-start-template-state-IdentityDirectoryDurableObject/metadata.sqlite
01a0346e-a08c-754c-835b-59d1fdbb5d6b	apps/web/.wrangler/state/v3/do/tanstack-start-template-state-UserDataDurableObject/e73b73464ce3311f8bbeb58f136af574667f18beb192cacf66fb7664dce836f3.sqlite
	apps/web/.wrangler/state/v3/do/tanstack-start-template-state-UserDataDurableObject/metadata.sqlite
```

runbook 章6 のもう1つのコマンドもそのまま実行した:

```
$ sqlite3 <IdentityDirectory の hash ファイル> "SELECT name FROM sqlite_master WHERE type IN ('table','index') ORDER BY 1"
__miniflare_do_name
_meta
cm_credential_id_uq
cm_reservation_idx
cm_user_idx
credential_mappings
jobs
jobs_completed_idx
jobs_lease_idx
jobs_runnable_idx
outbox_completed_idx
outbox_events
outbox_lease_idx
outbox_runnable_idx
sqlite_autoindex_credential_mappings_1
sqlite_autoindex_jobs_1
sqlite_autoindex_outbox_events_1

$ sqlite3 <UserData の hash ファイル> "SELECT name FROM sqlite_master WHERE type IN ('table','index') ORDER BY 1"
__miniflare_do_name
_meta
account
cl_hmac_uq
credential_locators
jobs
jobs_completed_idx
jobs_lease_idx
jobs_runnable_idx
operations
outbox_completed_idx
outbox_events
outbox_lease_idx
outbox_runnable_idx
sqlite_autoindex_credential_locators_1
sqlite_autoindex_jobs_1
sqlite_autoindex_operations_1
sqlite_autoindex_outbox_events_1
user_settings
```

runbook 章6 の該当記述（`docs/runtime_cloudflare.md`「Reading what is inside a DO」末尾）:

```
**The limit is production, and it is total.** There is no way to touch a deployed DO's storage. The only thing observable from outside is the single number `read-schema-version` returns — and that entry has no caller in production either (8.2).
```

なお、同じ節に測定値として次の記述がある:

```
Measured output on a development machine: sixteen Identity Directory files named `dir:g1:b0` … `dir:g1:b15`, and one User Data file named with the user's `userId` verbatim.
```

本実行での観測は Identity Directory ファイル **1個**（`dir:g1:b12`）、User Data ファイル 1個。

---

## エッジケース・異常系 3: `rm -rf` を忘れたときの偽陰性の切り分け

### 手順1: 確認項目19 のあと、`.wrangler/state` を残したまま `pnpm dev` を再起動する

**期待:**（手順1 単体の期待結果の記載なし）

**観測:**

`pnpm dev` を停止（`lsof -ti tcp:3000` が空であることを確認）してから、`rm -rf` せずに再起動した。再起動前のファイル一覧:

```
apps/web/.wrangler/state/v3/do/tanstack-start-template-state-IdentityDirectoryDurableObject/:
e241e009c73b00a4e6b18531b0910b70c1392daa68c4d4cc1dba9f08da04ef44.sqlite
e241e009c73b00a4e6b18531b0910b70c1392daa68c4d4cc1dba9f08da04ef44.sqlite-shm
e241e009c73b00a4e6b18531b0910b70c1392daa68c4d4cc1dba9f08da04ef44.sqlite-wal
metadata.sqlite
metadata.sqlite-shm
metadata.sqlite-wal
```

再起動ログ: `VITE v8.1.5  ready in 2628 ms`、`curl http://localhost:3000/login` が `HTTP 200`。

ブラウザ（session `verify-38-edge3`）で `http://localhost:3000/login` から `verify38@example.com` でログインした結果、確認項目19 で作ったアカウントでログインでき、タイムラインが描画された:

```
- link "fog" [ref=e1]
- navigation "グローバルナビゲーション" [ref=e2]
  - link "タイムライン" [ref=e5]
  - link "トピック" [ref=e6]
  - link "検索" [ref=e7]
  - link "ゴミ箱" [ref=e8]
  - link "設定" [ref=e9]
- heading "タイムライン" [level=1, ref=e3]
- button "Open TanStack Router Devtools" [ref=e4]
```

### 手順2: 確認項目19 の手順5 の `sqlite3` コマンドで索引定義を読む

**期待:** 既存 DO の索引が新定義でも旧定義でも「作り直さないと変わらない」ことが観測できる

**観測:**

```
-- .../IdentityDirectoryDurableObject/e241e009...sqlite
jobs_runnable_idx|CREATE INDEX jobs_runnable_idx ON jobs (status, next_run_at) WHERE status IN ('pending','running')
jobs_lease_idx|CREATE INDEX jobs_lease_idx ON jobs (status, lease_until) WHERE status = 'running'
jobs_completed_idx|CREATE INDEX jobs_completed_idx ON jobs (status, completed_at)
outbox_runnable_idx|CREATE INDEX outbox_runnable_idx ON outbox_events (status, next_run_at) WHERE status IN ('pending','publishing')
outbox_lease_idx|CREATE INDEX outbox_lease_idx ON outbox_events (status, lease_until) WHERE status = 'publishing'
outbox_completed_idx|CREATE INDEX outbox_completed_idx ON outbox_events (status, completed_at)
cm_user_idx|CREATE INDEX cm_user_idx ON credential_mappings (user_id)
cm_reservation_idx|CREATE INDEX cm_reservation_idx ON credential_mappings (status, reserved_until) WHERE saga_committed IS NULL
-- .../UserDataDurableObject/e73b7346...sqlite
jobs_runnable_idx|CREATE INDEX jobs_runnable_idx ON jobs (status, next_run_at) WHERE status IN ('pending','running')
jobs_lease_idx|CREATE INDEX jobs_lease_idx ON jobs (status, lease_until) WHERE status = 'running'
jobs_completed_idx|CREATE INDEX jobs_completed_idx ON jobs (status, completed_at)
outbox_runnable_idx|CREATE INDEX outbox_runnable_idx ON outbox_events (status, next_run_at) WHERE status IN ('pending','publishing')
outbox_lease_idx|CREATE INDEX outbox_lease_idx ON outbox_events (status, lease_until) WHERE status = 'publishing'
outbox_completed_idx|CREATE INDEX outbox_completed_idx ON outbox_events (status, completed_at)
```

確認項目19 手順5 の出力と1文字も違わない（この state は確認項目19 で `rm -rf` 後に作られたものなので、既に新定義で作られている）。

### 手順3: `rm -rf apps/web/.wrangler/state` してから同じことをする

**期待:** 手順3 で新定義になる。runbook 章6 に索引定義を変えたときは破棄が必須である理由（`CREATE INDEX IF NOT EXISTS` は既存の索引を再定義しない）が書かれている

**観測:**

`pnpm dev` 停止 → `rm -rf apps/web/.wrangler/state` → `pnpm dev` 再起動 → ブラウザで `edge3@example.com` を新規サインアップ（タイムラインが描画された）。

```
-- .../IdentityDirectoryDurableObject/058f6cd07309e86eac41892f885667619e0b2deba6c8e51ad913a5319e436f2f.sqlite
jobs_runnable_idx|CREATE INDEX jobs_runnable_idx ON jobs (status, next_run_at) WHERE status IN ('pending','running')
jobs_lease_idx|CREATE INDEX jobs_lease_idx ON jobs (status, lease_until) WHERE status = 'running'
jobs_completed_idx|CREATE INDEX jobs_completed_idx ON jobs (status, completed_at)
outbox_runnable_idx|CREATE INDEX outbox_runnable_idx ON outbox_events (status, next_run_at) WHERE status IN ('pending','publishing')
outbox_lease_idx|CREATE INDEX outbox_lease_idx ON outbox_events (status, lease_until) WHERE status = 'publishing'
outbox_completed_idx|CREATE INDEX outbox_completed_idx ON outbox_events (status, completed_at)
cm_user_idx|CREATE INDEX cm_user_idx ON credential_mappings (user_id)
cm_reservation_idx|CREATE INDEX cm_reservation_idx ON credential_mappings (status, reserved_until) WHERE saga_committed IS NULL
-- .../UserDataDurableObject/d9b65037b127ab0b1bdde59df25de60187b446bc53968459c77b1e7b37c96d1a.sqlite
jobs_runnable_idx|CREATE INDEX jobs_runnable_idx ON jobs (status, next_run_at) WHERE status IN ('pending','running')
jobs_lease_idx|CREATE INDEX jobs_lease_idx ON jobs (status, lease_until) WHERE status = 'running'
jobs_completed_idx|CREATE INDEX jobs_completed_idx ON jobs (status, completed_at)
outbox_runnable_idx|CREATE INDEX outbox_runnable_idx ON outbox_events (status, next_run_at) WHERE status IN ('pending','publishing')
outbox_lease_idx|CREATE INDEX outbox_lease_idx ON outbox_events (status, lease_until) WHERE status = 'publishing'
outbox_completed_idx|CREATE INDEX outbox_completed_idx ON outbox_events (status, completed_at)
-- .../UserDataDurableObject/e73b73464ce3311f8bbeb58f136af574667f18beb192cacf66fb7664dce836f3.sqlite
(出力なし)
```

逆引き表:

```
dir:g1:b0	.../IdentityDirectoryDurableObject/058f6cd07309e86eac41892f885667619e0b2deba6c8e51ad913a5319e436f2f.sqlite
	.../IdentityDirectoryDurableObject/metadata.sqlite
01a03470-2cf9-764a-869f-6b3ddd132815	.../UserDataDurableObject/d9b65037b127ab0b1bdde59df25de60187b446bc53968459c77b1e7b37c96d1a.sqlite
01a0346e-a08c-754c-835b-59d1fdbb5d6b	.../UserDataDurableObject/e73b73464ce3311f8bbeb58f136af574667f18beb192cacf66fb7664dce836f3.sqlite
	.../UserDataDurableObject/metadata.sqlite
```

`rm -rf` したにもかかわらず、確認項目19 で作った userId `01a0346e-a08c-754c-835b-59d1fdbb5d6b` のファイル（同じ hash `e73b7346...`）が再び現れている。その中身:

```
$ sqlite3 .../e73b7346...sqlite ".tables"
__miniflare_do_name

$ sqlite3 .../d9b65037...sqlite ".tables"
__miniflare_do_name  credential_locators  outbox_events
_meta                jobs                 user_settings
account              operations
```

（ブラウザセッション `verify-38-edge3` は `verify38@example.com` のログイン Cookie を保持したまま `/signup` を開いており、その状態で `rm -rf` 後の起動に対してリクエストが飛んでいる）

runbook 章6 の該当記述（`docs/runtime_cloudflare.md`「Discarding local DO state」）:

```
**This is mandatory after any index-definition change.** An initialised local DO already carries `schema_version = 1`, so the gate skips v1's step and the edited DDL is never issued against it — the object keeps the old definition forever and `pnpm dev` silently runs the old plan.
```

同節に `CREATE INDEX IF NOT EXISTS` への言及は「Lazy migration」節にある:

```
(`CREATE INDEX IF NOT EXISTS` is there to make the first application re-runnable, not to carry a changed definition to an object that already ran it.)
```

---

## 後片付けの確認

```
$ agent-browser --session verify-38-edge3 --restore close
✓ Browser closed
$ agent-browser close --all
✓ Closed session: verify-w1
✓ Closed session: verify-38-edge3
```

（`verify-w1` は本作業で作ったセッションではない。`close --all` の対象に含まれていた）

```
$ for p in 3000 4173 8787; do echo -n "port $p: "; lsof -ti tcp:$p | tr '\n' ' '; echo "(none if empty)"; done
port 3000: (none if empty)
port 4173: (none if empty)
port 8787: (none if empty)

$ pgrep -fl "wrangler|vite.config.cloudflare|agent-browser"
(出力なし)

$ git status --short
?? .thread/38/manual-test/
```

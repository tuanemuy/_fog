# ブラウザ動作確認（再実行） — 確認項目19 / エッジケース3

実行日: 2026-08-25
ブランチ: `issue/38/durable-objects-runbook`
merge-base: `35038f8d120f3b85a656efcfa9889b435f403328`
対象: `.thread/38/testing.md` の「確認項目 19」および「エッジケース・異常系 3」のみ

本ファイルは**観測の記録のみ**である。合否判定は行わない。

## 前提の投入

`pnpm cf:types` 実行。末尾出力:

```
✨ Types written to worker-configuration.state.d.ts

📣 Remember to rerun 'wrangler types' after you change your wrangler.toml file.
```

`sqlite3 --version` → `3.51.0 2025-06-12 ...`
`agent-browser --version` → `agent-browser 0.33.2`

---

## 確認項目 19 — 実機 / ローカル DO 状態の破棄・再初期化と DO 内データの直読み

### 手順1: `rm -rf apps/web/.wrangler/state` → `pnpm dev`

- 期待: 手順として実行できること
- 観測:
  - `rm -rf apps/web/.wrangler/state` は無出力で終了（`git status --short` も無出力）
  - `pnpm dev` をバックグラウンド起動。`curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/signup` が 4 秒後に `200` を返した
  - 起動ログ末尾に次の警告が出ている（本項目の期待には無い観測）:

    ```
    1:10:29 [vite] (rsc) warning: /Users/hikaru/github.com/tuanemuy/fog/apps/web/app/components/auth/SignupForm/action.ts:7:25 createServerFn().inputValidator() is deprecated. Use createServerFn().validator() instead.
      Plugin: tanstack-start-core::server-fn:rsc
      File: /Users/hikaru/github.com/tuanemuy/fog/apps/web/app/components/auth/SignupForm/action.ts
    ```

### 手順2: DO ファイルの一覧と中身

- 期待: 正常な状態が2つあり、どちらでも良い。(a) `<hash>.sqlite` が1つも無く、`metadata.sqlite` だけが作られ `_cf_ALARM` しか持たず、`SELECT name FROM __miniflare_do_name` が `no such table: __miniflare_do_name` を返す。(b) `<hash>.sqlite` があっても `__miniflare_do_name` しか持たない
- 観測: `ls apps/web/.wrangler/state/v3/do/`

  ```
  tanstack-start-template-state-IdentityDirectoryDurableObject
  tanstack-start-template-state-UserDataDurableObject
  ```

  ループ出力（`<hash>.sqlite` は0個。`metadata.sqlite` のみ）:

  ```
  == apps/web/.wrangler/state/v3/do/tanstack-start-template-state-IdentityDirectoryDurableObject/metadata.sqlite
  _cf_ALARM
  Error: in prepare, no such table: __miniflare_do_name
  == apps/web/.wrangler/state/v3/do/tanstack-start-template-state-UserDataDurableObject/metadata.sqlite
  _cf_ALARM
  Error: in prepare, no such table: __miniflare_do_name
  ```

  （ループ全体の終了コードは 1。最後の `sqlite3` がエラー終了したため）

### 手順3: `http://localhost:3000/signup` からアカウントを1つ作る

- 期待: migration ゲートを通す操作ができること
- 観測（session `rerun-38-item19`、`--restore` 付き）:
  - `open http://localhost:3000/signup` → タイトル `アカウント登録`、URL `http://localhost:3000/signup`
  - snapshot:

    ```
    - heading "アカウント登録" [level=1, ref=e1]
    - textbox "メールアドレス" [required, ref=e4]
    - textbox "パスワード" [required, ref=e5]
    - button "登録する" [ref=e6]
    - link "ログイン" [ref=e2]
    ```

  - `item19-rerun@example.com` / `Passw0rd!rerun19` を入力して「登録する」をクリック → 遷移後の snapshot:

    ```
    - link "fog" [ref=e1]
    - navigation "グローバルナビゲーション" [ref=e2]
      - link "タイムライン" [ref=e5]
      - link "トピック" [ref=e6]
      - link "検索" [ref=e7]
      - link "ゴミ箱" [ref=e8]
      - link "設定" [ref=e9]
    - heading "タイムライン" [level=1, ref=e3]
    ```

  - 手順外の補助コマンド `eval "location.href"` は `"about:blank"` を返した（snapshot 側はタイムラインを表示している）

### 手順4: 手順2 のコマンドを再実行

- 期待: 業務表が2つの DO ファイルに分かれて現れる。Identity Directory 側に `credential_mappings` / `jobs` / `outbox_events` / `_meta`、User Data 側に `account` / `user_settings` / `credential_locators` / `operations` / `jobs` / `outbox_events` / `_meta`（どちらも `__miniflare_do_name` を併せ持つ）。`metadata.sqlite` は `_cf_ALARM` のみ
- 観測:

  ```
  == apps/web/.wrangler/state/v3/do/tanstack-start-template-state-IdentityDirectoryDurableObject/23bcfb4241b872e687d63c4b06cd7d9e39ffe62a1cd8d73c63467486d783f435.sqlite
  __miniflare_do_name  credential_mappings  outbox_events
  _meta                jobs
  dir:g1:b13
  == apps/web/.wrangler/state/v3/do/tanstack-start-template-state-IdentityDirectoryDurableObject/metadata.sqlite
  _cf_ALARM
  Error: in prepare, no such table: __miniflare_do_name
  == apps/web/.wrangler/state/v3/do/tanstack-start-template-state-UserDataDurableObject/ae21c4071bfafc5d576f247108a96c7301cfb9ae968b079b990f221ff6aeb087.sqlite
  __miniflare_do_name  credential_locators  outbox_events
  _meta                jobs                 user_settings
  account              operations
  01a03489-daef-711d-83e3-8866561eaa07
  == apps/web/.wrangler/state/v3/do/tanstack-start-template-state-UserDataDurableObject/metadata.sqlite
  _cf_ALARM
  Error: in prepare, no such table: __miniflare_do_name
  ```

### 手順5: 索引定義を実物から読む

- 期待: `jobs_lease_idx` が `(status, lease_until) WHERE status = 'running'`、`outbox_lease_idx` が `(status, lease_until) WHERE status = 'publishing'`
- 観測:

  ```
  jobs_runnable_idx|CREATE INDEX jobs_runnable_idx ON jobs (status, next_run_at) WHERE status IN ('pending','running')
  jobs_lease_idx|CREATE INDEX jobs_lease_idx ON jobs (status, lease_until) WHERE status = 'running'
  jobs_completed_idx|CREATE INDEX jobs_completed_idx ON jobs (status, completed_at)
  outbox_runnable_idx|CREATE INDEX outbox_runnable_idx ON outbox_events (status, next_run_at) WHERE status IN ('pending','publishing')
  outbox_lease_idx|CREATE INDEX outbox_lease_idx ON outbox_events (status, lease_until) WHERE status = 'publishing'
  outbox_completed_idx|CREATE INDEX outbox_completed_idx ON outbox_events (status, completed_at)
  cm_user_idx|CREATE INDEX cm_user_idx ON credential_mappings (user_id)
  cm_reservation_idx|CREATE INDEX cm_reservation_idx ON credential_mappings (status, reserved_until) WHERE saga_committed IS NULL
  jobs_runnable_idx|CREATE INDEX jobs_runnable_idx ON jobs (status, next_run_at) WHERE status IN ('pending','running')
  jobs_lease_idx|CREATE INDEX jobs_lease_idx ON jobs (status, lease_until) WHERE status = 'running'
  jobs_completed_idx|CREATE INDEX jobs_completed_idx ON jobs (status, completed_at)
  outbox_runnable_idx|CREATE INDEX outbox_runnable_idx ON outbox_events (status, next_run_at) WHERE status IN ('pending','publishing')
  outbox_lease_idx|CREATE INDEX outbox_lease_idx ON outbox_events (status, lease_until) WHERE status = 'publishing'
  outbox_completed_idx|CREATE INDEX outbox_completed_idx ON outbox_events (status, completed_at)
  ```

### 手順6: runbook 章6 の逆引きコマンドをそのままコピーして実行

- 期待: コマンドがそのまま動き、hash → locator の逆引き表が作れる。Identity Directory 側は1行（bucket は固定しない）、User Data 側は userId 1行。`metadata.sqlite` の行は名前が空欄
- 観測（`docs/runtime_cloudflare.md` 381-386 行のコードブロックをそのまま実行）:

  ```
  dir:g1:b13	apps/web/.wrangler/state/v3/do/tanstack-start-template-state-IdentityDirectoryDurableObject/23bcfb4241b872e687d63c4b06cd7d9e39ffe62a1cd8d73c63467486d783f435.sqlite
  	apps/web/.wrangler/state/v3/do/tanstack-start-template-state-IdentityDirectoryDurableObject/metadata.sqlite
  01a03489-daef-711d-83e3-8866561eaa07	apps/web/.wrangler/state/v3/do/tanstack-start-template-state-UserDataDurableObject/ae21c4071bfafc5d576f247108a96c7301cfb9ae968b079b990f221ff6aeb087.sqlite
  	apps/web/.wrangler/state/v3/do/tanstack-start-template-state-UserDataDurableObject/metadata.sqlite
  ```

  Identity Directory の `<hash>.sqlite` は1行（`dir:g1:b13`）、User Data の `<hash>.sqlite` は1行（`01a03489-daef-711d-83e3-8866561eaa07`）。`metadata.sqlite` の2行は名前欄が空。

### 追加の期待: runbook 章6 に「限界は本番側にある」と書かれていること

- 観測: `docs/runtime_cloudflare.md` 403 行

  ```
  **The limit is production, and it is total.** There is no way to touch a deployed DO's storage. The only thing observable from outside is the single number `read-schema-version` returns — and that entry has no caller in production either (8.2).
  ```

---

## エッジケース・異常系 3 — `rm -rf` を忘れたときの偽陰性の切り分け

### 手順1: 旧定義に戻す

- 期待: `grep` が出すのは旧定義（`ON jobs (lease_until)` / `ON outbox_events (lease_until)`）だけである
- 観測: `git checkout $(git merge-base main HEAD) -- packages/core/src/adapters/cloudflare/schema/plan.ts` 実行後の `grep -n "lease_idx ON" packages/core/src/adapters/cloudflare/schema/plan.ts`

  ```
  93:    `CREATE INDEX IF NOT EXISTS jobs_lease_idx ON jobs (lease_until) WHERE status = 'running'`,
  122:    `CREATE INDEX IF NOT EXISTS outbox_lease_idx ON outbox_events (lease_until) WHERE status = 'publishing'`,
  ```

  このときの `git status --short`:

  ```
  M  packages/core/src/adapters/cloudflare/schema/plan.ts
  ?? .thread/38/manual-test/browser-results-rerun.md
  ```

### 手順2: 旧定義で state を作る

- 期待: `rm -rf apps/web/.wrangler/state` → `pnpm dev` → ブラウザで signup できること
- 観測:
  - `rm -rf` 実行、`pnpm dev` 起動。`curl http://localhost:3000/signup` が 4 秒後に `200`
  - session `rerun-38-edge3`（`--restore` 付き）で `http://localhost:3000/signup` を開き、タイトル `アカウント登録`、URL `http://localhost:3000/signup`
  - `edge3-rerun@example.com` / `Passw0rd!edge3` で登録 → 遷移後 snapshot:

    ```
    - link "fog" [ref=e1]
    - navigation "グローバルナビゲーション" [ref=e2]
      - link "タイムライン" [ref=e5]
      ...
    - heading "タイムライン" [level=1, ref=e3]
    ```

### 手順3: 確認項目19 手順5 の `sqlite3` コマンドで索引定義を読む

- 期待: 作られた DO の索引が旧定義（`jobs_lease_idx ... ON jobs (lease_until) WHERE status = 'running'` / `outbox_lease_idx ... ON outbox_events (lease_until) WHERE status = 'publishing'`）である
- 観測:

  ```
  jobs_runnable_idx|CREATE INDEX jobs_runnable_idx ON jobs (status, next_run_at) WHERE status IN ('pending','running')
  jobs_lease_idx|CREATE INDEX jobs_lease_idx ON jobs (lease_until) WHERE status = 'running'
  jobs_completed_idx|CREATE INDEX jobs_completed_idx ON jobs (status, completed_at)
  outbox_runnable_idx|CREATE INDEX outbox_runnable_idx ON outbox_events (status, next_run_at) WHERE status IN ('pending','publishing')
  outbox_lease_idx|CREATE INDEX outbox_lease_idx ON outbox_events (lease_until) WHERE status = 'publishing'
  outbox_completed_idx|CREATE INDEX outbox_completed_idx ON outbox_events (status, completed_at)
  cm_user_idx|CREATE INDEX cm_user_idx ON credential_mappings (user_id)
  cm_reservation_idx|CREATE INDEX cm_reservation_idx ON credential_mappings (status, reserved_until) WHERE saga_committed IS NULL
  jobs_runnable_idx|CREATE INDEX jobs_runnable_idx ON jobs (status, next_run_at) WHERE status IN ('pending','running')
  jobs_lease_idx|CREATE INDEX jobs_lease_idx ON jobs (lease_until) WHERE status = 'running'
  jobs_completed_idx|CREATE INDEX jobs_completed_idx ON jobs (status, completed_at)
  outbox_runnable_idx|CREATE INDEX outbox_runnable_idx ON outbox_events (status, next_run_at) WHERE status IN ('pending','publishing')
  outbox_lease_idx|CREATE INDEX outbox_lease_idx ON outbox_events (lease_until) WHERE status = 'publishing'
  outbox_completed_idx|CREATE INDEX outbox_completed_idx ON outbox_events (status, completed_at)
  ```

### 手順4: `pnpm dev` を止め、新定義へ戻す

- 期待: `git status --short` で `plan.ts` に差分が残っていないこと
- 観測:
  - `pkill -f "vite.config.cloudflare"` 実行（バックグラウンドジョブは exit code 143 で終了）、ポート3000 解放
  - `git checkout HEAD -- packages/core/src/adapters/cloudflare/schema/plan.ts` 実行後の `git status --short`:

    ```
    ?? .thread/38/manual-test/browser-results-rerun.md
    ```

    （`plan.ts` の行は無い）
  - 参考: 戻した後の `grep -n "lease_idx ON" packages/core/src/adapters/cloudflare/schema/plan.ts`

    ```
    120:    `CREATE INDEX IF NOT EXISTS jobs_lease_idx ON jobs (status, lease_until) WHERE status = 'running'`,
    149:    `CREATE INDEX IF NOT EXISTS outbox_lease_idx ON outbox_events (status, lease_until) WHERE status = 'publishing'`,
    ```

### 手順5: `.wrangler/state` を残したまま `pnpm dev` を再起動し、手順2 のアカウントでログインして索引定義を読む

- 期待: 新しいコードで起動してログインしても索引定義は旧定義のままである。エラーも警告も出ない
- 観測:
  - `.wrangler/state` は削除せずに `pnpm dev` を再起動。`curl http://localhost:3000/login` が 4 秒後に `200`
  - session `rerun-38-edge3` で `cookies clear` を実行してから `http://localhost:3000/login` を開く（signup で得たログイン状態を落とし、ログイン操作を実施するため）。タイトル `ログイン`、URL `http://localhost:3000/login`、snapshot:

    ```
    - heading "ログイン" [level=1, ref=e1]
    - textbox "メールアドレス" [required, ref=e5]
    - textbox "パスワード" [required, ref=e6]
    - button "ログイン" [ref=e7]
    ```

  - `edge3-rerun@example.com` / `Passw0rd!edge3` でログイン → 遷移後 snapshot に `heading "タイムライン" [level=1, ref=e3]`
  - 索引定義（手順3 と同じコマンド）:

    ```
    jobs_runnable_idx|CREATE INDEX jobs_runnable_idx ON jobs (status, next_run_at) WHERE status IN ('pending','running')
    jobs_lease_idx|CREATE INDEX jobs_lease_idx ON jobs (lease_until) WHERE status = 'running'
    jobs_completed_idx|CREATE INDEX jobs_completed_idx ON jobs (status, completed_at)
    outbox_runnable_idx|CREATE INDEX outbox_runnable_idx ON outbox_events (status, next_run_at) WHERE status IN ('pending','publishing')
    outbox_lease_idx|CREATE INDEX outbox_lease_idx ON outbox_events (lease_until) WHERE status = 'publishing'
    outbox_completed_idx|CREATE INDEX outbox_completed_idx ON outbox_events (status, completed_at)
    cm_user_idx|CREATE INDEX cm_user_idx ON credential_mappings (user_id)
    cm_reservation_idx|CREATE INDEX cm_reservation_idx ON credential_mappings (status, reserved_until) WHERE saga_committed IS NULL
    jobs_runnable_idx|CREATE INDEX jobs_runnable_idx ON jobs (status, next_run_at) WHERE status IN ('pending','running')
    jobs_lease_idx|CREATE INDEX jobs_lease_idx ON jobs (lease_until) WHERE status = 'running'
    jobs_completed_idx|CREATE INDEX jobs_completed_idx ON jobs (status, completed_at)
    outbox_runnable_idx|CREATE INDEX outbox_runnable_idx ON outbox_events (status, next_run_at) WHERE status IN ('pending','publishing')
    outbox_lease_idx|CREATE INDEX outbox_lease_idx ON outbox_events (lease_until) WHERE status = 'publishing'
    outbox_completed_idx|CREATE INDEX outbox_completed_idx ON outbox_events (status, completed_at)
    ```

  - 画面上にエラー表示は無し。サーバーログ末尾に出ていたのは既知の deprecation 警告のみ:

    ```
    1:12:53 [vite] (rsc) warning: /Users/hikaru/github.com/tuanemuy/fog/apps/web/app/components/auth/LoginForm/action.ts?tss-serverfn-split:7:24 createServerFn().inputValidator() is deprecated. Use createServerFn().validator() instead.
      Plugin: tanstack-start-core::server-fn:rsc
      File: /Users/hikaru/github.com/tuanemuy/fog/apps/web/app/components/auth/LoginForm/action.ts?tss-serverfn-split
    ```

### 手順6: `rm -rf apps/web/.wrangler/state` → `pnpm dev` → 新規サインアップ → 索引定義を読む

- 期待: 新定義（`(status, lease_until)`）になる
- 観測:
  - `pnpm dev` を止め、`rm -rf apps/web/.wrangler/state` 実行、`pnpm dev` 再起動。`curl http://localhost:3000/signup` が 6 秒後に `200`
  - session `rerun-38-edge3` で `cookies clear` → `http://localhost:3000/signup` → `edge3-fresh@example.com` / `Passw0rd!edge3b` で登録 → 遷移後 snapshot に `heading "タイムライン" [level=1, ref=e3]`
  - 索引定義:

    ```
    jobs_runnable_idx|CREATE INDEX jobs_runnable_idx ON jobs (status, next_run_at) WHERE status IN ('pending','running')
    jobs_lease_idx|CREATE INDEX jobs_lease_idx ON jobs (status, lease_until) WHERE status = 'running'
    jobs_completed_idx|CREATE INDEX jobs_completed_idx ON jobs (status, completed_at)
    outbox_runnable_idx|CREATE INDEX outbox_runnable_idx ON outbox_events (status, next_run_at) WHERE status IN ('pending','publishing')
    outbox_lease_idx|CREATE INDEX outbox_lease_idx ON outbox_events (status, lease_until) WHERE status = 'publishing'
    outbox_completed_idx|CREATE INDEX outbox_completed_idx ON outbox_events (status, completed_at)
    cm_user_idx|CREATE INDEX cm_user_idx ON credential_mappings (user_id)
    cm_reservation_idx|CREATE INDEX cm_reservation_idx ON credential_mappings (status, reserved_until) WHERE saga_committed IS NULL
    jobs_runnable_idx|CREATE INDEX jobs_runnable_idx ON jobs (status, next_run_at) WHERE status IN ('pending','running')
    jobs_lease_idx|CREATE INDEX jobs_lease_idx ON jobs (status, lease_until) WHERE status = 'running'
    jobs_completed_idx|CREATE INDEX jobs_completed_idx ON jobs (status, completed_at)
    outbox_runnable_idx|CREATE INDEX outbox_runnable_idx ON outbox_events (status, next_run_at) WHERE status IN ('pending','publishing')
    outbox_lease_idx|CREATE INDEX outbox_lease_idx ON outbox_events (status, lease_until) WHERE status = 'publishing'
    outbox_completed_idx|CREATE INDEX outbox_completed_idx ON outbox_events (status, completed_at)
    ```

### 追加の期待: 症状の理由が runbook 章6 に書かれている

- 期待: 2本の `git grep` がヒットすること
- 観測:

  ```
  $ git grep -n "mandatory after any index-definition change" -- docs/runtime_cloudflare.md
  docs/runtime_cloudflare.md:363:**This is mandatory after any index-definition change.** An initialised local DO already carries `schema_version = 1`, so the gate skips v1's step and the edited DDL is never issued against it — the object keeps the old definition forever and `pnpm dev` silently runs the old plan.

  $ git grep -n "the gate skips every step whose" -- docs/runtime_cloudflare.md
  docs/runtime_cloudflare.md:338:... **If a v1 DO does turn out to exist, an edit to v1's DDL never reaches it: the gate skips every step whose `version` is at or below the stored `schema_version`, so the statement is not executed at all.** ...
  ```

### 追加の期待: 同じ主張がコード側でも担保されている

- 観測:

  ```
  $ git grep -n "step.version <= meta.schema_version" -- packages/core/src/adapters/cloudflare/migrationGate.ts
  packages/core/src/adapters/cloudflare/migrationGate.ts:144:    if (step.version <= meta.schema_version) continue;
  ```

---

## 後片付け

- `pkill -f "vite.config.cloudflare"` 実行後: `pgrep -fl "vite.config.cloudflare"` → `no vite processes`
- `agent-browser --session rerun-38-item19 --restore close` → `✓ Browser closed`
- `agent-browser --session rerun-38-edge3 --restore close` → `✓ Browser closed`、`agent-browser close --all` → `✓ Closed session: rerun-38-edge3`
- `pgrep -fl "agent-browser"` → `no agent-browser processes`
- `lsof -ti:3000` → `port 3000 free`
- 最終 `git status --short`:

  ```
  ?? .thread/38/manual-test/browser-results-rerun.md
  ```

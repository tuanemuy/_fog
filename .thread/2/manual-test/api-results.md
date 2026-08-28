# API / 静的検証の観測記録

- リポジトリ: `/Users/hikaru/github.com/tuanemuy/fog`
- ブランチ: `issue/2/timeline-memo-post-browse`（PR #88）
- 実行日: 2026-08-26
- `sqlite3`: `/usr/bin/sqlite3` / `3.51.0 2025-06-12 13:14:41 f0ca7bba1c5e232e5d279fad6338121ab55af0c8c68c84cdfb18ba5114dcaapl (64-bit)`
- 記録方針: 合否判定は書かない。期待結果と実際の出力を並べて記録する。

## 項目A: 投稿したメモが同一トランザクションで検索索引に入っている

### 手順1: User Data DO のファイル特定

コマンド:

```bash
for f in apps/web/.wrangler/state/v3/do/*/*.sqlite; do
  printf '%s\t%s\n' "$(sqlite3 "$f" "SELECT name FROM __miniflare_do_name" 2>/dev/null)" "$f"
done
```

実際の出力:

```
dir:g1:b3	apps/web/.wrangler/state/v3/do/tanstack-start-template-state-IdentityDirectoryDurableObject/e5d5dbf3515ec06e1e2b6d04ff4dac1382012b016749575d168aaf59e604294e.sqlite
	apps/web/.wrangler/state/v3/do/tanstack-start-template-state-IdentityDirectoryDurableObject/metadata.sqlite
01a03bcb-06f6-72dd-87bd-ea25a1de7949	apps/web/.wrangler/state/v3/do/tanstack-start-template-state-UserDataDurableObject/46f249c05ba90e56135fc958cd66b7ee3be09431c737ccbdda6fcf43ba301c0e.sqlite
01a03bc8-0021-71ac-bac3-8e6a8cc422c5	apps/web/.wrangler/state/v3/do/tanstack-start-template-state-UserDataDurableObject/e8e44aafa051959d7dd17bc256d0495ed418f3eed6af040bdebc6385983fe9e9.sqlite
	apps/web/.wrangler/state/v3/do/tanstack-start-template-state-UserDataDurableObject/metadata.sqlite
```

観測: `name` が `userId` そのままの User Data DO が**2件**存在した（`dir:g1:b3` は Identity Directory DO、`metadata.sqlite` は `__miniflare_do_name` を持たず空欄）。以下、両方について手順2〜4を実行した。

- DO-1 = `01a03bcb-06f6-72dd-87bd-ea25a1de7949`（`46f249c0...sqlite`）
- DO-2 = `01a03bc8-0021-71ac-bac3-8e6a8cc422c5`（`e8e44aaf...sqlite`）

### 手順2: テーブル・索引の列挙

コマンド: `sqlite3 <file> "SELECT name FROM sqlite_master WHERE type IN ('table','index') ORDER BY 1"`

DO-1（`46f249c0...`）実際の出力:

```
__miniflare_do_name
_meta
account
cl_hmac_uq
credential_locators
jobs
jobs_completed_idx
jobs_lease_idx
jobs_runnable_idx
memo_revisions
memos
memos_purge_idx
memos_timeline_idx
memos_trash_idx
operations
outbox_completed_idx
outbox_events
outbox_lease_idx
outbox_runnable_idx
search_entries
search_entries_id_uq
search_entries_order_idx
search_entries_topic_idx
search_fts
search_fts_config
search_fts_data
search_fts_docsize
search_fts_idx
sqlite_autoindex_credential_locators_1
sqlite_autoindex_jobs_1
sqlite_autoindex_memo_revisions_1
sqlite_autoindex_memos_1
sqlite_autoindex_operations_1
sqlite_autoindex_outbox_events_1
user_settings
```

DO-2（`e8e44aaf...`）実際の出力: **DO-1 と完全に同一の 35 行**（上と同じ一覧）。

期待結果との対応（期待は「4 テーブル + 6 索引が現れる」）:

| 期待する名前 | 出力に現れたか（DO-1 / DO-2） |
| --- | --- |
| `memos` | あり / あり |
| `memo_revisions` | あり / あり |
| `search_entries` | あり / あり |
| `search_fts` | あり / あり |
| `memos_timeline_idx` | あり / あり |
| `memos_trash_idx` | あり / あり |
| `memos_purge_idx` | あり / あり |
| `search_entries_id_uq` | あり / あり |
| `search_entries_topic_idx` | あり / あり |
| `search_entries_order_idx` | あり / あり |

### 手順3: 本体行と索引行の件数の突き合わせ

コマンド: `sqlite3 <file> "SELECT (SELECT count(*) FROM memos), (SELECT count(*) FROM memo_revisions), (SELECT count(*) FROM search_entries)"`

- 期待結果: 3 つの件数がすべて等しい
- DO-1 実際の出力: `0|0|0`
- DO-2 実際の出力: `75|75|75`

参考（手順に無い追加観測）: DO-2 の `SELECT count(*) FROM search_fts` は `75`。

### 手順4: 全文索引から実際に引けること

コマンド: `sqlite3 <file> "SELECT e.id FROM search_fts f JOIN search_entries e ON e.rowid = f.rowid WHERE search_fts MATCH '気づき'"`

- 期待結果: 1 行以上（投稿したメモの `id`）を返す
- DO-1 実際の出力: 出力なし（0 行。`memos` も 0 件）
- DO-2 実際の出力:

```
01a03bc8-48b3-7144-85c1-2c220bf243a5
```

### 手順に無い追加観測

`_meta` の内容（`SELECT * FROM _meta`）:

- DO-1: `1|01a03bcb-06f6-72dd-87bd-ea25a1de7949`
- DO-2: `1|01a03bc8-0021-71ac-bac3-8e6a8cc422c5`

`account` テーブルは両 DO とも 1 行・`status=active`・`deleted_at` 空。`account` に email 列は無いため、どちらが `test@example.com` かは User Data DO 側だけでは判別できない。メモ 75 件を持つのは DO-2。

## 項目B: 静的ゲートと自動テストの通過

### 実行したコマンドと終了コード

| # | コマンド | 終了コード |
| --- | --- | --- |
| 1 | `pnpm --filter @repo/web cf:types` | `0` |
| 2 | `pnpm typecheck` | `0` |
| 3 | `pnpm lint:fix` | `0` |
| 4 | `pnpm format` | `0` |
| 5 | `pnpm test` | `0` |

期待結果は「4 コマンドすべてが終了コード 0」。手順書の `pnpm typecheck && pnpm lint:fix && pnpm format && pnpm test` は、個別の終了コードを記録するため 4 つに分けて逐次実行した。

### 各コマンドの出力（末尾）

`pnpm --filter @repo/web cf:types`:

```
✨ Types written to worker-configuration.state.d.ts
```

（`wrangler 4.114.0 (update available 4.126.0)` の告知あり。生成された `worker-configuration.state.d.ts` は git 上で差分なし。）

`pnpm typecheck`:

```
$ tsgo && pnpm -r typecheck
Scope: 3 of 4 workspace projects
packages/core typecheck$ tsgo
infra/cloudflare/pulumi typecheck$ tsc --noEmit
packages/core typecheck: Done
infra/cloudflare/pulumi typecheck: Done
apps/web typecheck$ tsgo && tsgo -p tsconfig.state.json
apps/web typecheck: Done
```

`pnpm lint:fix`:

```
$ biome check --write
Checked 262 files in 267ms. No fixes applied.
```

`pnpm format`:

```
$ biome format --write
Formatted 261 files in 55ms. No fixes applied.
```

`pnpm test`:

```
$ pnpm test:unit && pnpm test:integration
$ vitest run

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog

 Test Files  46 passed (46)
      Tests  1145 passed (1145)
   Start at  11:33:42
   Duration  2.13s (transform 2.48s, setup 0ms, import 4.82s, tests 1.48s, environment 3ms)

$ pnpm test:integration:cf
$ vitest run --config vitest.config.integration.ts

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog

 Test Files  23 passed (23)
      Tests  328 passed (328)
   Start at  11:33:46
   Duration  5.95s (transform 3.11s, setup 154ms, import 9.90s, tests 8.35s, environment 4ms)
```

### unit / integration の件数と failed 数

- unit（`vitest run`）: Test Files `46 passed (46)` / Tests `1145 passed (1145)` / failed `0`
- integration（`vitest run --config vitest.config.integration.ts`）: Test Files `23 passed (23)` / Tests `328 passed (328)` / failed `0`

### 個別スイートの出現確認

`pnpm test` の既定レポーターは全件成功時にファイル名を出さないため、**同じ 2 つの vitest 設定を `--reporter=json` で追加実行**して（終了コードはどちらも `0`、合計件数は上と一致）ファイル単位の内訳を取得した。

期待結果に挙げられたスイート:

| ファイル | 設定 | status | 内訳 |
| --- | --- | --- | --- |
| `packages/core/src/domain/memo/__tests__/entity.test.ts` | unit | `passed` | passed 19 / failed 0 |
| `packages/core/src/domain/memo/__tests__/valueObject.test.ts` | unit | `passed` | passed 22 / failed 0 |
| `packages/core/src/application/memo/__tests__/getTimeline.integration.test.ts` | integration | `passed` | passed 23 / failed 0 |
| `packages/core/src/application/memo/__tests__/jumpToDate.integration.test.ts` | integration | `passed` | passed 21 / failed 0 |
| `packages/core/src/application/memo/__tests__/postMemo.integration.test.ts` | integration | `passed` | passed 9 / failed 0 |
| `packages/core/src/application/memo/__tests__/showMemoInTimeline.integration.test.ts` | integration | `passed` | passed 15 / failed 0 |
| `packages/core/src/adapters/cloudflare/search/__tests__/projection.integration.test.ts` | integration | `passed` | passed 9 / failed 0 |
| `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts` | integration | `passed` | passed 10 / failed 0 |

近傍の関連スイート（期待結果に名指しは無いが同時に観測した）:

| ファイル | 設定 | status | 内訳 |
| --- | --- | --- | --- |
| `apps/web/app/components/timeline/__tests__/memoText.test.ts` | unit | `passed` | passed 15 / failed 0 |
| `packages/core/src/adapters/cloudflare/stores/__tests__/memoRepository.integration.test.ts` | integration | `passed` | passed 12 / failed 0 |

### `lint:fix` / `format` が生んだ差分

**`lint:fix` / `format` はいずれも差分を生んでいない**（どちらも `No fixes applied.`、実行前後で `git diff --stat` が同一）。

ただし作業ツリーには、**本担当の操作とは無関係な変更が 1 件現れた**。項目B の最初のコマンド（`cf:types`）直後の `git status --short` は下記のとおり `.thread/2/manual-test/` の追加だけだった:

```
?? .thread/2/manual-test/
```

`pnpm typecheck` の完了直後には次のようになっていた:

```
 M .thread/2/testing.md
?? .thread/2/manual-test/
```

`git diff --stat`:

```
 .thread/2/testing.md | 4 ++--
 1 file changed, 2 insertions(+), 2 deletions(-)
```

差分の中身はエッジケース4（日付ジャンプ）の手順4・確認ポイントの散文書き換えであり、`lint:fix` / `format` / `typecheck` が生成しうる種類の変更ではない（Biome は両方とも「No fixes applied.」を報告している）。**本担当はこのファイルを編集していない**ため、並行して動いている別セッションによる編集と見られる。以後の `lint:fix` / `format` 実行後も差分は 2 行のまま変化しなかった。この差分は本担当では戻していない。


## 項目C: 古いローカル DO 状態のまま起動すると新テーブルが来ない（回帰の予防）

実行方法: 指示どおり `git stash` は使わず **git worktree** で実施した。ブランチ切り替え・`git checkout` によるファイル巻き戻し・`git reset` は一切行っていない。実行の前後で作業ツリーは `issue/2/timeline-memo-post-browse` / `HEAD = b99ea521b23b260141f96813526724b4eba6cebf` のまま変わっていない。

### 手順1: 既存 `apps/web/.wrangler/state` の退避

```
mv apps/web/.wrangler/state <scratchpad>/state-with-memos
```

実際の出力: `moved ok`。退避後、`apps/web/.wrangler` に残ったのは `deploy` / `lifecycle` / `tmp` のみ。

### 手順2: `origin/main` の worktree 作成

```
git fetch origin main   →  dc0a449cbb4b256c2c8dc8f2b8f54960d8048f06
git worktree add <scratchpad>/wt-main origin/main
```

実際の出力:

```
Preparing worktree (detached HEAD dc0a449)
HEAD is now at dc0a449 Merge pull request #86 from tuanemuy/issue/84/claim-select-runnable-index
```

`git worktree list`:

```
/Users/hikaru/github.com/tuanemuy/fog                b99ea52 [issue/2/timeline-memo-post-browse]
<scratchpad>/wt-main                                 dc0a449 (detached HEAD)
```

### 手順3: worktree 側で v1 の DO を初期化

- `pnpm install --frozen-lockfile` 終了コード `0`（`Done in 14.5s using pnpm v11.1.2`）
- `apps/web/.dev.vars` を現在のブランチからコピー
- `pnpm dev`（= `vite dev --config vite.config.cloudflare.ts`）を起動、`Using secrets defined in .dev.vars`
- `http://localhost:3000/signup` を agent-browser で開き、`oldstate@example.com` / `password123` で登録
- 登録後の遷移先 URL: `http://localhost:3000/`。`main` の表示は `まだメモがありません`（origin/main 側のタイムライン表示）
- サーバー停止後、`lsof -ti tcp:3000` は空（`port 3000 free`）

worktree 側に作られた DO ファイル:

```
dir:g1:b10	<wt-main>/apps/web/.wrangler/state/v3/do/...IdentityDirectoryDurableObject/132deaae....sqlite
01a03bed-368b-774d-926e-b13249e545b0	<wt-main>/apps/web/.wrangler/state/v3/do/...UserDataDurableObject/e13370fd....sqlite
```

その User Data DO の `SELECT name FROM sqlite_master WHERE type IN ('table','index') ORDER BY 1` 実際の出力:

```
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

`SELECT * FROM _meta`: `1|01a03bed-368b-774d-926e-b13249e545b0`

### 手順4: worktree 側の state を現在のブランチへコピー

```
cp -R <wt-main>/apps/web/.wrangler/state apps/web/.wrangler/state
```

コピー直前、現在のブランチ側に `apps/web/.wrangler/state` は存在しなかった（手順1 で退避済み）。コピー後の DO ファイルは手順3 と同一の 2 件（`dir:g1:b10` と `01a03bed-368b-774d-926e-b13249e545b0`）。

### 手順5: `rm -rf` せずに現在のブランチで起動しタイムラインを開く

`pnpm dev` を起動（`rm -rf apps/web/.wrangler/state` は**実行していない**）。`http://localhost:3000/login` で `oldstate@example.com` / `password123` でログイン → `http://localhost:3000/` へ遷移。

**ログイン直後の描画**（クライアント遷移）:

- `agent-browser get text main` → 空
- `agent-browser get html main` → `<div class="mx-auto max-w-content px-lg pt-2xl pb-safe-b-2xl sm:px-2xl"></div>`

**同ページを `agent-browser reload` した後の描画**（フル SSR）:

- `agent-browser get text body`:

```
タイムライン
トピック
検索
ゴミ箱
設定
タイムライン
エラーが発生しました
再読み込み

タイムラインへ

-
TanStack Router
```

- `agent-browser get html main`（抜粋）: `<section ...><h2 ...>エラーが発生しました</h2><div ...><button type="button" ...>再読み込み</button><p ...><a ... href="/" ...>タイムラインへ</a></p></div></section>`
- スクリーンショット: `<scratchpad>/step5-timeline.png`

**サーバーログに出た内容**（そのまま転記、スタックは主要部のみ）:

```
Server function failed {
  kind: 'system',
  code: 'DATABASE_ERROR',
  message: 'Failed to read the timeline',
  cause: SystemError: Failed to read the timeline
      at rebuildRpcError (/Users/hikaru/github.com/tuanemuy/fog/packages/core/src/adapters/cloudflare/rpcErrors.ts:43:25)
      at callDurableObject (/Users/hikaru/github.com/tuanemuy/fog/packages/core/src/adapters/cloudflare/doStubs.ts:110:49)
      at async getTimeline (/Users/hikaru/github.com/tuanemuy/fog/packages/core/src/application/memo/getTimeline.ts:26:15)
      at async readSeed (/Users/hikaru/github.com/tuanemuy/fog/apps/web/app/components/timeline/TimelineFeed/index.tsx:101:17)
      at async guardStreamedRender (/Users/hikaru/github.com/tuanemuy/fog/apps/web/app/presentation/errorResponseMiddleware.ts:57:10)
      at async TimelineFeed (/Users/hikaru/github.com/tuanemuy/fog/apps/web/app/components/timeline/TimelineFeed/index.tsx:128:15) {
    code: 'DATABASE_ERROR',
    serializedKind: 'system',
    Symbol(@repo/core/CodedError): true,
    Symbol(@repo/core/ApplicationError): true
  }
}
[AppServerError: System error] {
  serialized: {
    kind: 'system',
    code: null,
    message: 'System error',
    retryable: false
  },
  Symbol(@repo/web/AppServerError): true
}
```

リロード時にはこれに加えて次の行が出た:

```
Error in renderToReadableStream: Error [AppServerError]: System error
```

ブラウザコンソール側（vite 経由で同じログに出力）:

```
[console.error] Route error: AppServerError: System error
```

**Worker がクラッシュしていないかの観測:**

- エラー発生直後の `curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/login` → `HTTP 200`
- 同 `http://localhost:3000/` → `HTTP 307`（未認証 curl のためリダイレクト）
- リロード後にも再度 `http://localhost:3000/login` → `HTTP 200`
- ログ中の `DATABASE_ERROR` 出現回数（手順5 開始〜ログイン直後時点）: `3`
- ログを `no such table` で grep → 0 件（DO 内部の SQLite メッセージはログに出ていない）

その後サーバーを停止。`lsof -ti tcp:3000` は空。

### 手順6: 古い DO 状態のまま新コードを動かした後のスキーマ

対象ファイル: `apps/web/.wrangler/state/v3/do/tanstack-start-template-state-UserDataDurableObject/e13370fd....sqlite`（`name` = `01a03bed-368b-774d-926e-b13249e545b0`）

- 期待結果: `memos` / `search_entries` が**現れない**
- 実際の出力:

```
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

`SELECT * FROM _meta`: `1|01a03bed-368b-774d-926e-b13249e545b0`

`memos` / `memo_revisions` / `search_entries` / `search_fts` / `memos_*_idx` / `search_entries_*` はいずれも出力に無い。手順3（origin/main で初期化した直後）の出力と**1 行も違わない**。

### 手順7: `rm -rf apps/web/.wrangler/state` してからサインアップし直す

```
rm -rf apps/web/.wrangler/state   →  state removed
pnpm dev
```

`http://localhost:3000/signup` で `freshstate@example.com` / `password123` を登録 → `http://localhost:3000/` へ遷移。`body` のテキスト:

```
タイムライン
トピック
検索
ゴミ箱
設定
タイムライン

まだメモがありません

下の入力欄から最初のメモを書いてみましょう。

-
TanStack Router
```

サーバー停止後の DO ファイル:

```
dir:g1:b12	.../IdentityDirectoryDurableObject/e241e009....sqlite
01a03bef-6cc2-7531-ae51-1da2db874fbf	.../UserDataDurableObject/7a960925....sqlite
01a03bed-368b-774d-926e-b13249e545b0	.../UserDataDurableObject/e13370fd....sqlite
```

新規ユーザー `01a03bef-6cc2-7531-ae51-1da2db874fbf`（`7a960925....sqlite`）の実際の出力:

```
__miniflare_do_name
_meta
account
cl_hmac_uq
credential_locators
jobs
jobs_completed_idx
jobs_lease_idx
jobs_runnable_idx
memo_revisions
memos
memos_purge_idx
memos_timeline_idx
memos_trash_idx
operations
outbox_completed_idx
outbox_events
outbox_lease_idx
outbox_runnable_idx
search_entries
search_entries_id_uq
search_entries_order_idx
search_entries_topic_idx
search_fts
search_fts_config
search_fts_data
search_fts_docsize
search_fts_idx
sqlite_autoindex_credential_locators_1
sqlite_autoindex_jobs_1
sqlite_autoindex_memo_revisions_1
sqlite_autoindex_memos_1
sqlite_autoindex_operations_1
sqlite_autoindex_outbox_events_1
user_settings
```

`SELECT * FROM _meta`: `1|01a03bef-6cc2-7531-ae51-1da2db874fbf`

期待結果は「4 テーブルすべてが現れる」。`memos` / `memo_revisions` / `search_entries` / `search_fts` の 4 テーブルと `memos_timeline_idx` / `memos_trash_idx` / `memos_purge_idx` / `search_entries_id_uq` / `search_entries_topic_idx` / `search_entries_order_idx` の 6 索引がすべて出力に現れている。

### 手順に無い追加観測

`rm -rf apps/web/.wrangler/state` の後に再作成された state に、**手順5 の古いユーザー ID と同じ名前を持つ DO ファイルが 1 件復活していた**（`01a03bed-368b-774d-926e-b13249e545b0` / `e13370fd....sqlite`）。ブラウザに残っていた旧セッション Cookie が起動直後のリクエストで参照したためと見られる。その中身は `__miniflare_do_name` の 1 テーブルのみで、`SELECT * FROM _meta` は `Error: in prepare, no such table: _meta` を返す（スキーマゲートが一度も走っていない空の DO）。

### 後片付け

```
git worktree remove <scratchpad>/wt-main --force
```

終了コード `0`。実行後の `git worktree list`:

```
/Users/hikaru/github.com/tuanemuy/fog  b99ea52 [issue/2/timeline-memo-post-browse]
```

`apps/web/.wrangler/state` は手順7 の状態（`freshstate@example.com` のみ、メモ 0 件）のまま残してある。**ブラウザ検証で作った 75 件のメモを含む元の state は `<scratchpad>/state-with-memos` に退避したまま**残してある。`git status --short` は下記のとおりで、追跡ファイルへの変更は項目B に記した `.thread/2/testing.md`（本担当の操作外）だけ:

```
 M .thread/2/testing.md
?? .thread/2/manual-test/
```

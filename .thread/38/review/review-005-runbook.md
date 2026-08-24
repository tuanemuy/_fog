# Runbook / Documentation Review #005

**Date:** 2026-08-24
**Round:** 5回目（確認ラウンド）

## Summary

- **Blockers: 0**
- **Warnings: 0**
- **Verdict: APPROVED**

ゼロベースで `docs/runtime_cloudflare.md`（983行）全文 / `README.md` / `apps/web/app/worker/cloudflare/state.ts` の JSDoc を現物と突き合わせた。**runbook に書かれた検証コマンドは全数を実際に実行し、出力が記述と一致することを確認した。** 数値の根拠は全数を自分で再計算して一致した。存在しないコマンド・binding・npm script・シンボル・章番号・相互参照は1つも見つからなかった。D1 era の記述も残っていない。秘密の実値は無く、帰属表は `.dev.vars.example` と一致する。衛生規則2条と PITR 必須ステップ4つは揃っている。

**この観点で指摘すべきものは無い。** 収束を確認する。

## Blockers

なし。

## Warnings

なし。

## 実行して確認した検証コマンド（すべて記述どおりの出力）

| 章 | コマンド | 記述された期待 | 実際 |
|---|---|---|---|
| 1 | `git grep -in "processed_events\|relay worker\|pruner\|dlq worker" -- docs` | 「ヒットはこのコマンド自身の1行だけ」 | `docs/runtime_cloudflare.md:76` の1行のみ ✅ |
| 6 | `.wrangler/state/v3/do/*/*.sqlite` の `__miniflare_do_name` 全走査 | 「Identity Directory 16件 `dir:g1:b0`…`b15` + User Data 1件（`userId` 逐語） + 各ディレクトリの `metadata.sqlite` は `__miniflare_do_name` を持たない」 | 16件（b0〜b15 全数）+ `01a02dba-…`（userId 形）+ `metadata.sqlite` 2件が空 ✅ |
| 6 | `sqlite3 <metadata.sqlite> "SELECT name FROM sqlite_master…"` | 「miniflare 自身のもので `_cf_ALARM` を持つ」 | `_cf_ALARM` のみ ✅ |
| 6 | `sqlite3 <bucket> "SELECT name FROM sqlite_master WHERE type IN ('table','index')"` | 「`__miniflare_do_name` しか持たない状態がありうる」 | `dir:g1:b14` が実際にその状態 ✅ |
| 9.1 | `git grep -n "idFromName" -- packages/core/src apps/web/app` | 「全結果が bucket locator か `userId` を渡していること」 | 16件、すべて locator / userId / テストヘルパー / 散文 ✅ |
| 9.2 | `git grep -nE "logger\.(debug\|info\|warn\|error)" … \| grep -E "message\.body\|…"` | 「出力なし」 | 出力なし ✅ |
| 9.2 | `git grep -n "message\.body" -- apps/web/app/worker` | 「`handleEventsBatch` の分解1件と `loggableIdentity()` のみ。`.` を外すと散文が5件目として当たる」 | エスケープ有 4件（116 / 155 / 198 / 297）、無 5件（79行の散文が追加） ✅ 括弧内の注記まで正確 |
| — | `git grep -n "#38"`（`.thread/` を除く） | AC-37 | 0件 ✅ |
| — | EQP テスト（`-t "index seeks"`） | 4本が目的の索引名を選ぶ | 4 passed ✅ |
| — | `delivery/__tests__/tuning.test.ts` | 床 90,000 の両側固定 | 16 passed ✅ |
| 4.1 / 5 | `wrangler queues update --help` | `--message-retention-period-secs` / `queues info` の実在 | 両方実在（wrangler 4.114.0）。retention は 60–1,209,600 秒 ✅ |

## 事実照合（現物と1対1）

**構成・ファイル・binding**

- 設定ファイル6本（ローカル2 + `.tpl` 4）、4本の `.tpl` がすべてソースエントリ（`app/server.cloudflare.ts` / `app/worker/cloudflare/state.ts`）を指すこと ✅
- `[[migrations]] tag = "v1"` + `new_sqlite_classes`、`[exports.*]` 不使用、`wranglerConfig.test.ts` のピン留め ✅（`^\[\[migrations\]\]$` / `new_classes` 不在 / `useSQLite: true` を実際に assert）
- `script_name = "tanstack-start-template-state"` = state config の `name` ✅
- producer binding が state 側 / consumer 2本が request 側、`max_batch_size 25` / `max_batch_timeout 30` / `max_retries 3`（events）/ `1`（DLQ）/ DLQ に自身の DLQ 無し ✅
- Pulumi: `resources`（Zone / D1 / events / dlq）と `routes`（`WorkersDomain` 1本）、DO namespace は provision しない ✅。`{ protect: true }` は D1 のみ ✅
- `pulumi state unprotect` の URN — プロジェクト名 `tanstack-start-template-cf-resources`、リソース名 `db`、型 `cloudflare:index/d1Database:D1Database` すべて現物と一致 ✅
- `cf:render:<stage>` → `apps/web/scripts/render-wrangler.ts`、`--show-secrets` 込みのコマンド、placeholder 6個の名前まで一致 ✅
- `wrangler` は `@repo/web` の devDependency のみ（`package.json` 全数を確認） ✅
- npm script: `deploy:<stage>` / `:state` / `:all`、`db:apply:<stage>` / `db:execute:<stage>`、`cf:render:<stage>`、`preview` — 全数がルートに実在 ✅
- 章 4.1 の Pulumi 必須キー（resources 5個 / routes 2個）とプレースホルダ実値（`REPLACE_WITH_CF_ACCOUNT_ID` / `example.com`）が現物と一致 ✅

**実体の3値**

- `read-schema-version`: 実装あり + 呼び出し元は診断ルート1件のみ → `Local only` ✅（`git grep` で呼び出し元を全数確認）
- `list-quarantined-events` / `requeue-quarantined-event`: 実装あり + 呼び出し元ゼロ（テスト外） → `None (#80)` ✅
- `read-delivery-backlog` / `delete-quarantined-event` / `poison` 側3本 / rotation 4本 / `purge-user-mappings` / `list-bucket-user-ids`: 未実装 ✅
- DLQ: `handleDlqBatch` は全件 `ack()`、`retry()` はゼロ、`runQueueBatch` は DLQ バッチで `ackAll()` → 「滞在も再駆動も存在しない」 ✅
- `[observability]` はどの wrangler config にも無い（6本を確認） ✅
- `jobs.kind` の handler 登録は production コードにゼロ（`jobRegistry` の実引数は `?? {}` のみ） → 「spike は成立しない」 ✅
- 11.3 の対象4件: `account.session_epoch` 実在 / `credential_mappings.failed_attempts` `.next_attempt_allowed_at` 実在 / `ai_client_connections` はツリーに存在せず / `password_reset_tokens` `reset_request_windows` は未実装 ✅ — 「2つは storage が無い、2つは storage があって到達経路が無い」の書き分けが現物どおり
- 章13 の 38 行は `spec/manual-tests/` 全8ファイル（`index/account/ai/document/search/settings/timeline/trash`）に一致。抽出元 TC を抜き取りで照合（timeline TC-03/07/24/25 + TC-08、trash TC-13/23/24、settings TC-03〜06/11、search TC-22）— すべて出典に実在 ✅

**数値の再計算（全数を自分で計算）**

- backoff 実効遅延 2/4/8/16 s → 隔離 / `poison` まで ≈30 s、attempt 0 からの全曲線 31 s ✅
- `relayBackoffMaxDelayMs` 300,000 が初めて拘束するのは attempt 9（`1000 × 2^9 = 512,000`、attempt 8 は 256,000） ✅
- tier 1: `10 × 2,000 = 20,000 行 × 3.4 ms/1,000 = 68 ms ≈ 70 ms` ✅ / tier 2: `20 × 100 = 2,000 行 = 6.8 ms ≈ 7 ms` ✅
- `queueMaxRetryPeriodMs` の床 90,000 = `3 × (0 + 30,000)` ✅（コードの実装式と一致）
- 制約1: `300,000 + 600,000 = 900,000 < 3,600,000` → 余裕 4× ✅ / 制約2: `900,000 ≤ 86,400,000` → 96× ✅
- 予約 TTL の床 62,000 = `2 × (1+2+4+8+16) × 1000` ✅、`3,600,000 / 62,000 = 58.06` → 「58× 越え」 ✅
- スロットル窓 `900,000 < 3,600,000` ✅
- 章13 行23 の床: 制約1 から `900,001 ms`、`queueMaxRetryPeriodMs` を床 90,000 へ `dlqRetentionMs` を 0 へ落として `90,001 ms` ✅
- 章12.7: `342 ms / 500 = 0.684 ms` ✅
- Identity Directory の bucket 数 16（`INITIAL_DIRECTORY_BUCKET_COUNT = 16`）→ `b0`…`b15` ✅
- queue の3上限が miniflare の broker 定数と一致: `MAX_MESSAGE_BATCH_COUNT = 100` / `MAX_MESSAGE_BATCH_SIZE = 288 * 1e3` / `MAX_MESSAGE_SIZE_BYTES = 128 * 1000` ✅（`node_modules` の実物を確認）
- `dlqRetentionMs` 600,000 ms ↔ `--message-retention-period-secs 600` ✅

**索引・SQL**

- 章7.2 の4本の SQL が `ALARM_MINIMUM_QUERIES` と逐語一致 ✅
- `jobs_lease_idx` / `outbox_lease_idx` が `(status, lease_until)`、`*_runnable_idx` が `(status, next_run_at) WHERE status IN (…)`、`*_completed_idx` が `(status, completed_at)` — 章7.2 / 8.4 / 8.5 の記述と一致 ✅
- 章8.5 の「`jobs` は `operation_key` で keyed、返す5列に `id` が無いので tie-break は `operation_key`」は現物の DDL どおり ✅
- 章12.1 `pruneMaxRowsPerPass` の「`DELETE … WHERE key IN (SELECT … LIMIT ?)` は行数によらず3 bind」は `rowRunner.ts` の実文どおり ✅
- 章12.5 が索引名を書いていないこと（AC-40 の判定点）を確認 ✅。`INDEXED BY` はツリーに1つも無い ✅

**RPC 契約**

- `list-quarantined-events`: 6列 / 上限 `listQuarantinedEventsLimit` = 50 / keyset `(completed_at, id)` 昇順 — 実装と一致 ✅
- `requeue-quarantined-event`: 1文で5列（4状態列 + `owner_token` 再鋳造）、`terminal_reason` 保持、成功時に `rearm()` — 実装と一致 ✅
- `read-schema-version` がゲートの外（`enterRpc()` を通らない）ことは実装コメントと実コードで一致 ✅
- `DIRECTORY_LOCATOR` = `/^dir:g\d+:b\d+$/`、`IdentityDirectoryDurableObject` の `allowInitialize: true`、診断ルートの既定 locator `dir:g1:b0` — 章8.2 / 7.4 の記述と一致 ✅

**機密**

- 秘密の実値はゼロ。5本の帰属表・生成コマンド（`openssl rand -base64 48`）・`--config` 付き install 5行が `.dev.vars.example` と完全一致 ✅
- 「全数ではない」の3点（#12 の3本目の導出鍵 / #67 の previous keyring と鍵コミットメント / `worker-configuration.d.ts` の帰属未定義2本）— `AI_CLIENT_TOKEN_SECRET` と `IDENTITY_RESET_TOKEN_KEY` が実際に宣言され `.dev.vars.example` に無いことを確認 ✅
- 衛生規則2条（章9.2）と consumer 側への射程限定（章9.3）が揃っている ✅

**相互参照・重複**

- 章内の相互参照（4.3↔4.4↔8.6 / 5↔9.4 / 6↔7.4 / 8.2↔10 / 10↔11.3(c) / 11.1↔12.4 / 12.3↔12.4 / 13↔14）を全数辿り、指す先の内容が実際にそこにあることを確認 ✅
- DLQ 落下の契機は章4.4 が正本で 8.6 が参照する形（1箇所で育てている） ✅
- 変更の経緯・弁明・次の編集者への指示は無い。`#38` への参照は0件 ✅

**Issue 番号**

引用された全番号（#2 / #12 / #13 / #14 / #15 / #18 / #22 / #23 / #37 / #58 / #73 / #74 / #79 / #80 / #81 / #82 / #83 / #84）を `gh` で実在とタイトルまで照合。#37 / #58 は CLOSED で、runbook もそれぞれ「過去の実測の出所」「差し戻し条件が `spec/async/index.md` P-001 へ移った」として CLOSED 前提で書いている ✅。#58 の P-001 と「RPC 往復のコスト」の軸が `spec/async/index.md` に実在することも確認 ✅

## カバレッジ

| 対象 | 扱い | 結果 |
|---|---|---|
| `.thread/38/{adr,plan,progress,research,steps,testing}.md` | 契約確認のため `plan.md` を全読。他は本観点の判定に不要 | 指摘なし |
| `.thread/38/review/*` | Phase 7 で削除されるレビューの足場。`triage-keys.md` のみ既出判定の確認に読んだ | スキップ申告 |
| `README.md` | 全読 + diff。D1 の残存状況と #79 / `pnpm start` と request Worker デプロイ不可を #73 で1箇所に / runbook への通常参照 / `pnpm preview` と `APP_URL` の注記 / `db:apply:<stage>` の DB 名不一致（`tanstack-start-template-d1-<stage>` vs Pulumi の `${prefix}-d1`）— **すべて現物と一致**。`#38` への「未執筆」参照は0件 | 指摘なし |
| `apps/web/app/worker/cloudflare/state.ts` | JSDoc と実コードを照合。`fetch` が無条件 404 を返しルーティングしないという訂正は実装どおり | 指摘なし |
| `docs/runtime_cloudflare.md` | **983行を全読**。上表の全項目を現物照合 + 検証コマンド全数を実行 | 指摘なし |
| `packages/core/src/adapters/cloudflare/__tests__/{alarmSchedule,durableObject,schema}.integration.test.ts` | diff を読み、EQP テストを実行（4 passed）。「索引名を assert する」「`SCAN` は補助条件」「狭める変更は検知できない」という runbook 章7.2 の記述がテスト本文と一致 | 指摘なし |
| `packages/core/src/adapters/cloudflare/alarmSchedule.ts` | 全読。4本の SQL が runbook 章7.2 と逐語一致。"Limit: none of the four is a seek" は削除済み、`INDEXED BY` なし | 指摘なし |
| `packages/core/src/adapters/cloudflare/durableObjectBase.ts` | diff + 該当メソッド全読。`listQuarantinedEvents` / `requeueQuarantinedEvent` / `readSchemaVersion` の契約が runbook 8.3 / 8.4 と一致 | 指摘なし |
| `packages/core/src/adapters/cloudflare/schema/plan.ts` | 全索引定義を確認。lease 側2本が `(status, …)` へ変わり、runbook・spec の全記述と一致 | 指摘なし |
| `packages/core/src/application/delivery/__tests__/tuning.test.ts` | diff 全読 + 実行（16 passed）。章5 / 12.1 の「両側から pin」の記述に対応する2ケースが実在 | 指摘なし |
| `packages/core/src/application/delivery/tuning.ts` | 全読。"provisional" と literal `#38` は消え、27フィールドの値が runbook 章12.1 の表と1対1で一致 | 指摘なし |
| `packages/core/src/application/delivery/types.ts` | diff 全読。`QuarantinedEventCursor` の限界の記述は `rowRunner.ts` / `durableObjectBase.ts` の実文と一致（`triage-keys.md` の既出2件は再提出しない） | 指摘なし |
| `packages/core/src/application/identity/tuning.ts` | 全読。値は5本とも据え置き、床 62,000 の導出がコードどおり。runbook 章12.2 / 12.4 と一致 | 指摘なし |
| `spec/database/index.md` | diff 全読。索引定義セル2つ / 断定2箇所（発行形 + 索引利用表）/ spike の記述 / claim 側の索引の扱いが、runbook・現物と矛盾しない | 指摘なし（本観点では） |
| `spec/inventory/adapter.md` | diff 全読。`ADP-outbox-relay-001` の4本の min が現物の発行形と一致 | 指摘なし（本観点では） |
| `spec/inventory/test.md` | diff 全読。TC-outboxDelivery-006 の PASS 条件に EQP が入り、実在するテストと対応 | 指摘なし |
| `spec/testcases/async/outboxDelivery.md` | diff 全読。EQP の検知範囲・非検知範囲の記述がテスト本文の限界と一致 | 指摘なし |
| `spec/usecases/identity.md` | diff 全読。「暫定値」→「実走行の測定ではない」の書き替えが `identity/tuning.ts` の JSDoc と整合 | 指摘なし |

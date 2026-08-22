# Issue #51 動作確認 — コマンド実行で観測できる項目（6件）

作業ディレクトリ: `/Users/hikaru/github.com/tuanemuy/fog`
ブランチ: `issue/51/do-outbox-alarm-relay-queue`

以下は各コマンドを実行して**実際に観測した出力の転記**であり、合否判定は含まない。

---

### 1. 静的ゲートと自動テストの通過

**手順と実行したコマンド:**
```bash
pnpm cf:types
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm test:integration
```

**実際の出力:**

`pnpm cf:types`
```
(前略、worker-configuration.state.d.ts の型定義出力)
interface __BaseEnv_StateEnv {
	EVENTS_QUEUE: Queue;
	SESSION_SECRET: string;
	AI_CLIENT_TOKEN_SECRET: string;
	DIRECTORY_ROUTING_SECRET: string;
	IDENTITY_MAIL_ENCRYPTION_KEY: string;
	IDENTITY_RESET_TOKEN_KEY: string;
}
declare namespace Cloudflare {
	interface GlobalProps {
		mainModule: typeof import("./app/worker/cloudflare/state");
		durableNamespaces: "UserDataDurableObject" | "IdentityDirectoryDurableObject";
	}
	interface Env extends __BaseEnv_StateEnv {}
}
interface StateEnv extends __BaseEnv_StateEnv {}
type StringifyValues<EnvType extends Record<string, unknown>> = {
	[Binding in keyof EnvType]: EnvType[Binding] extends string ? EnvType[Binding] : string;
};
declare namespace NodeJS {
	interface ProcessEnv extends StringifyValues<Pick<Cloudflare.Env, "SESSION_SECRET" | "AI_CLIENT_TOKEN_SECRET" | "DIRECTORY_ROUTING_SECRET" | "IDENTITY_MAIL_ENCRYPTION_KEY" | "IDENTITY_RESET_TOKEN_KEY">> {}
}

✨ Types written to worker-configuration.state.d.ts

📣 Remember to rerun 'wrangler types' after you change your wrangler.toml file.

exit=0
```

`pnpm typecheck`
```
$ tsgo && pnpm -r typecheck
Scope: 3 of 4 workspace projects
infra/cloudflare/pulumi typecheck$ tsc --noEmit
packages/core typecheck$ tsgo
packages/core typecheck: Done
infra/cloudflare/pulumi typecheck: Done
apps/web typecheck$ tsgo && tsgo -p tsconfig.state.json
apps/web typecheck: Done
exit=0
```

`pnpm lint`
```
$ biome lint
Checked 180 files in 93ms. No fixes applied.
exit=0
```

`pnpm format:check`
```
$ biome format
Checked 199 files in 39ms. No fixes applied.
exit=0
```

`pnpm test`（package.json 上は `pnpm test:unit && pnpm test:integration` に展開される）
```
$ pnpm test:unit && pnpm test:integration
$ vitest run

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog


 Test Files  34 passed (34)
      Tests  910 passed (910)
   Start at  20:55:29
   Duration  2.19s (transform 1.52s, setup 0ms, import 4.27s, tests 1.72s, environment 6ms)

$ pnpm test:integration:cf
$ vitest run --config vitest.config.integration.ts

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog


 Test Files  12 passed (12)
      Tests  184 passed (184)
   Start at  20:55:32
   Duration  2.92s (transform 2.96s, setup 264ms, import 7.13s, tests 1.44s, environment 3ms)

exit=0
```

`pnpm test 2>&1 | grep -c "TC-outboxDelivery-0"` の結果: `0`

`pnpm test:integration`（package.json 上は `pnpm test:integration:cf` に展開される）
```
$ pnpm test:integration:cf
$ vitest run --config vitest.config.integration.ts

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog


 Test Files  12 passed (12)
      Tests  184 passed (184)
   Start at  20:55:44
   Duration  2.98s (transform 3.73s, setup 257ms, import 7.75s, tests 1.36s, environment 2ms)

exit=0
```

参考として確認したルートの `package.json` スクリプト定義（分析ではなく実行内容の裏付けとして転記）:
```
"test": "pnpm test:unit && pnpm test:integration",
"test:unit": "vitest run",
"test:integration": "pnpm test:integration:cf",
"test:integration:cf": "vitest run --config vitest.config.integration.ts",
```

各コマンドの exit code:
- `pnpm cf:types`: `exit=0`
- `pnpm typecheck`: `exit=0`
- `pnpm lint`: `exit=0`
- `pnpm format:check`: `exit=0`
- `pnpm test`: `exit=0`
- `pnpm test:integration`: `exit=0`

**期待結果（転記）:**
4コマンド（typecheck / lint / format:check / test）がすべて exit 0。`pnpm test` の出力に `TC-outboxDelivery-0` を含むテスト名が現れ failed 0。`pnpm test:integration` で D1 系と DO 系の2つの project 名が出力に現れ、DO 系のテストに D1 の setup エラーが出ない。DO 系テストの実行件数が0でないこと。

---

### 2. イベント型の全数と `event.type` 定数の置き場

**手順と実行したコマンド:**
```bash
grep -rn 'identity\.userRegistered\|identity\.passwordChanged\|identity\.trashRetentionChanged\|EventDecoder\|attachEventIds\|collectEvents' packages apps infra --include='*.ts'
grep -rn '"identity\.passwordResetRequested"' packages apps --include='*.ts'
grep -rn '"identity\.' packages/core/src/application --include='*.ts'
```

**実際の出力:**

1つ目のコマンド:
```
packages/core/src/domain/identity/__tests__/eventTypeRoster.test.ts:81:// Retired with the `EventDecoder` machinery: three event types that never
packages/core/src/domain/identity/__tests__/eventTypeRoster.test.ts:85:  "identity.userRegistered",
packages/core/src/domain/identity/__tests__/eventTypeRoster.test.ts:86:  "identity.passwordChanged",
packages/core/src/domain/identity/__tests__/eventTypeRoster.test.ts:87:  "identity.trashRetentionChanged",
packages/core/src/domain/identity/__tests__/eventTypeRoster.test.ts:88:  "EventDecoder",
packages/core/src/domain/identity/__tests__/eventTypeRoster.test.ts:89:  "attachEventIds",
packages/core/src/domain/identity/__tests__/eventTypeRoster.test.ts:90:  "collectEvents",
```
（6件、いずれも同一ファイル `eventTypeRoster.test.ts` 内）

2つ目のコマンド:
```
packages/core/src/domain/identity/passwordResetRequested.ts:20:export const PASSWORD_RESET_REQUESTED = "identity.passwordResetRequested";
```
（1件）

3つ目のコマンド:
```
(出力なし / exit code 1)
```
（0件）

**期待結果（転記）:**
1つ目が0件。2つ目が1件で、そのパスが `packages/core/src/domain/identity/passwordResetRequested.ts`。3つ目が0件。

---

### 3. wrangler 構成が2 Worker に畳まれている

**手順と実行したコマンド:**
```bash
grep -n -A5 'durable_objects' apps/web/wrangler.toml
grep -n '^name' apps/web/wrangler.state.toml
grep -n -A4 '\[\[migrations\]\]' apps/web/wrangler.state.toml
grep -n -A4 'queues.producers' apps/web/wrangler.state.toml
grep -n -A8 'queues.consumers' apps/web/wrangler.toml
grep -nE '\[env\.(relay|consumer|pruner|dlq)\]|crons|\[\[services\]\]|OUTBOX_' apps/web/wrangler.toml apps/web/wrangler.state.toml apps/web/wrangler.*.tpl || echo "0 hits"
ls apps/web/wrangler*.toml apps/web/wrangler*.tpl
grep -n -A4 'auxiliaryWorkers' apps/web/vite.config.cloudflare.ts
grep -n 'script_name\|^name' apps/web/wrangler*.tpl
```

**実際の出力:**

`durable_objects`（`apps/web/wrangler.toml`）
```
51:[[durable_objects.bindings]]
52-name = "USER_DATA"
53-class_name = "UserDataDurableObject"
54-script_name = "tanstack-start-template-state"
55-
56:[[durable_objects.bindings]]
57-name = "IDENTITY_DIRECTORY"
58-class_name = "IdentityDirectoryDurableObject"
59-script_name = "tanstack-start-template-state"
60-
61-# The mail consumer. `max_retries` and `dead_letter_queue` are the two
```

`^name`（`apps/web/wrangler.state.toml`）
```
12:name = "tanstack-start-template-state"
```

`[[migrations]]`（`apps/web/wrangler.state.toml`）
```
17:[[migrations]]
18-tag = "v1"
19-new_sqlite_classes = ["UserDataDurableObject", "IdentityDirectoryDurableObject"]
20-
21-# The relay publishes from inside `alarm()`, so the producer binding
```

`queues.producers`（`apps/web/wrangler.state.toml`）
```
23:[[queues.producers]]
24-binding = "EVENTS_QUEUE"
25-queue = "tanstack-start-template-events"
```

`queues.consumers`（`apps/web/wrangler.toml`）
```
67:[[queues.consumers]]
68-queue = "tanstack-start-template-events"
69-max_batch_size = 25
70-max_batch_timeout = 30 # seconds
71-max_retries = 3
72-dead_letter_queue = "tanstack-start-template-events-dlq"
73-
74-# The DLQ handler. It has no dead-letter target of its own — a re-failure
75-# here would loop — so `max_retries` is kept low.
76:[[queues.consumers]]
77-queue = "tanstack-start-template-events-dlq"
78-max_batch_size = 25
79-max_batch_timeout = 30 # seconds
80-max_retries = 1
```

旧4 Worker痕跡グレップ（`[env.(relay|consumer|pruner|dlq)]|crons|[[services]]|OUTBOX_`）:
```
0 hits
```

`ls apps/web/wrangler*.toml apps/web/wrangler*.tpl`
```
apps/web/wrangler.production.toml.tpl
apps/web/wrangler.staging.toml.tpl
apps/web/wrangler.state.production.toml.tpl
apps/web/wrangler.state.staging.toml.tpl
apps/web/wrangler.state.toml
apps/web/wrangler.toml
```

`auxiliaryWorkers`（`apps/web/vite.config.cloudflare.ts`）
```
24:      auxiliaryWorkers: [{ configPath: "./wrangler.state.toml" }],
25-    }),
26-    tanstackStart({
27-      srcDirectory: "app",
28-      // Path is resolved relative to `srcDirectory`; an `app/` prefix
```

`script_name|^name`（`.tpl` ファイル群）
```
apps/web/wrangler.staging.toml.tpl:21:#      `script_name` below must already exist for the DO bindings to bind.
apps/web/wrangler.staging.toml.tpl:32:name = "${RESOURCE_PREFIX}"
apps/web/wrangler.staging.toml.tpl:53:name = "USER_DATA"
apps/web/wrangler.staging.toml.tpl:55:script_name = "${RESOURCE_PREFIX}-state"
apps/web/wrangler.staging.toml.tpl:58:name = "IDENTITY_DIRECTORY"
apps/web/wrangler.staging.toml.tpl:60:script_name = "${RESOURCE_PREFIX}-state"
apps/web/wrangler.production.toml.tpl:21:#      `script_name` below must already exist for the DO bindings to bind.
apps/web/wrangler.production.toml.tpl:32:name = "${RESOURCE_PREFIX}"
apps/web/wrangler.production.toml.tpl:53:name = "USER_DATA"
apps/web/wrangler.production.toml.tpl:55:script_name = "${RESOURCE_PREFIX}-state"
apps/web/wrangler.production.toml.tpl:58:name = "IDENTITY_DIRECTORY"
apps/web/wrangler.production.toml.tpl:60:script_name = "${RESOURCE_PREFIX}-state"
apps/web/wrangler.state.production.toml.tpl:4:# `script_name` in the request config from drifting apart.
apps/web/wrangler.state.production.toml.tpl:9:name = "${RESOURCE_PREFIX}-state"
apps/web/wrangler.state.staging.toml.tpl:4:# `script_name` in the request config from drifting apart.
apps/web/wrangler.state.staging.toml.tpl:9:name = "${RESOURCE_PREFIX}-state"
```

**`script_name` の値と state config の `name` の値（dev 環境）:**
- `wrangler.toml` の DO binding `script_name` = `"tanstack-start-template-state"`（2箇所とも同じ値）
- `wrangler.state.toml` の `name` = `"tanstack-start-template-state"`

**`script_name` の値と state config の `name` の値（staging/production .tpl）:**
- `wrangler.staging.toml.tpl` / `wrangler.production.toml.tpl` の `script_name` = `"${RESOURCE_PREFIX}-state"`
- `wrangler.state.staging.toml.tpl` / `wrangler.state.production.toml.tpl` の `name` = `"${RESOURCE_PREFIX}-state"`

**`eventsMaxRetries` の値と `max_retries` の並記:**
```
$ grep -n 'eventsMaxRetries' packages/core/src/application/delivery/tuning.ts
9: * **Where a declared value meets the real setting.** `eventsMaxRetries`,
88:  eventsMaxRetries: number;
93:   * `eventsMaxRetries`, put a floor under `queueMaxRetryPeriodMs`.
176:  eventsMaxRetries: 3,
210: * to do is `eventsMaxRetries` attempts, each waiting `eventsRetryDelayMs`
213: * `eventsMaxRetries * (eventsRetryDelayMs + eventsMaxBatchTimeoutMs)`.
224:    tuning.eventsMaxRetries *
231:      "Delivery tuning: queueMaxRetryPeriodMs must cover eventsMaxRetries * (eventsRetryDelayMs + eventsMaxBatchTimeoutMs)",
```
- `eventsMaxRetries: 3`（`tuning.ts` 176行目）
- `wrangler.toml` の events queue consumer の `max_retries = 3`（68〜72行目のブロック）

**期待結果（転記）:**
request 側に DO binding が2本ありどちらも `script_name` を持ち、その値が state config の `name` と文字列一致する。`new_sqlite_classes` に2クラスが並ぶ。`EVENTS_QUEUE` の producer binding がある。events consumer が `dead_letter_queue` と `max_retries` の両方を持ち、DLQ consumer が DLQ を購読して dead-letter target を持たない。旧4 Worker の痕跡が0件。config が request / state × dev / staging / production でそろう。`auxiliaryWorkers: [{ configPath: "./wrangler.state.toml" }]` がある。

---

### 4. package.json のスクリプト整理と state 用の型生成

**手順と実行したコマンド:**
```bash
grep -nE 'relay|consumer|pruner|dlq' apps/web/package.json package.json || echo "0 hits"
grep -nE '"(start:cf|postinstall|predev:cf|cf:types|deploy:(staging|production)(:state|:all|:all:dry)?)"' apps/web/package.json
pnpm cf:types
ls apps/web/worker-configuration*.d.ts
grep -n 'interface Env\|interface StateEnv\|namespace Cloudflare' apps/web/worker-configuration.d.ts apps/web/worker-configuration.state.d.ts
```

**実際の出力:**

`relay|consumer|pruner|dlq` grep:
```
0 hits
```

対象スクリプト一覧:
```
7:    "postinstall": "wrangler types && wrangler types --config wrangler.state.toml --env-interface StateEnv --include-runtime=false worker-configuration.state.d.ts",
8:    "predev:cf": "wrangler types && wrangler types --config wrangler.state.toml --env-interface StateEnv --include-runtime=false worker-configuration.state.d.ts",
14:    "start:cf": "wrangler dev -c wrangler.toml -c wrangler.state.toml",
17:    "cf:types": "wrangler types && wrangler types --config wrangler.state.toml --env-interface StateEnv --include-runtime=false worker-configuration.state.d.ts",
18:    "deploy:staging": "vite build --config vite.config.cloudflare.ts && wrangler deploy --config wrangler.staging.toml",
20:    "deploy:staging:all": "pnpm deploy:staging:state && pnpm deploy:staging",
21:    "deploy:staging:all:dry": "pnpm deploy:staging:state:dry && pnpm deploy:staging:dry",
22:    "deploy:production": "vite build --config vite.config.cloudflare.ts && wrangler deploy --config wrangler.production.toml",
24:    "deploy:production:all": "pnpm deploy:production:state && pnpm deploy:production",
25:    "deploy:production:all:dry": "pnpm deploy:production:state:dry && pnpm deploy:production:dry",
36:    "deploy:staging:state": "wrangler deploy --config wrangler.state.staging.toml",
38:    "deploy:production:state": "wrangler deploy --config wrangler.state.production.toml",
```

`pnpm cf:types` 再実行:
```
✨ Types written to worker-configuration.state.d.ts

📣 Remember to rerun 'wrangler types' after you change your wrangler.toml file.

exit=0
```

`ls apps/web/worker-configuration*.d.ts`:
```
apps/web/worker-configuration.d.ts
apps/web/worker-configuration.state.d.ts
```

`grep interface`:
```
apps/web/worker-configuration.state.d.ts:11:declare namespace Cloudflare {
apps/web/worker-configuration.state.d.ts:16:	interface Env extends __BaseEnv_StateEnv {}
apps/web/worker-configuration.state.d.ts:18:interface StateEnv extends __BaseEnv_StateEnv {}
apps/web/worker-configuration.d.ts:17:declare namespace Cloudflare {
apps/web/worker-configuration.d.ts:21:	interface Env extends __BaseEnv_Env {}
apps/web/worker-configuration.d.ts:23:interface Env extends __BaseEnv_Env {}
apps/web/worker-configuration.d.ts:13045:declare namespace Cloudflare {
apps/web/worker-configuration.d.ts:13052:    interface Env {
apps/web/worker-configuration.d.ts:13088:declare namespace CloudflareWorkersModule {
```

**期待結果（転記）:**
1つ目が0件。`start:cf` が `wrangler dev -c wrangler.toml -c wrangler.state.toml`。`deploy:staging:state` / `deploy:production:state` が存在。`deploy:*:all` / `:all:dry` が request + state の2本だけを繋ぐ。`postinstall` / `predev:cf` / `cf:types` がそれぞれ2本の `wrangler types` を走らせる。生成物が2ファイルで、同じ interface 名を2ファイルが宣言していない。

---

### 5. `.dev.vars.example` の秘密の帰属表

**手順と実行したコマンド:**
```bash
cat apps/web/.dev.vars.example
```

**実際の出力:**
```
# Wrangler `.dev.vars` template — copy to `.dev.vars` for local development.
#
# `wrangler dev` (including the workerd-backed `pnpm dev` via
# `@cloudflare/vite-plugin`) auto-loads this file and exposes each entry as
# a Worker binding, mirroring `wrangler secret put` for production. Never
# commit the real `.dev.vars` — it is listed in `.gitignore`.
#
# Non-secret config (e.g. `APP_URL`) belongs in the matching
# `wrangler*.toml` `[vars]`, not here. Reserve this file for credentials
# and tokens that must not be checked in.
#
# === Which Worker owns which secret ======================================
#
# There are two Workers. The request Worker serves HTTP, does the
# CPU-bound work and hosts the queue consumers; the state Worker owns the
# Durable Object classes. A secret belongs to whichever one reads it.
#
#   SESSION_SECRET             — request Worker
#   MAIL_PROVIDER_API_KEY      — request Worker (the mail consumer lives there)
#   DIRECTORY_ROUTING_SECRET   — request Worker (canonical → full-length HMAC)
#   PROVIDER_IDEMPOTENCY_KEY   — state Worker (never leaves the Durable Object)
#
# **Locally the split does not hold.** Both wrangler configs sit in this
# same directory and `.dev.vars` is resolved against the config's
# directory, so every entry of this file is handed to both Workers —
# measured with `wrangler dev -c wrangler.toml -c wrangler.state.toml`,
# where the state Worker receives `SESSION_SECRET` and
# `DIRECTORY_ROUTING_SECRET` as well. The ownership above is what holds
# from staging onward, where each secret is installed with
# `wrangler secret put --config` against one Worker's config only.
#
# **This table is not the complete roster of secrets.** Of the three keys
# that never leave a Durable Object, the reset-token derivation key has
# its ownership declared by the password-reset slice (#12) and the mail
# decryption key by the key-rotation slice (#67). The keyring shape
# (`{generation, key, bucketCount}`, active + previous) and the rotation
# key commitment are added by #67 as well. `SESSION_SECRET` is listed
# above even though it predates this table, so that the table reads as
# "the secrets declared so far" rather than "all of them" — otherwise a
# later slice could take it for a complete list and drop its own entry.
#
# Each secret is installed against the config of the Worker that owns it:
#
#   wrangler secret put SESSION_SECRET           --config wrangler.staging.toml
#   wrangler secret put MAIL_PROVIDER_API_KEY    --config wrangler.staging.toml
#   wrangler secret put DIRECTORY_ROUTING_SECRET --config wrangler.staging.toml
#   wrangler secret put PROVIDER_IDEMPOTENCY_KEY --config wrangler.state.staging.toml
#
# (substitute `wrangler.production.toml` / `wrangler.state.production.toml`
# for production.)
# =========================================================================

# HMAC key that signs session cookies. Left empty on purpose: a value
# published in this file would be a valid key for anyone who reads the
# repository, and copying it into a deployment hands out every account.
# Generate your own — the Worker refuses every request until you do:
#
#   openssl rand -base64 48
#
# At least 32 characters. Owner: request Worker.
SESSION_SECRET=""

# Credential of the transactional mail provider. Owner: **request
# Worker** — the mail consumer runs in its `queue()` handler, so the
# provider is called from there and not from a Durable Object.
#
# #51 wires a development `MailSender` that calls no provider, so this may
# stay empty locally; the production provider adapter arrives with #12.
MAIL_PROVIDER_API_KEY=""

# HMAC key that maps a canonical credential to its full-length value, from
# which the Identity Directory bucket is chosen. Owner: **request
# Worker** — bucket selection happens in the stub-selection adapter,
# before any Durable Object is entered, which is why this key is
# deliberately *not* one of the three that stay inside a DO.
#
# The reader (bucket selection in the stub-selection adapter) is
# implemented by #12 / #64; #51 declares the ownership only. The keyring
# shape and the rotation commitment are added by #67.
#
#   openssl rand -base64 48
DIRECTORY_ROUTING_SECRET=""

# HMAC key from which each Durable Object derives the
# `providerIdempotencyKey` it hands back in the send-materials response.
# Owner: **state Worker**. It never leaves the Durable Object: the
# consumer receives the finished key and can neither derive nor verify it.
#
#   openssl rand -base64 48
PROVIDER_IDEMPOTENCY_KEY=""
```

**期待結果（転記）:**
秘密が4件（`SESSION_SECRET`（request）/ メール provider の秘密（request）/ `PROVIDER_IDEMPOTENCY_KEY` 導出鍵（state）/ canonical → 全長 HMAC の写像鍵（request））。各件に `wrangler secret put <NAME> --config <対応する config>` の手順コメントがあり、`PROVIDER_IDEMPOTENCY_KEY` だけが `wrangler.state.<stage>.toml` を指す。但し書きに (1) この表は秘密の全数ではない（リセットトークン導出鍵は #12、メール暗号鍵は #67）、(2) 写像鍵の読み手は #12 / #64、(3) keyring 形とローテーション鍵は #67、が書かれている。

---

### 6. D1 era パイプラインの削除と drop migration の適用

**手順と実行したコマンド:**
```bash
ls apps/web/app/worker/cloudflare/
ls packages/core/src/application/ports/ packages/core/src/application/identity/
ls packages/core/src/application/workers packages/core/src/application/events 2>&1
grep -rn 'outboxRepository\|relayTrigger\|idempotencyStore\|processedEvents\|processed_events\|eventRelayWorker\|outboxPrune\|serviceBindingRelayTrigger' packages apps infra --include='*.ts' --include='*.toml' --include='*.tpl' --include='*.sql' || echo "0 hits"
ls packages/core/src/adapters/d1/migrations/
pnpm db:migrate
printf "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('outbox_events','processed_events','users','_occ_guard');\n" > /tmp/check_d1.sql
pnpm db:execute:local /tmp/check_d1.sql
```
（`/tmp/check_d1.sql` はスクラッチパス上に作成して `pnpm --filter @repo/web db:execute:local` に渡した）

**実際の出力:**

`ls apps/web/app/worker/cloudflare/`
```
__tests__
queueHandlers.ts
state.ts
stateEnv.check.ts
```

`ls packages/core/src/application/ports/ packages/core/src/application/identity/`
```
packages/core/src/application/ports/:
clock.ts
idGenerator.ts
logger.ts
sessionCodec.ts

packages/core/src/application/identity/:
__tests__
getCurrentUser.ts
loginWithPassword.ts
logout.ts
registerWithPassword.ts
view.ts
```

`ls packages/core/src/application/workers packages/core/src/application/events`
```
"packages/core/src/application/workers": No such file or directory (os error 2)
"packages/core/src/application/events": No such file or directory (os error 2)
```
（exit code 2）

D1 era シンボル grep:
```
packages/core/src/adapters/d1/schema.ts:76:// `processed_events` table is gone with it: idempotency keys are declared
packages/core/src/adapters/d1/migrations/0000_initial.sql:23:CREATE TABLE `processed_events` (
packages/core/src/adapters/d1/migrations/0001_drop_d1_outbox.sql:2:DROP TABLE `processed_events`;
```
（3件、いずれも `processed_events` 文字列にヒット。`outboxRepository` / `relayTrigger` / `idempotencyStore` / `processedEvents`（camelCase） / `eventRelayWorker` / `outboxPrune` / `serviceBindingRelayTrigger` はヒットなし）

`ls packages/core/src/adapters/d1/migrations/`
```
0000_initial.sql
0001_drop_d1_outbox.sql
meta
```

`pnpm db:migrate`
```
$ pnpm --filter @repo/web db:migrate
$ pnpm db:migrate:cf
$ wrangler d1 migrations apply tanstack-start-template-d1 --local

 ⛅️ wrangler 4.114.0 (update available 4.125.0)
───────────────────────────────────────────────
Resource location: local 

Use --remote if you want to access the remote instance.

✅ No migrations to apply!
exit=0
```

`pnpm db:execute:local <check_d1.sql>`
```
$ pnpm --filter @repo/web db:execute:local <scratchpad>/check_d1.sql
$ wrangler d1 execute tanstack-start-template-d1 --local --file <scratchpad>/check_d1.sql

 ⛅️ wrangler 4.114.0 (update available 4.125.0)
───────────────────────────────────────────────
Resource location: local 

Use --remote if you want to access the remote instance.

🌀 Executing on local database tanstack-start-template-d1 (00000000-0000-0000-0000-000000000000) from .wrangler/state/v3/d1:
🌀 To execute on your remote database, add a --remote flag to your wrangler command.
🚣 1 command executed successfully.
[
  {
    "results": [
      {
        "name": "_occ_guard"
      },
      {
        "name": "users"
      }
    ],
    "success": true,
    "meta": {
      "duration": 1
    }
  }
]
exit=0
```

**期待結果（転記）:**
`apps/web/app/worker/cloudflare/` に `relay.ts` / `consumer.ts` / `pruner.ts` / `dlq.ts` / `handlers.ts` が1つも無く `queueHandlers.ts` と `state.ts` がある。`application/workers/` と `application/events/` はディレクトリごと存在しない。`application/ports/` に `outboxRepository.ts` / `relayTrigger.ts` / `idempotencyStore.ts` が無く `application/identity/eventDecoders.ts` が無い。grep が0件。`0001_drop_d1_outbox.sql` があり `pnpm db:migrate` が exit 0。最後のクエリが返す行が `users` と `_occ_guard` の2つだけ。

---

## `git status -s`（最終実行）

```
?? .thread/2/
```

（本タスクの成果物 `.thread/51/manual-test/api-results.md` を書き込む前の状態。`.thread/2/` は本タスク実行前から存在していた未追跡ディレクトリ。`pnpm cf:types` と `pnpm db:migrate` による生成物・ローカルD1状態の変更は `git status -s` の出力に現れなかった。）

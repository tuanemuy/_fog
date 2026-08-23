# 動作確認結果（観測ログ） — Issue #64 credential-foundation-login

作業ディレクトリ: `/Users/hikaru/github.com/tuanemuy/fog`
ブランチ: `issue/64/credential-foundation-login`

本ドキュメントは**観測結果のみ**を記録する。PASS / FAIL の判定は行わない。

---

## 項目1: 静的ゲートと自動テストの通過

### `pnpm cf:types`

```
$ pnpm cf:types
```

exit=0

末尾抜粋:

```
✨ Types written to worker-configuration.d.ts
📖 Read about runtime types
https://developers.cloudflare.com/workers/languages/typescript/#generate-types
📣 Remember to rerun 'wrangler types' after you change your wrangler.toml file.

 ⛅️ wrangler 4.114.0 (update available 4.125.0)
───────────────────────────────────────────────
Generating project types...
...
✨ Types written to worker-configuration.state.d.ts
📣 Remember to rerun 'wrangler types' after you change your wrangler.toml file.
```

### `pnpm typecheck`

```
$ pnpm typecheck
```

exit=0

出力全文:

```
$ tsgo && pnpm -r typecheck
Scope: 3 of 4 workspace projects
infra/cloudflare/pulumi typecheck$ tsc --noEmit
packages/core typecheck$ tsgo
packages/core typecheck: Done
infra/cloudflare/pulumi typecheck: Done
apps/web typecheck$ tsgo && tsgo -p tsconfig.state.json
apps/web typecheck: Done
```

### `pnpm lint`

```
$ pnpm lint
```

exit=0

出力全文:

```
$ biome lint
Checked 201 files in 100ms. No fixes applied.
```

### `pnpm format:check`

```
$ pnpm format:check
```

exit=0

出力全文:

```
$ biome format
Checked 220 files in 44ms. No fixes applied.
```

### `pnpm test`

```
$ pnpm test
```

exit=0

出力全文:

```
$ pnpm test:unit && pnpm test:integration
$ vitest run

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog


 Test Files  39 passed (39)
      Tests  1018 passed (1018)
   Start at  17:16:05
   Duration  1.59s (transform 1.43s, setup 0ms, import 3.13s, tests 1.15s, environment 3ms)

$ pnpm test:integration:cf
$ vitest run --config vitest.config.integration.ts

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog


 Test Files  16 passed (16)
      Tests  226 passed (226)
   Start at  17:16:08
   Duration  3.60s (transform 2.44s, setup 148ms, import 7.01s, tests 4.26s, environment 3ms)
```

補足: `package.json` の定義は `"test": "pnpm test:unit && pnpm test:integration"`, `"test:integration": "pnpm test:integration:cf"`, `"test:integration:cf": "vitest run --config vitest.config.integration.ts"` であり、`pnpm test` は unit と integration の両方を通しで実行する。

**unit**: Test Files 39 passed (39) / Tests 1018 passed (1018) / failed 0 / skipped 0（サマリー行に skip の記載なし）
**integration（`pnpm test` 内で実行された分）**: Test Files 16 passed (16) / Tests 226 passed (226) / failed 0 / skipped 0（サマリー行に skip の記載なし）

### `pnpm test 2>&1 | grep -oE 'TC-[A-Za-z]+-[0-9]+' | sort -u`

実行結果: **出力なし（0件）**

観測: `pnpm test` のデフォルトレポーター（`vitest run` 既定）は個々のテスト名を標準出力に出さず、ファイル数・テスト数のサマリーのみを出す。そのため `TC-...` という文字列は `pnpm test` の出力には一切現れない。TC 番号を得るには `--reporter=verbose` を明示的に指定する必要がある（後述）。

### `pnpm test:integration`（単独実行）

```
$ pnpm test:integration
```

exit=0

出力全文:

```
$ pnpm test:integration:cf
$ vitest run --config vitest.config.integration.ts

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog


 Test Files  16 passed (16)
      Tests  226 passed (226)
   Start at  17:17:14
   Duration  3.61s (transform 2.34s, setup 153ms, import 6.67s, tests 4.13s, environment 1ms)
```

同じくデフォルトレポーターでは project 名ごとの内訳・TC 番号は出力されない。project 別の内訳を得るため `npx vitest run --config vitest.config.integration.ts --reporter=verbose` を別途実行した（`pnpm test:integration -- --reporter=verbose` は `--` の二重付与によりオプションとして解釈されず反映されなかったため、`npx vitest` を直接呼んだ）。

`vitest.config.integration.ts` の定義:

```ts
export default defineConfig({
  test: {
    projects: ["vitest.config.d1.ts", "vitest.config.do.ts"],
  },
});
```

verbose 実行の summary:

```
 Test Files  16 passed (16)
      Tests  226 passed (226)
   Start at  17:17:45
   Duration  3.98s (transform 2.99s, setup 161ms, import 7.60s, tests 5.06s, environment 2ms)
```

project 名ごとの件数（`grep -oE '\|[a-zA-Z0-9_-]+\|' | sort | uniq -c`）:

```
     11 |d1|
    215 |durable-objects|
```

d1 project のファイル一覧（2ファイル）:

```
packages/core/src/adapters/d1/__tests__/helpers.integration.test.ts
packages/core/src/adapters/d1/__tests__/occGuard.integration.test.ts
```

durable-objects project のファイル一覧（14ファイル）:

```
apps/web/app/worker/cloudflare/__tests__/queueHandlers.integration.test.ts
packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts
packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts
packages/core/src/adapters/cloudflare/__tests__/jobRunner.integration.test.ts
packages/core/src/adapters/cloudflare/__tests__/migrationGate.integration.test.ts
packages/core/src/adapters/cloudflare/__tests__/outboxRelay.integration.test.ts
packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts
packages/core/src/adapters/cloudflare/__tests__/unitOfWork.integration.test.ts
packages/core/src/adapters/cloudflare/stores/__tests__/accountStore.integration.test.ts
packages/core/src/adapters/cloudflare/stores/__tests__/credentialLocatorStore.integration.test.ts
packages/core/src/adapters/cloudflare/stores/__tests__/credentialMappingStore.integration.test.ts
packages/core/src/application/identity/__tests__/getCurrentUser.integration.test.ts
packages/core/src/application/identity/__tests__/loginWithPassword.integration.test.ts
packages/core/src/application/identity/__tests__/registerWithPassword.integration.test.ts
```

**durable-objects project の実行件数は 215 件で 0 件ではない。d1 project の実行件数は 11 件で 0 件ではない。**

TC 番号の一覧（verbose ログから `grep -oE 'TC-[A-Za-z]+-[0-9]+' | sort -u`）:

```
TC-getCurrentUser-001
TC-getCurrentUser-003
TC-getCurrentUser-005
TC-getCurrentUser-006
TC-getCurrentUser-007
TC-getCurrentUser-008
TC-getCurrentUser-009
TC-getCurrentUser-011
TC-getCurrentUser-012
TC-loginWithPassword-001
TC-loginWithPassword-002
TC-loginWithPassword-003
TC-loginWithPassword-004
TC-loginWithPassword-005
TC-loginWithPassword-006
TC-loginWithPassword-007
TC-loginWithPassword-008
TC-loginWithPassword-009
TC-loginWithPassword-010
TC-loginWithPassword-011
TC-loginWithPassword-012
TC-loginWithPassword-013
TC-loginWithPassword-014
TC-loginWithPassword-015
TC-loginWithPassword-016
TC-loginWithPassword-017
TC-outboxDelivery-004
TC-outboxDelivery-005
TC-outboxDelivery-006
TC-outboxDelivery-007
TC-outboxDelivery-008
TC-outboxDelivery-011
TC-outboxDelivery-012
TC-outboxDelivery-013
TC-outboxDelivery-014
TC-outboxDelivery-015
TC-outboxDelivery-016
TC-outboxDelivery-017
TC-outboxDelivery-018
TC-outboxDelivery-019
TC-outboxDelivery-020
TC-outboxDelivery-021
TC-outboxDelivery-022
TC-outboxDelivery-023
TC-outboxDelivery-024
TC-outboxDelivery-025
TC-outboxDelivery-026
TC-outboxDelivery-027
TC-outboxDelivery-028
TC-registerWithPassword-001
TC-registerWithPassword-011
TC-registerWithPassword-013
TC-registerWithPassword-014
TC-registerWithPassword-015
TC-registerWithPassword-018
```

`TC-loginWithPassword-012` 〜 `-017` と `TC-getCurrentUser-011` はいずれもこの一覧に**現れている**。該当行（すべて `✓` 付き = パス表示）:

```
 ✓ |durable-objects| .../loginWithPassword.integration.test.ts > the reachability check > refuses a credential the account holds no locator for (TC-loginWithPassword-012) 133ms
 ✓ |durable-objects| .../loginWithPassword.integration.test.ts > the reachability check > refuses a locator whose version disagrees with the directory row (TC-loginWithPassword-013) 34ms
 ✓ |durable-objects| .../loginWithPassword.integration.test.ts > the reachability check > signs in while two generations of the locator are held (TC-loginWithPassword-017) 49ms
 ✓ |durable-objects| .../loginWithPassword.integration.test.ts > credentials that fall to dummy material > refuses both the old and the new password while a change is pending (TC-loginWithPassword-014) 41ms
 ✓ |durable-objects| .../loginWithPassword.integration.test.ts > credentials that fall to dummy material > refuses both the old and the new password while a change is advanced (TC-loginWithPassword-014) 228ms
 ✓ |durable-objects| .../loginWithPassword.integration.test.ts > credentials that fall to dummy material > answers a locked-out credential identically for a right and a wrong password, and counts neither (TC-loginWithPassword-015) 39ms
 ✓ |durable-objects| .../loginWithPassword.integration.test.ts > reporting how a verification went (TC-loginWithPassword-016) > advances the counter on a failed comparison and stamps the moment the decay measures from 37ms
 ✓ |durable-objects| .../loginWithPassword.integration.test.ts > reporting how a verification went (TC-loginWithPassword-016) > resets the counter and lifts the lockout on a successful login 33ms
 ✓ |durable-objects| .../loginWithPassword.integration.test.ts > reporting how a verification went (TC-loginWithPassword-016) > counts every overlapping failure that computed from the same read 24ms
 ✓ |durable-objects| .../loginWithPassword.integration.test.ts > reporting how a verification went (TC-loginWithPassword-016) > stores the decayed counter, so two failures after a quiet spell do not lock the owner out 51ms
 ✓ |durable-objects| .../loginWithPassword.integration.test.ts > reporting how a verification went (TC-loginWithPassword-016) > does not report a success the reachability check refused 73ms
 ✓ |durable-objects| .../getCurrentUser.integration.test.ts > the email decryption path (TC-getCurrentUser-011) > decrypts exactly one row, and it is the caller's own 27ms
 ✓ |durable-objects| .../getCurrentUser.integration.test.ts > the email decryption path (TC-getCurrentUser-011) > answers nothing when the credential belongs to another account 118ms
 ✓ |durable-objects| .../getCurrentUser.integration.test.ts > the email decryption path (TC-getCurrentUser-011) > offers a single entry that hands back a canonical value 1ms
```

skip の総数（verbose ログ全体、`grep -ic skip`）: **1件**。ただしこれは skip されたテストケースではなく、テスト名の文言中に "skip" という語が含まれるケース（`relay phase 1 — claim > skips a row whose lease has not expired (TC-outboxDelivery-007)`）であり、行頭記号は `✓`（パス表示）。unit テストログ中の "skip" 出現数は 0 件。

---

## 項目6: レガシー UoW（D1）が削除されている

### ファイル存在確認

```
$ ls packages/core/src/application/execution/legacyUnitOfWork.ts \
     packages/core/src/adapters/d1/unitOfWork.ts \
     packages/core/src/adapters/d1/repositories/userRepository.ts
```

出力:

```
"packages/core/src/application/execution/legacyUnitOfWork.ts": No such file or directory (os error 2)
"packages/core/src/adapters/d1/unitOfWork.ts": No such file or directory (os error 2)
"packages/core/src/adapters/d1/repositories/userRepository.ts": No such file or directory (os error 2)
```

exit=2

補足で確認したディレクトリの実際の中身:

```
$ ls packages/core/src/adapters/d1/
client.ts  pendingBatch.ts  schema.ts  __tests__/  migrations/  repositories/

$ ls packages/core/src/adapters/d1/repositories/
helpers.ts

$ ls packages/core/src/application/execution/
unitOfWork.ts
```

### `grep -rn 'LegacyUnitOfWork\|D1UnitOfWorkProvider\|D1UserRepository\|legacyUnitOfWork' packages apps infra --include='*.ts'`

出力なし。exit=1

### `grep -rn 'userRepository' packages/core/src/application/identity --include='*.ts'`

出力なし。exit=1

### `grep -n 'include' -A6 vitest.config.d1.ts`

```
13:// `include` is an explicit allow-list of directories, not a bare suffix
14-// match: a `*.integration.test.ts` placed outside them is dropped from
15-// the unit suite by its suffix and never picked up here, so it would run
16-// in neither. Add the directory when you start putting tests in a new one.
17-const migrationsPath = path.join(
18-  import.meta.dirname,
19-  "packages/core/src/adapters/d1/migrations",
--
43:    include: ["packages/core/src/adapters/d1/**/*.integration.test.ts"],
44-    exclude: ["**/node_modules/**", "**/dist/**", "**/.direnv/**"],
45-    setupFiles: ["packages/core/src/adapters/d1/__tests__/setup.ts"],
46-  },
47-});
```

exit=0

---

## 項目7: `runUnitOfWork` シームの本番呼び出し元

### `grep -rn 'runUnitOfWork' packages/core/src/adapters/cloudflare --include='*.ts'`

exit=0。本番コード（`__tests__` 以外）での出現:

```
packages/core/src/adapters/cloudflare/userDataDurableObject.ts:165:      await this.runUnitOfWork((ctx) => {
packages/core/src/adapters/cloudflare/userDataDurableObject.ts:182:      const locator = await this.runUnitOfWork((ctx) =>
packages/core/src/adapters/cloudflare/userDataDurableObject.ts:192:      const found = await this.runUnitOfWork((ctx) =>
packages/core/src/adapters/cloudflare/userDataDurableObject.ts:220:      const state = await this.runUnitOfWork((ctx) => ctx.accountStore.find());
packages/core/src/adapters/cloudflare/durableObjectBase.ts:147:   * at the head of {@link runUnitOfWork}:
packages/core/src/adapters/cloudflare/durableObjectBase.ts:178:   * written as `envelope(() => this.runUnitOfWork(...))` fails closed
packages/core/src/adapters/cloudflare/durableObjectBase.ts:186:  protected async runUnitOfWork<T>(
packages/core/src/adapters/cloudflare/durableObjectBase.ts:216:    if (isInitialized(this.ctx.storage.sql)) return this.runUnitOfWork(fn);
packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts:154:      await this.runUnitOfWork((ctx) => {
packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts:177:      const activated = await this.runUnitOfWork((ctx) =>
packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts:207:      const record = await this.runUnitOfWork((ctx) =>
packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts:237:      const record = await this.runUnitOfWork((ctx) =>
packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts:278:      await this.runUnitOfWork((ctx) => {
packages/core/src/adapters/cloudflare/crypto/canonicalCipher.ts:62: * `runUnitOfWork`", never "seal while the transaction is open".
```

（この後に `stores/__tests__/` および `__tests__/` 配下の呼び出しが多数続くが、それらはテストコードなので上記に含めていない。全出力は `userDataDurableObject.ts` に4件、`durableObjectBase.ts` に4件（うち1件は定義、1件は自己呼び出し）、`identityDirectoryDurableObject.ts` に5件、`crypto/canonicalCipher.ts` にコメント中の言及1件。）

### `grep -rn '\.run(' packages/core/src/adapters/cloudflare --include='*.ts' | grep -v '__tests__'`

exit=0。出力（**2件**）:

```
packages/core/src/adapters/cloudflare/durableObjectBase.ts:191:    const result = provider.run(fn);
packages/core/src/adapters/cloudflare/durableObjectBase.ts:222:    const result = provider.run(((ctx: TCtx) => {
```

### `grep -rn 'setAlarm\|rearm(' packages/core/src/adapters/cloudflare --include='*.ts' | grep -v '__tests__'`

exit=0。出力（**11件**）:

```
packages/core/src/adapters/cloudflare/unitOfWork.ts:41: * Re-arming the Alarm is **not** done here. `setAlarm()` is asynchronous
packages/core/src/adapters/cloudflare/alarmSchedule.ts:28: * constant, and `rearm()` runs on every wake-up and after every write that
packages/core/src/adapters/cloudflare/alarmSchedule.ts:101:export async function rearm(storage: DurableObjectStorage): Promise<void> {
packages/core/src/adapters/cloudflare/alarmSchedule.ts:104:    await storage.setAlarm(next);
packages/core/src/adapters/cloudflare/durableObjectBase.ts:151:   * by never awaiting and `setAlarm()` is asynchronous.
packages/core/src/adapters/cloudflare/durableObjectBase.ts:167:    if (result.seededJobs) await rearm(this.ctx.storage);
packages/core/src/adapters/cloudflare/durableObjectBase.ts:192:    if (provider.takeRearmRequest()) await rearm(this.ctx.storage);
packages/core/src/adapters/cloudflare/durableObjectBase.ts:226:    if (provider.takeRearmRequest()) await rearm(this.ctx.storage);
packages/core/src/adapters/cloudflare/durableObjectBase.ts:346:      if (requeued) await rearm(this.ctx.storage);
packages/core/src/adapters/cloudflare/durableObjectBase.ts:379:      await rearm(storage);
packages/core/src/adapters/cloudflare/durableObjectBase.ts:406:        await storage.setAlarm(now + interval);
packages/core/src/adapters/cloudflare/durableObjectBase.ts:454:      await rearm(storage);
packages/core/src/adapters/cloudflare/migrationGate.ts:39:   * the Alarm on it — `setAlarm()` is asynchronous and cannot be issued
packages/core/src/adapters/cloudflare/schema/plan.ts:25: * **outside** the gate, because `setAlarm()` is asynchronous.
```

（コメント中の言及を含む。実コードでの呼び出しは `alarmSchedule.ts:104`（`storage.setAlarm`）、`durableObjectBase.ts` の複数箇所（`rearm(...)` および `storage.setAlarm(...)`）。）

---

## 項目8: 前方互換点2件がスキーマに残っている

### `grep -n 'caller_token' packages/core/src/adapters/cloudflare/schema/userData.ts packages/core/src/adapters/cloudflare/schema/identityDirectory.ts`

```
packages/core/src/adapters/cloudflare/schema/userData.ts:33:  // `caller_token` is written exactly once, while the account is
packages/core/src/adapters/cloudflare/schema/userData.ts:42:    caller_token TEXT,
packages/core/src/adapters/cloudflare/schema/identityDirectory.ts:31:  // `caller_token` / `credential_id`, so no read-decide-write on one row
packages/core/src/adapters/cloudflare/schema/identityDirectory.ts:42:  // `caller_token` and `reserved_until` are NOT NULL because all three
packages/core/src/adapters/cloudflare/schema/identityDirectory.ts:49:  // `coordinator_locator`, together with `caller_token`). They are the
packages/core/src/adapters/cloudflare/schema/identityDirectory.ts:76:    caller_token TEXT NOT NULL,
```

exit=0

**読み取れる事実**: `userData.ts` の `caller_token` 列定義は `caller_token TEXT`（NOT NULL 修飾子なし）。`identityDirectory.ts` の `caller_token` 列定義は `caller_token TEXT NOT NULL`。

### `grep -nE 'locators|candidate_user_id|reserved_until|saga_committed|coordinator_locator' packages/core/src/adapters/cloudflare/schema/identityDirectory.ts`

```
30:  // `operation_id` / `change_state` / `status` / `saga_committed` /
42:  // `caller_token` and `reserved_until` are NOT NULL because all three
44:  // `reserved_until` would admit "there are rows left but the earliest
48:  // (`locators`, `candidate_user_id`, `operation_id`, `saga_committed`,
49:  // `coordinator_locator`, together with `caller_token`). They are the
71:    candidate_user_id TEXT,
72:    reserved_until INTEGER NOT NULL,
73:    saga_committed INTEGER,
74:    locators TEXT,
75:    coordinator_locator TEXT,
93:    "CREATE INDEX IF NOT EXISTS cm_reservation_idx ON credential_mappings (status, reserved_until) WHERE saga_committed IS NULL",
```

exit=0

**読み取れる事実**: `reserved_until INTEGER NOT NULL`（NOT NULL）。`candidate_user_id TEXT`（NOT NULL 修飾子なし）。`saga_committed INTEGER`（NOT NULL 修飾子なし）。`locators TEXT`（NOT NULL 修飾子なし）。`coordinator_locator TEXT`（NOT NULL 修飾子なし）。

### `grep -nE 'encrypted_canonical|encryption_generation|encryption_nonce' packages/core/src/adapters/cloudflare/schema/identityDirectory.ts`

```
65:    encrypted_canonical TEXT NOT NULL,
66:    encryption_generation INTEGER NOT NULL,
67:    encryption_nonce TEXT NOT NULL,
```

exit=0

**読み取れる事実**: PII 3列（`encrypted_canonical` / `encryption_generation` / `encryption_nonce`）はすべて `NOT NULL`。

### `grep -n 'version' packages/core/src/adapters/cloudflare/schema/userData.ts`

```
26:  // `version` is carried and never used. No operation in this spec
28:  // `reset_version` are monotonic counters written by single statements,
30:  // The column stays so that "an aggregate root has a `version`" holds
43:    reset_version INTEGER NOT NULL,
44:    version INTEGER NOT NULL,
61:    // `version` is the one OCC column of this Durable Object that is
64:    version INTEGER NOT NULL,
89:    credential_version INTEGER NOT NULL,
137:    steps: [{ version: 1, apply: applyV1 }],
```

exit=0

補足で `credential_mappings` の `version` 有無を確認するため `identityDirectory.ts` を追加 grep した:

```
$ grep -n 'credential_mappings\|version' packages/core/src/adapters/cloudflare/schema/identityDirectory.ts
11: * all of them**: `credential_mappings`, `jobs`, `outbox_events`,
29:  // **No OCC `version` column.** Every write is a CAS conditioned on
53:  sql.exec(`CREATE TABLE IF NOT EXISTS credential_mappings (
54:...
64:    credential_version INTEGER NOT NULL,
87:    "CREATE UNIQUE INDEX IF NOT EXISTS cm_credential_id_uq ON credential_mappings (credential_id)",
90:    "CREATE INDEX IF NOT EXISTS cm_user_idx ON credential_mappings (user_id)",
93:    "CREATE INDEX IF NOT EXISTS cm_reservation_idx ON credential_mappings (status, reserved_until) WHERE saga_committed IS NULL",
111:    steps: [{ version: 1, apply: applyV1 }],
```

**読み取れる事実**: `credential_mappings` の CREATE TABLE 文中に `version INTEGER` 相当の列定義は現れない（`credential_version` という別名の列はあるが、OCC 用の汎用 `version` 列ではない）。コメント行 29 に「No OCC `version` column.」という記述がある。

---

## 項目9: 新規の秘密が `.dev.vars.example` に帰属つきで宣言されている

### `apps/web/.dev.vars.example` 全文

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
#   SESSION_SECRET               — request Worker
#   MAIL_PROVIDER_API_KEY        — request Worker (the mail consumer lives there)
#   DIRECTORY_ROUTING_SECRET     — request Worker (canonical → full-length HMAC)
#   IDENTITY_MAIL_ENCRYPTION_KEY — state Worker (never leaves the Durable Object)
#   PROVIDER_IDEMPOTENCY_KEY     — state Worker (never leaves the Durable Object)
#
# **DIRECTORY_ROUTING_SECRET and IDENTITY_MAIL_ENCRYPTION_KEY are
# distributed to opposite Workers on purpose.** The request Worker can
# compute where a credential lives and cannot read any address back;
# the state Worker can read an address back and cannot compute where
# anything lives. Handing either key to both Workers collapses that
# split, and nothing in the code would notice.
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
# that never leave a Durable Object, the reset-token derivation key still
# has its ownership declared by the password-reset slice (#12). The
# **previous** keyring entry and the rotation key commitment are added by
# #67. `SESSION_SECRET` is listed above even though it predates this
# table, so that the table reads as "the secrets declared so far" rather
# than "all of them" — otherwise a later slice could take it for a
# complete list and drop its own entry.
#
# Each secret is installed against the config of the Worker that owns it:
#
#   wrangler secret put SESSION_SECRET               --config wrangler.staging.toml
#   wrangler secret put MAIL_PROVIDER_API_KEY        --config wrangler.staging.toml
#   wrangler secret put DIRECTORY_ROUTING_SECRET     --config wrangler.staging.toml
#   wrangler secret put IDENTITY_MAIL_ENCRYPTION_KEY --config wrangler.state.staging.toml
#   wrangler secret put PROVIDER_IDEMPOTENCY_KEY     --config wrangler.state.staging.toml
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
# It is the key material of the **active** keyring entry. The generation
# number and the bucket count are not variables: they are properties of
# the generation itself, fixed in
# `adapters/cloudflare/crypto/keyring.ts`, because changing the bucket
# count re-buckets every credential already stored and is therefore a new
# generation rather than a new setting. The `previous` entry and the
# rotation commitment arrive with #67.
#
#   openssl rand -base64 48
#
# At least 32 characters.
DIRECTORY_ROUTING_SECRET=""

# AES-256-GCM key protecting the canonical credential value
# (`credential_mappings.encrypted_canonical`). Owner: **state Worker** —
# it never leaves the Identity Directory Durable Object, which is what
# keeps a stored address unreadable to the request Worker and to anything
# that only reaches the routing key.
#
#   openssl rand -base64 48
#
# At least 32 characters. Only one generation exists; re-encryption under
# a second one arrives with #67.
IDENTITY_MAIL_ENCRYPTION_KEY=""

# HMAC key from which each Durable Object derives the
# `providerIdempotencyKey` it hands back in the send-materials response.
# Owner: **state Worker**. It never leaves the Durable Object: the
# consumer receives the finished key and can neither derive nor verify it.
#
#   openssl rand -base64 48
PROVIDER_IDEMPOTENCY_KEY=""
```

### `grep -n 'state Worker\|request Worker\|wrangler secret put' apps/web/.dev.vars.example`

exit=0。出力そのまま（21件）:

```
5:# a Worker binding, mirroring `wrangler secret put` for production. Never
14:# There are two Workers. The request Worker serves HTTP, does the
15:# CPU-bound work and hosts the queue consumers; the state Worker owns the
18:#   SESSION_SECRET               — request Worker
19:#   MAIL_PROVIDER_API_KEY        — request Worker (the mail consumer lives there)
20:#   DIRECTORY_ROUTING_SECRET     — request Worker (canonical → full-length HMAC)
21:#   IDENTITY_MAIL_ENCRYPTION_KEY — state Worker (never leaves the Durable Object)
22:#   PROVIDER_IDEMPOTENCY_KEY     — state Worker (never leaves the Durable Object)
25:# distributed to opposite Workers on purpose.** The request Worker can
27:# the state Worker can read an address back and cannot compute where
35:# where the state Worker receives `SESSION_SECRET` and
38:# `wrangler secret put --config` against one Worker's config only.
51:#   wrangler secret put SESSION_SECRET               --config wrangler.staging.toml
52:#   wrangler secret put MAIL_PROVIDER_API_KEY        --config wrangler.staging.toml
53:#   wrangler secret put DIRECTORY_ROUTING_SECRET     --config wrangler.staging.toml
54:#   wrangler secret put IDENTITY_MAIL_ENCRYPTION_KEY --config wrangler.state.staging.toml
55:#   wrangler secret put PROVIDER_IDEMPOTENCY_KEY     --config wrangler.state.staging.toml
68:# At least 32 characters. Owner: request Worker.
99:# (`credential_mappings.encrypted_canonical`). Owner: **state Worker** —
101:# keeps a stored address unreadable to the request Worker and to anything
112:# Owner: **state Worker**. It never leaves the Durable Object: the
```

---

## 項目10: spec 側の台帳と設計ドキュメントが更新されている

### `grep -nE 'HMAC|bucket|暗号|AES|sessionEpoch|セッション世代|初期化分岐' spec/inventory/adapter.md | head -40`

exit=0。33件がヒット（`grep -c` で確認済み。`head -40` を通しても全33件が表示される）。抜粋（先頭数件、全文は下記グレップ結果参照）:

```
11:| ADP-password-reset-tokens-001 | schema: password_reset_tokens | ...
22:| ADP-credential-locators-001 | schema: credential_locators | ...
28:| ADP-credential-mappings-001 | schema: credential_mappings | ... 暗号化して書く ... encrypted_canonical / encryption_generation / encryption_nonce の3列 NOT NULL ...
29:| ADP-rotation-checkpoints-001 | schema: rotation_checkpoints | ...
31:| ADP-meta-002 | schema: _meta（Identity Directory DO） | ...
32:| ADP-outbox-events-001 | schema: outbox_events（User Data DO） | ...
34:| ADP-reset-request-windows-001 | schema: reset_request_windows | ...
43:| ADP-identity-004 | CredentialMappingRepository.findByEmail | ... HMAC で bucket を決めて ...
44:| ADP-identity-005 | CredentialMappingRepository.findBySsoIdentity | ...
53:| ADP-identity-014 | PasswordResetTokenPort.issue | ...
55:| ADP-identity-016 | MailSender.sendPasswordResetMail | ...
56:| ADP-identity-017 | CredentialMappingRepository.findByCredentialId | ...
66:| ADP-identity-027 | PasswordResetThrottlePort.claimWindow | ...
69:| ADP-identity-030 | locator の導出と bucket 選択 | ... HMAC-SHA-256 ...
70:| ADP-identity-031 | canonical の封緘と開封（PII 3列） | ... AES-256-GCM ...
71:| ADP-identity-032 | keyring（写像鍵 / メール暗号鍵） | ...
72:| ADP-identity-033 | identity のゲートウェイ（ユースケース → 2つの DO） | ...
73:| ADP-identity-034 | セッションの `sessionEpoch` 照合（認証ミドルウェア） | ...
74:| ADP-identity-035 | CredentialMappingWriter.reserveCredential | ...
167:| ADP-outbox-relay-001 | Outbox relay（DO の `alarm()` の中） | ...
168:| ADP-mail-consumer-001 | mail consumer（request Worker の `queue()` ハンドラ） | ...
177:| ADP-rotation-remap-001 | `remap-chunk`（移送元 bucket） | ...
178:| ADP-rotation-remap-002 | `import-remapped-mappings`（移送先 bucket） | ...
179:| ADP-rotation-remap-004 | `record-remapped-locator`（User Data DO） | ...
180:| ADP-rotation-remap-005 | `read-rotation-checkpoint`（各 bucket） | ...
181:| ADP-rotation-commitments-001 | 鍵コミットメント（state Worker のデプロイ変数） | ...
182:| ADP-rotation-encryption-001 | `rotate-encryption` の起動 RPC（各 bucket） | ...
192:| ADP-saga-terminal-001 | 終端モード（ジョブランナーの分岐） | ...
193:| ADP-saga-recovery-001 | 新規登録 saga の後始末（段 S1〜S4。コーディネーター bucket） | ...
195:| ADP-saga-recovery-003 | credential 変更 saga の後始末（段 C1。Identity Directory bucket） | ...
196:| ADP-saga-recovery-004 | `abandon-account`（User Data DO） | ...
197:| ADP-saga-recovery-005 | `cancel-reservation`（Identity Directory bucket） | ...
199:| ADP-saga-gate-001 | migration ゲートの初期化分岐 | ...
20:| ADP-account-001 | schema: account | ... session_epoch ...
```

（各行の全文は非常に長いため要旨のみ抜粋。詳細本文は `spec/inventory/adapter.md` の該当行番号を参照。"初期化分岐" は `ADP-saga-gate-001`（199行目）に出現。）

### `grep -nE 'HMAC|bucket|暗号|sessionEpoch' spec/inventory/domain.md spec/inventory/test.md | head -30`

exit=0。ヒット行（domain.md 側、要旨）:

```
spec/inventory/domain.md:41:| DOM-identity-038 | AccountStore.find | ... sessionEpoch ...
spec/inventory/domain.md:42:| DOM-identity-039 | AccountStore.advanceSessionEpoch | ...
spec/inventory/domain.md:43:| DOM-identity-040 | AccountStore.advanceResetVersion | ... sessionEpoch で代用しない
spec/inventory/domain.md:53:| DOM-identity-050 | PasswordResetThrottlePort.claimWindow | ... HMAC ...
spec/inventory/domain.md:56:| DOM-identity-053 | AccountStore が射程に持つ2つの書き手 | ... sessionEpoch を進める ...
spec/inventory/domain.md:57:| DOM-identity-054 | CredentialMappingReader | ... bucket ...
spec/inventory/domain.md:58:| DOM-identity-055 | CredentialAttemptRecorder.recordAttemptOutcome | ...
spec/inventory/domain.md:59:| DOM-identity-056 | CredentialCoordinate / SealedCanonical | ...
```

test.md 側（要旨、sessionEpoch 関連のテストケース行）:

```
spec/inventory/test.md:75:| TC-changePassword-016 | sessionEpoch の前進 | ...
spec/inventory/test.md:118:| TC-executePasswordReset-018 | sessionEpoch の前進 | ...
spec/inventory/test.md:139:| TC-linkSsoCredential-004 | sessionEpoch を進めない | ...
spec/inventory/test.md:256:| TC-unlinkSsoCredential-003 | sessionEpoch の前進 | ...
spec/inventory/test.md:894:| TC-outboxDelivery-026 | 同じ起床で claim した行の owner_token の相異 | ...
spec/inventory/test.md:897〜949 各行: TC-keyRotation-001〜033、TC-sagaRecovery-006〜013（HMAC / bucket / 暗号 関連の記述含む）
```

### `grep -nE 'DOM-identity-03[89]|DOM-identity-040|ADP-identity-01[89]|ADP-identity-020|ADP-identity-02[89]' spec/inventory/domain.md spec/inventory/adapter.md`

exit=0。出力（各行 先頭200文字に切り詰めて再掲。実行順は adapter.md → domain.md の順で返った）:

```
spec/inventory/adapter.md:20:| ADP-account-001 | schema: account | spec/database/index.md#account | 単一行テーブル。`status`（active/deleting/deleted）・`session_epoch`（セッション失...
spec/inventory/adapter.md:57:| ADP-identity-018 | AccountStore.find | spec/domains/identity.md#accountstore | `account` の単一行から `status` / `session_epoch` / `reset_version` を読む（`id`...
spec/inventory/adapter.md:58:| ADP-identity-019 | AccountStore.advanceSessionEpoch | spec/domains/identity.md#accountstore | `UPDATE account SET session_epoch = session_epoch + 1` の単独文（**OCC...
spec/inventory/adapter.md:59:| ADP-identity-020 | AccountStore.advanceResetVersion | spec/domains/identity.md#accountstore | `reset_version` を1つ進め、**進めた後の値を返す**（`RETURNIN...
spec/inventory/adapter.md:63:| ADP-identity-024 | CredentialLocatorStore.advanceCredentialVersion | spec/domains/identity.md#credentiallocatorstore | `WHERE credential_id = ?` の単独 UPDATE で `cr...
spec/inventory/adapter.md:67:| ADP-identity-028 | AccountStore.initializeCallerBinding | spec/domains/identity.md#accountstore | `account.caller_token` への単独 `UPDATE`（**OCC の `version` は...
spec/inventory/adapter.md:68:| ADP-identity-029 | AccountStore.beginDeletion | spec/domains/identity.md#accountstore | `UPDATE account SET status='deleting', session_epoch = session_epoch + 1 WHERE st...
spec/inventory/domain.md:41:| DOM-identity-038 | AccountStore.find | spec/domains/identity.md#AccountStore | `status`（active/deleting/deleted）・`sessionEpoch`・`resetVersion` を返す。**`User...
spec/inventory/domain.md:42:| DOM-identity-039 | AccountStore.advanceSessionEpoch | spec/domains/identity.md#AccountStore | セッションの世代を1つ進める。**進める操作は4つだけ**...
spec/inventory/domain.md:43:| DOM-identity-040 | AccountStore.advanceResetVersion | spec/domains/identity.md#AccountStore | リセット世代を1つ進め、**進めた後の値を返す**。失効...
```

クエリで指定した `DOM-identity-038/039/040`、`ADP-identity-018/019/020`、`ADP-identity-028/029` はすべて台帳に存在し、それぞれ主キー列（1列目の ID）としてヒットした。加えて2行、正規表現の各代替パターンに直接は合致しない ID を持つ行がヒットしている:

- `adapter.md:20`（主 ID は `ADP-account-001`）— 本文中に `` `ADP-identity-029` `` という他項目への参照が含まれているため、その部分文字列に `ADP-identity-02[89]` がマッチしてヒットした。
- `adapter.md:63`（主 ID は `ADP-identity-024`）— 本文中に `` `ADP-identity-020` `` という他項目への参照が含まれているため、その部分文字列に `ADP-identity-020` がマッチしてヒットした。

いずれも grep が行全体を対象にマッチさせた結果であり、行の主 ID そのものが新たにパターンへ追加されたわけではない。

### `grep -n '実装が決める\|実装形は' spec/domains/identity.md`

出力なし。exit=1

### `grep -n '最小形\|単一世代' spec/rotation/index.md | head`

exit=0。出力（10件、`head` の既定10行）:

```
18:9. 本ファイルが「(Rn)」と引くラベルは2世代並存規則である。単一世代でも成立する規則群は spec 側の各正本に吸収済みで、本ファイルが前提として使うのは...
20:## 初期状態 — 単一世代
22:**keyring は active 1件 + previous 0〜1件であり、previous を持たない単一世代が初期状態である。**...
29:**限界。** 単一世代は**鍵をローテーションできる状態ではない。**...
39:- **previous を持つ世代集合を配布する時点で、コミットメントも keyring と対で必須になる**...**単一世代のあいだは評価する相手が無い**...
42:- keyring とコミットメントは**同じ役割つき世代集合を持つように対でデプロイする**。...
103:- **削除の no-op 確定（追い越し窓の封止）。**...**退避座標が単一世代なら即確定し**...
177:| クレデンシャル変更 saga（`resume-credential-change`） | ...単一世代と同じ...
181:| login（パスワード / SSO とも。到達性検査と失敗カウンタの書き戻し） | ...単一世代と同じ（書き戻しは移送先のみ）...
```

（`最小形` はヒットせず、`単一世代` のみヒット。）

### `git diff --stat main...HEAD -- spec/ docs/`

exit=0。出力全文:

```
 docs/backend_implementation_example.md          | 63 +++++++++++---------
 docs/test.md                                    | 29 +++++-----
 spec/async/index.md                             |  2 +-
 spec/database/index.md                          |  5 +-
 spec/domains/identity.md                        | 77 ++++++++++++++++++++++---
 spec/domains/index.md                           |  2 +-
 spec/inventory/adapter.md                       | 42 +++++++++-----
 spec/inventory/domain.md                        | 15 +++--
 spec/inventory/test.md                          |  8 ++-
 spec/inventory/usecase.md                       |  6 +-
 spec/rotation/index.md                          | 15 ++++-
 spec/testcases/identity/getCurrentUser.md       |  3 +-
 spec/testcases/identity/loginWithPassword.md    |  2 +-
 spec/testcases/identity/registerWithPassword.md |  5 +-
 spec/usecases/identity.md                       | 31 +++++-----
 15 files changed, 204 insertions(+), 101 deletions(-)
```

---

## エッジケース4: 実機で状態を作れない5件の委譲先テスト

### `pnpm test:integration 2>&1 | grep -E 'TC-loginWithPassword-01[3-7]|TC-getCurrentUser|credentialVersion|changeState|sessionEpoch' | head -40`

**実行結果: 出力なし（0件）**

観測: `pnpm test:integration` のデフォルトレポーターはファイル数・テスト数のサマリーのみを出力し、個々のテスト名（したがって TC 番号や `credentialVersion` / `changeState` / `sessionEpoch` という語）を一切出力しない。そのため、このコマンドをそのまま実行すると grep にマッチする行が存在しない。

### 上記5件を含む TC の実行状況（`--reporter=verbose` を使用）

`pnpm test:integration -- --reporter=verbose` は `--` の二重付与により verbose が反映されなかったため、`npx vitest run --config vitest.config.integration.ts --reporter=verbose` を直接実行した。結果は上の「項目1」節に記載の summary（Test Files 16 passed / Tests 226 passed、exit=0）と一致し、以下の行が verbose ログに現れた（すべて `✓` = パス表示）:

- **TC-loginWithPassword-013**（`credentialVersion` 不一致 = "refuses a locator whose version disagrees with the directory row"）:
  ```
  ✓ |durable-objects| packages/core/src/application/identity/__tests__/loginWithPassword.integration.test.ts > the reachability check > refuses a locator whose version disagrees with the directory row (TC-loginWithPassword-013) 34ms
  ```
- **TC-loginWithPassword-014**（`changeState` 中間状態 = "credentials that fall to dummy material"）:
  ```
  ✓ |durable-objects| ...loginWithPassword.integration.test.ts > credentials that fall to dummy material > refuses both the old and the new password while a change is pending (TC-loginWithPassword-014) 41ms
  ✓ |durable-objects| ...loginWithPassword.integration.test.ts > credentials that fall to dummy material > refuses both the old and the new password while a change is advanced (TC-loginWithPassword-014) 228ms
  ```
- **TC-loginWithPassword-015**（`nextAttemptAllowedAt` 未到達 = "answers a locked-out credential identically..."）:
  ```
  ✓ |durable-objects| ...loginWithPassword.integration.test.ts > credentials that fall to dummy material > answers a locked-out credential identically for a right and a wrong password, and counts neither (TC-loginWithPassword-015) 39ms
  ```
- **TC-loginWithPassword-017**（鍵ローテーション中の両世代並存 = "signs in while two generations of the locator are held"）:
  ```
  ✓ |durable-objects| ...loginWithPassword.integration.test.ts > the reachability check > signs in while two generations of the locator are held (TC-loginWithPassword-017) 49ms
  ```
- **sessionEpoch 前進後の失効**（`apps/web/app/presentation/__tests__/currentUser.test.ts`。integration ではなく unit テストであり、`pnpm test`（unit フェーズ）に含まれる。個別に `npx vitest run apps/web/app/presentation/__tests__/currentUser.test.ts --reporter=verbose` を実行して確認した）:
  ```
  ✓ apps/web/app/presentation/__tests__/currentUser.test.ts > the session generation check > refuses a token issued before the generation advanced 0ms

   Test Files  1 passed (1)
        Tests  13 passed (13)
  ```

**skip の数と対象**: verbose 統合テストログ全体で "skip" を含む行は1件のみで、それはテスト名の文言（`skips a row whose lease has not expired`、`TC-outboxDelivery-007`）であり、行頭記号は `✓`（パス扱い）。実際に vitest がスキップと報告したテスト（`↓` 記号や `Tests ... skipped` のサマリー）は unit・integration いずれのログにも0件。

---

## 実行できなかったコマンド

なし。指示された全コマンドを実行できた。ただし `pnpm test:integration -- --reporter=verbose` は `--` の二重付与によりオプションが反映されず（`vitest run --config vitest.config.integration.ts -- --reporter=verbose` という形で `--reporter=verbose` 側がさらに別の `--` の後ろに置かれた）、意図した verbose 出力が得られなかったため、代替として `npx vitest run --config vitest.config.integration.ts --reporter=verbose` を直接実行した。この代替コマンドは testing.md に明記されたものではないが、testing.md が要求する「verbose reporter が使えるか試す」という指示に従った結果である。

### Worker / Infra

#### Blockers

なし

#### Warnings

- **[W-001]** `docs/test.md` の `FakeLogger` の説明が、この PR で削除した `eventRelayWorker` を「relay worker」として指し続けている
  - 場所: `docs/test.md:36`
  - 理由: 同じファイルの他の箇所（unit / integration の Targets・Naming・Timeout 節・Coverage 節）は「relay worker」「outbox poll / dispatch」「`outboxRepository.integration.test.ts`」といった旧構成の語を今回すべて書き換えているのに、この1行だけ残っている。`packages/core/src/application/workers/eventRelayWorker.ts` は本 PR で削除済みで、relay は各 DO の `alarm()` の中にしか存在しない。実際に `FakeLogger` を使っているのは `loginWithPassword.test.ts` / `logout.test.ts` / `errorResponseMiddleware.test.ts` の3つ（usecase と presentation）だけで、DO 側の relay テストは `FakeLogger` を使っていないため、この記述は読み手を存在しないモジュールへ誘導する
  - 提案: 「the relay worker / usecase」を、現に `FakeLogger` が使われている層（usecase / presentation ミドルウェア）の語に置き換える。relay の observability は DO 統合テスト側の話なので、ここで名指しする必要はない

- **[W-002]** README の `scripts/` の注記が、レンダリングされる config を1本しか書いていない
  - 場所: `README.md:41`
  - 理由: `apps/web/scripts/render-wrangler.ts` は今回 `targets` 配列を持つ形に変わり、1ステージにつき `wrangler.<stage>.toml`（request）と `wrangler.state.<stage>.toml`（state）の**2本**を出力する。スクリプト自身の JSDoc も「Two files come out per stage … Rendering both from the same Pulumi outputs is what keeps the request config's `script_name` and the state config's `name` in agreement」と、2本同時レンダリングを整合性の担保として明示している。README のこの行はその担保が読み取れない旧記述のまま
  - 提案: `render-wrangler.ts (renders both Workers' wrangler.<stage>.toml from their .tpl)` 程度に直す。`.tpl` ヘッダ側の「renders BOTH request and state configs」と表現を合わせるのが素直

#### カバレッジ

実地検証（このラウンドで実行したもの）:

- `pnpm typecheck` — 通過（root `tsgo` / `@repo/core` / `@repo/web` の `tsgo && tsgo -p tsconfig.state.json` / infra `tsc`）。state Worker の型検査が実際に走っていることを確認
- `pnpm lint` / `pnpm format:check` — 通過
- `pnpm test:unit` — 34 files / 910 tests 通過（`wranglerConfig.test.ts` を含む）
- `pnpm test:integration` — 12 files / 184 tests 通過（d1 / durable-objects の2 project）
- `pnpm build` — 通過。request Worker（`dist/server`）と state Worker（`dist/tanstack_start_template_state`）の2本が出力されることを確認
- `pnpm preview` + curl — **AC-19 を実地で確認**。トップページは 307 → `/login` で 200、`/__diagnostics/schema-version` が `{"locator":"dir:g1:b0","schemaVersion":null}` を 200 で返し（request Worker → state Worker の DO RPC が1往復している）、`?locator=user-1` は 400。deployed の `.tpl` に `DIAGNOSTICS_ENABLED` が無いことは unit テスト側で担保されている
- `@cloudflare/vite-plugin` 1.47.0 の `dist/index.mjs` を実地確認 — `workerNameToDurableObjectExportsMap.get(value.script_name)?.add(...)` が実在し、`script_name` 不一致が silent no-op になるという `wrangler.toml` / `wranglerConfig.test.ts` / `server.cloudflare.ts` の記述が正しいことを裏取り。`auxiliaryWorkers` も `index.d.mts` に実在
- `wrangler` 4.114.0 の `cli.js` を実地確認 — `wrangler types` の `--env-interface` / `--include-runtime` / positional path が実在
- module scope の副作用（#40 再発）— `randomUUID` / `crypto.*` の呼び出しが全て関数本体の内側にあることを grep で確認。`server.cloudflare.ts` / `state.ts` / `queueHandlers.ts` に throw する top-level 実行なし。`createDeliveryTuning` は `createQueueContainer` と DO の RPC / `alarm()` 側だけから呼ばれる
- 秘密の帰属 — `PROVIDER_IDEMPOTENCY_KEY` 未設定時に `identityDirectoryDurableObject.ts:82` の `requireDerivationKey()` が `ConfigurationError` で fail-closed することを確認（空文字列も弾く）
- 旧構成の残骸 — `pruner` / `eventRelayWorker` / `serviceBindingRelay` / `[env.consumer]` / `[env.dlq]` / `crons` / `[[services]]` / `relayTrigger` / `outboxRepository` / `idempotencyStore` を repo 全体に grep。config・スクリプト・docs に残存なし（`processed_events` は D1 の migration 履歴と drop SQL にのみ残る、正しい形）
- `.gitignore` — `wrangler.state.{staging,production}.toml` と `worker-configuration.state.d.ts` が無視され、`.tpl` 6本と `wrangler.toml` / `wrangler.state.toml` が tracked であることを `git ls-files` で確認

確認: `.gitignore`, `README.md`, `apps/web/.dev.vars.example`, `apps/web/app/server.cloudflare.ts`, `apps/web/app/worker/cloudflare/__tests__/env.d.ts`, `apps/web/app/worker/cloudflare/__tests__/handlers.integration.test.ts`, `apps/web/app/worker/cloudflare/__tests__/queueHandlers.integration.test.ts`, `apps/web/app/worker/cloudflare/__tests__/wranglerConfig.test.ts`, `apps/web/app/worker/cloudflare/consumer.ts`, `apps/web/app/worker/cloudflare/dlq.ts`, `apps/web/app/worker/cloudflare/handlers.ts`, `apps/web/app/worker/cloudflare/pruner.ts`, `apps/web/app/worker/cloudflare/queueHandlers.ts`, `apps/web/app/worker/cloudflare/relay.ts`, `apps/web/app/worker/cloudflare/state.ts`, `apps/web/app/worker/cloudflare/stateEnv.check.ts`, `apps/web/package.json`, `apps/web/scripts/render-wrangler.ts`, `apps/web/tsconfig.json`, `apps/web/tsconfig.state.json`, `apps/web/vite.config.cloudflare.ts`, `apps/web/wrangler.production.toml.tpl`, `apps/web/wrangler.staging.toml.tpl`, `apps/web/wrangler.state.production.toml.tpl`, `apps/web/wrangler.state.staging.toml.tpl`, `apps/web/wrangler.state.toml`, `apps/web/wrangler.toml`, `docs/backend_implementation_example.md`, `docs/runtime_cloudflare.md`, `docs/test.md`, `infra/cloudflare/pulumi/resources/index.ts`, `package.json`, `vitest.config.d1.ts`, `vitest.config.do.ts`, `vitest.config.integration.ts`, `packages/core/src/adapters/cloudflare/doStubs.ts`, `packages/core/src/adapters/cloudflare/queueMessage.ts`, `packages/core/src/adapters/cloudflare/workers-runtime.d.ts`, `packages/core/src/adapters/cloudflare/serviceBindingRelayTrigger.ts`, `packages/core/src/adapters/d1/__tests__/env.d.ts`, `packages/core/src/application/delivery/tuning.ts`, `packages/core/src/application/di/serverCloudflare.ts`, `packages/core/src/application/di/secrets.ts`, `packages/core/src/application/di/types.ts`, `packages/core/src/application/ports/relayTrigger.ts`

差分外だが判断のために読んだもの: `packages/core/src/adapters/cloudflare/durableObjectBase.ts`（`StateWorkerEnv`）, `packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts`（導出鍵ガード）, `packages/core/src/adapters/cloudflare/resetMailMaterials.ts`, `infra/cloudflare/pulumi/package.json`, `infra/cloudflare/pulumi/routes/index.ts`, `vitest.config.ts`, `apps/web/worker-configuration.state.d.ts`（生成物）

スキップ:

- `.thread/51/**`（`adr.md` / `plan.md` / `progress.md` / `steps.md` / `testing.md` / `review/*` の全ファイル） — 計画・レビューの成果物でコードではない
- `packages/core/src/domain/**`（`common/event.ts`, `common/__tests__/event.test.ts`, `identity/entity.ts`, `identity/__tests__/entity.test.ts`, `identity/__tests__/eventTypeRoster.test.ts`, `identity/events.ts`, `identity/passwordResetRequested.ts`, `identity/ports/mailSender.ts`） — Domain 観点
- `packages/core/src/application/**` のうち `delivery/tuning.ts` / `di/*` を除く全ファイル（`delivery/types.ts`, `delivery/__tests__/*`, `di/__tests__/*`, `di/env.ts`, `errors.ts`, `events/buildDecoder.ts`, `execution/*`, `identity/*`, `ports/idempotencyStore.ts`, `ports/outboxRepository.ts`, `workers/*`, `__tests__/helpers.ts`） — Application 観点
- `packages/core/src/adapters/cloudflare/**` のうち `doStubs.ts` / `queueMessage.ts` / `workers-runtime.d.ts` / `serviceBindingRelayTrigger.ts` を除く全ファイル（DO 本体・runner・relay・schema・stores・`__tests__/*`） — Adapter 観点
- `packages/core/src/adapters/d1/**` のうち `__tests__/env.d.ts` を除く全ファイル（`__tests__/{helpers,setup,*.integration.test}.ts`, `migrations/*`, `repositories/*`, `schema.ts`, `unitOfWork.ts`） — Adapter 観点
- `packages/core/src/adapters/console/mailSender.ts` — Adapter 観点

### Worker / Infra

#### Blockers

なし

#### Warnings

- **[W-001]** `worker-configuration.state.d.ts` は生成されるが、リポジトリのどの TypeScript プログラムからも到達できず、コメントが示す退避路も成立しない
  - 場所: `apps/web/tsconfig.json:3-14`, `apps/web/package.json:7-8,15`
  - 理由: 生成物の実体（ローカルで確認）は先頭に import / export を持たない **グローバルスクリプト**で、`StateEnv` は `declare` されたグローバル interface であってモジュール export ではない。したがってコメントの「A consumer of `StateEnv` imports it from the file explicitly」は文字どおりには実行できず、仮に `/// <reference>` などでプログラムに引き込めば `Cloudflare.GlobalProps.mainModule`（両ファイルで型が異なる）と `StringifyValues` の重複がそのまま再発する — つまり `exclude` が避けている衝突そのものに戻る。結果として `postinstall` / `predev:cf` / `cf:types` の3本が毎回生成するこのファイルは、state Worker のバインディング（`EVENTS_QUEUE` / `PROVIDER_IDEMPOTENCY_KEY`）に対して型検査を1つも与えていない。AC-15 の「別の出力ファイル・別の interface 名で2本走る」は字面としては満たされているが、得られる保証は0である
  - 提案: (a) state 側だけを対象にする小さな tsconfig（`worker-configuration.state.d.ts` + `app/worker/cloudflare/state.ts` のみを include）を足して `pnpm typecheck` に載せ、生成物を実際に効かせる。あるいは (b) 生成物が「wrangler 自身のための出力で、どのプログラムからも参照されない」ことをコメントに書き切り、成立しない退避路の記述を削る。どちらを採るにせよ、現在の「参照できるはず」という記述は残さない

- **[W-002]** `queue()` の batch 全体 catch が、DLQ の batch に対しても `retryAll()` に倒れる
  - 場所: `apps/web/app/server.cloudflare.ts:129-141`
  - 理由: `handleDlqBatch` は「記録して ack、throw は絶対に外へ出さない」を明示的な契約にしており（`queueHandlers.ts` の JSDoc とテスト `acks even when the log itself fails`）、その理由は DLQ が終端シンクで、retry が「1回の再配送のあと恒久破棄」でしかないからである。ところが entry の fallback は `batch.queue` を見ずに `retryAll()` を呼ぶので、DLQ の batch もこの経路に入りうる。発火条件は `createQueueContainer(env)` の throw（= `createDeliveryTuning()` の制約違反）で、これは決定的な失敗なので、設定を誤っている間は **DLQ に落ちたメッセージが毎回破棄され続ける**。`ConsoleLogger.error` は残るが `cause` だけで `event.id` / `type` を含まないため、オペレーターが手にする記録は「何かが壊れた」だけになる
  - 提案: fallback を `batch.queue.endsWith("-dlq")` で分岐し、DLQ 側は（ログを出したうえで）`ackAll()` にする。あるいは container の構築を try の外に出し、失敗時も既定 logger で DLQ 分岐だけは進める。いずれにせよ「DLQ は retry しない」という契約を entry 側でも守る形にする

- **[W-003]** `docs/runtime_cloudflare.md` が「全文が実装と食い違う」ことを本文で説明したまま残り、README がその但し書きを3回繰り返している
  - 場所: `docs/runtime_cloudflare.md:3-4`, `README.md:51,79,126`
  - 理由: この PR で運用情報の実体は `.tpl` ヘッダと `.dev.vars.example` に移り、README もそこを指すようになった。にもかかわらず旧本文（存在しない `pnpm deploy:<stage>:relay` / `OUTBOX_*` / cron 表 / Service Binding）はそのまま残り、代わりに警告バナーが「何が消えたか」「どのコマンドが存在しないか」を経緯として列挙する形に伸びている。CLAUDE.md の「ギャップは閉じるか Issue で追跡する — docs には記録しない」に照らすと、追跡先（#38）が書かれている点は満たすが、記述の大半は差分の弁明になっている。加えて README 側にも同じ「#38 が書き直すまで D1 時代の記述」という注意が3箇所に散っており、読者は同じ免責を4回読むことになる
  - 提案: #38 を待たずに済む範囲として、`docs/runtime_cloudflare.md` の本文（Worker matrix / Deployment / Cron triggers / Retry budget / Secrets）を削り、`.tpl` ヘッダ・`.dev.vars.example`・`README.md` への転送と #38 への追跡だけを残すスタブにする。README 側の但し書きも1箇所（Reference runtime）に集約する

#### 確認した内容（要点）

- **2 Worker 構成の整合**: request 3ファイル（`wrangler.toml` / `.staging.toml.tpl` / `.production.toml.tpl`）の `script_name` と state 3ファイルの `name` が対で一致。`new_sqlite_classes` が両クラスを宣言し `new_classes` は不在。`wranglerConfig.test.ts` が同じ照合を静的にも張っている
- **Queue 配線**: producer は state 側だけ（relay が `alarm()` 内で publish するため）、consumer は request 側に events / DLQ の2本。events consumer に `max_retries = 3` と `dead_letter_queue` があり、DLQ consumer には dead-letter target が無い。`DELIVERY_TUNING_DEFAULTS` との一致がテストで固定され、`--message-retention-period-secs 600` が `dlqRetentionMs` と突き合わされている
- **entry point の責務**: `state.ts` は DO クラスの再 export のみ（`fetch` は 404）、relay の独自 entry は無い。旧 relay / consumer / pruner / dlq とその deploy スクリプト・cron・Service Binding は全滅を確認（`grep` で残骸なし）
- **module scope の副作用**: 新規 adapter / worker モジュールにトップレベルの実行・throw は無し。`createDeliveryTuning()` の検証は DI factory と DO の RPC / `alarm()` 側だけで走る（#40 の再発なし）
- **queue ハンドラ**: per-message catch → `retry()`、ログの投影は `event.id` / `type` / `CodedError.code` のみ。DLQ は記録して ack、外部転送なし（`fetch` スパイで検証済み）。W-002 の1点を除いて `queue()` から throw は抜けない
- **ビルド配線**: `auxiliaryWorkers` は `@cloudflare/vite-plugin@1.47.0` の実 API（`index.d.mts:142`）と一致。state 側の DO 実装は `packages/core` 側の program で型検査されるので、`apps/web/tsconfig.json` の `exclude` で型を失っていない
- **実地検証**: `pnpm build` 成功 → `vite preview` で boot、トップページ 307、`/__diagnostics/schema-version` が 200 + `{"locator":"dir:g1:b0","schemaVersion":null}`（未初期化を書き込みなしで返す）、`?locator=user-1` は 400。AC-19 の2点を満たす。`pnpm typecheck` / `pnpm lint` / `pnpm format:check` / `pnpm test`（unit + integration）すべて成功（AC-20）
- **秘密の帰属**: `.dev.vars.example` の4件（`SESSION_SECRET` / `MAIL_PROVIDER_API_KEY` / `DIRECTORY_ROUTING_SECRET` = request、`PROVIDER_IDEMPOTENCY_KEY` = state）と、全数でない旨・ローカルでは分離が成立しない旨の注記が実装と一致。`PROVIDER_IDEMPOTENCY_KEY` は空文字も未設定として `SystemError` に倒れる。デプロイ config に秘密は1つも入っていない
- **docs 照合**: `docs/backend_implementation_example.md` の書き替え本文に出るシンボル・パスを実コードで裏取り（`Version.initial/next`、`RehydrationError`、`requireSessionSecret`、`UsecaseContainer`、`CommonUnitOfWorkContext` / `UserDataUnitOfWorkContext` / `IdentityDirectoryUnitOfWorkContext`、`EnqueueJobInput`、`JOB_KIND_POLICY`、`JobHandler` の context 4項目と `finished` / `rearm` / `yield`、`TerminalStageSelector`、`AsyncWorkDurableObject` / `enterRpc` / `runUnitOfWork` / `takeRearmRequest` / `failureLabel`、`listQuarantinedEvents` / `requeueQuarantinedEvent` / `readSchemaVersion`、`pending.addOcc`、`changeTrashRetentionDays`、例の `resume-link` / `operations.kind = 'signup'`）。ディレクトリツリーも実ファイルと一致。不一致は見つからなかった。`docs/test.md` の project 分割・`setupFiles` の射程・`include` 許可リストの記述も `vitest.config.{d1,do,integration}.ts` と一致

#### カバレッジ

- 確認: `.gitignore`, `README.md`, `apps/web/.dev.vars.example`, `apps/web/app/server.cloudflare.ts`, `apps/web/app/worker/cloudflare/__tests__/env.d.ts`, `apps/web/app/worker/cloudflare/__tests__/handlers.integration.test.ts`, `apps/web/app/worker/cloudflare/__tests__/queueHandlers.integration.test.ts`, `apps/web/app/worker/cloudflare/__tests__/wranglerConfig.test.ts`, `apps/web/app/worker/cloudflare/consumer.ts`, `apps/web/app/worker/cloudflare/dlq.ts`, `apps/web/app/worker/cloudflare/handlers.ts`, `apps/web/app/worker/cloudflare/pruner.ts`, `apps/web/app/worker/cloudflare/queueHandlers.ts`, `apps/web/app/worker/cloudflare/relay.ts`, `apps/web/app/worker/cloudflare/state.ts`, `apps/web/package.json`, `apps/web/scripts/render-wrangler.ts`, `apps/web/tsconfig.json`, `apps/web/vite.config.cloudflare.ts`, `apps/web/wrangler.production.toml.tpl`, `apps/web/wrangler.staging.toml.tpl`, `apps/web/wrangler.state.production.toml.tpl`, `apps/web/wrangler.state.staging.toml.tpl`, `apps/web/wrangler.state.toml`, `apps/web/wrangler.toml`, `docs/backend_implementation_example.md`, `docs/runtime_cloudflare.md`, `docs/test.md`, `infra/cloudflare/pulumi/resources/index.ts`, `package.json`, `vitest.config.d1.ts`, `vitest.config.do.ts`, `vitest.config.integration.ts`, `packages/core/src/application/delivery/tuning.ts`, `packages/core/src/application/delivery/types.ts`, `packages/core/src/application/di/serverCloudflare.ts`, `packages/core/src/application/di/types.ts`, `packages/core/src/adapters/cloudflare/doStubs.ts`, `packages/core/src/adapters/cloudflare/jobRunner.ts`, `packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts`
- スキップ: `.thread/51/**`（25ファイル: `adr.md` / `plan.md` / `progress.md` / `steps.md` / `testing.md` / `review/*`）— 計画・レビューの成果物でコードではない
- スキップ: `packages/core/src/adapters/cloudflare/**`（上記4ファイル以外の `__tests__/*`, `alarmSchedule.ts`, `durableObjectBase.ts`, `migrationGate.ts`, `outboxRelay.ts`, `payloadDigest.ts`, `queueMessage.ts`, `resetMailMaterials.ts`, `rowRunner.ts`, `rpcErrors.ts`, `schema/*`, `stores/*`, `unitOfWork.ts`, `userDataDurableObject.ts`, `workers-runtime.d.ts`, `serviceBindingRelayTrigger.ts`)— DO 内部の機構でアダプター観点の担当（docs 照合に必要な範囲のみ参照）
- スキップ: `packages/core/src/adapters/d1/**`, `packages/core/src/adapters/console/mailSender.ts` — アダプター観点の担当
- スキップ: `packages/core/src/application/**`（上記4ファイル以外の `__tests__/helpers.ts`, `delivery/__tests__/*`, `di/__tests__/*`, `di/env.ts`, `errors.ts`, `events/buildDecoder.ts`, `execution/*`, `identity/**`, `ports/*`, `workers/**`）— アプリケーション観点の担当
- スキップ: `packages/core/src/domain/**` — ドメイン観点の担当

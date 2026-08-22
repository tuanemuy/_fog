### Worker / Infra

Round 3 / ゼロベース。実測で裏を取った項目:

- `pnpm typecheck` / `pnpm lint` / `pnpm format:check` / `pnpm test:unit`（904）/ `pnpm test:integration`（158, 2 project）— すべて green（AC-20）
- `pnpm build` → `pnpm preview` を実行。トップページ `307`（`/login` へ）、`/__diagnostics/schema-version` が `{"locator":"dir:g1:b0","schemaVersion":null}` を 200 で返し、不正 locator は 400。**request → state の cross-worker DO binding が実際に1往復している**（AC-19）
- `wrangler deploy -c wrangler.state.toml --dry-run` が成功（`env.EVENTS_QUEUE` binding 表示）。state Worker はソース entry から問題なくバンドルされる = `.tpl` ヘッダの但し書き（落ちるのは request 側だけ）は正しい
- `@cloudflare/vite-plugin@1.47.0` の `PluginConfig.auxiliaryWorkers: AuxiliaryWorkerConfig[]`（`configPath`）は実在。build ログに `tanstack_start_template_state` environment が別環境として出るので Vite 環境名の衝突も無い
- `wrangler@4.114.0` に `--env-interface` / `--include-runtime=false` は実在
- `DELIVERY_TUNING_DEFAULTS` の Queue 3上限（100 / 288,000 / 128,000）は `miniflare@4.20260722.0` の `MAX_MESSAGE_BATCH_COUNT` / `MAX_MESSAGE_BATCH_SIZE` / `MAX_MESSAGE_SIZE_BYTES` と完全一致

`script_name` ↔ state config `name` の3系統一致、`new_sqlite_classes`、Queue producer/consumer の対、`dead_letter_queue` / `max_retries` と `deliveryTuning` の一致、`DIAGNOSTICS_ENABLED` の stage 不在、`vitest.config.do.ts` のミラー — これらは `wranglerConfig.test.ts` が静的に全部押さえており、AC-15 / AC-19 の副条項として要求された形をそのまま満たしている。旧4 Worker の deploy スクリプト・cron・Service Binding・`OUTBOX_*` var はコード側に1件も残っていない（`.thread/` と `spec/` と D1 の 0000 snapshot を除く全文 grep で確認）。

#### Blockers

なし

#### Warnings

- **[W-001]** deploy チェックリストに未確定の Issue 番号 `#NN` がそのまま残っている
  - 場所: `apps/web/wrangler.staging.toml.tpl:29`, `apps/web/wrangler.production.toml.tpl:29`
  - 理由: `.tpl` のヘッダは README が「deploy はここの手順に従え」と名指しした唯一の運用手順書であり、その手順5 が「request 半分は今日落ちる。Tracking: #NN.」で終わっている。読み手は追跡先へ行けず、`#NN` が埋まらないまま残ると「追跡されている」という記述だけが残る。CLAUDE.md の「ギャップは閉じるか Issue で追跡する — docs に記録しない」に照らすと、番号の無い追跡は docs への記録に近い。バンドル失敗そのものは defer 済み（ADR-022）なので、ここで言っているのは**記述の完結性**だけである
  - 提案: Phase 5 の起票後に実番号へ差し替える。差し替えを忘れない担保が要るなら、`wranglerConfig.test.ts` に「`.tpl` に `#NN` が現れない」1行を足すのが最も安い

- **[W-002]** `worker-configuration.state.d.ts` が request 側の生成物とグローバル識別子2件で衝突しており、`skipLibCheck: true` だけが `pnpm typecheck` を green に保っている
  - 場所: `apps/web/package.json:7-8,17`（`wrangler types` 2本目）, `apps/web/tsconfig.json:21`（`skipLibCheck`）
  - 理由: 実物で確認した。`tsc --skipLibCheck false` を2ファイルに掛けると `worker-configuration.state.d.ts(13,3): TS2717 Property 'mainModule' must be of type 'typeof import(".../app/server.cloudflare")', but here has type 'typeof import(".../app/worker/cloudflare/state")'` と `(19,6): TS2300 Duplicate identifier 'StringifyValues'` が出る。ADR-023 の Consequences は「マージは型エラーにならない」と書いているが、これは `skipLibCheck: true` を前提にした場合にだけ真で、その依存が ADR にも `.d.ts` にも書かれていない。さらに `Cloudflare.GlobalProps.mainModule` は先勝ちでマージされるので `Cloudflare.Exports` / `ctx.exports` の型が2 Worker のどちらのものか不定になる。加えて **`StateEnv` はリポジトリのどこからも参照されていない**（DO 側は手書きの `StateWorkerEnv` を使っている）ので、現状この2本目は「消費者ゼロの生成物 + グローバル識別子2件の衝突」だけを産んでいる
  - 提案: 2本目を残す（AC-15 の要求）なら `apps/web/tsconfig.json` の `exclude` に `worker-configuration.state.d.ts` を足して衝突が成立しない形にし、`StateEnv` を使う側が来たときに明示 import する。据え置くなら ADR-023 の Consequences に「`skipLibCheck: true` が外れると `TS2717` / `TS2300` で落ちる」を限界として1文で足す（今の「型エラーにならない」は事実として誤り）

- **[W-003]** DLQ ハンドラが `attempts` をログに載せており、`spec/async/index.md` L66 の「ログに載せてよいのは `event.id` と `type` まで」という無条件の宣言を、コードコメントだけの例外で上書きしている
  - 場所: `apps/web/app/worker/cloudflare/queueHandlers.ts:153-157`
  - 理由: `attempts` は整数で PII でも秘密でもないので実害は無い。問題は形で、spec L66 は「個々の項目だけでなくメッセージ全体を出さない。ログに載せてよいのは `event.id` と `type` までである」と全数で書いており、L197 が「例外の代償として掛かる禁止則2条」の1つに数えている。この PR はそれを「body の項目に限る」と読み替える例外を新設したが、その読み替えは spec にも CLAUDE.md にも無く、コードコメントとテストの期待値（`["attempts","eventId","type"]`）にしか無い。CLAUDE.md の「例外は `spec/async/index.md` に宣言される。黙って導入しない」に照らすと、宣言の場所が違う
  - 提案: `attempts` を落とすのが最も安い。運用上どうしても要るなら `spec/async/index.md` の衛生規則側に「配送メタデータ（`attempts`）は本規則の射程外」を1行として足し、コード側はその参照に置き換える

- **[W-004]** DLQ 保持期間の「宣言値」と「手順書に書かれた実設定コマンドの値」が繋がっていない
  - 場所: `apps/web/wrangler.staging.toml.tpl:20`, `apps/web/wrangler.production.toml.tpl:20`（`--message-retention-period-secs 600`）と `packages/core/src/application/delivery/tuning.ts:206`（`dlqRetentionMs: 600_000`）
  - 理由: この PR は「宣言値と実設定の一致」を config レビューではなくテストで押さえる形を確立した（`wranglerConfig.test.ts` が `max_retries` / `max_batch_timeout` / `retry_delay` / `dead_letter_queue` を `DELIVERY_TUNING_DEFAULTS` に対して pin している）。`dlqRetentionMs` だけがその形から漏れている。`tuning.ts` は「実設定を観測できるものはリポジトリに無い」と書いているが、**手順書に書かれた `600` はリポジトリの中にあり観測できる**。プラットフォーム既定（4日）では制約2本が同時に破れると同ファイルが自ら書いているとおり、この値は「調整」ではなく必須手順なので、宣言値を動かしたときに手順書の数字が黙って古くなる経路は塞いでおく価値がある
  - 提案: `wranglerConfig.test.ts` に「両 `.tpl` の `--message-retention-period-secs` が `DELIVERY_TUNING_DEFAULTS.dlqRetentionMs / 1000` と一致する」1ケースを足す

- **[W-005]** `CLAUDE.md` の運用ガイダンス参照だけが古いまま取り残された
  - 場所: `CLAUDE.md:117`（"Operational guidance lives in `docs/runtime_cloudflare.md`."）
  - 理由: この PR は `docs/runtime_cloudflare.md` の冒頭に「**下に書かれたコマンドと env 名は存在しない**」という警告を自ら足し、README の該当箇所を `.tpl` ヘッダ + `.dev.vars.example` へ差し替えた。ところが `CLAUDE.md` は無変更で、いまも運用ガイダンスの唯一の宛先としてその文書を指している。同じ問いに対して README と CLAUDE.md が別の答えを返す状態で、しかも CLAUDE.md 側の答えは PR 自身が「存在しないコマンドの集まり」と宣言した文書である
  - 提案: `CLAUDE.md:117` を README と同じ形（deploy 手順は `.tpl` ヘッダ、秘密の帰属は `.dev.vars.example`、`docs/runtime_cloudflare.md` は #38 が書き直すまで D1 時代の記述）に1文で揃える

#### カバレッジ

- 確認: `.gitignore`, `README.md`, `apps/web/.dev.vars.example`, `apps/web/app/server.cloudflare.ts`, `apps/web/app/worker/cloudflare/queueHandlers.ts`, `apps/web/app/worker/cloudflare/state.ts`, `apps/web/app/worker/cloudflare/__tests__/env.d.ts`, `apps/web/app/worker/cloudflare/__tests__/queueHandlers.integration.test.ts`, `apps/web/app/worker/cloudflare/__tests__/wranglerConfig.test.ts`, `apps/web/app/worker/cloudflare/__tests__/handlers.integration.test.ts`（削除）, `apps/web/app/worker/cloudflare/consumer.ts`（削除）, `apps/web/app/worker/cloudflare/dlq.ts`（削除）, `apps/web/app/worker/cloudflare/handlers.ts`（削除）, `apps/web/app/worker/cloudflare/pruner.ts`（削除）, `apps/web/app/worker/cloudflare/relay.ts`（削除）, `apps/web/package.json`, `apps/web/scripts/render-wrangler.ts`, `apps/web/vite.config.cloudflare.ts`, `apps/web/wrangler.toml`, `apps/web/wrangler.state.toml`, `apps/web/wrangler.staging.toml.tpl`, `apps/web/wrangler.production.toml.tpl`, `apps/web/wrangler.state.staging.toml.tpl`, `apps/web/wrangler.state.production.toml.tpl`, `docs/backend_implementation_example.md`, `docs/runtime_cloudflare.md`, `docs/test.md`, `infra/cloudflare/pulumi/resources/index.ts`, `package.json`, `vitest.config.d1.ts`, `vitest.config.do.ts`, `vitest.config.integration.ts`, `packages/core/src/adapters/cloudflare/doStubs.ts`, `packages/core/src/adapters/cloudflare/queueMessage.ts`, `packages/core/src/adapters/cloudflare/resetMailMaterials.ts`, `packages/core/src/adapters/cloudflare/serviceBindingRelayTrigger.ts`（削除）, `packages/core/src/adapters/console/mailSender.ts`, `packages/core/src/application/delivery/tuning.ts`, `packages/core/src/application/delivery/types.ts`, `packages/core/src/application/delivery/__tests__/tuning.test.ts`, `packages/core/src/application/di/serverCloudflare.ts`, `packages/core/src/application/di/types.ts`, `packages/core/src/application/di/__tests__/queueContainer.test.ts`, `packages/core/src/application/di/__tests__/serverCloudflare.test.ts`（削除）, `packages/core/src/application/di/env.ts`（削除）, `packages/core/src/application/ports/relayTrigger.ts`（削除）, `packages/core/src/application/ports/outboxRepository.ts`（削除）, `packages/core/src/application/ports/idempotencyStore.ts`（削除）, `packages/core/src/application/workers/eventRelayWorker.ts`（削除）, `packages/core/src/application/workers/outboxPrune.ts`（削除）, `packages/core/src/application/workers/__tests__/eventRelayWorker.integration.test.ts`（削除）, `packages/core/src/application/workers/__tests__/outboxPrune.test.ts`（削除）
  - 削除ファイル群は「配線が残っていないか」の観点でのみ確認（entry / config / スクリプト / 参照の全文 grep）
- スキップ: `.thread/51/**`（18ファイル） — 計画・レビュー成果物でコードではない
- スキップ: `packages/core/src/adapters/cloudflare/`（`alarmSchedule.ts` / `durableObjectBase.ts` / `identityDirectoryDurableObject.ts` / `jobRunner.ts` / `migrationGate.ts` / `outboxRelay.ts` / `payloadDigest.ts` / `rowRunner.ts` / `rpcErrors.ts` / `schema/identityDirectory.ts` / `schema/plan.ts` / `schema/userData.ts` / `stores/jobWriter.ts` / `stores/operationsStore.ts` / `stores/outboxWriter.ts` / `unitOfWork.ts` / `userDataDurableObject.ts` / `workers-runtime.d.ts` と `__tests__/` 配下8ファイル） — DO 内部機構でアダプター観点の担当
- スキップ: `packages/core/src/adapters/d1/**`（`__tests__/env.d.ts` / `__tests__/helpers.ts` / `__tests__/setup.ts` / `__tests__/occGuard.integration.test.ts` / `__tests__/unitOfWork.integration.test.ts` / `__tests__/userRepository.integration.test.ts` / 削除2テスト / `migrations/0001_drop_d1_outbox.sql` / `migrations/meta/0001_snapshot.json` / `migrations/meta/_journal.json` / `repositories/idempotencyStore.ts` / `repositories/outboxRepository.ts` / `schema.ts` / `unitOfWork.ts`） — D1 スキーマとアダプター実装でアダプター観点の担当
- スキップ: `packages/core/src/application/`（`__tests__/helpers.ts` / `delivery/__tests__/jobKinds.test.ts` / `errors.ts` / `events/buildDecoder.ts` / `execution/legacyUnitOfWork.ts` / `execution/unitOfWork.ts` / `identity/**` 5ファイル） — UoW 契約とユースケースでアプリケーション観点の担当
- スキップ: `packages/core/src/domain/**`（`common/event.ts` / `identity/entity.ts` / `identity/events.ts` / `identity/passwordResetRequested.ts` / `identity/ports/mailSender.ts` / `identity/__tests__/entity.test.ts` / `identity/__tests__/eventTypeRoster.test.ts`） — ドメイン観点の担当

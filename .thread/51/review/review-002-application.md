### Application

#### Blockers

なし

前ラウンドの Blocker（`send` 分岐と `providerIdempotencyKey` の受け渡しがテストで守られていない）は閉じている。`durableObject.integration.test.ts` の "send-materials response" が `materialSource` を注入して3項目とキーの決定性（同一 `event.id` で同値 / 別 `event.id` で相異、かつ行に書かれていない）を測り、`queueHandlers.integration.test.ts` が `[to, resetToken, providerIdempotencyKey]` の受け渡し順まで測っている。AC-2 の中核（`run` が async コールバックを型で拒否する）も `@ts-expect-error` で固定され、実際に拒否されることを手元の `tsc` で確認した（`Type 'Promise<void>' is not assignable to type 'never'`。同じシグネチャの同期コールバックは通る）。

#### Warnings

- **[W-001]** mail consumer が Queue メッセージの `routingKey` を形も検証せずに Identity Directory 名前空間へ直結しており、`selectDurableObjectStub` が「総写像である」と宣言した理由が consumer 経路には適用されていない
  - 場所: `apps/web/app/worker/cloudflare/queueHandlers.ts:73`（`identityDirectoryStub(deps.bindings, routingKey)`）, `packages/core/src/adapters/cloudflare/doStubs.ts:24-52`
  - 理由: `doStubs.ts` の JSDoc は「Queue メッセージは5項目しか運ばないので、**consumer は routing key の *shape* から名前空間を選ぶ**。総写像として書いてあるので、3つ目の locator 形は誤った名前空間へ回されるのではなくここで落ちる」と、`selectDurableObjectStub` の存在理由そのものをこの用途に置いている。ところが実際の consumer はその関数を使わず `identityDirectoryStub` を呼ぶので、**shape の検査は1つも走らない**（`selectDurableObjectStub` の唯一の呼び出し元は診断経路であり、`userDataStub` に至っては本番の呼び出し元が0件）。同じ「locator を受け取る入口」である診断経路は Round 1 の指摘を受けて `DIRECTORY_LOCATOR` で検証するようになっているので、2つの入口で扱いが割れている。
    影響は理屈上の話に留まらない: Identity Directory DO は `allowInitialize: true` で、`getResetMailMaterials` の先頭の `enterRpc()` が migration ゲートの初期化分岐を無条件に走らせる。つまり **bucket locator でない routing key（例えば `userId`）を持つメッセージが1件届くと、その文字列を名前とする Identity Directory bucket が v1 スキーマごと新規に作られる**。今日 `outbox_events` に書けるのは relay 経由の Identity Directory 発行分だけなので到達経路は無いが、`spec/async/index.md` が名指しで警告している「User Data DO のイベントを足すときに routing key の扱いを同時に決める」という将来の変更点が、まさにこの1行を素通りする形になっている（DLQ 再駆動を実装する #38 も同じ入口を通る）
  - 提案: consumer でも `DIRECTORY_LOCATOR.test(routingKey)` を通すか、`selectDurableObjectStub` を使って返ってきた stub が Identity Directory であることを型/形で確かめてから RPC を打つ（外れたら `retry()` で DLQ へ落とす。今の未知 type の扱いと同じ処分になる）。`identityDirectoryStub` を残すなら JSDoc から「consumer が shape で選ぶ」という記述を落として、実際の選択点がどこかを書き直す。あわせて呼び出し元の無い `userDataStub` は削除するか、#64 が使うことを1文で書く

- **[W-002]** migration ゲートの job 投入だけが DO クラス別の `jobs.kind` roster に束縛されておらず、新しいテストが「Identity Directory bucket で `migrate-bulk` が走る」という全数表に無い組み合わせを期待値として固定している
  - 場所: `packages/core/src/adapters/cloudflare/schema/plan.ts:14-19`（`MigrationJobSeed.kind` / `MigrationPlan`）, `packages/core/src/adapters/cloudflare/stores/jobWriter.ts:52`（`EnqueueJobInput<JobKind>`）, `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts`（"the migration gate's own job seeding"）
  - 理由: この PR は `CommonUnitOfWorkContext<TKind>` で `enqueueJob` を DO クラスの kind union に束縛し、User Data 側の `TEventType` を `never` に落として「クラスが書ける roster は型で決まる」を作った。ところが **`jobs` へのもう1本の書き込み経路（migration ゲートの `seedJobs`）は `MigrationPlan` が kind を `Extract<JobKind, "reindex" | "migrate-bulk">` としか縛っておらず、どちらのクラスの plan でも同じ値を宣言できる**。`spec/async/index.md` の全数表は `reindex` / `migrate-bulk` の owner DO クラスを User Data と定めているので、Identity Directory の plan がこれを持つのは roster 違反だが、型でも実行時でも落ちない。実際、round 2 で追加された "the migration gate's own job seeding" は `IdentityDirectoryDurableObject` に `migrate-bulk` の seed を差して「ゲートが張り直し、次の起床で走る」ことを assert しており、**全数表が禁じている組み合わせを本番相当の期待値として固定している**。機構としての張り直しを測るのが目的なら、User Data DO で同じことができる（`initialiseUserData` ヘルパーが既にある）。CLAUDE.md「Make illegal states unrepresentable at the type level」と AC-22 の「roster が全数表と機械的に一致する」に対して、`enqueueJob` 側だけ閉じて seed 側が開いている非対称が残っている
  - 提案: `MigrationStep` / `MigrationPlan` / `MigrationJobSeed` を owner の kind union で型引数化し（`MigrationPlan<TKind extends JobKind>`、User Data 側だけが `Extract<UserDataJobKind, "reindex" | "migrate-bulk">` を受け取る）、`IDENTITY_DIRECTORY_MIGRATION_PLAN` が seed を持てないようにする。テストは User Data DO に移して同じ機構を測る

- **[W-003]** `rebuildRpcError` の2つのフォールバックが `DatabaseError` に落ちており、同じ PR が `UnclassifiedError` を足した理由と、`callDurableObject` との区別を主張した JSDoc の両方と食い違う
  - 場所: `packages/core/src/adapters/cloudflare/rpcErrors.ts:39-52`（`default` 分岐と `asSystemErrorCode` の既定値）, `packages/core/src/application/errors.ts`（`UnclassifiedError` の説明）, `packages/core/src/adapters/cloudflare/durableObjectBase.ts`（`serializeRpcError` の JSDoc）, `packages/core/src/adapters/cloudflare/doStubs.ts:71-77`
  - 理由: `errors.ts` に追加された `UnclassifiedError` のコメントは「`DatabaseError` は triage の入口なので、分類できなかった `TypeError` をそこに入れると調査がストレージ層へ向かう」と、まさにこのフォールバックが避けるべき形を書いている。さらに `serializeRpcError` の JSDoc は「`callDurableObject` が stub 呼び出し失敗のときに投げるコードとも別なので、ログだけで『DO が落ちたのか届かなかったのか』が分かる」と主張している。ところが `rebuildRpcError` は (a) 未知の `kind`、(b) `SystemErrorCode` に無い `code` の2経路をどちらも `SystemErrorCode.DatabaseError` に落としており、これは `callDurableObject` が「DO へ到達できなかった」に使うコードと同一である。結果として「DO が未知の形のエラーを返した」と「DO に届かなかった」がログ上で同じ `DATABASE_ERROR` に集まり、主張した区別が全経路では成り立たない
  - 提案: `rebuildRpcError` の `default` と `asSystemErrorCode` の既定値を `SystemErrorCode.UnclassifiedError` に倒す（`callDurableObject` の到達不能側は `DatabaseError` のままでよい）。倒さないなら `serializeRpcError` の JSDoc から「区別が付く」という断言を外し、どの経路で混ざるかを1文で書く

- **[W-004]** `dlqRetentionMs` の宣言値が Cloudflare Queue の実既定値と桁違いに離れており、帯域外の設定を誰も実行しなかった場合に運用値の制約2本が**両方とも**破れることが、どこにも書かれていない
  - 場所: `packages/core/src/application/delivery/tuning.ts:96-100, 156, 168-196`
  - 理由: `createDeliveryTuning` は宣言値どうしで `queueMaxRetryPeriodMs + dlqRetentionMs < resetTokenTtlMs` と `≤ publishedRetentionMs` を検査し、既定値（300,000 + 600,000 = 900,000 ms）はこれを満たす。しかし `dlqRetentionMs` に対応する `message_retention_period` は wrangler config のキーではなく Queue リソース側の設定で、**設定しなければ Cloudflare の既定は4日（345,600,000 ms）**である。その値では 300,000 + 345,600,000 が `publishedRetentionMs`（86,400,000）も `resetTokenTtlMs`（3,600,000）も上回り、制約1（DLQ 滞在末期の再駆動でも有効なリンクが届く）と制約2（再駆動時に行がまだ存在する）が同時に破れる。JSDoc は「これは帯域外の運用ステップで #38 の担当」までは書いているが、**「実行しないと宣言値と実態が離れるだけでなく、宣言した制約自体が成立しない」ことは書いていない**。#38 は「宣言値が制約を満たしている」という検査結果だけを見て、この一手を任意の調整項目と読める。AC-17 が「暫定値が制約を満たす」ことを要求している以上、満たしているのが宣言の世界だけであるという限界は同じ場所に1文で要る（CLAUDE.md「その限界を自分の文で書く」）
  - 提案: `DeliveryTuning.dlqRetentionMs` の JSDoc（または `createDeliveryTuning` の説明）に「プラットフォーム既定は4日で、その値では下の2本の制約はどちらも成立しない。`wrangler queues create/update --message-retention-period-secs` の実行は任意ではなく必須である」を1文足す。同じ文を #38 への引き継ぎ（`.thread/51/progress.md` の引き継ぎ一覧）にも残す

#### カバレッジ

- 確認: `apps/web/.dev.vars.example`
- 確認: `apps/web/app/server.cloudflare.ts`
- 確認: `apps/web/app/worker/cloudflare/queueHandlers.ts`
- 確認: `apps/web/app/worker/cloudflare/state.ts`
- 確認: `apps/web/app/worker/cloudflare/__tests__/queueHandlers.integration.test.ts`
- 確認: `apps/web/app/worker/cloudflare/__tests__/wranglerConfig.test.ts`（DLQ 接尾辞・consumer 設定と `deliveryTuning` 宣言値の突き合わせ部分）
- 確認: `apps/web/app/worker/cloudflare/consumer.ts`（削除）, `apps/web/app/worker/cloudflare/dlq.ts`（削除）, `apps/web/app/worker/cloudflare/handlers.ts`（削除）, `apps/web/app/worker/cloudflare/pruner.ts`（削除）, `apps/web/app/worker/cloudflare/relay.ts`（削除）, `apps/web/app/worker/cloudflare/__tests__/handlers.integration.test.ts`（削除）
- 確認: `packages/core/src/adapters/cloudflare/unitOfWork.ts`
- 確認: `packages/core/src/adapters/cloudflare/durableObjectBase.ts`
- 確認: `packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts`
- 確認: `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`
- 確認: `packages/core/src/adapters/cloudflare/doStubs.ts`
- 確認: `packages/core/src/adapters/cloudflare/migrationGate.ts`
- 確認: `packages/core/src/adapters/cloudflare/resetMailMaterials.ts`
- 確認: `packages/core/src/adapters/cloudflare/queueMessage.ts`
- 確認: `packages/core/src/adapters/cloudflare/rpcErrors.ts`
- 確認: `packages/core/src/adapters/cloudflare/schema/plan.ts`（`MigrationJobSeed` の kind 束縛）
- 確認: `packages/core/src/adapters/cloudflare/stores/jobWriter.ts`
- 確認: `packages/core/src/adapters/cloudflare/stores/outboxWriter.ts`
- 確認: `packages/core/src/adapters/cloudflare/stores/operationsStore.ts`
- 確認: `packages/core/src/adapters/cloudflare/rowRunner.ts`（`failureLabel` のログ射影・終端時の NULL 化列の分岐）
- 確認: `packages/core/src/adapters/cloudflare/jobRunner.ts`（行ごと catch・`terminal_reason` の射影・prune 対象）
- 確認: `packages/core/src/adapters/cloudflare/outboxRelay.ts`（行ごと `send()`・行ごと catch・ログ許可リスト）
- 確認: `packages/core/src/adapters/cloudflare/serviceBindingRelayTrigger.ts`（削除）
- 確認: `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts`
- 確認: `packages/core/src/adapters/cloudflare/__tests__/unitOfWork.integration.test.ts`
- 確認: `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`（張り直しの主体を測る部分）
- 確認: `packages/core/src/adapters/console/mailSender.ts`
- 確認: `packages/core/src/adapters/d1/unitOfWork.ts`
- 確認: `packages/core/src/adapters/d1/schema.ts`
- 確認: `packages/core/src/adapters/d1/repositories/idempotencyStore.ts`（削除）, `packages/core/src/adapters/d1/repositories/outboxRepository.ts`（削除）, `packages/core/src/adapters/d1/__tests__/idempotencyStore.integration.test.ts`（削除）, `packages/core/src/adapters/d1/__tests__/outboxRepository.integration.test.ts`（削除）
- 確認: `packages/core/src/application/__tests__/helpers.ts`
- 確認: `packages/core/src/application/delivery/types.ts`
- 確認: `packages/core/src/application/delivery/tuning.ts`
- 確認: `packages/core/src/application/delivery/__tests__/jobKinds.test.ts`
- 確認: `packages/core/src/application/delivery/__tests__/tuning.test.ts`
- 確認: `packages/core/src/application/di/serverCloudflare.ts`
- 確認: `packages/core/src/application/di/types.ts`
- 確認: `packages/core/src/application/di/__tests__/queueContainer.test.ts`
- 確認: `packages/core/src/application/di/env.ts`（削除）, `packages/core/src/application/di/__tests__/serverCloudflare.test.ts`（削除）
- 確認: `packages/core/src/application/errors.ts`
- 確認: `packages/core/src/application/execution/unitOfWork.ts`
- 確認: `packages/core/src/application/execution/legacyUnitOfWork.ts`
- 確認: `packages/core/src/application/events/buildDecoder.ts`（削除）
- 確認: `packages/core/src/application/identity/registerWithPassword.ts`
- 確認: `packages/core/src/application/identity/eventDecoders.ts`（削除）, `packages/core/src/application/identity/__tests__/eventDecoders.test.ts`（削除）
- 確認: `packages/core/src/application/identity/__tests__/identity.integration.test.ts`
- 確認: `packages/core/src/application/identity/__tests__/loginWithPassword.test.ts`
- 確認: `packages/core/src/application/ports/idempotencyStore.ts`（削除）, `packages/core/src/application/ports/outboxRepository.ts`（削除）, `packages/core/src/application/ports/relayTrigger.ts`（削除）
- 確認: `packages/core/src/application/workers/eventRelayWorker.ts`（削除）, `packages/core/src/application/workers/outboxPrune.ts`（削除）, `packages/core/src/application/workers/__tests__/eventRelayWorker.integration.test.ts`（削除）, `packages/core/src/application/workers/__tests__/outboxPrune.test.ts`（削除）
- 確認: `packages/core/src/domain/common/event.ts`
- 確認: `packages/core/src/domain/identity/entity.ts`
- 確認: `packages/core/src/domain/identity/__tests__/entity.test.ts`
- 確認: `packages/core/src/domain/identity/__tests__/eventTypeRoster.test.ts`
- 確認: `packages/core/src/domain/identity/events.ts`（削除）
- 確認: `packages/core/src/domain/identity/passwordResetRequested.ts`
- 確認: `packages/core/src/domain/identity/ports/mailSender.ts`
- 確認: `.thread/51/plan.md`, `.thread/51/review/triage-keys.md`（契約・既出判定として参照）
- スキップ: `.thread/51/adr.md`, `.thread/51/progress.md`, `.thread/51/steps.md`, `.thread/51/testing.md`, `.thread/51/review/review-001-*.md`, `.thread/51/review/review-001.md`, `.thread/51/review/triage.md`, `.thread/51/review/triage-plan.md` — 計画・レビューの成果物でコードではない（指示どおりスキップ）
- スキップ: `.gitignore`, `package.json`, `apps/web/package.json`, `apps/web/vite.config.cloudflare.ts`, `vitest.config.d1.ts`, `vitest.config.do.ts`, `vitest.config.integration.ts` — ビルド / テスト実行構成であり Application の契約に触れない（`vitest.config.do.ts` の consumer 設定は `wranglerConfig.test.ts` 経由で確認済み）
- スキップ: `README.md`, `docs/backend_implementation_example.md`, `docs/runtime_cloudflare.md` — ドキュメント。どちらも #38 が書き換える旨の警告ブロック追加に留まり、Application の契約は変えていない
- スキップ: `apps/web/wrangler.toml`, `apps/web/wrangler.state.toml`, `apps/web/wrangler.{staging,production}.toml.tpl`, `apps/web/wrangler.state.{staging,production}.toml.tpl`, `apps/web/scripts/render-wrangler.ts`, `infra/cloudflare/pulumi/resources/index.ts` — Worker / Queue 構成の宣言。`deliveryTuning` の宣言値との一致だけ `wranglerConfig.test.ts` 経由で確認し、config 本体はインフラ観点へ委ねる
- スキップ: `apps/web/app/worker/cloudflare/__tests__/env.d.ts`, `packages/core/src/adapters/cloudflare/workers-runtime.d.ts`, `packages/core/src/adapters/cloudflare/__tests__/testWorker.ts`, `packages/core/src/adapters/cloudflare/__tests__/helpers.ts` — 型・テストハーネスの配線であり観点外
- スキップ: `packages/core/src/adapters/cloudflare/alarmSchedule.ts`, `payloadDigest.ts`, `schema/identityDirectory.ts`, `schema/userData.ts`, `__tests__/payloadDigest.test.ts`, `__tests__/schema.integration.test.ts`, `__tests__/jobRunner.integration.test.ts`, `__tests__/outboxRelay.integration.test.ts` — SQL / 索引 / 直列化の物理形とその検証でアダプター観点の担当
- スキップ: `packages/core/src/adapters/d1/migrations/0001_drop_d1_outbox.sql`, `packages/core/src/adapters/d1/migrations/meta/0001_snapshot.json`, `packages/core/src/adapters/d1/migrations/meta/_journal.json`, `packages/core/src/adapters/d1/__tests__/{env.d.ts,helpers.ts,setup.ts,occGuard.integration.test.ts,unitOfWork.integration.test.ts,userRepository.integration.test.ts}` — D1 アダプターの内部とテスト基盤（削除テーブルの掃き出しと参照の残骸は横断 grep で整合を確認済み: `outboxRepository` / `idempotencyStore` / `relayTrigger` / `WorkerContainer` / `collectEvents` / `EventDecoder` / `attachEventIds` のコード側ヒットは0件）

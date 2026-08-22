### Application

#### Blockers

- **[B-001]** 送信材料 RPC の `send` 分岐と `providerIdempotencyKey` の受け渡しが、計画が明示的に約束したテストで1つも守られていない
  - 場所: `packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts:135-158`, `packages/core/src/adapters/cloudflare/resetMailMaterials.ts:59-73`, `apps/web/app/worker/cloudflare/queueHandlers.ts:60-70`
  - 理由: `plan.md` のテスト方針は「**`send` 分岐は材料解決 seam にテスト用材料源を注入して契約レベル（ガード通過時に宛先・生トークン・導出キーが応答に載り、同じ `event.id` から同じキーが導かれる）まで検証する**」と書き、ADR-002 の Decision も同文で `materialSource` を `protected` の seam として切った理由をそこに置いている。AC-10 はさらに「応答に載った `providerIdempotencyKey` をそのまま `MailSender.sendPasswordResetMail` の第3引数として渡す」ことを「**#51 側で観測できるのはこの受け渡しである**」と名指ししている。ところが `deriveProviderIdempotencyKey` / `materialSource` / `send` 分岐を参照するテストはリポジトリ全体で0件（`grep -rn "deriveProviderIdempotencyKey\|materialSource" packages apps` の結果は本番コードのみ）。`durableObject.integration.test.ts` の送信材料系4ケースは全て `nothing-to-send` 側で止まり、`queueHandlers.integration.test.ts` も `nothing-to-send` / RPC 失敗 / 未知 type の3本しか無い。結果として **#51 が実装したメール配送の唯一の成功経路が、型以外の何にも守られていない**: `sendPasswordResetMail(to, resetToken, key)` の引数順の入れ替え、`send` 応答からのキーの脱落、`deriveProviderIdempotencyKey` の非決定化（例: 鍵に `Date.now()` が混ざる）はいずれもテストが緑のまま land する。CLAUDE.md「Any guarantee written in `CLAUDE.md` or `docs/` needs either a test or a type that fails when it breaks」に対して、ここは型が守れない部分（値の同一性・決定性・引数の対応）そのものである
  - 提案: 2本足す。(1) `runInDurableObject` で `materialSource` にテスト用材料源（固定の `to` / `resetToken`）を差し込み、ガード3条件を通した呼び出しが `{kind:"send", to, resetToken, providerIdempotencyKey}` の3項目を返すこと、および**同じ `event.id` に対する2回の呼び出しが同じキーを返し、別の `event.id` では違うキーになる**ことを検証する（`PROVIDER_IDEMPOTENCY_KEY` を DO env に与える経路も同時に押さえられる）。(2) `queueHandlers.integration.test.ts` に、`send` を返すスタブ DO（または材料源を差した実 DO）に対して `handleEventsBatch` を回し、`mailSender.calls[0]` が `[to, resetToken, providerIdempotencyKey]` と**応答の値に一致する**ことを検証するケースを足す。`mailSender()` ヘルパーが既に `calls` を記録しているので、受け皿は揃っている

#### Warnings

- **[W-001]** ログと `terminal_reason` に投げられたエラーをそのまま載せており、JSDoc が宣言する許可リストと実装が食い違っている
  - 場所: `apps/web/app/worker/cloudflare/queueHandlers.ts:71-77`, `packages/core/src/adapters/cloudflare/outboxRelay.ts`（`logger.error("Outbox publish failed", { …, cause: error })`）, `packages/core/src/adapters/cloudflare/jobRunner.ts`（`terminalReasonOf` / `logger.error("Job execution failed", { …, cause: error })`）
  - 理由: `queueHandlers.ts` の JSDoc は「Logs carry `event.id` and `type` and nothing more」と書くが、実際には `cause: error` を載せている。DLQ ハンドラ側は `attempts` について「メッセージの項目ではないので許可リストの射程外」という論証をわざわざ置いているのに、**consumer の `cause` には同じ論証が無い**。しかも `cause` に入る値は境界が無く、`sendPasswordResetMail(to, resetToken, key)` が投げた provider エラーは実装によってリクエスト本文（= 宛先と生トークン）を message に含む。`spec/async/index.md` の衛生規則は「`payload` / Queue メッセージ / DLQ / **ログ** / `terminal_reason` のいずれにも PII と再利用可能な秘密を載せない」であり、`terminal_reason` 側の `error instanceof Error ? error.message : …` も同じ形で無境界である（JSDoc は「PII も再利用可能な秘密も載らない」と**断言**しているが、それを保証する仕組みは無い）。#51 時点では console アダプターしか居ないので実害は無いが、#12 が本番 provider を挿した瞬間に発現する
  - 提案: `cause` を素通しせず、`error.name` + 固定メッセージのような**形の決まった**射影に落とす（もしくは `SerializedError` に翻訳してから `code` だけを載せる）。同じ処理を `terminalReasonOf` / `applyPublishFailure` の `terminal_reason` にも適用する。素通しを選ぶなら、JSDoc の断言を「限界: `cause` の内容は呼び出し先のエラーに依存し、衛生規則をコードでは強制していない」と1文で言い換える（CLAUDE.md「その限界を自分の文で書く」）

- **[W-002]** 未知の `event.type` を `ack()` して落としており、宣言済みの operator 導線2本のどちらにも残らない
  - 場所: `apps/web/app/worker/cloudflare/queueHandlers.ts:36-48`
  - 理由: コメントは「retry してもこのビルドが理解できるようにはならない」と論じるが、`spec/async/index.md` の配送の性質は at-least-once であり、失敗の記録先は「Queue の retry → DLQ」の1本しか宣言されていない。**deploy 順は state → request（ADR-010 / `.tpl` の「Before first deploy」）なので、発行側の state Worker が consumer より先に新しいイベント型を出す窓は構造的に存在する**。その窓で発行されたイベントは warn ログ1行だけ残して恒久的に消え、`spec/async/index.md`「operator 導線は2つである」のどちらにも現れない。ack は「捨てる」を選ぶ第3の処分経路を宣言なしに増やしている
  - 提案: `message.retry()` にして DLQ へ落とす（DLQ ハンドラが `event.id` / `type` を記録し、再駆動は #38 の担当という既存の線に乗る）。ack を維持するなら、その処分が3本目の経路であることを `spec/async/index.md` 側に宣言として足すか、少なくとも #38 への引き継ぎに記帳する

- **[W-003]** DLQ 判定が `batch.queue.endsWith("-dlq")` という命名規約への暗黙の依存で、どのテストも束縛していない
  - 場所: `apps/web/app/server.cloudflare.ts:107-111`
  - 理由: 実名は Pulumi 側（`infra/cloudflare/pulumi/resources/index.ts` の `${prefix}-events-dlq`）が決めており、コード側の判定と別ファイル・別ツールに分かれている。`wranglerConfig.test.ts` は `max_retries` と `dead_letter_queue` の存在は突き合わせるが、**DLQ 名が `-dlq` で終わることは検証していない**。ズレると DLQ のメッセージが mail consumer に流れ、ガードを通れば再送が起き、失敗すれば DLQ 自身の consumer（`max_retries = 1`・dead-letter 先なし）の中で焼き切れる。`script_name` の不一致を静的テストで塞いだのと同型の穴が1つ残っている
  - 提案: `wranglerConfig.test.ts` に「`dead_letter_queue` の値が `-dlq` で終わる」および「DLQ を購読する `[[queues.consumers]]` の `queue` が同じ値である」を足す。あるいは判定を接尾辞ではなく `[vars]` で渡した Queue 名との一致に変える

- **[W-004]** AC-2 の中核（`run` が async コールバックを型で拒否する）に負のコントロールが無い
  - 場所: `packages/core/src/application/execution/unitOfWork.ts:36-37`
  - 理由: この条件付き戻り型が「no `await` inside a transaction を言語規則にする」という保証の**実体そのもの**だが、誰かが `run<T>(fn: (ctx: TCtx) => Promise<T>): Promise<T>` に戻しても、リポジトリのどのテストも型チェックも赤くならない。このリポジトリには同種の型の保証を `@ts-expect-error` で固定する既存の作法がある（`packages/core/src/application/errors.ts:108`, `packages/core/src/application/di/__tests__/requestContainerConfig.test.ts:61`）ので、揃っていないのはこの一番重い1本だけである
  - 提案: `unitOfWork.integration.test.ts`（もしくは application 側の型ピン）に `// @ts-expect-error async callback must not type-check` を付けた `provider.run(async () => {})` を1行置く。ついでに「`run` の中で `run` を呼ばない」も同じ場所に注記できる（こちらは型で落とせないので JSDoc の限界のまま）

- **[W-005]** `application/di/types.ts` がアダプター層の Cloudflare 型を持ち込み、ADR-014 が `OutboxQueueMessage` を application から追い出した論拠と食い違う
  - 場所: `packages/core/src/application/di/types.ts:1`（`import type { DurableObjectBindings } from "@repo/core/adapters/cloudflare/doStubs"`）, `packages/core/src/application/delivery/types.ts:84-122`（`RpcEnvelope` / `SendMailMaterials`）
  - 理由: ADR-014 は「application に置くと『フレームワーク非依存の application にプラットフォーム固有の配送形がある』という説明が要るので、置かないことでその説明ごと消す」と決めた。`DurableObjectBindings` はまさにそのプラットフォーム固有の配送形であり、`di/types.ts` は `RequestContainer` と共用の層中立ファイルである（`di/serverCloudflare.ts` / `di/secrets.ts` が adapters を import するのは composition root として説明が付くが、`types.ts` にはその名前が無い）。同じ理屈は `RpcEnvelope`（"request Worker ↔ Durable Object boundary" という Cloudflare 固有の概念）にも当たる。**破綻ではないが、ADR-014 が消したはずの「置き場に説明が要る」状態が別の場所に残っている**
  - 提案: `QueueContainer` を `di/serverCloudflare.ts`（既に Cloudflare を名乗る composition root）へ移し、`di/types.ts` は層中立のまま保つ。`RpcEnvelope` は据え置きでよいが、その場合は「値エンベロープは CLAUDE.md が定める横断規約なので application に置く」を1文で JSDoc に足して、ADR-014 との線引きを読めるようにする

- **[W-006]** DO の中で投げられた `CodedError` でない値が一律 `SystemErrorCode.DatabaseError` になる
  - 場所: `packages/core/src/adapters/cloudflare/durableObjectBase.ts:439-446`
  - 理由: クライアントへは `redactForClient` が潰すので露出の問題は無いが、**サーバー側のログと `SerializedError` の `code` は生のまま残り、operator の triage の入口になる**（`apps/web/app/presentation/errorResponse.ts` のコメントが明示している）。relay や `queueMessage` 組み立てで出た `TypeError` が `DATABASE_ERROR` として記録されると、切り分けが DB へ向かう。`callDurableObject` の到達不能側も同じ `DatabaseError` を使っているので、2つの別物が同じコードに集まる
  - 提案: 「分類できなかった例外」用のコード（`SystemErrorCode` に1つ足す、または既存の中立なものを使う）へ倒す。stub 到達不能側も別コードにすると、DO の中で落ちたのか届かなかったのかがログだけで分かれる

- **[W-007]** 診断経路が query から取った `locator` を検証せずに `idFromName` へ渡している
  - 場所: `apps/web/app/server.cloudflare.ts:69-75`
  - 理由: ここは CLAUDE.md がいう2点のうち1点目（transport boundary）そのものだが、形の検証が1つも無く、既定値の代入だけである。応答は `schemaVersion: null`（未初期化）か数値なので、**任意の `userId` に対する存在オラクル**として読める。`DIAGNOSTICS_ENABLED` は `wrangler.toml` にしか無く両ステージの `.tpl` からは意図的に外してあるので露出は dev 限定であり、その点は正しく閉じている。残っているのは「境界で検証していない」という規約側のズレ
  - 提案: `doStubs.ts` の `DIRECTORY_LOCATOR` を再利用して形を検証し、外れたら 400 を返す。AC-19 が要求するのは「DO への RPC が1往復すること」だけなので、そもそも locator を固定値（既定の `dir:g1:b0`）に閉じてクエリを受け付けない形でも足りる

- **[W-008]** `createQueueContainer` が常に console アダプターを配線するので、デプロイしても失敗せずに黙ってメールが消える
  - 場所: `packages/core/src/application/di/serverCloudflare.ts:110-121`, `packages/core/src/adapters/console/mailSender.ts:15-22`
  - 理由: ADR-004 の決定どおりで #51 のスコープ内だが、`MAIL_PROVIDER_API_KEY` を読む箇所が1つも無いまま consumer が ack するので、staging / production に載せた場合の挙動は「送信成功」と区別が付かない。`PROVIDER_IDEMPOTENCY_KEY` 欠落は `SystemError` にする（= 設定不備を落とす向きに倒す）判断をしているのに、provider 未配線側は倒れない、という非対称がある
  - 提案: #12 まで待つのはよいとして、`.dev.vars.example` の文言だけでなく **`docs` ではなく Issue 側**（#12 の引き継ぎコメント）に「#51 単独のデプロイではリセットメールが出ない」を1行残す。あるいは `MAIL_PROVIDER_API_KEY` が設定済みなのに console アダプターが選ばれた場合だけ warn を出す（設定と実装のズレが起動時に見える）

#### 良かった点（記録）

- AC-2 / ADR-015 の要求どおり、`run` の signature は CLAUDE.md の正本と字面まで一致しており、再武装フラグは戻り値ではなくプロバイダの内部状態 + `takeRearmRequest()` で運ばれている。ロールバック時にフラグを落とす分岐（`unitOfWork.ts:59-65`）も実装され、`alarmSchedule.integration.test.ts` の「does not arm when the unit of work rolled back」で実際に測られている
- ADR-016 のシーム（`runUnitOfWork`）が本番コードとして置かれ、TC-028(a)(b) が `seamOf(...).runUnitOfWork(...)` 経由で**本番コードの張り直し**を測っている。テストが自分で `rearm` する形になっていない
- レガシー UoW の隔離が徹底している。`LegacyUnitOfWorkProvider` / `LegacyUnitOfWorkContext` は D1 実装と既存 identity ユースケースからしか参照されず、`collectEvents` は型・実装・テストの全てから消えている
- 削除の整合性に残骸が無い。`outboxRepository` / `idempotencyStore` / `relayTrigger` / `workers/*` / `events/buildDecoder` / `identity/eventDecoders` / `attachEventIds` / `EventDecoder` / `IdentityEvents` を横断 grep しても、コード側のヒットは D1 migration の `DROP TABLE` とその説明コメントだけである
- 全数表との一致: `jobs.kind` は 6 / 5 の literal union と `JOB_KIND_POLICY` が `spec/async/index.md` と要素単位で一致し、roster を手書きで転記した unit テストが同語反復になっていない。`event.type` 側も `grep -rn "identity\.[a-zA-Z]+"` のヒットが `domain/identity/passwordResetRequested.ts` の1件だけで、ADR-014 の置き場（ドメイン層）どおり
- `deliveryTuning` のバリデーションは module scope で走らず、DI factory（`createQueueContainer`）と DO の RPC / `alarm()` 先頭（`tuning()` のキャッシュ）でだけ実行される。`queueContainer.test.ts` が「この経路で制約検査が走る」ことを直接測っており、#40 と同型の boot 破壊を作っていない
- 層をまたぐ catch のポリシーは守られている。broad な `try / catch` は RPC エントリ（`envelope`）、`alarm()` の各パス、job / relay の行ごと、queue consumer の3種に限られ、いずれも CLAUDE.md が列挙する境界の中にある。`instanceof` は組み込み `Error` に対してのみ使われており、独自エラークラスに対する使用は1件も無い

#### カバレッジ

- 確認: `.thread/51/plan.md`, `.thread/51/adr.md`
- 確認: `apps/web/.dev.vars.example`（AC-16 の帰属表）
- 確認: `apps/web/app/server.cloudflare.ts`
- 確認: `apps/web/app/worker/cloudflare/queueHandlers.ts`
- 確認: `apps/web/app/worker/cloudflare/state.ts`
- 確認: `apps/web/app/worker/cloudflare/__tests__/queueHandlers.integration.test.ts`
- 確認: `apps/web/app/worker/cloudflare/__tests__/wranglerConfig.test.ts`
- 確認: `apps/web/app/worker/cloudflare/consumer.ts`（削除）, `apps/web/app/worker/cloudflare/dlq.ts`（削除）, `apps/web/app/worker/cloudflare/handlers.ts`（削除）, `apps/web/app/worker/cloudflare/pruner.ts`（削除）, `apps/web/app/worker/cloudflare/relay.ts`（削除）, `apps/web/app/worker/cloudflare/__tests__/handlers.integration.test.ts`（削除）
- 確認: `apps/web/scripts/render-wrangler.ts`（W-003 の根拠確認）
- 確認: `infra/cloudflare/pulumi/resources/index.ts`（Queue 名と DLQ 判定の根拠確認）
- 確認: `packages/core/src/adapters/cloudflare/unitOfWork.ts`
- 確認: `packages/core/src/adapters/cloudflare/durableObjectBase.ts`
- 確認: `packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts`
- 確認: `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`
- 確認: `packages/core/src/adapters/cloudflare/doStubs.ts`
- 確認: `packages/core/src/adapters/cloudflare/migrationGate.ts`
- 確認: `packages/core/src/adapters/cloudflare/resetMailMaterials.ts`
- 確認: `packages/core/src/adapters/cloudflare/queueMessage.ts`
- 確認: `packages/core/src/adapters/cloudflare/stores/jobWriter.ts`
- 確認: `packages/core/src/adapters/cloudflare/stores/outboxWriter.ts`
- 確認: `packages/core/src/adapters/cloudflare/stores/operationsStore.ts`
- 確認: `packages/core/src/adapters/cloudflare/jobRunner.ts`（契約に関わる部分: 行ごと catch・終端モード・`terminal_reason`・prune 対象）
- 確認: `packages/core/src/adapters/cloudflare/outboxRelay.ts`（契約に関わる部分: 行ごと `send()`・行ごと catch・ログ許可リスト）
- 確認: `packages/core/src/adapters/cloudflare/rowRunner.ts`（`owner_token` 生成・終端時の NULL 化列の分岐）
- 確認: `packages/core/src/adapters/cloudflare/serviceBindingRelayTrigger.ts`（削除）
- 確認: `packages/core/src/adapters/cloudflare/__tests__/helpers.ts`
- 確認: `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts`
- 確認: `packages/core/src/adapters/cloudflare/__tests__/unitOfWork.integration.test.ts`
- 確認: `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`
- 確認: `packages/core/src/adapters/cloudflare/__tests__/outboxRelay.integration.test.ts`（`owner_token` 契約の部分）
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
- 確認: `packages/core/src/application/di/env.ts`（削除）
- 確認: `packages/core/src/application/di/__tests__/queueContainer.test.ts`
- 確認: `packages/core/src/application/di/__tests__/serverCloudflare.test.ts`（削除）
- 確認: `packages/core/src/application/errors.ts`
- 確認: `packages/core/src/application/execution/unitOfWork.ts`
- 確認: `packages/core/src/application/execution/legacyUnitOfWork.ts`
- 確認: `packages/core/src/application/events/buildDecoder.ts`（削除）
- 確認: `packages/core/src/application/identity/registerWithPassword.ts`
- 確認: `packages/core/src/application/identity/eventDecoders.ts`（削除）
- 確認: `packages/core/src/application/identity/__tests__/eventDecoders.test.ts`（削除）
- 確認: `packages/core/src/application/identity/__tests__/identity.integration.test.ts`
- 確認: `packages/core/src/application/identity/__tests__/loginWithPassword.test.ts`
- 確認: `packages/core/src/application/ports/idempotencyStore.ts`（削除）, `packages/core/src/application/ports/outboxRepository.ts`（削除）, `packages/core/src/application/ports/relayTrigger.ts`（削除）
- 確認: `packages/core/src/application/workers/eventRelayWorker.ts`（削除）, `packages/core/src/application/workers/outboxPrune.ts`（削除）, `packages/core/src/application/workers/__tests__/eventRelayWorker.integration.test.ts`（削除）, `packages/core/src/application/workers/__tests__/outboxPrune.test.ts`（削除）
- 確認: `packages/core/src/domain/common/event.ts`
- 確認: `packages/core/src/domain/identity/entity.ts`
- 確認: `packages/core/src/domain/identity/__tests__/entity.test.ts`
- 確認: `packages/core/src/domain/identity/events.ts`（削除）
- 確認: `packages/core/src/domain/identity/passwordResetRequested.ts`
- 確認: `packages/core/src/domain/identity/ports/mailSender.ts`
- スキップ: `.thread/51/progress.md`, `.thread/51/steps.md`, `.thread/51/testing.md` — 計画の成果物でコードではない（指示どおりスキップ）
- スキップ: `.gitignore`, `package.json`, `apps/web/package.json`, `apps/web/vite.config.cloudflare.ts`, `vitest.config.d1.ts`, `vitest.config.do.ts`, `vitest.config.integration.ts` — ビルド / テスト実行構成であり Application の契約に触れない
- スキップ: `apps/web/wrangler.toml`, `apps/web/wrangler.state.toml`, `apps/web/wrangler.{staging,production}.toml.tpl`, `apps/web/wrangler.state.{staging,production}.toml.tpl` — Worker 構成の宣言。`deliveryTuning` の宣言値との一致だけ `wranglerConfig.test.ts` 経由で確認し、config 本体はインフラ観点へ委ねる
- スキップ: `apps/web/app/worker/cloudflare/__tests__/env.d.ts`, `packages/core/src/adapters/cloudflare/workers-runtime.d.ts`, `packages/core/src/adapters/cloudflare/__tests__/testWorker.ts` — 型・テストハーネスの配線であり観点外
- スキップ: `packages/core/src/adapters/cloudflare/alarmSchedule.ts`, `payloadDigest.ts`, `rpcErrors.ts`, `schema/{identityDirectory,plan,userData}.ts` と対応する `__tests__/{payloadDigest,schema,jobRunner}.*` — SQL / 索引 / 直列化の物理形でアダプター観点の担当
- スキップ: `packages/core/src/adapters/d1/migrations/0001_drop_d1_outbox.sql`, `packages/core/src/adapters/d1/migrations/meta/_journal.json`, `packages/core/src/adapters/d1/__tests__/{env.d.ts,helpers.ts,occGuard.integration.test.ts,setup.ts,unitOfWork.integration.test.ts,userRepository.integration.test.ts}` — D1 アダプターの内部とテスト基盤（削除テーブルの掃き出しは横断 grep で整合を確認済み）

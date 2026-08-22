### Domain

#### 前提と検証方法

`CLAUDE.md`（Layers / Key concepts / 非同期実行契約）・`spec/domains/identity.md`「共通の契約」「ドメインイベント」・`spec/inventory/domain.md`（DOM-identity-033 / 045〜048）・`spec/async/index.md`（全数表・衛生規則・送信材料 RPC）と `.thread/51/plan.md`（AC-1 / スコープ節）を基準に判定した。差分本文は `scratchpad/diff/51-round-001.diff` を担当範囲一括で読み、判断に必要な差分外ファイル（`domain/common/event.ts` 現物・`identityDirectoryDurableObject.ts`・`doStubs.ts`・`queueHandlers.ts`・`unitOfWork.integration.test.ts`・`spec/inventory/adapter.md`）を追加で参照した。

機械的に確認した事実:

- **ドメイン層から application / adapters への import は0本**（`grep -rn "@repo/core/application\|@repo/core/adapters\|\.\./\.\./application\|\.\./\.\./adapters" packages/core/src/domain/` が無出力）。依存方向は維持されている。
- **`event.type` の文字列リテラルはリポジトリ全体で1箇所**（`packages/core/src/domain/identity/passwordResetRequested.ts:20`）。`application/` 配下に `event.type` の定義は無く、アダプター（`queueHandlers.ts` / DO テスト群）はドメイン定数を import している = AC-1 の後半を満たす。
- **consumer を持たない3イベント型と `EventDecoder` 機構は完全に消えている**（`identity.userRegistered` / `passwordChanged` / `trashRetentionChanged` / `EventDecoder` / `buildEventDecoder` / `attachEventIds` / `collectEvents` が `packages` / `apps` / `infra` で0ヒット）= AC-1 の前半を満たす。
- **DOM-identity-045〜048 の形は spec と一致**: `EventId`（不透明・非空・`BusinessRuleError` で拒否）/ draft `{type, payload, occurredAt, aggregateId}`（`id` を持たない）/ イベント = draft + `{id: EventId}` / `WithEventDrafts = {entity, eventDrafts}`（spec L706 のとおりインスタンス0件で型だけ残す）。`User.registerWithPassword` ほかの遷移が `): User;` に戻ったのも spec L706 の記述どおり。
- **ドメインは時計にも `IdGenerator` にも触っていない**。`occurredAt` は引数、`EventId` は UoW 実装（`adapters/cloudflare/unitOfWork.ts:93`）が `EventId.create(idGenerator.next())` で採番している。
- **`MailSender` の置き場は正しい** — DOM-identity-033 はドメインポートであり `domain/identity/ports/mailSender.ts` に spec の signature（`to` / `resetToken` / `providerIdempotencyKey`）どおり置かれ、dev アダプターは宛先・生トークン・URL・導出キーのいずれもログに出さない。
- **PII / 再利用可能な秘密**: イベント payload は `tokenId` / `mailKind` の2項目だけで、宛先・生トークン・`userId` を含まない。Queue メッセージ型（`queueMessage.ts`）は5項目で `aggregate_id` を載せない。`owner_token` の例外扱いも spec どおり。
- **スコープ逸脱なし**: `passwordResetRequestedDraft`（#12）・`claimWindow` / `mintDecoyTokenId`・本番 provider アダプターはいずれも入っておらず、ドメイン側の追加は「type 定数 + payload 型 + `MailKind` + `MailSender` ポート」に限定されている（ADR-002 / ADR-004 の決定と一致）。
- `instanceof` によるエラー識別は新規コードに無い（`error instanceof Error` の3箇所は Error 基底に対する message 取り出しで、エラークラス階層の識別ではない）。

#### Blockers

なし

#### Warnings

- **[W-001]** `enqueueEvent` の draft 型が DO クラス別のイベント型 roster で拘束されておらず、「User Data DO のイベント型: 0件」という全数宣言が型で守られていない
  - 場所: `packages/core/src/application/execution/unitOfWork.ts:98`（`CommonUnitOfWorkContext<TKind>.enqueueEvent(drafts: readonly EventDraft[])`）
  - 理由: 同じインターフェースの `enqueueJob` は `EnqueueJobInput<TKind>` で DO クラスごとの `jobs.kind` union に拘束され、非 roster の kind はコンパイルで落ちる。一方 `enqueueEvent` は `EventDraft`（= `type: string`）を無条件に受けるので、User Data DO のコンテキストから任意の `event.type` を書けてしまう。`spec/async/index.md` L45 が「User Data DO のイベント型: 0件が全数」と宣言し、plan 自身が AC-4 で「User Data DO の `outbox_events` にはテストでも1行も書かない」と規律で守っている不変条件が、`jobs.kind` 側と非対称に型の外へ出ている。CLAUDE.md「不正な状態を型で表現不能にしてから実行時チェックに落とす」に照らすと、片側だけ型で守られている状態は説明しづらい。
  - 提案: `CommonUnitOfWorkContext<TKind extends JobKind, TEventType extends string = never>` とし、`enqueueEvent(drafts: readonly EventDraft<DomainEventBase<TEventType, TPayload>>[])` にする。`UserDataUnitOfWorkContext` は `TEventType = never`（空配列だけが通り、行を書く呼び出しは型で落ちる）、`IdentityDirectoryUnitOfWorkContext` は `typeof PASSWORD_RESET_REQUESTED`。これで AC-1 の grep 検証と AC-22 の unit テストの中間にある「どの DO クラスがどの type を書けるか」が型で閉じる。

- **[W-002]** `PasswordResetRequestedPayload` / `PasswordResetRequestedEvent` に読み手が1件も無く、唯一の実読み手が payload の形をリテラルで再宣言している
  - 場所: `packages/core/src/domain/identity/passwordResetRequested.ts:35-43` / `packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts:163-168`（`readTokenId`）
  - 理由: AC-1 は「payload 型がドメインの1ファイルにある」ことを求め、置き場としては満たされている。しかし実際に payload を読む `readTokenId` は `(parsed as Record<string, unknown>).tokenId` と文字列キーで書かれており、ドメインの型と型レベルで繋がっていない。テスト側の draft（`__tests__/unitOfWork.integration.test.ts:21-26`、`alarmSchedule.integration.test.ts:133-140`）も無型のオブジェクトリテラルで、`PasswordResetRequestedEvent` を型注釈に使っていない。結果として、ドメイン側で `tokenId` を改名したり項目を増やしても、コンパイルも既存テストも赤くならない — 「payload の形を決める唯一の場所」が実効を持っていない（spec/domains/identity.md L743 の趣旨）。
  - 提案: 最小でも (a) テストの draft を `const draft = (tokenId: string): EventDraft<PasswordResetRequestedEvent> => ({...})` と注釈する、(b) `readTokenId` の戻りを `PasswordResetRequestedPayload["tokenId"]` 経由にする（あるいは `satisfies` でキー名をドメイン型に結び付ける）。行数は増えないのに、#12 が draft ファクトリを同じファイルに足したとき型が一致することが機械的に保証される。

- **[W-003]** `EventId` の JSDoc が主張する「rehydration 時にストレージアダプターが検証する」が、本 PR の削除によって偽になっている
  - 場所: `packages/core/src/domain/common/event.ts:7-9`
  - 理由: 「Format (UUIDv7 in this template) is the `IdGenerator`'s responsibility, **validated on rehydration by storage adapters**」と書かれているが、`EventId.create` の呼び出しはリポジトリ全体で `adapters/cloudflare/unitOfWork.ts:93`（採番）の1箇所だけで、行から読み戻す経路（relay の claim・送信材料 RPC・`list-quarantined-events`）はすべて生の `string` を扱い、VO を再構築しない。検証していた `D1OutboxRepository` は本 PR で削除された。CLAUDE.md「`CLAUDE.md` / `docs/` に書いた保証は、破れたときに落ちるテストか型を持つか、限界を1文で併記する」に照らすと、いま残っているのは根拠の無い主張である。
  - 提案: コメントを実態に合わせる（採番時にのみ検証し、DO 自身の行から読み戻す id は静的型を信頼する — CLAUDE.md の「境界で検証し、その間は静的型を信頼する」に沿う）。検証を復活させる必要は無い。

- **[W-004]** mail consumer のエラーログが `cause: error` をそのまま載せており、許可リスト（`event.id` / `type` まで）を超える経路が開いている
  - 場所: `apps/web/app/worker/cloudflare/queueHandlers.ts:73-77`
  - 理由: `spec/inventory/adapter.md` ADP-mail-consumer-001 は「エラーログに載せてよいのは `event.id` と `type` まで」と明示し、`spec/domains/identity.md` L693 は `MailSender` 側に「宛先・組み立て済み URL・生トークン・provider の応答本文を `SystemError` のメッセージにも詳細にも載せない」を課している。`cause` に入るのは主に `MailSender` が投げたエラーであり、その中身が安全であることを担保しているのは #12 で書かれる予定のアダプターの散文だけ（型もテストも lint も無い）。#51 の dev アダプターは throw しないので今日は実害が無いが、規則を守る主体が「まだ存在しないアダプター」になっている。同ファイルの DLQ ハンドラでは `attempts` について許可リストの射程を明示的に論じているのに、`cause` については論じていない非対称も気になる。
  - 提案: `cause` をそのまま渡さず、`SerializedError` 経路（`rebuildRpcError` を通ったエラー）の `kind` / `code` に絞って載せる。`MailSender` 起因の失敗は「provider ステータスと `providerIdempotencyKey` の有無まで」（ADP-identity-016）に合わせる。

- **[W-005]** アプリケーション層のコンテナ型がアダプター型（`DurableObjectBindings`）を直接参照している
  - 場所: `packages/core/src/application/di/types.ts:1`（`import type { DurableObjectBindings } from "@repo/core/adapters/cloudflare/doStubs"`）と `:79`（`QueueContainer.bindings`）
  - 理由: composition root（`di/serverCloudflare.ts`）がアダプター実装を import するのは従来どおりだが、**コンテナの型定義モジュールがアダプター型を import するのは本 PR が最初**である。`DurableObjectBindings` は `DurableObjectNamespace<UserDataDurableObject>` を含む Cloudflare 固有の型なので、`QueueContainer` を参照する側は全員 Cloudflare ランタイム型に依存する。CLAUDE.md の「依存は内向き。アダプターは内側で定義されたポートを実装する」に照らすと、consumer が必要としているのは「送信材料を取りに行く手段」であって「DO の namespace binding」ではない。
  - 提案: application 側に細いポート（例: `interface ResetMailMaterialsGateway { fetch(routingKey: string, eventId: string, ownerToken: string): Promise<SendMailMaterials> }`）を1本置き、`doStubs` 経由の実装をアダプターに置いて `QueueContainer` はポートだけを持つ。ポート化しない判断を採るなら、`type` import に限定した意図的な例外であることを JSDoc に限界として1文で書く（現状は無言で越えている）。

- **[W-006]** `event.type` roster の全数検証が一度きりの `grep` に留まり、対になる `jobs.kind` 側だけが自動テストで守られている
  - 場所: `.thread/51/testing.md:133-151`（検証手順） / 対照は `packages/core/src/application/delivery/__tests__/jobKinds.test.ts`
  - 理由: plan（steps.md ステップ15）が意図的にそう決めた点は理解しているが、結果として「全数表に無い `event.type` が1件も出ない」は CI で回帰しない。`jobs.kind` 側は `JOB_KIND_POLICY` の全数一致テストが守っており、非対称が残る。本リポジトリには `lint/banList.test.ts` という「`apps` / `packages` / `infra` を走査して台帳との差分で落ちるテスト」の前例があるので、追加コストは小さい。
  - 提案: `packages/core/src/domain/identity/__tests__/` か `lint/` に、ソースを走査して `"identity\.` で始まる文字列リテラルが `passwordResetRequested.ts` 以外に現れないことを assert するテストを1本置く。plan の受け入れゲートはそのままでよく、回帰の番人だけを常設にする。

- **[W-007]** レビュー上の反論を先回りする弁明調の記述がコメントに残っている
  - 場所: `packages/core/src/adapters/cloudflare/resetMailMaterials.ts:41-43`（"This is a real implementation of the contract, **not a stub with a TODO**"） / `apps/web/app/worker/cloudflare/queueHandlers.ts:91-96`（"**`attempts` is logged, and that is deliberate.** The allow-list … governs the *items of the queue message*; …"）
  - 理由: どちらも「なぜこう書いたか」ではなく「なぜ指摘に当たらないか」を書いており、読み手が必要とする制約（前者: トークン表が存在しないので解決できる材料が無い / 後者: `attempts` は body の項目ではない）は前半だけで足りている。CLAUDE.md「コメントの既定は無し。付けるのは自明でない WHY — 隠れた制約・不変条件・回避策 — に限る」。
  - 提案: 制約の記述だけ残し、弁明の文（"not a stub with a TODO" / "and that is deliberate"）を落とす。

#### その他の観察（指摘ではない）

- `{to, resetToken}` の形が `application/delivery/types.ts` の `SendMailMaterials`（`send` 分岐）と `adapters/cloudflare/resetMailMaterials.ts` の `ResetMailMaterial` に二重に現れている。層が違うので重複自体は妥当だが、PII と再利用可能な秘密を運ぶ形が2箇所にあることは覚えておく価値がある（片方だけ項目が増えると、増えた側が「どこにも永続化しない」の対象から静かに外れる）。
- `entity.test.ts` から `PlainPassword` / `PasswordHash` の payload 混入スキャン（positive control 付き）が消えたのは、エンティティ遷移がイベントを返さなくなった帰結として正しい。ただし「payload に PII と秘密を載せない」（DOM-identity-046）を守るテストは #51 の時点で0件になっている — draft ファクトリが #12 なので今は仕方ないが、#12 側で同型のスキャンを復活させる価値がある。
- `EmptyResetMailMaterialSource` が `resolve: () => null` で「材料が無いので `nothing-to-send`」を返すのは、ADR-002 の seam 契約どおりで、理由を返さない2分岐（列挙オラクル回避）も守られている。`getResetMailMaterials` のガード3条件・`status` を照合しない・`owner_token === null` を常に不一致とする・128bit 未満を照合前に弾く、はいずれも `spec/async/index.md` L98-117 と一字単位で一致していた。

#### カバレッジ

- 確認（36件）: `packages/core/src/domain/common/event.ts`, `packages/core/src/domain/identity/entity.ts`, `packages/core/src/domain/identity/__tests__/entity.test.ts`, `packages/core/src/domain/identity/events.ts`, `packages/core/src/domain/identity/passwordResetRequested.ts`, `packages/core/src/domain/identity/ports/mailSender.ts`, `packages/core/src/application/execution/unitOfWork.ts`, `packages/core/src/application/execution/legacyUnitOfWork.ts`, `packages/core/src/application/events/buildDecoder.ts`, `packages/core/src/application/identity/eventDecoders.ts`, `packages/core/src/application/identity/__tests__/eventDecoders.test.ts`, `packages/core/src/application/identity/registerWithPassword.ts`, `packages/core/src/application/identity/__tests__/identity.integration.test.ts`, `packages/core/src/application/identity/__tests__/loginWithPassword.test.ts`, `packages/core/src/application/delivery/types.ts`, `packages/core/src/application/delivery/tuning.ts`, `packages/core/src/application/delivery/__tests__/jobKinds.test.ts`, `packages/core/src/application/delivery/__tests__/tuning.test.ts`, `packages/core/src/application/di/types.ts`, `packages/core/src/application/errors.ts`, `packages/core/src/application/ports/idempotencyStore.ts`, `packages/core/src/application/ports/outboxRepository.ts`, `packages/core/src/application/ports/relayTrigger.ts`, `packages/core/src/application/__tests__/helpers.ts`, `packages/core/src/adapters/cloudflare/unitOfWork.ts`, `packages/core/src/adapters/cloudflare/stores/outboxWriter.ts`, `packages/core/src/adapters/cloudflare/queueMessage.ts`, `packages/core/src/adapters/cloudflare/resetMailMaterials.ts`, `packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts`, `packages/core/src/adapters/cloudflare/doStubs.ts`, `packages/core/src/adapters/cloudflare/payloadDigest.ts`, `packages/core/src/adapters/cloudflare/__tests__/unitOfWork.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`, `packages/core/src/adapters/console/mailSender.ts`, `packages/core/src/adapters/d1/unitOfWork.ts`, `apps/web/app/worker/cloudflare/queueHandlers.ts`
- スキップ（75件）:
  - `.thread/51/*.md`（5件）— 計画の成果物でコードではない
  - `.gitignore`, `package.json`, `apps/web/package.json`, `apps/web/vite.config.cloudflare.ts`, `apps/web/scripts/render-wrangler.ts`, `apps/web/.dev.vars.example`, `apps/web/wrangler*.toml` / `*.toml.tpl`（6件）, `infra/cloudflare/pulumi/resources/index.ts`, `vitest.config.d1.ts`, `vitest.config.do.ts`, `vitest.config.integration.ts`（計17件）— ビルド / 配備 / 秘密帰属 / テスト実行構成であり、イベント契約とドメイン層配置に関わらない
  - `apps/web/app/server.cloudflare.ts`, `apps/web/app/worker/cloudflare/{state.ts,consumer.ts,dlq.ts,handlers.ts,pruner.ts,relay.ts}`, `apps/web/app/worker/cloudflare/__tests__/{env.d.ts,handlers.integration.test.ts,queueHandlers.integration.test.ts,wranglerConfig.test.ts}`（11件）— Worker エントリ / 旧パイプライン削除 / Worker 構成テスト。ドメイン定数の import 有無だけ `grep` で確認し、内容の妥当性はアーキテクチャ / インフラ観点へ委ねる
  - `packages/core/src/adapters/cloudflare/{alarmSchedule,durableObjectBase,jobRunner,migrationGate,outboxRelay,rowRunner,rpcErrors,userDataDurableObject,workers-runtime.d.ts,serviceBindingRelayTrigger}.ts`, `.../schema/{identityDirectory,plan,userData}.ts`, `.../stores/{jobWriter,operationsStore}.ts`（15件）— 配送機構の物理形（CAS / backoff / lease / prune / migration ゲート）でありアダプター観点の担当
  - `packages/core/src/adapters/cloudflare/__tests__/{durableObject,jobRunner,outboxRelay,schema}.integration.test.ts`, `.../__tests__/{helpers.ts,testWorker.ts,payloadDigest.test.ts}`（7件）— 同上の機構テストとその足場
  - `packages/core/src/adapters/d1/**`（`__tests__/` 8件 + `migrations/` 2件 + `repositories/{idempotencyStore,outboxRepository}.ts` + `schema.ts` の計13件）— D1 レガシー経路の削除。イベント契約への影響は「残存参照0」を `grep` で確認済みで、SQL / migration の妥当性はアダプター観点の担当
  - `packages/core/src/application/di/{serverCloudflare.ts,env.ts,__tests__/serverCloudflare.test.ts,__tests__/queueContainer.test.ts}`（4件）— DI 配線。コンテナ *型* の依存方向のみ W-005 で扱い、配線内容はアーキテクチャ観点へ
  - `packages/core/src/application/workers/{eventRelayWorker.ts,outboxPrune.ts,__tests__/eventRelayWorker.integration.test.ts,__tests__/outboxPrune.test.ts}`（4件）— 旧 relay / prune の削除。`collectEvents` / `EventDecoder` の残存0は `grep` で確認済み

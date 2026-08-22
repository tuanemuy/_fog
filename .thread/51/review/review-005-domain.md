# Round 5 レビュー — Domain 観点

### Domain

#### Blockers

- なし

#### Warnings

- なし

ゼロベースで以下を spec と1件ずつ突き合わせ、逸脱・スコープ外変更・依存方向違反のいずれも検出しなかった。

- **AC-1 / DOM-identity-045**（`EventId`）— `packages/core/src/domain/common/event.ts:22-30`。不透明な非空文字列、`BusinessRuleError("INVALID_EVENT_ID")`、採番はドメイン外（`adapters/cloudflare/unitOfWork.ts:135` が `EventId.create(idGenerator.next())`）。trim 正規化は `UserId` と同形で、非空という唯一の不変条件を変えない。`domain/common/__tests__/event.test.ts` が受理・trim・空・空白のみの4分岐を実行的に検証している
- **DOM-identity-046 / 047**（draft / イベントの契約）— `event.ts:47-62`。draft は `{type, payload, occurredAt, aggregateId}` の4項目、イベントは draft + `{id: EventId}`。`occurredAt` は引数の `now`、ドメインは時計にも `IdGenerator` にも触れない。登録口が `enqueueEvent` 1つだけであることは `application/execution/unitOfWork.ts:120` の `CommonUnitOfWorkContext` と、唯一の書き込み実装 `adapters/cloudflare/stores/outboxWriter.ts` で閉じている（ドメインポートになっていない）
- **DOM-identity-048**（`{entity, eventDrafts}`）— `event.ts:85-91` に契約として残り、インスタンスは0件。`domain/identity/entity.ts` の4遷移はすべて `): PasswordUser` / `): SsoUser` / `): User` に戻っており、`spec/domains/identity.md:706`「本 spec に該当する遷移は無い」と一致する。`changeTrashRetentionDays` の no-op は `entity === user` の同一性で表現され、テストも同じ形で検証している
- **イベント型の全数と置き場**（AC-1 後半）— `PASSWORD_RESET_REQUESTED` / `MailKind` / `PasswordResetRequestedPayload` / `PasswordResetRequestedEvent` が `domain/identity/passwordResetRequested.ts` の1ファイルに揃い、`application/` 配下に `event.type` の定義は無い（型の import のみ）。リポジトリ全体を grep しても `"identity.*"` リテラルは定義点と roster テストの RETIRED 配列以外に1件も無い。consumer を持たない3型と `EventDecoder` / `attachEventIds` / `collectEvents` は実装ごと消えている
- **回帰ゲートの実効性** — `domain/identity/__tests__/eventTypeRoster.test.ts` が `apps` / `packages` / `infra` を実走査し、(a) 定義点が走査対象に入っていること自体を空振り防止として先に検証、(b) 定義点以外にリテラルが無いこと、(c) 定義点のリテラルが全数表と一致すること、(d) 退役した3型と3機構が復活していないこと、を実行的に検査している。バッククォート除外・`.d.ts` 除外・自己除外・プレフィックス限定の限界がコメントで宣言されており、CLAUDE.md の「保証には限界を並記する」に沿う
- **payload の衛生規則** — payload は `tokenId` / `mailKind` の2項目のみ。`tokenId` は non-nullable、`mailKind` は `"password-reset"` の union で裸の `string` ではない。メールアドレス・生トークン・`userId`・routing key はいずれも payload 型に存在しない。Queue メッセージ型（`adapters/cloudflare/queueMessage.ts`）も5項目のみで `aggregate_id` を運ばず、`ownerToken` の例外扱いと代償の2条が JSDoc に明記されている
- **`MailSender` の signature** — `domain/identity/ports/mailSender.ts:36-41` が `sendPasswordResetMail(to: Email, resetToken: string, providerIdempotencyKey: string): Promise<void>` で `spec/domains/identity.md:672-684` と一字一致。非同期ポートの例外は `PasswordHasher` / `MailSender` の2件のまま。consumer 側（`apps/web/app/worker/cloudflare/queueHandlers.ts:141-151`）は応答の `providerIdempotencyKey` を導出せずそのまま第3引数へ渡し、`to` は `Email.create()` で値オブジェクトを再構築している（RPC 越しのプリミティブに対する2点目の検証）。dev アダプター（`adapters/console/mailSender.ts`）は宛先・生トークン・URL・冪等キーのいずれもログに出さない
- **依存方向** — `packages/core/src/domain/` 配下から `application/` / `adapters/` への import は1本も無い（`domain/error.ts` の JSDoc 中の言及のみで、これは本 PR の変更ではない）。型による不正状態の排除も効いている: `CommonUnitOfWorkContext<TKind, TEvent = never>` により、イベント型0件の User Data DO では `enqueueEvent` が `[]` 以外を受け取れず、「全数表の宣言」がレビュー規約ではなく型で守られている
- **エラー契約** — 追加された `SystemErrorCode` の4トークンは既存の `kind` タグ付き直列化形に載り、`instanceof` の使用は本 PR の担当範囲に無い（`isBusinessRuleError` 等の構造ガードのみ）
- **スコープ** — ドメイン側の変更は AC-1（イベント契約の是正・消費者なしイベント型の撤去）と AC-10 が要求する `MailSender` ポートに限られ、`passwordResetRequestedDraft`（DOM-identity-052）・`claimWindow`・`mintDecoyTokenId` は #12 に残されている。逆に、実装済みの範囲に spec 由来の漏れは見つからなかった。弁明・経緯の記述も残っていない（残っているコメントはいずれも WHY か限界の宣言）

#### カバレッジ

- 確認: `packages/core/src/domain/common/event.ts`, `packages/core/src/domain/common/__tests__/event.test.ts`, `packages/core/src/domain/identity/entity.ts`, `packages/core/src/domain/identity/__tests__/entity.test.ts`, `packages/core/src/domain/identity/__tests__/eventTypeRoster.test.ts`, `packages/core/src/domain/identity/events.ts`（削除）, `packages/core/src/domain/identity/passwordResetRequested.ts`, `packages/core/src/domain/identity/ports/mailSender.ts`, `packages/core/src/application/execution/unitOfWork.ts`, `packages/core/src/application/delivery/types.ts`, `packages/core/src/application/errors.ts`, `packages/core/src/application/identity/registerWithPassword.ts`, `packages/core/src/application/events/buildDecoder.ts`（削除）, `packages/core/src/application/identity/eventDecoders.ts`（削除）, `packages/core/src/application/identity/__tests__/eventDecoders.test.ts`（削除）, `packages/core/src/adapters/console/mailSender.ts`, `packages/core/src/adapters/cloudflare/unitOfWork.ts`, `packages/core/src/adapters/cloudflare/stores/outboxWriter.ts`, `packages/core/src/adapters/cloudflare/queueMessage.ts`, `packages/core/src/adapters/cloudflare/resetMailMaterials.ts`, `packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts`, `apps/web/app/worker/cloudflare/queueHandlers.ts`
- スキップ: `.thread/51/**`（30ファイル）— 計画・レビューの成果物でコードではない
- スキップ: `.gitignore`, `README.md`, `package.json`, `apps/web/package.json`, `apps/web/tsconfig.json`, `apps/web/tsconfig.state.json`, `apps/web/vite.config.cloudflare.ts`, `vitest.config.d1.ts`, `vitest.config.do.ts`, `vitest.config.integration.ts` — ビルド / テスト実行構成でドメイン契約を含まない
- スキップ: `apps/web/.dev.vars.example`, `apps/web/wrangler.toml`, `apps/web/wrangler.state.toml`, `apps/web/wrangler.{staging,production}.toml.tpl`, `apps/web/wrangler.state.{staging,production}.toml.tpl`, `apps/web/scripts/render-wrangler.ts`, `infra/cloudflare/pulumi/resources/index.ts` — Worker / インフラ構成（worker-infra 観点）
- スキップ: `apps/web/app/server.cloudflare.ts`, `apps/web/app/worker/cloudflare/{state.ts,stateEnv.check.ts,consumer.ts,dlq.ts,handlers.ts,pruner.ts,relay.ts}`, `apps/web/app/worker/cloudflare/__tests__/{env.d.ts,handlers.integration.test.ts,queueHandlers.integration.test.ts,wranglerConfig.test.ts}` — Worker のエントリ配線とその検証（worker-infra 観点）
- スキップ: `packages/core/src/adapters/cloudflare/` のうち `{alarmSchedule,doStubs,durableObjectBase,jobRunner,migrationGate,outboxRelay,payloadDigest,rowRunner,rpcErrors,userDataDurableObject,workers-runtime.d.ts,serviceBindingRelayTrigger.ts}`, `schema/{identityDirectory,plan,userData}.ts`, `stores/{jobWriter,operationsStore}.ts`, `__tests__/**` — 配送機構の物理形（アダプター観点）
- スキップ: `packages/core/src/adapters/d1/**`（15ファイル）— D1 レガシー経路の削除と migration（アダプター観点）
- スキップ: `packages/core/src/application/` のうち `__tests__/helpers.ts`, `delivery/tuning.ts`, `delivery/__tests__/**`, `di/**`, `execution/legacyUnitOfWork.ts`, `identity/__tests__/{identity.integration.test.ts,loginWithPassword.test.ts}`, `ports/{idempotencyStore,outboxRepository,relayTrigger}.ts`, `workers/**` — 運用値・DI・レガシー隔離（アプリケーション観点）
- スキップ: `docs/backend_implementation_example.md`, `docs/runtime_cloudflare.md`, `docs/test.md` — ドキュメント

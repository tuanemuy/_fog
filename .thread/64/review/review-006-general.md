# General Review #006

**Round:** 6回目
**観点:** General（Application / Presentation / Adapter / Spec の4観点を引き受け。Domain は別レビュアーが並行担当）
**対象:** PR #78 / Issue #64 / ベース `main`
**差分:** 累積 18,751 行 / 変更ファイル 135 件

## Summary

**Blockers: 0 / Warnings: 0。**

受け入れ基準 AC-1〜AC-13 をすべて達成として確認した。品質ゲート4本はいずれも成功する。

R5 までに指摘された事項は解消されており、本ラウンドで新たに「直さないとマージできない」欠陥は見つからなかった。特に確認した点:

- **暗号の境界が崩れていない。** 導出（`crypto/locatorDerivation.ts`）は request Worker、封緘 / 開封（`crypto/canonicalCipher.ts`）は Identity Directory DO の RPC 入口（トランザクションの外）、hash / verify は request Worker。`transactionSync` の中から `crypto.subtle` を呼ぶ経路は存在しない。鍵の帰属も `DIRECTORY_ROUTING_SECRET` = request / `IDENTITY_MAIL_ENCRYPTION_KEY` = state に分離され、`.dev.vars.example` がその正本になっている。
- **UoW の同期契約が保たれている。** `UnitOfWorkContext` に非同期ポートは載っておらず、`run` の入れ子も無い。`runInitializingUnitOfWork` はスキーマ適用を同期文の並び（`applyInitialSchema`）として同じ `transactionSync` に入れており、`await` を挟んでいない。
- **ログインの非区別性。** 5つのダミー経路すべてが `burnVerificationTime` を通り `ValidationError("INVALID_CREDENTIALS")` に落ちる。ロックアウト中は報告を呼ばない（規則 iii）。残余（誤パスワードだけが往復1回多い）は JSDoc と spec の両方に1文で宣言されている。
- **`sessionEpoch` 照合の3経路非開示。** 署名不正・世代不一致・`NOT_INITIALIZED` がすべて `null` に畳まれ、`NOT_INITIALIZED` 以外の `SystemError` は素通しであることがテストで固定されている。発行側は非対称に `SystemError(DataIntegrityError)`。
- **spec の台帳が実装に追いついている。** 今回実装した台帳行の無い基盤（`ADP-identity-030`〜`034`）とポート実装行（`ADP-identity-035`〜`041` / `DOM-identity-054`〜`056`）が追加され、`ADP-saga-gate-001` は「初期化分岐を文の並びとして切り出し、`initialize-account` が自分の UoW の中で実行する」という**実装された形そのもの**を書いている。`#L{n}` 参照（`getCurrentUser.md#L18` / `loginWithPassword.md#L18-23` / `registerWithPassword.md#L17,L24`）はいずれも正しい行を指す。
- **`spec/` に Issue 番号・未来形・委譲表現が新たに入っていない。** 本 PR が触った spec ファイルに `#{番号}` の Issue 参照は無く、`.dev.vars.example` への委譲2箇所（`spec/async/index.md` / `spec/rotation/index.md`）は「正本は `apps/web/.dev.vars.example` である」という断定へ書き換えられている。

## 受け入れ基準の確認

| # | 判定 | 根拠 |
|---|---|---|
| AC-1 | **達成** | Issue 本文の20行すべてに実装が対応する。DOM-identity-036/037/038/039/041/042/043 は `domain/identity/ports/{credentialMappingRepository,accountStore,credentialLocatorStore}.ts`、ADP-identity-018/019/021 は `stores/accountStore.ts` / `stores/credentialLocatorStore.ts`、schema 3行は `schema/userData.ts`（`account` 8列 / `credential_locators` 11列）と `schema/identityDirectory.ts`（`credential_mappings` 25列）。TC 7行は `loginWithPassword.integration.test.ts`（012/013/014/015/016/017）・`loginWithPassword.test.ts`（015/016 の算式）・`getCurrentUser.integration.test.ts`（011）に実テストとして存在する。スタブ・部分実装は見当たらない |
| AC-2 | **達成** | `ADP-identity-001`〜`003` = `stores/userSettingsRepository.ts` の `insert` / `save` / `find`。`004` = `identityGateway.findEmailCredentialForLogin` + `CredentialMappingReader.findByLocator` の対。`022` = `credentialLocatorStore.findByCredentialId`（最新世代を返す）。`023` = `record`（単調非減少・新規行にも適用・no-op 禁止をテストで固定）。`028` = `accountStore.initializeCallerBinding`。`DOM-identity-040` = `advanceResetVersion`（`RETURNING` で前進後の値）。`AccountStore` は `find` / `advanceSessionEpoch` / `advanceResetVersion` / `initializeCallerBinding` / `beginDeletion` のちょうど5メソッド |
| AC-3 | **達成** | `deriveLocator` が全長 64 hex を返し（`LOCATOR_HMAC_HEX_LENGTH` とテストで固定）、`bucketIndexOf` が先頭4バイト mod `bucketCount`。`sealCanonical` / `openCanonical` が AES-256-GCM、nonce は毎回 `getRandomValues` で引き直し独立列（`encryption_nonce`）へ格納、暗号文へ連結しない（テストで明示）。`keyring.ts` が active 1件 + previous 0〜1件・世代重複禁止・秘密の下限長・`bucketCount` の2の冪を構築時に検査 |
| AC-4 | **達成** | `loginWithPassword` が `findEmailCredentialForLogin` → `PasswordHasher.verify` → `findCredentialLocator` の存在 + `credentialVersion` 一致まで通る。TC-012〜017 が `loginWithPassword.integration.test.ts` に実在し、DO 経路で登録したアカウントに対して期待どおり拒否 / 成立する |
| AC-5 | **達成** | `getCurrentUser` は `readUserSettings` + `findCredentialLocator` + `readCanonicalForUser` の3呼び出しで、復号するのは1件だけ。`readCanonicalForUser` は `record.mapping.userId !== owner` を弾き、一括復号のエントリは面に存在しない（`getCurrentUser.integration.test.ts` の「offers a single entry that hands back a canonical value」がポート面を数えて固定） |
| AC-6 | **達成** | 4 phase が `registerWithPassword.ts` で spec 手順4〜7 の順に走る。`LegacyUnitOfWorkProvider` / `LegacyUnitOfWorkContext` / `D1UnitOfWorkProvider` / `D1UserRepository` とその import はリポジトリ全体（`apps` / `packages` / `infra` / `docs` / `lint` / `spec`）から消えている（grep で0件）。identity ユースケース4本は D1 の `users` を参照しない |
| AC-7 | **達成** | phase 2 は `runInitializingUnitOfWork` の1コールバック内で `userSettingsRepository.insert` / `initializeCallerBinding` / `recordOperation` を実行。phase 4 は `runUnitOfWork` の1コールバック内で `credentialLocatorStore.record` + `updateOperation({phase:"done"})`。`registerWithPassword.integration.test.ts` の TC-018 2本が「片方だけの状態が観測できない」ことを固定 |
| AC-8 | **達成** | `UserDataDurableObject` の `allowInitialize` は `false` のまま。初期化は `applyInitialSchema`（トランザクションを開かない文の並び）を `initialize-account` の UoW の中で実行する形。移行分岐は `runMigrationGate` 自身の `transactionSync` のまま。`migrationGate.integration.test.ts` が「制限エントリ4本が未初期化 DO に1表も作らず `NOT_INITIALIZED` で戻る」「業務書き込みが落ちれば0バイトのまま」を固定 |
| AC-9 | **達成** | payload が `{uid, exp, epoch}` になり、`epoch` を持たないトークンは `null`（旧トークン失効もテスト済み）。`getCurrentUserId` が `account.sessionEpoch > verified.sessionEpoch` で未認証に倒し、署名不正 / 期限切れ / 世代不一致 / `NOT_INITIALIZED` を同じ `null` に畳む。`hmacSessionCodec.ts` の「Stateless by design」JSDoc は「Not stateless, and deliberately so」へ書き換え済み。`react.cache` 以外のキャッシュは無い |
| AC-10 | **達成** | 追加した RPC 6本（`initializeAccount` / `recordCredentialLocator` / `findCredentialLocator` / `readUserSettings` / `readAccountState` / directory 側5本）はすべて `this.runUnitOfWork` または `this.runInitializingUnitOfWork` 経由。`provider.run` を直接呼ぶ経路は DO 基底の2シームだけ。本番呼び出し元は `identityGateway` 経由で0件でなくなった |
| AC-11 | **達成** | `USER_DATA_MIGRATION_PLAN` / `IDENTITY_DIRECTORY_MIGRATION_PLAN` の `targetVersion` は 1 のまま。`schema.integration.test.ts` が `readSchemaVersion()` === 1 と、`USER_DATA_TABLES` / `IDENTITY_DIRECTORY_TABLES` が実際に作られる表と一致することを両クラスで固定 |
| AC-12 | **達成** | `account.caller_token` は `initializeCallerBinding` のみが書き、消す経路は無い（退会 saga は範囲外）。`credential_mappings` の `locators` / `candidate_user_id` / `operation_id` / `saga_committed` / `coordinator_locator` / `caller_token` は `activateReservation` の `SET` 句に無く、活性化後も残る |
| AC-13 | **達成** | `spec/inventory/adapter.md` に `ADP-identity-030`（導出・bucket 選択）/ `031`（封緘・開封）/ `032`（keyring）/ `033`（ゲートウェイ）/ `034`（`sessionEpoch` 照合）、`035`〜`041`（Writer 6段 + Recorder）が追加。`spec/inventory/domain.md` に `DOM-identity-054`（Reader）/ `055`（Recorder）/ `056`（Coordinate / SealedCanonical）が追加され、`DOM-identity-038` が `AccountStore` 5メソッドを明記。`CredentialLocatorStore.findByCredentialId` は `ADP-identity-022` / `DOM-identity-041` に落ちている。実装と食い違う記述（`findByEmail` の事前チェック、`四つの表`、`credential_mappings は #64`、`Stateless by design`）はすべて更新済み |

**スコープ逸脱なし。** `#12`（SSO / リセット本体）・`#44`（鍵ローテーション本体）・退会 saga 本体・`changePassword` の書き手・FTS5 / memo は実装されておらず、`credential_mappings` の `kind='sso'` 側の列と CHECK・`change_state` / `pending_verifier` の読み側だけが置かれている（計画どおり）。呼び出し元0件の実装（`cancelReservation` / `beginCredentialChange` / `promoteVerifier` / `deleteMapping` / `advanceSessionEpoch` / `advanceResetVersion` / `beginDeletion` / `deleteByCredentialId`）はいずれも CAS 述語の効き方をテストで固定しており、JSDoc に限界が1文で書かれている。

## 品質ゲートの実行結果

| コマンド | 結果 | 内容 |
|---|---|---|
| `pnpm typecheck` | **成功**（exit 0） | root `tsgo` + `packages/core` + `infra/cloudflare/pulumi` + `apps/web`（`tsconfig.json` / `tsconfig.state.json` の2本）すべて Done |
| `pnpm lint` | **成功**（exit 0） | Biome — 201 ファイル、指摘0（GritQL プラグイン `no-instanceof-error` 込み） |
| `pnpm format:check` | **成功**（exit 0） | Biome — 220 ファイル、差分0 |
| `pnpm test` | **成功**（exit 0） | unit: **39 files / 1018 tests passed**、integration（`d1` + `durable-objects` の2プロジェクト）: **16 files / 226 tests passed**。**合計 1244 tests、失敗0・skip0** |

## Blockers

**なし。**

## Warnings

**なし。**

## カバレッジ（135件）

### スキップ（作業記録）— 33件

`.thread/64/**`（`adr.md` / `plan.md` / `progress.md` / `steps.md` / `testing.md` / `review/*.md` 全28件 / `triage.md` / `triage-keys.md`）— Phase 7 で削除・整理される作業記録。`plan.md` / `triage-keys.md` はレビューの入力として読んだ。

### スキップ（Domain 観点の担当）— 5件

以下はドメイン層の本体で、並行して別レビュアーが担当している。ポートのメソッド構成（`AccountStore` の5メソッド等）だけは AC-2 の確認のために突き合わせた。

- `packages/core/src/domain/identity/entity.ts`
- `packages/core/src/domain/identity/errorCode.ts`
- `packages/core/src/domain/identity/valueObject.ts`
- `packages/core/src/domain/identity/__tests__/entity.test.ts`
- `packages/core/src/domain/identity/__tests__/valueObject.test.ts`

### 確認 — 97件

**Presentation（10件）**

- `apps/web/.dev.vars.example`
- `apps/web/app/components/settings/CurrentUserPanel/index.tsx`
- `apps/web/app/components/settings/__tests__/currentUserPanel.test.ts`
- `apps/web/app/presentation/currentUser.ts`
- `apps/web/app/presentation/session.ts`
- `apps/web/app/presentation/__tests__/currentUser.test.ts`
- `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts`
- `apps/web/app/presentation/__tests__/session.test.ts`
- `apps/web/wrangler.production.toml.tpl`
- `apps/web/wrangler.staging.toml.tpl`

**docs（2件）**

- `docs/backend_implementation_example.md`
- `docs/test.md`

**Adapter — Cloudflare（26件）**

- `packages/core/src/adapters/cloudflare/crypto/canonicalCipher.ts`
- `packages/core/src/adapters/cloudflare/crypto/keyring.ts`
- `packages/core/src/adapters/cloudflare/crypto/locatorDerivation.ts`
- `packages/core/src/adapters/cloudflare/crypto/__tests__/canonicalCipher.test.ts`
- `packages/core/src/adapters/cloudflare/crypto/__tests__/keyring.test.ts`
- `packages/core/src/adapters/cloudflare/crypto/__tests__/locatorDerivation.test.ts`
- `packages/core/src/adapters/cloudflare/doStubs.ts`
- `packages/core/src/adapters/cloudflare/durableObjectBase.ts`
- `packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts`
- `packages/core/src/adapters/cloudflare/identityGateway.ts`
- `packages/core/src/adapters/cloudflare/migrationGate.ts`
- `packages/core/src/adapters/cloudflare/unitOfWork.ts`
- `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`
- `packages/core/src/adapters/cloudflare/schema/identityDirectory.ts`
- `packages/core/src/adapters/cloudflare/schema/plan.ts`
- `packages/core/src/adapters/cloudflare/schema/userData.ts`
- `packages/core/src/adapters/cloudflare/stores/accountStore.ts`
- `packages/core/src/adapters/cloudflare/stores/credentialLocatorStore.ts`
- `packages/core/src/adapters/cloudflare/stores/credentialMappingStore.ts`
- `packages/core/src/adapters/cloudflare/stores/userSettingsRepository.ts`
- `packages/core/src/adapters/cloudflare/stores/__tests__/accountStore.integration.test.ts`（差分本体 + テスト名一覧・対象アサーションを確認）
- `packages/core/src/adapters/cloudflare/stores/__tests__/credentialLocatorStore.integration.test.ts`（同上）
- `packages/core/src/adapters/cloudflare/stores/__tests__/credentialMappingStore.integration.test.ts`（同上）
- `packages/core/src/adapters/cloudflare/__tests__/helpers.ts`
- `packages/core/src/adapters/cloudflare/__tests__/migrationGate.integration.test.ts`
- `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts`

**Adapter — D1 / webcrypto（12件）**

- `packages/core/src/adapters/d1/__tests__/helpers.integration.test.ts`
- `packages/core/src/adapters/d1/__tests__/helpers.ts`
- `packages/core/src/adapters/d1/__tests__/unitOfWork.integration.test.ts`（削除）
- `packages/core/src/adapters/d1/__tests__/userRepository.integration.test.ts`（削除）
- `packages/core/src/adapters/d1/pendingBatch.ts`
- `packages/core/src/adapters/d1/repositories/helpers.ts`
- `packages/core/src/adapters/d1/repositories/userRepository.ts`（削除）
- `packages/core/src/adapters/d1/schema.ts`
- `packages/core/src/adapters/d1/unitOfWork.ts`（削除）
- `packages/core/src/adapters/webcrypto/hmacSessionCodec.ts`
- `packages/core/src/adapters/webcrypto/__tests__/hmacSessionCodec.test.ts`
- `packages/core/src/adapters/webcrypto/__tests__/pbkdf2PasswordHasher.test.ts`

**Application（26件）**

- `packages/core/src/application/__tests__/fakes.ts`
- `packages/core/src/application/__tests__/fakes/fakeIdentityGateway.ts`
- `packages/core/src/application/__tests__/fakes/fakePasswordHasher.ts`
- `packages/core/src/application/__tests__/helpers.ts`（削除）
- `packages/core/src/application/di/secrets.ts`
- `packages/core/src/application/di/serverCloudflare.ts`
- `packages/core/src/application/di/types.ts`
- `packages/core/src/application/di/__tests__/requestContainerConfig.test.ts`
- `packages/core/src/application/execution/legacyUnitOfWork.ts`（削除）
- `packages/core/src/application/execution/unitOfWork.ts`
- `packages/core/src/application/identity/gateway.ts`
- `packages/core/src/application/identity/getCurrentUser.ts`
- `packages/core/src/application/identity/loginWithPassword.ts`
- `packages/core/src/application/identity/registerWithPassword.ts`
- `packages/core/src/application/identity/rpc.ts`
- `packages/core/src/application/identity/tuning.ts`
- `packages/core/src/application/identity/view.ts`
- `packages/core/src/application/identity/__tests__/getCurrentUser.integration.test.ts`
- `packages/core/src/application/identity/__tests__/helpers.ts`
- `packages/core/src/application/identity/__tests__/identity.integration.test.ts`（削除。移設先の TC 対応を確認）
- `packages/core/src/application/identity/__tests__/loginWithPassword.integration.test.ts`
- `packages/core/src/application/identity/__tests__/loginWithPassword.test.ts`
- `packages/core/src/application/identity/__tests__/logout.test.ts`
- `packages/core/src/application/identity/__tests__/registerWithPassword.integration.test.ts`
- `packages/core/src/application/identity/__tests__/tuning.test.ts`
- `packages/core/src/application/ports/sessionCodec.ts`

**Domain（契約面のみ確認。6件）**

- `packages/core/src/domain/common/transactionalRepository.ts`
- `packages/core/src/domain/identity/ports/accountStore.ts`
- `packages/core/src/domain/identity/ports/credentialLocatorStore.ts`
- `packages/core/src/domain/identity/ports/credentialMappingRepository.ts`
- `packages/core/src/domain/identity/ports/userRepository.ts`（削除）
- `packages/core/src/domain/identity/ports/userSettingsRepository.ts`

**Spec（13件）**

- `spec/async/index.md`
- `spec/database/index.md`
- `spec/domains/identity.md`
- `spec/domains/index.md`
- `spec/inventory/adapter.md`
- `spec/inventory/domain.md`
- `spec/inventory/test.md`
- `spec/inventory/usecase.md`
- `spec/rotation/index.md`
- `spec/testcases/identity/getCurrentUser.md`
- `spec/testcases/identity/loginWithPassword.md`
- `spec/testcases/identity/registerWithPassword.md`
- `spec/usecases/identity.md`

**ビルド / テスト設定（2件）**

- `vitest.config.d1.ts`
- `vitest.config.do.ts`

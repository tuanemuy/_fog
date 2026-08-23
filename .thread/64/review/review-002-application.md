# Application Review #002

**Date:** 2026-08-23
**Round:** 2回目

---

## Summary

- Blockers: 0
- Warnings: 2
- Verdict: **APPROVED**

---

### Application / Use Case

#### Blockers

なし。

以下は個別に確かめて問題が無かった点である（粗探しではなく、確認済みであることの記録）。

- **Unit of Work の規約** — request 側の `RequestContainer` から `unitOfWorkProvider` が消え、`LegacyUnitOfWorkProvider` / `D1UnitOfWorkProvider` / `D1UserRepository` / `UserRepository` の参照はリポジトリ全体で0件（`grep` 済み）。DO 側の `run` コールバックは `identityDirectoryDurableObject.ts` の4エントリ・`userDataDurableObject.ts` の5エントリともすべて同期であり、`await` は `run` の外（seal / open / gate）に出ている。`run` の入れ子も無い。非同期ポート（`PasswordHasher` / stub factory）は UoW コンテキストに載っていない。`UserDataUnitOfWorkContext` / `IdentityDirectoryUnitOfWorkContext` に追加された6メンバーは spec の台帳どおり。
- **`registerWithPassword` の4 phase** — spec 手順4→5→6→7 と実装の `reserveCredential` → `initializeAccount` → `activateReservation` → `recordCredentialLocator` が1対1。phase 2 は `runInitializingUnitOfWork` で DDL・`user_settings`・`account`・`caller_token`・`operations` を1つの `transactionSync` に入れており、失敗時に0バイトへ戻ることが `migrationGate.integration.test.ts`「leaves the object at zero bytes」で固定されている。phase 4 は `credentialLocatorStore.record` と `updateOperation({phase:"done"})` が同一コールバック内で、`registerWithPassword.integration.test.ts` が「phase 進行が失敗すれば逆引きも残らない」を実際に観測している（AC-7 充足）。事前 `findByEmail` は消え、一意性は予約獲得の CAS（`WHERE operation_id = excluded.operation_id`）だけで決まる。
- **`loginWithPassword` の到達性検査** — spec 手順3 の5条件（行なし / `userId` 未確定 / 検証材料なし / `changeState` 非 null / ロックアウト中）がすべて `burnVerificationTime` 経由の同一 `ValidationError("INVALID_CREDENTIALS")` に落ちる。到達性検査は照合成功の**後**、成功報告はさらにその**後**で、`readCounters` を使ったテストが「到達不能ならロックアウトを解除しない」を直接見ている。`credentialId` だけで引き `generation` を見ない点も TC-017 で固定。ロックアウト中は `recordAttemptOutcome` を一切呼ばない（規則 iii）ことがカウンタの完全一致アサーションで担保されている。
- **未登録と誤パスワードの識別不能性** — `toSerialized()` を8経路ぶん突き合わせる TC-008、KDF 回数を経路ごとに数える「timing equalisation」、ダミーハッシュが本番 hasher でパースできることの検証まで揃っている。残余（誤パスワードだけ DO 往復を1回多く払う）は spec 本文と JSDoc の両方に限界として明記されている。
- **失敗側の単調更新** — `failed_attempts = max(failed_attempts + 1, ?)` と `next_attempt_allowed_at = max(coalesce(...), coalesce(...))` が並列窓を閉じており、hasher にバリアを張って「同じ読みから計算した2件が2まで進む」ことを実測する統合テストがある。`nextAttemptAllowedAtMs` が null の場合も既存値を巻き戻さないことを SQL 上で確認した。
- **`getCurrentUser` の email 復号経路** — 復号は1件だけ、`userId` で束縛、batch エントリ不在をプロトタイプ走査で構造的に固定。`readCanonicalForUser` が `null` を返す2系統（逆引き喪失・ciphertext 破損）が両方 `SystemError(DataIntegrityError)` に落ちることをテストが押さえている。DO 往復数（settings / locator / canonical）は JSDoc に理由付きで宣言されており、統合を見送った判断は ADR-015 で決着済み。
- **OCC** — `userSettingsRepository.save` の matched-row 読み戻しから `ConflictError("OPTIMISTIC_LOCK_FAILURE")` が素通しで上がるだけで、リトライデコレーターは application 層のどこにも無い。
- **静的型の信頼 / 再翻訳の不在** — usecase 内の検証は `Email.create` / `PlainPassword.create` / `UserId.create` / `PasswordHash.create` の値オブジェクト構築のみ。`PasswordHash.create(row.verifier)` は空文字だけを弾くが、空の verifier は `credentialMappingStore` 側の `passwordVerifierOf` が先に `SystemError(DataIntegrityError)` にするので、JSDoc の主張（「reader が先に弾く」）は実際に成立している。ドメインエラーの再翻訳は `loginWithPassword` の入力2行だけで、これは spec が明示的に要求する例外。usecase 自身は `toSerialized()` を呼んでいない。
- **broad catch** — application 層で残る `try/catch` は `loginWithPassword` の入力変換と `burnVerificationTime` の2つ（どちらも既存の意図的な境界）、`presentation/currentUser.ts` の `NOT_INITIALIZED` 畳み込み（1コードだけを畳む狭い catch）。`registerWithPassword` からは D1 由来の広い catch が削除されている。
- **非同期実行契約** — 本 PR は `event.type` も `jobs.kind` も追加していない。登録 saga の各 phase は「業務書き込みと同一トランザクションで確定すべき効果」（規則1の(1)）としてそのトランザクションの中に置かれており、Outbox もローカルジョブも使っていない。
- **弁明・経緯の残骸** — コード・コメントに指摘への応答や修正履歴の記述は見当たらない。`serverCloudflare.ts` の `DB` バインディング残置コメントと `credentialMappingStore` の各「Limit」は、いずれも将来の読者向けの制約説明であって経緯ではない。

#### Warnings

- **[W-001]** `initializeAccount` の再送収束の払い出し条件が、JSDoc の主張より弱い
  - 場所: `packages/core/src/adapters/cloudflare/userDataDurableObject.ts:113-146`（`payload` の組み立てと `recordedPayloadDigest` の照合）／`packages/core/src/adapters/cloudflare/stores/credentialMappingStore.ts:216-263`（`reserveCredential` の `ON CONFLICT ... WHERE operation_id = excluded.operation_id`）
  - 理由: `payload_digest` は `{ userId, credentialId }` からしか作られていない。JSDoc は「the digest half is what keeps `target_locators` describing the material the object actually holds」と書いているが、`locators` も `callerToken` も digest に入っていないので、同じ `operationId` を別の canonical（＝別の座標）で再送すると digest は一致し、`target_locators` は最初の座標のまま success で収束する。そのあと phase 4 が新しい座標を `credential_locators` に書けば、後始末が働きかける座標集合と DO が実際に持つ座標が食い違う。認証情報側も対称ではない — `reserveCredential` の収束ガードは `operation_id` 一致だけで digest を見ず、`credential_id` / `password_verifier` / `encrypted_canonical` / `caller_token` / `locators` を上書きするので、同じ `operationId` を別材料で再送すると認証情報側は書き換わり、ユーザー側は `OPERATION_PAYLOAD_MISMATCH` で拒む、という片側だけ進んだ状態が作れる。
  - 到達性: `operationId` は `registerWithPassword` が毎回 `idGenerator.next()` で採番するので、本 PR の範囲では同一 `operationId` の再送経路そのものが存在しない（再送を行う #74 の後始末・再開機構はスコープ外）。したがって現時点で実害は無く、危ないのは「JSDoc が保証として書いている内容を、型もテストも支えていない」点である（CLAUDE.md「Any guarantee ... needs either a test or a type that fails when it breaks, or its limit stated alongside it in its own sentence」）。
  - 提案: どちらかで閉じる。(a) `payload` に `locators`（と必要なら `callerToken`）を含め、`reserveCredential` の `DO UPDATE` にも同じ digest 述語を足して両側の収束条件を揃える。(b) いま digest が覆う範囲を JSDoc に1文で限界として書き（「`target_locators` と `callerToken` は digest の対象外であり、同一 `operationId` の再送が同一材料であることに依存する」）、再送経路を持ち込む #74 側の作業項目にする。

- **[W-002]** `getCurrentUser` の「ユーザー不在」の答えが spec のエラー表と一致していない
  - 場所: `packages/core/src/application/identity/getCurrentUser.ts:41-45`（`NotFoundError("USER_NOT_FOUND")` の分岐）／`spec/usecases/identity.md:695`（エラーケース表）／`packages/core/src/application/identity/__tests__/getCurrentUser.integration.test.ts` の TC-getCurrentUser-007
  - 理由: spec のエラー表は「ユーザー不在（セッションはあるがユーザーが消えている等）→ `NotFoundError("USER_NOT_FOUND")`」のまま。実装では、未初期化 DO を指す `userId` は `readUserSettings` に到達する前に migration ゲートが `SystemError(NOT_INITIALIZED)` を投げるので、`NotFoundError` に落ちるのは「DO は初期化済みだが `user_settings` 行が無い」場合だけになった。テスト自身が「The spec's expectation here is `NotFoundError("USER_NOT_FOUND")`, and the answer is a system error instead」とコメントで乖離を認めているが、その事実は spec にもコード JSDoc にも反映されていない。AC-13 の「今回の実装で確定した内容と食い違う記述が残っていない」に対して、この1行は食い違ったまま残っている。
  - 実害: `presentation/currentUser.ts` の `getCurrentUserId` が `NOT_INITIALIZED` を `null` に畳むので、実運用では未登録 `userId` のセッションはログイン画面へ落ちる。利用者に 500 が出る経路は無い。問題は spec とコードの不一致そのもの。
  - 提案: spec のエラー表を2行に割る（「未初期化の Durable Object を指す `userId`（＝そもそも作られていない）→ `SystemError(NOT_INITIALIZED)`。presentation はこれを未認証として畳む」／「初期化済みだが設定行が無い → `NotFoundError("USER_NOT_FOUND")`」）。あわせて `getCurrentUser` の JSDoc 冒頭「a miss means the account was deleted while a session outlived it」も、その miss に到達するのは後者だけである旨に直す。

#### カバレッジ

- 確認（48件）:
  - `.thread/64/plan.md`, `.thread/64/review/triage-keys.md`
  - `apps/web/app/presentation/currentUser.ts`, `apps/web/app/presentation/session.ts`
  - `docs/backend_implementation_example.md`, `docs/test.md`
  - `packages/core/src/adapters/cloudflare/__tests__/migrationGate.integration.test.ts`
  - `packages/core/src/adapters/cloudflare/durableObjectBase.ts`, `packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts`, `packages/core/src/adapters/cloudflare/identityGateway.ts`, `packages/core/src/adapters/cloudflare/unitOfWork.ts`, `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`
  - `packages/core/src/adapters/cloudflare/stores/accountStore.ts`, `packages/core/src/adapters/cloudflare/stores/credentialLocatorStore.ts`, `packages/core/src/adapters/cloudflare/stores/credentialMappingStore.ts`, `packages/core/src/adapters/cloudflare/stores/userSettingsRepository.ts`
  - `packages/core/src/adapters/webcrypto/hmacSessionCodec.ts`
  - `packages/core/src/application/__tests__/fakes.ts`, `packages/core/src/application/__tests__/fakes/fakeIdentityGateway.ts`, `packages/core/src/application/__tests__/helpers.ts`
  - `packages/core/src/application/di/__tests__/requestContainerConfig.test.ts`, `packages/core/src/application/di/secrets.ts`, `packages/core/src/application/di/serverCloudflare.ts`, `packages/core/src/application/di/types.ts`
  - `packages/core/src/application/execution/legacyUnitOfWork.ts`, `packages/core/src/application/execution/unitOfWork.ts`
  - `packages/core/src/application/identity/__tests__/getCurrentUser.integration.test.ts`, `packages/core/src/application/identity/__tests__/helpers.ts`, `packages/core/src/application/identity/__tests__/identity.integration.test.ts`, `packages/core/src/application/identity/__tests__/loginWithPassword.integration.test.ts`, `packages/core/src/application/identity/__tests__/loginWithPassword.test.ts`, `packages/core/src/application/identity/__tests__/logout.test.ts`, `packages/core/src/application/identity/__tests__/registerWithPassword.integration.test.ts`
  - `packages/core/src/application/identity/gateway.ts`, `packages/core/src/application/identity/getCurrentUser.ts`, `packages/core/src/application/identity/loginWithPassword.ts`, `packages/core/src/application/identity/registerWithPassword.ts`, `packages/core/src/application/identity/rpc.ts`, `packages/core/src/application/identity/tuning.ts`, `packages/core/src/application/identity/view.ts`
  - `packages/core/src/application/ports/sessionCodec.ts`
  - `packages/core/src/domain/common/transactionalRepository.ts`, `packages/core/src/domain/identity/valueObject.ts`
  - `spec/usecases/identity.md`, `spec/testcases/identity/getCurrentUser.md`, `spec/testcases/identity/registerWithPassword.md`
  - `vitest.config.d1.ts`, `vitest.config.do.ts`

- スキップ（57件）:
  - `.thread/64/review/review-001-adapter.md`, `.thread/64/review/review-001-application.md`, `.thread/64/review/review-001-domain.md`, `.thread/64/review/review-001-presentation.md`, `.thread/64/review/review-001-spec.md`, `.thread/64/review/review-001.md`, `.thread/64/review/triage.md` — 前ラウンドのレビュー成果物（Phase 7 で削除される）
  - `.thread/64/adr.md`, `.thread/64/progress.md`, `.thread/64/steps.md`, `.thread/64/testing.md` — 計画・進行の作業記録であり成果物コードではない
  - `apps/web/.dev.vars.example`, `apps/web/wrangler.production.toml.tpl`, `apps/web/wrangler.staging.toml.tpl` — 秘密・バインディングの配備設定（infra / 運用観点）
  - `apps/web/app/components/settings/CurrentUserPanel/index.tsx`, `apps/web/app/presentation/__tests__/currentUser.test.ts`, `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts`, `apps/web/app/presentation/__tests__/session.test.ts` — presentation 観点
  - `packages/core/src/adapters/cloudflare/__tests__/helpers.ts`, `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts`, `packages/core/src/adapters/cloudflare/doStubs.ts`, `packages/core/src/adapters/cloudflare/migrationGate.ts`, `packages/core/src/adapters/cloudflare/schema/identityDirectory.ts`, `packages/core/src/adapters/cloudflare/schema/plan.ts`, `packages/core/src/adapters/cloudflare/schema/userData.ts` — スキーマ・ゲート・stub 選択の実装詳細（adapter 観点。usecase から見える振る舞いは確認済みファイル側で追跡した）
  - `packages/core/src/adapters/cloudflare/crypto/canonicalCipher.ts`, `packages/core/src/adapters/cloudflare/crypto/keyring.ts`, `packages/core/src/adapters/cloudflare/crypto/locatorDerivation.ts`, `packages/core/src/adapters/cloudflare/crypto/__tests__/canonicalCipher.test.ts`, `packages/core/src/adapters/cloudflare/crypto/__tests__/locatorDerivation.test.ts` — 暗号プリミティブ（adapter 観点。usecase が触る面は `identityGateway.ts` で確認した）
  - `packages/core/src/adapters/cloudflare/stores/__tests__/accountStore.integration.test.ts`, `packages/core/src/adapters/cloudflare/stores/__tests__/credentialLocatorStore.integration.test.ts` — ストア単体の契約テスト（adapter 観点）
  - `packages/core/src/adapters/d1/__tests__/helpers.integration.test.ts`, `packages/core/src/adapters/d1/__tests__/helpers.ts`, `packages/core/src/adapters/d1/__tests__/unitOfWork.integration.test.ts`, `packages/core/src/adapters/d1/__tests__/userRepository.integration.test.ts`, `packages/core/src/adapters/d1/repositories/helpers.ts`, `packages/core/src/adapters/d1/repositories/userRepository.ts`, `packages/core/src/adapters/d1/unitOfWork.ts` — D1 経路の撤去（AC-6 の残存0件は `grep` で別途確認済み。個別差分は adapter 観点）
  - `packages/core/src/adapters/webcrypto/__tests__/hmacSessionCodec.test.ts` — セッションコーデックの単体（presentation / adapter 観点）
  - `packages/core/src/domain/identity/entity.ts`, `packages/core/src/domain/identity/errorCode.ts`, `packages/core/src/domain/identity/__tests__/entity.test.ts`, `packages/core/src/domain/identity/__tests__/valueObject.test.ts` — ドメイン観点
  - `packages/core/src/domain/identity/ports/accountStore.ts`, `packages/core/src/domain/identity/ports/credentialLocatorStore.ts`, `packages/core/src/domain/identity/ports/credentialMappingRepository.ts`, `packages/core/src/domain/identity/ports/userRepository.ts`, `packages/core/src/domain/identity/ports/userSettingsRepository.ts` — ドメインポートの契約定義（UoW コンテキストへの搭載形は `execution/unitOfWork.ts` 側で確認済み）
  - `spec/database/index.md`, `spec/domains/identity.md`, `spec/domains/index.md`, `spec/inventory/adapter.md`, `spec/inventory/domain.md`, `spec/inventory/test.md`, `spec/inventory/usecase.md`, `spec/rotation/index.md` — spec 台帳（spec 観点。usecase に関わる `spec/usecases/identity.md` と該当 testcases は確認済み）

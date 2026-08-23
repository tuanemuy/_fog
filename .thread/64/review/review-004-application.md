# Application Review #004

**Round:** 4回目
**観点:** Application / Use Case
**対象:** PR #78 / Issue #64 / 累積差分 127ファイル

## Summary

ゼロベースで application 層（`packages/core/src/application/**`）と、そこから見える契約面（`domain/identity/ports/*`・User Data DO の読み取りエントリ・`stores/` のうち OCC と単調更新に関わる2本）を通しで確認した。

- **Unit of Work の規約は破れていない。** application 層に `run` の呼び出しは1件も無い（トランザクション境界は DO の中）。`execution/unitOfWork.ts` の `run<T>(fn: (ctx) => T extends Promise<unknown> ? never : T): T` は同期を型で強制したままで、`UserDataUnitOfWorkContext` / `IdentityDirectoryUnitOfWorkContext` のメンバーはすべて同期ポート — `PasswordHasher`・暗号ポート・DO stub factory のいずれも載っていない。`RequestContainer` には UoW が無く、`identityGateway` がストレージ状態への唯一の経路になっている。
- **`registerWithPassword` の4 phase は spec 手順4〜7と1対1。** 1a 座標導出 → 1b `reserveCredential` → 2 `initializeAccount` → 3 `activateReservation` → 4 `recordCredentialLocator` の順で、ハッシュ計算は saga の前（`transactionSync` の外）。同一トランザクション性の両半分が実効テストで固定されている — phase 2 は `account` / `user_settings` / `operations` が揃って1件、`credential_locators` が0件（"commits phase 2's business rows and the operations row together"）、phase 4 は `operationId` を偽装して失敗させると逆引きも `phase` の前進も**どちらも起きない**（"or neither"）。再送収束の判定材料は `userId` / `credentialId` / `locators` の3つで、材料違い・locator 違い・別手続きの3ケースがそれぞれ別テストで分離されている。`activated === false` → `ConflictError("EMAIL_ALREADY_REGISTERED")` は spec のエラーケース表が「3つは同じ1行」とする扱いどおりで、並行登録レースのテストが「勝者がちょうど1人」「敗者の DO は `account` テーブルすら持たない」まで固定している。
- **`loginWithPassword` の到達性検査・非区別性・報告の線引きは spec 手順1〜6と一致。** 到達性検査は `verify` 成功後・成功報告の**前**にあり、`credentialId` だけで引いて `credentialVersion` の一致のみを見る（世代は見ない → TC-017）。未登録 / 予約のまま / 検証材料なし / `changeState` 非 null / ロックアウト中の5つはすべて `burnVerificationTime` を通してから同一の `ValidationError("INVALID_CREDENTIALS")`。**エラー・タイミング・副作用の3面がそれぞれ実効テストで守られている** — 8つの失敗モードの `toSerialized()` 全一致（TC-008）、`verify` 回数が**経路ごとに**1回（合計3回では合格しない形の assertion）、ダミー材料が実 PBKDF2 で parse できること（`^pbkdf2-sha512\$${DEFAULT_PBKDF2_ITERATIONS}\$`）、ロックアウト中はカウンタを1も動かさないこと（TC-015）、到達性検査で拒否された成功はロックアウトを解除しないこと。等化の残余（誤パスワードだけが報告の1往復を余分に払う）は JSDoc に条件付きで明記されている。
- **濫用抑止の観測値 CAS は並列窓と減衰の両方を成立させている。** ユースケース側は `observedFailedAttempts` に**減衰前**の値、`failedAttempts` に**減衰後 +1** を載せる。並列窓（同じ読みから算出した2本の失敗で `failed_attempts` が 2 になる）と、減衰の保存到達（20 → 静穏後に 1 → 2 で、2回目の打ち間違いがロックアウトにならない）が別々のテストで実証されている。規則 iii は「呼ばない」で守られており、`recordAttemptOutcome` 側に「ロックアウト中は無視」の分岐は無い。`createIdentityTuning` の検査5本（R3 の W-001 / W-002）は `__tests__/tuning.test.ts` で全数がテスト化され、床が**級数の総和**であること（等間隔近似で通る値が落ちること）まで固定された。
- **`getCurrentUser` の往復数とエラー契約は実装・JSDoc・spec の3者で一致。** User Data DO へ3本（`readAccountState` は presentation 側のセッション検証 / `readUserSettings` / `findCredentialLocator`）+ Identity Directory へ1本（`readCanonicalForUser`）。未初期化 → `SystemError(NOT_INITIALIZED)`、初期化済みで設定行なし → `NotFoundError`、メールクレデンシャル不在／逆引き不在／復号不能 → `SystemError(DataIntegrityError)` で、spec のエラーケース表と一致。復号は1件だけで、`userId` 束縛（他人の座標では `null`）と `/canonical/i` に一致する public メソッドが1本しか無いことまで構造的にテストされている。
- **OCC は素通し。** `UserSettingsRepository.save` は matched-row を読み戻して `ConflictError("OPTIMISTIC_LOCK_FAILURE")` を投げるだけで、application 側にリトライデコレーターは無い。
- **入力検証は2点のみ。** transport 境界と値オブジェクト構築（ユースケース冒頭 + DO 入口の再構築）。`rpc.ts` の全フィールドがプリミティブで、ユースケース中間に `typeof` チェックの類は無い。
- **ドメインエラーの再翻訳は無い。** `registerWithPassword` / `getCurrentUser` / `logout` の VO 生成失敗は `BusinessRuleError` のまま通過する（TC-getCurrentUser-008 が固定）。`loginWithPassword` だけが VO 失敗を `INVALID_CREDENTIALS` へ倒すが、これは spec 手順1 が明示的に要求する列挙対策で、TC-006 / TC-007 が `isBusinessRuleError(error) === false` を固定している。
- **broad な try/catch は application 層に2箇所だけ**（`loginWithPassword.ts:100` の burn の握り潰し、`:243` の VO 生成 → `INVALID_CREDENTIALS`）。前者はラッチ付き warn の両半分（発火することと2回目以降黙ること、および読める場合に黙ること）がテスト済み。ユースケース本体に広い catch は無い。
- **非同期実行契約の3分類に反する効果の持たせ方は無い。** 本 PR が足した効果はすべて「同期実行（同じ `transactionSync` で確定）」で、新しい `event.type` も `jobs.kind` も増えていない。
- **スコープ逸脱は見当たらない。** #12（`password_reset_tokens` / SSO 書き手）・#44（2世代 lookup・移送 RPC）・退会 saga 本体・#74 の recovery はいずれも未実装で、限界がポート JSDoc と ADR に落ちている。AC-6 の D1 レガシー撤去は `LegacyUnitOfWork*` / `D1UnitOfWorkProvider` / `D1UserRepository` / `application/__tests__/helpers.ts` / `identity.integration.test.ts` への参照が repo 全体で0件であることを grep で確認した。
- **弁明・修正経緯の記述は残っていない。** application 層の非テストソースを `TODO|FIXME|XXX|レビュー|指摘|as noted` で走査して0件。

R3 の Warning 3件はいずれも解消済み（`tuning.test.ts` の新設 / `loginLockoutBaseMs <= 0` の検査追加 / `emailAlreadyRegistered` の `cause` 引数削除）。

**本ラウンドの Application / Use Case 観点での指摘は Blocker・Warning ともに「なし」。** 収束済みと判断する。

## Blockers

なし

## Warnings

なし

## カバレッジ

一覧127件と1対1（確認 35 / スキップ 92）。

### 確認（35件）

Application 層本体（10件）:

1. `packages/core/src/application/identity/registerWithPassword.ts` — 確認（4 phase の順序・同一トランザクション性・再送収束・`activated === false` の倒し先・VO 失敗の非翻訳）
2. `packages/core/src/application/identity/loginWithPassword.ts` — 確認（到達性検査の位置・5つのダミー経路・報告の線引き・減衰と天井の算式・burn のラッチ・唯一の握り潰し）
3. `packages/core/src/application/identity/getCurrentUser.ts` — 確認（往復数・3つのエラー枝・1件復号・座標の出所）
4. `packages/core/src/application/identity/logout.ts` — 確認（ドメイン操作なし・`UserId.create` のみ）
5. `packages/core/src/application/identity/gateway.ts` — 確認（12エントリ・プリミティブのみ・domain 型を返さない・検証材料を返すのは1本）
6. `packages/core/src/application/identity/rpc.ts` — 確認（全フィールドがプリミティブ・`CredentialLoginMaterials` だけが verifier を運ぶ）
7. `packages/core/src/application/identity/tuning.ts` — 確認（検査5本・R3 の W-002 が閉じている）
8. `packages/core/src/application/identity/view.ts` — 確認（DTO 4フィールド・`CredentialRefInput` との一本化）
9. `packages/core/src/application/execution/unitOfWork.ts` — 確認（同期契約の型・2コンテキストの roster・非同期ポート不在・`takeRearmRequest` の位置）
10. `packages/core/src/application/ports/sessionCodec.ts` — 確認（`sessionEpoch` を payload に載せ、判定はしない）

DI（4件）:

11. `packages/core/src/application/di/types.ts` — 確認（UoW 不在の理由・`identityGateway` / `identityTuning` / `passwordHasher` の3例外）
12. `packages/core/src/application/di/serverCloudflare.ts` — 確認（tuning / keyring / codec の構築位置・`DB` 残置の理由コメント）
13. `packages/core/src/application/di/secrets.ts` — 確認（ネストが spread を防ぐ構造・ブランド・active 1世代の限界記述）
14. `packages/core/src/application/di/__tests__/requestContainerConfig.test.ts` — 確認（`config` のキー全数・`UsecaseContainer` の型境界）

テスト・fake（8件）:

15. `packages/core/src/application/identity/__tests__/helpers.ts` — 確認（本番同等コンテナ・codec は tripwire・keyring の一元化）
16. `packages/core/src/application/identity/__tests__/registerWithPassword.integration.test.ts` — 確認（AC-7 の両半分・レース・digest 3ケース・`caller_token` 同値）
17. `packages/core/src/application/identity/__tests__/loginWithPassword.integration.test.ts` — 確認（TC-001〜017 相当・並列窓・減衰の保存到達・経路ごとの burn 回数）
18. `packages/core/src/application/identity/__tests__/loginWithPassword.test.ts` — 確認（純関数2本の境界値・ラッチの両半分）
19. `packages/core/src/application/identity/__tests__/getCurrentUser.integration.test.ts` — 確認（1件復号・他人の座標・ドリフト2種・batch 形の構造的不在）
20. `packages/core/src/application/identity/__tests__/tuning.test.ts` — 確認（床の厳密不等号・級数総和・5検査の全数）
21. `packages/core/src/application/identity/__tests__/logout.test.ts` — 確認
22. `packages/core/src/application/__tests__/fakes.ts` — 確認（再輸出のみ）
23. `packages/core/src/application/__tests__/fakes/fakeIdentityGateway.ts` — 確認（総実装なのでポート拡張で赤くなる）
24. `packages/core/src/application/__tests__/fakes/fakePasswordHasher.ts` — 確認（平文非埋め込みの主張と、その射程の限定記述）

（上の 15〜24 は10件。番号は通し）

削除（3件）:

25. `packages/core/src/application/__tests__/helpers.ts`（D） — 確認（参照0件を grep で確認）
26. `packages/core/src/application/execution/legacyUnitOfWork.ts`（D） — 確認（AC-6。参照0件）
27. `packages/core/src/application/identity/__tests__/identity.integration.test.ts`（D） — 確認（移設先が 16〜19 の3本であることを突合。参照0件）

契約面（application から見える範囲で確認。7件）:

28. `packages/core/src/domain/identity/ports/userSettingsRepository.ts` — 確認（`findById` 不在の理由・OCC 規約・`insert` の限界）
29. `packages/core/src/domain/identity/ports/credentialLocatorStore.ts` — 確認（`INITIAL_CREDENTIAL_VERSION` の帰属・世代を見ない到達性・`record` の単調規則）
30. `packages/core/src/domain/identity/ports/credentialMappingRepository.ts` — 確認（`CredentialAttemptRecorder` の観測値 CAS 契約・6操作の限界申告）
31. `packages/core/src/domain/identity/ports/accountStore.ts` — 確認（5メソッド・0行時の契約がメソッドごとに固定されていること）
32. `packages/core/src/domain/identity/ports/userRepository.ts`（D） — 確認（参照0件）
33. `packages/core/src/adapters/cloudflare/stores/userSettingsRepository.ts` — 確認（OCC の読み戻しとリトライ不在・credentials が `credential_locators` の射影であること）
34. `packages/core/src/adapters/cloudflare/stores/credentialLocatorStore.ts` — 確認（`readCredentialRefs` の重複排除・`findByCredentialId` の最新世代・`record` の単調更新）
35. `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`（`readUserSettings` / `readAccountState` のみ） — 確認（シーム経由・同期コールバック）

spec（1件。上の35に含む）:

- `spec/usecases/identity.md` — 確認（registerWithPassword 手順1〜8 / loginWithPassword 手順1〜6 / getCurrentUser 手順1〜4 とエラーケース表を実装と全行突合）

### スキップ（92件。本観点の担当外。他レビュー観点が担当）

- `.thread/64/**` 25件（`adr.md` / `plan.md` / `progress.md` / `steps.md` / `testing.md` / `review/` 配下20件） — スキップ（作業記録。ただし `plan.md` / `review/triage-keys.md` / `review/triage.md` は判断材料として読了）
- Presentation / UI 7件: `apps/web/app/components/settings/CurrentUserPanel/index.tsx` / `components/settings/__tests__/currentUserPanel.test.ts` / `presentation/__tests__/currentUser.test.ts` / `presentation/__tests__/errorResponseMiddleware.test.ts` / `presentation/__tests__/session.test.ts` / `presentation/currentUser.ts` / `presentation/session.ts` — スキップ（Presentation 観点）
- 運用・配備 3件: `apps/web/.dev.vars.example` / `apps/web/wrangler.production.toml.tpl` / `apps/web/wrangler.staging.toml.tpl` — スキップ（Infra 観点）
- ドキュメント 2件: `docs/backend_implementation_example.md` / `docs/test.md` — スキップ（Spec 観点）
- Adapter（cloudflare）23件: `__tests__/helpers.ts` / `__tests__/migrationGate.integration.test.ts` / `__tests__/schema.integration.test.ts` / `crypto/__tests__/canonicalCipher.test.ts` / `crypto/__tests__/keyring.test.ts` / `crypto/__tests__/locatorDerivation.test.ts` / `crypto/canonicalCipher.ts` / `crypto/keyring.ts` / `crypto/locatorDerivation.ts` / `doStubs.ts` / `durableObjectBase.ts` / `identityDirectoryDurableObject.ts` / `identityGateway.ts` / `migrationGate.ts` / `schema/identityDirectory.ts` / `schema/plan.ts` / `schema/userData.ts` / `stores/__tests__/accountStore.integration.test.ts` / `stores/__tests__/credentialLocatorStore.integration.test.ts` / `stores/__tests__/credentialMappingStore.integration.test.ts` / `stores/accountStore.ts` / `stores/credentialMappingStore.ts` / `unitOfWork.ts` — スキップ（Adapter 観点）
- D1 撤去まわり 9件: `d1/__tests__/helpers.integration.test.ts` / `d1/__tests__/helpers.ts` / `d1/__tests__/unitOfWork.integration.test.ts`(D) / `d1/__tests__/userRepository.integration.test.ts`(D) / `d1/pendingBatch.ts` / `d1/repositories/helpers.ts` / `d1/repositories/userRepository.ts`(D) / `d1/schema.ts` / `d1/unitOfWork.ts`(D) — スキップ（Adapter 観点。application 側からの参照0件だけ grep で確認）
- WebCrypto 3件: `webcrypto/__tests__/hmacSessionCodec.test.ts` / `webcrypto/__tests__/pbkdf2PasswordHasher.test.ts` / `webcrypto/hmacSessionCodec.ts` — スキップ（Adapter 観点。`SessionCodec` の payload 拡張がポートと一致することのみ確認済み）
- Domain 6件: `domain/common/transactionalRepository.ts` / `domain/identity/__tests__/entity.test.ts` / `domain/identity/__tests__/valueObject.test.ts` / `domain/identity/entity.ts` / `domain/identity/errorCode.ts` / `domain/identity/valueObject.ts` — スキップ（Domain 観点）
- spec 台帳 12件: `spec/async/index.md` / `spec/database/index.md` / `spec/domains/identity.md` / `spec/domains/index.md` / `spec/inventory/adapter.md` / `spec/inventory/domain.md` / `spec/inventory/test.md` / `spec/inventory/usecase.md` / `spec/rotation/index.md` / `spec/testcases/identity/getCurrentUser.md` / `spec/testcases/identity/loginWithPassword.md` / `spec/testcases/identity/registerWithPassword.md` — スキップ（Spec 観点。ただし `spec/inventory/test.md` の TC 行と実装テストの TC 名の対応は突合済み）
- テスト config 2件: `vitest.config.d1.ts` / `vitest.config.do.ts` — スキップ（Test 観点）

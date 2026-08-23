# General Review #005

**PR:** #78
**Date:** 2026-08-23
**Round:** 5回目
**観点:** 収束の最終確認（Application / Presentation / Spec の3観点 + 受け入れ基準 AC-1〜AC-13 の全数確認）

## Summary

- **Blockers: 0 / Warnings: 0**
- **受け入れ基準 AC-1〜AC-13 はすべて達成。** スコープ外（#12 / #44 / #74 / 退会 saga / #10）の変更が混入していないことも確認した
- 休止した3観点（Application / Presentation / Spec）の範囲を引き受けて全量を見たが、**新規の欠陥・未達は見つからなかった**
- R4 の Warning 4件はいずれも解消済み。特に W-004（`requireUserId` の無条件 `endSession()` が主経路に掛かっていない）は、`currentUser.ts:104-110` に「限界」として1文で宣言される形になっており、CLAUDE.md「Any guarantee written in docs needs … or its limit stated alongside it in its own sentence」を満たす
- 機械的な確認も全部通した:
  - `pnpm typecheck` / `pnpm lint` / `pnpm format:check` — クリーン
  - `pnpm test` — unit **1006 passed (39 files)** / integration **226 passed (16 files)** / failed 0
  - `spec/rotation/index.md`「機械検証」8検査すべて OK（`初期状態 — 単一世代` の追節が既存の全数検査を壊していない）
  - `spec/recovery/index.md`「機械検証」7検査すべて OK
- **非指摘として1点だけ記録する**（Warning に上げない）: `packages/core/src/adapters/d1/schema.ts:20` のコメントが `Email.create` の正規化を「trim + lowercase」と述べており、canonical 化の8手順へ揃えた現状より狭い。ただし `users` 表は本 PR 以降どこからも読まれない死んだスキーマであり、`progress.md` 6 が「D1 アダプター全体の整理と同時に直す」と明記している。**このためだけにラウンドを1回増やす価値は無いと判断した。**

## 受け入れ基準の確認（AC-1〜AC-13）

| # | 判定 | 根拠 |
|---|---|---|
| AC-1 | **達成** | Issue 本文の実装チェックリスト20行を1行ずつ突き合わせた。DOM-identity-036/037/038/039/041/042/043 は `domain/identity/ports/{credentialMappingRepository,accountStore,credentialLocatorStore}.ts` に、ADP-identity-018/019/021 は `adapters/cloudflare/stores/{accountStore,credentialLocatorStore}.ts` に、ADP-account-001 / ADP-credential-mappings-001 / ADP-credential-locators-001 は `schema/{userData,identityDirectory}.ts` に実在する。TC 7行はすべて実効テストがある — TC-loginWithPassword-012（`loginWithPassword.integration.test.ts:294`）/ -013（`:312`）/ -014（`:368` の `it.each(["pending","advanced"])`）/ -015（`:400`）/ -016（`:428` の4本）/ -017（`:333`）、TC-getCurrentUser-011（`getCurrentUser.integration.test.ts:207` の3本）。スタブ・仮実装は無い |
| AC-2 | **達成** | ADP-identity-001/002/003 = `stores/userSettingsRepository.ts` の `insert` / `save` / `find`、ADP-identity-004 = `identityGateway.findEmailCredentialForLogin` + `CredentialMappingReader.findByLocator` の対、ADP-identity-022/023 = `credentialLocatorStore` の `findByCredentialId` / `record`、ADP-identity-028 = `accountStore.initializeCallerBinding`、DOM-identity-040 = `accountStore.advanceResetVersion`（`RETURNING reset_version`）。**`AccountStore` は `find` / `advanceSessionEpoch` / `advanceResetVersion` / `initializeCallerBinding` / `beginDeletion` のちょうど5メソッド**（`ports/accountStore.ts:46,67,86,110,129`）で、6メソッド目は無い |
| AC-3 | **達成** | `crypto/locatorDerivation.ts` — 全長 64 hex の HMAC-SHA-256（`LOCATOR_HMAC_HEX_LENGTH = 64`、truncate 無し）、bucket は `Number.parseInt(hmac.slice(0,8),16) % bucketCount`（先頭4バイト big-endian、再ハッシュ無し）。`crypto/canonicalCipher.ts` — AES-256-GCM、AAD は `kind\0credentialId\0encryptionGeneration`（`hmac` を含まない）、nonce は `crypto.getRandomValues` を書き込みごとに引き直して独立フィールドで返す、開封失敗は throw せず `null`。`crypto/keyring.ts` — active ちょうど1件 / previous 0〜1件 / 世代重複禁止 / 秘密の下限長 / `bucketCount` の2の冪検査 / プローブ順保持 / `role` を世代番号から導かない。すべて `ADP-identity-030` 〜 `032` の断定と一致する |
| AC-4 | **達成** | `loginWithPassword.ts:293-305` が `findCredentialLocator` の行の存在と `credentialVersion` の一致を到達性の権威として見ており、`locator === null` も版不一致も同じ `INVALID_CREDENTIALS`。TC-012〜017 の各前提が統合テストで固定されている（AC-1 参照）。**`findByEmail` → `PasswordHasher.verify` → 到達性検査**の順序も spec の手順2→4→5と一致する |
| AC-5 | **達成** | `getCurrentUser.ts:52-90` が `readUserSettings` + `findCredentialLocator` の射影に `readCanonicalForUser(userId, coordinate)` の**1件だけ**の復号を載せる。`IdentityGateway` に一括形は無く（`gateway.ts:97-104` に「There is deliberately no batch form」）、DO 側 `readCanonicalForUser` も `record.mapping.userId !== owner` で所有者束縛して `null` を返す。`getCurrentUser.integration.test.ts:243` が「canonical を返すエントリが1本しか無い」ことを固定している |
| AC-6 | **達成** | `LegacyUnitOfWorkProvider` / `LegacyUnitOfWorkContext` / `D1UnitOfWorkProvider` / `D1UserRepository` は `apps` / `packages` / `infra` の全走査で**識別子として1件もヒットしない**（残るのは `errorResponse` テストの D1 エラー文字列フィクスチャ2件のみで、これはエラー分類の入力データ）。`execution/legacyUnitOfWork.ts` / `d1/unitOfWork.ts` / `d1/repositories/userRepository.ts` は削除済み。identity ユースケース4本は `container.identityGateway` 経由で DO を叩き、D1 の `users` を読まない |
| AC-7 | **達成** | phase 2 = `userDataDurableObject.initializeAccount` が `runInitializingUnitOfWork` の1コールバックで `userSettingsRepository.insert` / `accountStore.initializeCallerBinding` / `recordOperation` を実行（スキーマ適用も同じ `transactionSync` 内）。phase 4 = `recordCredentialLocator` が `credentialLocatorStore.record` と `updateOperation({phase:"done"})` を1コールバックで実行。`registerWithPassword.integration.test.ts:410` / `:435`（TC-registerWithPassword-018）が「片方だけの状態が観測できない」ことを両方向で固定している |
| AC-8 | **達成** | `migrationGate.ts` は初期化分岐を `applyInitialSchema`（**トランザクションを開かない文の並び**）として切り出し、`runMigrationGate` は `allowInitialize` が偽なら**1行も書かずに** `SystemError(NOT_INITIALIZED)`。`UserDataDurableObject` は `allowInitialize: false`、`IdentityDirectoryDurableObject` は `true`。`initialize-account` だけが `runInitializingUnitOfWork` を通り、業務書き込みと同じ `transactionSync` で確定する。移行分岐（`step.apply` + `_meta` 更新 + seed）は従来どおりゲート自身のトランザクション。`migrationGate.integration.test.ts:92`（失敗で0バイト）/ `:109`（成功で同時確定）が固定 |
| AC-9 | **達成** | `SessionCodec` の payload に `epoch` が入り（`hmacSessionCodec.ts:28,44,118`）、`verify` が `sessionEpoch` を返す。`currentUser.ts:69` が `account.sessionEpoch > verified.sessionEpoch` で `null`。**3経路の非区別性**は `currentUser.test.ts:228`（署名不正・世代前進・アカウント不在が同一の `null`）と `:279`（同じリダイレクト）で固定。`NOT_INITIALIZED` だけを畳み、他の `SystemError` は通す（`:258`）。`hmacSessionCodec.ts` の JSDoc も「**Not stateless, and deliberately so**」へ直っており、`ADP-identity-034` の3点固定と一致する。発行側の非対称（世代が取れない = `SystemError(DataIntegrityError)`）も `session.ts:55-60` にある |
| AC-10 | **達成** | 本 PR が足す DO の RPC はすべて `durableObjectBase.ts:186` の `runUnitOfWork`（または初期化専用の `runInitializingUnitOfWork:213`）を通る — `initializeAccount` / `recordCredentialLocator` / `findCredentialLocator` / `readUserSettings` / `readAccountState` / `reserveCredential` / `activateReservation` / `findCredentialForLogin` / `readCanonicalForUser` / `recordAttemptOutcome`。`provider.run` を直接呼んで自前で `setAlarm` する経路は無く、**本番呼び出し元が0件でなくなった** |
| AC-11 | **達成** | `USER_DATA_MIGRATION_PLAN` / `IDENTITY_DIRECTORY_MIGRATION_PLAN` とも `targetVersion: 1` / `steps: [{version:1}]` のまま。`schema.integration.test.ts:160`（「still reports schema version 1 after the tables were added in place」）と `:178` / `:187`（`USER_DATA_TABLES` / `IDENTITY_DIRECTORY_TABLES` の全数と version 1）がテストで固定。`spec/database/index.md` にも「未配備のあいだは初回のバージョンの DDL を拡張する」規則が追記された |
| AC-12 | **達成** | `schema/userData.ts:42` に `caller_token TEXT`（消す経路は本 PR に無い）、`schema/identityDirectory.ts:71-76` に `candidate_user_id` / `reserved_until NOT NULL` / `saga_committed` / `locators` / `coordinator_locator` / `caller_token NOT NULL` が全数残る。`activateReservation` の JSDoc（`ADP-identity-036`）も「確定でもコーディネーター列を消さない」と実装側で宣言している |
| AC-13 | **達成** | 不足行が追加されている — `ADP-identity-030`（HMAC 導出 + bucket 選択）/ `031`（canonical の封緘・開封）/ `032`（keyring）/ `033`(gateway) / `034`（`sessionEpoch` 照合）/ `035`〜`041`（写像行の6段 + 報告）、`DOM-identity-054`（`CredentialMappingReader`）/ `055`（`CredentialAttemptRecorder`）/ `056`（`CredentialCoordinate` / `SealedCanonical`）。`AccountStore` 5メソッドは `ADP-identity-018/019/020/028/029` に、`CredentialLocatorStore.findByCredentialId` は `ADP-identity-022` に落ちている。`#L{n}` 参照は全部健全（TC-getCurrentUser-012→`getCurrentUser.md#L18`、TC-registerWithPassword-018→`registerWithPassword.md#L24`、TC-loginWithPassword-012〜017→`L18`〜`L23` を実ファイルで照合）。新設見出しのアンカー（`#契約を満たす実装の形読みの対` / `#照合結果の報告7つめの書き込み口` / `spec/rotation/index.md#前提本ファイルは再検討しない`）もすべて実在。秘密の帰属は `apps/web/.dev.vars.example` が正本と宣言され、`spec/async/index.md` / `spec/rotation/index.md` / `ADP-mail-consumer-001` / `ADP-rotation-commitments-001` / `ADP-identity-032` がそこを指すよう直っている |

### スコープの確認

`plan.md`「含まれないもの」を越える変更は無い。

- #12 側（`registerOrLoginWithSso` / リセット / `password_reset_tokens` / `reset_request_windows`）— 実装なし。`change_state` / `change_origin` / `pending_verifier` は**列と読み側だけ**で、書き手は無い（`CredentialMappingWriter.beginCredentialChange` / `promoteVerifier` は契約として置かれ呼び出し元0件）
- #44 側 — active 1世代のみ。`rotation_checkpoints` / 移送 RPC / 2世代 lookup の再プローブは無く、限界が `identityGateway.ts:42-46` と `spec/rotation/index.md`「初期状態 — 単一世代」に明記されている
- 退会 saga / #74 / #10 — いずれも実装なし

## Blockers

なし。

## Warnings

なし。

## カバレッジ（一覧132件と1対1）

### スキップ（作業記録）— 30件

`.thread/64/adr.md` / `plan.md` / `progress.md` / `steps.md` / `testing.md` / `review/review-001-{adapter,application,domain,presentation,spec}.md` / `review/review-001.md` / `review/review-002-{adapter,application,domain,presentation,spec}.md` / `review/review-002.md` / `review/review-003-{adapter,application,domain,presentation,spec}.md` / `review/review-003.md` / `review/review-004-{adapter,application,domain,presentation}.md` / `review/review-004.md` / `review/triage-keys.md` / `review/triage.md`
（Phase 7 で削除・整理される作業記録。`plan.md` / `progress.md` / `triage-keys.md` は判定の入力として読んだが、レビュー対象としては申告しない）

### 確認 — 85件

**Presentation（10件）**

- `apps/web/.dev.vars.example`（秘密の帰属表 = AC-13 の正本）
- `apps/web/app/components/settings/CurrentUserPanel/index.tsx`
- `apps/web/app/components/settings/__tests__/currentUserPanel.test.ts`
- `apps/web/app/presentation/currentUser.ts` / `session.ts`
- `apps/web/app/presentation/__tests__/currentUser.test.ts` / `session.test.ts` / `errorResponseMiddleware.test.ts`
- `apps/web/wrangler.production.toml.tpl` / `wrangler.staging.toml.tpl`

**docs（2件）**

- `docs/backend_implementation_example.md` / `docs/test.md`（レガシー UoW の記述撤去・`vitest.config.do.ts` の include 変更・fake 4件の申告が実装と一致）

**Application（26件）**

- `packages/core/src/application/__tests__/fakes.ts` / `fakes/fakeIdentityGateway.ts` / `fakes/fakePasswordHasher.ts`
- `packages/core/src/application/__tests__/helpers.ts`（削除）
- `packages/core/src/application/di/secrets.ts` / `serverCloudflare.ts` / `types.ts` / `__tests__/requestContainerConfig.test.ts`
- `packages/core/src/application/execution/unitOfWork.ts` / `legacyUnitOfWork.ts`（削除）
- `packages/core/src/application/identity/gateway.ts` / `rpc.ts` / `tuning.ts` / `view.ts` / `getCurrentUser.ts` / `loginWithPassword.ts` / `registerWithPassword.ts`
- `packages/core/src/application/identity/__tests__/helpers.ts` / `getCurrentUser.integration.test.ts` / `loginWithPassword.integration.test.ts` / `registerWithPassword.integration.test.ts` / `loginWithPassword.test.ts` / `logout.test.ts` / `tuning.test.ts` / `identity.integration.test.ts`（削除）
- `packages/core/src/application/ports/sessionCodec.ts`

**AC 検証のため確認した Cloudflare / D1 / webcrypto（27件）**

- `adapters/cloudflare/durableObjectBase.ts`（AC-10）/ `migrationGate.ts`（AC-8）/ `userDataDurableObject.ts`（AC-7/8/10）/ `identityDirectoryDurableObject.ts` / `identityGateway.ts`
- `adapters/cloudflare/schema/userData.ts` / `schema/identityDirectory.ts`（AC-11/AC-12）
- `adapters/cloudflare/crypto/locatorDerivation.ts` / `keyring.ts` / `canonicalCipher.ts` と各 `__tests__`3本（AC-3、台帳 `ADP-identity-030`〜`032` との逐条照合）
- `adapters/cloudflare/__tests__/migrationGate.integration.test.ts`（AC-8）/ `schema.integration.test.ts`（AC-11）
- `adapters/cloudflare/stores/accountStore.ts`（5メソッドの全数と読み戻しの有無のみ。SQL 文の詳細は Adapter 観点）
- `adapters/d1/schema.ts` / `pendingBatch.ts` / `repositories/helpers.ts` / `__tests__/helpers.ts` / `__tests__/helpers.integration.test.ts`、削除3件（`d1/unitOfWork.ts` / `d1/repositories/userRepository.ts` / `d1/__tests__/unitOfWork.integration.test.ts` / `d1/__tests__/userRepository.integration.test.ts`）— いずれも AC-6 の確認
- `adapters/webcrypto/hmacSessionCodec.ts` / `__tests__/hmacSessionCodec.test.ts`（AC-9）

**Domain のうち台帳照合のため確認（5件、契約の全数のみ）**

- `domain/identity/ports/accountStore.ts` / `credentialLocatorStore.ts` / `credentialMappingRepository.ts` / `userSettingsRepository.ts` / `userRepository.ts`（削除）
（メソッドの全数と台帳行の対応だけを見た。振る舞いの妥当性は Domain 観点）

**Spec / 設定（15件）**

- `spec/async/index.md` / `spec/database/index.md` / `spec/domains/identity.md` / `spec/domains/index.md` / `spec/inventory/adapter.md` / `spec/inventory/domain.md` / `spec/inventory/test.md` / `spec/inventory/usecase.md` / `spec/rotation/index.md` / `spec/testcases/identity/getCurrentUser.md` / `loginWithPassword.md` / `registerWithPassword.md` / `spec/usecases/identity.md`
- `vitest.config.d1.ts` / `vitest.config.do.ts`

### スキップ（Domain / Adapter の専門レビュアーへ寄せた）— 17件

- Domain: `domain/common/transactionalRepository.ts` / `domain/identity/entity.ts` / `errorCode.ts` / `valueObject.ts` / `__tests__/entity.test.ts` / `__tests__/valueObject.test.ts`（6件）
- Adapter: `adapters/cloudflare/__tests__/helpers.ts` / `doStubs.ts` / `schema/plan.ts` / `unitOfWork.ts` / `stores/credentialLocatorStore.ts` / `stores/credentialMappingStore.ts` / `stores/userSettingsRepository.ts` / `stores/__tests__/accountStore.integration.test.ts` / `stores/__tests__/credentialLocatorStore.integration.test.ts` / `stores/__tests__/credentialMappingStore.integration.test.ts` / `adapters/webcrypto/__tests__/pbkdf2PasswordHasher.test.ts`（11件）

（上記のうち `stores/*.ts` と `ports/*.ts` は、**台帳行との対応とポートメソッドの全数**だけは本レビューでも確認した。SQL 文・CAS 述語・境界条件の妥当性は Adapter / Domain 観点の担当である）

**合計: 30（作業記録）+ 85（確認）+ 17（他観点へ）= 132**

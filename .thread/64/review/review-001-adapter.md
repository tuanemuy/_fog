# Adapter Review #001

**Date:** 2026-08-23
**Round:** 1回目

---

## Summary

- Blockers: 1
- Warnings: 8
- Verdict: **BLOCKED**

---

### Adapter / Infrastructure

#### Blockers

- **[B-001]** `initializeAccount` の再送収束が `operations` の payload digest ガードを迂回し、コード中のコメントが持たない保証を主張している
  - 場所: `packages/core/src/adapters/cloudflare/userDataDurableObject.ts:94-101`（`isInitialized` 分岐 + `holdsOperation`）、`packages/core/src/adapters/cloudflare/userDataDurableObject.ts:196`（`holdsOperation` の実装）、`packages/core/src/adapters/cloudflare/userDataDurableObject.ts:111`（当該コメント）
  - 理由:
    - 初期化済み DO への `initializeAccount` は `holdsOperation(operationId)` の**存在確認だけ**で成功を返し、`ctx.recordOperation(...)` に到達しない。`recordOperation`（`stores/operationsStore.ts:30-45`）だけが `payload_digest` を突き合わせて `ConflictError("OPERATION_PAYLOAD_MISMATCH")` を投げるので、**digest 比較が起きる経路が1つも無い**。書かれた digest は初回に記録されるだけで、二度と読まれない。
    - 同じファイルのコメントは `payload` フィールドに対して「**the digest is what makes a re-send with different material a conflict**」と書いている。実際には、その conflict が起こりうる唯一の状況（同じ `operationId` の再送）でこの分岐が短絡する。CLAUDE.md の「Any guarantee written in `CLAUDE.md` or `docs/` needs either a test or a type that fails when it breaks, or its limit stated alongside it」の趣旨に反し、限界の記載も無い。
    - `spec/inventory/adapter.md` の `ADP-operations-001` は `payload_digest` を「**違う payload の再送は `ConflictError`**」と定義している。`operations` に signup 行を書く唯一の入口がこの規則を通らない。
    - 実害の形: 同じ `operationId` で `credentialId` / `locators` を差し替えた再送が黙って成功すると、`operations.payload_digest` と `target_locators` は**最初の材料**を指したまま、DO は**後の材料**の locator を持つ状態になる。`spec/database/index.md` は `target_locators` を「後始末が読む唯一の材料 / 二重発行の冪等性の材料」と定めているので、#74 の `abandon-account` / `cancel-reservation` は存在しない座標を回収しに行き、生きている座標を残す。今スライスに再送する呼び出し元が無いのは事実だが、**再送収束はこのエントリが持つと ADR-011 が明示した機能**であり、動いていないまま置かれている。
  - 提案: `holdsOperation` を「`operationId` が在り、かつ `canonicalPayloadDigest({ userId, credentialId })` が一致する」に強め、一致しないときは `ConflictError("OPERATION_PAYLOAD_MISMATCH")` を返す（`payloadDigest.ts` は既にある）。あるいは初期化済み分岐でも `runUnitOfWork` に入って `recordOperation` を呼び、行が無い場合だけ `ACCOUNT_ALREADY_INITIALIZED` へ倒す。どちらにせよ**「別材料の再送は成功しない」ことをテストで固定する**（`registerWithPassword.integration.test.ts` の「takes a re-send of the same procedure as success」の隣に、`credentialId` を差し替えた再送のケースを1本足す）。修正しない選択を採るなら、コメントの主張を撤回し、ADR-011 の収束規則に「digest は再送では照合されない」という限界を明記すること。

#### Warnings

- **[W-001]** `usableForLogin` が2つの書き込み操作で読まれない死んだ引数になっており、ポートの JSDoc がそれと矛盾する効果を宣言している
  - 場所: `packages/core/src/domain/identity/ports/credentialMappingRepository.ts`（`ReserveCredentialParams.usableForLogin` / `ActivateReservationParams.usableForLogin` と `activateReservation` の JSDoc）、`packages/core/src/adapters/cloudflare/stores/credentialMappingStore.ts`（`reserveCredential` / `activateReservation` の実装）
  - 理由: `activateReservation` の JSDoc は「Promotes a reservation to a settled mapping and **fixes `usableForLogin`**」と書くが、実装の `UPDATE` は `status` / `user_id` / `updated_at` しか書かない。ADR-012 の判断（列を持たず `kind='sso' OR password_verifier IS NOT NULL` から導出する）どおりなので実装が正しく、**JSDoc が偽**である。加えて両 params の `usableForLogin` は**どの実装も読まない**ので、呼び出し元が `record` へ渡す値と食い違っても型でもテストでも捕まらない — ADR-012 が「限界」として認めているのはこの点そのものだが、引数が残っていること自体が「ここで効く」という誤読を招く。
  - 提案: `activateReservation` の JSDoc から `usableForLogin` の記述を落とし、`ReserveCredentialParams` / `ActivateReservationParams` から `usableForLogin` を**削除する**（値の権威は `passwordVerifier` の有無と `kind` なので、引数として運ぶ必要が無い）。RPC 側（`application/identity/rpc.ts` の `ReserveCredentialInput` / `ActivateReservationInput`）も同時に落とす。残す判断なら、両 params のフィールドに「この表には書かれない。逆引き側へ運ぶ値であり、写像側の権威は `password_verifier` である」と1文を付ける。

- **[W-002]** `IDENTITY_MAIL_ENCRYPTION_KEY` が wrangler テンプレートの初回デプロイ手順に入っていない
  - 場所: `apps/web/wrangler.staging.toml.tpl:13-16` / `apps/web/wrangler.production.toml.tpl:13-16`
  - 理由: `.dev.vars.example` は `wrangler secret put IDENTITY_MAIL_ENCRYPTION_KEY --config wrangler.state.staging.toml` を新たに宣言したが、実際に運用者が読む「=== Before first deploy ===」の番号付き手順（1〜6の閉じた列挙）には追加されていない。この秘密が state Worker に無いと `requireEmailEncryptionKeyring` が最初の `reserveCredential` で throw し、**登録が丸ごと成立しない**。`PROVIDER_IDEMPOTENCY_KEY` は同じ手順に載っているので、非対称でもある。
  - 提案: 両 `.tpl` の手順3に `wrangler secret put IDENTITY_MAIL_ENCRYPTION_KEY --config wrangler.state.{stage}.toml` を1行足す。

- **[W-003]** 本番コードから参照されなくなった D1 バインディングが `ServerEnv` と wrangler に残っている
  - 場所: `packages/core/src/application/di/serverCloudflare.ts:86`（`DB: D1Database`）、`apps/web/wrangler.toml:44` / `wrangler.staging.toml.tpl:46` / `wrangler.production.toml.tpl:46` の `[[d1_databases]]`
  - 理由: `createRequestContainer` が `getDatabase(config.binding)` を落としたので、`env.DB` を読む本番経路は0件になった。残る D1 の利用者は vitest の D1 プール（`env.DB` は Miniflare が供給する）だけで、wrangler のバインディングとは別経路である。`docs/backend_implementation_example.md` は「What remains of the D1 adapter is the driver-error classification and the schema its integration tests pin」と書いたが、**request Worker のバインディングを残す理由はどこにも書かれていない**。
  - 提案: 意図的に残すなら `ServerEnv.DB` に1文で理由（例: `mapDbError` の統合テストが同じスキーマを固定するため / 将来の用途）を付けるか、`spec/` 側で追跡先を持つ。残す理由が無いなら `ServerEnv.DB` と `[[d1_databases]]` を落とす（`vitest.config.d1.ts` は独立して動く）。

- **[W-004]** 削除したファイルを「参照実装」として名指しするコメントが残っている
  - 場所: `packages/core/src/adapters/d1/repositories/helpers.ts:105`
  - 理由: 「each repository owes a corrupt-row conformance test; `userRepository.integration.test.ts` is the reference.」と書いてあるが、そのテストは本 PR で削除され、`adapters/d1/repositories/` に残るのは `helpers.ts` 1本だけで**リポジトリが0個**になった。指し先の無い規範が残る。
  - 提案: 新しい参照先（`adapters/cloudflare/stores/__tests__/credentialLocatorStore.integration.test.ts` か `loginWithPassword.integration.test.ts` の TC-010）へ差し替えるか、D1 リポジトリが無くなったことに合わせて文ごと書き直す。

- **[W-005]** 新設の DO ストア群にドライバ固有の制約違反を共有エラー契約へ翻訳する層が無い
  - 場所: `packages/core/src/adapters/cloudflare/stores/credentialMappingStore.ts`, `.../credentialLocatorStore.ts`
  - 理由: CLAUDE.md の「adapter → application: adapters catch driver-specific errors and translate them into the shared error contracts」に対して、D1 側には `mapDbError`（`SQLITE_CONSTRAINT_*` → `ConflictError`）があるのに、CF 側には相当物が無い。`cm_credential_id_uq` / `cl_hmac_uq` に当たった生の SQLite エラーは `serializeRpcError` の残余（`SystemError(UnclassifiedError)`）へ落ちる。**契約の外へ出はしない**ので今すぐ壊れはせず、本スライスにこの2索引を踏む経路も無い（`credential_id` は UUIDv7、`(kind,hmac,generation)` は1クレデンシャル1行）。ただし #12 が SSO と同一アドレスの複数クレデンシャルを入れると到達しうる。
  - 提案: 「この DO アダプター群は一意制約違反を分類しない。到達経路が無いことが根拠である」を `stores/` のどこか1箇所（例: `rowRunner.ts` か `credentialMappingStore.ts` の冒頭 JSDoc）に限界として書くか、`mapDbError` 相当を用意して `reserveCredential` / `record` の周りに掛ける。

- **[W-006]** 呼び出し元束縛値の幅が2つの独立した定数の一致に依存しており、下限ちょうどに乗っている
  - 場所: `packages/core/src/adapters/cloudflare/identityGateway.ts:22`（`CALLER_TOKEN_BYTES = 16` → 32 hex）と `packages/core/src/adapters/cloudflare/stores/credentialMappingStore.ts:34`（`CALLER_TOKEN_MIN_LENGTH = 32`）
  - 理由: 採番側と照合側が別モジュールの別定数で、**ちょうど等しい**。片方を1バイト下げると `reserveCredential` が全件 `SystemError(ConfigurationError)` になり、登録が丸ごと落ちる。統合テストが実経路を通るので回帰はいずれ赤くなるが、「なぜ 16 なのか」を型でも定数の共有でも縛っていない。
  - 提案: `CALLER_TOKEN_MIN_LENGTH` を採番側が import して `CALLER_TOKEN_BYTES * 2 >= CALLER_TOKEN_MIN_LENGTH` を型か構築時チェックで固定する（`createIdentityTuning` が予約 TTL の不等式を検査しているのと同じ形）。

- **[W-007]** `bucketIndexOf` は bucketCount が2の冪でないときに剰余バイアスを持つ
  - 場所: `packages/core/src/adapters/cloudflare/crypto/locatorDerivation.ts:58`
  - 理由: `parseInt(hmac.slice(0,8),16) % bucketCount` は 2^32 が bucketCount で割り切れないと先頭の bucket に寄る。`INITIAL_DIRECTORY_BUCKET_COUNT = 16` は2の冪なので**今は完全一様**だが、テスト（`locatorDerivation.test.ts` の「keeps the bucket inside the generation's own count」）は `bucketCount = 7` で回しており、「2の冪でない値も想定内」に見える。bucket 数は世代の属性なので #44 が別の値を選びうる。
  - 提案: `bucketIndexOf` の JSDoc に「`bucketCount` は2の冪であること（そうでなければ先頭 bucket に寄る）」を1文で書くか、`createMappingKeyring` の `bucketCount` 検査に2の冪の条件を足す。

- **[W-008]** `startSession` の「アカウントが無い」分岐は到達できない
  - 場所: `apps/web/app/presentation/session.ts:55-59`
  - 理由: `readAccountState` は未初期化 DO に対して migration ゲートが先に `SystemError(NOT_INITIALIZED)` を投げるので `null` を返さない。初期化済みで `account` が0行の状態は `insert` がスキーマと同一トランザクションで書くため作れない。結果として `SystemErrorCode.DataIntegrityError` の枝は死んでいる。`getCurrentUser` 側は ADR-016 でこの帰結を明記しているのに、こちらは何も書かれていない。
  - 提案: JSDoc に「実経路ではゲートが先に倒れるので、この枝は将来 `account` を消せるようになったときのためのものである」と限界を1文で足すか、枝を落として `readAccountState` の非 null 性を型で受ける。

#### 確認して問題が無かった点（本レビューの主要論点）

- **AES-256-GCM**: nonce は書き込みごとに `crypto.getRandomValues(12)` で再生成され、`encryption_nonce` という**独立列** (`NOT NULL`) に入り、暗号文へ連結されていない（`canonicalCipher.ts:56-76`、`schema/identityDirectory.ts`、`canonicalCipher.test.ts` の "draws a new nonce ... on every write" が `nonce` の相異と `ciphertext` に nonce を含まないことの両方を assert）。再送収束の `DO UPDATE` も3列すべてを書き直すので「行ごとに新鮮」ではなく「書き込みごとに新鮮」が成立している。
- **AAD**: `kind` + `credentialId` + `encryptionGeneration`。`hmac` を含めない判断（写像鍵の移送で HMAC が動くため）が JSDoc に理由付きで書かれ、他行・他 kind へ移した暗号文が読めないことがテストで固定されている。
- **鍵の帰属**: 写像鍵は `di/secrets.ts` → `createRequestContainer` → `createIdentityGateway`（request Worker のみ）、メール暗号鍵は `StateWorkerEnv.IDENTITY_MAIL_ENCRYPTION_KEY` → `IdentityDirectoryDurableObject.encryptionKeyring()`（state Worker のみ）。**取り違えは無い**。`ServerEnv` に暗号鍵は現れず、`StateWorkerEnv` に写像鍵は現れない。
- **`transactionSync` と暗号の境界**: `sealCanonical` は `reserveCredential` の RPC 入口で `runUnitOfWork` の**前**、`openCanonical` は `readCanonicalForUser` が行を読んで閉じた**後**。`deriveLocator` は request Worker 側。`crypto.subtle` が UoW コールバック内から呼ばれる経路は0件で、UoW コンテキストにも非同期ポートは載っていない。
- **HMAC 導出の決定性と全長**: `LOCATOR_HMAC_HEX_LENGTH = 64`、切り詰め無し、同じ canonical + 同じ世代で同値、鍵が違えば別値 — いずれもテストで固定。bucket は「先頭4バイト big-endian mod bucketCount」で再ハッシュせず、`bucketIndexOf("00000010",16)===0` / `("0000001f",16)===15` という規則そのもののピン留めがある。
- **`targetVersion` を上げず v1 を拡張した判断**: `readSchemaVersion()` が 1 のままであることと `USER_DATA_TABLES` / `IDENTITY_DIRECTORY_TABLES` が新表を含むことが、両クラス分 `schema.integration.test.ts` で固定されている（AC-11 充足）。列数（8 / 4 / 11 / 25）も DDL と一致し、100列・100 bind parameter の上限に余裕がある（最大バインドは `reserveCredential` の20）。
- **索引**: `cl_hmac_uq (kind,hmac,generation)`、`cm_credential_id_uq`、`cm_user_idx`、`cm_reservation_idx (status, reserved_until) WHERE saga_committed IS NULL` が宣言され、すべての読みクエリ（`WHERE kind=? AND hmac=?` は PK、`WHERE credential_id=?` は uq、`WHERE credential_id=? ORDER BY generation DESC` は PK 前方一致）が索引で解決できる。`jobs` / `outbox_events` の再アーム索引には手を入れていない。
- **OCC**: `version` を条件に含む conditional UPDATE は `user_settings` の1本だけで、単一行表なので `id` 述語が無く、`updateMatchedRow` で matched-row count を読み戻し、不一致は `ConflictError("OPTIMISTIC_LOCK_FAILURE")`（メッセージに userId も expectedVersion も入れていない）。`credential_mappings` は `version` 列を持たず、書きはすべて `operation_id` / `status` / `caller_token` / `credential_id` の CAS で、**`version` と CAS の二重権威は生じていない**。`account.version` は列だけ残して書き手0件で、統合テストが `advanceSessionEpoch` / `advanceResetVersion` / `beginDeletion` のいずれでも `version` が動かないことを assert している。
- **migration ゲート**: 初期化分岐が `applyInitialSchema` として切り出され、User Data DO は `allowInitialize:false` のまま。`initializeAccount` だけが `runInitializingUnitOfWork` を通ってスキーマと業務書き込みを1つの `transactionSync` に入れる。`migrationGate.integration.test.ts` が (i) 他4エントリが未初期化 DO に対して `NOT_INITIALIZED` を返しかつ `sqlite_master` のテーブル数が0のまま、(ii) 本体が落ちると0バイトへ戻る、(iii) 成功時は7表 + `_meta` が同時に確定する、を固定している。`deleteAlarm()` は呼んでいない。
- **エラー翻訳と DO 境界**: すべての RPC が `this.envelope(...)` を通り、値エンベロープで返る。`callDurableObject` が stub 呼び出し自体の失敗を `SystemError(DatabaseError)` へ、エンベロープ内を `rebuildRpcError` へ振り分けており、**throw で境界を越える経路は無い**。新規コードに `instanceof` によるエラー判定は0件。broad な `try/catch` は行の再水和翻訳4箇所と AES-GCM の復号1箇所だけで、いずれもアダプター境界。
- **テナント分離**: `userDataStub` が空文字と `dir:g\d+:b\d+` 形の名前を `SystemError(ConfigurationError)` で弾き、`idFromName` 以外の経路が無い。`readCanonicalForUser` は `record.mapping.userId !== owner` で束縛し、他人のクレデンシャル ID を名指ししても `null`（テストあり）。一括復号のエントリが存在しないことを `Object.getOwnPropertyNames` の走査で構造的に固定している。
- **秘密の扱い**: 新規アダプターに logger 呼び出しは0件。エラーメッセージは canonical / HMAC / mapping / 鍵のいずれも名指ししない（`credentialMappingStore.ts` / `credentialLocatorStore.ts` の `integrity(...)` はすべて定型文）。`requireText(input.canonical, "canonical")` も値を含まない。`keyring.ts` の検証エラーは変数名だけを言う。
- **タイミング等化**: `loginWithPassword` の3経路（未登録・検証材料なし・実材料）がそれぞれ**ちょうど1回**の `verify` を払うことを、合計ではなく経路ごとに数えるテストで固定している。ダミー材料が実ハッシャーの形式（`pbkdf2-sha512$<iterations>$`）であることまで検証している。「誤パスワードだけ報告の1往復ぶん遅い」残差は JSDoc に条件付きで明記。

#### スコープ

plan.md の「含まれないもの」を越えた変更は見つからなかった。`credential_mappings` の `kind='sso'` 列と CHECK 制約、`change_state` / `change_origin` / `pending_verifier` は列だけ置いて書き手を持たず、読み側（ログインのダミー材料倒し）だけが実装されている — これは plan.md がスコープ内と明記した形と一致する。`saga_committed` の書き手0件、`beginDeletion` の呼び出し元0件、`password_reset_tokens` の副作用が no-op であることは、いずれも JSDoc に限界として明記されている。

#### カバレッジ

- 確認: `.thread/64/adr.md`, `.thread/64/plan.md`, `apps/web/.dev.vars.example`, `apps/web/app/presentation/__tests__/currentUser.test.ts`, `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts`, `apps/web/app/presentation/__tests__/session.test.ts`, `apps/web/app/presentation/currentUser.ts`, `apps/web/app/presentation/session.ts`, `docs/backend_implementation_example.md`, `docs/test.md`, `packages/core/src/adapters/cloudflare/__tests__/helpers.ts`, `packages/core/src/adapters/cloudflare/__tests__/migrationGate.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts`, `packages/core/src/adapters/cloudflare/crypto/__tests__/canonicalCipher.test.ts`, `packages/core/src/adapters/cloudflare/crypto/__tests__/locatorDerivation.test.ts`, `packages/core/src/adapters/cloudflare/crypto/canonicalCipher.ts`, `packages/core/src/adapters/cloudflare/crypto/keyring.ts`, `packages/core/src/adapters/cloudflare/crypto/locatorDerivation.ts`, `packages/core/src/adapters/cloudflare/doStubs.ts`, `packages/core/src/adapters/cloudflare/durableObjectBase.ts`, `packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts`, `packages/core/src/adapters/cloudflare/identityGateway.ts`, `packages/core/src/adapters/cloudflare/migrationGate.ts`, `packages/core/src/adapters/cloudflare/schema/identityDirectory.ts`, `packages/core/src/adapters/cloudflare/schema/plan.ts`, `packages/core/src/adapters/cloudflare/schema/userData.ts`, `packages/core/src/adapters/cloudflare/stores/__tests__/accountStore.integration.test.ts`, `packages/core/src/adapters/cloudflare/stores/__tests__/credentialLocatorStore.integration.test.ts`, `packages/core/src/adapters/cloudflare/stores/accountStore.ts`, `packages/core/src/adapters/cloudflare/stores/credentialLocatorStore.ts`, `packages/core/src/adapters/cloudflare/stores/credentialMappingStore.ts`, `packages/core/src/adapters/cloudflare/stores/userSettingsRepository.ts`, `packages/core/src/adapters/cloudflare/unitOfWork.ts`, `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`, `packages/core/src/adapters/d1/__tests__/helpers.integration.test.ts`, `packages/core/src/adapters/d1/__tests__/helpers.ts`, `packages/core/src/adapters/d1/__tests__/unitOfWork.integration.test.ts`, `packages/core/src/adapters/d1/__tests__/userRepository.integration.test.ts`, `packages/core/src/adapters/d1/repositories/userRepository.ts`, `packages/core/src/adapters/d1/unitOfWork.ts`, `packages/core/src/adapters/webcrypto/__tests__/hmacSessionCodec.test.ts`, `packages/core/src/adapters/webcrypto/hmacSessionCodec.ts`, `packages/core/src/application/__tests__/fakes.ts`, `packages/core/src/application/__tests__/fakes/fakeIdentityGateway.ts`, `packages/core/src/application/__tests__/helpers.ts`, `packages/core/src/application/di/__tests__/requestContainerConfig.test.ts`, `packages/core/src/application/di/secrets.ts`, `packages/core/src/application/di/serverCloudflare.ts`, `packages/core/src/application/di/types.ts`, `packages/core/src/application/execution/legacyUnitOfWork.ts`, `packages/core/src/application/execution/unitOfWork.ts`, `packages/core/src/application/identity/__tests__/getCurrentUser.integration.test.ts`, `packages/core/src/application/identity/__tests__/helpers.ts`, `packages/core/src/application/identity/__tests__/identity.integration.test.ts`, `packages/core/src/application/identity/__tests__/loginWithPassword.integration.test.ts`, `packages/core/src/application/identity/__tests__/registerWithPassword.integration.test.ts`, `packages/core/src/application/identity/gateway.ts`, `packages/core/src/application/identity/getCurrentUser.ts`, `packages/core/src/application/identity/loginWithPassword.ts`, `packages/core/src/application/identity/registerWithPassword.ts`, `packages/core/src/application/identity/rpc.ts`, `packages/core/src/application/identity/tuning.ts`, `packages/core/src/application/identity/view.ts`, `packages/core/src/application/ports/sessionCodec.ts`, `packages/core/src/domain/identity/errorCode.ts`, `packages/core/src/domain/identity/ports/accountStore.ts`, `packages/core/src/domain/identity/ports/credentialLocatorStore.ts`, `packages/core/src/domain/identity/ports/credentialMappingRepository.ts`, `packages/core/src/domain/identity/ports/userRepository.ts`, `packages/core/src/domain/identity/ports/userSettingsRepository.ts`, `packages/core/src/domain/identity/valueObject.ts`, `spec/database/index.md`, `spec/domains/identity.md`, `spec/domains/index.md`, `spec/inventory/adapter.md`, `spec/rotation/index.md`, `vitest.config.d1.ts`, `vitest.config.do.ts` — 計79件
- スキップ: `.thread/64/progress.md`, `.thread/64/steps.md`, `.thread/64/testing.md` — 進行管理・手動テスト手順であり、アダプターの契約を決めない
- スキップ: `apps/web/app/components/settings/CurrentUserPanel/index.tsx` — 表示だけの変更で、フロントエンド観点の担当
- スキップ: `packages/core/src/application/identity/__tests__/loginWithPassword.test.ts`, `packages/core/src/application/identity/__tests__/logout.test.ts` — ユースケース層の単体テストで、アダプター境界を通らない（ユースケース観点の担当）
- スキップ: `packages/core/src/domain/identity/__tests__/entity.test.ts`, `packages/core/src/domain/identity/entity.ts` — `User` 集約の作り替えで、ストレージ表現に触れない（ドメイン観点の担当）
- スキップ: `spec/inventory/domain.md`, `spec/inventory/test.md`, `spec/inventory/usecase.md`, `spec/testcases/identity/getCurrentUser.md`, `spec/testcases/identity/registerWithPassword.md`, `spec/usecases/identity.md` — ドメイン / ユースケース / テストの台帳であり、アダプター側の台帳 `spec/inventory/adapter.md` のみ確認した — 計12件

（確認79 + スキップ12 = 91件、変更ファイル一覧と一致）

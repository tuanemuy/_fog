# Adapter Review #005

**Round:** 5回目
**PR:** #78 / base: main
**契約:** `.thread/64/plan.md`
**観点:** Adapter / Infrastructure
**方式:** ゼロベース（累積差分の全量 132 件を新規に読む）

## Summary

**Blockers: 0 / Warnings: 0 — 指摘なし。**

前ラウンドで入った2つの変更を最重点で検証した。

**(1) `credential_locators.record` の「全行を揃える UPDATE」**（`credentialLocatorStore.ts:171-179`）は健全である。

- **同一トランザクション内である** — `record` は UoW コンテキストの `credentialLocatorStore` 経由でしか呼ばれず、`DurableObjectUnitOfWorkProvider.run` の `transactionSync` の内側で `sql.exec` を2文連続で発行する。あいだに `await` は無く、非同期ポートは1つも介在しない。
- **索引で解決できる** — 述語は `credential_id = ? AND credential_version < ?`。`credential_locators` の PK は `(credential_id, generation)`（`schema/userData.ts:95`）で、`credential_id` はその前方一致であるから seek になる。`max(credential_version)` を取る先行 SELECT も同じ前方一致である。バインドは4個、文は 100 KB を遥かに下回る。
- **単調性を壊さない** — 書く値は `credentialVersion = max(引数, 全行の既存最大値)` であり、UPDATE はその値**未満**の行だけを引き上げる。定義上 `credentialVersion` を超える行は存在し得ないので、この文が値を下げる経路は無い。直前の upsert 行は既に同値なので二重書きにもならない。
- **OCC / CAS を壊さない** — `credential_locators` は OCC `version` 列を持たない非集約ストアであり（`spec/database/index.md` L914）、この文が条件にする列は他のどの CAS 述語とも重ならない。`advanceCredentialVersion` は依然として1文＋`RETURNING` で、全行が揃っている前提が**この UPDATE によって初めて成立する** — `spec/inventory/adapter.md` `ADP-identity-022` が主張する「全世代は `record` の単調非減少により `credential_version` が一致する」が、これで実装側の事実になった。
- **テストが振る舞いを固定している** — `credentialLocatorStore.integration.test.ts:85 / 102 / 133 / 162` が「他行の最大値を採る」「新規行の作成にも掛かる」「引数が最大値を超えるとき他世代を引き上げる」「既存行に対して no-op にならない」の4つを、行の実値で検証している。L133 のケースは引き上げ後に `advanceCredentialVersion` → `findByCredentialId` まで通し、揃っていることを間接的にも押さえている。

**(2) `reserveCredential` の収束側テスト**（`credentialMappingStore.integration.test.ts:480-517`）も、確認すべき2点をどちらも突いている — 収束時に3つの暗号列（`encrypted_canonical` / `encryption_generation` / `encryption_nonce`）が置き換わること、および `status` が `DO UPDATE SET` に含まれないため activate 済みの行が `reserved` へ差し戻らないこと。後者は「SET に列が増えたら落ちる」形になっており、型でも lint でも守れない性質をテストが担っている。

新しい穴が開いていないかを、以下の切り口で個別に確認した。いずれも問題無し。

- **暗号の正しさ** — nonce は `sealCanonical` が書き込みごとに `crypto.getRandomValues(12)` で引き直し、独立列 `encryption_nonce`（NOT NULL）に入り、ciphertext に連結されない。AAD は `kind \0 credentialId \0 encryptionGeneration` で、`hmac` を**含めない**理由（移送で3列を verbatim 移すため）が JSDoc に明示され、他行への付け替えを拒むことが `canonicalCipher.test.ts:53-60` で検証されている。鍵素材は秘密の SHA-256 で 32 バイトに詰めるが、エントロピーの下限は `MIN_KEYRING_SECRET_LENGTH = 32` が担保しており「length fix であって stretch ではない」と明記されている。
- **HMAC 導出と bucket 番号** — 全長 64 hex を切り詰めず、bucket は先頭4バイトの `mod bucketCount`。`bucketCount` は2の冪であることが `createMappingKeyring` で強制され（`keyring.ts:132`）、`keyring.test.ts:33-107` が非2冪を全て拒否することと偏りの根拠まで固定している。
- **鍵の帰属** — `DIRECTORY_ROUTING_SECRET` は request Worker のみ（`di/secrets.ts` の `requireDirectoryRoutingKeyring`）、`IDENTITY_MAIL_ENCRYPTION_KEY` と `PROVIDER_IDEMPOTENCY_KEY` は state Worker のみ（`durableObjectBase.ts` の `StateWorkerEnv`、`identityDirectoryDurableObject.ts` の `encryptionKeyring()`）。`.dev.vars.example` の帰属表と wrangler テンプレートの `secret put --config` 行が両者を突き合わせており、ローカルでは分離が成立しないことまで限界として1文で書かれている。`requestContainerConfig.test.ts` が `container.config` に routing secret が載らないことを検証している。
- **`transactionSync` の中の `crypto.subtle`** — 該当箇所は3つ（`deriveLocator` / `sealCanonical`・`openCanonical` / `deriveProviderIdempotencyKey`）で、すべて `runUnitOfWork` の呼び出し**前後**にある。`reserveCredential` は seal → `runUnitOfWork`、`readCanonicalForUser` は `runUnitOfWork` → open の二相。UoW コンテキストの型（`application/execution/unitOfWork.ts`）にも `Promise` を返すポートは1つも載っていない。
- **スキーマ** — `credential_mappings` 25列 / `credential_locators` 11列 / `account` 8列 / `user_settings` 4列、いずれも 100 列上限に対して余裕がある。索引は `schema.integration.test.ts` が名前の全列挙で固定され、列数も数値で固定されている。`targetVersion` は 1 のままで、`readSchemaVersion()` が 1 を返すことと `USER_DATA_TABLES` / `IDENTITY_DIRECTORY_TABLES` が実テーブルと一致することが同ファイルで押さえられている（AC-11 充足）。
- **OCC / CAS** — `user_settings.save` だけが `WHERE version = ?` の OCC で、matched-row を読み戻して `ConflictError("OPTIMISTIC_LOCK_FAILURE")`。`account` は `version` を読まず進めず、`beginDeletion` のみ `status` を条件にする（`ADP-account-001` どおり）。`credential_mappings` の6書き手はすべて `operation_id` / `change_state` / `caller_token` / `credential_id` の CAS で、読み戻すのは4つ、読み戻さない2つ（2つの DELETE）は「束縛そのものが述語だから他人の行の存在を漏らさない」という理由が明記され、`accountStore.integration.test.ts` / `credentialMappingStore.integration.test.ts` が 0 行 / 1 行の両側を検証している。`recordAttemptOutcome` の観測値 CAS は `CASE WHEN failed_attempts = ?` を1文で評価し、`max(coalesce(...), coalesce(...))` が NULL の4通りすべてで単調に振る舞う。
- **migration ゲート** — 初期化分岐は `allowInitialize` で User Data DO 側を閉じ、開ける唯一の経路は `runInitializingUnitOfWork`（`initializeAccount` のみが呼ぶ）。`migrationGate.integration.test.ts` が「`initializeAccount` 以外の4エントリが未初期化 DO に1テーブルも作らず `NOT_INITIALIZED` で戻る」ことと「本体が落ちれば0バイトへ戻る／成功すれば7テーブル＋account 行＋`_meta` が同時に立つ」ことを検証している（AC-8 充足）。fail-closed 経路は `deleteAlarm()` を呼ばず固定間隔で張り直す形が `durableObjectBase.ts:396-413` に残っている。
- **`payload_digest`** — 材料は `{userId, credentialId, locators}` のみ。`callerToken` は「列が canonical をハッシュせず平文で持つので、秘密を入れると平文永続化になる」という理由つきで**意図的に外れて**おり、その帰結（両側の収束条件が揃わないこと）も #74 送りとして1文で宣言されている。列に載る `mapping` の HMAC は `credential_locators.hmac` と同じ材料であり、新規の露出を作っていない。
- **エラー翻訳** — DO 側は `envelope` で `toSerialized()` に落とし、`serializeRpcError` が非 `CodedError` を `UNCLASSIFIED_ERROR` + `failureLabel`（投げた値の `message` を採らない）へ。stub 呼び出し自体の失敗は `callDurableObject` が `DatabaseError` へ別途翻訳する。両者が別コードであることも維持されている。
- **テナント分離** — `userDataStub` は空文字と `dir:g\d+:b\d+` 形を拒み、`selectDurableObjectStub` は形から名前空間を決める。`idFromName` 以外の stub 取得は無い。`readCanonicalForUser` は `record.mapping.userId !== owner` で自己参照に閉じ、一括復号の入口が存在しない（AC-5 充足）。
- **秘密の扱い** — 例外メッセージに canonical / HMAC / mapping / 鍵 / verifier を載せない方針が各所で守られている（`credentialLocatorStore.ts:29-31`, `credentialMappingStore.ts:140-141`, `identityGateway.ts:74-75`, `keyring.test.ts:140-153`）。`listQuarantinedEvents` は `owner_token` / `aggregate_id` / `payload` を返さないまま。
- **`instanceof` によるエラー判定** — 追加分に無し。残る `instanceof` は `Error`（`rowRunner.ts` / `d1/repositories/helpers.ts` / `loginWithPassword.ts` の cause 射影 / `errorResponse.ts`）と、ban list 対象外の負の対照テストのみ。
- **スコープ逸脱** — 「含まれないもの」に挙がった #12 / #44 / 退会 saga / `changePassword` の書き手は、いずれも列と CHECK と契約だけが置かれ、実際の書き手は0件のまま。`saga_committed` に書き手を作らなかった判断も限界として明記されている。D1 は `ServerEnv.DB` と `_occ_guard` 分類テストだけが残り、その残置理由が1文で書かれている（triage-keys の wont-fix と整合）。
- **残す必要のない記述** — コード・コメント中に指摘への弁明・修正の経緯・ラウンド番号の類は見つからなかった。

## Blockers

なし。

## Warnings

なし。

## カバレッジ（一覧 132 件と 1 対 1）

### 確認（58 件）

| # | パス |
|---|---|
| 1 | `apps/web/.dev.vars.example` |
| 2 | `apps/web/wrangler.production.toml.tpl` |
| 3 | `apps/web/wrangler.staging.toml.tpl` |
| 4 | `apps/web/app/presentation/currentUser.ts` |
| 5 | `apps/web/app/presentation/session.ts` |
| 6 | `packages/core/src/adapters/cloudflare/__tests__/helpers.ts` |
| 7 | `packages/core/src/adapters/cloudflare/__tests__/migrationGate.integration.test.ts` |
| 8 | `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts` |
| 9 | `packages/core/src/adapters/cloudflare/crypto/__tests__/canonicalCipher.test.ts` |
| 10 | `packages/core/src/adapters/cloudflare/crypto/__tests__/keyring.test.ts` |
| 11 | `packages/core/src/adapters/cloudflare/crypto/__tests__/locatorDerivation.test.ts` |
| 12 | `packages/core/src/adapters/cloudflare/crypto/canonicalCipher.ts` |
| 13 | `packages/core/src/adapters/cloudflare/crypto/keyring.ts` |
| 14 | `packages/core/src/adapters/cloudflare/crypto/locatorDerivation.ts` |
| 15 | `packages/core/src/adapters/cloudflare/doStubs.ts` |
| 16 | `packages/core/src/adapters/cloudflare/durableObjectBase.ts` |
| 17 | `packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts` |
| 18 | `packages/core/src/adapters/cloudflare/identityGateway.ts` |
| 19 | `packages/core/src/adapters/cloudflare/migrationGate.ts` |
| 20 | `packages/core/src/adapters/cloudflare/schema/identityDirectory.ts` |
| 21 | `packages/core/src/adapters/cloudflare/schema/plan.ts` |
| 22 | `packages/core/src/adapters/cloudflare/schema/userData.ts` |
| 23 | `packages/core/src/adapters/cloudflare/stores/__tests__/accountStore.integration.test.ts` |
| 24 | `packages/core/src/adapters/cloudflare/stores/__tests__/credentialLocatorStore.integration.test.ts` |
| 25 | `packages/core/src/adapters/cloudflare/stores/__tests__/credentialMappingStore.integration.test.ts` |
| 26 | `packages/core/src/adapters/cloudflare/stores/accountStore.ts` |
| 27 | `packages/core/src/adapters/cloudflare/stores/credentialLocatorStore.ts` |
| 28 | `packages/core/src/adapters/cloudflare/stores/credentialMappingStore.ts` |
| 29 | `packages/core/src/adapters/cloudflare/stores/userSettingsRepository.ts` |
| 30 | `packages/core/src/adapters/cloudflare/unitOfWork.ts` |
| 31 | `packages/core/src/adapters/cloudflare/userDataDurableObject.ts` |
| 32 | `packages/core/src/adapters/d1/__tests__/helpers.integration.test.ts` |
| 33 | `packages/core/src/adapters/d1/__tests__/helpers.ts` |
| 34 | `packages/core/src/adapters/d1/__tests__/unitOfWork.integration.test.ts`（削除） |
| 35 | `packages/core/src/adapters/d1/__tests__/userRepository.integration.test.ts`（削除） |
| 36 | `packages/core/src/adapters/d1/pendingBatch.ts` |
| 37 | `packages/core/src/adapters/d1/repositories/helpers.ts` |
| 38 | `packages/core/src/adapters/d1/repositories/userRepository.ts`（削除） |
| 39 | `packages/core/src/adapters/d1/schema.ts` |
| 40 | `packages/core/src/adapters/d1/unitOfWork.ts`（削除） |
| 41 | `packages/core/src/adapters/webcrypto/__tests__/hmacSessionCodec.test.ts` |
| 42 | `packages/core/src/adapters/webcrypto/__tests__/pbkdf2PasswordHasher.test.ts` |
| 43 | `packages/core/src/adapters/webcrypto/hmacSessionCodec.ts` |
| 44 | `packages/core/src/application/di/__tests__/requestContainerConfig.test.ts` |
| 45 | `packages/core/src/application/di/secrets.ts` |
| 46 | `packages/core/src/application/di/serverCloudflare.ts` |
| 47 | `packages/core/src/application/di/types.ts` |
| 48 | `packages/core/src/application/identity/__tests__/helpers.ts` |
| 49 | `packages/core/src/application/identity/gateway.ts` |
| 50 | `packages/core/src/application/identity/getCurrentUser.ts` |
| 51 | `packages/core/src/application/identity/loginWithPassword.ts` |
| 52 | `packages/core/src/application/identity/registerWithPassword.ts` |
| 53 | `packages/core/src/application/identity/rpc.ts` |
| 54 | `packages/core/src/application/identity/tuning.ts` |
| 55 | `vitest.config.d1.ts` |
| 56 | `vitest.config.do.ts` |
| 57 | `spec/database/index.md`（`credential_locators` / `account` / 非集約ストアの節） |
| 58 | `spec/rotation/index.md` |

### スキップ（74 件）

**他観点の担当（44 件）** — Application / Domain / Presentation / Spec の各観点に属し、Adapter 観点で判断すべき点が無いもの。

| # | パス | 理由 |
|---|---|---|
| 1 | `apps/web/app/components/settings/CurrentUserPanel/index.tsx` | Presentation |
| 2 | `apps/web/app/components/settings/__tests__/currentUserPanel.test.ts` | Presentation |
| 3 | `apps/web/app/presentation/__tests__/currentUser.test.ts` | Presentation |
| 4 | `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts` | Presentation |
| 5 | `apps/web/app/presentation/__tests__/session.test.ts` | Presentation |
| 6 | `docs/backend_implementation_example.md` | Spec / ドキュメント |
| 7 | `docs/test.md` | Spec / ドキュメント |
| 8 | `packages/core/src/application/__tests__/fakes.ts` | Application |
| 9 | `packages/core/src/application/__tests__/fakes/fakeIdentityGateway.ts` | Application |
| 10 | `packages/core/src/application/__tests__/fakes/fakePasswordHasher.ts` | Application |
| 11 | `packages/core/src/application/__tests__/helpers.ts`（削除） | Application |
| 12 | `packages/core/src/application/execution/legacyUnitOfWork.ts`（削除） | Application（撤去は AC-6 として Application 観点で確認済み） |
| 13 | `packages/core/src/application/execution/unitOfWork.ts` | Application（非同期ポートが載っていないことのみ確認） |
| 14 | `packages/core/src/application/identity/__tests__/getCurrentUser.integration.test.ts` | Application |
| 15 | `packages/core/src/application/identity/__tests__/identity.integration.test.ts`（削除） | Application |
| 16 | `packages/core/src/application/identity/__tests__/loginWithPassword.integration.test.ts` | Application |
| 17 | `packages/core/src/application/identity/__tests__/loginWithPassword.test.ts` | Application |
| 18 | `packages/core/src/application/identity/__tests__/logout.test.ts` | Application |
| 19 | `packages/core/src/application/identity/__tests__/registerWithPassword.integration.test.ts` | Application |
| 20 | `packages/core/src/application/identity/__tests__/tuning.test.ts` | Application |
| 21 | `packages/core/src/application/identity/view.ts` | Application |
| 22 | `packages/core/src/application/ports/sessionCodec.ts` | Application |
| 23 | `packages/core/src/domain/common/transactionalRepository.ts` | Domain |
| 24 | `packages/core/src/domain/identity/__tests__/entity.test.ts` | Domain |
| 25 | `packages/core/src/domain/identity/__tests__/valueObject.test.ts` | Domain |
| 26 | `packages/core/src/domain/identity/entity.ts` | Domain |
| 27 | `packages/core/src/domain/identity/errorCode.ts` | Domain |
| 28 | `packages/core/src/domain/identity/ports/accountStore.ts` | Domain（契約は実装側から突き合わせ済み） |
| 29 | `packages/core/src/domain/identity/ports/credentialLocatorStore.ts` | Domain（同上） |
| 30 | `packages/core/src/domain/identity/ports/credentialMappingRepository.ts` | Domain（同上） |
| 31 | `packages/core/src/domain/identity/ports/userRepository.ts`（削除） | Domain |
| 32 | `packages/core/src/domain/identity/ports/userSettingsRepository.ts` | Domain（同上） |
| 33 | `packages/core/src/domain/identity/valueObject.ts` | Domain |
| 34 | `spec/async/index.md` | Spec |
| 35 | `spec/domains/identity.md` | Spec |
| 36 | `spec/domains/index.md` | Spec |
| 37 | `spec/inventory/adapter.md` | Spec（`ADP-identity-022/023`・`ADP-account-001`・`ADP-credential-locators-001` のみ実装との突き合わせに使用） |
| 38 | `spec/inventory/domain.md` | Spec |
| 39 | `spec/inventory/test.md` | Spec |
| 40 | `spec/inventory/usecase.md` | Spec |
| 41 | `spec/testcases/identity/getCurrentUser.md` | Spec |
| 42 | `spec/testcases/identity/loginWithPassword.md` | Spec |
| 43 | `spec/testcases/identity/registerWithPassword.md` | Spec |
| 44 | `spec/usecases/identity.md` | Spec |

**作業記録（30 件）** — `.thread/64/**`（`adr.md` / `plan.md` / `progress.md` / `steps.md` / `testing.md` / `review/review-001〜004` の各観点ファイルと総括 / `review/triage.md` / `review/triage-keys.md`）。Phase 7 で削除・整理される作業記録のためスキップ。ただし `plan.md` と `review/triage-keys.md` は本レビューの前提として読んでいる。

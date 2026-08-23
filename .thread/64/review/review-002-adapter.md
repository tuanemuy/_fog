# Adapter Review #002

**Date:** 2026-08-23
**Round:** 2回目

---

## Summary

- Blockers: 1
- Warnings: 3
- Verdict: **BLOCKED**

---

### Adapter / Infrastructure

#### Blockers

- **[B-001]** `recordAttemptOutcome` の失敗側 SQL で、呼び出し元が算出した減衰後の値が**到達不能**になっており、濫用抑止の規則 (ii)（減衰）が保存側に一度も届かない
  - 場所: `packages/core/src/adapters/cloudflare/stores/credentialMappingStore.ts:478`（`failed_attempts = max(failed_attempts + 1, ?)`）
  - 理由:
    呼び出し元が渡す値は `failureOutcome()` の `effectiveFailedAttempts(mapping, ...) + 1` であり
    （`packages/core/src/application/identity/loginWithPassword.ts:148`）、
    `effectiveFailedAttempts` は `Math.max(0, mapping.failedAttempts - forgiven)` すなわち
    **常に行の `failed_attempts` 以下**である。したがって bind される値は常に
    `failed_attempts + 1` **以下**であり、`max(failed_attempts + 1, ?)` の第2引数が勝つ経路が存在しない
    — この bind パラメータは可到達な全ケースで dead である。
    ADR-010 が「呼び出し元が値を決め、行はその値が後退させることだけを拒む」と書いた分担は、
    実装では「行が常に +1 し、呼び出し元の値は無視する」になっている。

    さらに失敗のたびに `next_attempt_allowed_at` が `now` へ前進する（同 L479–482）ため、
    減衰の起点も毎回リセットされる。結果として **`failed_attempts` は成功以外では単調に増え続け、
    減衰は「静穏期間の直後の1回目の失敗」にしか効かない。**
  - 具体的な失敗シナリオ:
    1. 攻撃者（あるいは利用者自身）が過去に 20 回失敗し、行は `failed_attempts = 20` になる
    2. 数日が経過し、読み取り時の実効値は減衰で 0 になる（ロックアウトもされていない）
    3. 正規利用者がパスワードを打ち間違える → 実効 0 → 報告値 1 →
       保存は `max(20 + 1, 1) = 21`、`next_attempt_allowed_at = now`
    4. 同じ利用者が直後にもう一度打ち間違える → 読み取り `failed_attempts = 21`、
       `next_attempt_allowed_at = now` なので減衰 0 → 実効 21 → 報告 22 →
       `overThreshold = 17` → 待ち `min(30s × 2^16, 900s) = 900s`
    5. **2回目の打ち間違いで上限いっぱいの 15 分ロックアウトになる。**
       規則 (ii)（「成功だけが 0 へ戻る道ではない」）は成立していない。
    これは「攻撃者が既知のアドレスに失敗を積むと、以後その利用者は
    次の成功ログインまで、2回連続の打ち間違いで毎回上限ロックアウトを食らう」という
    アカウント単位の妨害経路でもある。
  - 提案:
    並行窓を閉じる目的（ADR-010）は、単調 `max` ではなく**読んだ値に対する CAS** で満たす。
    `RecordAttemptOutcomeInput` の失敗側に「読んだ時点の `failedAttempts`（観測値）」を足し、
    `failed_attempts = CASE WHEN failed_attempts = :observed THEN :reported ELSE failed_attempts + 1 END`
    の形にすれば、競合していない報告は減衰後の値を書き戻し、重なった報告は前進する。
    `next_attempt_allowed_at` も同じ分岐に載せる（現行の `max(...)` のままだと、
    減衰後の値を書けても起点が過去へ戻らない）。
    どちらの形を採るにせよ、**「静穏期間を挟んだ 2 回連続の失敗でロックアウトされないこと」を
    統合テストで固定する**こと — 現状の `loginWithPassword.test.ts` は
    `effectiveFailedAttempts` を純関数として検証しているだけで、
    保存 → 再読み込みの往復を通した減衰は誰も検証していない。

#### Warnings

- **[W-001]** `bucketCount` が2の冪であることを要求しているのは JSDoc だけで、keyring の構築側が検査していない
  - 場所: `packages/core/src/adapters/cloudflare/crypto/locatorDerivation.ts:53-63` /
    `packages/core/src/adapters/cloudflare/crypto/keyring.ts:123`
  - 理由: `bucketIndexOf` は「`bucketCount` は2の冪でなければならない — 剰余は `2^32` に対して取るので、
    それ以外の値では先頭の bucket が多く取る」と断定しているが、`createMappingKeyring` の検査は
    `Number.isInteger(entry.bucketCount) && entry.bucketCount >= 1` だけである。
    型でも lint でもテストでも破れが検出できない（`locatorDerivation.test.ts` が使う 8 も2の冪）。
    ADR-006 は「単体テストで固定する」と書いているが、固定されているのは
    先頭4バイト big-endian の規則であって、2の冪の前提ではない。
    今日は `INITIAL_DIRECTORY_BUCKET_COUNT = 16` なので実害は無いが、
    `createMappingKeyring` は export されており、#67 が previous エントリを足すときに
    自分の `bucketCount` を持ち込む — そこで 2 の冪でない値が入ると
    剰余バイアスが黙って入り、しかも配置は世代の属性なので後から直せない。
  - 提案: `createMappingKeyring` の既存の `bucketCount` 検査に
    `(bucketCount & (bucketCount - 1)) === 0` を1行足し、keyring の単体テストで固定する。
    JSDoc の断定に対して「破れたら落ちる型かテスト」を用意する（CLAUDE.md の規則）。

- **[W-002]** `IDENTITY_MAIL_ENCRYPTION_KEY` の欠落が `SystemError(UNCLASSIFIED_ERROR)` / message `"Error"` として出る
  - 場所: `packages/core/src/adapters/cloudflare/crypto/keyring.ts:168-179`
  - 理由: `requireEmailEncryptionKeyring` は素の `Error` を throw する。これは
    `reserveCredential` / `readCanonicalForUser` の RPC 入口（`envelope`）で捕まり、
    `serializeRpcError` が `isCodedError` に落ちて
    `SystemError(UnclassifiedError, failureLabel(error, ...))` になる。
    `failureLabel` は `CodedError` 以外ではコンストラクタ名を採るので、
    operator が見る `code` は `UNCLASSIFIED_ERROR`、`message` は `"Error"` だけになり、
    「どの環境変数が無いのか」がどこにも残らない。
    同じ DO の兄弟である `requireDerivationKey`
    （`identityDirectoryDurableObject.ts:293-302`）は
    `SystemError(ConfigurationError, "PROVIDER_IDEMPOTENCY_KEY is not configured for this Durable Object")`
    を投げており、扱いが割れている。
    wrangler tpl 側は「この鍵が無いと最初の予約で throw し、登録が一切成立しない」と
    明記しているので、まさにこの経路の診断性が要る。
  - 提案: `requireEmailEncryptionKeyring` を
    `SystemError(SystemErrorCode.ConfigurationError, ...)` に揃える
    （メッセージは現行どおり変数名だけを名指しし、値は出さない）。
    request Worker 側の `requireSessionSecret` / `requireDirectoryRoutingKeyring` が
    素の `Error` なのは「エラーミドルウェアの外で起こる構築境界」という既存の理由があるが、
    この関数は DO の中で値エンベロープを越える点が違う。

- **[W-003]** `credential_mappings` の書き込み口7つのうち4つが、呼び出し元0件かつ**テスト0件**で入っている
  - 場所: `packages/core/src/adapters/cloudflare/stores/credentialMappingStore.ts:347-425`
    （`cancelReservation` / `beginCredentialChange` / `promoteVerifier` / `deleteMapping`）
  - 理由: リポジトリ全体を grep しても、この4メソッド名も
    `CALLER_TOKEN_MIN_LENGTH` の下限割れ分岐も、いずれもテストから一度も呼ばれていない。
    ADR-003 は「呼び出し元0件のまま残すが、**テストが確かめられるのは CAS 述語の効き方（0 行 / 1 行）まで**である」
    と書いており、その最低限すら無い。実際にここには検証されていない判断が複数入っている —
    `promoteVerifier` の `change_state = 'advanced'` + `operation_id` の2条件、
    `deleteMapping` の `user_id` + `caller_token` 二重束縛、
    `cancelReservation` / `deleteMapping` が下限割れ token を「冪等な成功」へ倒す分岐、
    `reserveCredential` が同じ下限割れで `SystemError(ConfigurationError)` にする分岐。
    #12 / #74 が呼び出し元を付けるまで、これらは一度も実行されないまま残る。
  - 提案: `stores/__tests__/credentialMappingStore.integration.test.ts` を
    `accountStore` / `credentialLocatorStore` と同じ形（`seamOf` + `initialiseBucket`）で1本足し、
    各操作について「述語が合う行にだけ効く（1 行）／合わない行には効かない（0 行）」と
    caller token 下限の2分岐を固定する。呼び出し元が付いたときに
    契約が動いていないことを保証できるのはこれだけである。

#### カバレッジ

- 確認: `.thread/64/plan.md`, `.thread/64/adr.md`,
  `apps/web/.dev.vars.example`,
  `apps/web/app/presentation/currentUser.ts`,
  `apps/web/app/presentation/session.ts`,
  `apps/web/app/presentation/__tests__/currentUser.test.ts`,
  `apps/web/app/presentation/__tests__/session.test.ts`,
  `apps/web/wrangler.production.toml.tpl`,
  `apps/web/wrangler.staging.toml.tpl`,
  `packages/core/src/adapters/cloudflare/__tests__/helpers.ts`,
  `packages/core/src/adapters/cloudflare/__tests__/migrationGate.integration.test.ts`,
  `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts`,
  `packages/core/src/adapters/cloudflare/crypto/__tests__/canonicalCipher.test.ts`,
  `packages/core/src/adapters/cloudflare/crypto/__tests__/locatorDerivation.test.ts`,
  `packages/core/src/adapters/cloudflare/crypto/canonicalCipher.ts`,
  `packages/core/src/adapters/cloudflare/crypto/keyring.ts`,
  `packages/core/src/adapters/cloudflare/crypto/locatorDerivation.ts`,
  `packages/core/src/adapters/cloudflare/doStubs.ts`,
  `packages/core/src/adapters/cloudflare/durableObjectBase.ts`,
  `packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts`,
  `packages/core/src/adapters/cloudflare/identityGateway.ts`,
  `packages/core/src/adapters/cloudflare/migrationGate.ts`,
  `packages/core/src/adapters/cloudflare/schema/identityDirectory.ts`,
  `packages/core/src/adapters/cloudflare/schema/plan.ts`,
  `packages/core/src/adapters/cloudflare/schema/userData.ts`,
  `packages/core/src/adapters/cloudflare/stores/__tests__/accountStore.integration.test.ts`,
  `packages/core/src/adapters/cloudflare/stores/__tests__/credentialLocatorStore.integration.test.ts`,
  `packages/core/src/adapters/cloudflare/stores/accountStore.ts`,
  `packages/core/src/adapters/cloudflare/stores/credentialLocatorStore.ts`,
  `packages/core/src/adapters/cloudflare/stores/credentialMappingStore.ts`,
  `packages/core/src/adapters/cloudflare/stores/userSettingsRepository.ts`,
  `packages/core/src/adapters/cloudflare/unitOfWork.ts`,
  `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`,
  `packages/core/src/adapters/d1/__tests__/helpers.integration.test.ts`,
  `packages/core/src/adapters/d1/__tests__/helpers.ts`,
  `packages/core/src/adapters/d1/__tests__/unitOfWork.integration.test.ts`（削除を確認），
  `packages/core/src/adapters/d1/__tests__/userRepository.integration.test.ts`（削除を確認），
  `packages/core/src/adapters/d1/repositories/helpers.ts`,
  `packages/core/src/adapters/d1/repositories/userRepository.ts`（削除を確認），
  `packages/core/src/adapters/d1/unitOfWork.ts`（削除を確認），
  `packages/core/src/adapters/webcrypto/__tests__/hmacSessionCodec.test.ts`,
  `packages/core/src/adapters/webcrypto/hmacSessionCodec.ts`,
  `packages/core/src/application/__tests__/helpers.ts`（削除を確認），
  `packages/core/src/application/di/secrets.ts`,
  `packages/core/src/application/di/serverCloudflare.ts`,
  `packages/core/src/application/execution/legacyUnitOfWork.ts`（削除を確認），
  `packages/core/src/application/execution/unitOfWork.ts`,
  `packages/core/src/application/identity/__tests__/helpers.ts`,
  `packages/core/src/application/identity/__tests__/identity.integration.test.ts`（削除を確認），
  `packages/core/src/application/identity/__tests__/loginWithPassword.integration.test.ts`,
  `packages/core/src/application/identity/__tests__/loginWithPassword.test.ts`,
  `packages/core/src/application/identity/__tests__/registerWithPassword.integration.test.ts`,
  `packages/core/src/application/identity/gateway.ts`,
  `packages/core/src/application/identity/loginWithPassword.ts`,
  `packages/core/src/application/identity/registerWithPassword.ts`,
  `packages/core/src/application/identity/rpc.ts`,
  `packages/core/src/application/identity/tuning.ts`,
  `packages/core/src/domain/identity/entity.ts`,
  `packages/core/src/domain/identity/valueObject.ts`,
  `packages/core/src/domain/identity/ports/userRepository.ts`（削除を確認），
  `vitest.config.d1.ts`,
  `vitest.config.do.ts`
  — 計 62 件
- スキップ: `.thread/64/review/review-001.md`, `.thread/64/review/review-001-adapter.md`,
  `.thread/64/review/review-001-application.md`, `.thread/64/review/review-001-domain.md`,
  `.thread/64/review/review-001-presentation.md`, `.thread/64/review/review-001-spec.md`,
  `.thread/64/review/triage.md`, `.thread/64/review/triage-keys.md`
  — 前ラウンドのレビュー成果物（Phase 7 で削除）。8 件
- スキップ: `.thread/64/progress.md`, `.thread/64/steps.md`, `.thread/64/testing.md`
  — 進行管理・手順の記録で、アダプター実装の判断材料にならない
- スキップ: `docs/backend_implementation_example.md`, `docs/test.md`
  — ドキュメント整合は spec 観点の担当
- スキップ: `spec/database/index.md`, `spec/rotation/index.md`
  — 実装との突き合わせのために**参照はした**（表定義・索引・書き込み口の全数は実装と一致を確認）が、
  記述そのものの審査は spec 観点の担当
- スキップ: `spec/domains/identity.md`, `spec/domains/index.md`, `spec/inventory/adapter.md`,
  `spec/inventory/domain.md`, `spec/inventory/test.md`, `spec/inventory/usecase.md`,
  `spec/testcases/identity/getCurrentUser.md`, `spec/testcases/identity/registerWithPassword.md`,
  `spec/usecases/identity.md`
  — spec / 台帳の審査は spec 観点の担当
- スキップ: `apps/web/app/components/settings/CurrentUserPanel/index.tsx`
  — React コンポーネント。presentation 観点の担当
- スキップ: `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts`
  — トランスポート境界のエラー応答テスト。presentation 観点の担当
- スキップ: `packages/core/src/application/__tests__/fakes.ts`,
  `packages/core/src/application/__tests__/fakes/fakeIdentityGateway.ts`
  — ユースケース単体用の fake。application 観点の担当
- スキップ: `packages/core/src/application/di/__tests__/requestContainerConfig.test.ts`,
  `packages/core/src/application/di/types.ts`
  — コンテナの形と秘密の漏出防止テスト。application 観点の担当
  （`secrets.ts` / `serverCloudflare.ts` 側の鍵の帰属は上で確認済み）
- スキップ: `packages/core/src/application/identity/__tests__/getCurrentUser.integration.test.ts`,
  `packages/core/src/application/identity/__tests__/logout.test.ts`,
  `packages/core/src/application/identity/getCurrentUser.ts`,
  `packages/core/src/application/identity/view.ts`,
  `packages/core/src/application/ports/sessionCodec.ts`
  — ユースケース・DTO 射影・ポート宣言。application 観点の担当
- スキップ: `packages/core/src/domain/common/transactionalRepository.ts`,
  `packages/core/src/domain/identity/__tests__/entity.test.ts`,
  `packages/core/src/domain/identity/__tests__/valueObject.test.ts`,
  `packages/core/src/domain/identity/errorCode.ts`,
  `packages/core/src/domain/identity/ports/accountStore.ts`,
  `packages/core/src/domain/identity/ports/credentialLocatorStore.ts`,
  `packages/core/src/domain/identity/ports/credentialMappingRepository.ts`,
  `packages/core/src/domain/identity/ports/userSettingsRepository.ts`
  — ドメインの型・ポート契約。domain 観点の担当
  （アダプターが契約どおり実装しているかは上の実装側で確認済み）
- スキップ計: 43 件（8 + 3 + 2 + 2 + 9 + 1 + 1 + 2 + 2 + 5 + 8）

**確認 62 件 + スキップ 43 件 = 105 件**

---

## 確認したが指摘に至らなかった点（記録）

- **暗号処理とトランザクション境界**: `sealCanonical` は `reserveCredential` の RPC 入口で
  トランザクションの外、`openCanonical` は `runUnitOfWork` が閉じた後。
  `deriveLocator` は request Worker（`identityGateway.ts`）のみ。
  `transactionSync` の中に `crypto.subtle` を持ち込んでいる箇所は無い。
- **nonce**: 書き込みごとに `crypto.getRandomValues(12)`、独立列、暗号文に連結せず。
  `reserveCredential` の `ON CONFLICT DO UPDATE` も3列すべてを上書きするので、
  収束のたびに nonce が更新される。テストで固定済み。
- **AAD**: `kind \0 credentialId \0 encryptionGeneration`。`hmac` を含めない判断は
  写像鍵ローテーションでの逐語移送と整合する。`credential_id` に bucket 内 UNIQUE が
  あるので行の付け替えは復号できない。世代を含むので暗号世代のダウングレードも塞がる。
- **鍵の帰属**: `DIRECTORY_ROUTING_SECRET` は `ServerEnv` のみ、
  `IDENTITY_MAIL_ENCRYPTION_KEY` / `PROVIDER_IDEMPOTENCY_KEY` は `StateWorkerEnv` のみ。
  両方に載っている鍵は無い。`.dev.vars.example` と両 tpl の宣言も一致。
- **schema v1 拡張の一貫性**: 両プランとも `targetVersion: 1` のまま、step は1つ。
  `schema.integration.test.ts` が表・索引・列数・`readSchemaVersion() === 1` を固定している。
  列数（`credential_mappings` 25 / `credential_locators` 11 / `account` 8）は
  SQLite の 100 列制限の内側で、bind 数も最大 18（`reserveCredential`）。
- **migration ゲート**: `allowInitialize` は User Data が `false` / Identity Directory が `true`。
  `migrationGate.integration.test.ts` が「`initialize-account` 以外の4エントリが
  未初期化 DO に対して `NOT_INITIALIZED` を返し、表が0個のまま」を全エントリぶん固定し、
  初期化本体の失敗で0バイトへ戻ることも固定している。
  fail-closed 側で `deleteAlarm()` を呼ばず固定間隔で張り直す分岐も維持されている。
- **OCC / CAS**: `user_settings.save` は `WHERE version = ?` +
  matched-row count → `ConflictError("OPTIMISTIC_LOCK_FAILURE")`。
  `credential_mappings` は `version` 列を持たず CAS 一本（二重権威になっていない）。
  `account.version` は書き手を持たず、テストが 0 のままであることを固定している。
  `CredentialLocatorStore.record` の全行最大規則と `advanceCredentialVersion` の
  `RETURNING` は3本のテストで固定済み。
- **エラー翻訳 / 値エンベロープ**: DO の RPC 入口は `envelope`、
  stub 呼び出し自体の失敗は `callDurableObject` が
  `SystemError(DatabaseError)` へ翻訳。`instanceof` によるエラー判定は無い。
  broad な try/catch は許された境界（RPC 入口・alarm の各パス・
  rehydration 翻訳・復号の null 化・stub 呼び出し）に限られている。
- **テナント分離**: `userDataStub` が空文字と `dir:g*:b*` 形の名前を拒否し、
  `selectDurableObjectStub` は形から namespace を決める。
  `readCanonicalForUser` は行の `user_id` と引数の一致を要求し、一括復号の口は無い。
- **秘密の扱い**: locator / mapping / canonical / verifier / caller token を
  メッセージに入れている箇所は無い。`failureLabel` 経由の
  `terminal_reason` もコード所有の値だけ。

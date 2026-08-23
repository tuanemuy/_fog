# PR Review #002 — feat(identity): クレデンシャル基盤とログインの到達性検査

**PR:** #78
**Date:** 2026-08-23
**Round:** 2回目

## Summary

- Blockers: 4
- Warnings: 18
- Verdict: **BLOCKED**

## レイヤー別ファイル

- Domain: review-002-domain.md（B: 0 / W: 6）
- Application: review-002-application.md（B: 0 / W: 2）
- Adapter: review-002-adapter.md（B: 1 / W: 3）
- Presentation: review-002-presentation.md（B: 0 / W: 2）
- Spec: review-002-spec.md（B: 3 / W: 5）

## カバレッジ

対象105ファイル。

- 確認申告ゼロのファイル: `.thread/64/progress.md` / `.thread/64/steps.md` / `.thread/64/testing.md` / `.thread/64/review/**`（8件）
  - **General Review は追加起動しない。** 前者3件は R1 と同じ理由（review-guide.md が `steps.md` / `testing.md` を意図的にレビュー対象外と定めている）。`review/**` は R1 のレビュー成果物で Phase 7 で削除される
- コード・spec・docs の全ファイルは1体以上の確認申告あり

## 指摘一覧

### Blockers

- [B-001] `adapters/cloudflare/stores/credentialMappingStore.ts:478/OCC・単調更新` — `max(failed_attempts + 1, ?)` の第2引数が可到達な全ケースで dead。**R1 の修正が濫用抑止の規則 (ii)（減衰）を保存側に届かなくした回帰**で、静穏期間後の2回目の打ち間違いが上限ロックアウトになる（Adapter）
- [B-002] `docs/test.md:33,37/全数申告` — 「fake は三つで全部」が偽（`trippingIdentityGateway` が4つ目）。`users.password_hash` も削除済み経路への参照（Spec）
- [B-003] `spec/testcases/identity/getCurrentUser.md:13/TC-getCurrentUser-007` — spec は `NotFoundError("USER_NOT_FOUND")` だが実装は `SystemError(NOT_INITIALIZED)`。**差分が spec ではなくテストのコメントに記録されている**（Spec）
- [B-004] `spec/inventory/adapter.md:69/ADP-identity-034` — 「未初期化はセッション失効ではなく基盤側の状態として現れる」が**実装と逆**（R1 の U1 修正で `getCurrentUserId` は `null` へ畳むようになった）（Spec）

### Warnings

**Domain**

- [W-001] `domain/identity/entity.ts:assertHasLoginMethod/検証の形骸化` — 「異なり数で数える」規則が `size === 0` 判定では観測不能で、同名のテストも `Set` を外して素通りする
- [W-002] `domain/identity/valueObject.ts:PlainPassword/JSDocの陳腐化` — 「entity factories take a `PasswordHash`」等、本 PR で偽になった根拠を今も根拠として挙げている
- [W-003] `domain/identity/ports/credentialLocatorStore.ts:findByCredentialId/契約の欠落` — spec が明文化した「最新世代を返す」規則がポート契約にもテストにも無い（bucket 選択に効く load-bearing な規則）
- [W-004] `domain/identity/ports/credentialMappingRepository.ts:CredentialAttemptRecorder/契約の欠落` — 失敗側書き戻しの単調更新規則がポートに無い（実装とテストは満たしている）
- [W-005] `domain/identity/ports/accountStore.ts:書き込み4メソッド/行欠損時の契約` — 契約が無言で実装が非対称（`advanceResetVersion` は落ちるが `initializeCallerBinding` は黙って no-op し `caller_token` が NULL のまま残る）
- [W-006] `domain/identity/entity.ts:reconstruct/getCurrentUserとの不整合` — `reconstruct` が正当と認めた「空クレデンシャル集合」を `getCurrentUser` が drift として `SystemError` に倒す。両立の根拠が未記載

**Application**

- [W-007] `adapters/cloudflare/userDataDurableObject.ts:initializeAccount/saga冪等性` — 再送収束の払い出し条件が JSDoc の主張より弱い（`payload_digest` が `locators` / `callerToken` を覆わず、認証情報側は digest 照合なしで材料を上書き。`operationId` が毎回新規採番なので現時点では到達不能）
- [W-008] `application/identity/getCurrentUser.ts/エラー契約` — 「ユーザー不在」が spec の `NotFoundError("USER_NOT_FOUND")` ではなく `SystemError(NOT_INITIALIZED)` になる経路があり、テストコメントだけが乖離を記録して spec が未更新（B-003 と同根）

**Adapter**

- [W-009] `adapters/cloudflare/crypto/keyring.ts:123/暗号の正しさ` — `bucketCount` が2の冪であることを JSDoc が要求しているが構築側が検査しておらず、剰余バイアスを型でもテストでも検出できない
- [W-010] `adapters/cloudflare/crypto/keyring.ts:168/エラー翻訳` — `IDENTITY_MAIL_ENCRYPTION_KEY` 欠落が素の `Error` で投げられ `UNCLASSIFIED_ERROR` / message `"Error"` として出る（同じ DO の `requireDerivationKey` は `SystemError(ConfigurationError)`）
- [W-011] `adapters/cloudflare/stores/credentialMappingStore.ts:347-425/テスト` — 書き込み口7つのうち4つ（`cancelReservation` / `beginCredentialChange` / `promoteVerifier` / `deleteMapping`）と caller token 下限分岐がテスト0件

**Presentation**

- [W-012] `CurrentUserPanel/index.tsx:loginMethodLabels/test-coverage` — 認証方式の表示判定（`usableForLogin` フィルタ）を守るテストが1件も無い
- [W-013] `CurrentUserPanel/index.tsx:loginMethodLabel/state-modeling` — SSO ラベルが空文字のときのフォールバックが無い

**Spec**

- [W-014] `crypto/locatorDerivation.ts:57/ADP-identity-030,032` — 「`bucketCount` は2の冪」が台帳にも構築時検査にもテストにも無い（W-009 と同根）
- [W-015] `docs/backend_implementation_example.md:59/d1の記述` — 呼び出し元0件で残った `pendingBatch.ts` が記述から漏れている
- [W-016] `spec/domains/identity.md:417/濫用抑止 規則ii` — 減衰の起点が spec は「最後の失敗」、実装は `nextAttemptAllowedAt`
- [W-017] `spec/rotation/index.md:42/委譲表現` — 「`.dev.vars.example` への追記は実装が担う」が残存
- [W-018] `webcrypto/__tests__/pbkdf2PasswordHasher.test.ts:314/参照切れ` — 削除済み `identity.integration.test.ts` を名指し

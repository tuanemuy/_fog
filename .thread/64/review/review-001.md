# PR Review #001 — feat(identity): クレデンシャル基盤とログインの到達性検査

**PR:** #78
**Date:** 2026-08-23
**Round:** 1回目

## Summary

- Blockers: 7
- Warnings: 34
- Verdict: **BLOCKED**

## レイヤー別ファイル

- Domain: review-001-domain.md（B: 0 / W: 10）
- Application: review-001-application.md（B: 1 / W: 5）
- Adapter: review-001-adapter.md（B: 1 / W: 8）
- Presentation: review-001-presentation.md（B: 1 / W: 6）
- Spec: review-001-spec.md（B: 4 / W: 5）

## カバレッジ

対象92ファイル（レビュアーの申告どおり。起動時に91と伝えたのはメインの数え違い）。

- 確認申告ゼロのファイル: `.thread/64/progress.md` / `.thread/64/steps.md` / `.thread/64/testing.md` の3件
  - **General Review は追加起動しない。** review-guide.md「レビュアーに渡す `.thread/` ファイル」が `steps.md` / `testing.md` を意図的にレビュー対象外と定めており（前者は手順であって結果ではない、後者は Phase 4 の担当）、`progress.md` も同種の作業記録。**設計どおりのゼロ確認**であって申告漏れではない
- コード・spec・docs の全ファイルは1体以上の確認申告あり

## 指摘一覧

### Blockers

- [B-001] `apps/web/app/presentation/currentUser.ts:getCurrentUserId/セキュリティ` — 「3つの拒否理由を区別できない」保証が不成立（未初期化 DO は `SystemError(NOT_INITIALIZED)` で 500・`/login` に到達しない）。守るテストが本番で起こり得ない `readAccountState → null` を偽装（Application / Presentation の**両方が同一箇所を指摘**）
- [B-002] `adapters/cloudflare/userDataDurableObject.ts:initializeAccount/冪等性` — 再送収束が存在確認だけで `operations.payload_digest` の照合を迂回し、「別材料の再送は conflict」が成立していない（Adapter）
- [B-003] `spec/inventory/adapter.md:36/台帳行の欠落` — `CredentialMappingWriter` の6操作と `CredentialAttemptRecorder` に ADP 行が1行も無い（本 PR の主目的の穴が最大の新設アダプターに残った）（Spec）
- [B-004] `spec/rotation/index.md:39/spec断定と実装の衝突` — 「鍵コミットメントは初期デプロイから必須の常設変数」が実装にも `.dev.vars.example` にも無く、追加した「初期状態 — 単一世代」節とも矛盾（Spec）
- [B-005] `docs/backend_implementation_example.md:36,50,59/削除済みAPIへの参照` — File Layout が `legacyUnitOfWork.ts` / d1 `unitOfWork` / `repositories/userRepository` を列挙し、新設の `crypto/` `identityGateway.ts` `stores/*` を欠く（Spec）
- [B-006] `docs/test.md:17,19,50/削除済みAPIへの参照` — 削除した D1 deferred-batch UoW の意味論を前提にした指針が残り、同ファイルの「並行実行するテストは無い」と自己矛盾（Spec）

（Blocker の実数は7だが、Application B-001 と Presentation B-001 が同一箇所・同一原因のため上では B-001 に統合して6件で列挙している）

### Warnings

**Domain**

- [W-001] `domain/identity/entity.ts:47-54,73-86/不変条件` — 「`usableForLogin` が真の要素が1件以上」が型にも実行時にも無く、`registerWithSso` がログイン手段0のユーザーを作れる
- [W-002] `domain/identity/entity.ts:49/エラーコードの意味` — `LastCredentialRemoval` を生成時の空集合チェックへ流用、`addCredential` / `removeCredential` が未実装
- [W-003] `adapters/cloudflare/stores/userSettingsRepository.ts:44-66/集約の永続化` — `insert(user)` が `user.credentials` を書かず、集約の一部が signature 上見えないまま捨てられる
- [W-004] `domain/identity/ports/credentialMappingRepository.ts/dead contract field` — `reserveCredential` / `activateReservation` の `usableForLogin` が唯一の実装で完全に無視される
- [W-005] `domain/identity/ports/credentialMappingRepository.ts:106-120/未実装ポート` — `CredentialMappingRepository` は実装も参照も0件で「2実装の対」は散文だけが担保
- [W-006] `domain/identity/entity.ts:14-25/型の二重定義` — `CredentialKind` の再定義、`label` / `usableForLogin` の値域規則が型に出ていない
- [W-007] `application/identity/loginWithPassword.ts/VO再構築` — 保存済み verifier を `PasswordHash.create` で組み直すため、空文字ドリフトで `BusinessRuleError` が「全経路同一応答」保証を破って外へ出る
- [W-008] `domain/common/transactionalRepository.ts:57-64/同期契約` — `TransactionalRepository` が依然 `Promise` 契約で CLAUDE.md の明文と矛盾（本 PR で実装0件になった）
- [W-009] `domain/identity/errorCode.ts:8/死んだエラーコード` — `InvalidSsoProviderSubject` が参照0件に
- [W-010] `domain/identity/__tests__/valueObject.test.ts/テスト欠落` — 新設 VO `CredentialId` に直接の単体テストが無く trim 挙動が未固定

**Application**

- [W-011] `application/identity/loginWithPassword.ts:failureOutcome/セキュリティ` — ロックアウトカウンタが read-modify-write をリクエスト境界越しに行っており、並列試行で規則 (i)/(ii) が無効化される
- [W-012] `application/identity/__tests__//テストカバレッジ` — D1 スイート削除で `TC-registerWithPassword-014/015`・`TC-getCurrentUser-002/004/009` が復元されず、plan の回帰条項に部分的に反する
- [W-013] `application/identity/getCurrentUser.ts/パフォーマンス` — 同じ User Data DO の同じ行を2回の RPC で読み直しており、描画1回で計4往復
- [W-014] `application/identity/loginWithPassword.ts:verifiableRow/エラー一様性` — 空文字の検証材料が `BusinessRuleError` として漏れ、`INVALID_CREDENTIALS` 一様性の断定を破る
- [W-015] `application/identity/registerWithPassword.ts/ドキュメント` — phase 3 敗北時に残るのは「初期化済み孤児 DO」であり中間状態とは別種だが JSDoc の Limit に無い

**Adapter**

- [W-016] `domain/identity/ports/credentialMappingRepository.ts/契約` — `activateReservation` の JSDoc「fixes `usableForLogin`」が偽、`usableForLogin` 引数はどの実装でも読まれない
- [W-017] `apps/web/wrangler.{staging,production}.toml.tpl/デプロイ` — `IDENTITY_MAIL_ENCRYPTION_KEY` が初回デプロイ手順に無く、無いと登録が全滅する
- [W-018] `application/di/serverCloudflare.ts:86/死んだ設定` — `ServerEnv.DB` と `[[d1_databases]]` が本番コードから参照0件になったのに理由の記載が無い
- [W-019] `adapters/d1/repositories/helpers.ts:105/ドキュメント` — 本 PR で削除した `userRepository.integration.test.ts` を参照実装として名指ししている
- [W-020] `adapters/cloudflare/stores/*/エラー翻訳` — 一意制約違反を共有エラー契約へ分類する層（D1 の `mapDbError` 相当）が無く、限界も書かれていない
- [W-021] `adapters/cloudflare/identityGateway.ts:22/定数` — `CALLER_TOKEN_BYTES`(→32 hex) と `CALLER_TOKEN_MIN_LENGTH`(32) が別モジュールで境界ちょうどに一致
- [W-022] `adapters/cloudflare/crypto/locatorDerivation.ts:58/暗号` — `bucketIndexOf` は bucketCount が2の冪でないと剰余バイアスを持つ（テストは 7 で回している）
- [W-023] `apps/web/app/presentation/session.ts:55-59/到達不能分岐` — `account === null` の枝はゲートが先に倒れるため到達できず、限界の記載も無い

**Presentation**

- [W-024] `apps/web/app/presentation/__tests__/currentUser.test.ts:171/テストの形骸化` — 「毎回問い合わせる」テストは `react.cache` がレンダー外で素通しなだけで、JSDoc の「1リクエスト1回に畳む」と主張が逆
- [W-025] `adapters/webcrypto/hmacSessionCodec.ts:parsePayload/テスト欠落` — `epoch` を持たない既存 cookie を拒否する保証にテストが無い
- [W-026] `apps/web/app/presentation/session.ts:startSession/状態のモデル化` — `AccountStateView.status` を読み捨てており、`deleting` / `deleted` のアカウントに新規セッションを発行できる
- [W-027] `apps/web/app/components/settings/CurrentUserPanel/index.tsx:loginMethodLabels/不正状態の型排除` — `usableForLogin` が0件のとき `認証方式` 行が空文字で描画される
- [W-028] `apps/web/app/components/settings/CurrentUserPanel/index.tsx:29/DTO追従` — `CredentialView` を import せず構造をインラインで再宣言、`kind` の網羅が偶然に依存
- [W-029] `application/identity/getCurrentUser.ts/往復数の記載` — 同一 User Data DO に直列3本。JSDoc は「2つの DO」としか書いておらず実態を隠している

**Spec**

- [W-030] `apps/web/.dev.vars.example:31/記述の曖昧さ` — 「The two keys above」が指す2件が読み取れない
- [W-031] `spec/inventory/adapter.md:40-44, spec/domains/identity.md:371/経緯の残存` — コードから消えた `UserRepository` への「旧…」参照
- [W-032] `identity/__tests__/*.integration.test.ts/台帳↔テストの対応` — 追加した TC-getCurrentUser-012 / TC-registerWithPassword-018 に対応するテストだけ TC ID を名前に持たない
- [W-033] `spec/inventory/test.md:135/TCのPASS条件` — TC-getCurrentUser-012 の3条件のうち逆引き不在・復号不能の分岐が実際には踏まれていない
- [W-034] `CLAUDE.md「Reference runtime」/記述の矛盾` — 「the only asynchronous ports」と新設の非同期アプリケーションポート `IdentityGateway`（提案のみ）

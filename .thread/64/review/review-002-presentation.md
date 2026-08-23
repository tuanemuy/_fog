# Presentation Review #002

**Date:** 2026-08-23
**Round:** 2回目

---

## Summary

- Blockers: 0
- Warnings: 2
- Verdict: **APPROVED**

---

### Presentation / Frontend

#### Blockers

なし。

以下は本観点の主要な検証項目で、いずれも成立していることを確認した。

- **AC-9（`sessionEpoch` 照合）** — `session.ts:49-67` が発行時に `readAccountState` で現世代を読んでスタンプし、`currentUser.ts:44-61` が毎リクエスト照合する。署名不正 / 期限切れ（codec が `null`）・世代不一致（`account.sessionEpoch > verified.sessionEpoch`）・アカウント不在（`SystemError(NOT_INITIALIZED)` の翻訳）がすべて同じ `null` に畳まれ、`requireUserId` からは同一の `/login` リダイレクトになる。存在オラクルは生じない。`currentUser.test.ts:212-237` / `263-277` が「3つの答えが1つ」を実際に突き合わせている。
- **翻訳の幅** — 折り畳むのは `SystemErrorCode.NotInitialized` の1コードのみ。`SchemaVersionAhead` / `ConfigurationError` / `DatabaseError` は素通しで、`currentUser.test.ts:242-261` が `DatabaseError` の素通しを固定している。`rebuildRpcError`（`rpcErrors.ts:58-70`）が未知コードを `UnclassifiedError` へ落とすので、`NOT_INITIALIZED` 以外が誤って一致することもない。`startSession` 側は逆に折り畳まず `SystemError` にする（登録/ログイン直後にしか到達しないため）ので、非対称は意図どおり。
- **既存 cookie（`epoch` なし）** — `hmacSessionCodec.ts:44` が `epoch` 欠落を `null` にする。署名が正当なまま `epoch` だけ無いトークン（＝この deploy 前に発行された実物）を `hmacSessionCodec.test.ts:87-99` が本物の鍵で鋳造して拒否を確認しており、tampering テストでは届かない経路を踏んでいる。
- **`react.cache` の畳み込み** — `getCurrentUserId` はキャッシュを張らず `react.cache` の1リクエスト1回のみ。`hmacSessionCodec.ts` の JSDoc が「Stateless by design」から「Not stateless, and deliberately so」へ書き換わっており、plan.md のリスク項目（L50）の要求を満たしている。
- **transport 境界** — `loginFn` / `signupFn` は `inputValidator(validateInput(...))` のまま。`serverData` に流れるのは `requireUserId()` が返した検証済み `userId` だけで、外部入力は通っていない。トークンの `uid` も `UserId.create` / `userDataStub` の形状ガードで二重に受け止められる。
- **エラー表示** — `errorDisplay.ts:95-96` が `kind: "system"` を汎用文言に潰すので、`getCurrentUser` の `"This account holds no email credential"` / `"...could not be read back"` のような内部文言は画面に出ない。`notFound` も汎用。ログイン失敗は全経路 `INVALID_CREDENTIALS` 一本で登録有無を漏らさない。
- **`extractSerializedError` の不変条件** — 新経路で wire 由来の値をそのまま throw する箇所は無い。DO からの envelope は `rebuildRpcError` でクラス化され、未知 `kind` は `SystemError` に落ちる。
- **`CurrentUserView` 追従** — `authMethod` の参照は presentation から消えており（残存は D1 レガシー schema のみ、撤去は triage 済みの範囲外）、`loginMethodLabel` の `default` 節が `const unhandled: never = credential.kind` で `kind` の網羅性を型で閉じている。表示判定は `usableForLogin` フィルタで、`kind` ではない。
- **ミューテーション3層** — 画面追加が無く、`LoginForm` / `SignupForm` / `LogoutButton` の3層構成に変更が入っていないことを確認した。
- **状態のモデル化** — `loginMethodLabels` が `readonly [string, ...string[]] | null` を返し、空集合を型で表現している（`User.reconstruct` がログイン手段0件の中間状態を許すことに対応）。非 null アサーションも内部 `if (!x) throw` も無い。
- **`instanceof` 判定** — 追加分はすべて `isSystemError` / `isRedirect` などの構造的ガード。
- **スコープ** — presentation 側の差分は `sessionEpoch` 照合と DTO 追従、および secrets ドキュメント2件のみで、`#12` / `#44` / 退会 saga の画面は入っていない。
- 前ラウンドの `wont-fix`（`getCurrentUser.ts/RPC統合`、`serverCloudflare.ts:DB/撤去` ほか）は再指摘していない。
- `pnpm vitest run apps/web/app/presentation apps/web/app/components` は 12 files / 331 tests すべて green。

#### Warnings

- **[W-001]** 認証方式の表示判定（`usableForLogin` フィルタ）を守るテストが1件も無い
  - 場所: `apps/web/app/components/settings/CurrentUserPanel/index.tsx:22-56`
  - 理由: 単一値 `authMethod` から「`credentials` 配列を `usableForLogin` で絞る」へ表示判定の性質が変わったのに、`apps/web/app/components/settings/` にテストが無い。JSDoc は「`usableForLogin` decides it, not `kind`. …filtering by kind alone would claim a password login that does not exist」と保証を明言しているが、それを担保しているのは現状このコード自体だけである。`kind === "sso"` の書き手が #12 で入った瞬間、フィルタを落としても・`kind` ベースに書き換えても何も赤くならず、SSO 専用アカウントの画面が存在しないパスワードログインを表示する。同種の純粋な表示ロジック（`components/auth/__tests__/errorField.test.ts` / `schema.test.ts`）はテストされているので、リポジトリの慣行としても穴になっている。application 側の `getCurrentUser` 統合テストが守るのは DTO の中身までで、view 側のフィルタには届かない。
  - 提案: `loginMethodLabels`（必要なら `loginMethodLabel` も）を export し、`components/settings/__tests__/` に (a) email のみ・`usableForLogin: true` → パスワードログイン1件、(b) SSO 専用（`kind: "email"` かつ `usableForLogin: false` + `kind: "sso"`）→ SSO ラベル1件のみでパスワードログインを名乗らない、(c) 全件 `usableForLogin: false` → `null`（＝`NO_LOGIN_METHOD_LABEL`）の3ケースを置く。

- **[W-002]** SSO ラベルが空文字のときのフォールバックが無い
  - 場所: `apps/web/app/components/settings/CurrentUserPanel/index.tsx:26`（`case "sso": return credential.label;`）
  - 理由: `CredentialRef.label` の JSDoc（`packages/core/src/domain/identity/entity.ts:18-24`）は「Provider name for `kind: "sso"`, the empty string for `kind: "email"`」の対応を **型でも実行時でも検査しない規約** と明示している（`reconstruct` は保存値を素通しする）。view はその `label` を唯一のユーザー向け文言として使うため、SSO 行の `label` が空のまま来ると `join("、")` の結果が「メールアドレスとパスワード、」のような空要素混じりの文字列になる。空集合（ログイン手段0件）にはわざわざ文言を用意しているのに、空ラベルには何も無いのが非対称。今は SSO の書き手が居ない（#12）ので顕在化しないが、顕在化するのは書き手が入った時点であり、その時に気付ける仕掛けが無い。
  - 提案: `case "sso"` を `credential.label === "" ? SSO_FALLBACK_LABEL : credential.label` のようにするか、`CredentialView` の SSO 側 `label` を非空であることが型で分かる形（空文字を許さないブランド、または `kind` との直和）にして、view が不正状態を受け取れないようにする。

#### カバレッジ

- 確認: `.thread/64/plan.md`, `.thread/64/review/triage-keys.md`, `apps/web/.dev.vars.example`, `apps/web/app/components/settings/CurrentUserPanel/index.tsx`, `apps/web/app/presentation/__tests__/currentUser.test.ts`, `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts`, `apps/web/app/presentation/__tests__/session.test.ts`, `apps/web/app/presentation/currentUser.ts`, `apps/web/app/presentation/session.ts`, `apps/web/wrangler.production.toml.tpl`, `apps/web/wrangler.staging.toml.tpl`, `docs/test.md`, `packages/core/src/adapters/cloudflare/doStubs.ts`, `packages/core/src/adapters/cloudflare/identityGateway.ts`, `packages/core/src/adapters/cloudflare/migrationGate.ts`, `packages/core/src/adapters/webcrypto/__tests__/hmacSessionCodec.test.ts`, `packages/core/src/adapters/webcrypto/hmacSessionCodec.ts`, `packages/core/src/application/__tests__/fakes.ts`, `packages/core/src/application/__tests__/fakes/fakeIdentityGateway.ts`, `packages/core/src/application/di/__tests__/requestContainerConfig.test.ts`, `packages/core/src/application/di/secrets.ts`, `packages/core/src/application/di/serverCloudflare.ts`, `packages/core/src/application/di/types.ts`, `packages/core/src/application/identity/__tests__/logout.test.ts`, `packages/core/src/application/identity/gateway.ts`, `packages/core/src/application/identity/getCurrentUser.ts`, `packages/core/src/application/identity/loginWithPassword.ts`, `packages/core/src/application/identity/registerWithPassword.ts`, `packages/core/src/application/identity/rpc.ts`, `packages/core/src/application/identity/view.ts`, `packages/core/src/application/ports/sessionCodec.ts`, `packages/core/src/domain/identity/entity.ts`, `vitest.config.d1.ts`, `vitest.config.do.ts`（34件）

  差分外で判断のために読んだもの: `apps/web/app/presentation/errorDisplay.ts`, `errorResponseMiddleware.ts`, `serverAction.ts`, `authState.ts`, `sessionCookie.ts`, `apps/web/app/routes/_app.tsx`, `apps/web/app/routes/_app/settings.tsx`, `apps/web/app/components/auth/{errorField.ts,LoginForm/action.ts,SignupForm/action.ts}`, `apps/web/app/components/settings/LogoutButton/action.ts`, `packages/core/src/adapters/cloudflare/rpcErrors.ts`, `docs/frontend_implementation_example.md`

- スキップ: `.thread/64/review/review-001-adapter.md`, `.thread/64/review/review-001-application.md`, `.thread/64/review/review-001-domain.md`, `.thread/64/review/review-001-presentation.md`, `.thread/64/review/review-001-spec.md`, `.thread/64/review/review-001.md`, `.thread/64/review/triage.md` — 前ラウンドのレビュー成果物（Phase 7 で削除）（7件）
- スキップ: `.thread/64/adr.md`, `.thread/64/progress.md`, `.thread/64/steps.md`, `.thread/64/testing.md` — 進行管理ドキュメントで、レビュー対象のコードではない（4件）
- スキップ: `docs/backend_implementation_example.md` — バックエンド実装例。presentation の記述を含まない（1件）
- スキップ: `packages/core/src/adapters/cloudflare/__tests__/helpers.ts`, `.../__tests__/migrationGate.integration.test.ts`, `.../__tests__/schema.integration.test.ts`, `.../crypto/__tests__/canonicalCipher.test.ts`, `.../crypto/__tests__/locatorDerivation.test.ts`, `.../crypto/canonicalCipher.ts`, `.../crypto/keyring.ts`, `.../crypto/locatorDerivation.ts`, `.../durableObjectBase.ts`, `.../identityDirectoryDurableObject.ts`, `.../schema/identityDirectory.ts`, `.../schema/plan.ts`, `.../schema/userData.ts`, `.../stores/__tests__/accountStore.integration.test.ts`, `.../stores/__tests__/credentialLocatorStore.integration.test.ts`, `.../stores/accountStore.ts`, `.../stores/credentialLocatorStore.ts`, `.../stores/credentialMappingStore.ts`, `.../stores/userSettingsRepository.ts`, `.../unitOfWork.ts`, `.../userDataDurableObject.ts` — Durable Object / 暗号プリミティブのアダプター実装。adapter 観点（22件のうち `doStubs.ts` / `identityGateway.ts` / `migrationGate.ts` は `NOT_INITIALIZED` の翻訳根拠として確認済み）（21件）
- スキップ: `packages/core/src/adapters/d1/__tests__/helpers.integration.test.ts`, `.../d1/__tests__/helpers.ts`, `.../d1/__tests__/unitOfWork.integration.test.ts`, `.../d1/__tests__/userRepository.integration.test.ts`, `.../d1/repositories/helpers.ts`, `.../d1/repositories/userRepository.ts`, `.../d1/unitOfWork.ts` — レガシー D1 アダプターの削除・整理。presentation から参照が無い（7件）
- スキップ: `packages/core/src/application/__tests__/helpers.ts`, `packages/core/src/application/execution/legacyUnitOfWork.ts`, `packages/core/src/application/execution/unitOfWork.ts`, `packages/core/src/application/identity/__tests__/getCurrentUser.integration.test.ts`, `.../identity/__tests__/helpers.ts`, `.../identity/__tests__/identity.integration.test.ts`, `.../identity/__tests__/loginWithPassword.integration.test.ts`, `.../identity/__tests__/loginWithPassword.test.ts`, `.../identity/__tests__/registerWithPassword.integration.test.ts`, `packages/core/src/application/identity/tuning.ts` — application 層のユースケース実装・統合テスト・運用値（10件）
- スキップ: `packages/core/src/domain/common/transactionalRepository.ts`, `packages/core/src/domain/identity/__tests__/entity.test.ts`, `packages/core/src/domain/identity/__tests__/valueObject.test.ts`, `packages/core/src/domain/identity/errorCode.ts`, `packages/core/src/domain/identity/ports/accountStore.ts`, `.../ports/credentialLocatorStore.ts`, `.../ports/credentialMappingRepository.ts`, `.../ports/userRepository.ts`, `.../ports/userSettingsRepository.ts`, `packages/core/src/domain/identity/valueObject.ts` — ドメイン層のポート契約・VO（`entity.ts` のみ `CredentialRef` の契約確認のため既読）（10件）
- スキップ: `spec/database/index.md`, `spec/domains/identity.md`, `spec/domains/index.md`, `spec/inventory/adapter.md`, `spec/inventory/domain.md`, `spec/inventory/test.md`, `spec/inventory/usecase.md`, `spec/rotation/index.md`, `spec/testcases/identity/getCurrentUser.md`, `spec/testcases/identity/registerWithPassword.md`, `spec/usecases/identity.md` — spec 台帳。spec 観点（11件）

合計: 確認 34件 + スキップ 71件 = 105件

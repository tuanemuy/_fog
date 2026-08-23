# Domain Review #006

**Round:** 6回目
**観点:** Domain
**対象:** PR #78 / Issue #64 / ベース `main`
**差分:** 累積 18751 行 / 変更ファイル 135 件

## Summary

**Blockers: 0 / Warnings: 0.**

本ラウンドの最重要点だった `Email` の canonical 化（末尾ドメインドットの畳みを punycode 変換の後へ移した変更）を、実際に値を入れて検証した。**不動点性は成立しており、別アドレスが同一 canonical へ潰れる経路も増えていない。** ASCII 経路の末尾ドット畳み・空ラベルの拒否も維持されている。spec（`spec/domains/identity.md` 手順6 / `spec/inventory/domain.md` の `DOM-identity-005`）は実装と一文単位で一致している。

ドメイン層のその他の観点も再確認した。

- **純度** — `packages/core/src/domain/` 配下に `fetch` / `crypto.*` / `Date.now()` は無く、レイヤー外への import は `@repo/core/lib/error` の2本だけである
- **同期契約** — `Promise` を返すのは `PasswordHasher.hash` / `verify` と `MailSender.sendPasswordResetMail` の3シグネチャ（列挙どおりの2ポート）だけである。UoW コンテキスト（`application/execution/unitOfWork.ts`）が import しているドメインポートは `AccountStore` / `CredentialLocatorStore` / `CredentialMapping*` / `UserSettingsRepository` の同期契約のみで、非同期ポートも stub factory も載っていない。`locatorDerivation` / `canonicalCipher` / `keyring` はポートではなくアダプター内部関数として閉じており、`spec/domains/index.md` の「例外は2つ」の列挙を開いていない
- **`instanceof` 不使用** — ドメイン配下の `instanceof` は `domain/__tests__/error.test.ts` の負の対照（別モジュールグラフで `instanceof` が効かないことを固定するテスト）4箇所のみである
- **ポート契約と実装の一致** — 4つの新規ストアはいずれもファクトリの戻り型にポート型を明示している（`createAccountStore(): AccountStore` 等）ので、メソッドの過不足は typecheck が捕まえる
- **実効的なテスト** — `packages/core/src/domain/identity` の単体テストを実行し、4 files / 97 tests すべて green を確認した
- **plan.md との整合** — AC-2 が要求する `AccountStore` 5メソッド（`find` / `advanceSessionEpoch` / `advanceResetVersion` / `initializeCallerBinding` / `beginDeletion`）は spec の宣言と1対1である。スコープ外（#12 の SSO / リセット、退会 saga 本体、#44 の鍵ローテーション）の実装がドメイン層へ紛れ込んでいる箇所は無い

「あれば良い」程度の改善提案は挙げない方針に従い、**指摘は0件である。**

## 不動点性・衝突の実測

`valueObject.ts` の `Email.create` と同一のロジックを切り出して実行した（Node / WHATWG URL は workerd と同じ UTS46 を使う）。

### 不動点（`canonical(canonical(x)) === canonical(x)`）

| 入力 | 1回目 | 2回目 | 判定 |
|---|---|---|---|
| `user@example.com` | `user@example.com` | `user@example.com` | OK |
| `user@example.com.` | `user@example.com` | `user@example.com` | OK（**ASCII 経路でも末尾ドットが落ちる**） |
| `User@EXAMPLE.COM.` | `user@example.com` | `user@example.com` | OK |
| `user@example.com。`(U+3002) | `user@example.com` | `user@example.com` | OK |
| `user@example.com｡`(U+FF61) | `user@example.com` | `user@example.com` | OK |
| `user@example.com．`(U+FF0E) | `user@example.com` | `user@example.com` | OK |
| `user@例え。テスト。` | `user@xn--r8jz45g.xn--zckzah` | 同左 | OK |
| `user@a｡b。c．d.` | `user@a.b.c.d` | 同左 | OK |
| `user@ß.com` | `user@xn--zca.com` | 同左 | OK |
| `user@İ.com` | `user@xn--i-9bb.com` | 同左 | OK |

構造的にも保証されている: `toAsciiDomain` が非 ASCII を通したときの戻り値 `URL.hostname` は必ず ASCII・小文字であり、`stripRootDot` の後は末尾ドットも無い。したがって2回目は `hasNonAscii` が false で URL 解析ごとスキップされ、NFKC も `toLowerCase` も ASCII 上では恒等写像になる。**52 入力を試して不動点が破れた例は 0 件である。**

### 空ラベルの拒否（維持されている）

`user@.` / `user@example.com..` / `user@example.com。。` / `user@。` / `user@｡` / `user@example.com．.` / `user@example.com.．` / `user@例え.com。.` — **すべて `InvalidEmail` で拒否**。`stripRootDot` が落とすのは1個だけで、落とした結果が空または依然 `.` 終わりなら拒否する形が効いている。

### 衝突（同一 canonical へ潰れる経路）

同じ canonical へ落ちたのは次の2群だけで、**どちらも「同じメールボックスの別綴り」である**（root ドットの4通りの綴り、全角英数、IDNA/UTS46 の写像）。**異なるアドレスが潰れる経路は増えていない。**

- `user@example.com` ← `user@example.com.` / `User@EXAMPLE.COM.` / `user@example.com。` / `user@example.com｡` / `user@example.com．` / `user@example。com` / `user@example。com。` / `user@ｅxample.com`
- `user@xn--r8jz45g.xn--zckzah` ← `user@例え.テスト` / `user@例え。テスト。` / `user@xn--r8jz45g.xn--zckzah`

なお `user@exä.com/x` / `user@exä.com:8080` は `url.href` の全量一致チェックで拒否されており、パス・ポートを吸い込んだ潰れは起きない。

### 変更前との差分の性質

変更前（畳みが punycode の前）は `user@example.com。` の canonical が `user@example.com.`（末尾ドット付き）になり、それ自身が不動点でなかった。**本ラウンドの変更はその穴を閉じただけで、新たに拒否が緩んだ入力は無い**（上の空ラベル群はすべて従来どおり拒否側）。

## Blockers

なし。

## Warnings

なし。

## カバレッジ（135件と1対1）

### 確認（19件）

- `packages/core/src/domain/identity/valueObject.ts` — `Email` canonical 化を実測検証。他 VO の brand / trim / 長さ規則も確認
- `packages/core/src/domain/identity/entity.ts` — `User` の不変条件（`assertHasLoginMethod`）、`reconstruct` が saga 中間状態を許す限界宣言、`RehydrationError` 包み
- `packages/core/src/domain/identity/errorCode.ts` — 発行元の無いコード2件に「今は発行元が無い」旨が1文で宣言済み
- `packages/core/src/domain/identity/ports/accountStore.ts` — 5メソッド。spec の宣言と一致。0行時の扱いがメソッドごとに固定されている
- `packages/core/src/domain/identity/ports/credentialLocatorStore.ts` — `record` の単調非減少・全世代適用、`advanceCredentialVersion` の非冪等性が契約として明文化
- `packages/core/src/domain/identity/ports/credentialMappingRepository.ts` — 読み1 + 書き6 + 報告1 の全数。呼び出し元0件の4操作の限界が明記
- `packages/core/src/domain/identity/ports/userSettingsRepository.ts` — `findById` を置かない理由、`save` が version 単独条件である理由
- `packages/core/src/domain/identity/ports/userRepository.ts`（削除）— 参照残り0件を grep で確認
- `packages/core/src/domain/common/transactionalRepository.ts` — `ExpectedVersion` の phantom brand、同期契約の理由
- `packages/core/src/domain/identity/__tests__/entity.test.ts` — 不変条件・no-op 遷移・rehydration の各分岐を実行して green
- `packages/core/src/domain/identity/__tests__/valueObject.test.ts` — 不動点・4区切り文字・空ラベル拒否・長さ2回判定を固定。green
- `spec/domains/identity.md` — 手順5〜8 / `AccountStore` / `CredentialLocatorStore` / 書き込み操作6つの節を実装と照合
- `spec/domains/index.md` — 同期契約の例外列挙（2つのまま）と、暗号処理が列挙を開かない旨の追記
- `spec/inventory/domain.md` — `DOM-identity-005` 他、ドメイン台帳行と実装シンボルの対応
- `packages/core/src/application/execution/unitOfWork.ts` — UoW コンテキストに非同期ポートが載っていないこと（同期契約の担保点）
- `packages/core/src/adapters/cloudflare/stores/accountStore.ts` — ポート型を戻り型に明示（契約適合が typecheck で縛られる）
- `packages/core/src/adapters/cloudflare/stores/credentialLocatorStore.ts` — 同上
- `packages/core/src/adapters/cloudflare/stores/credentialMappingStore.ts` — 同上（Reader / Writer / AttemptRecorder の3ファクトリ）
- `packages/core/src/adapters/cloudflare/stores/userSettingsRepository.ts` — 同上

### スキップ（116件）

- `.thread/64/**`（33件）— 作業記録。Phase 7 で削除・整理される
- 以下 83 件 — Adapter / Application / Presentation / Spec 観点の担当分であり、Domain 観点で見るべき記述を含まない（ポート契約との適合が問われる4ストアは上の「確認」へ引き上げ済み）

`apps/web/.dev.vars.example` / `apps/web/app/components/settings/CurrentUserPanel/index.tsx` / `apps/web/app/components/settings/__tests__/currentUserPanel.test.ts` / `apps/web/app/presentation/__tests__/currentUser.test.ts` / `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts` / `apps/web/app/presentation/__tests__/session.test.ts` / `apps/web/app/presentation/currentUser.ts` / `apps/web/app/presentation/session.ts` / `apps/web/wrangler.production.toml.tpl` / `apps/web/wrangler.staging.toml.tpl` / `docs/backend_implementation_example.md` / `docs/test.md` / `packages/core/src/adapters/cloudflare/__tests__/helpers.ts` / `packages/core/src/adapters/cloudflare/__tests__/migrationGate.integration.test.ts` / `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts` / `packages/core/src/adapters/cloudflare/crypto/__tests__/canonicalCipher.test.ts` / `packages/core/src/adapters/cloudflare/crypto/__tests__/keyring.test.ts` / `packages/core/src/adapters/cloudflare/crypto/__tests__/locatorDerivation.test.ts` / `packages/core/src/adapters/cloudflare/crypto/canonicalCipher.ts` / `packages/core/src/adapters/cloudflare/crypto/keyring.ts` / `packages/core/src/adapters/cloudflare/crypto/locatorDerivation.ts` / `packages/core/src/adapters/cloudflare/doStubs.ts` / `packages/core/src/adapters/cloudflare/durableObjectBase.ts` / `packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts` / `packages/core/src/adapters/cloudflare/identityGateway.ts` / `packages/core/src/adapters/cloudflare/migrationGate.ts` / `packages/core/src/adapters/cloudflare/schema/identityDirectory.ts` / `packages/core/src/adapters/cloudflare/schema/plan.ts` / `packages/core/src/adapters/cloudflare/schema/userData.ts` / `packages/core/src/adapters/cloudflare/stores/__tests__/accountStore.integration.test.ts` / `packages/core/src/adapters/cloudflare/stores/__tests__/credentialLocatorStore.integration.test.ts` / `packages/core/src/adapters/cloudflare/stores/__tests__/credentialMappingStore.integration.test.ts` / `packages/core/src/adapters/cloudflare/unitOfWork.ts` / `packages/core/src/adapters/cloudflare/userDataDurableObject.ts` / `packages/core/src/adapters/d1/__tests__/helpers.integration.test.ts` / `packages/core/src/adapters/d1/__tests__/helpers.ts` / `packages/core/src/adapters/d1/__tests__/unitOfWork.integration.test.ts` / `packages/core/src/adapters/d1/__tests__/userRepository.integration.test.ts` / `packages/core/src/adapters/d1/pendingBatch.ts` / `packages/core/src/adapters/d1/repositories/helpers.ts` / `packages/core/src/adapters/d1/repositories/userRepository.ts` / `packages/core/src/adapters/d1/schema.ts` / `packages/core/src/adapters/d1/unitOfWork.ts` / `packages/core/src/adapters/webcrypto/__tests__/hmacSessionCodec.test.ts` / `packages/core/src/adapters/webcrypto/__tests__/pbkdf2PasswordHasher.test.ts` / `packages/core/src/adapters/webcrypto/hmacSessionCodec.ts` / `packages/core/src/application/__tests__/fakes.ts` / `packages/core/src/application/__tests__/fakes/fakeIdentityGateway.ts` / `packages/core/src/application/__tests__/fakes/fakePasswordHasher.ts` / `packages/core/src/application/__tests__/helpers.ts` / `packages/core/src/application/di/__tests__/requestContainerConfig.test.ts` / `packages/core/src/application/di/secrets.ts` / `packages/core/src/application/di/serverCloudflare.ts` / `packages/core/src/application/di/types.ts` / `packages/core/src/application/execution/legacyUnitOfWork.ts` / `packages/core/src/application/identity/__tests__/getCurrentUser.integration.test.ts` / `packages/core/src/application/identity/__tests__/helpers.ts` / `packages/core/src/application/identity/__tests__/identity.integration.test.ts` / `packages/core/src/application/identity/__tests__/loginWithPassword.integration.test.ts` / `packages/core/src/application/identity/__tests__/loginWithPassword.test.ts` / `packages/core/src/application/identity/__tests__/logout.test.ts` / `packages/core/src/application/identity/__tests__/registerWithPassword.integration.test.ts` / `packages/core/src/application/identity/__tests__/tuning.test.ts` / `packages/core/src/application/identity/gateway.ts` / `packages/core/src/application/identity/getCurrentUser.ts` / `packages/core/src/application/identity/loginWithPassword.ts` / `packages/core/src/application/identity/registerWithPassword.ts` / `packages/core/src/application/identity/rpc.ts` / `packages/core/src/application/identity/tuning.ts` / `packages/core/src/application/identity/view.ts` / `packages/core/src/application/ports/sessionCodec.ts` / `spec/async/index.md` / `spec/database/index.md` / `spec/inventory/adapter.md` / `spec/inventory/test.md` / `spec/inventory/usecase.md` / `spec/rotation/index.md` / `spec/testcases/identity/getCurrentUser.md` / `spec/testcases/identity/loginWithPassword.md` / `spec/testcases/identity/registerWithPassword.md` / `spec/usecases/identity.md` / `vitest.config.d1.ts` / `vitest.config.do.ts`

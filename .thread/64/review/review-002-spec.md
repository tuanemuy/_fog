# Spec Review #002

**Date:** 2026-08-23
**Round:** 2回目

---

## Summary

- Blockers: 3
- Warnings: 5
- Verdict: **BLOCKED**

---

### Spec / ドキュメント整合性

#### Blockers

- **[B-001]** `docs/test.md`「Fake policy」の全数申告が本 PR で偽になっている
  - 場所: `docs/test.md:33`（"the following three are the only fakes"）/ `docs/test.md:37`（FakePasswordHasher の項）
  - 理由: 本 PR は `packages/core/src/application/__tests__/fakes/fakeIdentityGateway.ts`（`trippingIdentityGateway`）を追加し、`fakes.ts` からも re-export しているので、当該ディレクトリの fake は**4つ**である。docs/test.md はこの節を一切触らないまま「三つで全部」と断定しており、しかも直下で「fake を足してよい基準は `FakePasswordHasher` のケース（純粋な CPU-bound 変換）」「repositories / UoW の fake は意図的に持たない」と書いている。ゲートウェイの fake はどちらの条件にも当たらないので、**追加の可否を判断した根拠が文書のどこにも無い**状態になっている。加えて同じ段落の `FakePasswordHasher` の説明は「every suite using it asserts *no plaintext reached `users.password_hash`*」と書くが、identity の統合テストは DO 経路へ移り `users` へは1行も書かなくなった。等価の表明は `registerWithPassword.integration.test.ts:203`（`credential_mappings.password_verifier` に対する `not.toContain(PASSWORD)`）へ移っており、`users.password_hash` は削除された経路への参照である
  - 提案: (a) 4つ目の fake を列挙に加え、`FakePasswordHasher` 基準との関係（「ポートの全メソッドを踏むと落ちる tripwire であって振る舞いの代替ではない」など、実際に採った理由）を1文で書く。(b) `users.password_hash` を現在の表明先（`credential_mappings.password_verifier`）へ差し替え、「every suite using it」が事実かも併せて確認する

- **[B-002]** TC-getCurrentUser-007 の期待結果が実装と食い違ったまま、差分が spec ではなくテストのコメントに記録されている
  - 場所: `spec/testcases/identity/getCurrentUser.md:13` / `spec/inventory/test.md:130` / `spec/usecases/identity.md:693-696`（getCurrentUser エラーケース表）↔ `packages/core/src/application/identity/__tests__/getCurrentUser.integration.test.ts:150-168`
  - 理由: spec 3箇所はいずれも「セッションは有効だがユーザー不在 → `NotFoundError("USER_NOT_FOUND")`」と断定している。実装では未登録 `userId` は未初期化 User Data DO を指すので migration ゲートが先に `SystemError(NOT_INITIALIZED)` を返し（`migrationGate.ts:110-116`、`ADP-saga-gate-001` どおり）、`NotFoundError` 枝は「初期化済みだが `user_settings` 行が無い」場合にしか到達しない ——「`initialize-account` が両方を同じ `transactionSync` で書く」以上、その状態を作る経路は無い。テスト側はこのズレを認識しており、コードコメントで「The spec's expectation here is `NotFoundError(...)`, and the answer is a system error instead」と**明記したうえで** `SystemError`/`NOT_INITIALIZED` を assert している。CLAUDE.md は「コードが規則に追いついていない穴は、閉じるか issue tracker で追う。docs には記録しない」と定めており、これはその逆をやっている。AC-13「今回の実装で確定した内容と食い違う記述が残っていない」にも掛かる
  - 提案: 本 PR が確定させたのは実装側の答えなので、spec を現在形で直す —— `spec/testcases/identity/getCurrentUser.md` の当該行を「未初期化 DO を指す `userId` は `SystemError(NOT_INITIALIZED)`（ゲートが1行も読まずに拒否する）」へ、`spec/inventory/test.md` の TC-getCurrentUser-007 の PASS 条件を同じ内容へ、`spec/usecases/identity.md` のエラーケース表に同じ1行を足す。`NotFoundError("USER_NOT_FOUND")` を残すなら「初期化済みで設定行が無い場合」と射程を書き添える。そのうえでテスト側のコメントから「spec はこう言っているが実装はこう」という記述を落とす

- **[B-003]** 新設した `ADP-identity-034` の末尾の断定が、同じ PR の実装と逆を言っている
  - 場所: `spec/inventory/adapter.md:69`（`ADP-identity-034`）↔ `apps/web/app/presentation/currentUser.ts:52-72`
  - 理由: 台帳行は「未初期化の User Data DO に対する照合は…`SystemError` で戻る —— **署名は正しいが DO にアカウントが無いセッションは、失効ではなく基盤側の状態として現れる**」と書く。実装の `getCurrentUserId` は `SystemError(NotInitialized)` を捕まえて `null` を返し、JSDoc でも「a session that cannot name an account is a session, not a fault」と、**意図的に失効と区別できない形へ畳んでいる**。呼び出し元から見て「基盤側の状態として現れる」という台帳の断定は成立していない。同じ行の (iii)「失効の理由を呼び出し元へ返さない」とも、列挙が3つ（署名不正・期限切れ・世代不一致）のままで4つ目を扱っていない点で噛み合っていない。実装側の畳み込みは妥当な判断なので、直すべきは spec の側である
  - 提案: `ADP-identity-034` の末尾を実装に合わせる ——「DO 側は1行も書かずに `SystemError(NOT_INITIALIZED)` を返すが、**認証ミドルウェアはこれを `null` へ畳み、署名不正・期限切れ・世代不一致と区別しない**（アカウントの存否を呼び出し元へ出さないため）。畳むのは `NOT_INITIALIZED` だけで、他の `SystemError` は通す」。`spec/domains/identity.md:551` の (iii) の列挙にも同じ4つ目を足す（`startSession` 側は `SystemError(DataIntegrityError)` で落ちる非対称も1文で書けるとなお良い）

#### Warnings

- **[W-001]** `bucketCount` は2の冪、という必須条件が台帳にも構築時検査にも無い
  - 場所: `packages/core/src/adapters/cloudflare/crypto/locatorDerivation.ts:57-64` / `spec/inventory/adapter.md:67`（`ADP-identity-030`）/ `:69`（`ADP-identity-032`）/ `crypto/keyring.ts:118-121`
  - 理由: 実装の JSDoc は「**`bucketCount` has to be a power of two**」と必須条件として断定している（`2^32` の剰余なので、他の値では先頭 bucket に偏る）。しかし `ADP-identity-030` の bucket 番号の規則にも `ADP-identity-032`（keyring の構築時検査の要点）にもこの条件は無く、`createMappingKeyring` は `bucketCount >= 1` の整数しか見ない。単体テストも `bucketCount = 8` を「a power of two, like every real count」とコメントで断るだけで、2の冪でない値を拒むことは固定していない。`INITIAL_DIRECTORY_BUCKET_COUNT = 16` なので現状は成立しているが、世代を足す側（#67）はこの条件を spec からもコードからも読めない
  - 提案: `ADP-identity-032` に「`bucketCount` は2の冪であることを構築時に検査する」を足し、`createMappingKeyring` にその検査を1行入れる（型でも lint でも守れない条件なので、検査かテストのどちらかが要る）。検査を入れないなら、`ADP-identity-030` に限界として1文で書く

- **[W-002]** `docs/backend_implementation_example.md` の `d1/` の記述が、呼び出し元0件で残った `pendingBatch.ts` を含んでいない
  - 場所: `docs/backend_implementation_example.md:59`（`d1/  driver-error classification + the schema its integration tests pin`）
  - 理由: `d1/unitOfWork.ts` と `d1/repositories/userRepository.ts` が消えた結果、`packages/core/src/adapters/d1/pendingBatch.ts` は import 元が1つも無い（テストからも参照されていない）。ドキュメントの新しい1行は d1 に残るものを「ドライバ例外の翻訳と、統合テストが固定するスキーマ」の2つと言い切っているので、実物と一致していない。`packages/core/src/adapters/d1/schema.ts:99` のコメントも「the OCC handler in `PendingBatch`」と、もはや誰も動かさない機構を現在形で説明している
  - 提案: `pendingBatch.ts` を落として記述どおりにする（`_occ_guard` の CHECK 自体は schema に残るので統合テストは通る）。残すなら、その1行に「+ the deferred-batch buffer, currently without a caller」と限界を添え、`schema.ts:99` のコメントも合わせる

- **[W-003]** 濫用抑止の規則 ii（時間減衰）の起点が spec と実装でずれている
  - 場所: `spec/domains/identity.md:417` / `spec/inventory/domain.md:39`（`DOM-identity-036`）↔ `packages/core/src/application/identity/loginWithPassword.ts:118-131`
  - 理由: spec は両方とも「**最後の失敗からの経過時間**に応じて `failedAttempts` を減らす」と書く。実装 `effectiveFailedAttempts` は `nextAttemptAllowedAt` を起点に減衰を数える。閾値未満の失敗ではこの2つは一致するが（`waitMs = 0` なので `nextAttemptAllowedAt = 失敗時刻`）、閾値を超えてロックアウトが載った後は「ロックアウト明け」が起点になり、spec が言う起点より遅れる。実装のほうが厳しい方向なので実害は小さいが、正本の断定が成立していない
  - 提案: どちらかに寄せる。実装を正とするなら spec の規則 ii を「最後に**次の試行が許された時刻**からの経過時間」へ直す（`ADP-identity-041` の限界の記述とも整合する）。spec を正とするなら実装の起点を最終失敗時刻へ変える —— ただしその値を持つ列が無いので、実質は spec 側を直すほうが自然である

- **[W-004]** `spec/rotation/index.md` に「`.dev.vars.example` への追記は実装が担う」という委譲表現が残っている
  - 場所: `spec/rotation/index.md:42` / `spec/inventory/adapter.md:181`（`ADP-rotation-commitments-001`）
  - 理由: spec は現在形で「あるべき姿」を断定し、委譲表現を残さない規約である。本 PR は `IDENTITY_MAIL_ENCRYPTION_KEY` の帰属を実際に `.dev.vars.example` へ書き、`ADP-identity-032` では「鍵の帰属は `.dev.vars.example` が持つ」と正しい現在形で書いている。同じ事柄について、鍵ローテーション側だけ「追記は実装が担う」という未完了の指示が残っている状態になっている
  - 提案: 2箇所とも「鍵の帰属（どの Worker がどの鍵を持つか）の正本は `apps/web/.dev.vars.example` である」という現在形へ書き換える（コミットメント変数がまだ無いことは、その事実として別に書けば足りる）

- **[W-005]** 削除済みテストファイルへの参照が1件残っている
  - 場所: `packages/core/src/adapters/webcrypto/__tests__/pbkdf2PasswordHasher.test.ts:314`
  - 理由: コメントが `identity.integration.test.ts` の中の assertion を名指ししているが、そのファイルは本 PR で削除され、内容は `loginWithPassword.integration.test.ts` / `registerWithPassword.integration.test.ts` へ分かれた。読み手が辿れない
  - 提案: 移った先のファイル名へ差し替える

#### 良かった点（記録のみ、対応不要）

- `ADP-identity-030`〜`041` は既存の採番規則（`ADP-identity-029` の次から連番・欠番なし・重複なし）と粒度（1行1ポートメソッド / 1機構）を踏襲しており、`DOM-identity-054`〜`056` との相互参照も両方向で解決する。`spec/database/index.md` の「読み書きする口は UoW コンテキストの3メンバーで全数」「書き込み経路は 6 + 1 = 7 つ」は、`application/execution/unitOfWork.ts:171-173` の3メンバーと `credentialMappingStore.ts` の6 + 1メソッドに1対1で対応しており、`credential_mappings` を触る非テストコードは schema / store / 型定義だけである（全数の主張が実際に全数）
- 4表の DDL（`account` / `user_settings` / `credential_locators` / `credential_mappings`）は列・NOT NULL・CHECK・索引名・複合 PK まで `spec/database/index.md` の記述と一致する。`cm_credential_id_uq` / `cm_user_idx` / `cm_reservation_idx` / `cl_hmac_uq` の4本だけが名前つきで作られている点も含めて一致
- `spec/rotation/index.md`「初期状態 — 単一世代」は、退化する規則を列挙したうえで「単一世代は鍵をローテーションできる状態ではない」を**限界として明示**し、そのうえで型側の2条件（keyring を単一値にしない・導出関数が `generation` を返す）を課している。実装（`keyring.ts` の `entries` 配列、`DerivedLocator.generation`）がその2条件を満たしている
- `spec/testcases/identity/` の追記は既存の `#L{n}` 参照を1つも壊していない（`registerWithPassword.md` は L17 / L20 を同じ行番号のまま差し替え、新規行は末尾の L24。`getCurrentUser.md` は L18）
- 秘密の帰属は正しい —— `DIRECTORY_ROUTING_SECRET`（写像鍵）は request Worker、`IDENTITY_MAIL_ENCRYPTION_KEY`（canonical の暗号鍵）は state Worker で、`.dev.vars.example` の表・`wrangler secret put` の行・両 tpl の手順・`vitest.config.do.ts` の bindings がすべて同じ帰属を言っている。下限32文字も `secrets.ts` / `keyring.ts` の実検査と一致する

#### カバレッジ

- 確認（spec / docs / 設定）: `spec/database/index.md`, `spec/domains/identity.md`, `spec/domains/index.md`, `spec/inventory/adapter.md`, `spec/inventory/domain.md`, `spec/inventory/test.md`, `spec/inventory/usecase.md`, `spec/rotation/index.md`, `spec/testcases/identity/getCurrentUser.md`, `spec/testcases/identity/registerWithPassword.md`, `spec/usecases/identity.md`, `docs/backend_implementation_example.md`, `docs/test.md`, `apps/web/.dev.vars.example`, `apps/web/wrangler.production.toml.tpl`, `apps/web/wrangler.staging.toml.tpl`, `vitest.config.d1.ts`, `vitest.config.do.ts`（18件）
- 確認（spec の断定との突き合わせのために読んだ実装）: `packages/core/src/adapters/cloudflare/crypto/keyring.ts`, `.../crypto/locatorDerivation.ts`, `.../crypto/canonicalCipher.ts`, `.../crypto/__tests__/locatorDerivation.test.ts`, `.../identityGateway.ts`, `.../migrationGate.ts`, `.../schema/identityDirectory.ts`, `.../schema/userData.ts`, `.../stores/credentialMappingStore.ts`, `.../stores/credentialLocatorStore.ts`, `packages/core/src/application/execution/unitOfWork.ts`, `.../di/secrets.ts`, `.../identity/rpc.ts`, `.../identity/tuning.ts`, `.../identity/loginWithPassword.ts`, `.../identity/registerWithPassword.ts`, `.../identity/getCurrentUser.ts`, `.../identity/view.ts`, `.../application/__tests__/fakes.ts`, `.../application/__tests__/fakes/fakeIdentityGateway.ts`, `.../identity/__tests__/helpers.ts`, `.../identity/__tests__/getCurrentUser.integration.test.ts`, `.../identity/__tests__/registerWithPassword.integration.test.ts`, `apps/web/app/presentation/currentUser.ts`, `apps/web/app/presentation/session.ts`, `packages/core/src/adapters/d1/repositories/helpers.ts`（26件）
- 確認（存在・参照の妥当性のみ。削除・移設が spec / docs の記述と矛盾しないかを確認した）: `packages/core/src/adapters/d1/__tests__/unitOfWork.integration.test.ts`(D), `.../d1/__tests__/userRepository.integration.test.ts`(D), `.../d1/repositories/userRepository.ts`(D), `.../d1/unitOfWork.ts`(D), `packages/core/src/application/__tests__/helpers.ts`(D), `.../application/execution/legacyUnitOfWork.ts`(D), `.../identity/__tests__/identity.integration.test.ts`(D), `packages/core/src/domain/identity/ports/userRepository.ts`(D)（8件）
- スキップ: `.thread/64/review/`（`review-001-adapter.md` / `review-001-application.md` / `review-001-domain.md` / `review-001-presentation.md` / `review-001-spec.md` / `review-001.md` / `triage.md` / `triage-keys.md`）—— 前ラウンドのレビュー成果物（8件。`triage-keys.md` は既出判定のために読んだが指摘対象外）
- スキップ: `.thread/64/adr.md`, `.thread/64/plan.md`, `.thread/64/progress.md`, `.thread/64/steps.md`, `.thread/64/testing.md` —— 作業スレッドの計画・記録であって spec / docs の成果物ではない（`plan.md` は受け入れ基準の判定基準として読んだ）（5件）
- スキップ: `apps/web/app/components/settings/CurrentUserPanel/index.tsx`, `apps/web/app/presentation/__tests__/currentUser.test.ts`, `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts`, `apps/web/app/presentation/__tests__/session.test.ts` —— presentation の実装・テストで、spec 側の断定（`ADP-identity-034`）との突き合わせは `currentUser.ts` / `session.ts` 本体で足りる（4件）
- スキップ: `packages/core/src/adapters/cloudflare/__tests__/helpers.ts`, `.../__tests__/migrationGate.integration.test.ts`, `.../__tests__/schema.integration.test.ts`, `.../crypto/__tests__/canonicalCipher.test.ts`, `.../stores/__tests__/accountStore.integration.test.ts`, `.../stores/__tests__/credentialLocatorStore.integration.test.ts`, `.../d1/__tests__/helpers.integration.test.ts`, `.../d1/__tests__/helpers.ts`, `.../webcrypto/__tests__/hmacSessionCodec.test.ts`, `packages/core/src/application/di/__tests__/requestContainerConfig.test.ts`, `.../identity/__tests__/loginWithPassword.integration.test.ts`, `.../identity/__tests__/loginWithPassword.test.ts`, `.../identity/__tests__/logout.test.ts`, `packages/core/src/domain/identity/__tests__/entity.test.ts`, `.../domain/identity/__tests__/valueObject.test.ts` —— テスト実装の妥当性はテスト観点の担当。spec 側の TC 定義との対応は `spec/inventory/test.md` と `spec/testcases/identity/` の側から確認済み（15件）
- スキップ: `packages/core/src/adapters/cloudflare/doStubs.ts`, `.../durableObjectBase.ts`, `.../identityDirectoryDurableObject.ts`, `.../userDataDurableObject.ts`, `.../schema/plan.ts`, `.../stores/accountStore.ts`, `.../stores/userSettingsRepository.ts`, `.../unitOfWork.ts`, `.../webcrypto/hmacSessionCodec.ts`, `packages/core/src/application/di/serverCloudflare.ts`, `.../di/types.ts`, `.../identity/gateway.ts`, `.../application/ports/sessionCodec.ts`, `packages/core/src/domain/common/transactionalRepository.ts`, `.../domain/identity/entity.ts`, `.../domain/identity/errorCode.ts`, `.../domain/identity/ports/accountStore.ts`, `.../domain/identity/ports/credentialLocatorStore.ts`, `.../domain/identity/ports/credentialMappingRepository.ts`, `.../domain/identity/ports/userSettingsRepository.ts`, `.../domain/identity/valueObject.ts` —— 対応する台帳行（`ADP-identity-001`〜`003` / `018`〜`029` / `033`、`DOM-identity-001` / `018`〜`020` / `035`〜`044` / `054`〜`056`）の有無と名前・メソッド数の対応は確認済みで、内部実装の正しさは各層の観点の担当（21件）

合計 18 + 26 + 8 + 8 + 5 + 4 + 15 + 21 = 105件（変更ファイル一覧と一致）

# Domain Review #001

**Date:** 2026-08-23
**Round:** 1回目

---

## Summary

- Blockers: 0
- Warnings: 10
- Verdict: **APPROVED**

---

## 前提と読み方

判定基準は `CLAUDE.md`（特に「Make illegal states unrepresentable」「Domain: No I/O, no framework, no ambient time / id generation」「ポートの同期契約は `PasswordHasher` / `MailSender` の2件が全数」「Any guarantee written in docs needs a test or a type」）、`spec/domains/identity.md`、`spec/inventory/domain.md`、および `.thread/64/plan.md` の受け入れ基準である。

### 良かった点（指摘ではない）

観点の中心である「ドメイン層の純度」は守られている。

- `domain/identity/` 配下の追加・変更ファイルは**すべて型と純関数のみ**で、`crypto` / `fetch` / `Date.now()` / ID 採番のいずれにも触れていない。`now` は引数で受け、`credentialId` は呼び出し元が採番した値を `CredentialId.create` で検証するだけである
- **新設した3ポート（`AccountStore` / `CredentialLocatorStore` / `CredentialMappingRepository`・`CredentialMappingReader`・`CredentialMappingWriter`・`CredentialAttemptRecorder`）と `UserSettingsRepository` はすべて同期契約**で、`Promise` を返すメソッドは1つも増えていない（`grep -rn Promise packages/core/src/domain/` の残りは `passwordHasher` / `mailSender` / 後述 W-008 の `TransactionalRepository` だけ）。非同期が必要な `IdentityGateway` は application 層に置かれ、JSDoc で「ドメインポートではない」ことが明言されている。**enumeration を開いていない**という plan の前提は守られている
- 濫用抑止の規則 i / ii（天井・減衰）が `loginWithPassword.ts` の純関数（`effectiveFailedAttempts` / `failureOutcome`）に切り出され、規則 iii が「呼ばない」ことで守られている。境界値・天井・減衰の合成が `loginWithPassword.test.ts` の6ケースで実測されており、アサーションは形骸化していない
- ドメインエラーがユースケース境界で再翻訳されていない。`loginWithPassword` の `INVALID_CREDENTIALS` への統一は**その意図が spec に明記された例外**であり、8経路の `toSerialized()` を相互比較する統合テスト（TC-loginWithPassword-008）が実効的に守っている
- `instanceof` によるエラー判定は1件も増えていない（新規コードはすべて `isSystemError` / `isValidationError` / `isRehydrationError` / `isConflictError` の構造ガード）
- ドメインポートの契約のうち**実装裁量に落ちやすい2つ**（`record` の単調非減少が全行の最大に対して取られること、`advanceCredentialVersion` が前進後の値を返すこと）が `stores/__tests__/credentialLocatorStore.integration.test.ts` / `accountStore.integration.test.ts` で個別に固定されている。「no-op にしてはならない」まで独立したケースになっているのは良い
- 弁明・修正経緯の類のコメントは見当たらない。JSDoc は「なぜ」と「限界」に寄っており、規約どおりである

---

### Domain

#### Blockers

なし

#### Warnings

- **[W-001]** `User` の不変条件「`usableForLogin` が真の要素が1件以上」が型にも実行時にも存在しない
  - 場所: `packages/core/src/domain/identity/entity.ts:47-54`, `:73-86`
  - 理由: `spec/domains/identity.md` L124 は「`credentials` は常に1件以上で、**そのうち少なくとも1件は `usableForLogin: true`**」を不変条件として立て、数え方（`usableForLogin` が真の要素の `credentialId` の異なり数）まで規定している。実装の `assertNonEmpty` は `length === 0` しか見ないので、`User.registerWithSso({ id, credentials: [{ ...email, usableForLogin: false }] })` が**ログイン手段を1つも持たないユーザー**を作れてしまう。これはまさに CLAUDE.md の「illegal states を型で表現不能にする」が対象にしている形である。`registerWithSso` は本 Issue のスコープ外（#12）だが、**本 PR がこの関数を書き換えている**以上、書き換え後の形が不変条件を1つ落としていることは指摘対象になる
  - 提案: `assertNonEmpty` を「非空 **かつ** `usableForLogin` が真の `credentialId` が1つ以上」を見る `assertHasLoginMethod` に置き換える（`removeCredential` が来たときにそのまま再利用できる）。数え方は spec と同じく `new Set(credentials.filter(c => c.usableForLogin).map(c => c.credentialId)).size >= 1` にする

- **[W-002]** `IdentityErrorCode.LastCredentialRemoval` が「解除」ではなく「生成時の空集合」に流用されている／`addCredential` / `removeCredential` が未実装
  - 場所: `packages/core/src/domain/identity/entity.ts:49-52`, `packages/core/src/domain/identity/errorCode.ts:12`
  - 理由: `DOM-identity-001` はこのコードを **`removeCredential` の「解除後に `usableForLogin` が真の要素が残らない」**に束縛している（`spec/inventory/domain.md` L9）。いま同じコードが「ユーザーは1件以上のクレデンシャルを持つ」という別条件に付いており、`removeCredential` が実装された時点で1つのコードが2つの意味を持つ。呼び出し元・テストはこの2つを区別できない。加えて `DOM-identity-001` は5ファクトリ（`registerWithPassword` / `registerWithSso` / `addCredential` / `removeCredential` / `changeTrashRetentionDays`）を列挙しているが、実装は3つである。純関数2つ分なので #12 を待つ理由が構造的にあるわけではない
  - 提案: どちらかにする — (a) `addCredential` / `removeCredential` を本 PR で置き、`LastCredentialRemoval` を `removeCredential` 側に返す（W-001 の判定と共有できる）、(b) 生成時のチェックには別コード（例 `EmptyCredentialSet`）を起こし、`LastCredentialRemoval` は解除用に空けておいたうえで、2ファクトリ未実装が #12 で閉じることを Issue 側に残す（`CLAUDE.md`「gap は closed か issue tracker に tracked、docs には記録しない」）

- **[W-003]** `UserSettingsRepository.insert(user)` が `user.credentials` を書かないので、集約の一部が黙って捨てられる
  - 場所: `packages/core/src/adapters/cloudflare/stores/userSettingsRepository.ts:44-66`, `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`（`initializeAccount`）
  - 理由: `User.credentials` は `credential_locators` の射影なので**書かないこと自体は spec どおり**である。しかし `insert(user: User)` という signature は「渡した集約が丸ごと永続化される」と読める。実際には phase 2 で作った `User` の `credentials` は `account` にも `user_settings` にも落ちず、phase 4 の `recordCredentialLocator`（別引数・別トランザクション）で初めて行になる。したがって `User.registerWithPassword` に渡した `credential` と、`credential_locators` に実際に載る値が食い違っても**型でもテストでも検出できない**（いまは同じ usecase の同じローカル変数なので一致しているだけである）。`initializeAccount` 側で `User` を組む唯一の実効は `UserId.create` の検証と `operations.payload` の材料であり、その意図が signature に現れていない
  - 提案: `insert` が受ける型を `Omit<User, "credentials">`（または `UserSettings` 相当の型）にして「この口はクレデンシャルを書かない」を型に出す。少なくとも `insert` の JSDoc に「`credentials` は読まない。射影元は `credential_locators` であり、書き手は `CredentialLocatorStore.record` だけである」と限界を明記する

- **[W-004]** `ReserveCredentialParams.usableForLogin` / `ActivateReservationParams.usableForLogin` が唯一の実装で完全に無視されている（dead contract field）
  - 場所: `packages/core/src/domain/identity/ports/credentialMappingRepository.ts`（`ReserveCredentialParams` / `ActivateReservationParams`）, `packages/core/src/adapters/cloudflare/stores/credentialMappingStore.ts:158-241`（`reserveCredential` / `activateReservation` の SQL 束縛）
  - 理由: `credential_mappings` には `usable_for_login` 列が無く（導出）、実装の SQL はこの引数を1つも束縛していない。spec は「引数の値は**逆引き（`CredentialLocatorStore.record`）へ運ぶためのもの**」と説明しているが、実装ではこの2つのメソッドは値をどこへも運ばず、逆引きに載る値は `registerWithPassword` が `recordCredentialLocator` へ**別途**渡している。結果として「同じ判定が両側で一致する」ことを保証する主体が居らず、片方だけ変えても型・テスト・実行時のどれも赤くならない。ポート契約に「効果を持たない引数」が2つ残るのは、契約の読み手を誤らせる
  - 提案: (a) 引数を落として `usableForLogin` の伝搬を `recordCredentialLocator` 一本に固定する（spec 側の文面も「運ぶ」から「逆引きへは記録側が渡す」へ直す）、または (b) 実装が実際に運ぶ形にする（現構成では DO をまたぐので (a) が素直）。どちらにせよ「引数は受け取るが無視する」状態を残さない

- **[W-005]** `CredentialMappingRepository` は実装も参照も0件で、「2つの実装の対で満たす」は散文だけが担保している
  - 場所: `packages/core/src/domain/identity/ports/credentialMappingRepository.ts:106-120`
  - 理由: `grep` の結果、この interface を `implements` / 型注釈で参照するコードは存在せず、JSDoc からの `{@link}` だけが残っている。契約は `IdentityGateway.findEmailCredentialForLogin`（request Worker 側）と `CredentialMappingReader.findByLocator`（bucket 側）の対で満たされる建て付けだが、**対が契約を満たすことを型が検査していない**。`findBySsoIdentity` に至っては対の request Worker 側が存在しない（#12）。CLAUDE.md「Any guarantee written in `CLAUDE.md` or `docs/` needs either a test or a type that fails when it breaks, or its limit stated alongside it in its own sentence」に照らすと、限界が JSDoc 中の説明に溶けており独立した文になっていない
  - 提案: JSDoc に「**限界: この interface を実装する型は存在しない。対応が破れても型は赤くならない**」を独立した文で置く。加えて、対のどちらかを消したら落ちるテスト（例: `findByLocator` + gateway の組で canonical → 行が引けることを assert する既存の統合テストに、この契約の名前で1ケース紐づける）を1本足すと、散文以外の担保になる

- **[W-006]** `CredentialRef.kind` が `CredentialKind` を再定義しており、`label` / `usableForLogin` の値域規則が型に出ていない
  - 場所: `packages/core/src/domain/identity/entity.ts:14-25`
  - 理由: 同じ `"email" | "sso"` が `ports/credentialMappingRepository.ts` の `CredentialKind` と `entity.ts` の `CredentialRef.kind` に二重定義されている（`CredentialLocator` は前者を import している）。加えて JSDoc が規則として書いている「`kind: "sso"` なら `label` は provider 名 / `kind: "email"` なら空文字」「`kind: "sso"` の `usableForLogin` は常に true」は型でも実行時でも検査されない。`reconstruct` も `label` / `usableForLogin` を素通しする
  - 提案: `CredentialRef.kind` を `CredentialKind` の import に統一する。値域規則は判別可能ユニオン（`{ kind: "email"; label: ""; usableForLogin: boolean } | { kind: "sso"; label: string; usableForLogin: true }`）で表現できる形なので、illegal state を減らす選択肢として検討する（採らないなら JSDoc の「規則」を「規約であり検査されない」と書き換える）

- **[W-007]** `loginWithPassword` が保存済み検証材料を `PasswordHash.create` で組み直しており、ドリフト時に `BusinessRuleError` が「全経路同一の応答」保証を破って外へ出る
  - 場所: `packages/core/src/application/identity/loginWithPassword.ts`（`PasswordHash.create(row.verifier)` の行）
  - 理由: `verifiableRow` は `passwordVerifier === null` しか見ないので、`password_verifier = ''` のような行は非 null として通り、`PasswordHash.create("")` が `BusinessRuleError(InvalidPasswordHash)` を投げる。この関数の JSDoc は「Every way this can fail … produces the identical `ValidationError("INVALID_CREDENTIALS")`」と宣言しており、その保証が破れる。値の出所は**保存済みの行**なので、ドメインの規約（fresh input の失敗 = `BusinessRuleError` / 保存済み行の失敗 = `RehydrationError` → `SystemError(DataIntegrityError)`）とも向きが逆である。TC-loginWithPassword-010 が `credential_id = ''` のドリフトを `SystemError` に落としているのと対称になっていない
  - 提案: 検証材料の非空検査を `credentialMappingStore.toRecord`（行を読む側、`integrity(...)` を持つ文脈）へ寄せて `SystemError(DataIntegrityError)` に倒すか、`verifiableRow` の判定を「非 null かつ非空」にして残りをダミー材料経路へ落とす。usecase 側で保存済み値から VO を再構築しない形にするのが本筋である

- **[W-008]** `TransactionalRepository` が依然として `Promise` 契約であり、`CLAUDE.md` の明文と矛盾したまま実装0件になった
  - 場所: `packages/core/src/domain/common/transactionalRepository.ts:57-64`（差分外）
  - 理由: `CLAUDE.md`「Reference runtime」は「Domain port contracts are synchronous — **`TransactionalRepository` and the repositories return values, not promises**」と書いているが、当の interface の4メソッドはすべて `Promise` を返す。本 PR は `UserRepository` / `LegacyUnitOfWorkProvider` / `D1UnitOfWorkProvider` を消して**非同期リポジトリの最後の利用者を除去した**ので、いまこの型を参照するのは新設 `userSettingsRepository.ts` の JSDoc（「同じ OCC 規約に従うが extend はしない」）だけであり、実装も継承も0件である。CLAUDE.md に書かれた保証が型で偽になっている状態が残る
  - 提案: 本 PR の射程に含めてよい変更として、`TransactionalRepository` の4メソッドを同期契約へ揃える（実装0件なので破壊対象が無い）。射程に入れないなら、CLAUDE.md の当該文を実態に合わせて直すか、Issue として tracked にする（docs に「まだ非同期である」と書き足すのは `CLAUDE.md` の「gap を docs に記録しない」に反する）

- **[W-009]** `IdentityErrorCode.InvalidSsoProviderSubject` が本 PR で参照0件になった
  - 場所: `packages/core/src/domain/identity/errorCode.ts:8`
  - 理由: 唯一の使用箇所だった `createProviderSubject`（旧 `entity.ts`）が削除された。エラーコードの列挙はドメイン契約の一部（`spec/inventory/domain.md` の各行が参照する）なので、参照0件のコードが混じると「どのコードが生きているか」を読む材料が濁る。`InvalidPasswordHash` は W-007 の経路で生きているが、こちらは復活予定が `linkSsoCredential`（#12）にしか無い
  - 提案: #12 で復活する前提なら「**現在の発行者は0件で、SSO 主体の検証が戻るときに再び使う**」と1行の JSDoc を添える。予定が無いなら削除する

- **[W-010]** 新設 VO `CredentialId` に直接の単体テストが無く、trim 挙動が固定されていない
  - 場所: `packages/core/src/domain/identity/valueObject.ts:38-64`, `packages/core/src/domain/identity/__tests__/valueObject.test.ts`（追加なし）
  - 理由: `DOM-identity-034` が起こした新しい値オブジェクトだが、`valueObject.test.ts` / `valueObject.property.test.ts` にケースが追加されていない。間接的な担保は `entity.test.ts` の「credential with an empty id → RehydrationError」1件だけで、**trim して返す**という挙動（同じ論理値が2つの DO で別の文字列になりうるかを決める）は誰も assert していない。他の VO（`UserId` / `Email` / `TrashRetentionDays`）は同ファイルで個別に固定されているので、扱いが非対称でもある
  - 提案: `valueObject.test.ts` に `CredentialId` の3ケース（空文字・空白のみ → `BusinessRuleError(InvalidCredentialId)`、前後空白が trim される、ブランドが剥がれない）を足す

---

## 受け入れ基準の確認（Domain 観点に関わる分）

| # | 判定 | 根拠 |
|---|---|---|
| AC-2（`AccountStore` 5メソッド / `DOM-identity-040`） | **満たす** | `domain/identity/ports/accountStore.ts` が `find` / `advanceSessionEpoch` / `advanceResetVersion` / `initializeCallerBinding` / `beginDeletion` の5つで、`advanceResetVersion` は前進**後**の値を返す（`RETURNING` を同一文で読み、`accountStore.integration.test.ts` の "returns the reset generation after the advance, not before it" が固定） |
| AC-4（到達性検査） | **満たす** | 検査は `credentialId` だけを見て `generation` を含めず、`credentialVersion` 一致を要求する。TC-012 / 013 / 017 が locator 削除・版ずらし・2世代並存で実測している |
| AC-5（1件だけ復号） | **満たす** | `IdentityGateway` に一括復号の口が無く、`readCanonicalForUser` は `userId` で束縛。「canonical を返す口は1本だけ」を列挙で assert するテストがある |
| AC-9（`sessionEpoch` 失効） | **満たす** | トークン payload に `epoch` が入り、`getCurrentUserId` が `account.sessionEpoch > verified.sessionEpoch` で `null`。理由は返らない（3経路すべて `null`）。`hmacSessionCodec.ts` の「Stateless by design」JSDoc も同時に訂正されている（plan のリスク項目どおり） |
| AC-13（spec と実装の一致） | **概ね満たす（W-001 / W-002 が残差）** | `DOM-identity-054` / `055` / `056` と `ADP-identity-030`〜`034` が追加され、`findByCredentialId` の最新世代規則・射影の重複畳み込みも spec に落ちている。一方 `DOM-identity-001` の「1件以上 + `usableForLogin` が真が1件以上」「5ファクトリ」は実装が追いついておらず、spec 側にも限界が書かれていない |

**スコープ逸脱は Domain 観点では見当たらない。** `changePassword`（旧 `User.changePassword`）の削除は `spec/domains/identity.md` の「パスワードの変更・リセットは本エンティティの遷移ではない」に沿った除去であり、`beginCredentialChange` / `promoteVerifier` は契約のみで書き手を持たないこと（呼び出し元0件）が JSDoc に限界として明記されている。

---

## `reconstruct` の緩和について（指摘ではなく確認）

`User.reconstruct` が「1件以上」を検査しない判断は妥当と読んだ。登録 saga の phase 2〜4 のあいだ `credential_locators` は空であり、そこを `SystemError` にすると**正常な中間状態が障害になる**。限界が独立した文で JSDoc に書かれ、「accepts a row with no credential yet」のテストが意図を固定しているので、`CLAUDE.md` の「limit stated alongside it in its own sentence」を満たしている。ただしこの緩和により、`User` 集約の不変条件を実効的に守れる場所は**ファクトリだけ**になった — W-001 / W-003 はその帰結として重く読むべきである。

---

### カバレッジ

一覧は 92 行あった（タスク文の「91件」と1件ずれる）。以下は一覧と 1 対 1 で対応し、確認 50 + スキップ 42 = 92 である。

- 確認: `.thread/64/plan.md`, `apps/web/app/presentation/currentUser.ts`, `apps/web/app/presentation/session.ts`, `docs/backend_implementation_example.md`, `docs/test.md`, `packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts`, `packages/core/src/adapters/cloudflare/identityGateway.ts`, `packages/core/src/adapters/cloudflare/schema/userData.ts`, `packages/core/src/adapters/cloudflare/stores/__tests__/accountStore.integration.test.ts`, `packages/core/src/adapters/cloudflare/stores/__tests__/credentialLocatorStore.integration.test.ts`, `packages/core/src/adapters/cloudflare/stores/accountStore.ts`, `packages/core/src/adapters/cloudflare/stores/credentialLocatorStore.ts`, `packages/core/src/adapters/cloudflare/stores/credentialMappingStore.ts`, `packages/core/src/adapters/cloudflare/stores/userSettingsRepository.ts`, `packages/core/src/adapters/cloudflare/unitOfWork.ts`, `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`, `packages/core/src/adapters/webcrypto/hmacSessionCodec.ts`, `packages/core/src/application/di/types.ts`, `packages/core/src/application/execution/legacyUnitOfWork.ts`, `packages/core/src/application/execution/unitOfWork.ts`, `packages/core/src/application/identity/__tests__/getCurrentUser.integration.test.ts`, `packages/core/src/application/identity/__tests__/identity.integration.test.ts`, `packages/core/src/application/identity/__tests__/loginWithPassword.integration.test.ts`, `packages/core/src/application/identity/__tests__/loginWithPassword.test.ts`, `packages/core/src/application/identity/__tests__/registerWithPassword.integration.test.ts`, `packages/core/src/application/identity/gateway.ts`, `packages/core/src/application/identity/getCurrentUser.ts`, `packages/core/src/application/identity/loginWithPassword.ts`, `packages/core/src/application/identity/registerWithPassword.ts`, `packages/core/src/application/identity/rpc.ts`, `packages/core/src/application/identity/tuning.ts`, `packages/core/src/application/identity/view.ts`, `packages/core/src/application/ports/sessionCodec.ts`, `packages/core/src/domain/identity/__tests__/entity.test.ts`, `packages/core/src/domain/identity/entity.ts`, `packages/core/src/domain/identity/errorCode.ts`, `packages/core/src/domain/identity/ports/accountStore.ts`, `packages/core/src/domain/identity/ports/credentialLocatorStore.ts`, `packages/core/src/domain/identity/ports/credentialMappingRepository.ts`, `packages/core/src/domain/identity/ports/userRepository.ts`, `packages/core/src/domain/identity/ports/userSettingsRepository.ts`, `packages/core/src/domain/identity/valueObject.ts`, `spec/domains/identity.md`, `spec/domains/index.md`, `spec/inventory/adapter.md`, `spec/inventory/domain.md`, `spec/inventory/usecase.md`, `spec/testcases/identity/getCurrentUser.md`, `spec/testcases/identity/registerWithPassword.md`, `spec/usecases/identity.md`
- スキップ: `.thread/64/adr.md`, `.thread/64/progress.md`, `.thread/64/steps.md`, `.thread/64/testing.md` — 作業記録・設計判断メモで、判定基準は plan.md 側を使った
- スキップ: `apps/web/.dev.vars.example` — 鍵の帰属表であり adapter / infra 観点
- スキップ: `apps/web/app/components/settings/CurrentUserPanel/index.tsx` — presentation 観点（DTO の消費側）
- スキップ: `apps/web/app/presentation/__tests__/`（`currentUser.test.ts` / `errorResponseMiddleware.test.ts` / `session.test.ts` の3件） — presentation 観点。AC-9 の実装本体は `session.ts` / `currentUser.ts` 側で確認済み
- スキップ: `packages/core/src/adapters/cloudflare/__tests__/`（`helpers.ts` / `migrationGate.integration.test.ts` / `schema.integration.test.ts` の3件） — migration ゲートとスキーマ列挙の検証で adapter 観点
- スキップ: `packages/core/src/adapters/cloudflare/crypto/`（`canonicalCipher.ts` / `keyring.ts` / `locatorDerivation.ts` と `__tests__/` の2件、計5件） — 暗号プリミティブ。ドメインポートではなくアダプター内部関数として閉じていることだけ確認し、中身は adapter / security 観点へ委ねる
- スキップ: `packages/core/src/adapters/cloudflare/doStubs.ts`, `durableObjectBase.ts`, `migrationGate.ts`, `schema/identityDirectory.ts`, `schema/plan.ts` — DO 基盤・スキーマ定義で adapter 観点
- スキップ: `packages/core/src/adapters/d1/`（`__tests__/helpers.integration.test.ts` / `__tests__/helpers.ts` / `__tests__/unitOfWork.integration.test.ts` / `__tests__/userRepository.integration.test.ts` / `repositories/userRepository.ts` / `unitOfWork.ts` の6件） — レガシー D1 経路の削除。ドメインポート側の削除（`userRepository.ts`）は確認済みで、残りは adapter 観点
- スキップ: `packages/core/src/adapters/webcrypto/__tests__/hmacSessionCodec.test.ts` — codec の署名・期限まわりの adapter テスト
- スキップ: `packages/core/src/application/__tests__/fakes.ts`, `__tests__/fakes/fakeIdentityGateway.ts`, `__tests__/helpers.ts` — テストダブルとハーネス
- スキップ: `packages/core/src/application/di/__tests__/requestContainerConfig.test.ts`, `di/secrets.ts`, `di/serverCloudflare.ts` — DI 配線・秘密の検証で adapter / infra 観点（`di/types.ts` だけはポートの並びを見るため確認した）
- スキップ: `packages/core/src/application/identity/__tests__/helpers.ts`, `__tests__/logout.test.ts` — テストハーネスと、ドメイン操作を持たない usecase のテスト
- スキップ: `spec/database/index.md`, `spec/inventory/test.md`, `spec/rotation/index.md` — 物理スキーマ・テスト台帳・鍵ローテーションで、それぞれ adapter / test / security 観点
- スキップ: `vitest.config.d1.ts`, `vitest.config.do.ts` — テスト実行構成

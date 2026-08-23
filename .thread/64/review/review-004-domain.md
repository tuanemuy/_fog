# Domain Review #004

**Round:** 4回目
**観点:** Domain
**対象:** PR #78 / Issue #64 / 累積差分127ファイル

## Summary

- **Blockers: 0**
- **Warnings: 2**
- **Verdict: Approve（Warning 2件は本 Issue でもフォロー Issue でも可）**

ドメイン層は健全である。ゼロベースで見直した結果、前ラウンドまでの Blocker はすべて解消しており、新たな Blocker は無い。

確認できた主要事項:

- **ドメイン層の純度** — `packages/core/src/domain/**`（テスト除く）に `@repo/core/application` / `@repo/core/adapters` / `react` / `process.env` / `Date.now()` / `crypto.*` の参照は1件も無い。`entity.ts` の遷移はすべて `now: Date` を引数で受け、ID 採番もしていない
- **ポート契約が同期であること** — 本 PR が追加した4ポート（`AccountStore` / `CredentialLocatorStore` / `CredentialMappingReader`・`Writer`・`CredentialAttemptRecorder` / `UserSettingsRepository`）は全メソッドが同期。非同期なのは `PasswordHasher` / `MailSender` のみで変化なし。`IdentityGateway` は `application/identity/gateway.ts` にあり、JSDoc に「It is not a domain port」と明記されている
- **`TransactionalRepository` の同期化**（`Promise<void>` → `void`）が `transactionSync` の制約と JSDoc の両方で裏づけられている
- **`Email` の canonical 化が spec の8手順と一致している** — trim → 長さ（前）→ 構造 → 最後の `@` で分割 → local 非 ASCII 拒否 → local lowercase のみ（NFKC 無し）→ domain NFKC + lowercase + punycode → 再結合 → 長さ（後）。決定的であり、`toAsciiDomain` の `url.href !== "http://" + url.hostname + "/"` ガードで port / path / userinfo を吸い込んだ collapse を塞いでいる。NFC/NFD・全角・punycode 長超過の各ケースが `valueObject.test.ts` L113–161 で振る舞いとして固定されている
- **HMAC 入力としての安全性** — canonical は `deriveLocator` へ渡って全長 64 hex を返し、切り詰めが無い（`LOCATOR_HMAC_HEX_LENGTH`）。`kind` は PK 列として独立しているので email canonical と SSO canonical の衝突は起こらず、`ssoCanonical` は `U+0000` で区切って連結曖昧性も無い。CR / LF は `EMAIL_PATTERN` の `\s` で弾かれるのでヘッダーインジェクションの経路も無い
- **`User` 集約** — `assertHasLoginMethod` がファクトリ2本に掛かり、`reconstruct` では掛からない。その非対称の根拠（phase 2 と phase 4 のあいだの正当な中間状態）が JSDoc に書かれ、`entity.test.ts` L213 で「credentials 空の行が読める」ことがテストで固定されている
- **ポート契約の「行が無いとき」** — `AccountStore` は5メソッドそれぞれで明示（`find` → `null` / `advance*` と `initializeCallerBinding` → `SystemError(DataIntegrityError)` / `beginDeletion` → 冪等な成功）。`CredentialLocatorStore` も同様（`findByCredentialId` → `null` / `advanceCredentialVersion` → DataIntegrityError / `deleteByCredentialId` → 成功）。実装（`stores/accountStore.ts` / `stores/credentialLocatorStore.ts`）はいずれもこれに従っている
- **「複数当たったとき」** — `findByCredentialId` は最新世代を返すことを契約に書き、実装も `ORDER BY generation DESC LIMIT 1`。`list()` が世代ごとの行を全件返すのは spec（「全件返す」）どおりで、集約射影側の重複畳み込みは `readCredentialRefs` が担っている
- **`BusinessRuleError` の使い方** — VO・ファクトリの不変条件違反のみ。`registerWithPassword` は `Email.create` の `BusinessRuleError` をそのまま通す（再翻訳しない）。`loginWithPassword` だけが `ValidationError("INVALID_CREDENTIALS")` へ畳むが、これは列挙攻撃対策として spec が要求する意図的な例外で、JSDoc に「Note this includes value-object failures」と明記されている
- **`instanceof` によるエラー判定** — プロジェクトのエラークラスに対する `instanceof` は無い。`loginWithPassword.ts:107` の `cause instanceof Error` は組み込み `Error` に対するもので、`rowRunner.ts` と同じ既存パターン
- **経緯・弁明のコメント** — ドメイン層のコメントはすべて WHY / 不変条件 / 限界の宣言であり、レビュー指摘への応答や修正履歴の記述は見当たらない

受け入れ基準のうちドメイン観点に関わるもの（AC-2 の `AccountStore` 5メソッド・`DOM-identity-040` の前進後の値、AC-4 の到達性検査、AC-5 の1件だけ復号）はいずれも実装とテストで満たされている。スコープ外（#12 の SSO / リセット、#74 の recovery、退会 saga）へはみ出した実装も見当たらない。

## Blockers

なし。

## Warnings

### W-001 `CredentialLocatorStore.record` の単調非減少が「全行」に効かず、契約の前提を自ら破れる

**場所:** `packages/core/src/domain/identity/ports/credentialLocatorStore.ts:66-85`（契約）/ `packages/core/src/adapters/cloudflare/stores/credentialLocatorStore.ts:122-168`（実装）

**理由:**

`CredentialLocatorStore` の interface 前文は「every method here works on *all* rows of a `credentialId` at once — updating one generation and not the others leaves the two sides disagreeing」と全メソッドに掛かる規則を宣言している。しかし `record` の契約は「**引数の値と**全行の最大値の**大きいほう**を書く」であり、引数が保存済み最大値より大きい場合、その大きい値は**upsert 対象の1行にしか書かれない**。

実装も同じ形である:

```ts
const highest = /* max(credential_version) over all rows of this credentialId */;
const credentialVersion = Math.max(locator.credentialVersion, highest);
// ... ON CONFLICT (credential_id, generation) DO UPDATE SET credential_version = excluded.credential_version
```

failure scenario: `credential_locators` が g1 = v5 / g2 = v5 を保持している状態で `record({ credentialId: C, generation: 1, credentialVersion: 7 })` を呼ぶと、`highest = 5`、書き込み値 `max(7, 5) = 7` が g1 にだけ入り、g2 は 5 のまま残る。ここで `advanceCredentialVersion(C)` は全行 +1 して `max(8, 6) = 8` を返し、認証情報側は `promoteVerifier` で 8 へ揃う。一方 `findByCredentialId` が返すのは最新世代 g2（= 6）なので、`loginWithPassword.ts:300-305` の版照合が恒久的に不一致になり、そのクレデンシャルでのログインが二度と成立しない。これは `advanceCredentialVersion` の JSDoc が「That it *is* single rests on `record`'s monotonic rule above: all rows of a credential hold the same value」と根拠に置いている不変条件そのものが崩れる形である。

今日の呼び出し元（`recordCredentialLocator` は `INITIAL_CREDENTIAL_VERSION = 0` 固定、しかも行が0件の状態でしか呼ばれない）では到達しないので Blocker ではない。ただし本 PR はまさに「呼び出し元より先に契約を固定する」ことを目的としており（`CredentialMappingWriter` の4操作と同じ趣旨）、その固定した契約が自分の前提を破れる形になっている。テストも `record` の3本（`credentialLocatorStore.integration.test.ts:85 / 102 / 131`）はいずれも引数 ≤ 保存済み最大値のケースだけで、この分岐を踏んでいない。

**提案:** どちらか一方。

1. `record` を前文どおり全行に効かせる — 決定した `credentialVersion` を対象行の upsert と同じトランザクションで同 `credentialId` の全行へ揃える（`UPDATE credential_locators SET credential_version = ? WHERE credential_id = ? AND credential_version < ?` を1文足すだけで済む）。契約の文面も「全行を、引数と既存最大値の大きいほうへ揃える」に直す
2. 引数が保存済み最大値を超えることは無い、という前提を契約に**限界として明記**し、超えた場合の扱い（`SystemError(DataIntegrityError)` など）を決める

いずれの場合も「引数 > 保存済み最大値」を踏むテストを1本足して振る舞いを固定してほしい。

### W-002 `Email` の canonical 化が末尾ドメインドットを畳まず、同一メールボックスが別クレデンシャルへ割れる

**場所:** `packages/core/src/domain/identity/valueObject.ts:106-152`

**理由:**

`Email` の JSDoc は「two spellings of the same mailbox that canonicalise apart become two separate credentials — a second account for one person, and a login that fails after the spelling changes」と、割れることの害を明示している。しかし `user@example.com` と `user@example.com.`（末尾ドット付きの FQDN 表記。多くの MTA が同一メールボックスとして配送する）は別の canonical になる。

- ASCII ドメインは `toAsciiDomain` の `hasNonAscii` 早期 return で素通りするため、末尾ドットがそのまま残る
- 非 ASCII ドメインでも UTS46 / `URL.hostname` は末尾ドットを保存するので、`user@exä.com.` → `xn--ex-uia.com.` となり同じく割れる

failure scenario: 利用者が `me@example.com` で登録したあと、別の端末のオートフィルやコピー元の都合で `me@example.com.` を入力すると、`credential_mappings` の PK `(kind, hmac)` が別値になるため予約が通り、**同じメールボックスに対して2つ目のアカウントが作られる**。逆に登録側が末尾ドット付きだった場合、ドット無しでのログインは `findEmailCredentialForLogin` が `null` を返して `INVALID_CREDENTIALS` になり、本人が締め出される。

`spec/domains/identity.md` の8手順にも末尾ドットの扱いは無いので、これは実装の逸脱ではなく設計の穴である。本コードベースは他のあらゆる受容判断（local 部に NFKC を掛けない理由、`usableForLogin` の規約が型で守られていないこと、など）を JSDoc に限界として書き切っているのに、ここだけ判断の跡が無い。

**提案:** どちらか一方。

1. domain 部の正規化（手順6）で末尾のドット1個を落とす。`hasNonAscii` の早期 return より前に置けば ASCII / 非 ASCII の両経路に効く。あわせて `Email.create("user@example.com.") === Email.create("user@example.com")` を `valueObject.test.ts` に1本追加する（spec の手順にも1行足す）
2. 畳まないことを受容判断として選ぶなら、`Email` の JSDoc に「末尾ドットは畳まない。`example.com` と `example.com.` は別クレデンシャルになる」と**限界として1文で明記**する（`CLAUDE.md`「its limit stated alongside it in its own sentence」）

## カバレッジ

一覧127件と1対1で対応する。

### 確認（30件）

ドメイン層（11件・全数）:

1. `packages/core/src/domain/common/transactionalRepository.ts`
2. `packages/core/src/domain/identity/entity.ts`
3. `packages/core/src/domain/identity/errorCode.ts`
4. `packages/core/src/domain/identity/valueObject.ts`
5. `packages/core/src/domain/identity/ports/accountStore.ts`
6. `packages/core/src/domain/identity/ports/credentialLocatorStore.ts`
7. `packages/core/src/domain/identity/ports/credentialMappingRepository.ts`
8. `packages/core/src/domain/identity/ports/userSettingsRepository.ts`
9. `packages/core/src/domain/identity/ports/userRepository.ts`（削除。`UserSettingsRepository` + `CredentialLocatorStore` + `AccountStore` への分割が spec どおりであることを確認）
10. `packages/core/src/domain/identity/__tests__/entity.test.ts`
11. `packages/core/src/domain/identity/__tests__/valueObject.test.ts`

契約の履行を確かめるために読んだ差分内ファイル（19件）:

12. `packages/core/src/adapters/cloudflare/crypto/locatorDerivation.ts`
13. `packages/core/src/adapters/cloudflare/crypto/keyring.ts`
14. `packages/core/src/adapters/cloudflare/crypto/canonicalCipher.ts`
15. `packages/core/src/adapters/cloudflare/stores/accountStore.ts`
16. `packages/core/src/adapters/cloudflare/stores/credentialLocatorStore.ts`
17. `packages/core/src/adapters/cloudflare/stores/credentialMappingStore.ts`
18. `packages/core/src/adapters/cloudflare/stores/userSettingsRepository.ts`
19. `packages/core/src/adapters/cloudflare/stores/__tests__/credentialLocatorStore.integration.test.ts`
20. `packages/core/src/adapters/cloudflare/identityGateway.ts`
21. `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`
22. `packages/core/src/application/identity/gateway.ts`
23. `packages/core/src/application/identity/getCurrentUser.ts`
24. `packages/core/src/application/identity/loginWithPassword.ts`
25. `packages/core/src/application/identity/registerWithPassword.ts`
26. `packages/core/src/application/identity/tuning.ts`
27. `packages/core/src/application/identity/view.ts`
28. `packages/core/src/application/identity/__tests__/loginWithPassword.test.ts`
29. `spec/domains/identity.md`（Email / User / AccountStore / CredentialLocatorStore / CredentialMappingRepository の各節）
30. `spec/inventory/domain.md`（`DOM-identity-001`〜`056`）

差分外で参照したもの（カバレッジには数えない）: `packages/core/src/domain/identity/__tests__/valueObject.property.test.ts`、`packages/core/src/domain/common/text.ts`、`packages/core/src/domain/identity/ports/passwordHasher.ts`、`spec/inventory/adapter.md`。

### スキップ（97件）

- `.thread/64/**`（25件）— スキップ（作業記録。Phase 7 で削除・整理される）
- `apps/web/**`（10件）— presentation 観点。`.dev.vars.example` / `wrangler.*.toml.tpl` / `app/presentation/**` / `app/components/settings/**`
- `docs/**`（2件）— spec / ドキュメント観点。`backend_implementation_example.md` / `test.md`
- `packages/core/src/adapters/cloudflare/**` のうち上記12–21以外（16件）— adapter 観点。`__tests__/helpers.ts` / `__tests__/migrationGate.integration.test.ts` / `__tests__/schema.integration.test.ts` / `crypto/__tests__/canonicalCipher.test.ts` / `crypto/__tests__/keyring.test.ts` / `crypto/__tests__/locatorDerivation.test.ts` / `doStubs.ts` / `durableObjectBase.ts` / `identityDirectoryDurableObject.ts` / `migrationGate.ts` / `schema/identityDirectory.ts` / `schema/plan.ts` / `schema/userData.ts` / `stores/__tests__/accountStore.integration.test.ts` / `stores/__tests__/credentialMappingStore.integration.test.ts` / `unitOfWork.ts`
- `packages/core/src/adapters/d1/**`（9件）— adapter 観点（レガシー撤去）
- `packages/core/src/adapters/webcrypto/**`（3件）— adapter 観点
- `packages/core/src/application/**` のうち上記22–28以外（19件）— application 観点。`__tests__/fakes.ts` / `__tests__/fakes/fakeIdentityGateway.ts` / `__tests__/fakes/fakePasswordHasher.ts` / `__tests__/helpers.ts` / `di/__tests__/requestContainerConfig.test.ts` / `di/secrets.ts` / `di/serverCloudflare.ts` / `di/types.ts` / `execution/legacyUnitOfWork.ts` / `execution/unitOfWork.ts` / `identity/__tests__/getCurrentUser.integration.test.ts` / `identity/__tests__/helpers.ts` / `identity/__tests__/identity.integration.test.ts` / `identity/__tests__/loginWithPassword.integration.test.ts` / `identity/__tests__/logout.test.ts` / `identity/__tests__/registerWithPassword.integration.test.ts` / `identity/__tests__/tuning.test.ts` / `identity/rpc.ts` / `ports/sessionCodec.ts`
- `spec/**` のうち上記29–30以外（11件）— spec 観点。`async/index.md` / `database/index.md` / `domains/index.md` / `inventory/adapter.md` / `inventory/test.md` / `inventory/usecase.md` / `rotation/index.md` / `testcases/identity/getCurrentUser.md` / `testcases/identity/loginWithPassword.md` / `testcases/identity/registerWithPassword.md` / `usecases/identity.md`
- ルート（2件）— test 観点。`vitest.config.d1.ts` / `vitest.config.do.ts`

合計: 確認30 + スキップ97 = 127

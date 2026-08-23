# Domain Review #005

**Round:** 5回目
**観点:** Domain
**対象:** PR #78 / Issue #64 / 累積差分132ファイル

## Summary

- **Blockers: 0**
- **Warnings: 1**
- **Verdict: Approve（Warning 1件は「1行の順序変更」か「1文の限界宣言」のどちらでも閉じる）**

ゼロベースで見直した。ドメイン層は健全であり、直前のラウンドで入った2つの修正はどちらも**契約・spec・テストが揃った形**で着地している。新しい穴は基本的に開いていない。残った1件は、`Email` の末尾ドット畳み込みが IDNA のラベル区切り文字（`U+3002` / `U+FF61`）を取りこぼしている点で、**修正の趣旨そのものは正しく、覆っていない入力が1クラス残っている**という形である。

### 直前の2修正の検証結果

**`CredentialLocatorStore.record` の全行単調非減少 — 解消を確認した。**

`stores/credentialLocatorStore.ts:171-179` に `UPDATE credential_locators SET credential_version = ?, updated_at = ? WHERE credential_id = ? AND credential_version < ?` が upsert と同一トランザクションで足された。これで契約（`credentialLocatorStore.ts:75-82`「その値を *every* one of those rows へ書く」）と実装が一致する。R4 で指摘した failure scenario（g1=v5 / g2=v5 に対し `record(g1, v7)` → g2 が 5 のまま取り残され、`advanceCredentialVersion` が返す値と `findByCredentialId` が返す値が恒久的に食い違ってログイン不能になる）は、`credentialLocatorStore.integration.test.ts` の「lifts every other generation when the argument is above the stored maximum」が**そのまま踏んで**おり、しかも後段で `advanceCredentialVersion` が 8 を返すことと `findByCredentialId` が 8 を報告することの**両方**を突き合わせている。単に列の値を見るのではなく、契約が守ろうとしている不変条件（`advanceCredentialVersion` が1つの答えを持つ）を検証する形になっていて、実効的なテストである。

`highest` の `?? locator.credentialVersion` フォールバック（行が0件のとき `max()` が NULL を返す）も正しい。`INITIAL_CREDENTIAL_VERSION` を単調非減少の下から押し上げる経路も無い。

**`Email` の canonical 化 — 決定的であり、HMAC 入力として安全であることを確認した。**

- 決定性: `trim` / 正規表現 / `lastIndexOf("@")` / `toLowerCase` / `normalize("NFKC")` / `URL` の IDNA 変換のみで、乱数も時刻も環境も読まない
- HMAC 入力としての安全性: canonical は `deriveLocator`（`crypto/locatorDerivation.ts:91-115`）へ UTF-8 のまま渡り、SHA-256 の**全長 64 hex**（`LOCATOR_HMAC_HEX_LENGTH`、切り詰め無し）になる。`kind` は mapping 文字列に含まれず独立した PK 列として運ばれる（`encodeMapping` の JSDoc がその理由を書いている）ので email canonical と SSO canonical は衝突しえず、`ssoCanonical` は `U+0000` 区切りで連結曖昧性も無い。`bucketIndexOf` は HMAC 前方4バイトを `bucketCount` で割るだけで、canonical を第2の入力にしていない
- **別アドレスが同一 canonical へ潰れる方向**（より危険なほう）: `stripRootDot` は「1個だけ落とし、落とした結果が空か依然 `.` で終わるものは拒否」なので、`example.com..` / `.` は畳まずに拒否される。ここで潰れる経路は増えていない。非 ASCII 経路の `url.href !== "http://" + url.hostname + "/"` ガードも従来どおり port / path / query / userinfo を弾いている（`user@exä.com:8080` / `user@exä.com/x` の拒否がテストで固定されている）

**ドメイン層の純度・ポート契約・その他（ゼロベースで再確認）**

- `packages/core/src/domain/**`（テスト除く）に `@repo/core/application` / `@repo/core/adapters` / `react` / `process.env` / `new Date()` / `Date.now()` / `crypto.*` / `Math.random` の参照は**1件も無い**。`entity.ts` の遷移はすべて `now: Date` を引数で受け、ID も採番していない
- ポート契約が同期であること: `grep -rE "Promise<|async "` の結果はドメイン層全体で `mailSender.ts` / `passwordHasher.ts` の3行のみ。CLAUDE.md が列挙する例外2つとちょうど一致し、本 PR が追加した4ポート（`AccountStore` / `CredentialLocatorStore` / `CredentialMapping*` / `UserSettingsRepository`）は全メソッド同期。`TransactionalRepository` も4メソッドすべて `void` / 値返し
- `instanceof` によるエラー判定: ドメイン層に `instanceof` は**1件も無い**
- 不変条件の型表現: `ExpectedVersion<T>` の phantom brand、`ReservationRole` / `CredentialAttemptOutcome` の判別可能ユニオン（「リセットしない成功」を書けなくする形）、`AccountState.status` のリテラルユニオン。`AccountStore` に `save` も `version` も生やさないことで「`account` に第2の OCC 権威を作らない」が型で表現されている
- ポート契約の完全性: 「行が無いとき」が5メソッドすべてで明示され（`find` → `null` / `advance*` と `initializeCallerBinding` → `DataIntegrityError` / `beginDeletion` → 冪等な成功）、「複数当たったとき」も `findByCredentialId` の JSDoc で最新世代と固定され実装（`ORDER BY generation DESC LIMIT 1`）と一致する
- 呼び出し元0件の契約（`CredentialMappingWriter` の4操作 / `AccountStore` の3メソッド / `errorCode.ts` の `LastCredentialRemoval` など）は、**すべて JSDoc に限界として1文で宣言されている**。「限界を書き切る」規約に対する漏れは見つからなかった
- `User.reconstruct` が `assertHasLoginMethod` を掛けない非対称も、根拠（phase 2 と phase 4 のあいだが saga の正当な中間状態である）が JSDoc にあり `entity.test.ts:213` が振る舞いで固定している
- 経緯・弁明のコメント: ドメイン層のコメントはすべて WHY / 不変条件 / 限界の宣言である。レビュー指摘への応答や修正履歴の記述は無い。`valueObject.ts:109-111` の `stripRootDot` のコメントも「なぜこの位置で走るか」であって経緯ではない

受け入れ基準のうちドメイン観点に関わるもの（AC-2 の `AccountStore` 5メソッドと `DOM-identity-040` の前進**後**の値、AC-4 の到達性検査、AC-5 の1件だけ復号、AC-13 の `DOM-identity-005` / `DOM-identity-042` への反映）はいずれも満たされている。スコープ外（#12 の SSO / リセット、#74 の recovery、退会 saga）へはみ出したドメイン実装も無い。

## Blockers

なし。

## Warnings

### W-001 `Email` の末尾ドット畳み込みが IDNA のラベル区切り文字を取りこぼし、canonical が自分自身の不動点にならない

**場所:** `packages/core/src/domain/identity/valueObject.ts:109-117, 151-153`（`stripRootDot` の適用位置）/ `spec/domains/identity.md:259`（手順6）/ `spec/inventory/domain.md` `DOM-identity-005`

**理由:**

`Email` の JSDoc は「A single trailing dot (the FQDN spelling of the root) is folded away」と**無条件の保証**として書いている。しかし `stripRootDot` は punycode 変換の**前**に置かれており、判定は `endsWith(".")`（`U+002E` のみ）である。一方 UTS46 は `U+002E` / `U+FF0E` / `U+3002` / `U+FF61` の4つをラベル区切りとして扱い、`URL` の IDNA 変換はそれらを `.` に**変換して出力する**。NFKC が畳むのは `U+FF0E` だけで、`U+3002`（。）は NFKC で不変、`U+FF61`（｡）は NFKC で `U+3002` になるだけである。

結果、`U+3002` / `U+FF61` で終わるドメインは `stripRootDot` を素通りし、そのあとの `toAsciiDomain` が末尾ドット付きの hostname を作る。実際の値を確認した（`valueObject.ts` の各関数をそのまま再現して実行）:

```
"user@example.com"   => "user@example.com"
"user@example.com."  => "user@example.com"     ← 修正が効いている
"user@example.com．" => "user@example.com"     ← U+FF0E は NFKC が畳むので効く
"user@example.com。" => "user@example.com."    ← 末尾ドットが canonical に残る
"user@example.com｡"  => "user@example.com."    ← 同上（NFKC で U+3002 になるだけ）
"user@exä.com。"     => "user@xn--ex-wia.com." ← IDN 経路でも同じ
```

`EMAIL_PATTERN` の `\s` に `U+3002` は含まれないので、この入力は構造チェックを通る。`trim()` も落とさない。

failure scenario: 日本語の文章から `連絡先は user@example.com。` をコピーして貼る（あるいは IME が全角のまま句点を出す）と、canonical が `user@example.com.` になる。`user@example.com` で登録済みの利用者がこの綴りでログインすると、`(kind, hmac)` が別値になるため `findEmailCredentialForLogin` が `null` を返して `INVALID_CREDENTIALS` で締め出される。逆にこの綴りで先に登録すると、**同じメールボックスに対して2つ目のアカウント**ができる。これは `Email` の JSDoc が「two spellings of the same mailbox that canonicalise apart become two separate credentials — a second account for one person, and a login that fails after the spelling changes」と名指ししている害そのものである。

副次的に、この canonical は**自分自身を再投入すると別の値になる**（`Email.create("user@example.com。")` → `"user@example.com."` → 再投入で `stripRootDot` が効いて `"user@example.com"`）。canonical 化の唯一の出所としては冪等であってほしい性質が崩れている。

なお、この取りこぼしは直前のラウンドの修正が**新たに開けた穴ではない**（修正前は `.` と `。` が同じ `example.com.` へ落ちていて、ドット無しとだけ割れていた）。修正はドット無しと `.` を揃え、`。` だけを取り残した形である。**ドメイン層の安全性を損なう新しい退行は無い**が、宣言された保証が入力の1クラスで成立していない点は残る。

**提案:** どちらか一方。

1. `stripRootDot` を `toAsciiDomain` の**後**に掛ける（`toAsciiDomain(...)` の戻り値に適用する）。ASCII 経路は素通りするので `.` はそのまま落ち、非 ASCII 経路は `URL` が4種の区切りをすべて `.` に正規化したあとで落ちる。`example.com。.` のような二重も従来どおり拒否される。あわせて `Email.create("user@example.com。") === Email.create("user@example.com")` を `valueObject.test.ts` に1本足し、spec 手順6 と `DOM-identity-005` の「NFKC → 末尾ドット → punycode」の順序記述を実装に合わせる
2. 畳まないことを受容判断として選ぶなら、`Email` の JSDoc の該当文に「畳むのは `U+002E` の1個だけで、IDNA がラベル区切りとして扱う `U+3002` / `U+FF61` は畳まない。`example.com` と `example.com。` は別クレデンシャルになる」と**限界として1文で明記**する（CLAUDE.md「its limit stated alongside it in its own sentence」）。この場合コードの振る舞いは変わらない

## カバレッジ

一覧132件と1対1で対応する。

### 確認（16件）

ドメイン層（11件・全数）:

1. `packages/core/src/domain/common/transactionalRepository.ts`
2. `packages/core/src/domain/identity/entity.ts`
3. `packages/core/src/domain/identity/errorCode.ts`
4. `packages/core/src/domain/identity/valueObject.ts`
5. `packages/core/src/domain/identity/ports/accountStore.ts`
6. `packages/core/src/domain/identity/ports/credentialLocatorStore.ts`
7. `packages/core/src/domain/identity/ports/credentialMappingRepository.ts`
8. `packages/core/src/domain/identity/ports/userSettingsRepository.ts`
9. `packages/core/src/domain/identity/ports/userRepository.ts`（削除）
10. `packages/core/src/domain/identity/__tests__/entity.test.ts`
11. `packages/core/src/domain/identity/__tests__/valueObject.test.ts`

契約の履行を確かめるために読んだ差分内ファイル（5件）:

12. `packages/core/src/adapters/cloudflare/stores/credentialLocatorStore.ts`（`record` の全行更新）
13. `packages/core/src/adapters/cloudflare/stores/__tests__/credentialLocatorStore.integration.test.ts`（単調非減少の3ケース）
14. `packages/core/src/adapters/cloudflare/crypto/locatorDerivation.ts`（canonical → HMAC の切り詰め・連結曖昧性）
15. `spec/domains/identity.md`（Email 手順 / `CredentialLocatorStore` の節）
16. `spec/inventory/domain.md`（`DOM-identity-005` / `DOM-identity-041` / `DOM-identity-042`）

差分外で参照したもの（カバレッジには数えない）: `packages/core/src/domain/identity/__tests__/valueObject.property.test.ts`、`packages/core/src/domain/identity/ports/passwordHasher.ts`、`packages/core/src/domain/identity/ports/mailSender.ts`、`packages/core/src/domain/common/text.ts`。

### スキップ（116件）

- `.thread/64/**`（30件）— スキップ（作業記録。Phase 7 で削除・整理される）
- `apps/web/**`（10件）— presentation 観点。`.dev.vars.example` / `app/components/settings/CurrentUserPanel/index.tsx` / `app/components/settings/__tests__/currentUserPanel.test.ts` / `app/presentation/__tests__/currentUser.test.ts` / `app/presentation/__tests__/errorResponseMiddleware.test.ts` / `app/presentation/__tests__/session.test.ts` / `app/presentation/currentUser.ts` / `app/presentation/session.ts` / `wrangler.production.toml.tpl` / `wrangler.staging.toml.tpl`
- `docs/**`（2件）— spec / ドキュメント観点。`backend_implementation_example.md` / `test.md`
- `packages/core/src/adapters/cloudflare/**` のうち上記12–14以外（23件）— adapter 観点。`__tests__/helpers.ts` / `__tests__/migrationGate.integration.test.ts` / `__tests__/schema.integration.test.ts` / `crypto/__tests__/canonicalCipher.test.ts` / `crypto/__tests__/keyring.test.ts` / `crypto/__tests__/locatorDerivation.test.ts` / `crypto/canonicalCipher.ts` / `crypto/keyring.ts` / `doStubs.ts` / `durableObjectBase.ts` / `identityDirectoryDurableObject.ts` / `identityGateway.ts` / `migrationGate.ts` / `schema/identityDirectory.ts` / `schema/plan.ts` / `schema/userData.ts` / `stores/__tests__/accountStore.integration.test.ts` / `stores/__tests__/credentialMappingStore.integration.test.ts` / `stores/accountStore.ts` / `stores/credentialMappingStore.ts` / `stores/userSettingsRepository.ts` / `unitOfWork.ts` / `userDataDurableObject.ts`
- `packages/core/src/adapters/d1/**`（9件）— adapter 観点（レガシー撤去）
- `packages/core/src/adapters/webcrypto/**`（3件）— adapter 観点
- `packages/core/src/application/**`（26件）— application 観点。`__tests__/fakes.ts` / `__tests__/fakes/fakeIdentityGateway.ts` / `__tests__/fakes/fakePasswordHasher.ts` / `__tests__/helpers.ts` / `di/__tests__/requestContainerConfig.test.ts` / `di/secrets.ts` / `di/serverCloudflare.ts` / `di/types.ts` / `execution/legacyUnitOfWork.ts` / `execution/unitOfWork.ts` / `identity/__tests__/getCurrentUser.integration.test.ts` / `identity/__tests__/helpers.ts` / `identity/__tests__/identity.integration.test.ts` / `identity/__tests__/loginWithPassword.integration.test.ts` / `identity/__tests__/loginWithPassword.test.ts` / `identity/__tests__/logout.test.ts` / `identity/__tests__/registerWithPassword.integration.test.ts` / `identity/__tests__/tuning.test.ts` / `identity/gateway.ts` / `identity/getCurrentUser.ts` / `identity/loginWithPassword.ts` / `identity/registerWithPassword.ts` / `identity/rpc.ts` / `identity/tuning.ts` / `identity/view.ts` / `ports/sessionCodec.ts`
- `spec/**` のうち上記15–16以外（12件）— spec 観点。`async/index.md` / `database/index.md` / `domains/index.md` / `inventory/adapter.md` / `inventory/test.md` / `inventory/usecase.md` / `rotation/index.md` / `testcases/identity/getCurrentUser.md` / `testcases/identity/loginWithPassword.md` / `testcases/identity/registerWithPassword.md` / `usecases/identity.md`
- ルート（2件）— test 観点。`vitest.config.d1.ts` / `vitest.config.do.ts`

合計: 確認16 + スキップ116 = 132

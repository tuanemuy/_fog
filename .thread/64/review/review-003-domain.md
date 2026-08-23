# Domain Review #003

**Date:** 2026-08-23
**Round:** 3回目

---

## Summary

- Blockers: 0
- Warnings: 5
- Verdict: **APPROVED WITH COMMENTS**

ゼロベースで見た結論として、ドメイン層の骨格は健全である。先に確認できた事実を挙げる。

- **ドメイン層の純度**: `packages/core/src/domain/` 配下（テストを除く）に `Date.now` / `Math.random` / `crypto.*` / `fetch(` / `process.env` の出現は0件、`@repo/core/application` / `@repo/core/adapters` からの import も0件。時刻と ID は引数で受け取る形のまま
- **非同期ドメインポートは2つのまま**。`domain/` 配下で `Promise<` が現れるのは `ports/passwordHasher.ts:24-25` と `ports/mailSender.ts:41` の3行だけで、本 PR が新設した4ポート（`AccountStore` / `CredentialLocatorStore` / `CredentialMappingReader|Writer|AttemptRecorder` / `UserSettingsRepository`）はすべて同期契約。`TransactionalRepository` の4メソッドも同期へ揃い、実装0件になったので `Promise` を返す実装は残っていない
- **UoW コンテキストに載るのは同期ポートだけ**（`application/execution/unitOfWork.ts:145-174`）。`fetch` を持つもの・DO stub factory・`PasswordHasher` / `MailSender` はいずれも載っていない。`IdentityGateway` は application 層の非同期ポートで、`gateway.ts:26` が「ドメインポートではない」根拠（ドメイン型を返さない・同期でない）を自分の文で述べている
- **`User` 集約の不変条件とファクトリ / `reconstruct` の非対称**は `entity.ts:163-169` に理由つきの限界として書かれ（saga phase 2 と phase 4 の窓）、`entity.test.ts:213-217` が空集合の受理を、`:63-134` がファクトリ側の拒否を固定している。spec/domains/identity.md L124-125 とも一致する
- **`BusinessRuleError` の使い方**は妥当。VO はすべて構築時に検証して `IdentityErrorCode` つきで投げ、`reconstruct` は同じ失敗を `RehydrationError` へ包み直してアダプターが `SystemError(DataIntegrityError)` に翻訳する。この二段は `userSettingsRepository.ts:130-139` に実装がある
- **ドメインエラーのユースケース境界での再翻訳は無い**。`loginWithPassword` の VO 失敗 → `ValidationError("INVALID_CREDENTIALS")` は応答一様化のための spec 由来の意図的な例外で、`loginWithPassword.ts:196-202` に明記されている
- **`instanceof` によるエラー判定**はドメイン・アプリケーションの本番コードに無い（残るのは `loginWithPassword.ts:107` の `cause instanceof Error` ＝ ネイティブ `Error` の名前取得のみ）
- **契約と実装の一致**を個別に当たった範囲では、R2 で指摘された3点（`findByCredentialId` の最新世代、`CredentialAttemptRecorder` の単調更新、`AccountStore` の行欠損時の契約）はいずれもポート JSDoc へ規則が移り、実装・テストが追随している。`record` の単調非減少（新規行にも掛かる／no-op 禁止）は `credentialLocatorStore.integration.test.ts:73-142` が3本で固定しており、形骸化していない

以下は blocker ではないが、いずれも「規約が要求する裏付け（型・テスト・限界の明記・追跡）」が欠けている点である。

---

## Blockers

なし

---

## Warnings

**[W-001]** `CredentialLocatorStore` のエラー契約が不完全で、`advanceCredentialVersion` の「0行だったとき」がポートにも spec にも無い

- 場所: `packages/core/src/domain/identity/ports/credentialLocatorStore.ts:46-48, 86-102`（実装は `packages/core/src/adapters/cloudflare/stores/credentialLocatorStore.ts:173-193`）
- 理由: ポートは「Every method is synchronous. Driver failures become `SystemError(DatabaseError)`.」だけをエラー契約として置いているが、実装は3箇所で `SystemError(DataIntegrityError)` を投げる — `toLocator` の行復元失敗（`:54-57`）、`record` の写像材料が読めない場合（`:124-128`）、そして **`advanceCredentialVersion` が1行も当たらなかった場合（`:184-188`）** である。とくに最後は「行が無いときどうなるか」という契約そのものであり、ポートは無言である。同じファイルの他メソッドは全部この点を書いている（`findByCredentialId` は「`null` when absent」、`deleteByCredentialId` は「"Not there" is success」、`record` は「Never a no-op when the row already exists」）ので、書かれていないのはこの1つだけという非対称になっている。R2 で `AccountStore` の書き込み4メソッドに対して同じ指摘が入り、そちらは `accountStore.ts:31-36` に「メソッドごとに固定する」形で解決済みである — その解決がこのポートへ及んでいない。加えてテスト側にも0行のケースは無い（`credentialLocatorStore.integration.test.ts` は `advanceCredentialVersion` を「2世代を置いた後に呼ぶ」1本しか持たない）ので、実装がここを黙って `0` を返す形に変わっても赤くならない。呼び出し元が0件のうちは無害だが、この契約を読んで #12 / #74 の呼び出し元を書く側は「無ければ成功なのか、`SystemError` なのか」を実装を読む以外に決められない
- 提案: `AccountStore` と同じ形で、ポートのインタフェース JSDoc に「保存済みの行が読み戻せないときは `SystemError(DataIntegrityError)`」を1文足し、`advanceCredentialVersion` の JSDoc に「1行も当たらないのは `SystemError(DataIntegrityError)`（進めた後の値として報告できるものが無い）」を明記する。あわせて0行で投げることを固定するテストを1本足す

**[W-002]** `Email` VO の canonical 化が spec / 台帳の規定と4点で食い違っており、限界の明記も追跡も無い

- 場所: `packages/core/src/domain/identity/valueObject.ts:69-92`（規定は `spec/domains/identity.md:251-263`、台帳は `spec/inventory/domain.md:13` の `DOM-identity-005`）
- 理由: spec は canonical 化を8手順で規定している（trim → 構造チェック → 最後の `@` で分割 → local 部の非 ASCII 拒否 → local 部は lowercase のみ → **domain 部は NFKC + lowercase + punycode(IDNA)** → 再結合 → 長さ上限を正規化の前後で2回）。実装は `raw.trim().toLowerCase()` + 長さ1回 + 構造正規表現1本であり、**(a) local 部の非 ASCII 拒否、(b) domain 部の NFKC、(c) domain 部の punycode 変換、(d) 長さの2回チェック**が無い。同じ内容が台帳行 `DOM-identity-005` にも断定形で書かれている。CLAUDE.md は「実装が追いついていない箇所は、閉じるか課題管理側で追跡する。ドキュメントに残さない」と定めており、どちらも行われていない状態である。実害の形は具体的で、本 PR が置いた基盤の中心に当たる — `Email.create` の出力はそのまま `deriveLocator` の HMAC 入力になり（`crypto/locatorDerivation.ts:106`）、bucket 選択と `(kind, hmac)` の主キーを決める。したがって `user@exämple.com` と `user@xn--exmple-cua.com`、あるいは NFC / NFD で綴り分けた同一アドレスは**別の canonical → 別の hmac → 別の予約行**になり、「一意性は予約の獲得で決まる」（`ports/credentialMappingRepository.ts:292-299`）という本 PR の中核の断定が、そのアドレス族については成立しない。同じ利用者が綴りを変えて再訪するとログインも通らない。**この乖離は本 PR より前から spec 側にも実装側にもあり、本 PR が新たに壊したものではない** — ただし AC-13（spec と実装の一致）を掲げている以上、この状態のまま閉じるのは筋が通らない
- 提案: spec の8手順を実装する（`URL` / `Intl` で domain 部の IDNA 変換を行い、local 部の非 ASCII を拒否する）か、実装を正としてよいと判断するなら、VO の JSDoc に**限界を独立した1文で**書いた上で（「domain 部の NFKC / punycode 正規化は行わないので、IDN の綴り違いは別のクレデンシャルとして扱われる」）、Issue を1本立てて台帳行の断定をその形へ合わせる。どちらでもよいが、どちらもしないという選択肢は CLAUDE.md が塞いでいる

**[W-003]** `AccountState.status` は本番コードのどこからも読まれておらず、「ログインとリセットのガードが読む」という spec の断定が偽のまま、限界の1文も無い

- 場所: `packages/core/src/domain/identity/ports/accountStore.ts:11`（spec は `spec/domains/identity.md:560`、値の運搬先は `packages/core/src/application/identity/rpc.ts:76`）
- 理由: spec は「`status` を型に残すのは、ログインとリセットのガードが `"active"` であることを読む側の権威だからである」と現在形で断定している。実際には `status` を読む本番コードは0件である — `apps/web/app` と `packages/core/src` を走査して、`"active"` / `"deleting"` と比較しているのは `beginDeletion` の SQL 述語（`stores/accountStore.ts:123`）と行復元時の値検査（`:14`）だけで、`loginWithPassword` は `AccountStore` を一切読まず、`currentUser.ts:44-61` の `getCurrentUserId` も `sessionEpoch` しか見ない。つまり `status` は DO から request Worker まで運ばれて誰にも読まれない。R1 の台帳では `presentation/session.ts:startSession/状態のモデル化` が「`status !== "active"` で拒否すると照合成功後に存在が漏れる。#74 と一体なので限界を1文」として **fix-editorial 判定**になっているが、`session.ts` / `currentUser.ts` / `ports/accountStore.ts` のいずれにもその1文は入っていない（`startSession` の JSDoc が説明しているのは世代の読み取りと `null` の扱いだけである）。`beginDeletion` の呼び出し元が0件である本 PR の範囲では `deleting` の口座を作れないので今日の実害は無いが、それこそが「限界として1文書く」対象である
- 提案: `AccountState.status` の JSDoc に「今日この値を読むガードは無い（退会 saga と `beginDeletion` の呼び出し元が来るまで、`deleting` / `deleted` はログインとセッション検証を止めない）」という限界を独立文で置き、spec/domains/identity.md L560 の断定を同じ形へ寄せる。ガードそのものを本 PR で足すのは、照合成功後に拒否するとアカウントの存在が漏れる（R1 の判断）ので採らないでよい

**[W-004]** `IdentityErrorCode.LastCredentialRemoval` は発行者0件だが、兄弟と違ってその旨が書かれていない

- 場所: `packages/core/src/domain/identity/errorCode.ts:15-16`
- 理由: R1 で「死んだエラーコード」の指摘を受けた `InvalidSsoProviderSubject`（`:8-9`）には「No issuer today; the SSO subject validation that raised it returns with `linkSsoCredential`.」が入ったが、同じく発行者が0件の `LastCredentialRemoval` には「Removing a credential would leave no login method behind.」という**現在形の説明**が付いたままである。実際に投げる箇所は無い（`removeCredential` は #12 送り、`grep` で本番コードの参照は0件）。この enum は「エラー符号の名簿」として読まれるので、生きている符号と将来の符号が同じ文体で並ぶと、読み手はコードを追う以外に区別できない
- 提案: `InvalidSsoProviderSubject` と同じ形で「現在の発行者は0件。`removeCredential`（#12）とともに戻る」を1文足す

**[W-005]** `entity.ts` の `credentialKind` だけが素の `Error` を投げており、ドメイン層で唯一エラークラス体系の外に出ている

- 場所: `packages/core/src/domain/identity/entity.ts:195-200`
- 理由: ドメイン層の検証はすべて `BusinessRuleError` + `IdentityErrorCode`（新しい入力）か `RehydrationError`（保存済みの行）のどちらかで表現されているが、この関数だけが `new Error(...)` を投げる。今日は `reconstruct` の `try` の内側からしか呼ばれず必ず `RehydrationError` に包まれるので到達可能な欠陥ではない。ただし R2 で `crypto/keyring.ts:168` が「素の `Error` が `UNCLASSIFIED_ERROR` として出る。兄弟と揃える」として fix になったのと同じ形であり、`kind` の検査を新しい入力側（#12 の `linkSsoCredential` が `kind` を境界で受ける）から再利用した瞬間に、その `UNCLASSIFIED_ERROR` がトランスポート境界まで出る。関数名も配置も再利用を誘う形をしている
- 提案: `IdentityErrorCode` に符号を1つ足して `BusinessRuleError` にするか（`reconstruct` の内側では従来どおり `RehydrationError` に包まれる）、少なくとも「この関数は `reconstruct` の内側専用であり、外から呼ぶと分類されないエラーが出る」を1文添える

---

## カバレッジ

変更ファイル一覧118件との対応。

### 確認（個別）

**ドメイン層（本観点の主担当・全件）**

- `packages/core/src/domain/common/transactionalRepository.ts`
- `packages/core/src/domain/identity/entity.ts`
- `packages/core/src/domain/identity/errorCode.ts`
- `packages/core/src/domain/identity/valueObject.ts`
- `packages/core/src/domain/identity/ports/accountStore.ts`
- `packages/core/src/domain/identity/ports/credentialLocatorStore.ts`
- `packages/core/src/domain/identity/ports/credentialMappingRepository.ts`
- `packages/core/src/domain/identity/ports/userSettingsRepository.ts`
- `packages/core/src/domain/identity/ports/userRepository.ts`（削除。責務が `UserSettingsRepository` / `CredentialMappingRepository` へ分割されたことを確認）
- `packages/core/src/domain/identity/__tests__/entity.test.ts`
- `packages/core/src/domain/identity/__tests__/valueObject.test.ts`

**契約と実装の突き合わせのために読んだ差分内ファイル**

- `packages/core/src/adapters/cloudflare/stores/accountStore.ts`
- `packages/core/src/adapters/cloudflare/stores/credentialLocatorStore.ts`
- `packages/core/src/adapters/cloudflare/stores/credentialMappingStore.ts`
- `packages/core/src/adapters/cloudflare/stores/userSettingsRepository.ts`
- `packages/core/src/adapters/cloudflare/stores/__tests__/credentialLocatorStore.integration.test.ts`
- `packages/core/src/adapters/cloudflare/crypto/locatorDerivation.ts`（canonical → HMAC の入力経路。W-002 の根拠）
- `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`（`initializeAccount` / phase 4 / 読み取り RPC の範囲）
- `packages/core/src/adapters/cloudflare/schema/userData.ts`（`account.status` の CHECK 制約のみ）
- `packages/core/src/application/execution/unitOfWork.ts`
- `packages/core/src/application/identity/gateway.ts`
- `packages/core/src/application/identity/getCurrentUser.ts`
- `packages/core/src/application/identity/loginWithPassword.ts`
- `packages/core/src/application/identity/registerWithPassword.ts`
- `packages/core/src/application/identity/tuning.ts`
- `packages/core/src/application/identity/view.ts`
- `packages/core/src/application/identity/rpc.ts`（`AccountStateView` の範囲。W-003 の根拠）
- `apps/web/app/presentation/currentUser.ts`（`status` の読み手の有無。W-003 の根拠）
- `apps/web/app/presentation/session.ts`（同上）

差分外では `spec/domains/identity.md`（L100-130 / L379-506 / L518-612）、`spec/inventory/domain.md`、`CLAUDE.md`、`.thread/64/plan.md`、`.thread/64/review/triage.md` / `triage-keys.md` を判断材料として読んだ。

### スキップ

- `.thread/64/**` 全19件（`adr.md` / `plan.md` / `progress.md` / `steps.md` / `testing.md` / `review/` 14件）— 作業記録。`plan.md` と `review/triage*.md` のみ判断材料として参照
- `spec/` 12件（`database/index.md` / `domains/identity.md` / `domains/index.md` / `inventory/{adapter,domain,test,usecase}.md` / `rotation/index.md` / `testcases/identity/{getCurrentUser,registerWithPassword}.md` / `usecases/identity.md`）— spec 観点の担当。ただし `domains/identity.md` / `inventory/domain.md` は契約の正本として内容を確認済み（差分そのもののレビューは行っていない）
- `docs/` 2件（`backend_implementation_example.md` / `test.md`）— ドキュメント観点
- `apps/web/` 8件（`.dev.vars.example` / `wrangler.{production,staging}.toml.tpl` / `components/settings/CurrentUserPanel/index.tsx` / `components/settings/__tests__/currentUserPanel.test.ts` / `presentation/__tests__/{currentUser,errorResponseMiddleware,session}.test.ts`）— presentation 観点
- `packages/core/src/adapters/cloudflare/` 上記以外の13件（`__tests__/helpers.ts` / `__tests__/migrationGate.integration.test.ts` / `__tests__/schema.integration.test.ts` / `crypto/__tests__/{canonicalCipher,keyring,locatorDerivation}.test.ts` / `crypto/{canonicalCipher,keyring}.ts` / `doStubs.ts` / `durableObjectBase.ts` / `identityDirectoryDurableObject.ts` / `identityGateway.ts` / `migrationGate.ts` / `schema/{identityDirectory,plan}.ts` / `unitOfWork.ts` / `stores/__tests__/{accountStore,credentialMappingStore}.integration.test.ts`）— adapter 観点
- `packages/core/src/adapters/d1/` 9件・`packages/core/src/adapters/webcrypto/` 4件 — adapter 観点
- `packages/core/src/application/` 上記以外の17件（`__tests__/fakes.ts` / `__tests__/fakes/{fakeIdentityGateway,fakePasswordHasher}.ts` / `__tests__/helpers.ts` / `di/{__tests__/requestContainerConfig.test.ts,secrets.ts,serverCloudflare.ts,types.ts}` / `execution/legacyUnitOfWork.ts` / `identity/__tests__/` 7件 / `ports/sessionCodec.ts`）— application / test 観点
- `vitest.config.d1.ts` / `vitest.config.do.ts` — テスト構成

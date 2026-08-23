# Domain Review #002

**Date:** 2026-08-23
**Round:** 2回目

---

## Summary

- Blockers: 0
- Warnings: 6
- Verdict: **APPROVED**

---

### Domain

ゼロベースで見た結論として、ドメイン層の骨格は健全である。確認できた事実を先に挙げる。

- ドメイン配下に I/O・フレームワーク・環境時刻 / ID 生成の混入は無い（`Date.now` / `Math.random` / `crypto.*` / `fetch` / `process.env` の出現は0件、`@repo/core/application` および `@repo/core/adapters` からの import も0件）
- 非同期ドメインポートは `PasswordHasher` / `MailSender` の2つのままで増えていない。`TransactionalRepository` の4メソッドは同期へ揃った。新設の4ポート（`AccountStore` / `CredentialLocatorStore` / `CredentialMappingReader|Writer|AttemptRecorder` / `UserSettingsRepository`）はすべて同期契約
- UoW コンテキスト（`UserDataUnitOfWorkContext` / `IdentityDirectoryUnitOfWorkContext`）に載っているのは同期ポートだけで、`fetch` を持つものも DO stub factory も載っていない
- `instanceof` によるエラー判定はドメイン・アプリケーションの本番コードに無い（残るのはネガティブコントロールのテストと `loginWithPassword.ts:107` の `cause instanceof Error`＝ネイティブ `Error` の名前取得のみ）
- 値オブジェクトはすべて構築時に検証し `BusinessRuleError` を投げる。`CredentialId` は trim + 空文字拒否 + brand で、2つの DO から同じ値を名指す前提（trim を呼び出し元に置かない）もテストで固定されている
- `User` のファクトリは `assertHasLoginMethod` を通り、`reconstruct` は通さない — この非対称は「saga 進行中の空集合は正当な中間状態」という理由つきで JSDoc に限界として明記され、`reconstruct` 側にもテストがある。spec/domains/identity.md L124–125 の改訂とも一致している
- ドメインエラーがユースケース境界で再翻訳される箇所は無い。`loginWithPassword` の VO 失敗 → `ValidationError("INVALID_CREDENTIALS")` は一様応答のための spec 由来の意図的な例外で、JSDoc に明記されている

以下は blocker ではないが、いずれも「規約が要求する裏付け（型・テスト・限界の明記）」が欠けている点である。

#### Blockers

なし

#### Warnings

- **[W-001]** `assertHasLoginMethod` の「異なり数で数える」規則が、現在のコードでは観測不能である
  - 場所: `packages/core/src/domain/identity/entity.ts:56-71`, `packages/core/src/domain/identity/__tests__/entity.test.ts:120-144`
  - 理由: 判定は `loginMethods.size === 0` の1点だけで、これは `credentials.filter(...).length === 0` と常に同値である。つまり `Set` による重複畳み込みは結果に影響せず、直上のコメントが宣言する「要素数ではなく `credentialId` の異なり数を数える」という規則は、この関数からは検証も反証もできない。異なり数が効くのは `count > 1` を問う削除側（`removeCredential`、#12）だけである。加えてテスト `"counts distinct credential ids, not elements"` は、同一 `credentialId` の2要素をどちらも `usableForLogin: false` にしているため、`Set` を外しても素通りする — タイトルが主張する挙動を1つも固定していない
  - 提案: コメントを「今は0件判定にしか使わないので異なり数と要素数は同値であり、区別が効くのは削除側が来てから」という限界の形に直すか（CLAUDE.md「その限界を自分の文で併記する」）、テストを実際に固定できる主張（`usableForLogin: false` の要素はログイン手段に数えない）に合わせて改名する

- **[W-002]** `PlainPassword` の JSDoc が、この PR で消えた根拠を今も根拠として挙げている
  - 場所: `packages/core/src/domain/identity/valueObject.ts:96-100`
  - 理由: 「`users` has no plaintext column, and the entity factories take a `PasswordHash`」の後半は本 PR 後に偽になった。`User.registerWithPassword` / `registerWithSso` は `CredentialRef` を取り、`PasswordHash` を受け取るファクトリはドメインに1つも無い。前半も、パスワード検証材料の置き場は `credential_mappings.password_verifier` へ移っており、`users`（D1 側の残骸）はもう認証情報を持たない。「この規則はテストとレビューが守る」という但し書きが直後にある以上、その規則の根拠が実在することは読み手が検証できる必要がある
  - 提案: 根拠を現在の事実（検証材料は `credential_mappings` にのみ置かれ、ドメインの型は `PasswordHash` しか受け取らない）へ書き直す

- **[W-003]** `CredentialLocatorStore.findByCredentialId` の「複数世代なら最新世代を返す」規則が、ポート契約にもテストにも無い
  - 場所: `packages/core/src/domain/identity/ports/credentialLocatorStore.ts:54-55`（実装は `packages/core/src/adapters/cloudflare/stores/credentialLocatorStore.ts:116-125`）
  - 理由: spec/domains/identity.md はこの PR で「最新世代の行を返す」を明文化した（差分 L14060）が、ポートの JSDoc は "By credential identity, ignoring generation." としか書いておらず、どの行が返るかを定めていない。この選択は写像材料（= directory bucket の選択）を決めるので load-bearing である — `getCurrentUser` は `findCredentialLocator` が返した `mapping` でそのまま bucket を引く。テスト側も `credentialLocatorStore.integration.test.ts:163-175` は単一世代しか置かずに `mapping` を照合しており、`ORDER BY generation DESC LIMIT 1` を `LIMIT 1` に変えても赤くならない。TC-loginWithPassword-017（2世代並存）もログイン成否しか見ておらず、`credentialVersion` が全世代で同値である以上どの行が返っても通る
  - 提案: ポートの JSDoc に規則を移し（同ファイルの `record` が単調非減少規則をポート側に書いているのと同じ扱いにする）、2世代を置いて返る `mapping` が新しい側であることを固定するテストを1本足す

- **[W-004]** `CredentialAttemptRecorder` のポート契約が、失敗側の書き戻しが単調更新であるという規則を持たない
  - 場所: `packages/core/src/domain/identity/ports/credentialMappingRepository.ts:385-434`
  - 理由: spec/domains/identity.md（差分 L14026）は「ストアは `failedAttempts` に行自身の前進と報告値の大きいほうを書く」を規則として置き、これが「同じ読みから算出した並走試行がまとめて +1 に潰れる＝並列度を上げればロックアウトに到達しない」という抜け道を塞ぐ唯一の根拠である。実装（`credentialMappingStore.ts:461-490`）とテスト（`loginWithPassword.integration.test.ts:473`）は規則を満たしているが、ポートの JSDoc は「失敗側の値は呼び出し元が計算する」までしか書いていない。CLAUDE.md がランタイム差し替え時に想定するとおり別アダプターを書く場合、契約どおりに実装しても報告値をそのまま上書きしてしまい、抜け道が再び開く
  - 提案: `recordAttemptOutcome` の JSDoc に単調更新の規則（および「時刻を持たない報告は保存値を動かさない」）を明記する。W-003 と同じく、規則の正本はポートに置く

- **[W-005]** `AccountStore` の書き込み4メソッドは「account 行が無いとき」の挙動を契約に持たず、実装が非対称である
  - 場所: `packages/core/src/domain/identity/ports/accountStore.ts:31-96`（実装は `packages/core/src/adapters/cloudflare/stores/accountStore.ts:55-105`、テストは `stores/__tests__/accountStore.integration.test.ts:161-172`）
  - 理由: `find()` だけが「初期化前は `null`」と定めており、残り4つは無言である。実装は `advanceResetVersion` のみ `RETURNING` を読み戻して `SystemError(DataIntegrityError)` を上げ、`advanceSessionEpoch` / `initializeCallerBinding` / `beginDeletion` は0行更新を黙って成功として返す。とくに `initializeCallerBinding` はポート自身が「これが唯一の書き手であり、書かれるまで directory 側から来る全操作が束縛検査に落ちる」と宣言している値の書き手なので、行が無い状態での no-op は `caller_token` を `NULL` のまま残し、その恒久的な失敗状態を誰にも報せない。今は `initialize-account` が同じ `transactionSync` の中で `userSettingsRepository.insert` を先に走らせるので到達しないが、その順序依存はどの型にも契約にもテストにも現れていない（`accountStore.integration.test.ts` の `initializeCallerBinding` は seeded ケース1本のみ）
  - 提案: 「行が無ければ `SystemError(DataIntegrityError)`」か「no-op で成功」かをメソッドごとにポートへ明記する。少なくとも `initializeCallerBinding` は `advanceResetVersion` と同じく matched-row を読み戻して落とすほうが、宣言している性質（唯一の書き手）と釣り合う

- **[W-006]** 「クレデンシャル集合が空の `User`」の扱いが、ドメインとユースケースで逆になっている
  - 場所: `packages/core/src/domain/identity/entity.ts:159-166`, `packages/core/src/application/identity/getCurrentUser.ts:51-57`
  - 理由: `User.reconstruct` は「登録 saga の phase 2 と phase 4 のあいだに空集合が観測されるのは正当な中間状態であり、読み直しで検査すると窓が `SystemError(DataIntegrityError)` に変わる」と明示して検査を外している。一方 `getCurrentUser` は email クレデンシャルが1件も無い状態を「drift」と断じて `SystemError(DataIntegrityError)` を投げる — まさに `reconstruct` が正当と認めた状態である。実際には phase 4 完了後にしかセッションが発行されないため認証済み経路からは到達しないが、その理由（両者が両立する根拠）はどちらの JSDoc にも書かれていない
  - 提案: `getCurrentUser` 側のコメントに「この経路はセッションを持つ呼び出し元しか通らず、セッションは phase 4 の後にしか発行されないので、`reconstruct` が許す中間状態はここへは来ない」を1文で足す。到達しうると判断が変わるなら、逆に `NotFoundError` 側へ倒す

#### カバレッジ

- 確認: `packages/core/src/domain/common/transactionalRepository.ts`, `packages/core/src/domain/identity/entity.ts`, `packages/core/src/domain/identity/errorCode.ts`, `packages/core/src/domain/identity/valueObject.ts`, `packages/core/src/domain/identity/ports/accountStore.ts`, `packages/core/src/domain/identity/ports/credentialLocatorStore.ts`, `packages/core/src/domain/identity/ports/credentialMappingRepository.ts`, `packages/core/src/domain/identity/ports/userSettingsRepository.ts`, `packages/core/src/domain/identity/ports/userRepository.ts`(D), `packages/core/src/domain/identity/__tests__/entity.test.ts`, `packages/core/src/domain/identity/__tests__/valueObject.test.ts`, `packages/core/src/application/execution/unitOfWork.ts`, `packages/core/src/application/identity/gateway.ts`, `packages/core/src/application/identity/getCurrentUser.ts`, `packages/core/src/application/identity/loginWithPassword.ts`, `packages/core/src/application/identity/registerWithPassword.ts`, `packages/core/src/application/identity/rpc.ts`, `packages/core/src/application/identity/tuning.ts`, `packages/core/src/application/identity/view.ts`, `packages/core/src/application/ports/sessionCodec.ts`, `packages/core/src/adapters/cloudflare/stores/accountStore.ts`, `packages/core/src/adapters/cloudflare/stores/credentialLocatorStore.ts`, `packages/core/src/adapters/cloudflare/stores/credentialMappingStore.ts`, `packages/core/src/adapters/cloudflare/stores/userSettingsRepository.ts`, `packages/core/src/adapters/cloudflare/stores/__tests__/accountStore.integration.test.ts`, `packages/core/src/adapters/cloudflare/stores/__tests__/credentialLocatorStore.integration.test.ts`, `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`, `spec/domains/identity.md`, `spec/domains/index.md`, `spec/database/index.md`（計30件。アダプター4本と DO 1本は「ポート契約が実装で守られているか」の確認のために読んだ）
- スキップ: `.thread/64/review/**`（8件） — 前ラウンドのレビュー成果物（Phase 7 で削除）
- スキップ: `.thread/64/adr.md`, `.thread/64/plan.md`, `.thread/64/progress.md`, `.thread/64/steps.md`, `.thread/64/testing.md`（5件） — 判定基準として参照した作業ドキュメントで、レビュー対象の実装ではない
- スキップ: `apps/web/**`（9件） — presentation / 設定テンプレートで、ドメイン観点の対象外
- スキップ: `docs/backend_implementation_example.md`, `docs/test.md`（2件） — 実装例・テスト運用のドキュメント
- スキップ: `packages/core/src/adapters/cloudflare/` のうち crypto / schema / migrationGate / doStubs / durableObjectBase / identityDirectoryDurableObject / identityGateway / unitOfWork とその `__tests__`（17件） — 暗号プリミティブ・DDL・DO 基盤で adapter 観点の担当。ポート契約に関わる範囲は上記アダプター5本で確認済み
- スキップ: `packages/core/src/adapters/d1/**`（7件） — レガシー UoW / D1 リポジトリの撤去分。撤去そのものはドメイン契約に影響しない（`UserRepository` ポートの削除は確認済み）
- スキップ: `packages/core/src/adapters/webcrypto/hmacSessionCodec.ts` とそのテスト（2件） — セッションコーデックの実装で adapter / presentation 観点。ポート `sessionCodec.ts` は確認済み
- スキップ: `packages/core/src/application/` のうち `__tests__/fakes*`, `__tests__/helpers.ts`(D), `di/**`, `execution/legacyUnitOfWork.ts`(D), `identity/__tests__/*`（15件） — DI 配線とユースケース統合テストで application 観点の担当（本レビューでは W-003 / W-004 の裏取りのためにテスト名と該当ケースのみ参照した）
- スキップ: `spec/inventory/**`, `spec/rotation/index.md`, `spec/testcases/**`, `spec/usecases/identity.md`（8件） — 台帳・ユースケース・テストケースの spec で spec 観点の担当
- スキップ: `vitest.config.d1.ts`, `vitest.config.do.ts`（2件） — テストランナー設定

（確認30 + スキップ75 = 105件）

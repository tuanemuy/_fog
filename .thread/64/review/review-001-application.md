# Application Review #001

**Date:** 2026-08-23
**Round:** 1回目

---

## Summary

- Blockers: 1
- Warnings: 5
- Verdict: **BLOCKED**

---

### Application / Use Case

#### 全体評価

規約面はよく守られている。確認できた点を先に挙げる。

- **Unit of Work**: ユースケースは UoW を一切握らなくなり、`RequestContainer` から `unitOfWorkProvider` が消えた（`di/types.ts`）。DO 側の `runUnitOfWork` / `runInitializingUnitOfWork` へ渡すコールバックは全数が同期であり、`await` を含むものは1つも無い。非同期ポート（`crypto.subtle` 由来の `sealCanonical` / `openCanonical`、`PasswordHasher`、DO stub factory）はどれもコンテキストに載っておらず、封入・開封は RPC エントリでトランザクションの外に置かれている（ADR-001 の分割どおり）。`run` の入れ子も無い。
- **AC-10**: 追加された RPC 10本すべてが `runUnitOfWork` / `runInitializingUnitOfWork` シーム経由で、`provider.run` の直呼びは0件。
- **OCC**: `userSettingsRepository.save` が matched-row を読み戻して `ConflictError("OPTIMISTIC_LOCK_FAILURE")` を素通しし、application 層にリトライデコレーターは無い。`credential_mappings` 側は仕様どおり `version` を持たず CAS 述語のみ。
- **入力検証の2点**: RPC 面（`identity/rpc.ts`）は全フィールドがプリミティブで、値オブジェクトの組み直しは DO 側の `toCoordinate` / `toCredentialRef` / `toLocator` に閉じている。ユースケースは静的型を信頼しており、RPC hop を3点目にしていない。
- **エラー**: `registerWithPassword` から `UNIQUE_VIOLATION` 翻訳の broad catch が消え、ユースケース内の `try/catch` は `burnVerificationTime`（既存・意図的・テスト済み）だけになった。ドメインエラーの再翻訳は `loginWithPassword` の `INVALID_CREDENTIALS` 統一のみで、これは spec が明示的に要求している例外。ユースケース自身のシリアライズは無い。
- **4 phase saga**: 手順4→5→6→7 の順序が spec の処理フローと一致。phase 2 は schema + `account` + `user_settings` + `caller_token` + `operations` が1つの `transactionSync`、phase 4 は `record` + `updateOperation` が1つの `transactionSync` で、片方だけの状態が観測できないことが `registerWithPassword.integration.test.ts` と `migrationGate.integration.test.ts` で実効的に固定されている（AC-7 / AC-8 は満たされている）。
- **到達性検査**: `credentialId` の行の存在と `credentialVersion` の一致を検査し、`generation` を見ない。TC-012 / 013 / 017 が実データで固定されている。未登録・予約のまま・検証材料なし・変更中・ロックアウト中・不一致・到達不能の8経路がシリアライズ形まで同一であることを TC-008 が比較で確かめており、ダミー材料の焼き込みも「経路ごとに1回」で数えている。良いテスト。
- **報告の線引き**: 成功は到達性検査の後、失敗は実材料の照合が外れたときだけ、ダミー経路は無報告。TC-015 / TC-016 が実際にカウンタを読んで固定している。

以下が問題点。

#### Blockers

- **[B-001]** `getCurrentUserId` の「3つの拒否理由は区別できない」という保証がコード上成立しておらず、それを守るはずのテストが本番で起こり得ない状態を偽装している。実害として、存在しない `userId` を指す署名済みセッションを持つブラウザは `/login` にも `/signup` にも到達できなくなる
  - 場所: `apps/web/app/presentation/currentUser.ts:17-47`（JSDoc と `if (account === null) return null;`）、`apps/web/app/presentation/__tests__/currentUser.test.ts:1687-1706`
  - 理由:
    - `readAccountState` は未初期化の User Data DO に対して `null` を返さない。`allowInitialize: false` のゲートが `SystemError("NOT_INITIALIZED")` を封筒に載せて返し、`callDurableObject` がそれを再構築して投げる。この挙動は `packages/core/src/adapters/cloudflare/__tests__/migrationGate.integration.test.ts:2166-2180` が `readAccountState` を含む全エントリについて自ら固定している。したがって `account === null` の枝に落ちるのは「初期化済み DO に `account` 行が無い」ドリフトの場合だけで、**「アカウントが存在しない」ケースはこの枝に来ない**。
    - それでも JSDoc は「All three answer `null`, because saying *why* a token was refused tells an attacker whether the account exists」と断定している。CLAUDE.md の「Any guarantee written in docs needs either a test or a type that fails when it breaks, or its limit stated alongside it in its own sentence」に反する。限界（ADR-004 が書いている「未初期化 DO は SystemError として現れる」）はコード側のどこにも書かれていない。
    - `currentUser.test.ts` の `"gives one indistinguishable answer to a refused signature, a stale generation and a missing account"` は、その3つめを `readAccountState: async () => null` という**本番の gateway がそのシナリオでは決して返さない値**で作っている。アサーション自体は緑になるが、保証している性質は本番に存在しない。指示にある「形骸化したアサーション」そのもの。
    - 運用上の実害が大きい。`readAuthStateFn` は `_app.tsx` だけでなく `routes/login.tsx` と `routes/signup.tsx` の `beforeLoad` からも呼ばれる（`apps/web/app/presentation/authState.ts:21-22`）。したがって古い Cookie を持ったブラウザは全ページで 500 になり、**ログイン画面にも登録画面にも入れず、Cookie を手で消す以外に回復手段が無い**。ADR-005 が「既に v1 で初期化済みのローカル DO は作り直しが要る（`.wrangler` を捨てる）」と明記している以上、この状態は開発者全員が必ず1回踏む。退会（#74）が入れば本番でも同じ経路になる。
  - 提案: 次のいずれか。
    1. `getCurrentUserId` で `readAccountState` の `SystemError("NOT_INITIALIZED")` を捕まえて `null` に倒す（未初期化を「セッションが無い」と読む）。ゲートの fail-closed 保証は「1行も読まず・書かずに拒否する」ことであって、**呼び出し元がその拒否をどう解釈するか**とは別問題であり、ここで `null` に倒してもゲートは1行も読んでいない。ADR-004 の「緩めない」はゲート側の規則の話であり、この翻訳はゲートを緩めない。
    2. どうしても翻訳しない方針を採るなら、(a) `currentUser.ts` の JSDoc から「All three answer `null`」の断定を落として限界を1文で書き、(b) `currentUser.test.ts` の当該テストから「missing account」のケースを外す（本番で起こらない状態を等価性の根拠にしない）、(c) 「未登録 `userId` は 500 になり `/login` へ戻れない」ことを既知の限界として issue tracker に登録する。少なくとも (a)(b) は必須で、(c) 無しにこの挙動を残すのは CLAUDE.md の「コードが規則に追いついていない穴は docs ではなく issue tracker で追う」に反する。

#### Warnings

- **[W-001]** ログインの濫用抑止カウンタが read-modify-write をリクエスト境界をまたいで行っており、並列アクセスで規則 (i)（天井）と (ii)（減衰）が事実上無効化される
  - 場所: `packages/core/src/application/identity/loginWithPassword.ts:10231-10237`（`failureOutcome(mapping, ...)` を読み取り時の `mapping` から算出）、`packages/core/src/adapters/cloudflare/stores/credentialMappingStore.ts:5265-5275`（`failed_attempts = ?` の無条件 UPDATE）
  - 理由: `failedAttempts` は `findCredentialForLogin` の応答で読み、`recordAttemptOutcome` で書き戻す。そのあいだに `PasswordHasher.verify`（本番は PBKDF2 210,000 回）が挟まる。DO は単一スレッドだが、読みと書きは別の RPC なので、N 本の並列ログイン試行はすべて同じ `failed_attempts = k` を読み、全員が `k+1` を書く。結果としてカウンタは並列度に関係なく1しか進まず、**攻撃者は並列度を上げるだけでロックアウトに到達させずに試行を続けられる**。ADR-010 が CAS 述語を座標だけに固定したことの帰結だが、ADR-010 はこの窓を検討していない。テストも直列にしか叩いていないので検出されない（`docs/test.md` も「No integration test runs work concurrently today」と書いている）。
  - 提案: `recordAttemptOutcome` の失敗側 CAS に「読み取り時の `failed_attempts` 」を述語として足す（`WHERE ... AND failed_attempts = ?`）か、あるいは失敗側だけ `failed_attempts = failed_attempts + 1` にして待ち時間を SQL 側で `min(base * 2^..., max)` に落とす。前者なら ADR-010 の「値は呼び出し元が算出する」分担を保ったまま閉じられる（0行なら他の試行が先に進めているので無視してよい）。いずれにせよ ADR にこの窓の扱いを1行足すこと。

- **[W-002]** D1 統合スイートの削除に伴い、DO 経路で再現可能なテストケースが複数落ちている。plan の「回帰」条項に部分的に反する
  - 場所: `packages/core/src/application/identity/__tests__/identity.integration.test.ts`（削除）に対する新規3ファイル
  - 理由: 削除された側が持っていた TC 行と新規側の TC 行を突き合わせると、次が消えたままになっている。
    - `TC-getCurrentUser-002` / `-004`（SSO アカウントの `authMethod` / SSO 主体の非露出）、`TC-getCurrentUser-009`（DB 例外 → SystemError）。plan L83 は「既存の … TC-getCurrentUser-001〜010 に相当する既存統合テストを DO 経路へ移し、D1 経路の削除で落とさないこと」と明示している。002 / 004 は SSO 登録経路（#12）が無いので再現不能だが、**その事実がコードにも spec にも記録されていない**（`spec/inventory/test.md` は両行を現在形のまま残している）。
    - `TC-registerWithPassword-014`（同時登録レース）と `TC-registerWithPassword-015`（hash 失敗で非作成）。特に 015 は本 PR が新設した `throwingVerify` と同型の fake で即座に書ける内容で、「予約より前に落ちるので `credential_mappings` に何も書かれない」という 4 phase saga の入口の保証を守る唯一のテストだった。014 は一意性判定の機構そのものが `findByEmail` 事前検証から予約 CAS へ**置き換わった**回の PR で、唯一の並行テストが消えている。
  - 提案: `TC-registerWithPassword-015` を `registerWithPassword.integration.test.ts` へ復元する（hash が投げたとき directory bucket にも User Data DO にも行が無いこと）。`TC-registerWithPassword-014` は `Promise.all` で同じアドレスを2本走らせ、片方が `EMAIL_ALREADY_REGISTERED`・もう片方が成功することを固定する（予約 CAS は決定的なのでゆるいアサーションは要らない）。再現不能な `TC-getCurrentUser-002` / `-004` は `spec/inventory/test.md` 側で #12 に紐づけるか、issue tracker で追う。

- **[W-003]** `getCurrentUser` が同じ User Data DO を2回叩いており、2回目が1回目で既に読んだ行を読み直している
  - 場所: `packages/core/src/application/identity/getCurrentUser.ts:9994`（`readUserSettings`）と `:10016`（`findCredentialLocator`）
  - 理由: `readUserSettings` は `UserSettingsRepository.find()` の中で `credential_locators` を読んで `credentials` を組み立てている。その直後の `findCredentialLocator` は**同じテーブルの同じ行**を、同じ DO に対する2本目の RPC で読み直す。ADR-015 は「出力 DTO と同じ形の応答に `mapping` を混ぜない」ことを理由に (b) を選んだが、`UserSettingsView.credentials` と `CurrentUserView.credentials` は現状 `CredentialRefInput` で型が同一なので、混ぜたくない理由自体は正しい。一方でセッション検証の `readAccountState` と合わせると `getCurrentUser` 1回の描画で User Data DO へ3往復・Identity Directory へ1往復になる。設定画面1枚としては重い。
  - 提案: `UserSettingsView` に `credentials` とは別のフィールド（例: `emailCredentialCoordinate`）を足し、`CurrentUserView` へ射影する側では触れない形にすれば、DTO の形を汚さずに1往復減らせる。今回は許容してよいが、ADR-015 の「トレードオフ」に「セッション検証と合わせて4往復」という実測可能な数字を1行足しておくこと。

- **[W-004]** `verifiableRow` が検証材料の非空を見ておらず、空文字の `password_verifier` が `INVALID_CREDENTIALS` の一様性を破る
  - 場所: `packages/core/src/application/identity/loginWithPassword.ts:10130-10138` / `:10228`
  - 理由: `verifiableRow` は `passwordVerifier === null` だけを弾く。`credential_mappings.password_verifier` は `NOT NULL` 制約も CHECK も持たず（`schema/identityDirectory.ts`）、空文字を排除していない。空文字が入っていると `PasswordHash.create("")` が `BusinessRuleError(InvalidPasswordHash)` を投げ、これは `loginWithPassword` の catch 範囲の外（VO 生成を包んでいるのは冒頭の `Email` / `PlainPassword` だけ）なので、JSDoc が断定する「Every way this can fail … produces the identical `ValidationError("INVALID_CREDENTIALS")`」が破れる。TC-loginWithPassword-010 が「読めない行は SystemError」と決めているのに対しても答えが3つめになる。今の書き手（`reserveCredential` は `PasswordHasher.hash` の戻り値しか書かない）では到達しないドリフト経路だが、#12 の `promoteVerifier` は `pending_verifier` をそのまま昇格させるので書き手が増える。
  - 提案: reader 側（`toRecord`）で `password_verifier` が空文字なら `SystemError(DataIntegrityError)` に倒すか、`verifiableRow` の条件を `passwordVerifier === null || passwordVerifier.length === 0` にしてダミー経路へ落とす。前者のほうが TC-010 の線引き（読めない行はドリフト）と揃う。

- **[W-005]** `registerWithPassword` の phase 3 敗北時にユーザー単位設定側だけが残る窓について、ユースケースの JSDoc が「何が残るか」を書いていない
  - 場所: `packages/core/src/application/identity/registerWithPassword.ts:10373-10382`
  - 理由: `activated === false` で `EMAIL_ALREADY_REGISTERED` を投げる時点で、phase 2 が既に User Data DO を実体化し `account` / `user_settings` / `operations(phase='initialized')` を書き終えている。呼び出し元から見えるのは「そのメールは登録済み」だけで正しいが、**残るのは予約行ではなく完全に初期化済みの孤児 DO** であり、`cancelReservation` では回収できない（予約は他人のもの）。JSDoc の「Limit: a failure between phases is not rolled back here」は「中間状態はそのメールで登録もログインもできない状態」と書いているが、この枝で残るものはそれとは別種（メールは他人のもの・DO だけが浮く）で、#74 の後始末が `abandon-account` で拾う対象になる。CLAUDE.md の「限界はその場に1文で書く」に照らすと、この1枝を名指しで書いておかないと #74 の設計時に見落とされる。
  - 提案: JSDoc の Limit 段落に「phase 3 が敗北した場合に残るのは初期化済みの User Data DO 単体であり、予約は他人のものなので `cancelReservation` の対象ではない（回収は #74 の `abandon-account`）」を1文足す。

#### 観点内で確認して問題が無かった点（記録）

- 非同期実行契約の3分類: 本 PR が追加した効果はすべて「業務書き込みと同じ `transactionSync`」（`operations` 行・逆引き・`caller_token`）に落ちており、Outbox イベントもローカルジョブも新設していない。`spec/async/index.md` の名簿に追加が要らないことと整合。
- 運用値: `IdentityTuning` が `container` 経由でのみ読まれ、`loginWithPassword` に定数の直書きが無い。`createIdentityTuning` の予約 TTL 検査が等間隔近似ではなく級数の総和（`totalBackoffMs`）で下限を出しており、spec が名指しで禁じた過小評価を避けている。
- `readCanonicalForUser` が `userId` 束縛で、一括復号のエントリが構造的に存在しないことを `getCurrentUser.integration.test.ts` が `Object.getOwnPropertyNames` で固定している（AC-5 の「一括復号の経路を開かない」の実効的な守り方）。
- `logout` が `sessionEpoch` を進めないこと（進める操作4つに含まれない）と、`trippingIdentityGateway` が全エントリを網羅する total implementation として書かれていること。後者は「ポートにメソッドが増えたら赤くなる」形になっており、tripwire として実効的。
- `di/secrets.ts` が adapter の `keyring` を import する点は、既存の `MIN_SESSION_SECRET_LENGTH` の import と同じ前例に沿っており、`di/types.ts`（プラットフォーム型を名指さない）の規約は破っていない。

#### カバレッジ

- 確認（57件）: `.thread/64/adr.md`, `.thread/64/plan.md`, `apps/web/.dev.vars.example`, `apps/web/app/components/settings/CurrentUserPanel/index.tsx`, `apps/web/app/presentation/__tests__/currentUser.test.ts`, `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts`, `apps/web/app/presentation/__tests__/session.test.ts`, `apps/web/app/presentation/currentUser.ts`, `apps/web/app/presentation/session.ts`, `docs/backend_implementation_example.md`, `docs/test.md`, `packages/core/src/adapters/cloudflare/__tests__/migrationGate.integration.test.ts`, `packages/core/src/adapters/cloudflare/doStubs.ts`, `packages/core/src/adapters/cloudflare/durableObjectBase.ts`, `packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts`, `packages/core/src/adapters/cloudflare/identityGateway.ts`, `packages/core/src/adapters/cloudflare/migrationGate.ts`, `packages/core/src/adapters/cloudflare/schema/identityDirectory.ts`, `packages/core/src/adapters/cloudflare/stores/credentialMappingStore.ts`, `packages/core/src/adapters/cloudflare/stores/userSettingsRepository.ts`, `packages/core/src/adapters/cloudflare/unitOfWork.ts`, `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`, `packages/core/src/adapters/d1/repositories/userRepository.ts`, `packages/core/src/adapters/d1/unitOfWork.ts`, `packages/core/src/application/__tests__/fakes.ts`, `packages/core/src/application/__tests__/fakes/fakeIdentityGateway.ts`, `packages/core/src/application/__tests__/helpers.ts`, `packages/core/src/application/di/__tests__/requestContainerConfig.test.ts`, `packages/core/src/application/di/secrets.ts`, `packages/core/src/application/di/serverCloudflare.ts`, `packages/core/src/application/di/types.ts`, `packages/core/src/application/execution/legacyUnitOfWork.ts`, `packages/core/src/application/execution/unitOfWork.ts`, `packages/core/src/application/identity/__tests__/getCurrentUser.integration.test.ts`, `packages/core/src/application/identity/__tests__/helpers.ts`, `packages/core/src/application/identity/__tests__/identity.integration.test.ts`, `packages/core/src/application/identity/__tests__/loginWithPassword.integration.test.ts`, `packages/core/src/application/identity/__tests__/loginWithPassword.test.ts`, `packages/core/src/application/identity/__tests__/logout.test.ts`, `packages/core/src/application/identity/__tests__/registerWithPassword.integration.test.ts`, `packages/core/src/application/identity/gateway.ts`, `packages/core/src/application/identity/getCurrentUser.ts`, `packages/core/src/application/identity/loginWithPassword.ts`, `packages/core/src/application/identity/registerWithPassword.ts`, `packages/core/src/application/identity/rpc.ts`, `packages/core/src/application/identity/tuning.ts`, `packages/core/src/application/identity/view.ts`, `packages/core/src/application/ports/sessionCodec.ts`, `packages/core/src/domain/identity/valueObject.ts`, `spec/inventory/test.md`, `spec/inventory/usecase.md`, `spec/rotation/index.md`, `spec/testcases/identity/getCurrentUser.md`, `spec/testcases/identity/registerWithPassword.md`, `spec/usecases/identity.md`, `vitest.config.d1.ts`, `vitest.config.do.ts`
- スキップ（35件）:
  - `.thread/64/progress.md`, `.thread/64/steps.md`, `.thread/64/testing.md` — 進行管理・手順メモで、契約は plan.md / adr.md 側で確認済み
  - `packages/core/src/adapters/cloudflare/crypto/**`（5件） — 暗号プリミティブの実装と単体テストでアダプター観点。計算位置（トランザクション外・Worker の別）だけ呼び出し側から確認した
  - `packages/core/src/adapters/cloudflare/__tests__/helpers.ts`, `.../__tests__/schema.integration.test.ts`, `.../schema/plan.ts`, `.../schema/userData.ts` — スキーマ定義とテストハーネスでアダプター観点
  - `packages/core/src/adapters/cloudflare/stores/accountStore.ts`, `.../credentialLocatorStore.ts`, `.../__tests__/accountStore.integration.test.ts`, `.../__tests__/credentialLocatorStore.integration.test.ts` — ストア実装とその適合テストでアダプター観点
  - `packages/core/src/adapters/d1/__tests__/helpers.integration.test.ts`, `.../helpers.ts`, `.../unitOfWork.integration.test.ts`, `.../userRepository.integration.test.ts` — D1 削除の後始末でアダプター観点（AC-6 の削除有無は実装側2ファイルで確認済み）
  - `packages/core/src/adapters/webcrypto/hmacSessionCodec.ts`, `.../__tests__/hmacSessionCodec.test.ts` — アダプター実装。ポート契約（`sessionCodec.ts`）の側だけ確認した
  - `packages/core/src/domain/identity/**`（8件: `__tests__/entity.test.ts`, `entity.ts`, `errorCode.ts`, `ports/accountStore.ts`, `ports/credentialLocatorStore.ts`, `ports/credentialMappingRepository.ts`, `ports/userRepository.ts`, `ports/userSettingsRepository.ts`） — ドメイン観点
  - `spec/database/index.md`, `spec/domains/identity.md`, `spec/domains/index.md`, `spec/inventory/adapter.md`, `spec/inventory/domain.md` — ドメイン／アダプターの台帳・スキーマ正本で観点外

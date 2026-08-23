# Presentation Review #003

**Round:** 3回目
**観点:** Presentation / Frontend
**対象:** PR #78 / Issue #64 / 累積差分 118 ファイル

## Summary

ゼロベースで presentation 層の担当分を読み直した。**Blocker は無い。**

本 PR の presentation 側の実質は3つ — (1) `SessionCodec` の payload に `epoch` を足し、`getCurrentUserId()` が User Data DO の `sessionEpoch` と突き合わせる失効機構、(2) `CurrentUserView.authMethod` → `credentials[]` への DTO 変更と `CurrentUserPanel` の追従、(3) `RequestContainer` から `unitOfWorkProvider` が消え `identityGateway` / `identityTuning` に置き換わったことへのテスト・DI の追従。画面の追加は無い。

主要な検証点はいずれも満たされている。

- **失効理由の非開示（AC-9）** — 署名不正・期限切れ・世代不一致・アカウント不在の4つがすべて `null` に落ちる。`currentUser.test.ts` の「gives one indistinguishable answer…」が3本を1つの配列で突き合わせており、第3のレグは production が実際に投げる `SystemError(NOT_INITIALIZED)` で駆動している（`null` を返す production 経路が無いことを踏まえた作りで、正しい）。
- **翻訳の幅** — `SystemErrorCode.NotInitialized` を投げる箇所はリポジトリ全体で `migrationGate.ts:115`（未初期化 DO のみ）の1点だけであることを確認した。schema が先行しているケースは `SchemaVersionAhead`、`self_locator` 不一致は `ConfigurationError` と別符号なので、デプロイ遅延や設定事故が「ログアウト」に化けることはない。`readAccountState()` を包む `try/catch` は `readAccountState` の1呼び出しだけを囲み、`code` 一致でしか畳まないので広すぎもしない。`DatabaseError` が素通しされることを固定するテストもある。狭すぎる側（未初期化がエラーとして出てしまう）も第3のレグが固定している。
- **既存 cookie（`epoch` なし）** — `parsePayload` が `epoch` 欠落を `null` にするので、署名が正しい旧トークンも一律 `/login` へ落ちる。`hmacSessionCodec.test.ts` の「rejects a correctly signed token minted before the generation joined the payload」がまさにその経路（改ざんテストでは届かない経路）を歩いている。
- **`react.cache` の畳み込み** — `getCurrentUserId` は引数を取らないので1レンダー内で1回に畳まれるだけで、リクエストを跨がない。`currentUser.test.ts` の「keeps no answer across requests and re-reads the generation」が、`accountReads` を install ごとにリセットした上で2回目の読みが実際に起きることを固定している（世代を跨いだ畳み込みが起きていない証拠になっている）。
- **`hmacSessionCodec` の JSDoc** — 「Stateless by design: no session table, no read on the request path」が事実でなくなる点を、リスク欄の指示どおり同時に書き換えている。`ttlMs` が週のままである理由も差し替わっている。
- **transport 境界** — `serverData(loadCurrentUser)` に流れる `userId` は `requireUserId()` 由来のサーバー側の値で、外部入力ではない。`signupFn` / `loginFn` の `inputValidator` は不変。`validateSearch` 側の変更も無い。
- **`extractSerializedError` の不変条件** — `currentUser.ts` の再 throw は `callDurableObject` / `rebuildRpcError` を通った後の値で、wire の生の形を投げ直してはいない。
- **`kind` の網羅性** — `CredentialKind = "email" | "sso"` に対し `loginMethodLabel` が `const unhandled: never = credential.kind` で閉じている。追加時に型が落ちる。
- **`usableForLogin` 基準** — 認証方式の表示は `filter(usableForLogin)` を通っており `kind` では判定していない。SSO 専用アカウントが email クレデンシャルを持つケースが単体テストで固定されている。パスワード変更導線・SSO 解除操作は本 PR に無い（#12）ので該当なし。
- **空ラベルのフォールバック** — `label === ""` の SSO 行が空要素として join に混ざらないことがテストで固定されている。
- **`instanceof`** — 担当範囲に無し。構造的ガード（`isSystemError` / `isRedirect`）のみ。
- **ミューテーション3層** — 本 PR は画面追加が無く、`LoginForm` / `SignupForm` / `LogoutButton` の3層構造に手が入っていない。DTO 変更の追従は表示のみ。
- **テストの実効性** — 新規の `currentUserPanel.test.ts` がルートの `vitest.config.ts`（include 無し = 全域）で実際に拾われて green になることを実行して確認した。`apps/web` 単体スイート全体（14 files / 366 tests）も green。

以下は Warning 4件。いずれも「壊れている」ではなく「保証を支えるものが足りない / 記述が古い」の類。

## Blockers

なし。

## Warnings

### [W-001] `apps/web/app/presentation/session.ts:55` / `apps/web/app/presentation/currentUser.ts:58` — 発行側と検証側の非対称（`account === null`）が、どちらの脚もテストで固定されていない

`readAccountState` が `null` を返す状態（**初期化済みだが `account` 行が無い**ドリフト）に対して、検証側 `getCurrentUserId` は `null`（＝誰でもない／`/login` へ）に畳み、発行側 `startSession` は `SystemError(DataIntegrityError)` で倒す。**この非対称そのものが本 PR の設計判断**であり、両者の JSDoc がそれぞれ根拠を書いている（検証側「a session that cannot name an account is a session, not a fault」／発行側「that is a broken invariant, not an expired session」）。

しかし `session.test.ts` の `startSession` スイートは `readAccountState` が常に値を返す happy path しか駆動しておらず、`null` 分岐（55–60行）を歩くテストが無い。`currentUser.test.ts` 側も、`AccountAnswer` 型が `number | SystemError` で **`null` を表現できない**ため `account === null` 分岐（58行）を歩くテストが無い。結果、両側の分岐が同時に取り違えられても（例えば発行側を `?? 0` に、検証側を throw に書き換えても）赤くならない。

未初期化 DO は `SystemError(NOT_INITIALIZED)` で来るので `null` は production では稀だが、稀であることは「無い」ことではない（`accountStore.find()` は現に `null` を返しうる）。CLAUDE.md の「documented rule needs either a test or a type that fails when it breaks」に照らすと、JSDoc に書かれたこの2つの根拠を支えるものが今は無い。

**提案:** `session.test.ts` に `readAccountState: async () => null` の overrides で `startSession` が `SystemError(DATA_INTEGRITY_ERROR)` を投げることを1本、`currentUser.test.ts` の `AccountAnswer` に `null` を足して `getCurrentUserId()` が `null` を返すことを1本足す。2本で非対称が型と挙動の両方から固定される。

### [W-002] `apps/web/app/presentation/currentUser.ts:58-60` / `apps/web/app/presentation/session.ts:54` — `AccountStateView.status` をどちらも見ておらず、失効の権威が `beginDeletion` の SQL 1文に暗黙に依存している

`readAccountState` は `{ status: "active" | "deleting" | "deleted", sessionEpoch, resetVersion }` を返すが、`status` を読む箇所はリポジトリ全体で0件である（grep 済み）。

- 検証側は `sessionEpoch` だけで判定するので、`status: "deleting"` のアカウントのセッションが生き続けないことは、**`beginDeletion` が `session_epoch` を同一文で進める**という adapter 側 SQL の性質だけが支えている（plan.md のリスク欄が「二重に進めない」根拠として挙げているのと同じ結合）。
- 発行側はさらに弱い。`startSession` は `status` を見ずに**現在の** `sessionEpoch` を載せて発行するので、`beginDeletion` 済みのアカウントでも再ログインすれば有効なセッションが張れる。epoch の前進は「古いセッションを切る」ものであって「新しい発行を止める」ものではない。

退会 saga 本体は本 Issue のスコープ外で `beginDeletion` の呼び出し元は0件なので、現時点で実害は無い。ただし `status` を運ぶ DTO を置きながら誰も読まない状態は、#74 の実装者に「epoch だけ見ればよい」と読ませる。

**提案:** どちらか一方。(a) `getCurrentUserId` / `startSession` に `status !== "active"` の枝を足す（検証側は `null`、発行側は `SystemError`）。(b) 足さないと決めるなら、「失効の権威は `sessionEpoch` だけであり、`status` を presentation は読まない／非 `active` での新規発行を止めるのは退会 saga 側の責務である」を `currentUser.ts` の JSDoc に**限界として1文で**書く（CLAUDE.md「its limit stated alongside it in its own sentence」）。

### [W-003] `apps/web/app/presentation/currentUser.ts:13-18` — ファイル冒頭の JSDoc が古い（「a single port call」ではなくなった）

```
 * `getCurrentUserId` is the escape hatch of hitting `getContainer()`
 * directly: a single port call with no usecase module.
```

本 PR 以降 `getCurrentUserId` は `sessionCodec.verify` と `identityGateway.readAccountState` の**2つのポート呼び出し**に加え、`account.sessionEpoch > verified.sessionEpoch` という**失効の判定規則そのもの**を持つ。同じファイルの下の JSDoc（20–43行）は新しい姿を正確に書いているのに、冒頭だけが「単一のポート呼び出しだからユースケースを起こさなくてよい」という、もはや成立しない正当化を残している。ここは「なぜ presentation にこれを置いてよいか」の根拠が書かれている場所なので、古いまま残ると次に触る人が誤った基準で判断する。

**提案:** 冒頭を実態に合わせる。ADR-004 が挙げている3つの理由（`react.cache` で1リクエスト1回に畳まれる／`requireUserId` が既に権威あるガードとして位置づけられている／`beforeLoad` はクライアント遷移の courtesy なので何も証明しない）のうち、コードだけを読む人に必要な分を1〜2文で置くのが妥当。

### [W-004] `apps/web/app/presentation/currentUser.ts:99-102` — 世代不一致で確定的に死んだ cookie が消されないまま `/login` へ返る

`requireUserId()` は `getCurrentUserId()` の `null` を `/login` へのリダイレクトに変えるが、cookie には触らない。**期限切れトークンは `verify` の時点で落ちるので DO を読まない**のに対し、**世代不一致トークンは毎回 DO への RPC を1本消費してから落ちる**。ブラウザ側にはそのトークンが残り続けるので、ユーザーが再ログインするまで保護画面へのナビゲーションのたびに User Data DO への往復が1回ずつ増える。本 PR が新たに持ち込んだコストであり、`endSession` という既存の道具で潰せる。

セキュリティ上の穴ではない（fail closed で、判定は毎回やり直される）。指摘するのは (i) 無駄な DO 往復と (ii) 「もう二度と通らないと分かっている資格情報をブラウザに残す」という衛生面。

**提案:** `requireUserId` がリダイレクトを投げる直前に `endSession(...)`（Max-Age=0 の cookie）を書く。`null` の3経路（cookie 無し・署名/期限不正・世代不一致）を区別する必要はなく、無条件に期限切れ cookie を書けば足りる — どの経路でもそのトークンは以後通らないので、区別しないことが**そのまま非開示の維持**にもなる。採らない場合は「死んだ cookie は消さない（消すと 3 経路の区別が要る、等）」を1文で残す。

## カバレッジ

一覧118件と1対1で対応させる。

### スキップ（作業記録・他観点担当）

| # | パス | 理由 |
|---|---|---|
| 3, 17, 18, 19 | `.thread/64/progress.md` / `review/triage.md` / `steps.md` / `testing.md` | 作業記録（Phase 7 で整理される） |
| 4–15 | `.thread/64/review/review-001-*.md` / `review-002-*.md`（12件） | 前ラウンドの成果物。ゼロベース方針により参照しない |
| 30 | `docs/backend_implementation_example.md` | backend 観点 |
| 32, 33, 34 | `adapters/cloudflare/__tests__/helpers.ts` / `migrationGate.integration.test.ts` / `schema.integration.test.ts` | adapter 観点 |
| 35–40 | `adapters/cloudflare/crypto/**`（テスト3・実装3） | adapter 観点（鍵・導出） |
| 43 | `adapters/cloudflare/identityDirectoryDurableObject.ts` | adapter 観点 |
| 46, 47, 48 | `adapters/cloudflare/schema/identityDirectory.ts` / `plan.ts` / `userData.ts` | adapter 観点 |
| 49–55 | `adapters/cloudflare/stores/**`（テスト3・実装4） | adapter 観点 |
| 56 | `adapters/cloudflare/unitOfWork.ts` | adapter 観点 |
| 58–66 | `adapters/d1/**`（9件、削除4件を含む） | adapter 観点 / D1 撤去 |
| 73 | `application/__tests__/helpers.ts`（削除） | application 観点 |
| 75 | `application/di/secrets.ts` | 差分は確認したが判断は adapter/鍵管理の観点に委ねる |
| 78, 79 | `application/execution/legacyUnitOfWork.ts`（削除） / `unitOfWork.ts` | application 観点 |
| 80–86 | `application/identity/__tests__/**`（統合テスト7件） | application 観点 |
| 95 | `domain/common/transactionalRepository.ts` | domain 観点 |
| 96–105 | `domain/identity/**`（10件） | domain 観点。ただし `ports/credentialMappingRepository.ts` の `CredentialKind` の閉じ方だけは確認した |
| 106–116 | `spec/**`（11件） | spec 観点 |

### 確認

| # | パス | 見た点 |
|---|---|---|
| 1 | `.thread/64/adr.md` | ADR-004（`sessionEpoch` 照合の設置）/ ADR-016 を参照。翻訳の幅・キャッシュを張らない判断の根拠 |
| 2 | `.thread/64/plan.md` | 受け入れ基準 AC-5 / AC-9、スコープ「含まれないもの」、テスト方針の配置とプール |
| 16 | `.thread/64/review/triage-keys.md` | wont-fix 5件。うち presentation 関連（`getCurrentUser.ts/RPC統合`、`TC-getCurrentUser-002,004/復元`）は再指摘していない |
| 20 | `apps/web/.dev.vars.example` | `IDENTITY_MAIL_ENCRYPTION_KEY` の追加と「両 Worker へ配らない」根拠。`DIRECTORY_ROUTING_SECRET` の所有者記述 |
| 21 | `apps/web/app/components/settings/CurrentUserPanel/index.tsx` | `usableForLogin` 基準の射影、`kind` の `never` 網羅、空ラベルのフォールバック、`truncate` の追加 |
| 22 | `apps/web/app/components/settings/__tests__/currentUserPanel.test.ts` | 6ケース（email 単独 / SSO 専用 / 両方の順序 / 全滅 / 空集合 / 空ラベル）。ルート config で実際に拾われ green になることを実行確認 |
| 23 | `apps/web/app/presentation/__tests__/currentUser.test.ts` | 世代照合5本。非開示・翻訳の幅（両側）・リクエスト跨ぎの再読み・リダイレクト先 |
| 24 | `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts` | コンテナ fixture の `identityGateway` / `identityTuning` 差し替えのみ。status マッピングは不変 |
| 25 | `apps/web/app/presentation/__tests__/session.test.ts` | `issue` の3引数化、cookie 属性（HttpOnly / SameSite=Lax / Max-Age）、`SESSION_ERROR` への翻訳 |
| 26 | `apps/web/app/presentation/currentUser.ts` | 本レビューの中心。W-001 / W-002 / W-003 / W-004 |
| 27 | `apps/web/app/presentation/session.ts` | `readAccountState` の前置き、`null` 分岐。W-001 / W-002 |
| 28, 29 | `apps/web/wrangler.production.toml.tpl` / `wrangler.staging.toml.tpl` | secret 投入手順に state Worker 側の鍵2本が追記されている |
| 31 | `docs/test.md` | fake 4件化、`trippingIdentityGateway` の位置づけ、include allow-list の付け替え。新規 presentation テストが「どこでも走らない」状態になっていないこと |
| 41 | `adapters/cloudflare/doStubs.ts` | `userDataStub` の入力ガード（空 / directory locator 形）と `callDurableObject` の2チャネル分離 |
| 42 | `adapters/cloudflare/durableObjectBase.ts` | `runInitializingUnitOfWork` シーム（AC-8）。presentation からは触れないことの確認 |
| 44 | `adapters/cloudflare/identityGateway.ts` | `readAccountState` / `readUserSettings` / `findCredentialLocator` の宛先、鍵の届く範囲 |
| 45 | `adapters/cloudflare/migrationGate.ts` | `NotInitialized` の唯一の発生点であること、`SchemaVersionAhead` / `ConfigurationError` と別符号であること（W なし・翻訳の幅の根拠） |
| 57 | `adapters/cloudflare/userDataDurableObject.ts` | `readAccountState()` / `readUserSettings()` の戻り（`null` が返る条件）。W-001 の根拠 |
| 67 | `adapters/webcrypto/__tests__/hmacSessionCodec.test.ts` | `mintToken` による「epoch 以前のトークン」の直接生成。TTL 境界の維持 |
| 68 | `adapters/webcrypto/__tests__/pbkdf2PasswordHasher.test.ts` | コメント内のテストファイル名参照の更新のみ |
| 69 | `adapters/webcrypto/hmacSessionCodec.ts` | payload の `epoch` 追加と `parsePayload` の拒否、"Stateless by design" の書き換え |
| 70, 71 | `application/__tests__/fakes.ts` / `fakes/fakeIdentityGateway.ts` | 全メソッド total 実装のトリップワイヤ。ポート追加で presentation の3スイートが赤くなること |
| 72 | `application/__tests__/fakes/fakePasswordHasher.ts` | JSDoc の主張の射程が明示された（挙動変更なし） |
| 74 | `application/di/__tests__/requestContainerConfig.test.ts` | `config` に routing secret が混入しないことの追加検証 |
| 76 | `application/di/serverCloudflare.ts` | `RequestServerConfig` の `bindings` 化、`identityGateway` / `identityTuning` の組み立て |
| 77 | `application/di/types.ts` | `RequestContainer` から `unitOfWorkProvider` が消え `identityGateway` / `identityTuning` が入る。presentation が読むのは `config` / `sessionCodec` / `identityGateway` |
| 87 | `application/identity/gateway.ts` | `readAccountState` の契約（`AccountStateView \| null`）。W-001 / W-002 の型的根拠 |
| 88 | `application/identity/getCurrentUser.ts` | 4往復の内訳、1件だけ復号する経路、`NotFoundError` / `DataIntegrityError` の使い分け |
| 89 | `application/identity/loginWithPassword.ts` | 応答の一様性（登録有無を漏らさない）と、JSDoc に明示された残差 |
| 90 | `application/identity/registerWithPassword.ts` | `startSession` 到達時点で DO が初期化済み・`account` 行ありであること（W-001 の実害範囲の見極め） |
| 91 | `application/identity/rpc.ts` | `AccountStateView` / `CredentialRefInput` の形。primitive のみで branded 型が渡らないこと |
| 92 | `application/identity/tuning.ts` | presentation のテスト fixture が `createIdentityTuning()` を素で呼べること（構築時検証が通ること） |
| 93 | `application/identity/view.ts` | `CurrentUserView` の DTO 変更。`credentials[]` に verifier / SSO subject / アドレスが載っていないこと |
| 94 | `application/ports/sessionCodec.ts` | `issue` / `verify` のシグネチャ変更と「判定はしない、突き合わせは呼び出し側」の契約 |
| 117, 118 | `vitest.config.d1.ts` / `vitest.config.do.ts` | identity 統合テストの pool 付け替えが同一変更で行われ、どのプールにも属さないディレクトリが生じていないこと |

合計: 確認 38件 / スキップ 80件 = 118件。

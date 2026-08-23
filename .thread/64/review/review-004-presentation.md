# Presentation Review #004

**Round:** 4回目
**観点:** Presentation / Frontend
**対象:** PR #78 / Issue #64 / 累積差分 127 ファイル

## Summary

ゼロベースで presentation 層の担当分を読み直した。**Blocker は無い。Warning は1件。**

本 PR の presentation 側の実質は3つで、前ラウンドから変わっていない — (1) `SessionCodec` の payload に `epoch` を足し `getCurrentUserId()` が User Data DO の `sessionEpoch` と突き合わせる失効機構、(2) `CurrentUserView.authMethod` → `credentials[]` への DTO 変更と `CurrentUserPanel` の追従、(3) `RequestContainer` の `unitOfWorkProvider` → `identityGateway` / `identityTuning` への差し替えに対する DI・テストの追従。画面の追加は無い。`apps/web` 単体スイートを実行して 14 files / 369 tests が green であること、新規 `currentUserPanel.test.ts` がルート config の列挙（`vitest list`）に実際に載っていることを確認した。

今ラウンドで重点的に見た点の結論を先に書く。

- **`sessionEpoch` 照合の非開示（AC-9）** — 署名不正 / 期限切れ / 世代不一致 / アカウント不在の4つがすべて `null` に落ちる。`currentUser.test.ts` の "gives one indistinguishable answer…" が3本を1配列で突き合わせ、第3のレグを production が実際に投げる `SystemError(NOT_INITIALIZED)` で駆動している。
- **翻訳の幅** — `SystemErrorCode.NotInitialized` を投げる箇所はリポジトリ全体で `migrationGate.ts` の未初期化分岐1点のみ。`try` は `readAccountState` の1呼び出しだけを囲み `code` 一致でしか畳まない。広すぎる側は "lets a system failure that is not an uninitialised object through"、狭すぎる側は第3のレグが固定している。
- **既存 cookie（`epoch` なし）** — `parsePayload` が `epoch` 欠落を `null` にし、`hmacSessionCodec.test.ts` の "rejects a correctly signed token minted before the generation joined the payload" が改ざん経路とは別にその経路を歩いている。
- **`react.cache` の畳み込み** — 引数を取らないので1レンダー内でのみ畳まれる。"keeps no answer across requests and re-reads the generation" が `accountReads` のリセット付きで再読みを固定しており、世代跨ぎの畳み込みが無いことの証拠になっている。
- **前ラウンド W-001 / W-002 / W-003 の解消を確認した** — `startSession` の `null` 分岐テスト（`session.test.ts` "refuses to issue a token when the account read comes back empty"）と検証側の `AccountAnswer = number | SystemError | null` による `null` レグが両方入り、非対称の両脚が固定された。`status` を誰も読まない件は `currentUser.ts:37-41` に「Limit: no guard reads `status` today…」として1文の限界宣言が入った（CLAUDE.md の要求を満たす形）。冒頭 JSDoc の「a single port call」も "two port calls and the revocation rule that joins them" に直っている。
- **`endSession()` の失敗モード（本ラウンドの重点）** — `writeSessionCookie` は `setResponseHeader` の throw を `SystemError(SESSION_ERROR)` に翻訳するので、`requireUserId` のリダイレクト経路が理論上 redirect ではなく system error になりうる。ただし実体は `event.res.headers.set(name, value)` であり、値は定数から組み立てた固定文字列（`buildSessionCookie(null, …)`）なので `Headers.set` が投げる余地が無く、`getH3Event()` の要求する request context は同じ関数の成功パス（`setResponseHeader("cache-control", …)`）が既に前提にしている。**新しい失敗モードは持ち込んでいない**と判断した。
- **成功パスで書かれていないこと** — `endSession()` は `userId !== null` の早期 return より後にあり、"marks an authenticated response as uncacheable" が成功時のヘッダを `[["cache-control", …]]` 完全一致で固定しているので、成功パスへの混入は赤くなる。
- **3経路の非開示を壊していないこと** — 無条件呼び出しなので分岐が無く、"clears the session cookie whichever way the token was refused" が3経路すべてで同じ `Set-Cookie` が1本だけ出ることを固定している。cookie 不在（第4の `null`）でも同じものが書かれるだけで、区別材料にならない。
- **transport 境界** — `serverData(loadCurrentUser)` に流れる `userId` は `requireUserId()` 由来のサーバー側の値であって外部入力ではない。`loginFn` / `signupFn` の `inputValidator`（`validateInput(loginSchema)` 等）も `validateSearch` も本 PR で変更されていない。
- **`extractSerializedError` の不変条件** — `currentUser.ts` の再 throw は `callDurableObject` / `rebuildRpcError` を通った後の値で、wire の生の形を投げ直していない。`errorResponse.ts` / `errorDisplay.ts` は本 PR で無変更、status マッピングは `kind` 駆動のまま。
- **`CurrentUserView` の DTO 変更への追従** — 表示判定は `filter(usableForLogin)` で行われ `kind` では判定していない。`kind` は `const unhandled: never` で閉じ、空 SSO ラベルは `SSO_FALLBACK_LABEL` に倒れる。6ケースの単体テストがこの3点をそれぞれ固定している。DTO から verifier / SSO subject / アドレスが落ちていることも `view.ts` / `rpc.ts` で確認した。
- **ミューテーションの3層** — 本 PR は画面追加が無く `LoginForm` / `SignupForm` / `LogoutButton` に手が入っていない。DTO 変更の追従は表示のみ。
- **ビューとロジックの切り分け** — `loginMethodLabels` が `state => UI` の純粋関数として切り出され、副作用（`requireUserId` / `loadCurrentUser`）はコンポーネント最外殻に残っている。戻り値が `readonly [string, ...string[]] | null` で「空配列」という不正状態が型で排除されている点も良い。
- **`instanceof` によるエラー判定** — 担当範囲に無し。`isSystemError` / `isRedirect` の構造的ガードのみ。
- **cookie 属性** — `Path=/` / `HttpOnly` / `SameSite=Lax` / `Max-Age` が `session.test.ts` で固定されたまま。`secure: import.meta.env.PROD` も不変。
- **残す必要のない記述** — コード・コメント中に指摘への弁明や修正の経緯は見当たらなかった。
- **スコープ逸脱** — presentation 側に「含まれないもの」（#12 / #44 / 退会 saga / `changePassword`）へ踏み込んだ画面・導線の追加は無い。

## Blockers

なし。

## Warnings

### [W-001] `apps/web/app/presentation/currentUser.ts:104-108` / `apps/web/app/presentation/authState.ts:21-22` — 無条件 `endSession()` が、死んだ cookie が実際に残る経路には掛かっていない

`requireUserId` の新しいコメントは、cookie を消す理由をこう述べている。

```
// Unconditional, and that is what keeps the three refusals
// indistinguishable: whichever one it was, that token will never pass
// again, so leaving it in the browser only buys a Durable Object round
// trip on every later navigation.
```

しかし保護画面へのナビゲーションで**その往復を実際に払っているのは `requireUserId` ではなく `readAuthStateFn`** である。`_app.tsx` の `beforeLoad` は `readAuthStateFn()` を呼び、そこが `getCurrentUserId()`（＝DO への `readAccountState` 1往復）を実行して `{ authenticated: false }` を返し、`beforeLoad` 自身が `/login` へ `throw redirect` する。`_app` 配下の唯一の実データ画面 `/_app/settings` でも、`renderSettings` の loader は `beforeLoad` の後に走るので、世代不一致の cookie を持つ利用者は**ドキュメントロードでもクライアント遷移でも `requireUserId` に到達しない**。つまり:

- cookie はブラウザに残り続ける（`readAuthStateFn` は `boolean` を返すだけで cookie に触らない）
- 以後のナビゲーションのたびに `readAuthStateFn` が DO 往復を1本消費し続ける — コメントが「潰した」と述べているコストがそのまま残る

`requireUserId` の拒否枝に実際に届くのは、(i) `LogoutButton` の server function、(ii) `beforeLoad` 通過後・leaf レンダーまでの間に失効した競合ケース、の2つに限られる。死んでいる訳ではないが、主経路ではない。

加えて、`getCurrentUserId()` は `beforeLoad` の `readAuthStateFn` と loader の `renderSettings` で**別々のサーバー関数リクエスト**として各1回走る。`react.cache` の畳み込みは1レンダー内に閉じるのでこの2本は畳まれず、保護画面1ナビゲーションあたり `account` の読み取りは2回になる。plan.md のリスク欄が挙げる「緩和は `react.cache` による1リクエスト1回への畳み込みだけ」は、この意味では実測より楽観的に読める。`authState.ts` にはテストが無いので、この経路は挙動として何も固定されていない。

セキュリティ上の穴ではない（fail closed で判定は毎回やり直される）。指摘は (a) 前ラウンドの修正が主経路に効いていないこと、(b) コメントが達成していない効果を根拠として述べていること、の2点。

**提案:** どちらか一方。

(a) `authState.ts` の `readAuthStateFn` で `authenticated === false` のとき `endSession()` を呼ぶ。無条件なので4つの `null` 経路を区別せず、非開示はそのまま保たれる（cookie 不在なら Max-Age=0 の書き込みが no-op になるだけ）。同関数は `noStoreMiddleware` を通っているので `Set-Cookie` がキャッシュされる心配も無い。合わせて `authState.test.ts` を1本置き、`authenticated: false` のとき期限切れ cookie が1本書かれること・`true` のとき書かれないことを固定する。

(b) `requireUserId` 側に留めると決めるなら、コメントから「every later navigation」の主張を落とし、「主経路は `_app.tsx` の `beforeLoad` が先に折り返すため、ここに到達するのは server function 呼び出しと失効の競合に限られる」を限界として1文で書く（CLAUDE.md「its limit stated alongside it in its own sentence」）。

## カバレッジ

一覧127件と1対1で対応させる。

### スキップ

| # | パス | 理由 |
|---|---|---|
| 3–21, 23–25 | `.thread/64/progress.md` / `review/review-001-*` / `review-002-*` / `review-003-*` / `review/triage.md` / `steps.md` / `testing.md`（22件） | 作業記録（Phase 7 で整理）。前ラウンドのレビュー成果物はゼロベース方針により参照しない |
| 36 | `docs/backend_implementation_example.md` | backend 観点 |
| 38, 39, 40 | `adapters/cloudflare/__tests__/helpers.ts` / `migrationGate.integration.test.ts` / `schema.integration.test.ts` | adapter 観点 |
| 41–46 | `adapters/cloudflare/crypto/**`（テスト3・実装3） | adapter 観点（鍵・導出） |
| 49 | `adapters/cloudflare/identityDirectoryDurableObject.ts` | adapter 観点 |
| 52, 53, 54 | `adapters/cloudflare/schema/identityDirectory.ts` / `plan.ts` / `userData.ts` | adapter 観点 |
| 55–61 | `adapters/cloudflare/stores/**`（テスト3・実装4） | adapter 観点 |
| 62 | `adapters/cloudflare/unitOfWork.ts` | adapter 観点 |
| 64–72 | `adapters/d1/**`（9件、削除4件を含む） | adapter 観点 / D1 撤去 |
| 74 | `adapters/webcrypto/__tests__/pbkdf2PasswordHasher.test.ts` | コメント内の参照更新のみ。adapter 観点 |
| 79 | `application/__tests__/helpers.ts`（削除） | application 観点 |
| 81 | `application/di/secrets.ts` | 差分は読んだが判断は adapter / 鍵管理の観点に委ねる |
| 84, 85 | `application/execution/legacyUnitOfWork.ts`（削除） / `unitOfWork.ts` | application 観点 |
| 86–93 | `application/identity/__tests__/**`（統合テスト・helpers・tuning 8件） | application 観点 |
| 97 | `application/identity/registerWithPassword.ts` | application 観点。`startSession` 到達条件のみ確認済み（下の32・33の根拠として） |
| 102 | `domain/common/transactionalRepository.ts` | domain 観点 |
| 103–108, 110–112 | `domain/identity/**`（9件） | domain 観点 |
| 113–125 | `spec/**`（13件） | spec 観点 |

### 確認

| # | パス | 見た点 |
|---|---|---|
| 1 | `.thread/64/adr.md` | ADR-004（`sessionEpoch` 照合の設置場所）/ ADR-015 / ADR-016。翻訳の幅とキャッシュを張らない判断の根拠 |
| 2 | `.thread/64/plan.md` | AC-5 / AC-9、スコープ「含まれないもの」、リスク欄（`react.cache` の畳み込み・JSDoc 同時修正）、テスト方針の配置とプール |
| 22 | `.thread/64/review/triage-keys.md` | wont-fix 5件。presentation 関連2件（`getCurrentUser.ts/RPC統合`、`TC-getCurrentUser-002,004/復元`）は再指摘していない |
| 26 | `apps/web/.dev.vars.example` | `IDENTITY_MAIL_ENCRYPTION_KEY` の追加と「両 Worker へ配らない」根拠、`DIRECTORY_ROUTING_SECRET` の所有者記述。secret がクライアントへ届く経路が無いこと |
| 27 | `apps/web/app/components/settings/CurrentUserPanel/index.tsx` | `usableForLogin` 基準の射影、`kind` の `never` 網羅、空ラベルのフォールバック、`readonly [string, ...string[]] \| null` による空状態の型的排除、`truncate` |
| 28 | `apps/web/app/components/settings/__tests__/currentUserPanel.test.ts` | 6ケース（email 単独 / SSO 専用 / 両方の順序 / 全滅 / 空集合 / 空ラベル）。`vitest list` でルート config に実際に載っていることを確認 |
| 29 | `apps/web/app/presentation/__tests__/currentUser.test.ts` | 世代照合8本。非開示3経路の1配列突き合わせ、翻訳の幅の両側、リクエスト跨ぎの再読み、`account === null` レグ（W-001 #003 の解消）、cookie 破棄の3経路一致 |
| 30 | `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts` | コンテナ fixture の `identityGateway` / `identityTuning` 差し替えのみ。status マッピングと `kind` 駆動は不変 |
| 31 | `apps/web/app/presentation/__tests__/session.test.ts` | `issue` の3引数化、cookie 属性（Path / HttpOnly / SameSite=Lax / Max-Age）、`SESSION_ERROR` への翻訳、`readAccountState → null` で `DATA_INTEGRITY_ERROR`・token 未発行・cookie 未書き込み |
| 32 | `apps/web/app/presentation/currentUser.ts` | 本レビューの中心。無条件 `endSession()`、翻訳の幅、`status` の限界宣言、冒頭 JSDoc の更新。W-001 |
| 33 | `apps/web/app/presentation/session.ts` | `readAccountState` の前置きと `null` 分岐、`writeSessionCookie` の唯一の広域 catch とその翻訳 |
| 34, 35 | `apps/web/wrangler.production.toml.tpl` / `wrangler.staging.toml.tpl` | secret 投入手順に state Worker 側の鍵2本が追記され、投入漏れ時の症状が書かれている |
| 37 | `docs/test.md` | fake の4件化、`trippingIdentityGateway` の位置づけ、include allow-list の付け替え記述。新規 presentation テストが「どのプールでも走らない」状態になっていないこと |
| 47 | `adapters/cloudflare/doStubs.ts` | `userDataStub` の入力ガードと `callDurableObject` の2チャネル分離（envelope とプラットフォーム失敗） |
| 48 | `adapters/cloudflare/durableObjectBase.ts` | `runUnitOfWork` / `runInitializingUnitOfWork` シーム。presentation からは触れないことの確認 |
| 50 | `adapters/cloudflare/identityGateway.ts` | `readAccountState` / `readUserSettings` / `findCredentialLocator` の宛先と鍵の届く範囲 |
| 51 | `adapters/cloudflare/migrationGate.ts` | `NotInitialized` の唯一の発生点であること、`SchemaVersionAhead` / `ConfigurationError` と別符号であること（翻訳の幅の根拠） |
| 63 | `adapters/cloudflare/userDataDurableObject.ts` | `readAccountState()` / `readUserSettings()` が `null` を返す条件 |
| 73 | `adapters/webcrypto/__tests__/hmacSessionCodec.test.ts` | `mintToken` による「epoch 以前のトークン」の直接生成と TTL 境界の維持 |
| 75 | `adapters/webcrypto/hmacSessionCodec.ts` | payload の `epoch` 追加、`parsePayload` の欠落拒否、"Stateless by design" の書き換えと `ttlMs` の理由差し替え |
| 76, 77 | `application/__tests__/fakes.ts` / `fakes/fakeIdentityGateway.ts` | 全12メソッド total 実装のトリップワイヤ。ポート追加で presentation の3スイートが赤くなること |
| 78 | `application/__tests__/fakes/fakePasswordHasher.ts` | JSDoc の射程明示のみ（挙動変更なし） |
| 80 | `application/di/__tests__/requestContainerConfig.test.ts` | `config` に routing secret が混入しないことの追加検証 |
| 82 | `application/di/serverCloudflare.ts` | `RequestServerConfig` の `bindings` 化、`identityGateway` / `identityTuning` の組み立て |
| 83 | `application/di/types.ts` | `RequestContainer` から `unitOfWorkProvider` が消え `identityGateway` / `identityTuning` が入る。presentation が読むのは `config` / `sessionCodec` / `identityGateway` のみ |
| 94 | `application/identity/gateway.ts` | `readAccountState` の契約（`AccountStateView \| null`）。発行側 / 検証側の非対称の型的根拠 |
| 95 | `application/identity/getCurrentUser.ts` | 4往復の内訳、1件だけ復号する経路、`NotFoundError` / `DataIntegrityError` の使い分け、DTO への詰め替え |
| 96 | `application/identity/loginWithPassword.ts` | 応答の一様性（`INVALID_CREDENTIALS` 単一）と、JSDoc に明示された残差。`errorDisplay` 側の文言が登録の有無を漏らさないこと |
| 98 | `application/identity/rpc.ts` | `AccountStateView` / `CredentialRefInput` の形。primitive のみで branded 型が渡らないこと |
| 99 | `application/identity/tuning.ts` | presentation のテスト fixture が `createIdentityTuning()` を素で呼べること |
| 100 | `application/identity/view.ts` | `CurrentUserView` の DTO 変更。`credentials[]` に verifier / SSO subject / アドレスが載っていないこと |
| 101 | `application/ports/sessionCodec.ts` | `issue` / `verify` のシグネチャ変更と「判定はしない、突き合わせは呼び出し側」の契約 |
| 109 | `domain/identity/ports/credentialMappingRepository.ts` | `CredentialKind = "email" \| "sso"` の閉じ方（`CurrentUserPanel` の `never` 網羅の型的根拠） |
| 126, 127 | `vitest.config.d1.ts` / `vitest.config.do.ts` | identity 統合テストのプール付け替えが同一変更で行われ、どのプールにも属さないディレクトリが生じていないこと |

差分外で読んだもの（判断材料）: `apps/web/app/routes/_app.tsx`、`apps/web/app/routes/_app/settings.tsx`、`apps/web/app/presentation/authState.ts`、`noStoreMiddleware.ts`、`serverAction.ts`、`errorDisplay.ts`、`components/auth/LoginForm/**`。

合計: 確認 37件 / スキップ 90件 = 127件。

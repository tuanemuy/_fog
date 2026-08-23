# Presentation Review #001

**Date:** 2026-08-23
**Round:** 1回目

---

## Summary

- Blockers: 1
- Warnings: 6
- Verdict: **BLOCKED**

---

### Presentation / Frontend

#### Blockers

- **[B-001]** 「アカウント不在も区別できない」というテストの主張が、出荷されている唯一の `IdentityGateway` 実装では成立しない（テストが偽の安全性を固定している）
  - 場所: `apps/web/app/presentation/__tests__/currentUser.test.ts:190`（`it("gives one indistinguishable answer to a refused signature, a stale generation and a missing account")`）／ `apps/web/app/presentation/currentUser.ts:18-32`（JSDoc）
  - 理由:
    テストは `trippingIdentityGateway` の `readAccountState` に `null` を返させて「署名不正 / 世代不一致 / アカウント不在」の3つが同じ `null` になることを固定している。しかし本番経路は `createIdentityGateway`（`packages/core/src/adapters/cloudflare/identityGateway.ts:151`）→ `userDataStub(...).readAccountState()` → `runUnitOfWork` → `enterRpc` → `runMigrationGate` であり、User Data DO は `allowInitialize: false` なので**未初期化 DO では `null` ではなく `SystemError(NOT_INITIALIZED)` が投げられる**（`packages/core/src/adapters/cloudflare/migrationGate.ts:117-122`）。
    つまり `getCurrentUserId` の `account === null` 枝は本番では到達不能で、アカウント不在は `null`（→ `/login` へ 302）ではなく **500** として現れる。3つの答えは1つではない。
    そしてこれは事故ではなく、`.thread/64/adr.md` ADR-004 の Consequences L142 が「署名は正しいが DO にアカウントが無いセッションは、失効ではなくシステムエラーとして現れる。**これは規則からの帰結であり、緩めない。**」と**明示的に決めている**。したがって設計と実装は一致しており、**食い違っているのはテストと JSDoc だけ**である。
    問題の重さは「テストが落ちない」ことにある。この行を読んだ将来の実装者は「アカウント不在は隠されている」という保証を得るが、実際には得ていない。CLAUDE.md の「Any guarantee ... needs either a test or a type that fails when it breaks, or its limit stated alongside it in its own sentence」に対して、ここは**限界が書かれていないうえに、限界の逆を主張するテストが付いている**という最悪の形になっている。`currentUser.ts` の JSDoc も「All three answer `null`, because saying *why* a token was refused tells an attacker **whether the account exists** and what has happened to it.」と、まさに隠せていない事実を根拠として挙げてしまっている。
    実害の見積もり: 有効署名つきの存在しない `userId` のトークンは `SESSION_SECRET` を持つ側しか作れないので、外部からの列挙オラクルにはならない。ただし退会完走後（#74）やアカウント DO を失った状態では、`_app.tsx` の `beforeLoad` が呼ぶ `readAuthStateFn` が毎回 500 になり、**保護画面が全滅したまま「ログアウトされて `/login` に戻る」という回復もしない**。これも ADR-004 が受け入れた帰結だが、テストと JSDoc がそれを隠している以上、次のスライスがこの状態を「無い」と思って設計する。
  - 提案: 次の2点。どちらも実装は変えない。
    1. テストから missing account の脚を落とす。落とすだけにせず、**実挙動（`readAccountState` が投げるときに `getCurrentUserId` も投げ、`null` に落とさないこと）を固定するテストに置き換える**と ADR-004 の決定がテストで守られる。`trippingIdentityGateway` の override で `readAccountState` に `SystemError(NotInitialized)` を投げさせれば書ける。
    2. `currentUser.ts` の JSDoc に ADR-004 L142 の限界を**独立した一文で**足す（例: 「未初期化の User Data DO に対する照合は、ゲートの fail-closed により `SystemError` として抜ける。区別できない3つは署名・期限・世代であって、アカウントの存在はここに含まれない」）。ついでに「whether the account exists」を根拠から外す。
    - `session.ts:55-60` の `account === null` 枝も同じ根で到達不能。JSDoc の「A caller reaching this without an initialised account」は本番では `readAccountState` の throw が先に立つので、枝を残すなら防御的である旨を、消すなら消す旨をはっきりさせる（W-003 と併せて）。

#### Warnings

- **[W-001]** 「毎回問い合わせる」テストが環境依存で、同ファイルの JSDoc と主張が逆
  - 場所: `apps/web/app/presentation/__tests__/currentUser.test.ts:171`（`it("consults the account on every call rather than answering from the first one")`）
  - 理由: `getCurrentUserId` は `react.cache` で包まれている。`cache()` は React のレンダースコープの外では素通し（毎回実行）なので、このテストが `null` を得るのは**実装の性質ではなく vitest（React レンダー外）の性質**による。実際の RSC レンダー中は同一リクエスト内で確実にメモ化され、「every call」ではない。`currentUser.ts` の JSDoc 自身が「`react.cache` folds the read to once per request」と書いており、テスト名と正面から矛盾する。
    テストとしては無意味ではない（世代照合を消せば落ちる）が、それは1つ上の `it("refuses a token issued before the generation advanced")` と同じことを確かめているだけで、名前が主張している性質は確かめていない。
  - 提案: テスト名を実際に固定している内容（例: 「世代の再読み取りに前回の答えを使い回さない」ではなく「照合はモジュールスコープに結果を溜め込まない」）へ改めるか、JSDoc に合わせて「畳み込みの単位はリクエストであり、リクエストを跨いだキャッシュは無い」という表現に揃える。

- **[W-002]** `epoch` を持たない既存 cookie の扱いに、明言された保証はあるがテストが無い
  - 場所: `packages/core/src/adapters/webcrypto/hmacSessionCodec.ts:116-119`（`parsePayload` のコメント）／ `packages/core/src/adapters/webcrypto/__tests__/hmacSessionCodec.test.ts`
  - 理由: 「A token minted before the generation was part of the payload has nothing to compare against, so it is refused rather than defaulted」は、**デプロイ時に全既存セッションがどうなるかを決める**保証である。ところがテストには `{ uid, exp }` だけの payload を**同じ秘密鍵で正しく署名して** `verify` に渡すケースが無い。署名検証は `parsePayload` より前に走るので、既存のタンパリング系テスト（`forged` は署名を流用するだけで署名が合わない）はこの枝を通らない。`epoch` を `?? 0` にデフォルトする実装に書き換えても、テストは1本も落ちない。
  - 提案: 同じ `SECRET` で `{ uid, exp }` を `crypto.subtle.sign` して組み立てたトークンを `verify` が `null` にすることを1本足す。ロールアウト時の挙動（全セッションが `/login` へ落ちる）を固定する意味もある。

- **[W-003]** `startSession` が `AccountStateView.status` を読み捨てている
  - 場所: `apps/web/app/presentation/session.ts:54-65`
  - 理由: `readAccountState` は `status: "active" | "deliting" | "deleted"` 相当を返すのに、`sessionEpoch` だけを取り出して `status` を無視している。`beginDeletion` が `session_epoch` を同一文で進めるので**既存**セッションは死ぬが、**その後に発行される**セッションは何も止めない。退会 saga の呼び出し元は本 PR のスコープ外（plan.md「含まれないもの」）なので今すぐ壊れはしないが、型は `status` を差し出しており、それを無視していることはコードにもコメントにも書かれていない。`getCurrentUserId` 側も同様に `status` を見ていない。
  - 提案: (a) `status !== "active"` ならセッションを発行しない、または (b) 「退会側の失効は `sessionEpoch` が担うので `status` はここでは見ない。#74 で `status` を見る必要が出たらここが変更点」という限界を JSDoc に一文で置く。どちらでもよいが、無言で捨てるのはやめる。

- **[W-004]** ログイン方式が1つも無いとき、`認証方式` 行が空文字で描画される
  - 場所: `apps/web/app/components/settings/CurrentUserPanel/index.tsx:29-41, 60-65`
  - 理由: `loginMethodLabels` は `usableForLogin` で絞ってから `join("、")` するので、絞った結果が空配列だとラベルは `""` になり、見出しだけの行が残る。`CurrentUserView.credentials` は `readonly CredentialView[]` で非空も「1つは `usableForLogin`」も型で保証されていない。`User.reconstruct` の JSDoc は**空のクレデンシャル集合を saga の正当な中間状態として明示的に許している**し、`getCurrentUser` が弾くのは「`kind: "email"` の要素が1つも無い」場合だけで、「`usableForLogin` の要素が1つも無い」（クレデンシャル変更中 / SSO 解除の中間状態）は素通りする。
    CLAUDE.md の「Make illegal states unrepresentable at the type level」および「view は `state => UI` の純粋関数」という観点では、表示できない状態を空文字に潰しているのが問題で、空文字は UI 上「壊れている」ようにしか見えない。
  - 提案: `loginMethodLabels` の戻り値を「空でない配列」または「表示すべきものが無い」という直和で表し、後者は明示的な文言（例: 「ログイン方法が設定されていません」）に落とす。もしこの状態が本当に起こり得ないなら、`getCurrentUser` 側で `usableForLogin` の要素が0件であることを `SystemError(DataIntegrityError)` として弾く（`kind: "email"` 不在をそう扱っているのと同じ理由が同じ強さで当てはまる）。

- **[W-005]** `loginMethodLabels` が DTO 型を import せず、構造をインラインで再宣言している
  - 場所: `apps/web/app/components/settings/CurrentUserPanel/index.tsx:29-35`
  - 理由: 引数型が `{ kind: "email" | "sso"; label: string; usableForLogin: boolean }[]` と手書きで、`@repo/core/application/identity/view` の `CredentialView` を使っていない。今は `kind` の union が一致しているので `kind` が増えれば呼び出し側が型エラーになるという保護が効くが、その保護は**たまたま**であって意図として書かれていない（誰かがこのローカル型を広げれば、未知の `kind` が黙って `credential.label` にフォールバックする）。DTO はまさにこの画面のために `usableForLogin` を持たされたのだから、参照は1本にしたい。
  - 提案: `import type { CredentialView } from "@repo/core/application/identity/view";` して `readonly CredentialView[]` を受ける。`kind` の網羅は `switch` + `never` で閉じると、union が増えたときに view 側がコンパイルエラーで気づける。

- **[W-006]** 設定画面1描画あたりの DO 往復が増え、うち2本は同じ User Data DO への別エントリ
  - 場所: `packages/core/src/application/identity/getCurrentUser.ts:41-56` ／ `apps/web/app/presentation/currentUser.ts:43-45`
  - 理由: `/settings` の描画で走る RPC は、`getCurrentUserId` の `readAccountState`（User Data DO）、`getCurrentUser` の `readUserSettings`（同じ User Data DO）、`findCredentialLocator`（同じ User Data DO）、`readCanonicalForUser`（Identity Directory DO）で、**同一オブジェクトに3本、直列で**打っている。さらにクライアント遷移では `beforeLoad` の `readAuthStateFn` が別リクエストとして `readAccountState` をもう1本打つ（`react.cache` はリクエストを跨がない）。
    `readAccountState` が毎回必要なのは AC-9 の要求そのものなので削れないが、`readUserSettings` と `findCredentialLocator` は同じ DO の同じトランザクション境界で1本にまとめられる（`getCurrentUser` は両方の結果を必ず同時に使う）。
  - 提案: 少なくとも `readUserSettings` + `findCredentialLocator` を1エントリに畳む案を検討し、採らないなら「3本に分けているのは○○のため」を `getCurrentUser` の JSDoc に足す。現状の JSDoc は「Two Durable Objects, in order.」と書いていて、**同じ DO を2回叩いていることには触れていない**ので、読み手は2往復だと誤解する。

---

### 確認できた点（指摘ではない）

- **`sessionEpoch` の設置場所**は ADR-004 のとおり `getCurrentUserId` にあり、`requireUserId` が既存どおり `/login` へのリダイレクトに変換する。世代不一致が「期限切れと同じリダイレクト」になることはテストで固定されている（`currentUser.test.ts:211`）。
- **キャッシュを張っていない**こと自体は正しい。`getCurrentUserId` は `react.cache` のみで、TanStack Router の `staleTime` 側にセッション判定を持ち込んでいない。`readAuthStateFn` は `noStoreMiddleware` を保っている。
- **`SessionCodec` の契約変更が port → adapter → 呼び出し元まで型で貫通**している。`issue(userId, sessionEpoch, now)` は引数追加なので、`sessionEpoch` を渡し忘れた実装は型で落ちる。`verify` の戻りに `sessionEpoch` を足したことで、照合を消した実装は未使用変数としてしか残らない（そこは型では守れないため B-001 の指摘対象になる）。
- **transport 境界**に変更は無い。`validateSearch` / `inputValidator` を持つファイルは1つも差分に入っておらず、`serverData` に渡っている `userId` は `requireUserId()`（セッション由来、サーバー生成）だけで、外部入力は流れていない。
- **`extractSerializedError` の不変条件**は保たれている。DO 越しのエラーは `callDurableObject` → `rebuildRpcError` でクラスに組み直されており、wire の値をそのまま throw する経路は増えていない。`doStubs.ts` の差分はスタブ選択ヘルパーの追加のみ。
- **HTTP status マッピングと秘匿**は `kind` 駆動のまま。`startSession` / `getCurrentUser` が新たに投げる `SystemError` は `redactForClient` で `code: null` + 汎用文言に潰され 500 になるので、**文言からは登録の有無も内部状態も漏れない**（漏れるのはステータスの違いだけで、それが B-001）。
- **ログイン失敗の一様性**は維持・拡張されている。到達性検査・世代不一致・ロックアウト・変更中のいずれも同じ `ValidationError("INVALID_CREDENTIALS")` で、`loginWithPassword.ts` の JSDoc が等化の残余（未登録アドレスは失敗報告の1往復ぶん速い）を独立した段落で明記している。
- **`CurrentUserView` の DTO 変更への追従**は済んでおり、判定は `kind` ではなく `usableForLogin` に基づいている（`CurrentUserPanel/index.tsx:36`）。SSO 解除導線・パスワード変更導線は本 PR に画面が無く（#12 の範囲）、`kind: "sso"` 限定の出し分けは現時点で該当コード無し。
- **ミューテーションの3層**は無傷。`LoginForm` / `SignupForm`（`useActionState`）と `LogoutButton`（`useTransition`）はいずれも差分に入っておらず、`startSession` の署名も変わっていないので島側は素通り。本 PR は画面追加を伴わないという前提と一致する。
- **`instanceof` によるエラー判定**は presentation にも adapter にも新規追加なし（差分中の `instanceof` は削除された D1 ヘルパーの1件のみ）。
- **弁明・経緯の残骸**は presentation 側のコード / コメントに見当たらない。Issue 番号への言及も `.dev.vars.example` の秘密鍵オーナーシップ表（他スライスへの引き渡し先を示す実務的な参照）に留まっており、コード中の経緯説明ではない。
- **スケルトンとの整合**: `CurrentUserPanel` の変更は `認証方式` の値スパンに `min-w-0 truncate` を足しただけで、DOM 構造は不変。`SettingsSkeleton` の形状は追従不要。

---

### 補足: 対象ファイル数について

指示には「一覧の91件」とあるが、提示された変更ファイル一覧を数えると **92件** ある。以下のカバレッジは 92件（確認33 + スキップ59）で1対1に対応させている。

---

#### カバレッジ

- 確認:
  `.thread/64/plan.md`,
  `.thread/64/adr.md`,
  `apps/web/.dev.vars.example`,
  `apps/web/app/components/settings/CurrentUserPanel/index.tsx`,
  `apps/web/app/presentation/currentUser.ts`,
  `apps/web/app/presentation/session.ts`,
  `apps/web/app/presentation/__tests__/currentUser.test.ts`,
  `apps/web/app/presentation/__tests__/session.test.ts`,
  `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts`,
  `docs/test.md`,
  `packages/core/src/application/ports/sessionCodec.ts`,
  `packages/core/src/adapters/webcrypto/hmacSessionCodec.ts`,
  `packages/core/src/adapters/webcrypto/__tests__/hmacSessionCodec.test.ts`,
  `packages/core/src/application/identity/view.ts`,
  `packages/core/src/application/identity/getCurrentUser.ts`,
  `packages/core/src/application/identity/gateway.ts`,
  `packages/core/src/application/identity/rpc.ts`,
  `packages/core/src/application/identity/loginWithPassword.ts`,
  `packages/core/src/application/identity/registerWithPassword.ts`,
  `packages/core/src/application/identity/tuning.ts`,
  `packages/core/src/application/di/types.ts`,
  `packages/core/src/application/__tests__/fakes.ts`,
  `packages/core/src/application/__tests__/fakes/fakeIdentityGateway.ts`,
  `packages/core/src/adapters/cloudflare/identityGateway.ts`,
  `packages/core/src/adapters/cloudflare/doStubs.ts`,
  `packages/core/src/adapters/cloudflare/durableObjectBase.ts`,
  `packages/core/src/adapters/cloudflare/migrationGate.ts`,
  `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`,
  `packages/core/src/domain/identity/entity.ts`,
  `spec/testcases/identity/getCurrentUser.md`,
  `spec/testcases/identity/registerWithPassword.md`,
  `vitest.config.d1.ts`,
  `vitest.config.do.ts`
  （33件）

- スキップ:
  - `.thread/64/{progress,steps,testing}.md` — 進行管理・手順・手動テスト手順で、presentation の設計判断を含まない（設計判断は adr.md 側で確認済み）。（3件）
  - `docs/backend_implementation_example.md` — バックエンド実装例。frontend 側の例示は無変更。（1件）
  - `packages/core/src/adapters/cloudflare/__tests__/{helpers.ts,migrationGate.integration.test.ts,schema.integration.test.ts}` — DO 基盤・スキーマの統合テストで adapter 観点。（3件）
  - `packages/core/src/adapters/cloudflare/crypto/**`（`canonicalCipher.ts`, `keyring.ts`, `locatorDerivation.ts` と対応する2テスト）— 暗号プリミティブで presentation から到達しない。（5件）
  - `packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts` — Identity Directory 側の RPC 実装で adapter 観点。（1件）
  - `packages/core/src/adapters/cloudflare/schema/{identityDirectory,plan,userData}.ts` — DDL / migration plan。（3件）
  - `packages/core/src/adapters/cloudflare/stores/**`（4実装 + 2統合テスト）— DO 内ストア実装で adapter 観点。（6件）
  - `packages/core/src/adapters/cloudflare/unitOfWork.ts` — UoW コンテキスト構成で adapter 観点。（1件）
  - `packages/core/src/adapters/d1/**`（`__tests__/helpers.integration.test.ts`, `__tests__/helpers.ts`, 削除3件, `repositories/userRepository.ts` 削除）— D1 経路の削除・整理で、presentation からの参照は元々無い。（6件）
  - `packages/core/src/application/di/{__tests__/requestContainerConfig.test.ts,secrets.ts,serverCloudflare.ts}` — DI 合成と秘密鍵検証。`RequestContainer` の型変更（`types.ts`）だけ presentation 観点で確認済み。（3件）
  - `packages/core/src/application/__tests__/helpers.ts` — 削除された D1 テストコンテナ。（1件）
  - `packages/core/src/application/execution/{legacyUnitOfWork.ts,unitOfWork.ts}` — UoW 契約で application/adapter 観点。（2件）
  - `packages/core/src/application/identity/__tests__/**`（7件）— usecase の統合 / 単体テストで usecase 観点。presentation 側のセッションテストは別途確認済み。（7件）
  - `packages/core/src/domain/identity/__tests__/entity.test.ts` — ドメイン単体。（1件）
  - `packages/core/src/domain/identity/errorCode.ts` — ドメインのエラーコード定義。（1件）
  - `packages/core/src/domain/identity/ports/**`（5件）— ドメインポート契約で domain 観点。（5件）
  - `packages/core/src/domain/identity/valueObject.ts` — VO 定義で domain 観点。（1件）
  - `spec/{database/index.md,domains/identity.md,domains/index.md,inventory/adapter.md,inventory/domain.md,inventory/test.md,inventory/usecase.md,rotation/index.md,usecases/identity.md}` — 台帳・設計仕様で spec 観点。presentation に関わる `testcases/identity/` の2件のみ確認済み。（9件）

  （59件）

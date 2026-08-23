# ADR — Issue #64: クレデンシャル基盤・ログイン到達性検査

本 Issue は spec-slice だが、spec が本 Issue へ明示的に委譲している判断と、台帳行が存在しない基盤（暗号・鍵世代・セッション失効）の設計判断が発生する。それらをここに記録する。

## ADR-001: 暗号処理とトランザクション境界の切り方

### Context

`crypto.subtle.*` はすべて非同期であり、`UnitOfWorkProvider.run(fn)` のコールバックは型で同期に固定されている（`T extends Promise<unknown> ? never : T`）。したがって次の3つは**どれも `transactionSync` の中では実行できない**。

1. canonical → 全長 64 hex の HMAC 導出（`credential_mappings` / `credential_locators` の `hmac` 列と bucket 番号の材料）
2. `encrypted_canonical` の AES-256-GCM 暗号化・復号
3. パスワードの検証材料の計算（`PasswordHasher`）

一方で spec は鍵の配布先を分けている — 写像鍵 keyring は **request Worker のみ**、メール暗号鍵 keyring は **state Worker のみ**（`spec/rotation/index.md` L24–26）。「どこで計算するか」は鍵がどこにあるかで半分決まっており、残りが「トランザクションのどちら側に置くか」である。

選択肢は3つあった — (a) 暗号材料をすべてトランザクションの外で先に用意し、トランザクションはプリミティブだけを受け取る、(b) DO の中に非同期の暗号ポートを持ち、トランザクションを複数に割って挟む、(c) 暗号処理を持つ経路だけ UoW を経由しない。

### Decision

**(a) を採る。** 計算位置を3つに固定し、`transactionSync` は暗号の結果だけを受け取る。

| 計算 | 実行位置 | 根拠 |
|---|---|---|
| canonical → HMAC 導出、bucket 番号の計算 | **request Worker**（stub 選択アダプター） | 写像鍵 keyring は request Worker にしか配布されない（`spec/rotation/index.md` L24）。lookup の世代順序が「stub 選択アダプターの契約」であることも同じ帰結である（`spec/database/index.md` L725） |
| canonical の暗号化・復号 | **Identity Directory DO の中・トランザクションの外** | メール暗号鍵 keyring は state Worker にしか配布されない（同 L26）。原本が DO の外へ出ないことは `getCurrentUser` の「1件だけ復号」の前提でもある |
| パスワードの hash / verify | **request Worker** | `ADP-identity-012` / `ADP-identity-013`「実行位置は Durable Object の外」（単一スレッドの DO を長く占有させない） |

これに伴い次を規約にする。

- **DO の RPC facade は導出済みの locator（`kind` + 全長 HMAC + `generation` + bucket index）をプリミティブで受け取る。** DO 側で canonical から導出し直さない（鍵を持っていない）。
- **書き込み経路は「RPC 入口で暗号化 → `runUnitOfWork` へ暗号文・nonce・暗号世代の3値を渡す」の順**にする。`encryption_nonce` は書き込みごとに再生成し、独立列に持ち、暗号文へ連結しない（`spec/database/index.md` L679）。
- **読み出し経路は「トランザクションで行を読んで閉じる → その外で復号する」の2フェーズ**にする。復号結果をトランザクションへ戻す必要のある経路は本 Issue には無い。
- **`UnitOfWorkContext` に非同期ポートを載せない**（CLAUDE.md「Unit of Work」）。暗号ポートも例外にしない。

### Consequences

- 良い点: 同期契約が破れない。ポートの非同期例外（`PasswordHasher` / `MailSender` の2件）を増やさずに済む — 暗号は**ポートではなくアダプター内部の関数**として閉じるため、CLAUDE.md「Reference runtime」の列挙が動かない。
- 良い点: canonical の原本が DO の外へ出る経路が構造的に1本（`getCurrentUser` の自己参照 RPC の応答）に限られる。
- トレードオフ: `getCurrentUser` が **Identity Directory DO への RPC を1本増やす**。User Data DO 側からは呼べない（DO stub factory を UoW コンテキストに載せられない）ので、request Worker が2つの DO を順に叩く形になる。
- トレードオフ: RPC の signature が「暗号材料を引数に取る / 暗号文を返す」形に膨らむ。ブランド型は structured clone を越えないので、どのみちプリミティブへ落とす必要はあった。
- 限界: この分割は**単一の DO の中で「読む → 復号する → 同じ値を条件に書く」ができない**ことを意味する。本 Issue の範囲にその経路は無いが、#44 の移送（`import-remapped-mappings` の自己検証は復号を伴う）は同じ制約に当たるので、そこで再検討が要る。

---

## ADR-002: keyring / 鍵世代の持ち方（今回必要な最小形）

### Context

`spec/rotation/index.md` は鍵まわりに4つの構成要素を定めている — 写像鍵 keyring（request Worker）・**鍵コミットメント**（state Worker）・メール暗号鍵 keyring（state Worker）・`rotation_checkpoints` 表。そのうえで予約の世代ガード・退役証明の無効化・世代プローブ（active → previous → active 再プローブ）・移送 RPC 群を課している。

しかし **#44（鍵ローテーション設計）の本体はスコープ外**である。一方で `credential_mappings` / `credential_locators` は `generation` 列を持ち、DO 名は `dir:g{世代}:b{番号}` であり、bucket 番号の計算には `bucketCount` が要る。**世代の概念そのものは避けて通れない。**

### Decision

**active 1世代だけを持つ最小形を置き、previous が存在しない前提のガードは実装しない。ただし世代は最初から引数として通す。**

置くもの:

- 写像鍵 keyring `{ generation, key, bucketCount }` を **active 1件のみ**。request Worker の環境変数から読む（帰属は `apps/web/.dev.vars.example` へ追記する）
- メール暗号鍵 keyring `{ generation, key }` を **active 1件のみ**。state Worker の環境変数から読む
- `credential_mappings.generation` / `credential_locators.generation` / `encryption_generation` の各列と、DO 名の `dir:g{世代}:b{番号}` 形式は **spec どおり置く**

置かないもの（#44 へ送る）:

- **鍵コミットメント**（state Worker 側の `{ role, generation, keyDigest, bucketCount }`）と、bucket 側の4点照合
- **予約の世代ガード**と**退役証明の無効化** — どちらも「コミットメントの active 世代」を参照する規則であり、previous が存在しない状態では判定が恒等になる
- `rotation_checkpoints` 表・`previousCount`・移送 RPC 群（`remap-chunk` / `import-remapped-mappings` / `read-rotation-checkpoint`）
- **世代プローブ** — lookup は active 1回に退化する。これは spec 自身が認めている退化である（`spec/database/index.md` L725「単一世代では1回に退化する」）

規約:

- **世代を引数として通す形は最初から通す。** keyring を「1件」に固定した型（配列でなく単一値）にしない。`generation` を返さない導出関数を書かない。#44 が previous を足すときにスキーマも signature も変えずに済むことが、この最小形を許容できる唯一の条件である。

### Consequences

- 良い点: #44 の本体を先取りせずに、ログインとアカウント登録が end-to-end で成立する。
- 良い点: スキーマは spec の最終形と同じなので、#44 で表を作り直さない。
- トレードオフ: `TC-loginWithPassword-017`（両世代並存でログインできる）は**到達性検査が `generation` を見ないこと**を検証するだけになり、実際の2世代 lookup（active → previous）は検証できない。`credential_locators` に2世代ぶんの行を手で置いてテストする。
- 限界（明記）: 本 Issue の実装は **2世代並存の lookup も移送も持たない。** 鍵を実際にローテーションできる状態ではなく、`spec/rotation/index.md` の規則群のうち成立しているのは「locator は `HMAC-SHA-256(写像鍵[世代], canonical)` から導く」「bucket の DO 名は `dir:g{世代}:b{番号}`」の2点だけである。この限界は plan.md の「スコープ外」にも書く。

---

## ADR-003: `credential_mappings` の予約系操作6つの実装形

### Context

`spec/domains/identity.md` L435 は、認証情報側への書き込み操作6つ（`reserveCredential` / `activateReservation` / `cancelReservation` / `beginCredentialChange` / `promoteVerifier` / `deleteMapping`）について「**これらは `CredentialMappingRepository` のメソッドではない**」「実装形は `spec/database/index.md` と実装が決める」「ここで固定するのは名前・効果・冪等性の3つだけ」と書いている。#51 に `credential_mappings` は無いので、`DOM-identity-037` を持つ本 Issue が決める（Issue コメント 6）。

### Decision

**Identity Directory の `UnitOfWorkContext` に、読み取りポートとは別の書き込み口として生やす。**

- 読み（`findByEmail` / `findBySsoIdentity` / `findByCredentialId`）は `CredentialMappingRepository` のまま。ドメイン型を返す
- 書き（6操作）は `IdentityDirectoryUnitOfWorkContext` のメンバーとして置く。**UoW コンテキストが非集約ストアへの書き込み口の全数である**という CLAUDE.md の規約に、この6操作もそのまま従わせる
- 各操作は**単一の CAS 文**として書き、matched-row count を読み戻す。CAS 述語に入るのは `operation_id` / `change_state` / `status` / `saga_committed` / `caller_token` / `credential_id` のいずれかで、**汎用 OCC の `version` は使わない**（`credential_mappings` は `version` 列を持たない。`spec/database/index.md` L727）
- **応答の形は操作ごとに spec が指定した非対称をそのまま写す**:
  - `cancelReservation` / `deleteMapping` → **「成功」1値**。0 行と束縛不一致を区別しない（区別すると他アカウントの行の存在が漏れる）
  - `reserveCredential` → 既存の有効行があれば `ConflictError("EMAIL_ALREADY_REGISTERED")` / `ConflictError("SSO_IDENTITY_ALREADY_REGISTERED")`。**事前チェックではなく予約の獲得で判定する**
  - `promoteVerifier` → 0 行を呼び出し元へ返し、呼び出し元が「自分の残渣はもう無い」と読む
  - `activateReservation` / `beginCredentialChange` → 同じ手続き ID の行にだけ効く
- **同一トランザクションで巻き込む副作用も操作の一部として実装する** — `cancelReservation` / `deleteMapping` はその `credentialId` 宛のリセットトークン行を全削除、`beginCredentialChange` は未使用リセットトークンを全無効化、`promoteVerifier` は `failed_attempts` を 0・`next_attempt_allowed_at` を過去へ戻す

### Consequences

- 良い点: 「書き込み口は UoW コンテキストが全数」という規約が写像側でも崩れない。`spec/database/index.md` の「表 → 書き込み口」の対応が1本になる。
- 良い点: CAS 述語がすべて1文に収まるので、`ConflictError` へ倒す点と冪等に成功へ倒す点が実装上も1箇所ずつになる。
- トレードオフ: **本 Issue が実際に呼ぶのは `reserveCredential` と `activateReservation` の2本だけ**である。残る4本（`cancelReservation` / `beginCredentialChange` / `promoteVerifier` / `deleteMapping`）は契約と実装を置くが**呼び出し元が0件**になる。
- その扱い: `DOM-identity-037` が6操作すべての契約固定を要求しているので置く。ただし**呼び出し元 0 件のまま残す期間の限界を明記する** — `promoteVerifier` の「読み直した版へ揃える」規則と `cancelReservation` の座標指定は、実際の呼び出し元（#12 のリセット / #74 の後始末）が付いて初めて検証できる。本 Issue のテストが確かめられるのは CAS 述語の効き方（0 行 / 1 行）までである。
- リセットトークン行の同時削除は `password_reset_tokens` 表を要求するが、**その表は #12 のスコープである。** 本 Issue では表が無いので削除は no-op になる — この不整合は #12 で閉じる前提で、JSDoc に限界として書く。

---

## ADR-004: `sessionEpoch` 照合をセッション検証のどこに置くか

### Context

`spec/domains/identity.md` L500 は「**セッションの照合そのものはアダプター（認証ミドルウェア）の責務である**」とし、`sessionEpoch` が失効の唯一の権威であることだけを定める。どこに置くかは決めていない。

現状のセッションは `hmacSessionCodec.ts` の HMAC 署名つき `{ uid, exp }` だけで、**`sessionEpoch` をどこも読んでいない。** `AccountStore.advanceSessionEpoch` を実装しても失効は効かない。ユーザーの決定により、効くところまでを本 Issue に入れる。

選択肢: (a) トークンに `epoch` を載せて署名し、検証時に DO 側の値と突き合わせる。(b) トークンは `{ uid, exp }` のまま、検証時に DO を読んで判定する。(c) セッションをテーブルバックドにして DO 側で失効させる。

**(b) は成立しない** — トークンに世代が入っていないと突き合わせる相手が無い。**(c)** は `hmacSessionCodec` の置き換えを伴い、`spec/` にセッション表の定義が無いので新設になる。

### Decision

**(a) を採る。**

- `SessionCodec` の payload を `{ uid, exp, epoch }` に拡張する。`issue` は発行時点の `sessionEpoch` を載せる
- `startSession(userId)`（`apps/web/app/presentation/session.ts`）が発行前に `AccountStore.find()` の `sessionEpoch` を読んで渡す
- **照合は `getCurrentUserId()`（`apps/web/app/presentation/currentUser.ts`）に置く。** 署名と期限の検証を通った後に、User Data DO へ `session_epoch` を読む RPC を1本打ち、**トークンの `epoch` より DO 側が大きければ `null` を返す**（＝未認証）。`requireUserId()` はその `null` を既存どおり `/login` へのリダイレクトに変える
- **失効の理由は呼び出し元へ返さない。** 署名不正・期限切れ・世代不一致のいずれも `null` で、`hmacSessionCodec` の既存の「なぜ拒否したかは漏らさない」規約をそのまま守る

`getCurrentUserId` を選ぶ理由は3つ — (i) 既に `react.cache` で1リクエスト1回に畳まれているので DO 読みも1回に収まる、(ii) `requireUserId()` が「すべてのサーバー実行点が自分で呼ぶ権威あるガード」として既に位置づけられている（同ファイルの JSDoc）、(iii) `_app.tsx` の `beforeLoad` はクライアント遷移で走る navigation courtesy なので、そこに置いても何も証明しない（同 JSDoc）。

### Consequences

- 良い点: `advanceSessionEpoch` が実際に効く。`spec/testcases/identity/changePassword.md` L22 /`executePasswordReset.md` L24 / `unlinkSsoCredential.md` L9 が要求する「次のリクエストで失効する」が、呼び出し元（#12・#74）が付いた時点でそのまま成立する。
- トレードオフ（大きい）: **ステートレスだったセッション検証が、リクエストごとの DO 読みを持つ。** `hmacSessionCodec.ts` の JSDoc は現在「Stateless by design: no session table, no read on the request path」と書いており、**この記述が事実でなくなるので同時に直す**（CLAUDE.md「Any guarantee written in docs needs either a test or a type that fails when it breaks, or its limit stated alongside it」）。
- 緩和は `react.cache` による1リクエスト1回への畳み込みだけで、**キャッシュは張らない** — 張ると失効が遅延して照合の意味が消える。
- 限界: 未初期化の User Data DO（`account` が0行）に対する照合は、migration ゲートの規則により **1行も書かずに fail closed で戻る**（`SystemError`。`spec/database/index.md` L849）。署名は正しいが DO にアカウントが無いセッションは、失効ではなくシステムエラーとして現れる。**これは「User Data DO を実体化してよいのは `initialize-account` だけ」という規則からの帰結であり、緩めない。**
- **その `SystemError(NOT_INITIALIZED)` は呼び出し元（`getCurrentUserId`）で `null` へ翻訳する** — 翻訳はゲートの手前ではなく RPC のこちら側で起こり、ゲートの規則（1行も読まず書かずに拒否する）は不変である。翻訳する `code` はこの1つだけで、他の `SystemError` は素通しする。これにより署名不正・世代不一致・アカウント不在の3つが呼び出し元から区別できない状態が実際に成立し、未登録 `userId` を指すセッションは `/login` へ戻れる。
- `logout` は引き続きセッション破棄だけで完結する（`sessionEpoch` は進めない — 進める操作4つに含まれない）。

---

## ADR-005: `account` / `credential_locators` / `credential_mappings` を schema v1 に追加する

### Context

#51 が置いた `MigrationPlan` は User Data / Identity Directory とも `targetVersion: 1` で、業務テーブルをほとんど持たない。本 Issue が3表を足すにあたり、v2 を新設して migration step を積むか、v1 の DDL を直接拡張するかを選ぶ。

### Decision

**v1 を拡張する。`targetVersion` を 2 へ上げない。**

規則そのものは #51 の決定であり `packages/core/src/adapters/cloudflare/schema/plan.ts` の `MigrationPlan` の JSDoc に1文で固定されている — 「**未配備のあいだは後続 Issue も v2 を新設せず v1 を拡張する。`schema_version` を上げるのは最初の本番配備以降である。**」（Issue コメント 3）。本 ADR はその規則に従うことの確認と、従った結果の帰結を記録する。

### Consequences

- 良い点: **fail-closed の migration ゲートの期待最大バージョンがズレない。** 片方の Issue が v2 を足し片方が v1 を拡張すると、コードより新しい version を見た DO が沈黙する側へ倒れる。
- 良い点: 未配備の段階で migration step を積むと、その step は**一度も実行されない死んだコード**として残る。
- トレードオフ: **既に v1 で初期化済みの開発環境の DO は新表を持たない。** 作り直しが要る（`.wrangler` のローカル状態を捨てる）。未配備なので本番影響は無い。
- この判断が壊れたことを型でも lint でも検出できない。**`readSchemaVersion()` が 1 のままであることと、テーブル列挙が新表を含むことをテストで固定する**（plan.md のテスト方針）。

---

## ADR-006: locator の材料の形（bucket 番号・`mapping` 文字列・鍵素材の正規化）

### Context

ADR-001 / ADR-002 は「どこで計算するか」と「keyring を何件持つか」を決めたが、**計算の中身**は決めていない。実装するには次の4点が要る。

1. 全長 64 hex の HMAC から **bucket 番号をどう作るか**
2. `CredentialLocator.mapping` / `CredentialCoordinate.mapping` の**不透明文字列の符号化**（spec はこれを「中身の解釈はアダプターに閉じる」としか言わない）
3. `bucketCount` と `generation` を**どこに置くか**（環境変数か、コード上の定数か）
4. 環境変数の秘密は任意長の文字列（`openssl rand -base64 48`）だが、**AES-256-GCM の鍵はちょうど 32 バイトでなければならない**

### Decision

- **bucket 番号 = HMAC の先頭 4 バイトを big-endian で読んだ値 mod `bucketCount`。** 再ハッシュしない（呼び出し元が既に持っている材料の関数にする）。先頭から取ると決めることで、書き手と読み手で規則がずれない。**この関数を変えることは既存の全クレデンシャルの再配置であり、コードの変更ではなく世代の変更である**
- **`mapping` の符号化は `g{世代}:b{bucket}:{64 hex}`。** `kind` は含めない — `mapping` が渡るところには必ず `kind` が別フィールドとして同行するので、入れると二重になって食い違いうる。復号（`decodeMapping`）は解釈できない値に対して throw ではなく `null` を返す（読み手は保存済みの行を読んでおり、`SystemError(DataIntegrityError)` へ倒す文脈を持つのはストア側である）
- **`generation` と `bucketCount` は環境変数にせず `crypto/keyring.ts` の定数（`INITIAL_KEY_GENERATION = 1` / `INITIAL_DIRECTORY_BUCKET_COUNT = 16`）に置く。** 環境変数が運ぶのは鍵素材だけである。理由は上の1点目と同じで、**bucket 数は世代の属性であって環境の属性ではない** — 環境変数にすると、ステージごとに違う値が入って同じ行が別の bucket に落ちる事故が型でもテストでも捕まらない
- **AES 鍵は秘密の UTF-8 バイト列の SHA-256 を鍵素材にする。** これは長さ合わせであってストレッチではなく、エントロピーは keyring の下限（`MIN_KEYRING_SECRET_LENGTH = 32`）が担保する。HMAC 側は任意長を受けるので `importKey` へそのまま渡す（`hmacSessionCodec` と同じ扱い）

### Consequences

- 良い点: 導出も符号化も1箇所に閉じ、`locatorDerivation.ts` が `mapping` 文字列を読み書きする唯一のモジュールになる。
- 良い点: 秘密の形式が自由になり、`.dev.vars.example` の `openssl rand -base64 48` が3つの鍵で同じ手順のままになる。
- トレードオフ: `INITIAL_DIRECTORY_BUCKET_COUNT` を上げるには #44 の移送が要る。**未配備の今なら `.wrangler` を捨てて作り直せば済むが、配備後は世代を切る以外に手が無い。**
- 限界: bucket 番号の規則も `mapping` の符号化も、破れたことを型でも lint でも検出できない。**単体テスト（ステップ20）で固定する。**

---

## ADR-007: クレデンシャル基盤のポートの signature（ドメイン側に置く型と戻り値の形）

### Context

ステップ1 / 2 は型と interface を `domain/identity/ports/` へ置くよう指示しているが、spec が固定しているのは **`CredentialMapping` の9フィールド**と**書き込み操作6つの名前・効果・冪等性**までである。実装するには、それらが実際に運ぶ値と戻り値を決める必要がある。争点は4つあった。

1. `CredentialMapping.userId` は必須か nullable か（予約行は `user_id` が NULL で `candidate_user_id` 側に候補を持つ）
2. パスワードの**検証材料**を `CredentialMapping` に載せるか（`loginWithPassword` 手順4 が必要とする）
3. 書き込み6操作の**戻り値**（ADR-003 は `cancelReservation` / `deleteMapping` / `reserveCredential` / `promoteVerifier` の4つだけを決めている）
4. 暗号文3列と locator 座標は**アダプターの語彙**だが、書き込み操作をドメインのポートに置く以上ポートを跨ぐ

### Decision

1. **`userId: UserId | null`。** 予約行は `activateReservation` まで写像先が決まらない。呼び出し元（ログイン）は `null` を「行が無い」と同じに扱う
2. **検証材料は `CredentialMapping` に載せない。** spec の9フィールドをそのまま守る。照合は `PasswordHasher` が DO の外で行うので、検証材料は**行を読む RPC の応答にプリミティブとして載る**（実装はステップ11 / 13）。ドメイン型に載せると、原本と同じく「持ち出してよい値」に見える
3. **`activateReservation` / `beginCredentialChange` は `boolean`（CAS が行に当たったか）を返す。** ADR-003 の4つはそのまま — `cancelReservation` / `deleteMapping` は `void`、`promoteVerifier` は `boolean`、`reserveCredential` は `void` + `ConflictError`。**`boolean` は「CAS が当たった」の意味に統一し、`void` は「当たったかを返さないと決めた」の意味に統一する**
4. **`SealedCanonical`（暗号文 / 暗号世代 / nonce）と `CredentialCoordinate`（`credentialId` + `kind` + 不透明な `mapping`）をドメインのポートに置く。** どちらもドメインは中身を解釈せず、`CredentialLocator.mapping` が既に「不透明な写像材料」としてドメインに居ることの延長である。`canonicalCipher.ts` は `SealedCanonical` を**インポートして返す**ので、形が二重にならない

### Consequences

- 良い点: 6操作の戻り値の意味が2値（`boolean` = CAS が当たった / `void` = 返さないと決めた）に揃い、どちらなのかを JSDoc で数えられる。
- 良い点: 暗号文の形が domain と adapter で1つになり、`credential_mappings` の NOT NULL 3列を書き落とす経路が型で塞がる。
- トレードオフ: `CredentialMapping.userId` が nullable なので、**ログイン経路は「行が無い」と「予約のまま」の2つを同じ扱いへ倒す責任を持つ**（ステップ13）。型は倒し忘れを捕まえない。
- 限界: **検証材料を運ぶ RPC の形は本 ADR では決めない。** ステップ11 / 13 が決める。

---

## ADR-008: `User` 集約を spec の形（クレデンシャル集合）へ作り替える

### Context

ステップ6（`UserSettingsRepository` の実装）は `find()` が「自 DO の単一行を読み、クレデンシャル要約は `credential_locators` から組み立てる」ことを要求する。ところが実装上の `User` エンティティは `#35` 以前の形（`email` / `authMethod` の判別可能ユニオン / `passwordHash` / `provider` / `providerSubject`）のままで、`user_settings` 表は4列（`trash_retention_days` / `version` / `created_at` / `updated_at`）しか持たない。

**この形のままでは `find()` を実装できない。** `email` も `passwordHash` も列が無く、原本は認証情報側にしか無いので、返す `User` を組み立てる材料が存在しない。ステップ1〜4 は `CredentialId` を足しただけで、エンティティ本体には触れていない。

選択肢は3つ — (a) `User` を `spec/domains/identity.md#User` の形（`credentials: readonly CredentialRef[]`）へ作り替える、(b) `UserSettingsRepository` ポートの signature を変えて `User` を返さない形にする、(c) ステップ6 を `insert` / `save` だけの部分実装にする。

### Decision

**(a) を採る。** `entity.ts` を spec の形へ置き換え、`CredentialRef` を同ファイルに置く。

- 置くもの: `CredentialRef` / `User`（6フィールド）/ `registerWithPassword({ id, credential })` / `registerWithSso({ id, credentials })` / `changeTrashRetentionDays` / `reconstruct`
- 落とすもの: `PasswordUser` / `SsoUser` / `authMethod` / `isPasswordUser` / `isSsoUser` / `changePassword`（検証材料は認証情報側の関心事になったので、この集約の遷移ではない）
- **置かないもの: `addCredential` / `removeCredential`。** spec は定義しているが本 Issue のスコープに呼び出し元が1件も無く（SSO 連携と解除は #12 / #74）、`LastCredentialRemoval` の不変条件は解除経路と同時に実装しないと検証手段が無い
- **`reconstruct` は「`credentials` は1件以上」の不変条件を検査しない。** 新規登録 saga は phase 2 で `user_settings` を書き phase 4 で最初の locator 行を書くので、**クレデンシャル0件の `User` は進行中の saga の正当な中間状態である**。読み取り時に不変条件を課すとその窓が `SystemError` になる。生成側のファクトリでは検査する（`registerWithSso` の空配列は `BusinessRuleError`）

### Consequences

- 良い点: ステップ6 が spec どおりに実装でき、`User.credentials` が `CredentialLocatorStore` の射影であるという規則が型に落ちる。
- 良い点: ステップ12〜14 が必要とする形が先に揃う。
- トレードオフ（大きい）: **この作り替えはステップ12以降が担当するファイルを一斉に壊す。** `d1/repositories/userRepository.ts` とその統合テスト（ステップ15 が削除）、`application/identity/{registerWithPassword,loginWithPassword,view}.ts`（ステップ12〜14 が書き換え）、`identity.integration.test.ts`（ステップ18 が移設）、`components/settings/CurrentUserPanel`（ステップ17）。**いずれも当該ステップが書き換える予定のファイルであり、後続の作業と衝突しない。**
- 本 Issue の担当範囲で閉じたのは `domain/identity/__tests__/entity.test.ts` だけである（作り替えたエンティティの単体テストなので、壊したまま残せない）。
- 限界: `addCredential` / `removeCredential` が無いので、`spec/domains/identity.md` の「最後のログイン手段を解除できない」不変条件は**まだコードのどこにも無い**。#12 / #74 が解除経路と一緒に入れる。

---

## ADR-009: `CredentialMappingRepository` の canonical 引きを「導出 + locator 引き」の対で満たす

### Context

`CredentialMappingRepository` は `findByEmail(email: Email)` / `findBySsoIdentity(provider, subject)` を**同期契約**で宣言している。ところがこの2本は**どこにも実装できない**。

- **Identity Directory DO の中では実装できない** — canonical から locator を導くには写像鍵が要り、その鍵は request Worker にしか配布されない（ADR-001）。DO は `Email` を受け取っても行を引けない。
- **request Worker 側でも実装できない** — 行は DO の中にあり、到達手段は RPC で、RPC は非同期である。同期契約のポートには嵌らない。

`findByCredentialId` だけは DO の中で実装できるが、3本を1つの interface に置いたまま2本を投げる実装を作ると、呼べないメソッドを持つポートが残る。

### Decision

**ポートの契約は「2つの実装の対」で満たし、DO 側には locator 引きの読みポートを別に置く。**

- `CredentialMappingReader`（`domain/identity/ports/credentialMappingRepository.ts`）を新設する。`findByLocator(kind, mapping)` と `findByCredentialId(credentialId)` の2本で、どちらも同期契約
- 返すのは `CredentialMappingRecord` = `{ mapping: CredentialMapping; passwordVerifier: string | null; sealedCanonical: SealedCanonical }`。ドメイン型が持たない2つ（検証材料・暗号文）を**行の随伴情報として**同じ戻り値に載せる。載せる理由は ADR-007 の 2 と同じで、`CredentialMapping` 自体は spec の9フィールドのまま動かさない
- `CredentialMappingRepository` は**契約の宣言としてそのまま残す**。JSDoc に「この契約は request Worker の導出と `CredentialMappingReader` の対で満たされる」と限界を書く
- 実際の呼び出し経路は「request Worker が `deriveLocator` → `derivedLocatorStub` で bucket を選ぶ → DO の RPC を呼ぶ」であり、これがステップ11 で置いた facade である

### Consequences

- 良い点: 呼べないメソッドを持つ実装クラスが生まれない。同期契約の例外（`PasswordHasher` / `MailSender` の2件）も動かない。
- 良い点: 「DO は導出済みの locator をプリミティブで受け取る」（ADR-001）が型に落ちる — `findByLocator` は `Email` を受け取れない。
- トレードオフ: ドメインに読みのポートが2つ並ぶ（`CredentialMappingRepository` と `CredentialMappingReader`）。前者は台帳行（`ADP-identity-004` / `005` / `017`）が指す契約、後者が実装形である。ステップ21 で台帳側に注記が要る。
- 限界: `findByEmail` / `findBySsoIdentity` の「keyring の active → previous の順にプローブする」規約は、request Worker 側の呼び出し元（ステップ13）が持つ。active 1世代しか無いので、今は1回に退化する（ADR-002）。

---

## ADR-010: 照合結果の報告を7つめの書き込み口として置く

### Context

ADR-003 は `credential_mappings` への書き込み口を予約系6操作に固定したが、**ログインの照合結果の報告（成功で `failed_attempts` を 0 に、失敗で前進させ `next_attempt_allowed_at` を書く）はその6つに入らない。** `TC-loginWithPassword-016` はこれを要求する。書き込み口を足さないと、UoW コンテキストが「非集約ストアへの書き込み口の全数」であるという規約が破れる。

濫用抑止の3規則のうち、天井と時間減衰は**運用側が具体値を決める方針**であり（`spec/domains/identity.md`）、ストアの中に埋めるとその値が2箇所に分かれる。

### Decision

**`CredentialAttemptRecorder`（1メソッド）を `CredentialMappingWriter` とは別のポートとして置き、UoW コンテキストの3つめのメンバーにする。**

- `recordAttemptOutcome(coordinate, outcome)`。`outcome` は判別可能ユニオン `{ outcome: "success" } | { outcome: "failure"; failedAttempts; nextAttemptAllowedAt }`
- **成功側は引数を持たない。** 0 リセットと lockout 解除を文の側に固定することで、「リセットしない成功」を呼び出し元が書けなくなる
- **失敗側は呼び出し元が算出した値を受け取る。** 天井（規則 i）と時間減衰（規則 ii）は方針であって保存形ではないので、ストアには置かない
- **規則 iii（制限中の照合はカウンタを進めない）は「呼ばない」ことで守る。** ストア側に「制限中なら無視する」分岐を置かない — 置くと呼び出し元が規則を知らないまま通せてしまい、責任の所在が二重になる
- CAS 述語は座標（`kind` / `hmac` / `credential_id`）だけで、手続き ID も `status` も含めない。行が無ければ no-op（ログインは既に `INVALID_CREDENTIALS` を返しており、数える相手がいない）

### Consequences

- 良い点: 書き込み口の全数が「UoW コンテキストのメンバー」で数えられる状態が保たれる（読み1 + 書き6 + 報告1）。
- 良い点: `DOM-identity-037` の「6操作」が動かない。7つめは別ポートなので、台帳行の粒度も割れない。
- トレードオフ: 規則 i / ii / iii のどれもストア側では強制されない。**守っているかを検証できるのはステップ13 のユースケースのテストだけである**（`TC-loginWithPassword-015` / `016`）。
- **並列試行の窓（読み取りから報告までのあいだに他の試行が同じ `failed_attempts` を読む）は、観測値に対する CAS で閉じる。** 失敗側は報告のもとになった `failed_attempts` を `:observed` として受け取り、それが行の現在値と一致するとき（＝読んでから誰も書いていない）だけ報告値を verbatim で書く。

  ```sql
  SET failed_attempts = CASE WHEN failed_attempts = :observed THEN :reported ELSE failed_attempts + 1 END,
      next_attempt_allowed_at = CASE WHEN failed_attempts = :observed THEN :reported_at
                                     ELSE max(coalesce(next_attempt_allowed_at, ?), coalesce(?, next_attempt_allowed_at)) END
  ```

  - 一致側（並列試行が割り込んでいない）は報告値をそのまま書く。**これが減衰（規則 ii）を保存側へ届かせる唯一の経路である**
  - 不一致側（割り込みがあった）は `+1` に倒し、時刻は後勝ち（`max`）にする。読んだ値を上書きしない
  - ポート入力に `observedFailedAttempts` が増えた。呼び出し元が値を算出して渡す分担（成功側は引数なし・失敗側は算出値）はそのまま保つ
- **採らなかった形: 失敗側を単調更新（`failed_attempts = max(failed_attempts + 1, :reported)`）にする。** 1周目はこの形を記録したが、2周目のレビューで**規則 ii（減衰）を保存側に届かせない回帰**だと判明した。減衰は `failedAttempts` を**引く**規則なので、報告値が現在値以下になる場合こそ減衰が効いた場合であり、`max` はそれを必ず捨てる — 第2引数は可到達な全ケースで dead になる。結果として `failed_attempts` は静穏期間を挟んでも単調増加し、**十分に間を空けた2回目の打ち間違いで上限ロックアウトへ落ちる。** 並列試行の窓を閉じることと減衰を届けることは両立するので、これはトレードオフではなく却下である。
- ステップ21 で台帳行の新設が要る（`ADP-identity-0xx` 相当と、対応する TC 行）。

---

## ADR-011: 本スライスの RPC 面と、検証材料の運び方

### Context

ADR-007 は「**検証材料を運ぶ RPC の形は本 ADR では決めない。ステップ11 / 13 が決める**」と限界を明記している。ステップ11 はその形を決める必要がある。あわせて、DO の public メソッドとして何を置くか（＝ `runUnitOfWork` を通る本番呼び出し元をどこに作るか。AC-10）も決まる。

### Decision

**RPC の入出力型は `application/identity/rpc.ts` に1箇所で置き、全フィールドをプリミティブにする。**

User Data DO（5本）:

| エントリ | 用途 | シーム |
|---|---|---|
| `initializeAccount` | phase 2。schema 初期化分岐 + `user_settings` / `account` + `caller_token` + `recordOperation` を1トランザクション | `runInitializingUnitOfWork` |
| `recordCredentialLocator` | phase 4。`record` + `updateOperation(phase='done')` を1トランザクション | `runUnitOfWork` |
| `findCredentialLocator` | ログインの到達性検査 | `runUnitOfWork` |
| `readUserSettings` | `getCurrentUser` の設定側 | `runUnitOfWork` |
| `readAccountState` | `sessionEpoch` 照合とセッション発行（ステップ16） | `runUnitOfWork` |

Identity Directory DO（5本）:

| エントリ | 用途 |
|---|---|
| `reserveCredential` | phase 1b。**入口で `sealCanonical` → トランザクションへ暗号文・世代・nonce の3値** |
| `activateReservation` | phase 3 |
| `findCredentialForLogin` | ログインの行解決。**応答に検証材料をプリミティブで載せる** |
| `readCanonicalForUser` | `getCurrentUser` の1件復号。**トランザクションで行を読んで閉じ、その外で `openCanonical`** |
| `recordAttemptOutcome` | 照合結果の報告 |

決めた点:

- **検証材料は `findCredentialForLogin` の応答にだけ載る**（`CredentialLoginMaterials.passwordVerifier`）。理由は ADR-001 の計算位置（hash / verify は request Worker）そのものである。この1本以外に検証材料を返すエントリを作らない
- **`readCanonicalForUser` は `userId` で束縛する。** 行の `user_id` が一致しなければ `null`。一括復号のエントリを置かない（AC-5）
- **予約系の残り4操作（`cancelReservation` / `beginCredentialChange` / `promoteVerifier` / `deleteMapping`）に RPC エントリを置かない。** 呼び出し元は #12 / #74 であり、契約と実装は UoW コンテキスト上に在る。使われない RPC 面を先に広げない
- **`initializeAccount` の収束規則。** 初期化済みの DO に対しては、`operations` にその `operationId` の行が**在れば**成功（saga の再送）、**無ければ** `ConflictError("ACCOUNT_ALREADY_INITIALIZED")`。単一行表への二重挿入を防ぎ、かつ別手続きが他人のアカウントを踏むことを拒否する
- `operations` の payload は RPC 引数からではなく **DO の中で `{ userId, credentialId }` として導出する**。payload digest は「同じ材料の再送か」を判定する値なので、材料の関数でなければならない

### Consequences

- 良い点: `runUnitOfWork` の本番呼び出し元が0件でなくなる（AC-10）。`provider.run` を直接呼ぶ経路を1本も作っていない。
- 良い点: 暗号材料の出入りが RPC の signature に現れるので、「どこで暗号化・復号したか」がレビューで数えられる。
- トレードオフ: **検証材料が request Worker のメモリに載る。** ADR-001 の計算位置の帰結であり、1回の照合のあいだだけ保持してどこにも永続化しない、という規約で受ける。
- **収束規則の照合材料に `operations.payload_digest` を含める。** 「行が在れば成功」だけでは、同じ `operationId` を別の材料で再送した要求まで成功へ倒れる。digest は DO の中で `{ userId, credentialId }` から導くので、同じ材料の再送だけが一致する。
- 限界: `initializeAccount` の収束判定は `operations` 行の存在だけを見て `caller_token` を照合しない。照合材料（`account.caller_token`）は同じ手続きが書いた値であり、再送は同じ値を運ぶが、**照合を足しても拒否できる相手が増えない**ため置いていない。#74 の後始末が同じ表を読むときの規則とは別物である。

---

## ADR-012: `credential_mappings` の実装上の非自明点3つ

### Context

ステップ9 の実装中に、spec の列定義とポートの signature が一対一で対応しない箇所が3つ出た。いずれも steps.md にも上の ADR にも判断が書かれていない。

### Decision

1. **`usableForLogin` は列を持たず導出する。** `credential_mappings` に `usable_for_login` 列は無い（`spec/database/index.md` の列定義が全数）。値は `kind = 'sso'` または `password_verifier IS NOT NULL` から導く（`credential_locators.usable_for_login` の定義と同じ規則）。したがって `reserveCredential` / `activateReservation` が受け取る `usableForLogin` 引数は**この表には書かれない** — それは呼び出し元が `CredentialLocatorStore.record` へ運ぶ値であり、こちら側で値を決めているのは `passwordVerifier` を書いたかどうかである。列を足さないのは、`password_verifier` と並ぶ第2の権威を作らないためである
2. **`saga_committed` に書き手を置かない。** この列は「印のある予約行を期限切れ掃除の対象から外す」ためのもので、掃除（`sweep-reservations`）は #74 のスコープである。掃除の述語が無い段階で印を書くと、まだ存在しない規則を推測して固定することになる。列は spec どおり置き、書き手が0件であることを JSDoc に限界として書く
3. **`caller_token` の照合に下限長（32）を掛ける。** 照合規則（`NULL`・空・規定長未満は比較の前に不一致）を、列が `NOT NULL` であることに頼らず実装側にも置く。`cancelReservation` / `deleteMapping` は下限を割る値を渡された時点で「行に触れない」（冪等な成功）へ倒し、`reserveCredential` は `SystemError(ConfigurationError)` にする — 予約は値を**書く**側なので、短い値を黙って書くと以後の照合が全経路で拒否側へ倒れる

### Consequences

- 良い点: 1 により、検証材料の有無と「ログイン手段か」が食い違う行を作れない。
- 良い点: 3 により、`account.caller_token` 側と写像側の照合規則が同じ形で揃う（`getResetMailMaterials` の `owner_token` ガードと同型）。
- 限界: 2 の帰結として、**予約行が「saga は完走したがまだ有効化されていない」窓に入っていることを表す手段が今は無い。** 掃除そのものが無いので実害は無いが、#74 が掃除を入れるときに印の書き手を同時に決める必要がある。
- 限界: 1 の帰結として、`usableForLogin` 引数は写像側では検証されない。呼び出し元が `record` へ渡す値と食い違っても型では捕まらない。

---

## ADR-013: ユースケースから Durable Object へ届くための `IdentityGateway`

### Context

ADR-011 は RPC 面（入出力型・エントリの全数）を決めたが、**ユースケースがそのエントリをどう呼ぶか**は決めていない。ステップ12〜14 はそれを必要とする。制約は3つある。

1. **ユースケースはアダプターを import できない。** 依存の向きは presentation → application → domain であり、`adapters/cloudflare/doStubs.ts` はアダプターである
2. **`di/types.ts` はプラットフォーム型を名指せない。** `DurableObjectBindings` は `DurableObjectNamespace` を含み、同ファイルの JSDoc がこれを禁じている（presentation と application の両方が import するため）
3. **写像鍵は request Worker にしかない**（ADR-001）ので、canonical → locator の導出は呼び出し側で起こる。しかし `deriveLocator` は非同期であり、`CredentialMappingRepository`（同期契約）には嵌らない（ADR-009）

つまり、ユースケースと DO のあいだには **application 層のポートが1枚要る**。既存の `unitOfWorkProvider` は D1 のもので、ステップ15 が消す。

### Decision

**`IdentityGateway`（`application/identity/gateway.ts`）を置き、`RequestContainer` の `unitOfWorkProvider` と入れ替える。**

- 面は ADR-011 の10エントリに、次の2つを足したものである
  - **`deriveEmailCoordinate(canonicalEmail, credentialId)`** — active 世代での座標。行を**書く**経路が使う
  - **`newCallerToken()`** — 呼び出し元束縛の不透明値。`IdGenerator` ではなくここに置く。これは識別子ではなく bearer 値であり、時刻順の id は推測可能だからである。採番が saga の起点にあるのは、両側が**同じ値**を受け取る必要があるためである
- **読みの `findEmailCredentialForLogin(canonicalEmail)` は「導出 → bucket 選択 → RPC」を1本に畳み、座標と材料の対を返す。** 座標を返すのは、照合結果の報告（ADR-010）が同じ座標を要求し、導出し直すと**行が見つかった世代とは別の世代で導出しうる**ためである。keyring を順に舐める形にしてあるので、#67 が `previous` を足しても signature は動かない
- 実装は `adapters/cloudflare/identityGateway.ts` の1ファイルで、`RequestServerConfig` は `binding: D1Database` を落として `bindings: DurableObjectBindings` を持つ（プラットフォーム型なので composition root 側にある、という既存の規則どおり）
- **phase 3 の `activated === false` は `ConflictError("EMAIL_ALREADY_REGISTERED")` へ倒す。** 予約が自分のものでなくなっているので、canonical は他人のものである — 利用者から見える事実は「そのメールは登録済み」であり、spec のエラーケース表のレース行と同じ答えになる
- **初期の `credentialVersion` を `INITIAL_CREDENTIAL_VERSION`（`domain/identity/ports/credentialLocatorStore.ts`）に置き、予約の SQL と phase 4 の呼び出しの両方がそこから読む。** 両側の版が食い違っても最初のログインまで何も落ちず、落ちたときは「パスワードが違う」に見える

### Consequences

- 良い点: 同期契約の例外（`PasswordHasher` / `MailSender`）が動かない。`IdentityGateway` はポートだが domain ではなく application のポートであり、domain 型を返さない
- 良い点: 「導出は request Worker」（ADR-001）が型に落ちる。DO 側のエントリは canonical を受け取らない（`reserveCredential` を除く。あれは**封をするため**に受け取る）
- 良い点: `RequestContainer` から UoW が消え、「トランザクション境界は DO の中」がコンテナの形にも現れる
- トレードオフ: ADR-011 の RPC 面に対して、ゲートウェイの面が2つ広い（導出と token 採番）。どちらも RPC ではないので DO の public メソッドは増えていない
- 限界: `findEmailCredentialForLogin` は active 1世代しか舐めない（ADR-002 の限界そのもの）。ループの形だけが先に入っている

---

## ADR-014: 濫用抑止の運用値の置き場と、天井・減衰の具体形

### Context

ステップ13 は「天井（規則 i）・減衰（規則 ii）の具体値を持つ」ことを求めるが、値も算式も決まっていない。`spec/domains/identity.md` は**具体値を運用側が決める**とし、`spec/usecases/identity.md` の共通事項は**運用値をユースケースが読む経路は `container` だけであり、定数を直書きしない**と要求する。ADR-010 は失敗側の値を「呼び出し元が算出して渡す」と決めたが、算出そのものは決めていない。

加えて、予約 TTL（ステップ12 が `reservedUntilMs` に渡す値）も同じ性質の運用値であり、`spec/recovery/index.md` が**不等式**で下限を与えている。

### Decision

**`IdentityTuning`（`application/identity/tuning.ts`）を `DeliveryTuning` と同じ形で置き、`RequestContainer.identityTuning` として配る。**

- 値は5つ — `reservationTtlMs` / `loginLockoutThreshold` / `loginLockoutBaseMs` / `loginLockoutMaxMs` / `loginAttemptDecayMs`。**暫定値であり測定値ではない**ことを JSDoc に書く（`DELIVERY_TUNING_DEFAULTS` と同じ扱い）
- **`createIdentityTuning()` が予約 TTL の不等式を検査する。** 下限は「ジョブのバックオフ列の総経過時間 × 2」（前進 + 後始末）であり、**等間隔近似（`間隔 × 回数`）ではなく級数の総和**で計算する — spec がその過小評価を名指しで禁じているためである。マージンは値を決める側に残す
- 算式（`loginWithPassword.ts` の純関数2本。テスト可能なように export する）
  - **減衰**: `失効時刻からの経過 / loginAttemptDecayMs` を切り捨てたぶんだけ `failedAttempts` を引く（下限 0）
  - **天井**: `失敗回数 - threshold` が正のとき `min(base * 2^(n-1), max)` 待たせる。**threshold 以下でも `nextAttemptAllowedAt = now` を書く** — 「今すぐ試してよい」であり、同時に**減衰が測る起点**になる。書かないと閾値未満のあいだ減衰の基準時刻が存在しない
- **報告する / しないの線引き**（ADR-010 が決めていない部分）
  - 成功は**到達性検査を通った後**に報告する。正しいパスワードでも到達不能なクレデンシャルではロックアウトを解除しない
  - 失敗は**実材料に対する照合が外れたときだけ**報告する。ダミー材料へ倒れた経路（未登録・検証材料なし・変更中・制限中）はどれも報告しない。制限中を報告しないのが規則 iii そのものであり、他の3つは**そもそも数える相手の照合が起きていない**

### Consequences

- 良い点: 規則 i / ii / iii の具体形が1箇所にあり、ストア側には1つも埋まっていない（ADR-010 の分担が保たれる）
- 良い点: 予約 TTL が「祈り」ではなく検査になった。バックオフ設定を伸ばすと自動的に下限が上がる
- 良い点: **構築時の検査は5値すべてに掛かる**（`loginLockoutBaseMs` を含む）。当初は待機時間の底だけが検査から漏れていて、0 や負値が入ると `min(base * 2^(n-1), max)` が常に非正になり規則 i（天井）が黙って無効化された
- トレードオフ（明記）: **失敗の報告は DO への往復を1回増やすので、未登録アドレスより誤パスワードのほうが systematic に遅い。** 未登録側には報告する相手が無いので等化できない。差は「1往復 対 210,000 回の鍵導出」であり2桁離れているが、**ハッシャーを軽くするか報告を重くすると等化が崩れる** — この条件を `loginWithPassword` の JSDoc に書いた
- 限界: **減衰は最終失敗時刻ではなく `nextAttemptAllowedAt` を起点に測る。** 最終失敗時刻を持つ列は無く、その新設（`credential_mappings` への列追加＝schema + spec の変更）も採らなかった。閾値未満でも `now` を書く上の決定によってこの列は失敗のたびに前進するので起点としては機能するが、帰結が2つある — (1) 一度も値が入っていない行（成功後・新規）には起点が無く減衰しない。実害は無い（`failed_attempts` は同時に 0 である）。(2) 天井が効いている行では起点が「最後の失敗時刻」ではなく「待機の明け時刻」なので、減衰の測り始めがそのロックアウトぶんだけ後ろへずれる。列が「次に試せる時刻」と「減衰の起点」の2つを兼ねていることは意識が要る

---

## ADR-015: `getCurrentUser` が座標を得る経路

### Context

ステップ14 は `UserSettingsRepository.find()` と `CredentialLocatorStore.list()` の射影に、認証情報側から1件だけ復号したメールアドレスを載せることを求める。ところが **`readUserSettings` の応答（`UserSettingsView.credentials`）は `CredentialRefInput` であり、写像材料（`mapping`）を持たない** — それは出力 DTO の4フィールドそのものだからである。写像材料が無いと **どの Identity Directory bucket を叩くかが決まらない。**

選択肢は2つ — (a) `readUserSettings` の応答に locator を足す、(b) `findCredentialLocator` をもう1本叩いて座標を得る。

### Decision

**(b) を採る。** `readUserSettings` → `kind === "email"` の要素を選ぶ → `findCredentialLocator(userId, credentialId)` で座標を得る → `readCanonicalForUser` で1件復号する。

- 理由は ADR-011 が固定した RPC 面を広げないことと、**出力 DTO と同じ形の応答に、DTO に載ってはいけない値を混ぜない**ことである。`mapping` は PII でも秘密でもないが非露出対象であり（`spec/recovery/index.md`）、DTO へ射影する型の隣に置くと落とし忘れが起こりうる
- **メールのクレデンシャルが無い / 復号できない場合は `SystemError(DataIntegrityError)`。** 登録経路はどちらも1件書き、アカウントが生きているあいだ消す経路が無いので、不在は状態ではなくドリフトである

### Consequences

- 良い点: RPC 面が ADR-011 のまま動かない。復号の口も `readCanonicalForUser` の1本のままである
- トレードオフ: User Data DO への往復が2回になる（設定 + 逆引き1件）。どちらも SQLite の点読みで、Identity Directory への1回と合わせて3往復である
- トレードオフ（実測可能な数字）: セッション検証の `readAccountState`（同じ User Data DO への3本目）を数えると、**`/settings` の描画1回あたり往復は4回**である（User Data DO へ3本・Identity Directory へ1本）。`readAccountState` は AC-9 の要求そのものなので削れない
- 限界: 新規登録 saga の phase 2 と phase 4 のあいだ（`credential_locators` が空の窓）に `getCurrentUser` を呼ぶと `SystemError` になる。その窓ではまだセッションが確立していないので実経路からは踏めないが、**回収経路が同じ窓を観測する場合は別の答えが要る**

## ADR-016: 未登録 `userId` に対する `getCurrentUser` の答え

### Context

`spec/testcases/identity/getCurrentUser.md` の TC-getCurrentUser-007 は、未登録の `userId` に対して `NotFoundError("USER_NOT_FOUND")` を期待している。ところが実装では、未登録の `userId` は**未初期化の User Data DO** を指す。ADR-004 と migration ゲートの初期化分岐（ステップ10）により、`initialize-account` 以外の identity RPC は未初期化 DO に対して**1行も読まずに** fail closed で倒れる。したがって到達する答えは `SystemError(NOT_INITIALIZED)` であって `NotFoundError` ではない。

### Decision

**実装の答えを正とし、spec 側を直す。** テストは実挙動（`SystemError`）を固定する。

- 未初期化を `NotFoundError` に翻訳しない。翻訳すると、ゲートが「1行も読まずに倒れる」という保証を破らないと存在の有無を答えられなくなる（読んだ時点で fail closed ではなくなる）
- `NotFoundError("USER_NOT_FOUND")` の枝は**残す** — 「初期化済みの DO に設定行が無い」という別の状態のためであり、そちらはドリフトとして依然観測しうる

### Consequences

- 良い点: 「未初期化 DO には誰も書かない・誰も読まない」が経路によらず一様になる（ADR-004 の限界が `getCurrentUser` にも一貫して及ぶ）
- トレードオフ: 「存在しないユーザー」と「システム障害」が呼び出し側から区別できない。セッションは署名済みなので実経路では未登録 `userId` が来ない前提に依存する
- 限界: 回収経路・運用経路が「そのユーザーが存在するか」を問う必要が出た場合、この答えでは足りない。存在オラクルを作らずに答える設計が別途要る

## ADR-017: 初期化トランザクションのロールバックを観測する手段

### Context

AC-8 の核は「`initialize-account` の本体が落ちたとき、DO が0バイトへ戻る（スキーマだけ適用された空 DO が残らない）」ことである。これを観測するには本体を失敗させる必要があるが、**実経路から `initializeAccount` の本体を失敗させる手段が無い**。確認のためだけに DO へ書き込む RPC を新設することは、`spec/database/index.md` の「書き込み口が無い表はアダプター所有で、どの usecase も触れない」規則を確認手段が破ることになるため採れない。

### Decision

**テスト用のシーム `UnitOfWorkSeam.runInitializingUnitOfWork` を足し、テストから初期化シームを直接叩く。** 本番の RPC 面は増やさない。

### Consequences

- 良い点: 確認のためだけの本番書き込み経路を作らずに、ロールバックの保証をテストで固定できた
- トレードオフ: シームがテストからも見える面になり、本番経路以外の呼び出し元を1つ持つ
- 限界: 観測できるのは「本体が落ちたら0バイトへ戻る」ことまで。実経路で本体が落ちる条件そのものは列挙していない

## ADR-018: 新設した台帳行の帰属

### Context

ステップ21 で台帳行を足すにあたり、既存の `spec/inventory/` の採番規則・生成元との対応を崩さずに置き場所を決める必要があった。3件で判断が要った。

### Decision

- **`IdentityGateway` は `ADP-identity-033` として `adapter.md` に置く。** 定義場所は `spec/domains/identity.md#契約を満たす実装の形（読みの対）` とする — `adapter.md` の生成元に `usecases/` を足さないため
- **`IdentityTuning` は専用の台帳行を持たせない。** `UC-identity-001` / `UC-identity-003` と共通事項に埋める。`DeliveryTuning` / DLQ 運用値と同じ、「運用値は読む側の行が持つ」という既存の形に合わせた
- **migration ゲートの初期化分岐は新規行を足さず `ADP-saga-gate-001` に追記する。** recovery 節の前文が「ゲートの分岐1つ」と数えているため、行を割ると本文の断定と食い違う

### Consequences

- 良い点: 既存の採番規則・生成元の対応・本文の数え方を1つも崩していない
- トレードオフ: `IdentityTuning` は台帳 ID を持たないので、次のスライスのチェックリストには載らない（運用値は既存台帳でも同じ扱い）
- 限界: `ADP-saga-gate-001` が2つの関心（ゲートそのものと初期化分岐）を持つ行になった。分岐がもう1つ増えたら行の分割を再検討する必要がある

## ADR-019: `spec/rotation/index.md` を「未実装」ではなく「初期状態」として書く

### Context

鍵ローテーションは active 1世代のみの最小形しか実装していない（ADR-002）。`spec/` は現在形で「あるべき姿」を断定する場所であり、経緯や未実装の申し送りを書く場所ではない。一方で、単一世代でしか成立しない規則を無条件の断定として書くと、2世代目が入った時点で嘘になる。

### Decision

**「初期状態 — 単一世代」節を立て、その状態で成立する規則と、そこで退化する点を現在形で書く。** 「まだ実装していない」という時制の記述は使わない。

- コード側が規則に追いついていない穴（鍵コミットメントの照合が実装に無い）は **spec に書かない** — CLAUDE.md の「コードが規則に追いついていない穴は docs に記録せず issue tracker で追う」に従う

### Consequences

- 良い点: `spec/rotation/index.md` が現時点の実装に対して正しく、かつ2世代目が入っても節ごと差し替えれば済む形になった
- トレードオフ: 単一世代前提の規則と、世代一般の規則が同じファイルの別の節に並ぶ
- 限界: **鍵コミットメント照合の欠落は spec のどこにも残らない。** issue tracker で拾わないとこの1点だけ追跡先を失う

## ADR-020: 登録 saga の再送収束を判定する `payload_digest` の材料

### Context

登録 saga の phase 2（`initialize-account`）は at-least-once で再送される。初期化済みの DO へ同じ `operationId` で再入したとき、「同じ要求の再送だから冪等に成功させる」のか「別の要求が同じ ID を踏んだから `OPERATION_PAYLOAD_MISMATCH` で落とす」のかを、`operations` 行に記録した `payload_digest` と再送で運ばれた payload の digest の一致で判定する。材料に何を入れるかが判断点で、RPC が受け取る値のうち `callerToken` を含めるかが問題になった。

### Decision

**材料は `userId` / `credentialId` / `locators` の3つとし、`callerToken` は含めない。**

- 理由は digest の実装にある。`canonicalPayloadDigest` は**キー順を正規化した canonical JSON をハッシュせずそのまま列へ格納する**。材料に秘密を入れると、その秘密が `operations` 行に**平文で永続化される**
- `callerToken` を落としても判定は緩まない。同じ `operationId` に対して座標（`userId` / `credentialId` / `locators`）が違う再送こそが検出したい衝突であり、`callerToken` だけが異なる再送は saga が生成しない

### Consequences

- 良い点: `operations` 行に秘密が入らない。digest が無ハッシュのままでも「秘密を永続化しない」規則を破らない
- 限界: **両側の収束条件が非対称である。** 認証情報側（`reserveCredential` の `ON CONFLICT ... DO UPDATE`）は digest を見ずに材料を上書きするので、同じ再送でも User Data DO 側だけが不一致を検出する。揃えるには `credential_mappings` へ digest 列を足す＝schema + spec の変更になるため、本 Issue では閉じない（#74）
- 限界: `locators` を材料に含めたことで digest が**配列順に敏感**になった。現状 saga は常に1要素なので実害は無く、ソート正規化は入れていない。要素が複数になる経路が付いた時点で正規化が要る

## ADR-021: `AccountStore` の「行が無いとき」の契約

### Context

`account` は単一行テーブルで、初期化トランザクションが唯一の書き手である。したがって「行が無いのに書きに行く」は設計上到達しない。しかし5メソッドの振る舞いは実装ごとにバラバラで、0行更新が黙って成功する形が混ざっていた。黙って成功すると、失効の前進が実際には消えても呼び出し元には成功として返る。

### Decision

**`advanceSessionEpoch` と `initializeCallerBinding` を `RETURNING` の読み戻し + 0行なら `SystemError(DataIntegrityError)` に変えた。**

- `beginDeletion` **だけは0行を冪等な成功のまま**残す（`plan.md` L75 がその形を要求している）
- `find` は `null` — 未初期化そのものの表現であり、異常ではない
- `advanceResetVersion` は元から落ちる（前進**後**の値を返す契約なので、0行では返す値が無い）
- 判断の理由: 失効の前進（`sessionEpoch`）と、唯一の書き手による書き込み（`callerToken`）が黙って消えるのはセキュリティ上の失敗である。設計上到達しないなら落として構わない — 到達しない前提が破れたという信号のほうが、成功の偽装より価値がある

### Consequences

- 良い点: 5メソッドの「行が無いとき」がメソッドごとの実装事情ではなく契約として決まり、黙って消える書き込みが無くなった
- 限界: **`beginDeletion` だけが非対称である。** 行の不在と「既に `deleting`」がどちらも冪等成功として返るので、呼び出し側はこの2つを区別できない

## ADR-022: `bucketCount` の2の冪を構築時に検査する

### Context

bucket 番号は全長 HMAC を `2^32` で割った剰余を `bucketCount` で割り当てる形なので、`bucketCount` が2の冪でないと割り当てが偏る。しかも配置は鍵世代の属性であり、**後から直せない**（直すと既存の写像が引けなくなる）。keyring はデプロイ変数から起動時に組み立てられるので、誤った値を落とせる位置がある。

### Decision

**`createMappingKeyring` に「2の冪」検査（`bucketCount & (bucketCount - 1)` が 0）を足し、整数 / 1 以上の検査と並べて構築時に落とす。** keyring はブランド型なので、`createMappingKeyring` を通っていない値を保持する経路が無く、検査を迂回できない。

### Consequences

- 良い点: 誤った `bucketCount` は keyring 構築時（＝起動時）に落ちる。lookup の実行時に分布の偏りとして現れることはない
- 限界: **検査は厳密ではない。** JavaScript のビット演算は被演算子を符号付き32bit へ落とすため、`2^31` を超える `bucketCount` はラップして誤った判定になりうる。現実的な bucket 数（現状 16）の範囲では問題にならないが、「2の冪であることを構築時に保証する」という断定が効くのは `2^31` 未満に限る

## ADR-023: `Email` の canonical 化を spec の8手順へ揃える

### Context

本 PR で canonical の役割が変わった。それまでは D1 の `users.email` に入る「表示と一意制約のための正規形」でしかなかったが、本スライスからは **HMAC の入力そのもの**であり、`credential_mappings.hmac` と bucket 番号を決める**クレデンシャルの主キー**になった。

ところが実装は `trim` + `toLowerCase` だけで、`spec/domains/identity.md` が定める8手順のうち4点を欠いていた — **local 部の非 ASCII 拒否**、**domain 部の NFKC 正規化**、**punycode 変換**、**長さの2回検査**（正規化前と、punycode で伸びうる正規化後）。

主キーになった以上、この乖離は表示の揺れでは済まない。IDN の綴り違い（`exä.com` と `xn--ex-hia.com`）や NFC / NFD の違いが**別々のクレデンシャルへ割れる** — 同一人物に2つ目のアカウントができ、綴りを変えた瞬間にログインが落ちる。

### Decision

**本 PR で spec どおりに実装する。spec も台帳も既に正しいので、編集するのは実装側だけである。**

- 未配備（ADR-005）なので **データ移行コストは今ならゼロ**。出荷後は、既存の `hmac` 列と locator を全件引き直す移行になるのでゼロではない。値の意味が変わる変更を配備前に済ませるという判断である
- local 部を Unicode 正規化しない点は spec のとおり据え置く。受信 MTA にとって local 部は不透明なオクテット列であり、全角やリガチャを畳むと別のメールボックスへ配送が向く。非 ASCII local 部は推測せず拒否する（SMTPUTF8 非対応）

### Consequences

- 良い点: 綴り違いが1つの canonical へ収束するので、HMAC も bucket も1つに決まる。「2つの DO で値が割れるか」を決める規則が値オブジェクトの中に閉じた
- **実装は spec に無い追加ガードを1つ持つ。** 非 ASCII ドメインの punycode 変換に `URL` を使うため、`url.href !== "http://" + url.hostname + "/"` なら `InvalidEmail` へ倒す。`URL` は port / path / query / userinfo を黙って `hostname` の外へ落とすので、これが無いと `user@exä.com/x` と `user@exä.com` が同一 canonical へ潰れる（＝別人のクレデンシャルへ当たる経路になる）
- **`new URL` の `TypeError` を `BusinessRuleError(InvalidEmail)` へ翻訳する狭い `try / catch` が1箇所ある。** 値オブジェクトの構築は CLAUDE.md が認める検証境界そのものであり、`URL` は失敗を戻り値で返す API を持たないのでこの形以外に取りようが無い
- 限界: **変異テストで生存した等価変異が2件ある。** (1)「最後の `@`」→「最初の `@`」は、`EMAIL_PATTERN` が `@` を2個含む文字列を先に弾くため観測できない。(2) domain 部の `NFKC` は、後段の `URL`（UTS46 マッピング）に包含される範囲があり、非 ASCII 経路では単独で落ちない。どちらも「テストが薄い」ではなく「その位置では区別できない」であり、テストを足しても赤くならない

## ADR-024: `Email` の canonical 化で末尾ドメインドットを畳む

### Context

直前のラウンドで `Email` の canonical 化を `spec/domains/identity.md` の8手順へ揃えた（ADR-023）。ところが**その8手順に末尾ドメインドットの規定が無い**。domain 部を扱う唯一の手順は手順6であり、NFKC + lowercase + punycode で止まっている。つまりこれは**実装の逸脱ではなく spec 側の穴**である。

canonical は **HMAC の主キー**なので、穴の代償は表示の揺れでは済まない。`user@example.com.` と `user@example.com` が別クレデンシャルへ割れると、同一メールボックスで重複アカウントが作れ、綴りを変えた本人が締め出されうる。

### Decision

**畳む。** domain 部の NFKC + lowercase の後、punycode 変換の前に、末尾のドット1個を落とす。

- **落とした結果が空、または依然 `.` で終わるものは `InvalidEmail`。** `user@.` / `user@example.com..` のような空ラベルを新たな collapse にしないため、1個だけ落として残りは拒否に倒す
- **spec 側にも同時に足す。** 実装だけ直すと spec との乖離が復活する。手順6の中に節として足し、**「8手順」という呼称は壊さない**（手順を9個に増やさない）

### Consequences

- 良い点: FQDN 表記のメールアドレスが1つの canonical へ収束するので、HMAC も bucket も1つに決まる
- 未配備（ADR-005）なので**データ移行コストはゼロ**。出荷後だと既存の `hmac` 列と locator の引き直しになるのでゼロではない
- 手順5（local 部は lowercase のみで NFKC を掛けない）とは非対称になる。ただし**ドメイン部は IDNA 上 FQDN 表記と等価**であり、local 部の不透明性とは前提が違う。したがってこれは非対称の受容判断ではなく、**正しさの回復**である
- 畳みを置く位置は ADR-025 で punycode 変換の後へ移した

## ADR-025: 末尾ドメインドットの畳みを punycode 変換の後に置く

### Context

ADR-024 は末尾ドメインドットの畳みを **punycode 変換の前**に置いた。しかしその位置は判定が `endsWith(".")`（`U+002E`）でしかできず、**IDNA のラベル区切り文字を取りこぼす**。

UTS46 はラベル区切りとして `.` (`U+002E`) / `．` (`U+FF0E`) / `。` (`U+3002`) / `｡` (`U+FF61`) の4文字を扱う。畳みの前段にある NFKC が `.` へ写すのは `．` だけであり、`｡` は `U+3002` になるだけ、`。` は不変である。結果 `user@example.com。` の canonical は `user@example.com.` となり、`user@example.com` と別値へ割れる。`EMAIL_PATTERN` の `\s` にも `trim()` にも `U+3002` は掛からないので、この入力は構造チェックを素通りする。

canonical は **HMAC の主キー**なので、割れれば同一メールボックスで重複アカウントが作れる。さらにこの canonical は**自分自身の不動点ではない**（`user@example.com.` を再投入すると `user@example.com` になる）。canonical 化の唯一の出所が冪等でないことは、それ自体が欠陥である。

### Decision

**畳みを `toAsciiDomain` の後へ移す。** `stripRootDot(toAsciiDomain(NFKC + lowercase))` の順にする。

- **UTS46 が4つのラベル区切りをすべて `.` へ写すので、変換後が全数を1箇所で拾える唯一の位置である。** 変換前で拾おうとすれば `U+3002` / `U+FF61` を個別に列挙することになり、UTS46 の表と二重管理になる
- `toAsciiDomain` は非 ASCII のときだけ `URL` を通す。畳みをその**外側**に置くことで、ASCII 経路（`user@example.com.`）でも末尾ドットは従来どおり落ちる
- **拒否条件は変えない。** 落とした結果が空、または依然 `.` で終わるものは `InvalidEmail`。`user@example.com。.` / `user@。` も空ラベルとして拒否される
- spec 手順6 と `DOM-identity-005` の順序記述も同じ順へ揃える。**「8手順」の呼称は変えない**

### Consequences

- 良い点: `.` / `．` / `。` / `｡` のどの綴りでも1つの canonical へ収束する。日本語の文章から `連絡先は user@example.com。` を貼った入力が別クレデンシャルを作らない
- **`canonical(canonical(x)) === canonical(x)` が成り立つ。** canonical 出力は ASCII・lowercase・末尾ドット無しであり、再投入時は NFKC も `toAsciiDomain` も `stripRootDot` も恒等になる。テストで固定した
- 別アドレスが同一 canonical へ潰れる経路は増えない。`URL` が port / path / userinfo を吸う件の防御（ADR-023）は `toAsciiDomain` の内側に残っており、畳みの移動はその判定より後段に位置する
- 未配備（ADR-005）なのでデータ移行コストはゼロ

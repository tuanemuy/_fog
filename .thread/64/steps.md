# 実装手順 — Issue #64

**本 Issue は spec-slice である。** チェックリスト20行と、その支持に要る補完分（plan.md の AC-2 / AC-3）を実装する。**チェックリスト行は下の参照先の spec を正本として転記する。** 台帳行が無い新設分は adr.md の判断に従う。

## 設計

### ドメインモデルへの影響

| 追加するもの | 定義場所（正本） | 台帳 ID |
|---|---|---|
| `CredentialMapping` 型（`credentialId` / `userId` / `kind` / `usableForLogin` / `credentialVersion` / `changeState` / `changeOrigin` / `failedAttempts` / `nextAttemptAllowedAt`）と濫用抑止の3規則・脱出経路2本 | `spec/domains/identity.md#CredentialMappingRepository`（L401–418） | DOM-identity-036 |
| 認証情報側への書き込み操作6つ（`reserveCredential` / `activateReservation` / `cancelReservation` / `beginCredentialChange` / `promoteVerifier` / `deleteMapping`）の名前・効果・冪等性 | `spec/domains/identity.md#CredentialMappingRepository`（L424–437 の表） | DOM-identity-037 |
| `AccountState` 型と `AccountStore` ポートの**5メソッド**（`find` / `advanceSessionEpoch` / `advanceResetVersion` / `initializeCallerBinding` / `beginDeletion`） | `spec/domains/identity.md#AccountStore`（L460–506） | DOM-identity-038 / 039 / **040** |
| `CredentialLocator` 型と `CredentialLocatorStore` ポート（`list` / `findByCredentialId` / `record` / `advanceCredentialVersion` / `deleteByCredentialId`） | `spec/domains/identity.md#CredentialLocatorStore`（L508–547） | DOM-identity-041 / 042 / 043 |
| `UserSettingsRepository` ポート（`insert` / `save` / `find`。`findById` を持たない） | `spec/domains/identity.md#UserSettingsRepository`（L439–458） | （支持行。ADP-identity-001〜003 に対応する DOM 行は無い） |

**同期契約。** 全メソッドが `Promise` を返さない。例外は `PasswordHasher` / `MailSender` の2つだけで、これは列挙であって導出規則ではない（`spec/domains/identity.md` L369 / CLAUDE.md「Reference runtime」）。**暗号（HMAC 導出・AES-256-GCM）はポートにしない** — アダプター内部の関数として閉じることで、この列挙を動かさずに済む（adr.md ADR-001）。

**`User` 集約への畳み込みの境界。** `AccountStore` と `CredentialLocatorStore` はどちらも `User` の一部ではないので `UserSettingsRepository` には畳まない。ただし非集約ストアの全数9つに入るのは `CredentialLocatorStore` の側だけで、`account` は OCC の `version` を持つ集約ルート側である（`spec/domains/identity.md` L378）。

### ユースケース / アプリケーションロジック

| 変更するもの | 定義場所（正本） |
|---|---|
| `loginWithPassword` の処理フロー6段（手順5 が到達性検査） | `spec/usecases/identity.md#loginWithPassword`（L140–154） |
| `getCurrentUser` の処理フロー4段（手順3 が認証情報側からの1件復号） | `spec/usecases/identity.md#getCurrentUser`（L681–693。出力 DTO は L678） |
| `registerWithPassword` の処理フロー8段（手順4 予約獲得 / 手順5 = phase 2 初期化 / 手順6 予約確定 / 手順7 逆引き記録 + `updateOperation`） | `spec/usecases/identity.md#registerWithPassword`（L38–63） |
| `logout`（ドメイン操作なし。`sessionEpoch` は進めない） | `spec/usecases/identity.md#logout`（L156–182） |
| `UnitOfWorkContext` へ生やすストアの roster（DO クラスごとに割れる） | `spec/database/index.md`「テーブル一覧」/ CLAUDE.md「Unit of Work」 |
| 新規登録 saga の `operations` 行のライフサイクル（phase 2 で作成 / phase 4 で `phase='done'`） | `spec/recovery/index.md` L218 / `spec/async/index.md` L31 |

### アダプター / 永続化 / 外部連携

| 変更するもの | 定義場所（正本） | 台帳 ID |
|---|---|---|
| `account` 表（単一行。`status` / `session_epoch` / `deleted_at` / `caller_token` / `reset_version` / `version` / `created_at` / `updated_at`） | `spec/database/index.md#account`（L67–88） | ADP-account-001 |
| `credential_locators` 表（PK `(credential_id, generation)`・`cl_hmac_uq` UNIQUE `(kind, hmac, generation)`。サロゲート `id` を置かない） | `spec/database/index.md#credential_locators`（L104–132） | ADP-credential-locators-001 |
| `credential_mappings` 表（PK `(kind, hmac)`・`cm_credential_id_uq` / `cm_user_idx` / `cm_reservation_idx` の3索引。OCC の `version` を持たない） | `spec/database/index.md#credential_mappings`（L643–728） | ADP-credential-mappings-001 |
| `AccountStore` の5メソッドの SQL 形 | `spec/inventory/adapter.md` L57–59 / L67 / L68 | ADP-identity-018 / 019 / 020 / 028 / 029 |
| `CredentialLocatorStore` の5メソッドの SQL 形 | `spec/inventory/adapter.md` L60–64 | ADP-identity-021 / 022 / 023 / 024 / 025 |
| `CredentialMappingRepository` の読み3本 | `spec/inventory/adapter.md` L43 / L44 / L56 | ADP-identity-004 / 005 / 017 |
| `UserSettingsRepository` の3メソッド | `spec/inventory/adapter.md` L40–42 | ADP-identity-001 / 002 / 003 |
| HMAC 導出・bucket 番号計算・canonical の AES-256-GCM 暗号化 / 復号・最小形 keyring | `spec/rotation/index.md` L10 / L24–26 / `spec/database/index.md` L677–679 / L725 | **台帳行なし・新設**（ステップ21 で追加） |
| `sessionEpoch` 照合（認証ミドルウェア） | `spec/domains/identity.md` L500 | **台帳行なし・新設**（ステップ21 で追加） |
| migration ゲートの初期化分岐の分離（User Data DO に限る）と `initialize-account` の業務書き込みとの同一トランザクション化 | `spec/database/index.md` L849–850 / `spec/recovery/index.md` L313–324 | **台帳行なし**（Issue コメント 4 (a)） |

**schema v1 への追加であり v2 を新設しない**（adr.md ADR-005）。#51 の v1 は User Data 4表（`jobs` / `outbox_events` / `operations` / `_meta`）と Identity Directory 3表（`jobs` / `outbox_events` / `_meta`）。

**書き込み口の全数。** `credential_locators` への書き込み口は UoW コンテキストの `credentialLocatorStore` だけで、書き込み箇所は4つ（登録・連携完了の upsert / 解除・退会の削除 / 変更適用の全世代更新 / ローテーション移送）。**本 Issue が実際に呼ぶのは (1) だけである**（`spec/database/index.md` L132）。

### UI / プレゼンテーション

**画面・コンポーネントの追加は無い。** 変更は2点 — (i) `sessionEpoch` 照合をセッション検証へ入れる（`presentation/session.ts` / `currentUser.ts` / `SessionCodec` の payload）、(ii) `getCurrentUser` の出力 DTO が `authMethod` から `credentials` 配列へ変わるのに合わせて `CurrentUserView` と `CurrentUserPanel` の射影を直す。ログイン・登録・ログアウトの3本の server function は signature が変わらないのでそのまま。

---

## 実装ステップ

**レイヤーの依存順（domain → adapter → usecase → presentation → test → spec 更新）で並べる。** 各ステップの「参照」が実装内容の正本であり、そこから逸れる設計はしない。新設分は adr.md の該当 ADR に従う。

## domain

### 1. クレデンシャル基盤の型とポートを追加する

- **対象ファイル:** `packages/core/src/domain/identity/ports/credentialMappingRepository.ts`（新規）/ `accountStore.ts`（新規）/ `credentialLocatorStore.ts`（新規）/ `userSettingsRepository.ts`（新規）/ `valueObject.ts`（`CredentialId` の追加）
- **台帳:** DOM-identity-036 / 038 / 039 / **040** / 041 / 042 / 043
- **参照:** `spec/domains/identity.md` L380–547（4節）/ `#CredentialId`（L240）
- **変更内容:** 上の「ドメインモデルへの影響」の表のとおり型と interface を置く。**`AccountStore` は5メソッド**（`find` / `advanceSessionEpoch` / `advanceResetVersion` / `initializeCallerBinding` / `beginDeletion`）。**`CredentialLocatorStore` は5メソッド**（`list` / `findByCredentialId` / `record` / `advanceCredentialVersion` / `deleteByCredentialId`）。全メソッド同期契約
- **理由:** 内側のレイヤーが先。以降のアダプター・ユースケースがこの契約に載る。**`AccountState` は `version` を持たず、`save` 相当のメソッドも持たない**（`account` 表は `version` 列を持つが、本 spec の範囲に OCC 条件付き更新を発行する書き手が無い）

### 2. 認証情報側への書き込み操作の契約を固定する

- **対象ファイル:** `packages/core/src/domain/identity/ports/credentialMappingRepository.ts`（同ファイル内。`CredentialMappingRepository` とは別の型として）
- **台帳:** DOM-identity-037
- **参照:** `spec/domains/identity.md` L424–437 の操作表6行 / `spec/inventory/domain.md` L40 / **adr.md ADR-003**
- **変更内容:** 6操作の名前・効果・冪等性を型で表す。`cancelReservation` の束縛2条件（呼び出し元束縛の不透明値の一致 + 行のクレデンシャル識別子の一致）と**応答が「成功」1値**であること、`promoteVerifier` の条件2つ（`changeState === "advanced"` + 手続き ID の一致）を型と JSDoc に落とす。**呼び出し元が0件のまま残る4本の限界を JSDoc に書く**
- **理由:** spec が実装形を本 Issue へ委譲している（Issue コメント 6 / `spec/domains/identity.md` L435）。決めた形は adr.md ADR-003

## adapter

### 3. 暗号プリミティブと最小形 keyring を置く

- **対象ファイル:** `packages/core/src/adapters/cloudflare/crypto/locatorDerivation.ts`（新規）/ `canonicalCipher.ts`（新規）/ `keyring.ts`（新規）/ `apps/web/.dev.vars.example` / `packages/core/src/application/di/secrets.ts`
- **台帳:** **台帳行なし・新設**（ステップ21 で `spec/inventory/adapter.md` へ追加する）
- **参照:** `spec/rotation/index.md` L10（`HMAC-SHA-256(写像鍵[世代], canonical)` と `dir:g{世代}:b{番号}`）/ L24–26（鍵の配布先）/ `spec/database/index.md` L677–679（PII 3列）/ **adr.md ADR-001 / ADR-002**
- **変更内容:**
  - canonical → **全長 64 hex** の HMAC 導出と bucket 番号の計算を **request Worker 側**の関数として置く（写像鍵 keyring は request Worker にしか配布されない）
  - canonical の **AES-256-GCM 暗号化 / 復号**を **Identity Directory DO 側**の関数として置く（メール暗号鍵 keyring は state Worker にしか配布されない）。**`encryption_nonce` は独立列に持ち、暗号文へ連結せず、行ごと・書き込みごとに再生成する**
  - keyring は **active 1件のみ**（写像鍵 `{ generation, key, bucketCount }` / メール暗号鍵 `{ generation, key }`）。**ただし世代を引数として通す形は最初から通す** — 1件に固定した型にしない
  - 秘密の帰属を `.dev.vars.example` へ追記する（どの Worker がどの鍵を持つか）
- **理由:** `crypto.subtle.*` はすべて非同期で `transactionSync` の中では呼べない。**計算位置を鍵の配布先で決め、トランザクションは結果だけを受け取る**（ADR-001）。#44 の本体（コミットメント照合・世代ガード・移送・2世代 lookup）は置かない — その限界は ADR-002 に明記済み

### 4. schema v1 に3表を追加する

- **対象ファイル:** `packages/core/src/adapters/cloudflare/schema/userData.ts`（`account` / `credential_locators`）/ `identityDirectory.ts`（`credential_mappings`）
- **台帳:** ADP-account-001 / ADP-credential-locators-001 / ADP-credential-mappings-001
- **参照:** `spec/database/index.md#account`（L67–88）/ `#credential_locators`（L104–132）/ `#credential_mappings`（L643–728）/ **adr.md ADR-005**
- **変更内容:** 各表の列・型・CHECK 制約・索引を spec のとおりに置く。**`targetVersion` は 1 のまま。** `USER_DATA_TABLES` と Identity Directory 側のテーブル列挙を更新する。**サロゲートの `id` 列を置かない**（両表とも複合 PK）。`credential_mappings` は `version` 列を持たず、PII 3列（`encrypted_canonical` / `encryption_generation` / `encryption_nonce`）と `caller_token` と `reserved_until` は **NOT NULL**
- **理由:** アダプターの土台。**前方互換点2件**（`account.caller_token` と `credential_mappings` のコーディネーター予約行の列群）はここで落とすと後段で回収不能になる（AC-12）

### 5. UoW コンテキストに集約リポジトリと非集約ストアを生やす

- **対象ファイル:** `packages/core/src/application/execution/unitOfWork.ts` / `packages/core/src/adapters/cloudflare/unitOfWork.ts`
- **参照:** CLAUDE.md「Unit of Work」/ `spec/database/index.md`「テーブル一覧」（DO クラスごとの roster）/ **adr.md ADR-003**
- **変更内容:** `UserDataUnitOfWorkContext` に `userSettingsRepository` / `accountStore` / `credentialLocatorStore` を、`IdentityDirectoryUnitOfWorkContext` に写像側の読み書き口（ステップ2 の6操作を含む）を足す。**DO クラスごとに roster が違う**ので型を分けたまま足す。**非同期ポート（`PasswordHasher` / `MailSender` / DO stub factory / 暗号関数）はコンテキストに載せない**
- **理由:** #51 は `enqueueJob` / `enqueueEvent` / `recordOperation` / `updateOperation` の器までしか置いていない。ここが「非集約ストアへの書き込み口の全数」の実体になる

### 6. `UserSettingsRepository` を実装する

- **対象ファイル:** `packages/core/src/adapters/cloudflare/stores/userSettingsRepository.ts`（新規）
- **台帳:** ADP-identity-001 / 002 / 003
- **参照:** `spec/inventory/adapter.md` L40–42 / `spec/database/index.md#user_settings`（L90–102）
- **変更内容:** `insert` は `user_settings`（と初期化時の `account`）へ初回挿入する。`save` は **`WHERE version = ?` の条件付き更新**（単一行なので `id` 述語は不要）で、0 行更新を `ConflictError("OPTIMISTIC_LOCK_FAILURE")` にマップする。`find` は自 DO の単一行を読み、**クレデンシャル要約は `credential_locators` から組み立てる**。未初期化は `null`、不整合行は `SystemError(DataIntegrityError)`。**`findById(id)` は実装しない**
- **理由:** `getCurrentUser` と `registerWithPassword` の両方が要求する支持行（AC-2）。**メール / SSO 主体の一意性はここでは判定しない** — 権威は Identity Directory 側の予約獲得である

### 7. `AccountStore` を実装する（5メソッド）

- **対象ファイル:** `packages/core/src/adapters/cloudflare/stores/accountStore.ts`（新規）
- **台帳:** ADP-identity-018 / 019 / **020** / **028** / **029**
- **参照:** `spec/inventory/adapter.md` L57–59 / L67 / L68 / `spec/database/index.md` L85–88
- **変更内容:**
  - `find` — 単一行から `status` / `session_epoch` / `reset_version` を読む（`id` 述語を持たない）。未初期化は `null`、不整合行は `SystemError(DataIntegrityError)`
  - `advanceSessionEpoch` — `UPDATE account SET session_epoch = session_epoch + 1` の**単独文**（OCC の `version` 条件を付けず `version` も進めない。`updated_at` は書く）
  - `advanceResetVersion` — `reset_version` を1つ進め、**`RETURNING` 等で同一文から前進後の値を取る**（読み直しと前進を分けない）
  - `initializeCallerBinding` — `account.caller_token` への単独 `UPDATE`。**書き手はここ1箇所だけ**
  - `beginDeletion` — `UPDATE account SET status='deleting', session_epoch = session_epoch + 1 WHERE status='active'` の条件付き更新。**0 行は冪等な成功**（`ConflictError` にしない）
- **理由:** DOM-identity-038 / 039 / 040 の受け皿。**`beginDeletion` が `session_epoch` の前進を同じ1文に含めるので、退会経路で `advanceSessionEpoch` を重ねて呼ばない**（本 Issue では両方とも呼び出し元が0件なので、テストで直接叩いて二重前進しないことを確かめる）

### 8. `CredentialLocatorStore` を実装する（5メソッド）

- **対象ファイル:** `packages/core/src/adapters/cloudflare/stores/credentialLocatorStore.ts`（新規）
- **台帳:** ADP-identity-021 / **022** / **023** / 024 / 025
- **参照:** `spec/inventory/adapter.md` L60–64 / `spec/database/index.md#credential_locators`
- **変更内容:**
  - `list` — 自 DO の `credential_locators` を全件返す（`user_id` の述語は無い）
  - `findByCredentialId` — PK の前方（`credential_id`）で引き、**`generation` を条件に含めない**。不在は `null`
  - `record` — `(credential_id, generation)` の upsert。**`credential_version` は引数と、同じ `credential_id` の全行（対象行だけではない）の既存最大値のうち大きいほうを書く。この規則は新規行の作成にも掛かる。既存行があっても no-op にしない**。`usable_for_login` / `label` は引数の値でそのまま上書きする
  - `advanceCredentialVersion` — `WHERE credential_id = ?` の単独 UPDATE で1つ進め、同一文から前進後の値を返す。**`generation` を条件に含めず全世代の行に同時に効く**
  - `deleteByCredentialId` — `WHERE credential_id = ?` で全世代を物理削除。「無ければ成功」
- **理由:** **ログインの到達性検査の権威。** `User.credentials` はこのストアの射影であり、`usable_for_login` が真の行の `credential_id` の**異なり数**がログイン手段の数になる。`record` の単調非減少を外すと世代間で版が分岐し、到達性検査の版照合が実装裁量になる

### 9. `credential_mappings` 側のアダプターを実装する

- **対象ファイル:** `packages/core/src/adapters/cloudflare/stores/credentialMappingStore.ts`（新規）/ `doStubs.ts`（bucket 選択）
- **台帳:** ADP-credential-mappings-001 / **ADP-identity-004**（findByEmail）/ ADP-identity-005 / ADP-identity-017 / DOM-identity-037 の実装形
- **参照:** `spec/database/index.md#credential_mappings` L714–728 / `spec/domains/identity.md` L424–437 / **adr.md ADR-001 / ADR-003**
- **変更内容:**
  - 読み3本 — `findByEmail` / `findBySsoIdentity` は **PK `(kind, hmac)` 引き**、`findByCredentialId` は `cm_credential_id_uq` 引き。**DO は導出済みの locator をプリミティブで受け取る**（canonical から導出し直さない。鍵を持っていない）。lookup は **active 1世代の1回**に退化する（ADR-002）
  - 書き6操作 — ステップ2 で固定した契約を**単一の CAS 文**として実装し、matched-row count を読み戻す。CAS 述語は `operation_id` / `change_state` / `status` / `saga_committed` / `caller_token` / `credential_id` のいずれか。**汎用 OCC を重ねない**
  - `doStubs.ts` に bucket 番号 → `dir:g{世代}:b{番号}` の stub 選択を足す（現状は locator の形状判定と namespace 振り分けだけ）
  - **予約行を書く経路は `encrypted_canonical` / `encryption_generation` / `encryption_nonce` と `caller_token` / `reserved_until` に必ず値を書く**（すべて NOT NULL）
- **理由:** メール一意性の権威であり、ログイン照合の材料の置き場。**検証材料の照合そのものはここでは行わない** — 計算は `PasswordHasher` が担い、実行位置はトランザクションの外である。**リセットトークンの同時削除は `password_reset_tokens` が #12 のスコープなので no-op になる** — JSDoc に限界として書く

### 10. migration ゲートの初期化分岐を分離する

- **対象ファイル:** `packages/core/src/adapters/cloudflare/migrationGate.ts` / `userDataDurableObject.ts`
- **台帳:** **台帳行なし**（Issue コメント 4 (a)）
- **参照:** `spec/database/index.md` L849–850 / `spec/recovery/index.md` L313–324 / L335（RC-8）
- **変更内容:** ゲートを**初期化分岐**と**移行分岐**に分ける。**User Data DO の初期化分岐を実行してよいのは `initialize-account` だけ**にし、その分岐を `initialize-account` の業務書き込み（`account` / `user_settings`）と**同じ `transactionSync`** で確定させる。移行分岐は従来どおりゲート自身のトランザクションで確定する。User Data DO の他の全エントリは未初期化の DO に**1行も書かずに fail closed で戻る**（応答は `SystemError`）。**Identity Directory bucket の初期化分岐に制限は掛けない**（掛けるとどの bucket も初期化できず登録が成立しない）
- **理由:** 分けないと、本体が落ちたときに DO が0バイトへ戻らず**回収経路の無い空 DO** が残る。空 DO は `credential_mappings` に行を持たないので `list-bucket-user-ids` から到達できず、回収も発見もできない

### 11. ユースケース RPC facade を `runUnitOfWork` シーム経由で置く

- **対象ファイル:** `packages/core/src/adapters/cloudflare/userDataDurableObject.ts` / `identityDirectoryDurableObject.ts` / `doStubs.ts`
- **参照:** Issue コメント 2 / `spec/database/index.md`「Alarm の多重化」（L502–537）/ `durableObjectBase.ts` L180–188 / CLAUDE.md「Input validation」
- **変更内容:** 本 Issue のユースケースが叩く RPC エントリを DO の public メソッドとして追加し、**必ず `runUnitOfWork` を通す**（`provider.run` を自前で呼んで `setAlarm` を張り直す経路を作らない）。RPC は値エンベロープ（`{ ok: true, value } | { ok: false, error: SerializedError }`）で返し、signature は**プリミティブのみ**（ブランド型は structured clone を越えない）。値オブジェクトは DO の中で組み直す — **その再構築が入力検証の2点目である**。**暗号材料は RPC の引数 / 応答として渡す**（ADR-001）
- **理由:** #51 時点で本番呼び出し元が0件。ここで通さないと後続スライスが別経路を作り、「実行可能な行を増やした主体は例外なく4本の min の合成で `setAlarm` を張り直す」規約が経路ごとに割れる

## usecase

### 12. `registerWithPassword` を DO 化する（4 phase + `operations` 行のライフサイクル）

- **対象ファイル:** `packages/core/src/application/identity/registerWithPassword.ts`
- **参照:** `spec/usecases/identity.md#registerWithPassword` L38–53 / `spec/recovery/index.md` L28（phase の対応）/ L218（`operations` 行のライフサイクル）
- **変更内容:** 手順4〜7 を2つの物理境界をまたぐ形で実装する。
  - **phase 1a / 1b（手順4）** — `findByEmail` で重複を検証し `reserveCredential` で予約行を書く。既に使われていれば `ConflictError("EMAIL_ALREADY_REGISTERED")`。**事前チェックではなく予約の獲得で判定する**（同時登録のレースはこちらで捕捉される）
  - **phase 2 = `initialize-account`（手順5）** — `UserSettingsRepository.insert` + `AccountStore.initializeCallerBinding` + `recordOperation({ kind: "signup" })` を**同一 `transactionSync`** で確定する。**ステップ10 の migration ゲートの初期化分岐も同じトランザクション**
  - **phase 3（手順6）** — `activateReservation` で予約を確定し、パスワードの検証材料を記録する
  - **phase 4（手順7）** — `CredentialLocatorStore.record` と `updateOperation`（`phase='done'`）を**同一 `transactionSync`** で確定する
  - `passwordHasher.hash` は **UoW の外**（手順3）
- **理由:** ログインの統合テストがデータを作る唯一の経路であり、13・14 の前提。**phase 4 の2つを分けると「ログインできるのに手続きは未完了」という安定した中間状態が生まれ、完走したアカウントを終端後の回収が放棄できてしまう**（AC-7）

### 13. `loginWithPassword` を DO 経路へ移し、到達性検査を実装する

- **対象ファイル:** `packages/core/src/application/identity/loginWithPassword.ts`
- **台帳:** TC-loginWithPassword-012〜017 の実装側
- **参照:** `spec/usecases/identity.md#loginWithPassword` L140–154 / `spec/domains/identity.md` L414–418（濫用抑止の3規則）
- **変更内容:** 手順1（VO 構築の失敗も `ValidationError("INVALID_CREDENTIALS")` へ）→ 手順2（`findByEmail`）→ 手順3（不在 / 検証材料なしでも**応答を早めずダミー材料で同じ計算量を通す**）→ 手順4（`passwordHasher.verify`。**DO の外**）→ **手順5 の到達性検査**（`findByCredentialId` で行の存在と `credentialVersion` の一致を確認。**`credentialId` だけを見て `generation` を含めない**）→ 手順6。`change_state` が `NULL` でない場合と `next_attempt_allowed_at` 未到達の場合はダミー材料へ倒し、**制限中の照合は `failed_attempts` を進めない**（規則 iii）。照合結果の報告（成功で 0 にリセット / 失敗で前進）を書く
- **理由:** 対象シナリオの本体（AC-4）

### 14. `getCurrentUser` を DO 経路へ移し、email の復号経路を実装する

- **対象ファイル:** `packages/core/src/application/identity/getCurrentUser.ts` / `view.ts`
- **台帳:** TC-getCurrentUser-011 の実装側
- **参照:** `spec/usecases/identity.md#getCurrentUser` L681–693（出力 DTO は L678）/ **adr.md ADR-001**
- **変更内容:** 手順2（`UserSettingsRepository.find()`。不在は `NotFoundError("USER_NOT_FOUND")`）+ `CredentialLocatorStore.list()` の射影 → 手順3（**Identity Directory DO への RPC で1件だけ復号**。一括復号の経路を開かない）→ 手順4（`credentials` は `{ credentialId, kind, label, usableForLogin }` の4フィールド。検証材料も `provider` / `providerSubject` も含めない）
- **理由:** 対象シナリオのもう一方（AC-5）。**DO を2つ順に叩く形になる** — User Data DO の中から Identity Directory を呼べない（DO stub factory を UoW コンテキストに載せられない）

### 15. `logout` を整理し、レガシー UoW（D1）を削除する

- **対象ファイル:** `packages/core/src/application/identity/logout.ts` / `packages/core/src/application/execution/legacyUnitOfWork.ts`（削除）/ `packages/core/src/adapters/d1/unitOfWork.ts`（削除）/ `packages/core/src/adapters/d1/repositories/userRepository.ts`（削除）/ `packages/core/src/application/di/types.ts` / `serverCloudflare.ts` / `packages/core/src/application/__tests__/helpers.ts` / `vitest.config.d1.ts`
- **参照:** Issue コメント 1 / `spec/usecases/identity.md#logout` L156–182
- **変更内容:** `LegacyUnitOfWorkProvider` / `LegacyUnitOfWorkContext` / `D1UnitOfWorkProvider` / `D1UserRepository` と **import 元5箇所**を落とす。`logout` は `sessionEpoch` を進めない（進める操作4つに含まれない）ので現状のままでよい。`vitest.config.d1.ts` の include から `application/**/*.integration.test.ts` を外す
- **理由:** レガシー UoW は identity ユースケースが D1 の `users` に載っているあいだだけ存在する契約（JSDoc に明記済み）。**DO 化と同時に削除するのが本 Issue のスコープ**（AC-6）。**この契約の上で走るユースケースは「トランザクション中に `await` を挟まない」保証を得ておらず、D1 の deferred-batch による近似を得ている**ので、残すほど正本の同期契約が二重になる

## presentation

### 16. `sessionEpoch` 照合をセッション検証へ入れる

- **対象ファイル:** `packages/core/src/application/ports/sessionCodec.ts` / `packages/core/src/adapters/webcrypto/hmacSessionCodec.ts` / `apps/web/app/presentation/session.ts` / `currentUser.ts`
- **台帳:** **台帳行なし・新設**（ステップ21 で追加）
- **参照:** `spec/domains/identity.md` L500 / **adr.md ADR-004**
- **変更内容:**
  - `SessionCodec` の payload を `{ uid, exp, epoch }` に拡張する。`issue` は発行時点の `sessionEpoch` を載せる
  - `startSession(userId)` が発行前に `AccountStore.find()` の `sessionEpoch` を読んで渡す
  - **照合は `getCurrentUserId()` に置く** — 署名と期限の検証を通った後に User Data DO へ `session_epoch` を読む RPC を1本打ち、**トークンの `epoch` より DO 側が大きければ `null`**（未認証）。`requireUserId()` はその `null` を既存どおり `/login` へのリダイレクトに変える
  - **失効の理由を呼び出し元へ返さない**（署名不正・期限切れ・世代不一致すべて `null`）
  - **`hmacSessionCodec.ts` の JSDoc を直す** — 「Stateless by design: no session table, no read on the request path」が事実でなくなる
- **理由:** `advanceSessionEpoch` を実装しても照合が無ければ失効は効かない。**実装しても効かないポートを残さない**（ユーザーの決定 2）。`getCurrentUserId` を選ぶのは `react.cache` で1リクエスト1回に畳まれており、かつ `requireUserId()` が既に権威あるガードとして位置づけられているため（ADR-004）

### 17. 出力 DTO の変更に画面の射影を合わせる

- **対象ファイル:** `apps/web/app/components/settings/CurrentUserPanel/` 周辺 / `apps/web/app/routes/_app/settings.tsx`
- **参照:** `spec/usecases/identity.md` L678 / `spec/testcases/identity/getCurrentUser.md` L16
- **変更内容:** `CurrentUserView` が `authMethod` から `credentials` 配列へ変わるのに合わせて表示側を直す。**パスワード変更フォームの表示判定は `usableForLogin` が真の `kind: "email"` の要素があるか**で行う（`kind` だけでは決まらない — SSO 専用アカウントにもメールの要素は置かれる）。**解除操作を出してよいのは `kind: "sso"` の要素だけ**（UI の出し分けは二重の防波堤で、権威はドメイン側）
- **理由:** 画面の追加は無く、DTO 変更への追従だけ

## test

### 18. ログインの到達性検査のテストを実装する

- **対象ファイル:** `packages/core/src/application/identity/__tests__/loginWithPassword.integration.test.ts`（DO pool）/ 既存 `identity.integration.test.ts` の移設
- **台帳:** TC-loginWithPassword-012 / 013 / 014 / 015 / 016 / 017
- **参照:** `spec/testcases/identity/loginWithPassword.md` L18–23 / `spec/inventory/test.md` L173–178
- **変更内容:** plan.md「テスト方針」のチェックリスト TC 行6項目をそのままケースにする。既存の TC-001〜011 相当も DO 経路へ移して回帰させる。`vitest.config.do.ts` の include を直す
- **理由:** AC-4 の検証

### 19. `getCurrentUser` の email 復号経路のテストを実装する

- **対象ファイル:** `packages/core/src/application/identity/__tests__/getCurrentUser.integration.test.ts`（DO pool）
- **台帳:** TC-getCurrentUser-011
- **参照:** `spec/testcases/identity/getCurrentUser.md` L17 / `spec/inventory/test.md` L134
- **変更内容:** 認証済み本人の自己参照として1件だけ復号されること、一覧のために複数件をまとめて復号する経路が開いていないこと。既存の TC-001〜010 相当も回帰させる
- **理由:** AC-5 の検証

### 20. 補完分（基盤・saga・ゲート・失効・schema）のテストを実装する

- **対象ファイル:** `packages/core/src/adapters/cloudflare/crypto/__tests__/*.test.ts`（新規）/ `stores/__tests__/*.integration.test.ts`（新規）/ `packages/core/src/application/identity/__tests__/registerWithPassword.integration.test.ts`（新規）/ `packages/core/src/adapters/cloudflare/__tests__/migrationGate.integration.test.ts`（拡張）/ `apps/web/app/presentation/__tests__/currentUser.test.ts`（拡張）
- **参照:** plan.md「テスト方針」の「補完分の検証」節
- **変更内容:** 暗号プリミティブ（HMAC の全長 64 hex・決定性、bucket 番号の範囲、AES-GCM の round-trip、**nonce が書き込みごとに異なること**）/ `record` の単調非減少（全行最大・新規行にも掛かる・no-op にしない）/ `AccountStore` 5メソッド（`version` を進めない・`advanceResetVersion` が前進後の値を返す・`beginDeletion` の0行が冪等・`session_epoch` を二重に進めない）/ `registerWithPassword` の4 phase（phase 2 と phase 4 の同一トランザクション性、片方だけの状態が観測できないこと）/ migration ゲート（`initialize-account` 以外が1行も書かず `SystemError`、本体が落ちたとき DO が0バイトへ戻ること）/ `sessionEpoch` 失効（前進後に旧トークンが `null`、理由が区別できないこと）/ **schema v1**（`readSchemaVersion()` が 1、テーブル列挙が新表を含む）
- **理由:** AC-2 / AC-3 / AC-6 / AC-7 / AC-8 / AC-9 / AC-11 の検証。**schema v1 の破れは型でも lint でも検出できない**のでテストで固定する

## spec 更新

### 21. `spec/inventory/` に不足している台帳行を追加する

- **対象ファイル:** `spec/inventory/adapter.md` / `spec/inventory/domain.md` / `spec/inventory/test.md`
- **参照:** ユーザーの決定 3 / 本 Issue の実装結果 / adr.md
- **変更内容:** 台帳行が存在しない次の要素に行を新設する — **canonical → HMAC 導出**、**bucket 番号の計算 / stub 選択**、**canonical の AES-256-GCM 暗号化・復号**（`encryption_nonce` の規則を含む）、**最小形 keyring / 鍵世代の持ち方**、**`sessionEpoch` 照合（認証ミドルウェア）**、**migration ゲートの初期化分岐の分離**。ID は既存の採番規則に従い、対応する TC 行も `spec/inventory/test.md` へ足す
- **理由:** 台帳は「spec 要素 → 実装 Issue」の対応の権威であり、行が無い要素はどの Issue のチェックリストにも載らない。**#47 が解消しようとした穴と同じ形の穴**を、今回の実装で新たに作らないため

### 22. `spec/domains/identity.md` ほかの不整合を解消する

- **対象ファイル:** `spec/domains/identity.md` / `spec/inventory/adapter.md` / 実装で確定した内容と食い違う箇所
- **参照:** ユーザーの決定 3
- **変更内容:**
  - **`AccountStore` の5メソッドが ADP 側の台帳行にすべて落ちていること**を確認・修正する（`DOM-identity-040` に対応する `ADP-identity-020`、`initializeCallerBinding` の `ADP-identity-028`、`beginDeletion` の `ADP-identity-029` は存在する — Issue #64 のチェックリストが拾っていなかっただけなので、**齟齬はチェックリスト側**であることを台帳の注記で明確にする）
  - **`CredentialLocatorStore.findByCredentialId`** — `DOM-identity-041` が `list` と併記で名指しているのに ADP 側は `ADP-identity-021`（list）と `ADP-identity-022`（findByCredentialId）に分かれている。DOM 行と ADP 行の粒度の不一致を解消する
  - `spec/domains/identity.md` L435「実装形は `spec/database/index.md` と実装が決める」を、**本 Issue が決めた形**（adr.md ADR-003）への参照に置き換える
  - `spec/rotation/index.md` に、**active 1世代のみの最小形が先行して実装されたこと**とその限界（2世代 lookup も移送も無い）を注記する
  - CLAUDE.md「Reference runtime」の非同期ポートの列挙（`PasswordHasher` / `MailSender` の2件）が**暗号処理の追加で動かないこと**を確認する（暗号はポートではなくアダプター内部の関数として閉じた。ADR-001）
- **理由:** CLAUDE.md「A gap where the code has not caught up with a documented rule is closed, or tracked on the issue tracker — never recorded in the docs」。**実装が spec を追い越した箇所は spec 側を直す**

---

## 完了時の確認

`pnpm typecheck && pnpm lint:fix && pnpm format` を通したうえで `pnpm test`（unit + integration）。加えてレビューで次を確認する — `readSchemaVersion()` が 1 のままであること（AC-11）、`runUnitOfWork` の本番呼び出し元が0件でなくなったこと（AC-10）、`account.version` に OCC 条件付き更新の書き手が無いこと、前方互換点2件が残っていること（AC-12）、`spec/inventory/` の新設行が実装と一致していること（AC-13）。

# 実装計画 — Issue #64: クレデンシャル基盤・ログイン到達性検査

**Issue:** #64
**作成日:** 2026-08-23
**規模:** 通常
**実装方針:** steps.md
**設計判断:** adr.md

---

## 目的

`CredentialMapping` / `AccountStore` / `CredentialLocatorStore` を中心とするクレデンシャル基盤と、ログインの到達性検査を実装する。#35 の台帳改訂で `User` 集約が「認証情報側（Identity Directory DO）」と「ユーザー単位設定側（User Data DO）」へ分かれた結果として新設された領域を、#51 が置いた DO 基盤（schema v1 / 同期 UoW / ジョブランナー / Outbox relay）の上に積む。

**スコープは「対象シナリオが end-to-end で動くまで」である。** Issue 本文のチェックリスト20行だけでは閉じないため、不足する支持行・台帳行の無い基盤・spec 側の台帳の穴も本 Issue で埋める（下の受け入れ基準 AC-2 / AC-3 / AC-8）。

## 受け入れ基準

| # | 基準（検証可能な形で） | 由来 | 対応ステップ |
|---|---|---|---|
| AC-1 | **実装チェックリスト全20行の実装**（Issue #64 本文参照。スタブ・仮実装・部分実装は不可）。実装をレビューで確認できた行にのみチェックを付ける | Issue 本文「完了条件」 | 1–20 |
| AC-2 | **不足していた支持台帳行がすべて実装されている** — `ADP-identity-001`〜`003`（UserSettingsRepository の insert / save / find）、`ADP-identity-004`（findByEmail）、`ADP-identity-022`（findByCredentialId）、`ADP-identity-023`（record）、`ADP-identity-028`（initializeCallerBinding）、`DOM-identity-040`（advanceResetVersion）。**`AccountStore` は spec どおり5メソッド**（`find` / `advanceSessionEpoch` / `advanceResetVersion` / `initializeCallerBinding` / `beginDeletion`）で定義されている | ユーザーの決定 1 / `spec/domains/identity.md` L460–506 | 1, 5, 6, 8, 9 |
| AC-3 | **台帳行の無い基盤が実装されている** — canonical → 全長 64 hex の HMAC 導出、bucket 番号の計算、`encrypted_canonical` の AES-256-GCM 暗号化・復号（`encryption_nonce` は独立列・書き込みごとに再生成）、および今回必要な最小形の keyring / 鍵世代 | ユーザーの決定 1 / adr.md ADR-001 / ADR-002 | 3, 7 |
| AC-4 | **パスワードログインの到達性検査が end-to-end で動く** — DO 経路で登録したアカウントに対し、`findByEmail` → `PasswordHasher.verify` → 到達性検査（`credentialId` の行の存在 + `credentialVersion` の一致）まで通ってログインが成立し、TC-loginWithPassword-012〜017 の各前提でそれぞれ期待どおりに拒否／成立する | Issue 本文（対象シナリオ）/ `spec/usecases/identity.md` L140–154 | 13, 18 |
| AC-5 | **`getCurrentUser` の email 復号経路が end-to-end で動く** — `UserSettingsRepository.find()` + `CredentialLocatorStore.list()` の射影に、認証情報側から**1件だけ**復号したメールアドレスを載せて返す。一括復号の経路を開かない | Issue 本文（対象シナリオ）/ `spec/usecases/identity.md` L681–693 | 14, 19 |
| AC-6 | **`registerWithPassword` が DO 経路で動き、レガシー UoW（D1）が削除されている** — 4 phase（1a/1b 予約獲得 / 2 `initialize-account` / 3 予約確定 / 4 逆引き記録）が spec の手順どおりに走り、`LegacyUnitOfWorkProvider` / `LegacyUnitOfWorkContext` / `D1UnitOfWorkProvider` / `D1UserRepository` と import 元5箇所が残っていない。identity ユースケース4本が D1 の `users` に載っていない | Issue コメント 1 / ユーザーの決定 1 | 12, 15 |
| AC-7 | **新規登録 saga の `operations` 行のライフサイクルが成立している** — phase 2 が業務書き込みと同じ `transactionSync` で行を作り、phase 4 が逆引きの記録と同じ `transactionSync` で `phase='done'` にする。**どちらか片方だけの状態が観測できない** | Issue コメント 4 (b) / `spec/recovery/index.md` L218 | 12 |
| AC-8 | **migration ゲートの初期化分岐が分離されている** — User Data DO の初期化分岐を実行してよいのは `initialize-account` だけであり、その分岐は `initialize-account` の業務書き込み（`account` / `user_settings`）と**同じ `transactionSync`** で確定する。移行分岐は従来どおりゲート自身のトランザクションで確定する。他のエントリは未初期化の DO に**1行も書かずに** `SystemError` で戻る | Issue コメント 4 (a) / `spec/database/index.md` L849–850 / `spec/recovery/index.md` L313–324 | 10 |
| AC-9 | **`sessionEpoch` による失効が実際に効く** — セッショントークンが発行時の `sessionEpoch` を運び、`getCurrentUserId()` の検証が User Data DO 側の値と突き合わせて、DO 側が大きければ未認証として扱う。失効の理由は呼び出し元へ漏れない（署名不正・期限切れ・世代不一致すべて同じ `null`） | ユーザーの決定 2 / `spec/domains/identity.md` L500 / adr.md ADR-004 | 16 |
| AC-10 | 本 Issue が追加するユースケース RPC が、DO 共通基底の `runUnitOfWork` シーム（`durableObjectBase.ts` L180–188）を通っている（`provider.run` を自前で呼んで Alarm を張り直す経路を作らない）。**本番呼び出し元が0件でなくなる** | Issue コメント 2 / `spec/database/index.md`「Alarm の多重化」 | 11 |
| AC-11 | 追加する3表は **schema v1 への追加**であり `targetVersion` を 2 へ上げていない。`readSchemaVersion()` が 1 のままであることと、テーブル列挙が新表を含むことがテストで固定されている | Issue コメント 3 / adr.md ADR-005 | 4, 20 |
| AC-12 | 前方互換点2件を落としていない — `account.caller_token`（消すのは退会の完走時だけ）と `credential_mappings` のコーディネーター予約行の列群（`locators` / `candidate_user_id` / `caller_token` / `reserved_until` / `saga_committed` / `coordinator_locator`。消すのは後始末の最終段だけで、`jobs` 行の終端と同じ `transactionSync`） | Issue コメント 5 / `spec/inventory/adapter.md` `ADP-account-001` / `spec/recovery/index.md`「材料の寿命」 | 4, 9 |
| AC-13 | **spec 側の台帳と設計ドキュメントが実装と一致している** — `spec/inventory/` に不足行（HMAC 導出・bucket 選択・canonical 暗号化・`sessionEpoch` 照合）が追加され、`spec/domains/identity.md` の `AccountStore` 5メソッドと `CredentialLocatorStore.findByCredentialId` が ADP 側の台帳行に落ちている。今回の実装で確定した内容と食い違う記述が残っていない | ユーザーの決定 3 | 21, 22 |

## スコープ

### 含まれないもの

- **#12（SSO・パスワードリセット）の本体** — `registerOrLoginWithSso` / `linkSsoCredential` / `unlinkSsoCredential` / `requestPasswordReset` / `executePasswordReset` と、`password_reset_tokens` / `reset_request_windows` の表。`credential_mappings` の `kind='sso'` 側の書き手も含まない（列と CHECK 制約は本 Issue が置くが、書く経路は #12）
- **#44（鍵ローテーション設計）の本体** — 鍵コミットメント（state Worker 側）と bucket 側の4点照合、予約の世代ガード、退役証明の無効化、`rotation_checkpoints` 表、移送 RPC 群（`remap-chunk` / `import-remapped-mappings` / `read-rotation-checkpoint`）、**2世代並存の lookup（active → previous → active 再プローブ）**。本 Issue が置くのは **active 1世代のみの最小形**であり、その限界は adr.md ADR-002 に明記する
- **退会 saga 本体** — `beginDeletion` の呼び出し元、`finalize-withdrawal`、`status='deleted'` への遷移と `deleted_at`、`caller_token` の削除。`beginDeletion` は契約と実装を置くが呼び出し元は0件
- **#74 が引き取った recovery 項目** — `abandon-account` / `cancel-reservation` / 終端モード / kind 別の段（S1〜S4 / L1〜L3 / C1）/ operator エントリ2本 / 退会側への要求3点
- **`changePassword`（クレデンシャル変更 saga）の本体** — `change_state` / `change_origin` / `pending_verifier` の**列と、ログイン照合をダミーへ倒す読み側**は本 Issue（TC-loginWithPassword-014）だが、書き手は範囲外。`operations.kind` の `credential-change` の段の書き手も範囲外（Issue コメント 6 が本 Issue 側と述べているが、それは**実装形を決めるのが本 Issue**という意味であり、saga そのものは #12 に属する）
- **FTS5 / memo / knowledge 系のテーブル**（#10）

## リスクと注意点

- **暗号処理は `transactionSync` の中で実行できない。** `crypto.subtle.*` はすべて非同期で、UoW のコールバックは型で同期に固定されている。HMAC 導出・AES-256-GCM の暗号化 / 復号・パスワードのハッシュ計算がすべて該当する。**境界の切り方は adr.md ADR-001 が決めた** — 導出は request Worker、canonical の暗号化 / 復号は DO の中・トランザクションの外、hash / verify は request Worker。**この分割を崩すと同期契約が破れる**ので、実装中に「DO の中で導出し直す」「暗号ポートを UoW コンテキストへ載せる」方向へ寄らないこと
- **`getCurrentUser` が DO を2つ叩く形になる。** User Data DO（設定と逆引き）と Identity Directory DO（email の復号）で、後者は前者の中からは呼べない（DO stub factory を UoW コンテキストに載せられない）。request Worker が順に叩く
- **セッション検証がステートレスでなくなる。** `hmacSessionCodec.ts` の JSDoc は現在「Stateless by design: no session table, no read on the request path」と書いており、AC-9 でこれが事実でなくなる。**JSDoc も同時に直す**（CLAUDE.md「Any guarantee written in docs needs either a test or a type that fails when it breaks, or its limit stated alongside it」）。緩和は `react.cache` による1リクエスト1回への畳み込みだけで、キャッシュは張らない（張ると失効が遅延して照合の意味が消える）
- **`session_epoch` を二重に進めない。** 退会経路は `beginDeletion` が同一文で進めるので `advanceSessionEpoch` を重ねて呼ばない（`ADP-identity-019` / `ADP-identity-029`）。本 Issue では**両方とも呼び出し元が0件**なので、テストで直接叩いて二重前進しないことを確かめる以外に検出手段が無い
- **呼び出し元0件のまま残る実装が多い。** `credential_mappings` の書き込み操作6つのうち実際に呼ぶのは `reserveCredential` / `activateReservation` の2本だけ、`AccountStore` の5メソッドのうち呼ぶのは `find` / `initializeCallerBinding` の2本だけである。**`DOM-identity-037` / `DOM-identity-038` が契約の固定を要求しているので置く**が、テストが確かめられるのは CAS 述語の効き方（0 行 / 1 行）までである（adr.md ADR-003）
- **リセットトークンの同時削除が no-op になる。** `cancelReservation` / `deleteMapping` / `beginCredentialChange` はいずれも同一トランザクションで `password_reset_tokens` を触る契約だが、**その表は #12 のスコープ**なので本 Issue には無い。JSDoc に限界として書き、#12 で閉じる
- **`account` の `version` 列に書き手が無い。** 列は残すが OCC 条件付き更新を発行しない（`ADP-account-001`）。「集約ルートは `version` を持つ」全数を崩さないための保持であり、lint でも typecheck でも守れない — レビューで見る
- **開発環境の DO を作り直す必要がある。** v1 の DDL を拡張するので、既に v1 で初期化済みのローカル DO は新表を持たない（`.wrangler` のローカル状態を捨てる）。未配備なので本番影響は無い（adr.md ADR-005）
- **テスト config の二重管理。** `vitest.config.d1.ts` の include が `packages/core/src/application/**/*.integration.test.ts` を allow-list で拾っている。identity の統合テストを DO pool へ移すと `vitest.config.do.ts` の include と同時に直す必要がある
- **`registerWithPassword` の DO 化がログインテストの前提である。** 登録が DO 経路に無いと到達性検査のテストがデータを作れないので、ステップ12 は13・14 より前に置く

## テスト方針

### チェックリストの TC 行（AC-1 / AC-4 / AC-5）

- **TC-loginWithPassword-012（到達性検査）** — 認証情報側に mapping は残っているが `credential_locators` に該当 `credentialId` の行が無い中間状態を作り、正しいメール・パスワードでログインして `ValidationError("INVALID_CREDENTIALS")` になること。**照合そのものは成功している状態を作る**のが要件
- **TC-loginWithPassword-013（credentialVersion 不一致）** — 両側の `credentialVersion` を食い違わせて `ValidationError("INVALID_CREDENTIALS")`
- **TC-loginWithPassword-014（changeState 中間状態）** — `change_state` を `'pending'` / `'advanced'` にし、旧パスワード / 新パスワードのどちらでもダミー材料へ倒れて成立しないこと
- **TC-loginWithPassword-015（nextAttemptAllowedAt 未到達）** — ロックアウト中は正しいパスワード / 誤ったパスワードのどちらもダミー経路へ倒れ、成功と失敗を区別できないこと。**かつカウンタを進めないこと**（濫用抑止の規則 iii）
- **TC-loginWithPassword-016（照合結果の報告）** — 成功で `failed_attempts` が 0 にリセットされ、失敗で前進すること
- **TC-loginWithPassword-017（鍵ローテーション中の両世代並存）** — `credential_locators` に同じ `credentialId` の行を2世代ぶん手で置き、ログインできること（到達性検査が `generation` を見ない）。**active 1世代しか持たないので lookup 側の2世代プローブは検証できない**（adr.md ADR-002 の限界）
- **TC-getCurrentUser-011（email の復号経路）** — 認証済み本人の自己参照として**1件だけ**復号され、複数件をまとめて復号する経路が開いていないこと

### 補完分の検証（AC-2 / AC-3 / AC-6 / AC-7 / AC-8 / AC-9）

- **暗号プリミティブ** — HMAC 導出が全長 64 hex を返すこと、同じ canonical + 同じ鍵世代が同じ値を返すこと、bucket 番号が `bucketCount` の内側に収まること。AES-256-GCM は round-trip（暗号化 → 復号で原本一致）と、**`encryption_nonce` が書き込みごとに異なること**
- **`CredentialLocatorStore.record` の単調非減少** — 引数と同じ `credential_id` の**全行**の既存最大値のうち大きいほうを書くこと。**新規行の作成にも掛かること**。**既存行があっても no-op にならないこと**
- **`AccountStore` 5メソッド** — `find` の未初期化 `null` / 不整合行の `SystemError(DataIntegrityError)`、`advanceSessionEpoch` と `advanceResetVersion` が `version` を進めないこと、`advanceResetVersion` が前進**後**の値を返すこと、`beginDeletion` の0行が冪等な成功であること、`initializeCallerBinding` の書き手が1箇所であること
- **`registerWithPassword` の4 phase** — phase 2 で `account` / `user_settings` / `caller_token` / `operations` 行が**同じトランザクション**で確定すること、phase 4 で `credential_locators` と `phase='done'` が**同じトランザクション**で確定すること。**片方だけの状態が観測できないこと**（AC-7）
- **migration ゲート** — `initialize-account` 以外のエントリが未初期化 DO に**1行も書かず** `SystemError` で戻ること、`initialize-account` の本体が落ちたとき DO が0バイトへ戻ること（初期化分岐が同一トランザクションである根拠。AC-8）
- **`sessionEpoch` 失効** — `advanceSessionEpoch` の後に、前進前に発行したトークンで `getCurrentUserId()` が `null` を返すこと。**失効・署名不正・期限切れが同じ `null` で区別できないこと**（AC-9）
- **schema v1** — `readSchemaVersion()` が 1 のままであること、`USER_DATA_TABLES` と Identity Directory 側の列挙が新表を含むこと（AC-11。型でも lint でも守れないのでテストで固定する）

### 回帰

- 既存の TC-loginWithPassword-001〜011 / TC-getCurrentUser-001〜010 に相当する既存統合テスト（`packages/core/src/application/identity/__tests__/identity.integration.test.ts`）を DO 経路へ移し、**D1 経路の削除で落とさないこと**。特にメール正規化（canonical 化）とタイミング等化（ダミー材料で同じ計算量を通す）

### 配置とプール

ポート契約・VO・射影・暗号プリミティブの単体は `packages/core/src/**/__tests__/*.test.ts`（Node pool）。DO をまたぐものは `*.integration.test.ts` で `vitest.config.do.ts`（`USER_DATA` / `IDENTITY_DIRECTORY` を `useSQLite: true` で bind 済み）。presentation の `sessionEpoch` 照合は `apps/web/app/presentation/__tests__/` の既存3本に並べる。

# 動作検証レポート — Issue #64: クレデンシャル基盤・ログイン到達性検査

**PR:** #78
**日付:** 2026-08-23
**検証サイクル:** 1周目（変更起因の FAIL なし）

観測ログは `api-results.md`（api 項目）と `browser-results.md`（browser 項目）にある。本ファイルは観測と期待結果を突き合わせた**判定**の記録。

## 結果サマリー

**全14件 PASS。** 変更起因の FAIL は0件。

| # | 項目 | 手段 | 判定 |
|---|---|---|---|
| 1 | 静的ゲートと自動テストの通過 | api | PASS |
| 2 | schema v1 のまま3表が増え、Identity Directory bucket が初期化される | browser | PASS |
| 3 | 新規登録が DO 経路で完走し、D1 の `users` が増えない | browser | PASS |
| 4 | パスワードログインが到達性検査を通って成立する | browser | PASS |
| 5 | 設定画面が email と credentials 配列を表示する | browser | PASS（期待を訂正） |
| 6 | レガシー UoW（D1）が削除されている | api | PASS |
| 7 | `runUnitOfWork` シームの本番呼び出し元が0件でなくなった | api | PASS |
| 8 | 前方互換点2件がスキーマに残っている | api | PASS |
| 9 | 新規の秘密が `.dev.vars.example` に帰属つきで宣言されている | api | PASS |
| 10 | spec 側の台帳と設計ドキュメントが更新されている | api | PASS |
| E1 | 未初期化の User Data DO へ到達したときに空 DO を作らない | browser | PASS |
| E2 | 登録済みメールでの再登録が予約の獲得で弾かれる | browser | PASS |
| E3 | ログアウト後に保護画面へ到達できない | browser | PASS |
| E4 | 実機で状態を作れない5件（自動テストへの委譲） | api | PASS |

## 主要な観測

### 項目1（AC-1 / 2 / 3 / 7 / 8 / 11）

`pnpm cf:types` / `typecheck` / `lint` / `format:check` / `test` / `test:integration` すべて **exit 0**。

- unit: **39 files / 1018 tests**、failed 0 / skipped 0
- integration: **16 files / 226 tests**、failed 0 / skipped 0
- project 内訳: `d1` 2 files / 11 tests、**`durable-objects` 14 files / 215 tests**（DO 系が0件でないことを数字で確認）
- `--reporter=verbose` で **55個の TC 番号**が `✓` として出現。`TC-loginWithPassword-012`〜`-017` と `TC-getCurrentUser-011` / `-012` を含む

### 項目2（AC-11）

初期化前は b0〜b15 の**16個すべて `{"schemaVersion":null}`**（診断はゲートを通らないので初期化しない）。サインアップ後に **`{"locator":"dir:g1:b1","schemaVersion":1}`** — **`2` ではない**。

### 項目3（AC-6 / AC-7）

登録が完走して `/` へ遷移、`/settings` に登録したメールアドレスが表示。**D1 `users` は登録前 `n=0` → 登録後 `n=0` で不変**（本命の観測）。DO 側の例外ログなし。

### 項目4（AC-4）

- 正しいメールアドレスでログイン成功
- 大文字混在でもログイン成功（canonical 化が効いている）
- **未登録メールと誤パスワードのエラー文言が完全に一致**: どちらも `メールアドレスまたはパスワードが正しくありません`
- server function への直 POST で**レスポンス本文がバイト単位で同一**（`kind="validation"` / `code="INVALID_CREDENTIALS"` / `message="Invalid email or password"`、HTTP 422）
- 応答時間: ブラウザ経由 736ms / 712ms、直 POST 54–69ms で両者に差なし

### 項目5（AC-5）— 期待を訂正して PASS

**手順2（email 表示）と手順4（SSO 解除操作0件）は期待どおり。** `/settings` は `アカウント / メールアドレス / manual-test-64@example.com / 認証方式 / メールアドレスとパスワード / ログアウト` を描画。

**当初 testing.md が見ることにしていた「パスワード変更フォームの表示」と「ゴミ箱保持日数 30 の表示」は、どちらも本 Issue のスコープに無い**ため、期待のほうを訂正した:

- **`changePassword`（クレデンシャル変更 saga）の本体は plan.md の「含まれないもの」に明記**されており（#12 に属する）、`grep -rl 'changePassword' packages/core/src apps/web/app` が**0件**。実装が存在しないので導線が出ないのは設計どおり
- ゴミ箱保持日数は `CurrentUserView.trashRetentionDays` として DTO まで通っているが、**描画する UI は別スライスが持つ**（`CurrentUserPanel` は アカウント / メールアドレス / 認証方式 のみ）

**AC-5 が要求するのは「認証情報側から1件だけ復号したメールアドレスを射影に載せて返す」ことで、それは手順2 で観測できている。** 変更起因の FAIL ではなく、計画時にスコープを踏まえきれずに書かれた過大な期待だったので、`testing.md` の項目5 を訂正した。

### 項目6〜10

- **項目6**: 3ファイルとも `No such file`。識別子の残骸 **0件**、`application/identity` の `userRepository` 参照 **0件**、`vitest.config.d1.ts` の include は `adapters/d1/**` のみ（`application/**` は外れている）
- **項目7**: `runUnitOfWork` の本番呼び出しが `userDataDurableObject.ts` に4件・`identityDirectoryDurableObject.ts` に5件（**0件でなくなった**）。`provider.run(` は `durableObjectBase.ts` の2箇所（シームの内側）だけ。`setAlarm` / `rearm(` の実呼び出しも `alarmSchedule.ts` / `durableObjectBase.ts` の外に無い
- **項目8**: `caller_token` が `account`（`TEXT`）と `credential_mappings`（`TEXT NOT NULL`）の両方に存在。コーディネーター予約行の5列が揃い **`reserved_until INTEGER NOT NULL`**。PII 3列は**すべて NOT NULL**。`account` に `version INTEGER NOT NULL` があり、**`credential_mappings` には OCC 用の `version` 列を足していない**（DDL コメントにも「No OCC `version` column.」）
- **項目9**: canonical 暗号鍵 `IDENTITY_MAIL_ENCRYPTION_KEY` のエントリが **owner = state Worker** で存在し、`wrangler secret put IDENTITY_MAIL_ENCRYPTION_KEY --config wrangler.state.staging.toml`（**state 側の config**）が手順に載っている。`DIRECTORY_ROUTING_SECRET` は実装済みを指す記述へ更新済み。「この表は秘密の全数ではない」の但し書きも残っている
- **項目10**: `ADP-identity-030`（locator 導出と bucket 選択）/ `-031`（canonical の封緘・開封、PII 3列）/ `-032`（keyring）/ `-033`（identity ゲートウェイ）/ `-034`（`sessionEpoch` 照合）/ `-035`〜`-041`（写像側の書き込み7操作）が新設され、`DOM-identity-054`〜`-056` も追加済み。migration ゲートの初期化分岐は `ADP-saga-gate-001`。`AccountStore` 5メソッドは DOM 038/039/040 と ADP 018/019/020/028/029 で対応。**`実装が決める` / `実装形は` の委譲表現は0件**。`spec/rotation/index.md` に「初期状態 — 単一世代」節と限界の記述あり

### エッジケース

- **E1**: cookie を保持したまま DO 状態だけを捨てて `/settings` を再読み込み → **`/login?redirect=%2F` へリダイレクト**、設定内容は1つも描画されず。診断は再読み込みの前後とも b0〜b15 すべて `null` で、**空 DO は生成されていない**（AC-8 の核）
- **E2**: 同じメールアドレスでの再登録が `このメールアドレスは登録済みです` で弾かれ、自動リンクは起きない。前後空白付きも server function 直 POST で **HTTP 409 / `EMAIL_ALREADY_REGISTERED`**。失敗後も元のアカウントでログインできる（敗北した予約が既存行を壊していない）
- **E3**: 戻る操作・URL 直打ちのどちらも `/login?redirect=...` へリダイレクト
- **E4**: 実機で状態を作れない5件（`credentialVersion` 不一致 / `changeState` 中間状態 / ロックアウト中 / 鍵ローテーション中の両世代並存 / `sessionEpoch` 前進後の失効）は、委譲先のテストが**実行されて緑**であることを確認。skip 0

## 観測が成立しなかった条件（代替手段で観測済み）

**メールアドレスの「前後に空白」をブラウザの入力欄から送る条件**（項目4 手順3 / E2 手順2）。入力欄が `type="email"` のため空白が落ち、ネイティブ setter 代入でも保持できなかった。**実フォームと同一の本文形式で `/_serverFn/...` へ直接 POST し**、ログイン成功（200）と重複拒否（409）を観測した。canonical 化の trim が効いていることの確認としては成立している。

## 記録のみ（判定に影響しない観測）

**未登録メールでのログイン試行だけで Identity Directory bucket が初期化される**（`b12` が `1` になった）。これは存在オラクルにはならない — **登録済みでも未登録でも同じく初期化される**ので、bucket の初期化状態から登録の有無は区別できない。bucket は16個の共有インフラであり、ユーザーごとの DO ではない。診断エントリ（`DIAGNOSTICS_ENABLED`）は `wrangler.toml` にだけ宣言されており、ステージング以降では有効にならない。

## 起票した Issue

なし。

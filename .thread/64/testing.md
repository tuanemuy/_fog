# 動作確認計画 — Issue #64: クレデンシャル基盤・ログイン到達性検査

**Issue:** #64
**作成日:** 2026-08-23

---

**自動テストで閉じる受け入れ基準は本計画の確認項目に個別展開しない。** AC-1（チェックリスト20行）/ AC-2（支持台帳行）/ AC-7（`operations` 行のライフサイクル）/ AC-8（migration ゲートの初期化分岐）の大半は、steps.md ステップ18〜20 が置く vitest-pool-workers の integration テストと unit テストで担保される。実機で観測しても同じ判定を二重に行うだけなので、**確認項目1（静的ゲートと `pnpm test` の通過）に集約する。** 実機で見るのは、テストプロセスの中では観測できないもの — 2 Worker 構成での実際の boot、request Worker → 2つの DO への往復、セッション cookie を伴うブラウザ経路、schema v1 の実バージョン、D1 経路が本当に使われなくなったこと — に限る。

**本計画で実機確認できない状態が5つある。** `credentialVersion` 不一致 / `changeState` 中間状態 / ロックアウト中 / 鍵ローテーション中の両世代並存 / `sessionEpoch` 前進後の失効の5つは、**それを作る操作の呼び出し元がいずれも本 Issue のスコープ外**（#12 / #74 / 退会 saga）であり、Durable Object の SQLite へ任意の SQL を発行する手段もこのリポジトリに存在しない（`wrangler d1 execute` は D1 のみ、operator エントリは `listQuarantinedEvents` / `requeueQuarantinedEvent` の2本だけ、シードスクリプトは無い）。**エッジケース4 でその全数と委譲先を明記する。**

---

## 確認環境

このIssueの変更を確認するために必要な手順のみ記載（プロジェクト全体のセットアップは省略）。

**コマンドはすべてリポジトリルート（`/Users/hikaru/github.com/tuanemuy/fog`）で実行する。**

### 前提の投入

**秘密**（`apps/web/.dev.vars`）。`apps/web/.dev.vars.example` の4件をコピーして値を入れる。

```bash
openssl rand -base64 48   # SESSION_SECRET / DIRECTORY_ROUTING_SECRET / PROVIDER_IDEMPOTENCY_KEY の各値
```

- `SESSION_SECRET` — 32文字以上。空だと Worker が全リクエストを拒否する
- `DIRECTORY_ROUTING_SECRET` — **本 Issue で初めて読み手が付く**（canonical → 全長 HMAC、bucket 選択）。#51 は帰属を宣言しただけだった
- `MAIL_PROVIDER_API_KEY` — 本 Issue では読まれないので空のままでよい
- `PROVIDER_IDEMPOTENCY_KEY` — 本 Issue では読まれないが、state Worker の起動時設定チェックに掛かる場合があるので値を入れておく
- **canonical の AES-256-GCM 暗号鍵** — steps.md ステップ3 が `.dev.vars.example` へ追記する新規の鍵（state Worker 所有）。`.dev.vars.example` の現行版には無く、`#67` が足す前提で書かれているので、**実装後に増えた分を `.dev.vars` へ写す**（確認項目9 で名前を確認する）

**D1 マイグレーション**（既存のローカル D1 が未適用の場合のみ）。

```bash
pnpm db:migrate          # = db:migrate:cf（wrangler d1 migrations apply tanstack-start-template-d1 --local）
```

本 Issue は identity ユースケースの D1 依存を落とすが、**D1 binding そのものは `wrangler.toml` に残る**（steps.md ステップ15 の対象ファイルに wrangler 設定は含まれない）ので、このコマンドは引き続き有効である。

**Durable Object のスキーマ適用に専用コマンドは無い。** DO 側は各 DO の `alarm()` / RPC 入口の migration ゲートが v1 スキーマを適用する。本 Issue は `targetVersion` を上げず v1 の DDL を拡張するので、**既に v1 で初期化済みのローカル DO は新表を持たない。** 確認の前に必ずローカル DO 状態を捨てる。

```bash
rm -rf apps/web/.wrangler/state          # ローカルの DO ストレージ（と miniflare の永続状態）を破棄する
```

これがローカル DO のリセット手段である（専用の npm script は存在しない）。

**シードは不要**（このリポジトリにシードスクリプトは存在しない）。確認用のアカウントは確認項目3 のサインアップ画面から作る。

### 検証環境の起動

```bash
pnpm dev                 # = dev:cf（vite dev + workerd）→ http://localhost:3000
```

ビルド出力側で確認する場合:

```bash
pnpm build               # = build:cf
pnpm preview             # vite preview（起動ログに出る URL。vite 既定の 4173）
```

**`pnpm start`（`wrangler dev`）は使わない。** README「Development commands」（L107）のとおり、`wrangler` が TanStack Start の仮想モジュール（`#tanstack-start-entry` / `#tanstack-router-entry` / `tanstack-start-manifest:v`）を解決できず**現状 boot しない**。原因は2 Worker 構成ではなく `wrangler dev` を source entry に対して走らせることにあり、本 Issue のスコープ外である。

**診断エントリ**（`pnpm dev` / `pnpm preview` でのみ有効。`DIAGNOSTICS_ENABLED=true` は `wrangler.toml` にだけ宣言されている）:

```
GET /__diagnostics/schema-version?locator=dir:g1:b0
```

`locator` は **Identity Directory bucket の形式（`dir:g{世代}:b{番号}`）しか受け付けない** — `userId` 形式は 400 で拒否される（`schemaVersion` がアカウントの存在オラクルになるため）。省略時の既定は `dir:g1:b0`。**User Data DO の `schema_version` を診断から読む経路は存在しない。**

### デプロイ方法

**なし。** 本 Issue の確認はローカルで閉じる。ステージング／本番への反映は #38 が runbook を書くまで `.thread/51/testing.md`「デプロイ方法」の手順に従う（本 Issue はその手順に新しいコマンドを足さない — 追加されるのは canonical 暗号鍵の `wrangler secret put` 1本だけで、それも確認項目9 で `.dev.vars.example` の記載として確認する）。

---

## 確認項目

### 1. 静的ゲートと自動テストの通過

- **対応する受け入れ基準:** AC-1 / AC-2 / AC-3 / AC-7 / AC-8 / AC-11（および AC-4 / AC-5 の TC 行）
- **検証手段:** api
- **目的:** 型・lint・format・テストの4つが実装後の全ファイルで通ること、TC-loginWithPassword-012〜017 と TC-getCurrentUser-011 が実際に走って緑であること、補完分（暗号プリミティブ・`record` の単調非減少・`AccountStore` 5メソッド・4 phase の同一トランザクション性・migration ゲート・schema v1）のテストが実行されていることを確認する
- **手順:**
  1. 型生成を先に走らせる（生成物が古いと DO 側の env が型無しになる）

     ```bash
     pnpm cf:types
     ```
  2. 4つのゲートを順に流す

     ```bash
     pnpm typecheck
     pnpm lint
     pnpm format:check
     pnpm test
     ```
  3. integration の内訳を見る

     ```bash
     pnpm test:integration
     ```
- **期待結果:** 手順2 の4コマンドがすべて **exit 0**。`pnpm test` の出力に `TC-loginWithPassword-012` 〜 `-017` と `TC-getCurrentUser-011` を含むテスト名が現れ、failed 0。手順3 で DO 系 project（`durable-objects`）にテストが載っており、実行件数が0でない
- **確認ポイント:** `pnpm lint:fix` / `pnpm format` で通したあと、**書き込みなしの `pnpm lint` / `pnpm format:check` で改めて exit 0 を取る**。`pnpm typecheck` は `tsgo` + `pnpm -r typecheck` の2段なので出力を最後まで見る。**DO 系テストが skip だけで緑になっていないこと。** `vitest.config.d1.ts` の include から `application/**` を外した結果、identity の統合テストがどの project からも拾われず**実行件数が減ったまま緑**になる形が最も見落としやすい — ステップ15 の前後でテスト件数を比べる

### 2. schema v1 のまま3表が増え、Identity Directory bucket が初期化される

- **対応する受け入れ基準:** AC-11
- **検証手段:** api
- **目的:** `targetVersion` を上げずに DDL を拡張した結果、実機の DO が **`schema_version = 1`** のまま新表を持つことを確認する。型でも lint でも守れない基準なので実機でも1度見る
- **手順:**
  1. ローカル DO 状態を捨てて起動する

     ```bash
     rm -rf apps/web/.wrangler/state
     pnpm dev
     ```
  2. 初期化前の診断を叩く

     ```bash
     curl -s 'http://localhost:3000/__diagnostics/schema-version?locator=dir:g1:b0'
     ```
  3. ブラウザで `http://localhost:3000/signup` からアカウントを1つ作る（確認項目3 と同じ操作でよい）
  4. 同じ bucket の診断をもう一度叩く

     ```bash
     curl -s 'http://localhost:3000/__diagnostics/schema-version?locator=dir:g1:b0'
     ```
  5. 実装側のバージョン宣言を確認する

     ```bash
     grep -n 'targetVersion' packages/core/src/adapters/cloudflare/schema/userData.ts packages/core/src/adapters/cloudflare/schema/identityDirectory.ts
     grep -n 'credential_mappings\|credential_locators\|account' packages/core/src/adapters/cloudflare/schema/userData.ts packages/core/src/adapters/cloudflare/schema/identityDirectory.ts
     ```
- **期待結果:**
  - 手順2: `{"locator":"dir:g1:b0","schemaVersion":null}`（診断はゲートを通らないので初期化しない）
  - 手順4: **`schemaVersion` が `1`**（サインアップの予約 RPC がゲートを通って初期化した）。**`2` ではない**
  - 手順5: 両ファイルの `targetVersion` が **1**。`account` / `credential_locators` が User Data 側、`credential_mappings` が Identity Directory 側の DDL に現れ、テーブル列挙（`USER_DATA_TABLES` 等）にも入っている
- **確認ポイント:** 手順3 のサインアップが**確認項目3 より前に走る唯一の理由がこの初期化の観測**である。手順2 を飛ばすと「診断が初期化していない」ことの証拠が取れない。`schemaVersion` が 2 になっていたら AC-11 違反で、fail-closed ゲートの期待最大バージョンが #10 側とズレる。**サインアップに使ったメールアドレスによっては `dir:g1:b0` 以外の bucket が選ばれる**（bucket は canonical の HMAC で決まる）ので、手順4 が `null` のままなら `b1` / `b2` … と番号を変えて叩き、**どれか1つが 1 を返せば合格**とする

### 3. 新規登録が DO 経路で完走し、D1 の `users` が増えない

- **対応する受け入れ基準:** AC-6 / AC-7
- **検証手段:** browser
- **目的:** `registerWithPassword` の4 phase（予約獲得 → `initialize-account` → 予約確定 → 逆引き記録）が実機で通ること、そして**データが D1 ではなく Durable Object に載ったこと**を確認する
- **手順:**
  1. 登録前の D1 の行数を数える

     ```bash
     SQL_FILE="$(mktemp -t check_users).sql"
     printf "SELECT count(*) AS n FROM users;\n" > "$SQL_FILE"
     pnpm db:execute:local "$SQL_FILE"
     ```

     （`$SQL_FILE` は手順5 でも同じシェルから再利用する。固定パスを使うと並行セッションで踏み合う）
  2. `pnpm dev` を起動し、ブラウザで `http://localhost:3000/signup` を開く
  3. 未使用のメールアドレスと8文字以上のパスワードで登録する
  4. 登録後に遷移した画面（設定画面 `/settings` へ導線がある場合はそこ）を開き、登録したメールアドレスが表示されることを見る
  5. 手順1 と同じコマンドをもう一度実行する
- **期待結果:**
  - 手順3 でエラーにならず、セッションが張られてログイン済みの画面へ遷移する
  - 手順4 で**登録したメールアドレスがそのまま表示される**（原本は認証情報側にしか無いので、これが復号経路が通った証拠でもある）
  - 手順5 の `count(*)` が**手順1 と同じ**（D1 の `users` に1行も増えていない）
  - ターミナルに DO 側の例外ログが出ない
- **確認ポイント:** **手順5 が本命である。** 手順3・4 だけなら旧 D1 経路でも同じ見た目になるので、「画面が動いた」ことを DO 化の証拠にしない。手順4 でメールが空欄／プレースホルダになる場合は復号経路が繋がっていない（AC-5 の未達で、確認項目5 と同じ症状）。**登録直後に `credential_locators` の記録（phase 4）まで済んでいないと次の確認項目4 のログインが通らない**ので、ここで失敗したら4 へ進まない

### 4. パスワードログインが到達性検査を通って成立する

- **対応する受け入れ基準:** AC-4
- **検証手段:** browser
- **目的:** `findByEmail` → `PasswordHasher.verify` → 到達性検査（`credentialId` の行の存在 + `credentialVersion` の一致）の全段が実機で通り、ログインが成立することを確認する
- **手順:**
  1. 確認項目3 で作ったアカウントでログアウトする
  2. `http://localhost:3000/login` を開き、**登録したメールアドレスをそのまま**入力してログインする
  3. ログアウトし、今度は**大文字混在・前後に空白を付けた同じメールアドレス**でログインする
  4. ログアウトし、**登録していないメールアドレス**でログインを試す
  5. ログアウトし、正しいメールアドレスと**誤ったパスワード**でログインを試す
- **期待結果:**
  - 手順2・手順3 がどちらもログイン成功（canonical 化した一致で通る）
  - 手順4・手順5 がどちらも**同一のエラー表示**になり、どちらが原因かを区別できない
  - 手順4 と手順5 の応答時間に体感できる差が無い（未登録側もダミー材料で同じ計算量を通す）
- **確認ポイント:** **手順2 が通ることが到達性検査の正常系の証拠である** — `credential_locators` に行が無ければ照合が成功しても弾かれる仕様なので、ログインできた時点で phase 4 の記録と版の一致が確認できている。手順3 は canonical 化が認証情報側の HMAC 導出（request Worker）で正しく効いていることを見る（正規化を忘れると別の bucket・別の HMAC になり未登録扱いになる）。**手順4 と5 のエラー文言が1文字でも違えば AC-4 は未達**（登録有無の推測材料になる）

### 5. 設定画面が email と credentials 配列を表示する

- **対応する受け入れ基準:** AC-5
- **検証手段:** browser
- **目的:** `getCurrentUser` が User Data DO（設定 + 逆引き）と Identity Directory DO（email の1件復号）の2つを叩いて射影を組み立て、UI がそれを `credentials` 配列として扱えることを確認する
- **手順:**
  1. 確認項目3 のアカウントでログインし、`http://localhost:3000/settings` を開く
  2. 表示されているメールアドレスを確認する
  3. **認証方式の行に「メールアドレスとパスワード」が表示されている**ことを確認する
  4. **SSO 連携の解除操作が1つも表示されていない**ことを確認する
- **期待結果:**
  - 手順2: 登録したメールアドレスが表示される
  - 手順3: `kind: "email"` かつ `usableForLogin: true` の要素があるので、その要素のラベルが認証方式として出る
  - 手順4: このアカウントは `kind: "sso"` の要素を持たないので解除操作は0件
- **確認ポイント:** **手順3 の判定根拠は `kind` ではなく `usableForLogin`** である。`kind: "email"` があるだけで出す実装になっていると、SSO 専用アカウント（#12）で誤って出る — 本 Issue では SSO アカウントを作れないので、この判定は**コードを読んで確かめる**（`usableForLogin` を参照しているか）。手順2 でメールが表示されない／別の値になる場合、復号鍵の取り違え（`DIRECTORY_ROUTING_SECRET` を暗号鍵として使っている等）を疑う
- **この項目が見ないもの（計画時の誤り。Phase 4 の観測で訂正した）:** 当初この項目は「パスワード変更フォームの表示」と「ゴミ箱保持日数 30 の表示」も見ることにしていたが、どちらも本 Issue のスコープに無い。**`changePassword`（クレデンシャル変更 saga）の本体は plan.md の「含まれないもの」に挙がっており（#12 に属する）、実装はリポジトリに1件も存在しない。** ゴミ箱保持日数は `CurrentUserView` に載っているが、描画する UI は別スライスが持つ。AC-5 が要求するのは「認証情報側から**1件だけ**復号したメールアドレスを射影に載せて返す」ことであり、それは手順2 で観測できる

### 6. レガシー UoW（D1）が削除されている

- **対応する受け入れ基準:** AC-6
- **検証手段:** api
- **目的:** `LegacyUnitOfWorkProvider` / `LegacyUnitOfWorkContext` / `D1UnitOfWorkProvider` / `D1UserRepository` と、その import 元5箇所が1つも残っていないことを確認する
- **手順:**
  1. ファイルが消えていること

     ```bash
     ls packages/core/src/application/execution/legacyUnitOfWork.ts \
        packages/core/src/adapters/d1/unitOfWork.ts \
        packages/core/src/adapters/d1/repositories/userRepository.ts 2>&1
     ```
  2. 識別子の残骸を数える

     ```bash
     grep -rn 'LegacyUnitOfWork\|D1UnitOfWorkProvider\|D1UserRepository\|legacyUnitOfWork' \
       packages apps infra --include='*.ts'
     ```
  3. identity ユースケースが `userRepository` を触っていないこと

     ```bash
     grep -rn 'userRepository' packages/core/src/application/identity --include='*.ts'
     ```
  4. D1 pool の include から application 配下が外れていること

     ```bash
     grep -n 'include' vitest.config.d1.ts
     ```
- **期待結果:**
  - 手順1: 3ファイルすべてが **No such file** で返る
  - 手順2: **0件**
  - 手順3: **0件**
  - 手順4: include に `packages/core/src/application/**/*.integration.test.ts` が**残っていない**
- **確認ポイント:** 手順2 が0件でも手順1 のファイルが残っていたら、削除漏れのデッドコードである（`@repo/core` は barrel を持たず `"./*"` の flat export なので、import されていなくてもファイルは公開面に残る）。手順4 を飛ばすと、消えたはずの identity 統合テストが**どの project からも拾われないまま緑**になる（確認項目1 の確認ポイントと同じ穴）

### 7. `runUnitOfWork` シームの本番呼び出し元が0件でなくなった

- **対応する受け入れ基準:** AC-10
- **検証手段:** api
- **目的:** ユースケース RPC が DO 共通基底のシームを通っており、`provider.run` を自前で呼んで Alarm を張り直す経路が新設されていないことを確認する
- **手順:**
  1. シームの呼び出し元を列挙する

     ```bash
     grep -rn 'runUnitOfWork' packages/core/src/adapters/cloudflare --include='*.ts'
     ```
  2. シームを迂回する経路が無いこと

     ```bash
     grep -rn '\.run(' packages/core/src/adapters/cloudflare --include='*.ts' | grep -v '__tests__'
     grep -rn 'setAlarm\|rearm(' packages/core/src/adapters/cloudflare --include='*.ts' | grep -v '__tests__'
     ```
- **期待結果:**
  - 手順1: `__tests__` 以外のファイル（`userDataDurableObject.ts` / `identityDirectoryDurableObject.ts`）に**1件以上**現れる
  - 手順2: `provider.run(` の直接呼び出しが `durableObjectBase.ts` の `runUnitOfWork` の中**以外**に無い。`setAlarm` / `rearm(` の呼び出しも `durableObjectBase.ts` / `alarmSchedule.ts` の外に無い
- **確認ポイント:** #51 の時点でこのシームは**本番呼び出し元が0件**だった。1件も増えていなければ AC-10 は未達で、後続スライスが別経路を作る余地が残る。逆に手順2 で DO クラス側に `setAlarm` が現れたら、「実行可能な行を増やした主体は例外なく4本の min の合成で張り直す」規約が経路ごとに割れている

### 8. 前方互換点2件がスキーマに残っている

- **対応する受け入れ基準:** AC-12
- **検証手段:** api
- **目的:** `account.caller_token` と `credential_mappings` のコーディネーター予約行の列群が DDL に存在することを確認する。本 Issue には書き手も読み手も無い列があり、落としても実行時には気づけない
- **手順:**

  ```bash
  grep -n 'caller_token' packages/core/src/adapters/cloudflare/schema/userData.ts packages/core/src/adapters/cloudflare/schema/identityDirectory.ts
  grep -nE 'locators|candidate_user_id|reserved_until|saga_committed|coordinator_locator' \
    packages/core/src/adapters/cloudflare/schema/identityDirectory.ts
  grep -nE 'encrypted_canonical|encryption_generation|encryption_nonce' \
    packages/core/src/adapters/cloudflare/schema/identityDirectory.ts
  grep -n 'version' packages/core/src/adapters/cloudflare/schema/userData.ts
  ```
- **期待結果:**
  - `caller_token` が **`account`（User Data）と `credential_mappings`（Identity Directory）の両方**に現れる
  - コーディネーター予約行の5列（`locators` / `candidate_user_id` / `reserved_until` / `saga_committed` / `coordinator_locator`）がすべて現れ、**`reserved_until` は NOT NULL**
  - PII 3列がすべて現れ、**3列とも NOT NULL**
  - `account` に `version` 列がある（書き手は無いが列は残す）
- **確認ポイント:** `credential_mappings` に `version` 列を**足していない**ことも同時に見る（足すと CAS と OCC のどちらが権威かが二重になる）。`reserved_until` が nullable だと「残件はあるが `min(...)` が NULL」という状態が作れてしまう

### 9. 新規の秘密が `.dev.vars.example` に帰属つきで宣言されている

- **対応する受け入れ基準:** AC-3
- **検証手段:** api
- **目的:** canonical の AES-256-GCM 暗号鍵が**どの Worker のものか**を宣言つきで足し、`DIRECTORY_ROUTING_SECRET` の「読み手は #12 / #64 が実装する」という但し書きが実装済みの記述へ更新されていることを確認する
- **手順:**

  ```bash
  cat apps/web/.dev.vars.example
  grep -n 'state Worker\|request Worker\|wrangler secret put' apps/web/.dev.vars.example
  ```
- **期待結果:**
  - canonical 暗号鍵のエントリが増えており、**owner が state Worker** と書かれている（原本の暗号化・復号は DO の中に閉じるため。adr.md ADR-001）
  - その鍵の `wrangler secret put ... --config wrangler.state.staging.toml` の手順コメントがある（**`wrangler.staging.toml` ではない**）
  - `DIRECTORY_ROUTING_SECRET` の「読み手は #12 / #64 で実装される」という記述が、実装済みを指す記述へ更新されている
  - 「この表は秘密の全数ではない」の但し書きが残っている（残る未宣言はリセットトークン導出鍵 = #12）
- **確認ポイント:** 暗号鍵の owner を request Worker にしていないか。**ローカルでは `.dev.vars` が両 Worker へ渡るので取り違えても動いてしまい、ステージング以降で初めて壊れる**（`.dev.vars.example` 自身がこの落とし穴を明記している）

### 10. spec 側の台帳と設計ドキュメントが更新されている

- **対応する受け入れ基準:** AC-13
- **検証手段:** api
- **目的:** 台帳行が無かった要素に行が新設され、`AccountStore` / `CredentialLocatorStore` の DOM 行と ADP 行の不整合が解消されていることを確認する
- **手順:**
  1. 新設された台帳行を探す

     ```bash
     grep -nE 'HMAC|bucket|暗号|AES|sessionEpoch|セッション世代|初期化分岐' spec/inventory/adapter.md | head -30
     grep -nE 'HMAC|bucket|暗号|sessionEpoch' spec/inventory/domain.md spec/inventory/test.md | head -20
     ```
  2. `AccountStore` の5メソッドが DOM / ADP 両方に落ちていること

     ```bash
     grep -n 'DOM-identity-03[89]\|DOM-identity-040\|ADP-identity-01[89]\|ADP-identity-020\|ADP-identity-02[89]' spec/inventory/domain.md spec/inventory/adapter.md
     ```
  3. 委譲されていた記述が更新されていること

     ```bash
     grep -n '実装が決める\|実装形は' spec/domains/identity.md
     grep -n '#64\|最小形\|単一世代' spec/rotation/index.md | head
     ```
  4. 更新差分を通しで読む

     ```bash
     git diff main...HEAD -- spec/
     ```
- **期待結果:**
  - 手順1: HMAC 導出 / bucket 選択 / canonical 暗号化 / `sessionEpoch` 照合 / migration ゲートの初期化分岐に対応する行が `spec/inventory/adapter.md` に**新設されている**（対応する TC 行が `spec/inventory/test.md` にもある）
  - 手順2: `AccountStore` の5メソッドが DOM 側（036〜040 の範囲）と ADP 側（018 / 019 / 020 / 028 / 029）で対応している
  - 手順3: `spec/domains/identity.md` L435 の「実装形は … 実装が決める」が、本 Issue が決めた形への参照に置き換わっている。`spec/rotation/index.md` に active 1世代のみの最小形が先行実装された旨とその限界の注記がある
  - 手順4: 実装と食い違う記述が残っていない
- **確認ポイント:** **台帳に行を足さないまま実装だけ進めると、#47 が解消しようとした穴（台帳要素がどの実装 Issue のチェックリストにも属さない）を新しく作る。** 手順4 は目視だが、adr.md の5つの判断が spec 側と矛盾していないかをここで一度突き合わせる（特に ADR-002 の限界が `spec/rotation/index.md` の断定と衝突していないか）

---

## エッジケース・異常系

### 1. 未初期化の User Data DO へ到達したときに空 DO を作らない

- **検証手段:** browser
- **目的:** migration ゲートの初期化分岐が `initialize-account` に限定され、他のエントリが未初期化の DO へ**1行も書かずに** fail closed で戻ることを実機で確認する（AC-8）。空 DO は `credential_mappings` に行を持たないので発見も回収もできない
- **手順:**
  1. 確認項目3 のアカウントでログインした状態のブラウザタブを残したまま、`pnpm dev` を止める
  2. ローカル DO 状態だけを捨てる

     ```bash
     rm -rf apps/web/.wrangler/state
     ```
  3. `pnpm dev` を再起動する（**ブラウザの cookie は消さない** — 署名は有効なままで、指す先の User Data DO だけが存在しない状態になる）
  4. 残しておいたタブで `/settings` を再読み込みする
  5. 診断エントリで Identity Directory bucket を確認する

     ```bash
     curl -s 'http://localhost:3000/__diagnostics/schema-version?locator=dir:g1:b0'
     ```
- **期待結果:**
  - 手順4 が**エラーとして扱われる**（`SystemError` 相当。500 か、presentation 層のエラー表示）。**空の設定画面が「保持日数30・クレデンシャル0件」で描画されない**
  - 手順5 が `schemaVersion: null`（診断はゲートを通らないので初期化しない）
  - 手順4 の後にもう一度手順5 を叩いても `null` のまま（`/settings` の失敗が DO を実体化していない）
- **確認ポイント:** **手順4 が正常描画されたら AC-8 違反である** — その経路が空 DO を作っており、以後そのユーザーはログイン手段を持たないまま発見不能になる。逆に手順4 が `/login` へのリダイレクトになった場合は、`sessionEpoch` 照合（AC-9）が未初期化を「失効」と誤読している可能性があるので、adr.md ADR-004 の限界（未初期化は失効ではなくシステムエラー）と突き合わせる

### 2. 登録済みメールでの再登録が予約の獲得で弾かれる

- **検証手段:** browser
- **目的:** メール一意性の権威が Identity Directory 側の予約獲得にあり、**事前チェックではなく予約の獲得で判定される**ことを確認する（AC-6）
- **手順:**
  1. 確認項目3 で作ったアカウントと**同じメールアドレス**で `/signup` から登録を試す
  2. 大文字混在・前後空白を付けた同じメールアドレスでも試す
  3. 失敗後に、同じメールアドレスで `/login` からログインできることを確認する
- **期待結果:**
  - 手順1・手順2 とも `EMAIL_ALREADY_REGISTERED` 相当の明示エラーになる（**自動リンクは起きない**）
  - 手順3 でログインできる（失敗した登録試行が既存の予約行や逆引きを壊していない）
- **確認ポイント:** 手順2 が通ってしまう場合、canonical 化が予約の獲得より後に効いている（同じメールで2つの `credentialId` が取れる）。手順3 が失敗する場合、敗北した予約が既存行を上書きしているか、`cancelReservation` が `credential_id` の一致を条件に含めずに他の行を消している

### 3. ログアウト後に保護画面へ到達できない

- **検証手段:** browser
- **目的:** セッション破棄が効き、`requireUserId()` のガードが保護画面を閉じることを確認する（AC-9 の前提部分。**`sessionEpoch` の前進を伴わない側**）
- **手順:**
  1. ログイン状態で `/settings` が開けることを確認する
  2. ログアウトする
  3. ブラウザの戻る操作、および URL 直打ちで `/settings` を開く
- **期待結果:** 手順3 が `/login` へリダイレクトされ、設定内容が1つも描画されない
- **確認ポイント:** **`logout` は `sessionEpoch` を進めない**（進める操作4つに含まれない）ので、ここで確認しているのは cookie の破棄だけである。`sessionEpoch` を進めた場合の失効はエッジケース4 のとおり実機で作れない

### 4. 実機で状態を作る手段が無い5件（自動テストへの委譲）

- **検証手段:** api（自動テストの実行結果で代替する）
- **目的:** 本計画で**実機の状態として作れない**ものを全数で明示し、どのテストが代わりに担保しているかを固定する
- **手順:**

  ```bash
  pnpm test:integration
  ```

  出力に次のテスト名が現れ、いずれも緑であることを確認する。
- **作れない状態と、その理由・委譲先:**

  | 状態 | 実機で作れない理由 | 委譲先 |
  |---|---|---|
  | `credentialVersion` 不一致（TC-loginWithPassword-013） | 版を進めるのは `advanceCredentialVersion` で、呼び出し元はクレデンシャル変更 saga（#12）だけ。本 Issue に UI 経路が無い | steps.md ステップ18 の integration テスト（DO へ直接 seed する） |
  | `changeState` 中間状態（TC-loginWithPassword-014） | `beginCredentialChange` の呼び出し元が #12。本 Issue では `'pending'` / `'advanced'` を書く経路が存在しない | 同上 |
  | ロックアウト中（TC-loginWithPassword-015） | `next_attempt_allowed_at` の閾値・天井・減衰の**具体値は運用側が決める**とされており（`spec/domains/identity.md` L414）、実装値を知らずに実機で到達させられない。時間減衰があるため待ち時間も確定しない | 同上（テスト内で時刻を制御して到達させる） |
  | 鍵ローテーション中の両世代並存（TC-loginWithPassword-017） | active 1世代のみの最小形しか実装しない（adr.md ADR-002）。2世代目の keyring も移送 RPC も存在しない | 同上（`credential_locators` に2世代ぶんの行を手で置く） |
  | `sessionEpoch` 前進後の失効（AC-9） | 進める操作4つ（パスワード変更・リセット完了・SSO 解除・退会）の**呼び出し元がすべて本 Issue のスコープ外**。`advanceSessionEpoch` / `beginDeletion` はどちらも呼び出し元0件 | steps.md ステップ20 の `apps/web/app/presentation/__tests__/currentUser.test.ts`（前進後に旧トークンが `null` になること・理由が区別できないこと） |

- **期待結果:** 上記5件に対応するテストが `pnpm test:integration` / `pnpm test:unit` の出力に現れ、**skip ではなく実行されて緑**であること
- **確認ポイント:** **Durable Object の SQLite へ任意の SQL を発行する手段はこのリポジトリに存在しない** — `wrangler d1 execute` は D1 専用、DO の operator エントリは `listQuarantinedEvents` / `requeueQuarantinedEvent` の2本だけ、シードスクリプトも無い。したがってこの5件を実機で確認したくなった場合、**確認のためだけに DO へ書き込む経路を新設してはならない**（`spec/database/index.md` の「表に書き込み口が無いものはアダプター所有で、どの usecase も触れない」規則を確認手段が破ることになる）。必要なら別 Issue で operator 経路として設計する

---

## 既存機能への影響確認

- **サインアップ / ログイン / ログアウト / 設定表示の4経路** — 本 Issue はこの4経路の**永続化先を D1 から Durable Object へ丸ごと移す**（steps.md ステップ12〜15）。確認項目3〜5 とエッジケース2・3 でこの4経路を実際に1往復させる。既存の D1 上のローカルアカウントは**移行されない**ので、確認は新規登録から始める（`users` テーブルは残るが読まれなくなる）。
- **`getCurrentUser` の出力 DTO 変更に伴う設定画面** — `CurrentUserView` が `authMethod` から `credentials` 配列へ変わる（steps.md ステップ17）。確認項目5 の手順3〜4 で、パスワード変更導線の表示判定と SSO 解除操作の非表示を見る。**`kind` ではなく `usableForLogin` で判定していること**はコード読みで確認する（本 Issue では SSO アカウントを作れないため実機で分岐を踏めない）。
- **セッション検証の経路** — `SessionCodec` の payload が `{ uid, exp }` から `{ uid, exp, epoch }` へ変わり、`getCurrentUserId()` に DO 読みが1本増える（steps.md ステップ16）。**既存の cookie は `epoch` を持たない**ので、実装後の初回アクセスで既存セッションがどう扱われるか（無効化されるか、`epoch` 欠落を 0 とみなすか）を確認項目3 の手順2 の前に一度踏む — 実装が決めた側の挙動が、エッジケース1 の「未初期化は失効ではなくシステムエラー」と矛盾しないことを見る。
- **診断エントリ `/__diagnostics/schema-version`** — #51 が恒久経路として置いたもので、本 Issue では**触らない**。確認項目2 とエッジケース1 でこれを判定材料に使うので、応答形式（`{locator, schemaVersion}`）と `userId` 形式 locator の 400 拒否が変わっていないことを確認する。
- **`pnpm test:integration` の project 構成** — `vitest.config.d1.ts` の include から `application/**` を外す（steps.md ステップ15）。**D1 系 project に残るのは `adapters/d1/**` のテストだけ**になるので、そこが空になって project ごと無意味化していないかを確認項目1 の手順3 で見る。
- **ローカル DO 状態の破棄が必須になったこと** — v1 の DDL を拡張するので、既存のローカル `.wrangler/state` を持ったまま起動すると新表の無い DO に当たる。**この破棄手順は README にも `docs/` にも書かれていない**（本計画の「確認環境」だけが持つ）。#38 の runbook へ引き継ぐべき事項として記録する。

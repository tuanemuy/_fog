# 動作確認計画 — Issue #51: [実装] DOローカルOutbox + Alarm relay + Queue配送を実装する

**Issue:** #51
**作成日:** 2026-08-22

---

**自動テストで閉じる受け入れ基準は本計画の確認項目に載せない。** AC-2 / AC-3 / AC-4 / AC-5 / AC-6 / AC-7 / AC-8 / AC-9 / AC-10 / AC-11 / AC-12 / AC-13 / AC-14 / AC-17 / AC-21 / AC-22 / AC-23 は TC-outboxDelivery-001〜028（vitest-pool-workers の integration）と機構 unit テスト（`sqlite_master` 照合・`jobs.kind` roster の全数一致・tuning バリデーション・4本 min の合成・`owner_token`・`payload_digest` 正規化・fail-closed の固定間隔・`ctx.id.name === undefined` 分岐・`script_name` と state config `name` の静的突き合わせ）で担保され、実機で観測しても同じ判定を二重に行うだけになるため、**確認項目1（`pnpm test` の通過）に集約する**。実機で見るのは、テストプロセスの中では観測できないもの — 2 Worker 構成の boot、cross-worker の DO binding 解決、dev / preview / `wrangler dev` の配線、config とスクリプトの同期、型生成、静的ゲートの通過 — に限る。AC-17 のうち **config 側の宣言値（`max_retries` / `dead_letter_queue`）が `deliveryTuning` と一致すること**だけは wrangler config の実ファイル検査なので確認項目3 が受ける。

---

## 確認環境

このIssueの変更を確認するために必要な手順のみ記載（プロジェクト全体のセットアップは省略）。

**コマンドはすべてリポジトリルート（`/Users/hikaru/github.com/tuanemuy/fog`）で実行する。**

**記載したコマンドの現行 / 実装後の別:**

| コマンド | 現行 `package.json` | 実装後（steps.md ステップ12） |
|---|---|---|
| `pnpm dev` / `pnpm build` / `pnpm preview` | 実在 | 実在（挙動が変わる — `vite.config.cloudflare.ts` の `auxiliaryWorkers` で state Worker が同じ miniflare に載る） |
| `pnpm start`（= `start:cf`） | 実在（`wrangler dev` 単一 config） | **`wrangler dev -c wrangler.toml -c wrangler.state.toml` に書き替わる** |
| `pnpm cf:types` / `postinstall` / `predev:cf` | 実在（`wrangler types` 1本） | **2本走る**（request 用 + `--config wrangler.state.toml --env-interface StateEnv` で `worker-configuration.state.d.ts`） |
| `pnpm cf:render:staging` / `:production` | 実在（1ステージ1ファイル） | **1ステージ2ファイル**（request / state）をレンダリング |
| `pnpm deploy:staging` / `pnpm deploy:production` | 実在（request 相当） | 実在（request 側） |
| **`pnpm deploy:staging:state` / `pnpm deploy:production:state`** | **無い** | **新設** |
| `pnpm deploy:*:all` / `:all:dry` | 実在（4 Worker を連結） | **request + state の2本を繋ぐ形へ書き替え** |
| `pnpm deploy:*:{relay,consumer,pruner,dlq}` とその `:dry`（16本） | 実在 | **削除される** |
| `pnpm typecheck` / `pnpm lint` / `pnpm format:check` / `pnpm test` / `pnpm test:unit` / `pnpm test:integration` | 実在 | 実在 |
| `pnpm db:migrate`（= `db:apply:local`）/ `pnpm db:apply:staging` / `:production` / `pnpm db:execute:local` | 実在 | 実在（D1 レガシー経路は継続。**`0001_drop_d1_outbox.sql` の適用にこれを使う**） |

### 検証環境の起動

**マイグレーション（必要）** — D1 は本 Issue でもレガシー経路として残り、`0001_drop_d1_outbox.sql`（`outbox_events` / `processed_events` の DROP）が増える。ローカル D1 が既にある場合はこれを適用しないと旧テーブルが残る。

```bash
pnpm db:migrate          # = db:apply:local（wrangler d1 migrations apply --local）
```

**シードは不要**（このリポジトリにシードスクリプトは存在しない）。DO 側は migration ゲートが起動時に v1 スキーマを適用するので、別途の適用コマンドは無い（Identity Directory は無条件初期化、User Data DO は `initialize-account`（#64）が来るまで未初期化のまま = 仕様どおり）。

**dev サーバー（配線の確認用）:**

```bash
pnpm dev                 # = dev:cf（vite dev + workerd）→ http://localhost:3000
```

**ビルド出力の起動（AC-19 の判定に使う本命）:**

```bash
pnpm build               # = build:cf
pnpm preview             # vite preview（起動ログに出る URL。`vite.config.cloudflare.ts` の port 3000 は dev 用で、preview は vite 既定の 4173）
```

**wrangler 単体起動（AC-15 の判定に使う）:**

```bash
pnpm start               # 実装後は `wrangler dev -c wrangler.toml -c wrangler.state.toml`（既定 http://localhost:8787）
```

**秘密の投入:** `apps/web/.dev.vars` に `SESSION_SECRET`（`openssl rand -base64 48`）を入れておく。実装後は `.dev.vars.example` に3件（メール provider 秘密 / `PROVIDER_IDEMPOTENCY_KEY` / canonical → 全長 HMAC の写像鍵）が追加されるので、**dev / preview / `pnpm start` を回す前に `.dev.vars` へ同じキーをコピーして値を入れる**（wrangler は `.dev.vars` を entry / auxiliary の両 Worker に読ませる）。

### デプロイ方法

ステージング / 本番への反映は `docs/runtime_cloudflare.md`「Deployment」の手順に、**state Worker の1本と順序制約が加わる**形になる。

```bash
# 0. Cloudflare リソース（Queue 2本 など）を先に用意する
pnpm --filter @repo/infra-cloudflare exec pulumi -C resources -s staging up

# 1. ステージ別 config をレンダリングする（実装後は request / state の2ファイルが出る）
pnpm cf:render:staging

# 2. 秘密を投入する（config ごとに別々に打つ）
pnpm --filter @repo/web exec wrangler secret put SESSION_SECRET --config wrangler.staging.toml
pnpm --filter @repo/web exec wrangler secret put <メール provider 秘密> --config wrangler.staging.toml
pnpm --filter @repo/web exec wrangler secret put <写像鍵> --config wrangler.staging.toml
pnpm --filter @repo/web exec wrangler secret put PROVIDER_IDEMPOTENCY_KEY --config wrangler.state.staging.toml

# 3. D1 マイグレーション（0001_drop_d1_outbox.sql を含む）
pnpm db:apply:staging

# 4. デプロイ。初回は必ず state → request の順
pnpm deploy:staging:state        # 実装後に新設されるスクリプト
pnpm deploy:staging              # request Worker（DO binding の script_name が state Worker を指す）
# 2本まとめて打つ場合（実装後は request + state の2本を繋ぐ形に書き替わっている）
pnpm deploy:staging:all
pnpm deploy:staging:all:dry      # dry run
```

production は `staging` を `production` に読み替える（`pnpm cf:render:production` / `pnpm db:apply:production` / `pnpm deploy:production:state` → `pnpm deploy:production`）。

**順序制約:** request Worker の DO binding は `script_name` で state Worker を参照するので、**初回は state を先にデプロイする**（参照先が存在しないと binding を作れない）。2回目以降の順序は問わない。

**この Issue のデプロイ手順に含まれないもの:** DLQ の `message_retention_period` は wrangler config のキーではなく Queue リソース側の設定（`wrangler queues create/update --message-retention-period-secs`）で、`@pulumi/cloudflare` 5.49.1 の `QueueArgs` からも設定できない。#51 は `deliveryTuning` の**宣言値**を持つところまでで、実設定は帯域外の運用操作として #38 に残る（plan.md P-107）。本計画では確認しない。

---

## 確認項目

### 1. 静的ゲートと自動テストの通過

- **対応する受け入れ基準:** AC-20（および AC-2〜14 / 17 / 21 / 22 / 23 の担保、AC-18 の「既存 D1 経路が壊れない」）
- **検証手段:** api
- **目的:** 型・lint・format・テストの4つが実装後の全ファイルで通ること、TC-outboxDelivery-001〜028 のうち #51 単独で満たせるケースが実際に走って緑であることを確認する
- **手順:**
  1. 型生成を先に走らせる（実装後は2本走る。生成物が古いと DO 側の env が型無しになる）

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
  3. integration 側が D1 系 / DO 系の2 project に分かれて走っていることをログで見る

     ```bash
     pnpm test:integration
     ```
- **期待結果:** 手順2 の4コマンドがすべて **exit 0**。`pnpm test` の出力に `TC-outboxDelivery-0` を含むテスト名が現れ、failed 0。手順3 で D1 系と DO 系の2つの project 名が出力に現れ、DO 系のテストに D1 の `applyD1Migrations` / `DELETE FROM users` の setup が掛かっていない（DO project 側のログに D1 setup のエラーが出ない）
- **確認ポイント:** `pnpm lint:fix` / `pnpm format --write` で通したあと、**書き込みなしの `pnpm lint` / `pnpm format:check` で改めて exit 0 を取る**（受け入れ条件は書き込み無しの側）。`pnpm typecheck` は `tsgo` + `pnpm -r typecheck` の2段なので、片方だけ通って止まっていないか出力を最後まで見る。DO 系テストが skip だけで緑になっていないか（実行件数が0でないこと）

### 2. イベント型の全数と `event.type` 定数の置き場

- **対応する受け入れ基準:** AC-1
- **検証手段:** api
- **目的:** consumer を持たないイベント型と `EventDecoder` 機構がコードから消え、`identity.passwordResetRequested` の文字列がドメイン層の1ファイルだけに存在することを確認する（steps.md ステップ15 が「検証ゲートで実行する」と指定した `grep` 2本）
- **手順:**
  1. 全数表に無い `event.type` と復号機構が1件も残っていないこと

     ```bash
     grep -rn 'identity\.userRegistered\|identity\.passwordChanged\|identity\.trashRetentionChanged\|EventDecoder\|attachEventIds\|collectEvents' \
       packages apps infra --include='*.ts'
     ```
  2. `event.type` の文字列リテラルの定義点を数える

     ```bash
     grep -rn '"identity\.passwordResetRequested"' packages apps --include='*.ts'
     ```
  3. `application/` 配下に `event.type` の定義が1件も無いこと

     ```bash
     grep -rn '"identity\.' packages/core/src/application --include='*.ts'
     ```
- **期待結果:** 手順1 が **0件**。手順2 が **1件**で、そのパスが `packages/core/src/domain/identity/passwordResetRequested.ts`（他のファイルは定数 import であって文字列リテラルを持たない）。手順3 が **0件**
- **確認ポイント:** 手順2 が2件以上になったら、adapters / application 側が定数を import せずに文字列を再掲している（AC-14 の回帰）。手順3 が1件でも出たら ADR-014 の依存方向が壊れており、#12 で domain → application の import が生まれる

### 3. wrangler 構成が2 Worker に畳まれている

- **対応する受け入れ基準:** AC-15（および AC-17 の config 側 = `max_retries` / `dead_letter_queue`）
- **検証手段:** api
- **目的:** request / state の2 Worker 構成が config ファイル群で成立し、旧4 Worker の `[env.*]` / cron / Service Binding が消え、`script_name` と state config の `name` が一致していることを確認する
- **手順:**
  1. request 側の DO binding と `script_name`、state 側の `name` を並べて見る

     ```bash
     grep -n -A5 'durable_objects' apps/web/wrangler.toml
     grep -n '^name' apps/web/wrangler.state.toml
     ```
  2. state 側の DO migration と Queue producer

     ```bash
     grep -n -A4 '\[\[migrations\]\]' apps/web/wrangler.state.toml
     grep -n -A4 'queues.producers' apps/web/wrangler.state.toml
     ```
  3. request 側の queue consumers（events / dlq）

     ```bash
     grep -n -A8 'queues.consumers' apps/web/wrangler.toml
     ```
  4. 旧4 Worker の痕跡が1件も無いこと

     ```bash
     grep -nE '\[env\.(relay|consumer|pruner|dlq)\]|crons|\[\[services\]\]|OUTBOX_' \
       apps/web/wrangler.toml apps/web/wrangler.state.toml apps/web/wrangler.*.tpl
     ```
  5. config ファイルの対と `auxiliaryWorkers` の配線

     ```bash
     ls apps/web/wrangler*.toml apps/web/wrangler*.tpl
     grep -n -A4 'auxiliaryWorkers' apps/web/vite.config.cloudflare.ts
     ```
- **期待結果:**
  - 手順1: request 側に DO binding が **2本**あり、どちらも `script_name` を持つ。その値が手順1 の2つ目のコマンドが返す state config の `name` と**文字列一致**する
  - 手順2: `new_sqlite_classes` に `UserDataDurableObject` / `IdentityDirectoryDurableObject` の**2クラス**が並ぶ（無いと SQLite backed にならず `transactionSync` が使えない）。`EVENTS_QUEUE` の producer binding がある
  - 手順3: events consumer が **`dead_letter_queue` と `max_retries` の両方**を持ち、DLQ consumer が DLQ を購読して dead-letter target を持たない。`max_retries` の値が `deliveryTuning` の宣言値と一致する（tuning モジュールを開いて突き合わせる）
  - 手順4: **0件**（`[env.relay]` / `[env.consumer]` / `[env.pruner]` / `[env.dlq]`・`crons`・`[[services]]`（RELAY）・`OUTBOX_*` がどれも残っていない）
  - 手順5: `wrangler.toml` / `wrangler.state.toml` と、ステージ別 `.tpl` が **request / state × staging / production の4本**そろう。`vite.config.cloudflare.ts` の `cloudflare({...})` に `auxiliaryWorkers: [{ configPath: "./wrangler.state.toml" }]` がある
- **確認ポイント:** `script_name` と `name` のズレは `@cloudflare/vite-plugin` が `?.` で黙って無視するので、**config 読み込みではエラーにならない**。手順1 の一致は目視で1文字ずつ突き合わせる（確認項目7〜9 の診断往復と、ステップ13 の静的テストが同じ穴を二重に塞ぐ）。レンダリング済み `.tpl` 側でも同じ対が一致していること（`grep -n 'script_name\|^name' apps/web/wrangler*.tpl`）

### 4. package.json のスクリプト整理と state 用の型生成

- **対応する受け入れ基準:** AC-15
- **検証手段:** api
- **目的:** 旧4 Worker 向けスクリプトが実数で消え、state 用の deploy と型生成が増え、生成された2本の型が衝突しないことを確認する
- **手順:**
  1. 旧スクリプトの残骸を数える

     ```bash
     grep -nE 'relay|consumer|pruner|dlq' apps/web/package.json package.json
     ```
  2. 新設 / 書き替えを見る

     ```bash
     grep -nE '"(start:cf|postinstall|predev:cf|cf:types|deploy:(staging|production)(:state|:all|:all:dry)?)"' apps/web/package.json
     ```
  3. 型生成を走らせ、2つの生成物と interface 名を確認する

     ```bash
     pnpm cf:types
     ls apps/web/worker-configuration*.d.ts
     grep -n 'interface Env\|interface StateEnv\|namespace Cloudflare' apps/web/worker-configuration.d.ts apps/web/worker-configuration.state.d.ts
     ```
- **期待結果:**
  - 手順1: **0件**（ルート `package.json` の16本 + `apps/web` の16本がどちらも消えている。`dlq` は wrangler config 側にだけ残る）
  - 手順2: `start:cf` が **`wrangler dev -c wrangler.toml -c wrangler.state.toml`**。`deploy:staging:state` / `deploy:production:state` が存在する。`deploy:*:all` / `:all:dry` が request + state の2本だけを繋いでいる。`postinstall` / `predev:cf` / `cf:types` が**それぞれ2本の `wrangler types` を走らせる**
  - 手順3: `worker-configuration.d.ts` と `worker-configuration.state.d.ts` の**2ファイル**が生成され、**同じ interface 名（`Cloudflare.Env`）を2ファイルが宣言していない**（state 側は `StateEnv` などの別名）。直後の `pnpm typecheck` が exit 0（確認項目1 の手順1・2 と同じ）
- **確認ポイント:** 手順3 で `Cloudflare.Env` がグローバルに二重宣言されると `pnpm typecheck` が落ちる。逆に**片方の生成を忘れると型エラーにならず、DO 実装が `any` 相当の env を触ったまま通る**ので、ファイルが2本あることを `ls` で必ず見る。`wrangler types` を手書きの `.d.ts` に置き換えた場合は、その決定が ADR-010 の Consequences に書かれていること（steps.md ステップ12）

### 5. `.dev.vars.example` の秘密の帰属表

- **対応する受け入れ基準:** AC-16
- **検証手段:** api
- **目的:** 3件の秘密が帰属（request / state）つきで宣言され、`wrangler secret put` の手順が対応する config を名指しし、表が全数ではない旨の但し書きがあることを確認する
- **手順:**
  1. 宣言と手順コメントを出す

     ```bash
     grep -n 'SESSION_SECRET\|PROVIDER_IDEMPOTENCY_KEY\|wrangler secret put\|request Worker\|state Worker\|#12\|#67' apps/web/.dev.vars.example
     ```
  2. ファイル全体を読み、帰属表の但し書き2点を確認する

     ```bash
     cat apps/web/.dev.vars.example
     ```
- **期待結果:**
  - 秘密が **4件**載っている — 既存の `SESSION_SECRET`（request Worker）+ メール provider の秘密（request Worker）+ `PROVIDER_IDEMPOTENCY_KEY` 導出鍵（**state Worker**）+ canonical → 全長 HMAC の写像鍵（request Worker）
  - 各件に `wrangler secret put <NAME> --config <対応する config>` の手順コメントがあり、**`PROVIDER_IDEMPOTENCY_KEY` だけが `wrangler.state.<stage>.toml` を指している**
  - 但し書きに (1) **この表は秘密の全数ではない**（リセットトークンの導出鍵の帰属宣言は #12、宛先の復号鍵 = メール暗号鍵は #67）、(2) 写像鍵の読み手（stub 選択アダプターの bucket 決定）は #12 / #64 で実装される、(3) keyring 形とローテーション用の鍵は #67 が足す、が書かれている
- **確認ポイント:** `PROVIDER_IDEMPOTENCY_KEY` の帰属が request Worker になっていないか（DO の中で導出する鍵なので state 側）。写像鍵が表から落ちていないか（`spec/async/index.md` L64 が名指しで警戒している落とし穴）

### 6. D1 era パイプラインの削除と drop migration の適用

- **対応する受け入れ基準:** AC-18
- **検証手段:** api
- **目的:** 旧 Worker / 旧ポート / 旧ストアがリポジトリから消え、D1 の `outbox_events` / `processed_events` を落とす migration が実際にローカル D1 へ適用でき、`users` が残ることを確認する
- **手順:**
  1. 旧ファイルが消えていること

     ```bash
     ls apps/web/app/worker/cloudflare/
     ls packages/core/src/application/ports/ packages/core/src/application/identity/
     ls packages/core/src/application/workers packages/core/src/application/events 2>&1
     ```
  2. 旧識別子の残骸を数える

     ```bash
     grep -rn 'outboxRepository\|relayTrigger\|idempotencyStore\|processedEvents\|processed_events\|eventRelayWorker\|outboxPrune\|serviceBindingRelayTrigger' \
       packages apps infra --include='*.ts' --include='*.toml' --include='*.tpl' --include='*.sql'
     ```
  3. drop migration の存在と適用

     ```bash
     ls packages/core/src/adapters/d1/migrations/
     pnpm db:migrate
     ```
  4. 実テーブルを確認する（`db:execute:local` は末尾が `--file` なので、SQL ファイルのパスをそのまま引数に渡す）

     ```bash
     printf "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('outbox_events','processed_events','users','_occ_guard');\n" > /tmp/check_d1.sql
     pnpm db:execute:local /tmp/check_d1.sql
     ```
- **期待結果:**
  - 手順1: `apps/web/app/worker/cloudflare/` に `relay.ts` / `consumer.ts` / `pruner.ts` / `dlq.ts` / `handlers.ts` が**1つも無く**、`queueHandlers.ts` と `state.ts` がある。`application/workers/` と `application/events/` は**ディレクトリごと存在しない**（`ls` が No such file で返る）。`application/ports/` に `outboxRepository.ts` / `relayTrigger.ts` / `idempotencyStore.ts` が無く、`application/identity/eventDecoders.ts` が無い
  - 手順2: **0件**
  - 手順3: `0001_drop_d1_outbox.sql` があり、`pnpm db:migrate` が exit 0（既に適用済みなら `No migrations to apply` で exit 0）
  - 手順4: 返る行が **`users` と `_occ_guard` の2つだけ**（`outbox_events` / `processed_events` が1行も返らない）
- **確認ポイント:** ローカル D1 が古い状態のままだと手順4 に旧テーブルが残る。その場合は migration が未適用なのか drop 文が無いのかを `ls` の結果と突き合わせる。`_occ_guard` を巻き込んで落としていないこと（既存 OCC 経路が死ぬ）

### 7. `pnpm dev` の boot と cross-worker DO binding の解決

- **対応する受け入れ基準:** AC-19 / AC-15
- **検証手段:** browser
- **目的:** state Worker が `auxiliaryWorkers` で同じ miniflare に載り、request Worker の内側から DO stub を1回引いて往復できることを、開発配線側で確認する
- **手順:**
  1. `pnpm db:migrate` を済ませ、`apps/web/.dev.vars` に `.dev.vars.example` の4件を写して値を入れる
  2. `pnpm dev` を起動し、ターミナルの起動ログを読む
  3. ブラウザで `http://localhost:3000/` を開く
  4. 同じブラウザで、ステップ11 が置いた**診断 HTTP 経路**（実装が決めたパス。`doStubs.ts` 経由で `read-schema-version` を1回呼ぶ経路）を開く
- **期待結果:**
  - 起動ログに request Worker と **state Worker の2つ**が現れ、エラーなく listen する
  - 手順3 でトップページが描画される
  - 手順4 が **HTTP 200** を返し、本文に `schema_version` の値（または「未初期化」を表す応答）が入る。500 / `undefined` / stub が無い旨のエラーにならない
  - ターミナルに DO 側の例外ログが出ない
- **確認ポイント:** **手順4 が本命**である。`script_name` と state config の `name` がズレていると、plugin は `?.` で黙って何もしないため config 読み込みでは落ちず、**トップページは正常に出たまま診断だけが失敗する**。手順3 が通ったことを boot 成功の証拠にしない。診断経路が preview / dev でだけ登録される分岐（環境変数 or `import.meta.env.DEV`）が dev で有効側に倒れていること

### 8. `pnpm build` → `pnpm preview` で built Worker が boot する（#40 の解消確認）

- **対応する受け入れ基準:** AC-19
- **検証手段:** browser
- **目的:** ビルド出力の Worker が起動すること（#40 の module scope 副作用が消えたこと）と、そのプロセスの内側から DO への RPC が1往復することを、**AC-19 が確認手段として1本に決めた `pnpm preview`** で確認する
- **手順:**
  1. `pnpm build`
  2. `pnpm preview` を起動し、起動ログに出た URL を控える（`vite preview` の既定は 4173。`vite.config.cloudflare.ts` の `server.port = 3000` は dev 用）
  3. ブラウザでその URL のトップページを開く
  4. 同じ URL の診断 HTTP 経路を開く
- **期待結果:**
  - 手順1 が exit 0
  - 手順2 が **boot する**（現行 `main` では `crypto.randomUUID()` の module scope 呼び出しで workerd が起動を拒否する。README「Development commands」の記述どおりの失敗が**出ないこと**が判定）
  - 手順3 でトップページが描画される（判定 (1)）
  - 手順4 が **HTTP 200** で `schema_version` を返す（判定 (2)）
- **確認ポイント:** 起動ログに `Cannot use crypto.randomUUID()` 系の workerd エラーが1行も出ないこと。判定 (1) だけで合格にしない — トップページはユースケースを通らないので DO を1度も触らず、ADR-010 が最も壊れやすい点（`script_name` の解決）をすり抜ける。診断経路は**恒久経路として残る**（確認後に外さない）ので、この時点で `git status` に一時的な削除予定のファイルが混ざっていないことも見る

### 9. `pnpm start`（multi-config の `wrangler dev`）が起動する

- **対応する受け入れ基準:** AC-15
- **検証手段:** browser
- **目的:** `start:cf` が2つの config を渡す形になり、`wrangler dev` が request / state の2 Worker を起こして DO binding を解決することを確認する（CLAUDE.md「`pnpm dev` / `pnpm build` / `pnpm start` は `:cf` の別名」が真のまま保たれることの検証）
- **手順:**
  1. `pnpm start` を起動し、ターミナルのログを読む
  2. ブラウザで `http://localhost:8787/`（ログに出たポート）のトップページを開く
  3. 同じホストの診断 HTTP 経路を開く
- **期待結果:**
  - 手順1 で `wrangler dev` が **2つの Worker**（request / state）を起動したことがログに現れ、起動が完了する
  - 手順2 でトップページが描画される
  - 手順3 が **HTTP 200** で `schema_version` を返す
- **確認ポイント:** **退避路は無い。起動しなければ AC-15 は未達**であり、「2 Worker 構成では `pnpm start` 非対応」と決め直してはいけない（plan.md P-104 — その判断は計画へ差し戻して ADR-010 の Decision ごと再検討する）。`-c` が1つしか渡っていないと、request 単体が起動して手順2 は通るが手順3 で binding 解決に失敗する（エッジケース3 と同じ症状）

---

## エッジケース・異常系

### 1. `script_name` を意図的にズラすと診断往復が落ちる（検出力の負のコントロール）

- **検証手段:** browser
- **目的:** 確認項目7〜9 の判定 (2) が、`@cloudflare/vite-plugin` の silent no-op（`workerNameToDurableObjectExportsMap.get(script_name)?.add(...)`）を実際に検出できることを確かめる。検出できないなら AC-19 は #40 の回帰ゲートとして機能しない
- **手順:**
  1. `apps/web/wrangler.toml` の DO binding の `script_name` を1文字だけ変える（例: 末尾に `x` を足す）
  2. `pnpm dev` を再起動し、トップページを開く
  3. 診断 HTTP 経路を開く
  4. `script_name` を元に戻し、`pnpm dev` を再起動して診断経路が 200 に戻ることを確認する
  5. 同じ不一致状態でステップ13 の静的テストが落ちることも見る（`pnpm test:unit`）
- **期待結果:** 手順2 の**トップページは正常に描画される**（config 読み込みでは落ちない）一方、手順3 は 200 を返さずエラーになる。手順5 の unit テストが `script_name` と state config `name` の不一致で fail する。手順4 で両方とも回復する
- **確認ポイント:** 手順3 がなお 200 を返す場合、診断経路が DO stub を経由していない（`doStubs.ts` を通っていない / 応答を固定値で返している）ので、AC-19 の判定 (2) が空振りしている

### 2. 未初期化の DO への診断 `read-schema-version`

- **検証手段:** browser
- **目的:** 診断エントリが migration ゲートを通らず、**1行も書かずに**未初期化を未初期化として返すこと（AC-23 (3)）を、実際の配線の上で確認する
- **手順:**
  1. ローカルの DO 状態を消してから起動する（`apps/web/.wrangler/state` 配下の DO ストレージを削除する / 未使用の locator を指定する）
  2. `pnpm dev` を起動し、**未使用の Identity Directory bucket の locator**（`dir:g{n}:b{m}` 形式。例: `dir:g9:b99`）を指す診断 HTTP 経路を開く
  3. 続けて同じ経路をもう一度開く
  4. **User Data DO の locator**（ユーザー ID 形式）を指す診断経路を開く
- **期待結果:** 手順2 が 200 で `schemaVersion: null`（未初期化）を返し、**初期化は起きない**。手順3 も同じ応答（2回目で初期化済みに変わらない = 書き込みが起きていない証拠）。手順4 は **400** で拒否される
- **確認ポイント:**
  - 手順3 で `schemaVersion` が値を持つように変わったら、診断がゲートを通って `_meta` を書いている（AC-23 (3) 違反、かつ「空の DO を作らせない」構造的保証が崩れる）
  - **手順4 が 400 で拒否されるのは意図した境界検証**である。`schemaVersion` は「その DO が初期化済みか」を暴くので、ユーザー ID 形式の locator を通すと**アカウントの存在オラクル**になる。`handleDiagnostic` の JSDoc がこの理由を持つ。200 が返ったらその防御が壊れている
  - **Identity Directory の「無条件で初期化」は、ゲートを通る RPC が最初に届いたときに起きる。** 診断エントリは AC-23 の要求どおりゲートを通らないので、診断だけを叩き続けても `schemaVersion` は `null` のままである。v1 が返るようになるのは `initialize-account`（#64）以降に実際の RPC が届いてから

### 3. state config を渡さずに単一 config で起動した場合

- **検証手段:** browser
- **目的:** 2 Worker 構成では request 単体起動が DO binding を解決できないことを確認し、`start:cf` の multi-config 化（AC-15）が必須であることを実機で裏取りする
- **手順:**
  1. `pnpm --filter @repo/web exec wrangler dev`（`-c` を1つも渡さない = `wrangler.toml` のみ）を起動する
  2. トップページを開く
  3. 診断 HTTP 経路を開く
- **期待結果:** 手順2 は描画されうるが、手順3 は **200 を返さない**（DO stub が解決できずエラー）。あるいは手順1 の時点で `script_name` の参照先が見つからず起動が落ちる
- **確認ポイント:** ここで診断が 200 を返してしまう構成は、逆に「診断が DO を通っていない」ことを意味する（エッジケース1 と同じ結論）。この確認は `pnpm start` を multi-config に書き替えた理由の裏取りであり、**単一 config での起動を代替手段として採用しない**

---

## 既存機能への影響確認

- **既存 identity ユースケース（サインアップ / ログイン / ログアウト / 現在ユーザー取得）** — AC-18 の「`users` / `_occ_guard` と既存 identity / D1 経路は壊れない」に対応。ステップ2 でこれらのユースケースが `LegacyUnitOfWorkProvider` へ付け替わり、`registerWithPassword` から `collectEvents` 呼び出しが消えるため、経路そのものが変更される。`pnpm dev` でサインアップ → ログアウト → ログインの1往復を実際に通し、いずれもエラーにならないこと・セッションが張れることを確認する（`pnpm test` の D1 系 project でも自動テストが回るが、`collectEvents` 除去は request Worker の DI 経路を跨ぐので実機で1度通す）。
- **ローカル D1 の状態** — `0001_drop_d1_outbox.sql` は既存のローカル D1 に対する破壊的変更（2テーブルの DROP）。確認項目6 の手順3〜4 で適用と結果を見る。`users` テーブルのデータは残るので、既存のローカルアカウントでログインできることを上のバレットと同時に確認する。
- **`pnpm dev` 以外の起動手段の可用性** — 現行 README は「`pnpm start` / `pnpm preview` は #40 で起動しない」と書いている。本 Issue で3手段すべてが起動するようになる（確認項目7〜9）。**README / `docs/runtime_cloudflare.md` の記述更新は #38 のスコープ**なので本 Issue では直さないが、確認時に「ドキュメントが古い」ことと「実機は起動する」ことの食い違いを未達と誤読しないこと。
- **進行中の #2（`issue/2/timeline`）との衝突** — レガシー D1 側の変更が `collectEvents` の除去と契約名の隔離だけに留まり、`users` / memos 系 / pendingBatch のロジックに差分が入っていないことを `git diff main...HEAD -- packages/core/src/adapters/d1/ packages/core/src/application/identity/` で確認する。

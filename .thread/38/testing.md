# 動作確認計画 — Issue #38: [docs] Durable Objects 構成のドキュメントとセキュリティ・運用手順を更新する

**Issue:** #38
**作成日:** 2026-08-24

---

**本 Issue はドキュメント中心である。** 受け入れ基準 41 本のうち 30 本近くが「`docs/runtime_cloudflare.md` に何が書かれているか」なので、確認項目もそれを直接観測する形になる。**runbook の記述をブラウザ操作へ変換しない。** 実機（`pnpm dev`）で見るのは、文書を読んでも判定できないもの — 2 Worker の実 boot と DO binding の解決、ローカル DO 状態の破棄と再初期化、DO ファイルの直読みと逆引き、`pnpm preview` / `pnpm start` の実挙動 — に限る。

**#73 により `pnpm start`（`wrangler dev`）は起動せず、request Worker はデプロイできない。** したがって実機確認は `pnpm dev` / `pnpm build` / `pnpm preview` の経路に限られる。実機確認できないものの全数は**エッジケース1** に置く（plan.md「動作検証（Phase 4）の線引き」の表と同じ 7 行。既知の限界そのものの正本は runbook 章14 であり、ここが持つのは「本計画では確認できない」という判定だけである）。

---

## 確認環境

このIssueの変更を確認するために必要な手順のみ記載。

**コマンドはすべてリポジトリルート（`/Users/hikaru/github.com/tuanemuy/fog`）で実行する。**

### 前提の投入

**秘密**（`apps/web/.dev.vars`）。`apps/web/.dev.vars.example` の 5 件（`SESSION_SECRET` / `MAIL_PROVIDER_API_KEY` / `DIRECTORY_ROUTING_SECRET` / `IDENTITY_MAIL_ENCRYPTION_KEY` / `PROVIDER_IDEMPOTENCY_KEY`）をコピーして値を入れる。`SESSION_SECRET` が空だと Worker が全リクエストを拒否する。

```bash
cp apps/web/.dev.vars.example apps/web/.dev.vars
openssl rand -base64 48
```

**Cloudflare 型の生成**（生成物が古いと DO 側の env が型無しになる）。

```bash
pnpm cf:types
```

**ローカル DO 状態の破棄。** 本 Issue はステップ4 で `jobs_lease_idx` / `outbox_lease_idx` の**索引定義を変える**。`CREATE INDEX IF NOT EXISTS` は既存の索引を再定義しないので、初期化済みの `.wrangler/state` を持ったまま起動すると**旧定義の索引のまま動く**。実機確認の前に必ず破棄する（専用の npm script は存在しない）。

```bash
rm -rf apps/web/.wrangler/state
```

**シードは不要**（このリポジトリにシードスクリプトは存在しない）。確認用のアカウントは `http://localhost:3000/signup` から作る。

### 検証環境の起動

```bash
pnpm dev                 # = dev:cf（vite dev + workerd）→ http://localhost:3000
```

ビルド出力側で確認する場合:

```bash
pnpm build               # = build:cf
pnpm preview             # vite preview（起動ログに出る URL）
```

**`pnpm start`（`pnpm start:cf` = `wrangler dev -c wrangler.toml -c wrangler.state.toml`）は起動しない**（#73）。確認項目18 で「起動しないこと」だけを観測し、それ以外の確認には使わない。

**静的ゲートと文書確認に使うコマンド**（すべてリポジトリルート）:

```bash
pnpm typecheck
pnpm lint
pnpm lint:fix
pnpm format
pnpm format:check
pnpm test                # = test:unit && test:integration
pnpm test:unit
pnpm test:integration    # = test:integration:cf（project: durable-objects / d1）
git grep -n <pattern> -- <paths>
sqlite3                  # /usr/bin/sqlite3（3.51.0。DO ファイルの直読みに使う）
```

**差分を見るコマンドの基点は `$(git merge-base main HEAD)` である。** `main...HEAD` は**コミット済みの範囲しか見ない**ので、レビュー修正が作業ツリーに残っている状態で走らせると出荷分を取りこぼし、行数の期待が偽の PASS / FAIL になる。マージベースを基点にすれば未コミットの有無にかかわらず同じ数字が出る。

**診断エントリ**（`pnpm dev` / `pnpm preview` でのみ有効。`DIAGNOSTICS_ENABLED = "true"` は `wrangler.toml` にだけ宣言され、`.tpl` には意図的に不在）:

```
GET /__diagnostics/schema-version?locator=dir:g1:b0
```

### デプロイ方法

**なし。** 本 Issue の確認はローカルで閉じる。

- request Worker は **#73** によりデプロイできない（`deploy:<stage>` は `vite build` → `wrangler deploy` だが `wrangler` が TanStack Start の仮想モジュールを解決できず bundling で落ちる）
- `deploy:<stage>:state` はコマンドとしては通るが、`infra/cloudflare/pulumi/{resources,routes}/Pulumi.{staging,production}.yaml` の `accountId` が `REPLACE_WITH_CF_ACCOUNT_ID` のままで**どのスタックも `up` されていない**ため、デプロイ先が存在しない
- したがって `wrangler secret put` / `wrangler queues update` / `wrangler queues info` / `pulumi ... up` は**本計画では1つも実行しない**（エッジケース1）

---

## 確認項目

### 1. 静的ゲートと自動テストの全通過

- **対応する受け入れ基準:** AC-37
- **検証手段:** api
- **目的:** 型・lint・format・テストの4ゲートが実装後の全ファイルで通り、`#38` の literal が追跡対象から消えていることを確認する
- **手順:**
  1. ```bash
     pnpm typecheck
     pnpm lint
     pnpm format:check
     pnpm test
     ```
  2. ```bash
     git grep -n "#38" -- spec docs packages apps infra README.md CLAUDE.md lint
     ```
- **期待結果:**
  - 手順1 の4コマンドがすべて **exit 0**、`pnpm test` が failed 0
  - 手順2 が **0 件**（exit 1 で何も出力しない）。着手前のベースラインは 11 件 / 5 ファイル（`README.md` 3 / `docs/runtime_cloudflare.md` 1 / `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts` 2 / `packages/core/src/application/delivery/tuning.ts` 4 / `packages/core/src/application/delivery/types.ts` 1）
- **確認ポイント:** `grep -rn` ではなく **`git grep` を使う** — `apps/web/dist` / `apps/web/.wrangler` を拾って恒常的に非0になる。`pnpm lint:fix` / `pnpm format` で通したあと、**書き込みなしの `pnpm lint` / `pnpm format:check` で改めて exit 0 を取る**。`pnpm typecheck` は `tsgo` + `pnpm -r typecheck` の2段なので出力を最後まで見る

### 2. Alarm 再武装4本が目的の索引名を選ぶ（EQP アサーション）

- **対応する受け入れ基準:** AC-20
- **検証手段:** api
- **目的:** ステップ3 で追加した `EXPLAIN QUERY PLAN` アサーションが、ステップ4 の索引定義変更と冗長述語の追加によって緑になること、そしてそれが**索引欠落の唯一の検知手段**として機能することを確認する
- **手順:**
  1. テストを実行する

     ```bash
     pnpm test:integration
     ```
  2. 対象ファイルの中身を確認する

     ```bash
     git grep -n "EXPLAIN QUERY PLAN\|jobs_runnable_idx\|jobs_lease_idx\|outbox_runnable_idx\|outbox_lease_idx" \
       -- packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts
     ```
  3. `INDEXED BY` が入っていないこと、限界の断定が消えていることを確認する

     ```bash
     git grep -n "INDEXED BY" -- packages/core/src apps/web/app
     git grep -n "none of the four" -- packages apps
     git grep -n "status = 'pending'" -- packages/core/src/adapters/cloudflare/alarmSchedule.ts
     ```
  4. 索引定義を確認する

     ```bash
     git grep -n "lease_idx\|runnable_idx" -- packages/core/src/adapters/cloudflare/schema/plan.ts
     ```
  5. 検知力を確かめる（**一時的な改変。改変前にファイルをコピーして退避し、確認後はそのコピーから戻す** — 同じファイルに未コミットの変更が載っている場合、`git checkout` はそれごと捨てる）— `alarmSchedule.ts` の runnable 側2本の `WHERE` を `status IN ('pending','running') AND status = 'pending'` → `status = 'pending'` へ（outbox 側も同様に）縮め、`pnpm test:integration` が**落ちる**ことを見る

     **削るのは `IN` の項である。** 冗長なのは `IN` の項のほうで、`AND status = 'pending'` は実際に行を選ぶ等値である（正本は `ALARM_MINIMUM_QUERIES` の JSDoc「the `IN` term written out alongside the equality that actually selects」）。この縮め方は**答えを変えない**ので、赤になるのは EQP アサーションだけになり、検知力が EQP に帰属することが分離して観測できる。**逆に `AND status = 'pending'` のほうを削ると偽の PASS になる** — 意味が変わるので `nextAlarmTime` の挙動テスト2本が赤になり、EQP 4本は緑のまま通る（実測済み）
- **期待結果:**
  - 手順1: project `durable-objects` の `alarmSchedule.integration.test.ts` が緑。EQP を見る4ケースがすべて実行されている（skip でない）
  - 手順2: 4つの索引名（`jobs_runnable_idx` / `jobs_lease_idx` / `outbox_runnable_idx` / `outbox_lease_idx`）が assertion に現れる
  - 手順3: `INDEXED BY` が **0 件**。`"Limit: none of the four is a seek"` が **0 件**（着手前は `alarmSchedule.ts:18` に1件）。runnable 側2本が `WHERE status IN (…) AND status = 'pending'` の形になっている（**3 件ヒット** — `ALARM_MINIMUM_QUERIES` の発行文2本と、その理由を書いた JSDoc 1件。**行番号では判定しない** — 同ファイル内の JSDoc の増減で動くため）
  - 手順4: lease 側2本が `(status, lease_until)` で、部分述語（`WHERE status = 'running'` / `WHERE status = 'publishing'`）が残っている
  - 手順5: **EQP の runnable 側2ケースだけが赤になる**（`resolves the 'jobs, runnable minimum' from 'jobs_runnable_idx'` / `resolves the 'outbox_events, runnable minimum' from 'outbox_runnable_idx'`。残り 228 は緑）。戻したあとは 230 件すべて緑に戻る
- **確認ポイント:** **`SCAN` の有無だけを見る assertion になっていないこと。** 現行4本は修正前でも `SEARCH ... USING INDEX *_completed_idx` で `SCAN` を含まないので、その形では修正前に通ってしまう（ステップ3 の「赤を確認する」が意味を失う）。ステップ3 時点で4本とも落ちたことが `.thread/38/progress.md` に記録されているかも併せて見る。**このテストは `apps/web/.wrangler/state` を1バイトも読まない**（`vitest.config.do.ts` は `miniflare.persist` を設定していない）ので、赤の原因をローカル state に帰さない（エッジケース4）

### 3. spec の最小訂正（4点 + ADR-029 / ADR-030 の追加分）が入り、行を1つも足していない

- **対応する受け入れ基準:** AC-21 / AC-22
- **検証手段:** api
- **目的:** C1 で実測と入れ替わった断定が spec 側で訂正され、かつ全数宣言・索引一覧・台帳総数の**行数が1つも増えていない**ことを確認する。**判定の対象は着手時点の4点ではなく、C3 の最終範囲6点（下記5ファイル。行は1行も増減しない）である**（正本は ADR-030 の Consequences。宣言形は ADR-034）— 5点目は ADR-029 の `spec/database/index.md:1027` / `:1030` / `:471`、6点目は ADR-030 の `spec/usecases/identity.md:11`。**出荷された spec 変更のうち、ここで検証されないものが1つも無いことが判定点である**
- **手順:**
  1. 索引定義セルと用途セル

     ```bash
     git grep -n "jobs_lease_idx\|outbox_lease_idx" -- spec/database/index.md
     ```
  2. 断定3箇所（`spec/database/index.md:517` / `:1032` / `spec/inventory/adapter.md:167`）

     ```bash
     git grep -n "選ばれない" -- spec/
     git grep -n "先頭列" -- spec/database/index.md spec/inventory/adapter.md
     git grep -n "ADP-outbox-relay-001" -- spec/inventory/adapter.md
     ```
  3. spike の記述

     ```bash
     git grep -n "spike" -- spec/database/index.md
     ```
  4. 索引形の検証手段の注記（2ファイル）

     ```bash
     git grep -n "EXPLAIN QUERY PLAN\|実装レビューの確認項目" -- spec/testcases/async/outboxDelivery.md spec/inventory/test.md
     ```
  5. **5点目**（ADR-029）— 回収経路の主体が claim へ揃っていること

     ```bash
     git grep -n "claim の入口ではない" -- spec/database/index.md
     git grep -n "回収用の" -- spec/
     ```
  6. **6点目**（ADR-030）— 運用値3群の確定根拠

     ```bash
     git grep -n "実走行の測定ではない" -- spec/usecases/identity.md
     ```
  7. 行数が動いていないこと

     ```bash
     git diff --numstat $(git merge-base main HEAD) -- spec/ \
       | awk '$1!=$2{print "MISMATCH:",$0; bad=1} END{if(!bad) print "OK: all files insertions == deletions"}'
     git diff --numstat $(git merge-base main HEAD) -- spec/
     git diff $(git merge-base main HEAD) -- spec/
     ```
- **期待結果:**
  - 手順1: `jobs_lease_idx` が `(status, lease_until) WHERE status = 'running'`、`outbox_lease_idx` が `(status, lease_until) WHERE status = 'publishing'`。**同じ行の用途セルが「Alarm の張り直し」へ揃っている**。同じ出力に **`:471` / `:1027` / `:1030` の3行が現れ**、いずれも「`*_lease_idx` は Alarm の張り直しの材料であって claim の入口ではない」側に立っている（`:1027` / `:1030` は**索引名を用途セルの答えとして挙げていない** — 回収は claim と同じ経路であり専用の索引を持たない、という形になっている）。`:1032`（再武装の行）だけは `*_lease_idx` を答えとして挙げてよい
  - 手順2: 1本目が **3件**（`spec/database/index.md:517` / `:1032` / `spec/inventory/adapter.md:167`）で、これが断定の全数である。3件とも **runnable 側2本にだけ**「部分索引の述語を構文的に満たす形で書く必要がある」旨が並記され、**lease 側2本には条件が書かれていない**。2本目は索引定義セル側（`:458` / `:565`）と `:517` の本文を、3本目は台帳の該当行の本文を読むためのもので、**件数そのものは判定に使わない**
  - 手順3: 「spike は `jobs.kind` の handler が1つでも実装された時点で実施する / それまでの値は**プラットフォーム上限と1件の過去実測**からの導出であって実走行の測定ではない」という形になっている（**確定根拠の書き方が `.thread/38/adr.md` / runbook 章12 / `delivery/tuning.ts` と揃っていること**）。**`spec/` は Issue 番号を持たない**（ADR-032）ので、実測の出所の番号がここに書かれていたら誤りである
  - 手順4: 両ファイルとも `EXPLAIN QUERY PLAN` のアサーションで機械的に確認する旨へ直り、**判定点が「この2点だけ」から「3点」へ整合**している
  - 手順5: 1本目が **3件**（`spec/database/index.md:471` / `:1027` / `:1030`）。2本目は **0件** — `:471` から修飾語「回収用の」が落ちており、`spec/` 全体に残っていない
  - 手順6: **1件**（`spec/usecases/identity.md:11`）。「いずれも暫定値であって測定値ではない」が消え、3群それぞれの確定根拠（(i) 正本の節が置く制約の内側での運用設計 / (ii) 構築時に検査する下限の不等式 / (iii) ドメインの3規則）が書かれている。`identity/tuning.ts` の settled 化と食い違わない
  - 手順7: 1本目が `OK: all files insertions == deletions` を出す。**これが判定点である** — C3 は既存の文とセルの書き替えだけなので、**どのファイルでも insertions = deletions になり、行は1行も増減しない**。2本目に現れるファイルが **`spec/database/index.md` / `spec/inventory/adapter.md` / `spec/inventory/test.md` / `spec/testcases/async/outboxDelivery.md` / `spec/usecases/identity.md` の5本ちょうど**であり、6点目までの列挙（ADR-030 Consequences）の外にあるファイルが1つも無い。**行数の総数は判定に使わない** — 1つの訂正が1文で済むか2文になるかで動く数であり、C3 が守るのは総数ではなく「行を足さない」だからである（ADR-034）。索引一覧の行・maintenance 経路の全数列挙・3類型の全数表・`spec/inventory/test.md` の台帳総数の**いずれも行数が変わっていない**ことを3本目の diff で確かめる
- **確認ポイント:** **「claim は `*_runnable_idx` で絞り込む」（`spec/database/index.md:457` / `:1026`）を直していないこと。** これは現状偽だが本 Issue では閉じず、別 Issue（ステップ6 の6番）で追跡する取り決めである（ADR-021）。ここを触ると `rowRunner.ts` の変更が要り ADR-001 の線を越える（`:1027` / `:1030` が索引名を挙げない形になっているのは、**#84 の射程である `:1026` の偽の断定を二重に持たないため**である。ADR-029）。手順7 で行が増えていたら、C3 の「行を足さない」規則が破れている。**手順5・6 が空振りしたら、ADR-029 / ADR-030 の追加分が出荷されていないか、検証されないまま出荷されている**

### 4. 運用値モジュールが確定形になり、値が1つも動いていない

- **対応する受け入れ基準:** AC-19
- **検証手段:** api
- **目的:** `provisional` の自称と literal `#38` が消え、代わりに**導出であって実測ではない**という限界と再測定条件が書かれ、かつ**値が1つも動いていない**ことを確認する
- **手順:**
  1. 自称と literal の消滅

     ```bash
     git grep -n "provisional" -- packages/core/src/application packages/core/src/adapters
     git grep -n "#38" -- packages/core/src/application/delivery packages/core/src/application/identity
     ```
  2. 値が動いていないこと

     ```bash
     git diff $(git merge-base main HEAD) -- packages/core/src/application/delivery/tuning.ts \
       packages/core/src/application/identity/tuning.ts \
       packages/core/src/application/delivery/types.ts
     ```
  3. `.tpl` が無変更であること

     ```bash
     git diff --stat $(git merge-base main HEAD) -- apps/web/wrangler.staging.toml.tpl apps/web/wrangler.production.toml.tpl apps/web/.dev.vars.example
     ```
  4. 制約検証テストとピン留めテストが緑であること

     ```bash
     pnpm test:unit
     ```
- **期待結果:**
  - 手順1: `provisional` が **0 件**（着手前はこの grep 範囲で4件 — `delivery/tuning.ts:6` / `identity/tuning.ts:17` と、`durableObject.integration.test.ts:478` / `:901`）。`#38` も **0 件**
  - 手順2: 差分が **JSDoc / コメントのみ**。数値リテラルの変更が1つも無い。とくに `dlqRetentionMs` が **600_000 のまま**。`dlqRetentionMs` の JSDoc に「この値が縛るのは consumer が引く前の未配送分であって DLQ 滞在時間ではない」が書かれている。`jobsMaxRowsPerChunk` の JSDoc に「1行あたり1 bind を超える文はこの値を分母で割って使う」が追記されている。`QuarantinedEventCursor` の JSDoc が確定形と `completed_at` が NULL の行の限界へ書き替わっている
  - 手順3: **3ファイルとも差分なし**
  - 手順4: `packages/core/src/application/delivery/__tests__/tuning.test.ts` / `.../identity/__tests__/tuning.test.ts` / `apps/web/app/worker/cloudflare/__tests__/wranglerConfig.test.ts` が緑（`pnpm test:unit` は **39 files / 1020 tests**）。**増えたテストは `delivery/__tests__/tuning.test.ts` の2本だけ**（`puts the declared consumer settings at the quoted floor` / `rejects a retry period one millisecond below that floor` — JSDoc が書き下ろした床の**数**を両側から留める検査。ADR-033 が認めた2本であり、これが追加の全数である。着手前は 1018）。**値を動かしたことの徴候ではない**ことを手順2 の差分と併せて見る
- **確認ポイント:** `identity/tuning.ts` に `resetRequestWindowMs` を**足していないこと**（読み手が無い。ADR-013）。`durableObject.integration.test.ts` の `#38` コメント2件が「確定値だが、テストは宣言値に依存せず縮めて回す」という理由の記述へ書き替わり、**テストの構造自体は変わっていないこと**

### 5. runbook のトポロジ・設定ファイル・Queue provisioning・Pulumi

- **対応する受け入れ基準:** AC-1 / AC-3 / AC-4 / AC-5 / AC-34
- **検証手段:** api
- **目的:** runbook 章1・2 が現構成を正しく書き、スタブ時代の警告文と索引表が外れていることを確認する
- **手順:**
  1. スタブの残骸が消えていること

     ```bash
     git grep -n "writes the operational runbook here\|Until it lands\|#38" -- docs/runtime_cloudflare.md
     ```
  2. トポロジ

     ```bash
     git grep -n "relay\|consumer\|pruning\|dead-letter\|D1\|#79" -- docs/runtime_cloudflare.md
     ```
  3. 設定ファイル6本と `[exports.*]`

     ```bash
     git grep -n "wrangler.toml\|wrangler.state.toml\|\.tpl\|exports\|new_sqlite_classes\|migrations\|script_name\|#73" -- docs/runtime_cloudflare.md
     ls apps/web/wrangler*.toml apps/web/wrangler*.tpl
     ```
  4. Queue provisioning と Pulumi

     ```bash
     git grep -n "producer\|consumer\|Durable Object namespaces\|Pulumi\|protect\|unprotect" -- docs/runtime_cloudflare.md
     ```
- **期待結果:**
  - 手順1: **0 件**（着手前は `docs/runtime_cloudflare.md:3` に `#38` が1件、冒頭に警告文と索引表がある）
  - 手順2: 「**Four things people expect to be Workers of their own are not**: the relay, the consumers, the pruning, and the dead-letter handling」と明記され、relay は各 DO の `alarm()` の中、consumer と DLQ ハンドラは request Worker の `queue()` と書かれている。**D1 は復活しない**（`D1 is not coming back.` — binding は残るが読み手はゼロ / 撤去は **#79**）
  - 手順3: **設定ファイル6本**（`wrangler.toml` / `wrangler.state.toml` の2本 + `.tpl` 4本。手順3 の `ls` の結果と一致する）が列挙され、**4本の `.tpl` はいずれもソースエントリを指す**（`main` に経路分けは無い / request 側がソースエントリであることが **#73** の原因そのもの）と書かれている。`[[migrations]] tag = "v1"` + `new_sqlite_classes` の運用と、**`[exports.*]` を採らない理由**（`[[migrations]]` と排他で一方通行 / `wranglerConfig.test.ts` がピン留め）がある。`script_name` の一致がプラグインで**黙って無視される**ことがある
  - 手順4: Queue 1本 + DLQ 1本、**producer binding は state Worker 側 / consumer・DLQ binding は request Worker 側**、Pulumi が provision するもの（Zone / D1 / Queue 2本）と**しないもの（`Pulumi does not provision Durable Object namespaces.`）**が区別されている。`{ protect: true }` の**残す理由**と**解除手順**（`pulumi state unprotect` 系のコマンド + 使う場面は #79）の両方がある
- **確認ポイント:** 「`main` を経路で分ける」と書かれていたら誤り（現物は4本ともソースエントリ。Issue コメント1 は採らない）。`[exports.*]` を推奨する記述があったら誤り（現行ツリーに1件も無く、`wranglerConfig.test.ts` が `[[migrations]]` 形をピン留めしている）

### 6. runbook のデプロイ章とスキュー期間の帰結

- **対応する受け入れ基準:** AC-6
- **検証手段:** api
- **目的:** deploy 手順が「今日実行できる手順」と「デプロイ後にしか意味を持たない手順」で節見出しに分かれ、スキュー期間の運用上の帰結が**ここを本文として1箇所だけ**持つことを確認する
- **手順:**
  1. ```bash
     git grep -n "before the deploy\|after the deploy\|state Worker FIRST\|deploy:<stage>:all\|Rollback\|#73" -- docs/runtime_cloudflare.md
     ```
  2. ```bash
     git grep -n "skew\|burns\|asking again\|migration gate" -- docs/runtime_cloudflare.md
     ```
  3. Before first deploy の**番号付き6手順**が `.tpl` ヘッダと一致するか突き合わせる

     ```bash
     git grep -n "pulumi\|cf:render\|secret put\|queues update\|message-retention-period-secs" -- docs/runtime_cloudflare.md apps/web/wrangler.staging.toml.tpl
     ```
- **期待結果:**
  - 手順1: Before first deploy の**番号付き6手順**（4.1 が 1〜4、4.2 が 5〜6）と、4.1 の冒頭に置かれた**番号なしの前提ブロック `Step 0 — prerequisites`**（Pulumi スタック設定の穴埋め / `pulumi login` と Cloudflare 資格情報 / `wrangler` の認証と実行ディレクトリ）、**state → request の順**（`state Worker FIRST, then the request Worker`）、`deploy:<stage>:all` がこの順に連鎖すること、**#73 により request Worker は今日デプロイできない**こと、スキーマを進めるリリースは**ロールバック不可**（`A release that advances the schema is a release that cannot be rolled back.`）であることが書かれている。「デプロイ前手順（今日実行できる）」と「デプロイ後にしか意味を持たない手順」が**節見出しで分かれている**（`4.1 Steps you can run today (before the deploy)` / `4.2 Steps that only mean something after the deploy`）
  - 手順2: **スキュー期間に焼き切れるメッセージは、state Worker が先に着地して発行元が consumer より先へ進むために、デプロイ済みの request Worker が `event.type` / routing key を捌けず `retry()` を使い切って DLQ へ落ちたものである。復旧手段は無く、利用者の再依頼が唯一の出口である** — これが1句として書かれ（`4.4 The skew window, and what it burns` の `The state Worker lands first, so the emitter runs ahead of the consumer.` … `The DLQ handler acks it. There is no way to get it back.` … `The only exit is the user asking again.`）、**本文はこの章が持ち、8.6 からは参照される**（`Section 8.6 refers back to this paragraph rather than restating it.`）。**migration ゲートはこの窓で焼く主体ではない**ことが明示され（`The migration gate is not what burns a message in this window.`）、ゲートが焼く2ケースは 4.3 の側に置かれている。`The only exit is the user asking again.` の**2件は重複ではない** — 4.3（fail-closed の DO）と 4.4（スキュー窓）で**契機が別**であり、同じ事実が2箇所で本文を持っているのではない
  - 手順3: runbook の**番号付き6手順**が `.tpl` ヘッダの番号付き1〜6（`pulumi ... up` → `pnpm cf:render:<stage>` → `wrangler secret put` ×5 → `wrangler queues update --message-retention-period-secs 600` → state → request → routes の `up`）と一致する。**`Step 0` は runbook 側にだけある前提条件のブロックで `.tpl` ヘッダに対応物が無いが、これは不一致ではない**（突き合わせは番号付き 1〜6 で行う）
- **確認ポイント:** **`wrangler secret put` / `wrangler queues update` / Pulumi の `up` が実体3値で `Available` になっていること**（`**Reality: Available.**`） — これらは今日実行できるコマンドであり、その先が #73 で止まることは節見出しの側で示す取り決めである（ADR-010）。ここを `None` にすると3値の判定規則（`can this be run against production today?`）が破れる。**スキュー期間の記述に spec との乖離を書いていないこと**（書くのは実体だけ）

### 7. runbook の配送 operator 導線と maintenance 経路の全体

- **対応する受け入れ基準:** AC-7 / AC-8 / AC-9 / AC-12 / AC-31 / AC-38
- **検証手段:** api
- **目的:** 本 Issue の中心章（8.1〜8.5 と章10）が、**契約は確定・実行手段は無い**という形を誤魔化さずに書けていることを確認する
- **手順:**
  1. 責務分界

     ```bash
     git grep -n "end to end\|from one place\|No ack is written back" -- docs/runtime_cloudflare.md
     ```
  2. 到達経路の設計（5要素）

     ```bash
     git grep -n "Cloudflare Access\|Dedicated hostname\|bearer\|Audit log\|workaround" -- docs/runtime_cloudflare.md
     ```
  3. 確定した3本の契約

     ```bash
     git grep -n "read-delivery-backlog\|delete-quarantined-event\|delete-poisoned-job" -- docs/runtime_cloudflare.md
     git grep -n "list-quarantined-events\|list-poisoned-jobs\|requeue-quarantined-event\|requeue-poisoned-job" -- docs/runtime_cloudflare.md
     ```
  4. maintenance 経路の全数表

     ```bash
     git grep -n "purge-user-mappings\|list-bucket-user-ids\|cancel-reservation\|rotate-encryption\|read-schema-version\|#74\|#67" -- docs/runtime_cloudflare.md
     ```
  5. 実装済みの3本を実装側と突き合わせる

     ```bash
     git grep -n "async readSchemaVersion\|async listQuarantinedEvents\|async requeueQuarantinedEvent" -- packages/core/src/adapters/cloudflare/durableObjectBase.ts
     ```

     **台帳 ID（`read-schema-version` などの kebab-case）は runbook / spec の側の名前であって実装側のメソッド名ではない**（実装は camelCase）。実装側を対象にした grep で kebab-case を使うと恒常的に 0 件になり、偽の FAIL になる
- **期待結果:**
  - 手順1: **end-to-end の配送は1箇所で観測できない**ことが明示され（`8.1 Nobody can watch delivery end to end` / `A single message's journey cannot be observed from one place`）、operator 導線が DO 側と Queue 側の2つに分かれ、**発行元 DO へ ack を書き戻さない**（`No ack is written back to the emitting DO.`）ことが理由として書かれている
  - 手順2: 8.2 に (a) 経路の名前と形（`(a) Shape.`）/ (b) 到達制御の3案の評価と採る案（`(b) Access control — three options, evaluated.`。`Cloudflare Access` と `Dedicated hostname` が `Adopted`、bearer 案は `Not adopted on its own`）/ (c) 監査ログに載せる4項目（`(c) Audit log`。`entry` / `locator` / `outcome` / `eventId`）と載せないもの / (d) 公開するエントリの範囲 / (e) **未実装であることと実装を受け取る Issue 番号、現状の代替手段が「存在しない」こと**（`Reality: None ([#80]...)` … `There is no workaround.`）— の5つが揃っている
  - 手順3:
    - `read-delivery-backlog` — 読みのみ / 返す3値（`pendingCount` / `publishingCount` / `oldestCreatedAt`）/ `quarantined` を数えない / **migration ゲートの対象である（fail-closed の DO ではこの RPC 自体が `SystemError` を返す）**/ 未実装と Issue 番号と代替手段の不在
    - `delete-quarantined-event` — 1 RPC = 1 行 / `WHERE id = ? AND status = 'quarantined'` / `{ deleted: boolean }` / `rearm()` しない / 未実装と Issue 番号と代替手段の不在
    - `list-quarantined-events` — **件数上限 50** / **keyset カーソル `(completed_at, id)`**（オフセットを採らない理由 = 一斉隔離中に行が減ると残りを飛ばす）/ 一斉隔離時のページングの回し方
    - `list-poisoned-jobs` — 件数上限 50 / keyset カーソル **`(completed_at, operation_key)`**（tie-break が `id` でない理由 = `jobs` の主キーが `operation_key`）
    - `delete-poisoned-job` — 1 RPC = 1 行 / `WHERE operation_key = ? AND status = 'poison'` / `{ deleted: boolean }` / `rearm()` しない / `cleanup-material-lost:*` の行の扱い / **実装は #74** と代替手段の不在
    - `poison` は prune 対象外であること、fail-closed / `poison` の operator エスカレーションが **8.2 の到達経路に相乗りする**こと
  - 手順4: 章10 の全数表に実装済み3本 + 未実装分（Issue 付き）+ **名前と契約だけ確定した3本を「3本」として明示列挙**（`read-delivery-backlog` / `delete-quarantined-event` / `delete-poisoned-job`。**「2本」と書いていない**）。ローテーション4エントリは表に載るだけで、実体は **#67** が受け取る旨の脚注が1行ある。`cancel-reservation` は operator 経路ではないと書かれている
  - 手順5: **3 件**（`durableObjectBase.ts` の `readSchemaVersion` / `listQuarantinedEvents` / `requeueQuarantinedEvent` の各メソッド宣言が1行ずつ）。この3本が runbook 章10 の実装済み欄の台帳 ID 3本（`read-schema-version` / `list-quarantined-events` / `requeue-quarantined-event`）と1対1で対応する
- **確認ポイント:** **実体が `None` の節が、手順を実体があるかのように書いていないこと。** 「経路は未実装（`Reality: None ([#NNN])`）」「現状の代替手段は存在しない（`There is no workaround.`）」が節の先頭にあってから契約が書かれている形になっているか。「呼べないなら診断エントリに相乗りさせる」「テスト用の口を1本だけ開ける」といった迂回が書かれていないか（ADR-015 の判断を無効化する）。**`spec/database/index.md` の maintenance 経路の全数列挙を伸ばしていないこと**（確認項目3 の手順5 と対）

### 8. runbook の DLQ 章と DLQ への到達制御

- **対応する受け入れ基準:** AC-10 / AC-11
- **検証手段:** api
- **目的:** DLQ に「滞在」も「再駆動」も実体として存在しないことが書かれ、**再駆動があるかのような手順が1行も書かれていない**ことを確認する
- **手順:**
  1. 実装の裏取り

     ```bash
     git grep -n "handleDlqBatch\|retry()\|ack()" -- apps/web/app/worker packages/core/src/adapters/cloudflare | head -20
     ```
  2. 8.6 の記述

     ```bash
     git grep -n "handleDlqBatch\|message.ack()\|sits in the DLQ\|re-drive\|published\|event\.id" -- docs/runtime_cloudflare.md
     ```
  3. 到達制御（8.7）

     ```bash
     git grep -n "owner_token\|bearer credential\|log line\|Keep no copy" -- docs/runtime_cloudflare.md
     ```
- **期待結果:**
  - 手順1: `handleDlqBatch` に `retry()` が無く、全メッセージを ack している
  - 手順2: 8.6 の実体が **`Reality: None.`**（`Not "unimplemented" — **the operations do not exist**`）。節の先頭に「DLQ ハンドラは記録して破棄する（`The DLQ handler records and discards.` — `queueHandlers.ts` の `handleDlqBatch` は全メッセージを無条件に ack する）。したがって『DLQ にメッセージが滞在する』も『DLQ を再駆動する』も実体として存在しない」（`So "a message sits in the DLQ" and "re-drive the DLQ" both describe things that do not happen here.`）がある。得られるのが**ログ1行（`event.id` と `type` だけ）**であること、**落ちる典型的な契機（スキーマを進めるデプロイのスキュー期間 — 本文は章4 が持ち、ここからは参照する）**、**失われるのはそのメッセージ（配送1回分）で残るのは発行元 DO の `published` 行とログ1行**であること、**`published` なので `requeue-quarantined-event` の対象ではなく DO 側からも回収できない**こと、**追跡 Issue 番号**が書かれている。**「DLQ を再駆動する」手順が1つも書かれていない**（手順2 の `re-drive` のヒットが 8.6 に落ちる場合、それは**存在しないと否定する文**でなければならない。手順形で書かれていたら失敗である）
  - 手順3: `(event.id, owner_token)` が**宛先と生リセットトークンを引ける持参人証**（**The pair `(event.id, owner_token)` is a bearer credential.**）であることが理由として書かれ、**メッセージ自体は即 ack で消えるがログ行は残る**ので到達制御の対象に**ログの読み手が含まれる**（`The reach control covers the log readers too.`）ことが書かれている。`Keep no copy of a message.` がある
- **確認ポイント:** **8.6 に `re-drive` が手順として現れたら失敗である**（実体が無い手順を書いたことになる。ADR-019。存在しないと明言する否定文は正しい）。同様に「DLQ の保持期間を伸ばして待つ」といった、`message_retention_period` が DLQ 滞在時間を縛るかのような書き方も誤り（縛るのは consumer が引く前の未配送分）。**乖離そのもの（「spec はこう言っているが実装はこうである」）を runbook に書いていないこと** — 書くのは実体3値と Issue 番号への参照だけである

### 9. runbook の秘密の帰属表

- **対応する受け入れ基準:** AC-23
- **検証手段:** api
- **目的:** 秘密5件の帰属・生成・設定コマンド・ローテーション方針が揃い、**この表が全数ではない**ことが並記されていることを確認する
- **手順:**
  1. ```bash
     git grep -n "SESSION_SECRET\|MAIL_PROVIDER_API_KEY\|DIRECTORY_ROUTING_SECRET\|IDENTITY_MAIL_ENCRYPTION_KEY\|PROVIDER_IDEMPOTENCY_KEY" -- docs/runtime_cloudflare.md
     ```
  2. ```bash
     git grep -n "secret put\|Rotation\|not the full roster\|#12\|#67\|worker-configuration" -- docs/runtime_cloudflare.md
     ```
  3. 正本と突き合わせる

     ```bash
     git grep -n "request Worker\|state Worker" -- apps/web/.dev.vars.example
     ```
- **期待結果:**
  - 手順1・3: 帰属が正本（`.dev.vars.example`）と一致する — `SESSION_SECRET` / `MAIL_PROVIDER_API_KEY` / `DIRECTORY_ROUTING_SECRET` = **request Worker**、`IDENTITY_MAIL_ENCRYPTION_KEY` / `PROVIDER_IDEMPOTENCY_KEY` = **state Worker**
  - 手順2: `wrangler secret put` を**役割別 config に対して**行うこと、生成コマンド、ローテーション方針、**ローカルでは分離が成立しない**こと（`The split does not hold locally` / `.dev.vars` が両 Worker へ載る）、**DO の中から出ない鍵と request Worker 側の写像鍵の区別**（`So do not write "the derivation keys never leave the DO" without qualification.`）、**この表は全数ではない**こと（`This table is not the full roster of secrets.` — 3本目の導出鍵は #12 / previous keyring と鍵コミットメントは #67 / `worker-configuration.d.ts` が宣言する帰属未定義の2本）が書かれている
- **確認ポイント:** 「HMAC 導出鍵は DO の中から出ない」と**無限定に**書かれていたら誤り（`DIRECTORY_ROUTING_SECRET` は request Worker 側にある写像鍵である）。帰属を1つでも取り違えると**ローカルでは動いてしまい staging 以降で初めて壊れる**

### 10. runbook の衛生規則2条・保証範囲・DO ID 規則と、そこに載る grep が実際に通ること

- **対応する受け入れ基準:** AC-24 / AC-25 / AC-26
- **検証手段:** api
- **目的:** 禁止則2条と DO ID / routing key の規則が書かれ、**runbook が「確認方法」として載せている grep コマンドが実際に実行でき、期待どおりの結果になる**ことを確認する
- **手順:**
  1. 記述の確認

     ```bash
     git grep -n "event\.id\|external monitoring\|log-aggregation\|owner_token\|deliberate exception\|not logged, not persisted\|never leaves the Durable Object" -- docs/runtime_cloudflare.md
     git grep -n "raw email address\|SSO subject\|routing key\|idFromName" -- docs/runtime_cloudflare.md
     ```
  2. **runbook に書かれている grep コマンドをそのまま実行する**（コピーして走らせる）
  3. 参考として、想定される形の一例を実行する

     ```bash
     # ログ呼び出し行とその引数オブジェクト（-A 6）だけを対象にする。
     # 呼び出し形（`logger.<level>(` / `console.<level>(`）で絞らないと
     # `logger.entries` を読むテストの assertion 行が混ざり、`to` は
     # プロパティ形（`to:`）で見ないとログ本文の英単語 "to" に当たる。
     git grep -nE -A 6 "logger\.(debug|info|warn|error)\(|console\.(log|debug|info|warn|error)\(" \
       -- packages/core/src/adapters/cloudflare apps/web/app/worker \
       | grep -E "message\.body|\bbody\b|\bpayload\b|ownerToken|owner_token|\bto:" || echo "0件"
     git grep -n "idFromName" -- packages/core/src apps/web/app
     ```
- **期待結果:**
  - 手順1: 禁止則2条（**Queue メッセージ全体をログへ出さない・載せてよいのは `event.id` と `type` まで**＝`Never log a queue message as a whole.` / **DLQ を外部の監視基盤・ログ集約先へ転送しない**＝`Never forward the DLQ to an external monitoring or log-aggregation sink.`）が運用ルールとして書かれ、`owner_token` の明示的例外の代償である（`Both are the price of one deliberate exception.`）ことが書かれている。**保証範囲は「載らない・永続化されない」であって「DO の境界を出ない」ではない**（`The guarantee is "not logged, not persisted" — it is not "never leaves the Durable Object".`）ことと、**consumer 側のログ方針を緩める根拠に使わせない**（`Do not cite the DO boundary as a reason to loosen logging anywhere on the consumer side.`）と明示されている。**DO の ID / routing key に生メールアドレス・SSO subject を使わない**（`A raw email address or an SSO subject is never used as a DO id or a routing key.`）規則がある
  - 手順2: **runbook に載っている grep がそのまま実行でき、exit / 出力が runbook の書いている期待と一致する**（違反 0 件）
  - 手順3: ログ呼び出しに `message.body` / `payload` / `ownerToken` / `to` が渡っている箇所が **0 件**（`0件` と出る）。**このパターンの検知力は確認済みである** — `logger.error("x", { ownerToken: t })` / `logger.info("y", { to: recipient })` / `logger.warn("z", { payload: message.body })` のいずれもヒットする。`idFromName` に渡る値が `dir:g{世代}:b{番号}` 形式の locator と `userId` のみで、生メールアドレスや SSO subject が渡っていない
- **確認ポイント:** **grep が「レビュー観点」だけで終わっていないこと** — AC-24 / AC-26 はどちらも「**実行できる grep のコマンド**」を要求している。コマンドが書かれていない、あるいは書かれていても走らせるとエラーになる（パスが存在しない・パターンが壊れている）場合は未達である。**dev のエラーオーバーレイは redaction 境界の外**なので秘密の非露出を `pnpm dev` の画面で判定しない、という注意書きが章9 にあることも見る（9.5 `The dev error overlay is outside the redaction boundary`）

### 11. runbook の Alarm 章と監視項目

- **対応する受け入れ基準:** AC-13 / AC-29
- **検証手段:** api
- **目的:** Alarm の多重化と再武装、遅延・重複の見分け方、fail-closed の検知とその限界、ストレージ逼迫の監視項目が書かれていることを確認する
- **手順:**
  1. ```bash
     git grep -n "relay pass\|jobs pass\|count limit\|multiplexes\|lease_until\|re-arm" -- docs/runtime_cloudflare.md
     ```
  2. ```bash
     git grep -n "Lateness\|Duplicates\|at-least-once\|fail-closed\|cross-DO sweep\|sweep-reset-tokens\|drain" -- docs/runtime_cloudflare.md
     ```
  3. ```bash
     git grep -n "quarantined\|poison\|prune\|shared by many users\|bucket\|Storage pressure" -- docs/runtime_cloudflare.md
     ```
- **期待結果:**
  - 手順1: 1 DO 1本の Alarm が relay パスと jobs パスを多重化し（7.1 の `multiplexes` の行。**現物は表名がバッククォートで囲まれている**ので、素の `multiplexes jobs and outbox_events` で grep すると当たらない）、**各パスが独立した件数上限を持つ**（`Each pass holds its own count limit`）こと、再武装の4本の最小の合成と索引で解ける形（**runnable 側だけが冗長述語を要する理由**、**索引が落ちても例外は上がらず黙って遅くなるだけで守りは EQP テストだけである**こと）、leased 行を `lease_until` で数える理由が書かれている
  - 手順2: **期限処理が遅延・重複したときの確認方法**（7.3 `Late and duplicate work`。何を見れば遅延と判別できるか＝`Lateness is what to look for instead.` / 重複は at-least-once の帰結で異常ではないこと＝`Duplicates are not a fault.` / ローカルで観測する手順と本番で観測できないこと＝`Reality: Local only.` / `In production none of this is observable`）、**fail-closed の DO は relay もしないので滞留は失われた配送ではない**こと（`It does not relay` / `That backlog is not lost delivery.`）、**fail-closed の DO の検知手段と限界（横断発見の手段が無い）**（7.4 / `There is no cross-DO sweep, in production or locally.`）、**`sweep-reset-tokens` の無条件投入の帰結**（リセット依頼を捌いた bucket は drain まで Alarm を張ったまま＝`keeps waking until the sweep drains`）が書かれている
  - 手順3: `quarantined` と `poison` が **prune 対象外で自動では減らずストレージが増え続ける**こと（8.8 の `never shrink on their own` の行）、**Identity Directory DO はバケット共有なので逼迫が同 bucket の全ユーザーに及ぶ**こと（`Identity Directory DOs are shared by many users.`）が監視項目として書かれている
- **確認ポイント:** 「fail-closed の DO を横断で見つけられる」と読める書き方になっていないか（手段は無い＝`A fail-closed DO is found by a user reporting an error, or not at all.` が正しい）。Alarm 章に**索引名を書くこと自体は正しい**（再武装の4本は本 Issue が seek にした側）が、**claim 側の索引名は書かない**（確認項目12 の確認ポイントと対）

### 12. runbook の運用値の全数表

- **対応する受け入れ基準:** AC-14 / AC-15 / AC-16 / AC-17 / AC-18 / AC-39 / AC-40
- **検証手段:** api
- **目的:** 運用値章（章12）が全フィールドを確定根拠つきで持ち、限界と帰属先が漏れていないことを確認する
- **手順:**
  1. 全フィールドが表にあること — 正本のフィールド名を列挙して runbook と突き合わせる

     ```bash
     git grep -n "^\s*[a-zA-Z]*:" -- packages/core/src/application/delivery/tuning.ts | head -40
     git grep -n "^\s*[a-zA-Z]*:" -- packages/core/src/application/identity/tuning.ts | head -30
     git grep -n "dlqRetentionMs\|publishedRetentionMs\|listQuarantinedEventsLimit\|jobsMaxRowsPerChunk\|loginLockout\|loginAttemptDecayMs\|reservationTtlMs" -- docs/runtime_cloudflare.md
     ```
  2. 制約2本とスロットル窓

     ```bash
     git grep -n "exactly two\|two delivery constraints\|throttle window\|expires_at" -- docs/runtime_cloudflare.md
     git grep -n "three delivery constraints" -- docs/runtime_cloudflare.md
     git grep -n "制約" -- spec/async/index.md | head
     ```
  3. 帯域外設定3つ

     ```bash
     git grep -n "message_retention_period\|queueMaxRetryPeriodMs\|WAF\|nothing here can observe\|cannot be read back" -- docs/runtime_cloudflare.md
     ```
  4. エクスポート上限・結果セット上限・占有時間・claim の走査

     ```bash
     git grep -n "export\|derivation rule\|#15\|result set\|not measurable\|published limits" -- docs/runtime_cloudflare.md
     git grep -n "occupancy\|getResetMailMaterials\|\*\*Date\*\*\|miniflare\|#58" -- docs/runtime_cloudflare.md
     git grep -n "Scanning\|Sorting\|runnable set\|bounded" -- docs/runtime_cloudflare.md
     ```
  5. **claim 側の索引名が書かれていないこと**

     ```bash
     git grep -n "jobs_completed_idx\|outbox_completed_idx\|jobs_runnable_idx\|outbox_runnable_idx" -- docs/runtime_cloudflare.md
     ```
- **期待結果:**
  - 手順1: `DELIVERY_TUNING_DEFAULTS` と `IdentityTuning` の**全フィールド**が確定根拠つきで表にある（正本のフィールド列挙と runbook の表が1対1）。**読み手がまだコードに無い値**（スロットル窓 / エクスポート上限 / レート制限）は置き場所（モジュール・型・フィールド名）と受け取る Issue が明記されている
  - 手順2: **配送の制約は2本で全数**（12.3 `There are exactly two, and that is all of them.`）、**スロットル窓の制約はその外側の別の1本**（`The throttle window's constraint is a third value, and it is outside this pair.`）と書かれている（**「3本」と書いていない** — 2本目の grep `three delivery constraints` が **0 件**であることで判定する。12.4 の窓の不等式にも `the third value named in 12.3, not a third delivery constraint` と射程が書かれている）。スロットル窓は**長さと窓行の `expires_at` の猶予の両方が確定値**で、**単一の設定値を2層が読む**規則と置き場所が書かれている。実値が `createDeliveryTuning` の検証を通ることは確認項目4 の手順4 で担保される
  - 手順3: 観測できない帯域外設定3つ（DLQ の `message_retention_period` / `queueMaxRetryPeriodMs` の実挙動 / WAF）が**1箇所に集められ**（章5 `Out-of-band settings nothing here can observe`）、**`message_retention_period` が縛るのは未配送分であって DLQ 滞在時間ではない**（`does not bound how long a message sits in the DLQ.` の行）という限界が並記されている
  - 手順4: エクスポート上限は**数値ではなく導出規則が確定**（11.1 `The derivation rule is settled; the number is not`）し、数値の確定が **#15** に帰属すると書かれている。1クエリの結果セット合計サイズ上限が「**実測不能（`not measurable from this repository`）・出典は公式ドキュメント（`Cloudflare's published limits`）・この値に依存する設計は現時点で無い（`no design here depends on it today`）**」として 12.6 に1節ある。バケット共有 DO の占有時間の**実測値・計測条件（`Conditions` — miniflare / ローカル / 何の1呼び出しか）・計測日（`Date`）**が 12.7 に記録され、**判断（#58 の差し戻し条件）は行わない**（`This is recorded as material, and no judgement is drawn from it.`）と明記されている（**計測が成立しなかった場合は、成立しなかった理由と代わりに残した材料が同じ節にある**。`None` として省略されていない。現物は `Limit — the per-call figures are at the instrument's floor.` が該当する）。claim 側について**走査量が実行可能集合に比例する（`Scanning is proportional to the runnable set itself.`）/ ソート対象は実行可能集合 ∧ due の件数（`Sorting is over "runnable ∧ due"`）/ どちらも件数上限では有界にならない（`Neither is bounded by ...`）/ 再武装を seek にしても1起床のコストは backlog サイズから独立しない（`One wake-up is not independent of backlog size.`）**の4点が 12.5 に書かれている
  - 手順5: **章12（とくに 12.5 の claim の記述）に索引名が1つも現れない。** ヒット自体は 0 件にならない — **判定はヒット行が章12 の中かどうかで行う**。章12 の外の正当なヒットは2種類あり、どちらも本 Issue が正しくした側である: (i) **Alarm 章（章7）の再武装4本の注記**に付く `jobs_runnable_idx` / `outbox_runnable_idx`、(ii) **8.3 / 8.5 の keyset カーソルの根拠**として挙がる `outbox_completed_idx` / `jobs_completed_idx`（「`(status, completed_at)` なのでソートが要らない」という説明）。実測は4件で、内訳はこの2種類だけである
- **確認ポイント:** **「配送の運用値の制約は3本」と書いたら spec の全数宣言（`spec/async/index.md:121-126`）が壊れる。** これが本項目で最も壊しやすい点である。手順5 で claim 側に索引名を書くのも誤り — 現状の索引選択は `spec/database/index.md:457` / `:1026` の断定と食い違っており、扱いは追跡 Issue の持ち分なので、**確定形として誤った索引名を刻まない**（ADR-021）

### 13. runbook の PITR とデータライフサイクル

- **対応する受け入れ基準:** AC-30
- **検証手段:** api
- **目的:** PITR の必須ステップと実行順序、および `spec/` が委ねている4点（承認・監査 / `reset_request_windows` / rotation checkpoint / 退会済みアカウントへの禁止）が揃っていることを確認する
- **手順:**
  1. ```bash
     git grep -n "PITR\|Retention\|session_epoch\|ai_client_connections\|password_reset_tokens\|failed_attempts\|next_attempt_allowed_at" -- docs/runtime_cloudflare.md
     ```
  2. ```bash
     git grep -n "Approving\|audit\|withdrawn\|reset_request_windows\|claimWindow\|checkpoint\|retirement\|transfer" -- docs/runtime_cloudflare.md
     ```
  3. ```bash
     git grep -n "owner_token\|rolls back\|publishes them again\|the correct order" -- docs/runtime_cloudflare.md
     ```
- **期待結果:**
  - 手順1: PITR の**保持期間**と手順、**必須ステップ4つ**（`session_epoch` の前進 / `ai_client_connections` の全件 `revoked` / `password_reset_tokens` の全行削除 / `failed_attempts` の 0 化と `next_attempt_allowed_at` のクリア）、復旧単位は DO 1個であること（`The unit of recovery is one DO.`）、対象を発見する手段ではないこと（`PITR finds nothing.`）が書かれている。**対象の表が未実装なので実体は `Reality: None ([#81])`** として記録されている
  - 手順2: (a) **PITR 実行そのものの承認・監査の実体**（11.3 `(a) Approving and auditing the restore itself.` — 誰が承認し何を監査記録に残すか。**退会済みアカウントへの実行が承認手続きの対象であることとは別項**として書かれている＝`The withdrawn-account case in (d) is a ban with its own exception, approved on stricter terms.`）、(b) **`reset_request_windows` も巻き戻ること**（`rolls back as well, and its effect does not depend on ordering.` — `claimWindow` が同じ窓で `true` を返して未使用トークンの全置換と2通目の発行を招く。表そのものが未実装なので実体は `Reality: none — the table is unimplemented` + #12 のリンク）、(c) **PITR で復元した bucket の checkpoint は無効として扱い、移送を再駆動してから退役を判定する**（`treat any checkpoint on a restored bucket as invalid, re-drive the transfer for that bucket, and only then judge retirement` — **退役デプロイの直前に checkpoint を再読することも同じ手順に含まれる**＝`Re-read the checkpoints immediately before the retirement deploy`）、(d) **退会済みアカウントへの PITR は禁止**（`(d) PITR against a withdrawn account is forbidden.` — 退会が保持窓の経過まで不可逆でないこと（11.2）が理由。例外は (a) より厳しい条件で承認する＝退会取り消しを**別の決定として別に記録**する / 退会を実行した operator はどちらの役も務めない / **30 日の窓は自動で閉じ、閉じ方は一方通行なので窓の中で決めなければ却下と同じ**）— の**4点**が揃っている（リード文が `Four further points the specs leave to operations:`）
  - 手順3: **PITR が配送と `owner_token` も巻き戻すこと**（`PITR also rolls back delivery.` / `rolls back too.` の行 — 現物は `**\`owner_token\` rolls back too.**`）と、必須ステップ・再配送の**実行順序**（`then let the Alarm fire` … `This is the correct order.`）が書かれている
- **確認ポイント:** **(c) 以外の rotation の運用実体（移送の実行前承認・監査様式・チャンクサイズ / デプロイ順序 / 同時漏えい時の順序 / 旧 bucket 宛リンク失効の告知 / ローテーション経路の到達制御）を本 Issue で書いていないこと** — これらは **#67** の持ち分であり、章10 の表の脚注で委譲されている（ADR-023）。実行順序が書かれていないと「同じリセットリンクが再送される」窓が残る

### 14. runbook のマニュアルテスト前提手段とレート制限

- **対応する受け入れ基準:** AC-32 / AC-33
- **検証手段:** api
- **目的:** `spec/manual-tests/` が前提とする手段が**ファイル横断で全数**列挙され、3値の判定規則が1箇所にあること、レート制限の記録が正しい位置にあることを確認する
- **手順:**
  1. 出典側の全数を数える

     ```bash
     ls spec/manual-tests/
     git grep -n "前提\|手段" -- spec/manual-tests | head -40
     ```
  2. runbook 章13

     ```bash
     git grep -n "Available\|Local only\|None (\[#" -- docs/runtime_cloudflare.md | head -40
     git grep -n "Marker | Meaning\|can this be run against production today\|not decided by whether code exists\|not lowered because a later step is blocked" -- docs/runtime_cloudflare.md
     git grep -n "shared by all users\|no shared database\|does not advance the queue\|at-least-once\|more than once" -- docs/runtime_cloudflare.md
     ```
  3. レート制限（9.4）

     ```bash
     git grep -n "WAF\|rate limit\|#18\|checklist" -- docs/runtime_cloudflare.md
     ```
- **期待結果:**
  - 手順1・2: 章13（`## 13. What manual testing needs, and what exists`）に手段が**全数**列挙され、`Reality` 列がそれぞれ **`Available` / `Local only` / `None ([#NNN])`** のいずれかで埋まっている。**3値の判定規則**が冒頭の `## How to read this document` に**1箇所**だけあり、`Marker | Meaning` の表（`Available` = 本番で今日実行できる / `Local only` = `pnpm dev` / `pnpm preview` では実行できるが本番では手段が無い / `None (#N)` = どちらでも実行できず #N が引き取る）と、2つの注意（`The marker is not decided by whether code exists.` / `The marker is not lowered because a later step is blocked.`）が書かれている。出典が `spec/manual-tests/` の**全ファイル**であり、**ファイル横断で重複を畳んだうえで全数を出した**ことが章13 の導入文（`Enumerated from **every file under \`spec/manual-tests/\`**` … `with duplicates folded across files`）に書かれ、そこに並ぶファイル名が手順1 の `ls` の結果と一致する。`settings.md` / `timeline.md` の過去日付メモのシード投入 / `trash.md` の `purge_after` が過去の状態を作る手段と `purge-trash` の強制発火（章13 の行1・2・5）も落ちていない。章13 末尾の3点（`There is no shared database to reach for` / `Fast-forwarding the DO does not advance the queue` / `Delivery is asynchronous and at-least-once.` … `expect the same email more than once` … `A duplicate is not a bug`）が書かれている
  - 手順3: 9.4 `Per-origin rate limiting` に運用として何を置くかが `Paths` / `Key` / `Window` の表で記録され、**実体が `Reality: None ([#18])` であること**と、**デプロイ前チェックリストの必須手順には置かない理由**（`This is deliberately not on the pre-deploy checklist.`）が書かれている
- **確認ポイント:** **配送 / account 側の手段に寄せて全数を出していないこと** — 出典は `spec/manual-tests/` の全ファイルであり、`settings` / `timeline` / `trash` の手段が落ちやすい。**実体が `None` の手段を省略していないこと**（省略は「手段がある」と同じ誤読を招く）

### 15. 全数ゲート — docs の D1 era 検出語 / 委任対応表 / spec の全数宣言

- **対応する受け入れ基準:** AC-2 / AC-41
- **検証手段:** api
- **目的:** 「委任を全数で閉じ、かつ全数宣言を伸ばしていない」ことを機械的に確認する
- **手順:**
  1. D1 era の検出語（英語の実在形）

     ```bash
     git grep -in "processed_events\|relay worker\|pruner\|dlq worker" -- docs
     ```
  2. 正当な D1 ヒットのホワイトリスト

     ```bash
     git grep -c "D1" -- docs
     git grep -n "docs/test.md\|backend_implementation_example" -- docs/runtime_cloudflare.md
     ```
  3. 委任対応表

     ```bash
     git grep -c '^| [0-9]\+ | `spec/' -- .thread/38/research.md
     git grep -n "AC-\|本 Issue の委任ではない" -- .thread/38/research.md | head -60
     ```
  4. spec の全数宣言（確認項目3 の手順7 と併せて読む）

     ```bash
     git diff --numstat $(git merge-base main HEAD) -- spec/ \
       | awk '$1!=$2{print "MISMATCH:",$0; bad=1} END{if(!bad) print "OK: all files insertions == deletions"}'
     ```
- **期待結果:**
  - 手順1: ヒットが **`docs/runtime_cloudflare.md` に載っているこの grep コマンドの行 1 件だけ**であること（章1 が staleness チェックとして本文に書き下ろしたコマンドが、自分自身の 4 語を含むため必ず1件当たる。runbook 側にも `# expected: exactly one hit — the line of this command itself, in this file.` と書かれている）。**それ以外のヒットが 0 件**であればよい。**行番号では判定しない**（本文の増減で動く）— 判定は「ヒット行が `docs/runtime_cloudflare.md` の当該コマンド行のみか」で行う。着手前は 0 件で、増えた1件は runbook 自身のコマンド行である。ゲートの意図は変わらず、**D1 era の記述を書き下ろしで持ち込まないこと**である
  - 手順2: `docs/` 配下の `D1` ヒットのうち、**`docs/test.md` の D1 テストプロジェクトの記述と `docs/backend_implementation_example.md` の D1 アダプターの言及**が、**具体名つきのホワイトリスト**として根拠つきで runbook に記録されている（`D1` 単独は判定に使えないため）
  - 手順3: **委任元（ファイル:行）→ 対応 AC** の対応表が `research.md` にあり、**全行に AC 番号か「本 Issue の委任ではない」理由のどちらかが入っている**（空欄が1行も無い）。**行数は 57 行**（`#` 1〜57）で、同じ節の集計表（AC が受け取った **50** + 本 Issue の委任ではない **7**）と一致する。**判定はこの2つの一致だけで行う** — `research.md:87` が記録している `git grep` の和集合の行数（記録時 62 行、うち誤検出5行を除いて 57）は**調査時点の記録であって再走行の期待値ではない**。`spec/` の文言が動けば和集合は動くので、**再走行して 62 でなくても不一致ではない**（本 PR の途中でも `spec/database/index.md` の訂正で1つ減り、`spec/usecases/identity.md` の訂正で1つ増えて 61 と 62 の間を動いた）。`research.md` は着手時点の記録として正しいので直さない
  - 手順4: `OK: all files insertions == deletions`（確認項目3 手順7 と同じ不変量。ADR-034）で、maintenance 経路の全数列挙・3類型の全数表・配送の制約2本・索引一覧・`spec/inventory/test.md` の台帳総数の**いずれも行数が変わっていない**
- **確認ポイント:** 手順3 は**目視の確認が要る**（空欄と「—」の区別がつかない形で埋めていないか）。委任は `spec/` に literal `#38` を持たない脱番号化された形なので、`git grep "#38" -- spec` が 0 件であること自体はゲートにならない

### 16. `CLAUDE.md` の突き合わせ表（14項目）

- **対応する受け入れ基準:** AC-36
- **検証手段:** api
- **目的:** 14項目が1つずつコードと突き合わされ、**項目単位で**結果が記録されていることを確認する（差分ゼロでも記録が残ることが要件である）
- **手順:**
  1. ```bash
     git grep -n "一致\|是正" -- .thread/38/progress.md
     ```
  2. ```bash
     git diff $(git merge-base main HEAD) -- CLAUDE.md
     ```
  3. ```bash
     git grep -n "try / catch\|broad" -- CLAUDE.md
     ```
- **期待結果:**
  - 手順1: 突き合わせ表に **14 行**ある（「Reference runtime」のエントリポイント2項目 / 「Key concepts」5項目 / 「Asynchronous execution contract」7項目）。各行が「一致」または「是正（差分の内容）」のどちらかで埋まっている
  - 手順2: 乖離があった項目だけが `CLAUDE.md` に反映されている（差分ゼロなら差分なしでよい）
  - 手順3: **broad `try / catch` の許可箇所リストが着手前と同一**（**#76** の持ち分なので触らない）
- **確認ポイント:** **差分ゼロでも表が残っていること** — 記録が無いと「突き合わせた結果一致」と「突き合わせていない」が区別できない。これが AC-36 の核心である。表が「全項目一致」の1行にまとめられていたら未達（項目単位でない）

### 17. `README.md` が実態と一致する

- **対応する受け入れ基準:** AC-35
- **検証手段:** api
- **目的:** README の暫定参照が消え、D1 / #73 / migration の記述が実態に合っていることを確認する
- **手順:**
  1. ```bash
     git grep -n "#38\|#73\|#79" -- README.md
     ```
  2. ```bash
     git grep -n "legacy \`users\`\|D1\|db:migrate\|db:apply\|db:execute" -- README.md
     ```
  3. ```bash
     git grep -n "pnpm start\|pnpm preview\|APP_URL" -- README.md
     ```
  4. `pnpm db:migrate` が起動に必要かを実測して README の記述と突き合わせる（`rm -rf apps/web/.wrangler/state` のあと `pnpm db:migrate` を**打たずに** `pnpm dev` を起動し、確認項目18 のトップページとサインアップが通るか）
- **期待結果:**
  - 手順1: **`#38` が 0 件**（着手前は3件 — `:55` / `:81` / `:126`）。`pnpm start` の非起動と **request Worker のデプロイ不可が #73 として1箇所にまとまっている**。D1 の残存状況が **#79** への参照つきで書かれている
  - 手順2: `:51` の「D1 carries the legacy `users` path only」が実態（**binding は残るがランタイムの読み手はゼロ**・撤去は #79）へ直っている。Database migrations 節が **DO の lazy migration + 残存 D1 の2本立て**になり、**per-stage の D1 スクリプトは Pulumi が作らない名前を指しており動かない**ことが #79 付きで書かれている。Quick Start の `pnpm db:migrate` の位置づけが手順4 の実測結果と一致する
  - 手順3: `pnpm preview` / `pnpm start` の **`APP_URL` が 3000 固定なのでポートがずれ、`og:url` / canonical が食い違う**という注記がある。`docs/runtime_cloudflare.md` への参照が「未執筆」ではなく**通常の参照**になっている
  - 手順4: 実測結果が README の記述と一致する
- **確認ポイント:** 「`docs/runtime_cloudflare.md` holds no deployment steps of its own until #38 …」のような**暫定表現が1つも残っていないこと**。手順4 は README を推測で書かないための実測であり、結果がどちらでも構わないが**書いてある内容と一致していること**が判定である

### 18. 実機 — 2 Worker の起動、DO binding の解決、preview と `pnpm start` の実挙動

- **対応する受け入れ基準:** AC-1 / AC-4 / AC-35
- **検証手段:** browser
- **目的:** runbook 章1・2 が書く2 Worker 構成が実際に boot し、request Worker → Durable Object の往復が成立すること、README が書く `pnpm preview` / `pnpm start` の挙動が実物と一致することを確認する
- **手順:**
  1. ```bash
     rm -rf apps/web/.wrangler/state
     pnpm dev
     ```
  2. ブラウザで `http://localhost:3000/` を開き、**到達先の画面**が描画されることを見る（未認証なのでリダイレクトされる）

     ```bash
     curl -sI http://localhost:3000/
     curl -s -o /dev/null -w 'login HTTP:%{http_code}\n' http://localhost:3000/login
     ```
  3. 診断エントリで DO への往復を確認する

     ```bash
     curl -s 'http://localhost:3000/__diagnostics/schema-version?locator=dir:g1:b0'
     ```
  4. `pnpm dev` を止め、ビルド出力側で同じことを見る

     ```bash
     pnpm build
     pnpm preview
     ```

     起動ログに出た URL をブラウザで開き、同じ診断エントリを叩く
  5. `pnpm preview` で開いたページの HTML ソースから `og:url` / canonical の URL を読み、**ブラウザのアドレスバーのポートと一致するか**を見る
  6. ```bash
     pnpm start
     ```
- **期待結果:**
  - 手順1: **起動ログは Worker 名も binding 一覧も `auxiliaryWorkers` の文字列も出さない**ので、それらを探さない。ログで見るのは次の3点だけである — (a) `Using secrets defined in .dev.vars` が **2回**出る（`.dev.vars` を読む Worker が2つある＝request Worker と state Worker がどちらも立ち上がっている）、(b) `➜  Local:   http://localhost:3000/` が出て dev サーバーが待ち受けている、(c) **エラー行が無い**（`inputValidator() is deprecated` の警告は既存のもので、本 Issue とは無関係）。**binding が解決していることの証拠はログからは取れない — それは手順3 で取る**
  - 手順2: **`/` は未認証だと `307` で `location: /login?redirect=%2F` へリダイレクトする**（既存の挙動であり、本 Issue の変更とは無関係）。`/login` が **200** で、見出し「ログイン」とメールアドレス／パスワードの入力欄を持つ画面が描画される
  - 手順3: `{"locator":"dir:g1:b0","schemaVersion":null}`（診断はゲートを通らないので初期化しない）。**エラーにならないこと自体が cross-Worker binding が繋がっている証拠である**
  - 手順4: `pnpm preview` が起動し、同じ診断エントリが同じ形で返る
  - 手順5: **`APP_URL` が 3000 固定なので、`preview` のポート（3000 以外）とページ内の `og:url` / canonical が食い違う** — README の注記どおりであること
  - 手順6: **起動に失敗する。** `wrangler` が `#tanstack-start-entry` / `#tanstack-router-entry` / `tanstack-start-manifest:v` を解決できない旨のエラーが出る（**#73**。runbook 章14 と README の記述と一致する）
- **確認ポイント:** **手順3 が本命である** — 画面の描画（ログイン画面へのリダイレクトを含む）だけなら DO を1度も叩かずに成立しうるので、「画面が出た」ことを2 Worker 構成の証拠にしない。同じ理由で、**起動ログに Worker 名や binding が現れないこと自体を FAIL にしない**（ログはそれらを出さない）。手順6 は**失敗することを確認する手順**であり、成功したら #73 が解消したことになるので runbook 章4・14 と README の記述を見直す必要がある（本 Issue の前提が変わる）

### 19. 実機 — ローカル DO 状態の破棄・再初期化と DO 内データの直読み

- **対応する受け入れ基準:** AC-27 / AC-20 / AC-28
- **検証手段:** browser
- **目的:** runbook 章6 が書く「ローカル DO 状態の破棄」と「DO 内データの確認方法」が実際にそのとおり動くこと、**索引定義を変えたときに破棄が必須である**こと、そして**migration ゲートを通す操作まで踏まないと業務表が現れない**ことを確認する
- **手順:**
  1. ```bash
     rm -rf apps/web/.wrangler/state
     pnpm dev
     ```
  2. DO ファイルの一覧を取り、この時点の中身を見る

     ```bash
     ls apps/web/.wrangler/state/v3/do/
     for f in apps/web/.wrangler/state/v3/do/*/*.sqlite; do
       echo "== $f"; sqlite3 "$f" ".tables"; sqlite3 "$f" "SELECT name FROM __miniflare_do_name";
     done
     ```
  3. ブラウザで `http://localhost:3000/signup` からアカウントを1つ作る（**migration ゲートを通す操作**）
  4. 手順2 のコマンドをもう一度実行する
  5. 索引定義を実物から読む

     ```bash
     for f in apps/web/.wrangler/state/v3/do/*/*.sqlite; do
       sqlite3 "$f" "SELECT name, sql FROM sqlite_master WHERE type='index' AND name LIKE '%_idx'";
     done
     ```
  6. runbook 章6 に載っている逆引きコマンドをそのままコピーして実行する
- **期待結果:**
  - 手順2: **正常な状態が2つあり、どちらでも良い** — (a) **`<hash>.sqlite` が1つも無い**（`rm -rf` 直後の既定。クラスごとのディレクトリと `metadata.sqlite` だけが作られ、`metadata.sqlite` は `_cf_ALARM` しか持たないので `SELECT name FROM __miniflare_do_name` は `no such table: __miniflare_do_name` を返す）、(b) `<hash>.sqlite` があっても **`__miniflare_do_name` しか持たない**（`_meta` も業務表も無い）。(b) の場合 `SELECT name FROM __miniflare_do_name` は **`idFromName` に渡した locator をそのまま返す**（Identity Directory 側は `dir:g1:b0` 〜 `dir:g1:b15` のうち **stub が選ばれた bucket のもの**、`UserDataDurableObject` 側は userId そのもの）。**どちらも異常ではない** — runbook 章6「Reading what is inside a DO」がこの2状態を「damage に見えるが damage ではない」として書いている
  - 手順4: **業務表は2つの DO ファイルに分かれて現れる**（1ファイルに揃うことはない）。Identity Directory 側に `credential_mappings` / `jobs` / `outbox_events` / `_meta`、User Data 側に `account` / `user_settings` / `credential_locators` / `operations` / `jobs` / `outbox_events` / `_meta`（どちらも `__miniflare_do_name` を併せ持つ）。`metadata.sqlite` は miniflare 自身のもので `_cf_ALARM` しか持たない — **これを「業務表が無い」の根拠にしない**
  - 手順5: **`jobs_lease_idx` が `(status, lease_until) WHERE status = 'running'`、`outbox_lease_idx` が `(status, lease_until) WHERE status = 'publishing'`** — 新定義が張られている
  - 手順6: **runbook のコマンドがそのまま動き、hash → locator の逆引き表が作れる**。表に現れるのは **stub が選ばれた bucket のぶんだけ**で、**個数は判定条件ではない** — サインアップ1回なら Identity Directory 側は **1行**（どの bucket かはメールアドレスの hash 次第なので固定しない。観測例は `dir:g1:b12`）、User Data 側は userId 1行。16行を期待しない（全 bucket が埋まるにはアカウントが多数要る）。`metadata.sqlite` の行は **名前が空欄**で出るのが正常である（`__miniflare_do_name` を持たないため。`2>/dev/null` がエラーを捨てている）
  - runbook 章6 に、**限界は本番側にある**（ファイルに触れる手段が無く、得られるのは `read-schema-version` が返す1値だけ）と書かれている
- **確認ポイント:** **手順1 の `rm -rf` を飛ばすと、既存 DO は作られたときの索引定義のまま残る**（旧定義で作られていれば手順5 は `(lease_until)` のみを返す） — 初期化済みの DO は `schema_version = 1` を持つので migration ゲートが v1 の step を読み飛ばし、編集後の DDL がそもそも発行されないためで（`CREATE INDEX IF NOT EXISTS` は初回適用を再実行可能にするためのものであって、定義変更を運ぶものではない）、これが AC-27 が破棄手順を必須と書く理由そのものである（エッジケース3）。**手順3 を飛ばして手順2 の結果だけで「業務表が無い」と判定しない** — DO は作られただけの状態も、ファイルがまだ1つも無い状態もありうる（ADR-022）。runbook が「逆引きできない」と書いていたら誤りである（ローカルでは作れる）

---

## エッジケース・異常系

### 1. #73 と未実装により実機確認できないものの全数

- **検証手段:** api
- **目的:** 本計画で**確認できない**ものを全数で固定し、「確認しなかった」と「確認できない」を取り違えないようにする。**既知の限界そのものの正本は runbook 章14 であり、ここが持つのは本計画における確認可否の判定だけである**
- **手順:**
  1. 下表の7項目が、根拠つきで確認対象から外れていることを確認する
  2. runbook 章14 に同じ限界が Issue 番号つきで書かれていることを確認する

     ```bash
     git grep -n "#73\|#79\|Known limits\|Tracked in" -- docs/runtime_cloudflare.md
     ```
- **確認できない対象と根拠:**

  | 対象 | 不可の根拠 | 関連 AC |
  |---|---|---|
  | deploy 手順一式（`deploy:<stage>` / `deploy:<stage>:all`） | **#73**（request Worker が bundling で落ちる） | AC-6 |
  | `wrangler secret put` の実行結果 | #73（デプロイ先が無い） | AC-23 |
  | `wrangler queues update` / `wrangler queues info` | Pulumi のどのスタックも `up` されていない（`Pulumi.{staging,production}.yaml` が `REPLACE_WITH_CF_ACCOUNT_ID` のまま） | AC-15 |
  | operator 到達経路と maintenance RPC | **未実装**（ADR-015 / ADR-016。到達手段が存在しない） | AC-12 / AC-38 |
  | DLQ の再駆動 | **存在しない**（`handleDlqBatch` が全件を無条件に ack する。ADR-019） | AC-10 |
  | PITR 必須ステップ | 対象の表（`session_epoch` / `ai_client_connections` / `password_reset_tokens` / `reset_request_windows`）が**未実装** | AC-30 |
  | バケット共有 DO の本番負荷 | 計測は miniflare 上のローカル値のみ（ADR-014） | AC-39 |

- **期待結果:** 上記7項目について、runbook 側では**実体3値と Issue 番号**が書かれ（確認項目6〜14 で観測済み）、本計画では実機手順を持たない。手順2 で章14（`## 14. Known limits and where they are tracked` の `Limit | Tracked in` 表）に #73 / D1 の残存（#79）/ operator 到達経路の不在（#80）/ DLQ 再駆動の不在（#83）/ PITR 手段の不在（#81）/ シード投入の不在（#82）/ 複数 operator の識別不可（#80）が列挙されている
- **確認ポイント:** **確認できないことの穴埋めに、確認のためだけの経路を作らないこと**（`spec/database/index.md` の「書き込み口の無い表はアダプター所有」規則を確認手段が破る）。必要なら次の Issue が operator 経路として一括で作る

### 2. runbook に実体のない手順が書かれていないこと

- **検証手段:** api
- **目的:** 本 Issue の品質の中心は「実体が無いことを誤魔化さない」ことである。**実体があるかのように書かれた手順が1つも無い**ことを、逆向きに（禁止側から）確認する
- **手順:**
  1. 実体3値の並記漏れを探す — 手順を持つ節を通しで読み、各節に `Available` / `Local only` / `None ([#NNN])` のいずれかが並記されていることを見る
  2. ```bash
     git grep -n "re-driv\|Re-driv" -- docs/runtime_cloudflare.md
     git grep -n "as appropriate\|as needed\|if necessary\|where appropriate\|depending on your environment\|manually if needed" -- docs/runtime_cloudflare.md
     git grep -n "what a spec says\|divergence\|disagrees with what\|assertion is currently false" -- docs/runtime_cloudflare.md
     ```
- **期待結果:**
  - 手順1: 手順を持つ節に**実体3値が漏れなく並記**されている。**実体が `None` の手順が省略されていない**
  - 手順2: `re-driv` のヒットのうち**手順として書かれているものは `requeue-quarantined-event`（8.4）/ `requeue-poisoned-job`（8.5）と PITR 後の移送の再駆動（11.3 の `re-drive the transfer for that bucket`）に限られる**。DLQ の文脈のヒット（8.6 の `"re-drive the DLQ" both describe things that do not happen here` / 章13 の行17 `the operation does not exist` / 章14 の `Re-driving the DLQ does not exist`）は**すべて「存在しない」と #83 を言う否定文であり、手順ではない**。曖昧な逃げ文句が **0 件**。乖離の記述のヒットは**冒頭の読み方の規約（`This document records what is, not the gap between what is and what a spec says.`）と、Issue 番号つきで追跡していると明記した3箇所（8.6 の #83 / 12.6 付近の #84 / 章14 の #84 行）に限られ、Issue 番号を持たない「spec はこう言っているが実装はこうである」という記述が 0 件**（書いてよいのは実体3値と Issue 番号への参照だけ）
- **確認ポイント:** 8.6 に**手順としての** `re-drive` が現れたら **AC-10 が未達**である（「存在しない」と書く否定文は可）。Issue 番号を持たない乖離の記述は `CLAUDE.md` が禁じる書き方（「実装が規則に追いついていない箇所は閉じるか Issue で追跡し、docs に記録しない」）に当たる

### 3. `rm -rf` を忘れたときの偽陰性の切り分け

- **検証手段:** browser
- **目的:** 索引定義を変えたのに旧 state を持ったまま起動すると**旧定義のまま動く**ことを実際に踏み、その症状を runbook の記述と突き合わせる
- **前提（手順が変わった理由）:** **確認項目19 のあとの state では再現しない。** その state は `rm -rf` の直後に**新定義で**作られているので、「旧定義を抱えた DO」がそもそも存在しない。再現には**旧定義で作られた state** が要るので、本 Issue が変えた DDL を merge-base の版へ一時的に戻して state を作るところから始める（`plan.ts` の差分は**索引 DDL の文字列2本と JSDoc だけ**で、型も export も動かないので dev はそのまま起動する）
- **手順:**
  1. 旧定義に戻す

     ```bash
     git checkout $(git merge-base main HEAD) -- packages/core/src/adapters/cloudflare/schema/plan.ts
     grep -n "lease_idx ON" packages/core/src/adapters/cloudflare/schema/plan.ts
     ```
  2. 旧定義で state を作る

     ```bash
     rm -rf apps/web/.wrangler/state
     pnpm dev
     ```

     ブラウザで `http://localhost:3000/signup` からアカウントを1つ作る（**migration ゲートを通す操作**）
  3. 確認項目19 手順5 の `sqlite3` コマンドで索引定義を読む
  4. `pnpm dev` を止め、新定義へ戻す

     ```bash
     git checkout HEAD -- packages/core/src/adapters/cloudflare/schema/plan.ts
     git status --short   # plan.ts に差分が残っていないこと
     ```
  5. `.wrangler/state` を**残したまま** `pnpm dev` を再起動し、手順2 で作ったアカウントでログインする（ゲートを通す）。手順3 と同じコマンドで索引定義を読む
  6. `rm -rf apps/web/.wrangler/state` → `pnpm dev` → 新規サインアップ → 手順3 と同じコマンドで索引定義を読む
- **期待結果:**
  - 手順1: `grep` が出すのは**旧定義**（`ON jobs (lease_until)` / `ON outbox_events (lease_until)`）だけである
  - 手順3: 作られた DO の索引が旧定義（`jobs_lease_idx ... ON jobs (lease_until) WHERE status = 'running'` / `outbox_lease_idx ... ON outbox_events (lease_until) WHERE status = 'publishing'`）である
  - 手順5: **新しいコードで起動してログインしても索引定義は旧定義のまま**である。**これが症状であり、エラーも警告も出ない**（初期化済み DO は `schema_version = 1` を持ち、ゲートが v1 の step を読み飛ばすため、編集後の DDL がそもそも発行されない）
  - 手順6: **新定義**（`(status, lease_until)`）になる — 破棄しない限り変わらないことの対照になる
  - 症状の理由が runbook 章6 に書かれている

    ```bash
    git grep -n "mandatory after any index-definition change" -- docs/runtime_cloudflare.md
    git grep -n "the gate skips every step whose" -- docs/runtime_cloudflare.md
    ```
  - 同じ主張がコード側でも担保されている — migration ゲートが版比較で `step.apply` を読み飛ばす

    ```bash
    git grep -n "step.version <= meta.schema_version" -- packages/core/src/adapters/cloudflare/migrationGate.ts
    ```
- **確認ポイント:** この症状は**エラーとして現れない**（黙って旧索引のまま動く）。「動いているから正しい」と判断しない。**手順1 と手順4 の `git checkout` は必ず対にして戻す** — 戻し忘れたまま以降の確認項目を回すと、出荷ファイルの全数（「既存機能への影響確認」の `git diff --name-only`）まで狂う。**旧定義の state を作らずに確認項目19 のあとの state で手順5 を踏むと新定義が返るが、それは症状の不在ではなく再現の失敗である**（切り分け手順自体の偽陰性）。なお**EQP テストの赤/緑はこの state と無関係である**（エッジケース4）

### 4. EQP テストの赤/緑をローカル state のせいにしない

- **検証手段:** api
- **目的:** 確認項目2 のテストが `apps/web/.wrangler/state` を1バイトも読まないことを確認し、赤の原因究明が state 探しへ迷い込まないようにする
- **手順:**
  1. ```bash
     git grep -n "persist\|miniflare" -- vitest.config.do.ts
     ```
  2. `.wrangler/state` を残したまま `pnpm test:integration` を実行し、次に `rm -rf apps/web/.wrangler/state` してから同じコマンドを実行する
- **期待結果:**
  - 手順1: `miniflare.persist` の設定が**無い**（DO プールはメモリ上に DO を作る）
  - 手順2: **2回の結果が同一**（テストは state を読まない）
- **確認ポイント:** 結果が変わったら前提（3周目 arch S-001）が崩れているので、確認項目2 の判定根拠と runbook 章6・7 の記述を見直す

---

## 既存機能への影響確認

- **索引定義の変更（`schema/plan.ts`）** — `jobs_lease_idx` / `outbox_lease_idx` の定義が `(lease_until)` から `(status, lease_until)` へ変わる。**索引の本数・テーブルの本数・列数は変わらない**ので `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts`（7テーブル / 7索引と列数のピン留め）は緑のままであるべき。ここが赤になったら索引を増減させている。**`schema_version` を動かしていないこと**も同ファイルで担保される（確認項目1 / 19）。
- **`schema.integration.test.ts:51-53` のコメント** — 「each of its four statements is a seek only because they exist」は**現状偽であり、C1 後もそのままでは正確にならない**。射程つきの形（lease 側は索引定義が、runnable 側は冗長述語が seek を成立させる）へ書き替わっていることを `git diff $(git merge-base main HEAD) -- packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts` で確認する（確認項目2）。
- **Alarm 再武装（`alarmSchedule.ts`）** — 既存の `nextAlarmTime` / `rearm` の振る舞いテストが同じファイルにある。**4本の返す値（最小の合成結果）は変わらず、選ばれる索引だけが変わる**のが正しい。値が変わったら冗長述語の付け方を誤っている（`AND status = 'pending'` は runnable 側の部分述語 `status IN ('pending','running')` の内側であって、絞り込みを変えない）。`jobRunner.integration.test.ts` / `outboxRelay.integration.test.ts` / `unitOfWork.integration.test.ts` / `migrationGate.integration.test.ts` も併せて緑であること（確認項目1・2）。
- **運用値の JSDoc 変更（`delivery/tuning.ts` / `identity/tuning.ts` / `delivery/types.ts`）** — **値を1つも動かさない**ので `delivery/__tests__/tuning.test.ts`（制約検証）と `identity/__tests__/tuning.test.ts`、および `apps/web/app/worker/cloudflare/__tests__/wranglerConfig.test.ts`（`.tpl` ヘッダの `--message-retention-period-secs 600` と `dlqRetentionMs / 1000` の突き合わせ）はすべて緑のままであるべき。ここが赤になったら値を動かしている（ADR-019 違反。確認項目4）。
- **`durableObject.integration.test.ts` の `#38` コメント2件** — 書き替えるのはコメントだけで**テストの構造は変えない**。実行件数が着手前と同じであること（確認項目1 の `pnpm test` 出力で件数を比べる）。
- **事実誤りの JSDoc 訂正（`apps/web/app/worker/cloudflare/state.ts` / `packages/core/src/adapters/cloudflare/durableObjectBase.ts`）** — `state.ts` は「`fetch` ハンドラは無条件に 404 を返し何もルーティングしない」、`durableObjectBase.ts` は `listQuarantinedEvents` の `?? 0` の射程と `requeueQuarantinedEvent` の列数を、いずれも現物に合わせて書いている。**変更は JSDoc だけで export も挙動も型も動かさない**ので、`pnpm typecheck` / `pnpm test` に現れる差は無い。**この群は C1 / C2 / C3 のどれにも属さず、`plan.md`「含まれるもの」の但し書き（事実誤りの JSDoc 訂正は随時行う。ADR-035 / ADR-036）が受け持つ。** 出荷ファイルの全数はこの但し書きぶんを含むので、**数を宣言で持たず `git diff --name-only $(git merge-base main HEAD)...HEAD -- . ':(exclude).thread'` の出力そのものを判定材料にする**（列挙されたファイルが C1 / C2 / C3 とこの但し書きのいずれかに帰属すること、が判定点）。
- **`docs/runtime_cloudflare.md` への外部参照** — `README.md`（3箇所）と `CLAUDE.md`（「Operational guidance lives in `docs/runtime_cloudflare.md`」）が同ファイルを参照している。全面置き換え後もリンクが生きていること、README 側の暫定表現が残っていないこと（確認項目17）。
- **`spec/` の台帳総数（#68 が追跡中の乖離）** — `spec/inventory/test.md` の台帳総数を1行も変えないこと。`spec/testcases/async/outboxDelivery.md:14` の判定点を「2点」→「3点」へ整合させるのは**文の書き替え**であって行の追加ではない（確認項目3・15）。
- **診断エントリ `/__diagnostics/schema-version`** — #51 が置いた恒久経路で、本 Issue では**触らない**。確認項目18・19 で判定材料に使うので、応答形式（`{locator, schemaVersion}`）と `.tpl` への不在（`wranglerConfig.test.ts:310-314` のピン留め）が変わっていないこと。
- **ローカル DO 状態の破棄手順の帰属** — `.thread/64/testing.md` が「この破棄手順は README にも `docs/` にも書かれていない。#38 の runbook へ引き継ぐべき事項」と記録している。本 Issue の章6 でその引き継ぎが完了する（確認項目19）ので、以後は runbook が正本になる。

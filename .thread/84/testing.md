# 動作確認計画 — Issue #84: claim の SELECT が実行可能集合の索引を選ばず、spec の断定が現状偽になっている

**Issue:** #84
**作成日:** 2026-08-25

---

**本 Issue はアダプター層の SQL とプランの修正であり、UI の変更を含まない。** 利用者から観測できる挙動（返す行・順序・CAS）は1つも変わらないので、**ブラウザでの確認項目は無い**（plan.md「テスト方針」の「マニュアルテストは不要」）。確認はすべて、実在確認済みのコマンドの出力で機械的に判定する形で書く。

---

## 確認環境

このIssueの変更を確認するために必要な手順のみ記載（プロジェクト全体のセットアップは省略）。

**コマンドはすべてリポジトリルート（`/Users/hikaru/github.com/tuanemuy/fog`）で実行する。**

### 検証環境の起動

**アプリの起動は不要。** 確認対象は Durable Object プール（Miniflare / workerd）の上で走る統合テストと、リポジトリ内のテキストである。`pnpm dev` / `pnpm preview` は使わない。

```bash
# 1ファイルだけを DO プールで走らせる（末尾のパスは vitest のファイル名フィルタ）
pnpm test:integration:cf packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts

# 統合テスト全体（project: d1 / durable-objects）
pnpm test:integration

# 単体テスト
pnpm test:unit

# 単体 + 統合（= pnpm test:unit && pnpm test:integration）
pnpm test

# 静的ゲート
pnpm typecheck
pnpm lint
pnpm lint:fix
pnpm format
pnpm format:check

# テキストの確認（apps/web/dist・apps/web/.wrangler を拾わないよう git grep を使う）
git grep -n <pattern> -- <paths>
git status --porcelain <path>
git diff $(git merge-base main HEAD) -- <path>
```

実在確認の出典: ルート `package.json` の `scripts`（`test` / `test:unit` / `test:integration` / `test:integration:cf` / `typecheck` / `lint` / `lint:fix` / `format` / `format:check`）、`vitest.config.integration.ts`（`projects: ["vitest.config.d1.ts", "vitest.config.do.ts"]`）、`vitest.config.do.ts`（include に `packages/core/src/adapters/cloudflare/**/*.integration.test.ts`）。

**`pnpm test:integration:cf <パス>` が実際に1ファイルだけを走らせることは本計画の作成時に実測済みである**（`alarmSchedule.integration.test.ts` を渡して `Test Files 1 passed (1) / Tests 12 passed (12)`）。`vitest.config.d1.ts` 側は一致するファイルを持たないので DO プールの1本だけが走る。

**`apps/web/.wrangler/state` の破棄は不要である。** 本 Issue は DDL を1文字も変えない（plan.md「リスクと注意点」）。加えて `vitest.config.do.ts` は `miniflare.persist` を設定していないので、DO プールのテストはローカル state を1バイトも読まない。テストが赤でもローカル state を原因に帰さない。

**`apps/web/.dev.vars` の用意も不要である。** DO プールに必要な binding は `vitest.config.do.ts` がリテラルで与えている（`PROVIDER_IDEMPOTENCY_KEY` / `IDENTITY_MAIL_ENCRYPTION_KEY`）。

### デプロイ方法

**なし。** 確認はローカルで閉じる。

---

## 確認項目

### 1. claim の `SELECT` が leased status をリテラルで綴り、バインドが2つになっている

- **対応する受け入れ基準:** AC-1
- **検証手段:** api
- **目的:** 修正の本体（バインド → リテラル）が入っており、`claimRows` が渡すバインドが `now` / `limit` の2つだけになっていることを確認する
- **手順:**
  1. 発行文の形を見る（`WHERE` を付けて発行文だけに当てる。`status IN ('pending'` だけだと AC-13 の JSDoc が説明のために引用している2行も拾ってしまう）

     ```bash
     git grep -n "WHERE status IN" -- packages/core/src/adapters/cloudflare/rowRunner.ts
     git grep -n "WHERE status IN ('pending', ?)" -- packages/core/src/adapters/cloudflare/rowRunner.ts
     ```
  2. `claimCandidatesQuery` の本体と `claimRows` の `exec` 呼び出しを読む

     ```bash
     git grep -n -A 8 "export function claimCandidatesQuery" -- packages/core/src/adapters/cloudflare/rowRunner.ts
     git grep -n -A 6 "claimCandidatesQuery(descriptor)" -- packages/core/src/adapters/cloudflare/rowRunner.ts
     ```
  3. 変更前後の差分を読む

     ```bash
     git diff $(git merge-base main HEAD) -- packages/core/src/adapters/cloudflare/rowRunner.ts
     ```
- **期待結果:**
  - 手順1: 1本目が `rowRunner.ts:159` の `WHERE status IN ('pending', '${descriptor.leasedStatus}')` **1 件だけ**。2本目（着手前の形。着手前は `rowRunner.ts:177` の1件）が **0 件**（exit 1）。**`WHERE` を落として `git grep -n "status IN ('pending'"` と打つと 3 件になるが、増分の `:192` / `:193` は AC-13 が要求して置いた JSDoc が旧形と索引の部分述語を引用している行であって発行文ではない** — 発行文かどうかは `claimCandidatesQuery` のテンプレートリテラル内にあるかで見分ける
  - 手順2: `claimCandidatesQuery(descriptor)` を渡す `sql.exec` のバインドが `options.now` / `options.limit` の **2 つだけ**で、`descriptor.leasedStatus` が引数に現れない
  - 手順3: claim の CAS（`UPDATE ... SET status = ?` 側）の `status` バインドは**そのまま残っている**（スコープ外。リテラル化は `SELECT` 1本だけ）
- **確認ポイント:** `next_run_at IS NOT NULL AND next_run_at <= ?` と `ORDER BY next_run_at ASC LIMIT ?` が着手前と同じ形で残っていること（スコープ外の整理を巻き込んでいないこと）

### 2. `RowTableDescriptor.leasedStatus` が2値のリテラル union のままである

- **対応する受け入れ基準:** AC-6
- **検証手段:** api
- **目的:** 補間の安全性の根拠（`string` を代入できない型）が壊れていないことを確認する。**新たに作る性質ではなく、既存の性質が壊れていないことの確認である**
- **手順:**
  1. 型定義を読む

     ```bash
     git grep -n "leasedStatus" -- packages/core/src/adapters/cloudflare/rowRunner.ts
     ```
  2. descriptor の実体が2つだけであることを確認する

     ```bash
     git grep -n "RowTableDescriptor = {" -- packages/core/src
     git grep -n "RowTableDescriptor" -- packages apps
     ```
  3. ```bash
     pnpm typecheck
     ```
- **期待結果:**
  - 手順1: `leasedStatus: "running" | "publishing";` の宣言が残っている（`string` へ広がっていない）
  - 手順2: `RowTableDescriptor` の注釈付き定数が **`JOBS_TABLE` / `OUTBOX_TABLE` の2つだけ**。外部入力から descriptor を組み立てる経路（引数や JSON から生成する箇所）が現れない
  - 手順3: **exit 0**
- **確認ポイント:** union を広げる変更（`string`、`as` によるキャスト、新しい descriptor の追加）が同じ差分に紛れていないこと。広がった時点で SQL 補間の安全性の根拠が同時に壊れる

### 3. EQP アサーションが2ケースとも目的の索引名を選ぶ

- **対応する受け入れ基準:** AC-2 / AC-3
- **検証手段:** api
- **目的:** `jobs` の claim が `jobs_runnable_idx` を、`outbox_events` の claim が `outbox_runnable_idx` を選ぶこと、および副条件（`SEARCH` 行が `next_run_at` を含む／`SCAN` を含まない）が機械的に確認されていることを見る
- **手順:**
  1. 新規テストを単体で走らせる（既定のレポーターは緑のときケース名を出さないので `--reporter=verbose` を付ける）

     ```bash
     pnpm test:integration:cf packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts --reporter=verbose
     ```
  2. アサーションの中身を読む

     ```bash
     git grep -n "EXPLAIN QUERY PLAN\|jobs_runnable_idx\|outbox_runnable_idx\|SCAN\|SEARCH\|next_run_at" \
       -- packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts
     ```
  3. 副条件が `SEARCH` の行に限定されていることを読む（プラン全体の連結文字列に掛けていないこと）

     ```bash
     git grep -n -B 4 -A 4 "next_run_at" -- packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts
     ```
- **期待結果:**
  - 手順1: `Test Files 1 passed (1)` / `Tests 2 passed (2)`。**2ケースとも実行されて緑**（skip でない）。verbose の2行が `resolves 'jobs''s claim from 'jobs_runnable_idx'` / `resolves 'outbox_events''s claim from 'outbox_runnable_idx'` で、`jobs` / `outbox_events` の両方が現れる
  - 手順2: 期待索引名 `jobs_runnable_idx` / `outbox_runnable_idx` が**テスト側**に現れる（`it.each` のケース表 `:56` / `:60`。production コードにテスト専用データを入れていない）。`INDEXED BY` が現れない
  - 手順3: 副条件が `SEARCH` を含む detail 行を抽出したうえで掛かっている — `details.filter((detail) => detail.includes("SEARCH") && detail.includes(index))` で `SEARCH` かつ期待索引名の行だけを選んでから当てている（`:99-102`）。**全 detail 行を `join` した文字列に当てていない**。当てている文字列は `next_run_at` ではなく **`next_run_at<`**（due の上限項の綴り。裸の `next_run_at` では `IS NOT NULL` 由来の下限だけでも満たされてしまうため狭めたもので、根拠は直上のコメント `:86-98` にある）
- **確認ポイント:** `SCAN` 不在だけを見る形になっていないこと — 修正前の誤ったプラン（`*_completed_idx` へのフォールバック）も `SEARCH` なので、その形では修正前から緑になり何も守らない。**索引名の一致が primary、`SCAN` 不在は secondary** という位置づけがコメントで示されていること

### 4. アサーションが本体の発行文そのものを測っている（写しではない）

- **対応する受け入れ基準:** AC-4
- **検証手段:** api
- **目的:** テストが `claimCandidatesQuery` の export を通じて本体と同じ文を得ており、テスト側に SQL の写しが無いことを確認する
- **手順:**
  1. テストが本体から import していることを確認する

     ```bash
     git grep -n "claimCandidatesQuery" -- packages/core/src/adapters/cloudflare
     ```
  2. テスト側に `SELECT` の写しが無いことを確認する

     ```bash
     git grep -n "SELECT \* FROM\|ORDER BY next_run_at" \
       -- packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts
     ```
  3. 渡すダミーバインドの数を数える

     ```bash
     git grep -n -A 6 "EXPLAIN QUERY PLAN" -- packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts
     ```
- **期待結果:**
  - 手順1: `claimCandidatesQuery` が **`rowRunner.ts`（定義・export と `claimRows` からの呼び出し）と `rowRunner.integration.test.ts`（import と呼び出し）の両方**に現れる
  - 手順2: **0 件** — テスト側は `claimCandidatesQuery(descriptor)` の戻り値へ `EXPLAIN QUERY PLAN` を前置するだけで、SQL 本文を書き写していない
  - 手順3: `exec` へ渡すダミー値が **2 つ**（`now` 相当と `limit` 相当。順序は文の `?` の出現順）で、本体 `claimRows` のバインド数と一致する
- **確認ポイント:** ダミー値が3つのまま残っていないこと。**3つ渡すと修正後の文（`?` が2つ）に対して `Wrong number of parameter bindings for SQL query.` が上がり、アサーションではなく exec が落ちる**（エッジケース1）

### 5. ステップ2 の「赤の確認」が記録されている

- **対応する受け入れ基準:** AC-5
- **検証手段:** api
- **目的:** アサーションが最初から緑（＝何も守っていない）ではなかったことの裏取りが成果物として残っていることを確認する
- **手順:**
  1. ```bash
     git grep -n "ステップ2 の「赤の確認」の記録" -- .thread/84/progress.md
     ```
  2. 節の本文を読む（3点が揃っているか）

     ```bash
     git grep -n "completed_idx\|runnable_idx\|FAIL\|passed\|failed" -- .thread/84/progress.md
     ```
- **期待結果:**
  - 手順1: **1 件**（`.thread/84/progress.md:3`。節見出しが `.thread/38/progress.md` の同名節と同じ形で存在する）
  - 手順2: 出力は progress.md 全体に及ぶ（後続の実測記録の節も同じ語を含む）ので、**該当節 `:3-41` の範囲だけを読む**。節の中に (i) **2ケース分の失敗出力そのもの**、(ii) 失敗理由が「**`*_completed_idx` が返っていて期待索引名（`jobs_runnable_idx` / `outbox_runnable_idx`）を含まない**」であること、(iii) **ステップ3 後に同じ2ケースが緑になったこと**の3点が揃っている
- **確認ポイント:** 失敗出力が `Wrong number of parameter bindings for SQL query.` になっていないこと — それはテストの不備であって検知力の証明ではない（赤の理由の取り違え）。**修正前のバインド数は3つ**（`leasedStatus` / `now` / `limit`）なので、ステップ2 時点の記録は3つ渡した状態のものであるはずである

### 6. spec が1文字も動いていない

- **対応する受け入れ基準:** AC-7
- **検証手段:** api
- **目的:** 「コードを直すと spec の断定が真になる」という本 Issue の主張の一部として、`spec/` に変更も追加も無いことを確認する
- **手順:**
  1. ```bash
     git status --porcelain spec/
     ```
  2. ```bash
     git diff $(git merge-base main HEAD) --stat -- spec/
     ```
  3. 修正後に真になる断定を目視で突き合わせる（訂正が不要であることの確認）

     ```bash
     git grep -n "runnable_idx" -- spec/database/index.md
     ```
- **期待結果:**
  - 手順1: **出力が空**（未追跡ファイルも含めて `spec/` 配下に何も無い）。**`git diff --name-only` では判定しない** — インデックス済みの変更も未追跡ファイルも映さない
  - 手順2: **出力が空**
  - 手順3: 出力は **8 行**（`:457` / `:471` / `:508` / `:510` / `:564` / `:1026` / `:1029` / `:1032`。うち claim を述べているのは `:457` / `:564` / `:1026` / `:1029` の4行で、残りは Alarm の張り直し側と索引定義の説明）。その4行が着手前と同じ本文で残っており、いずれも「claim が `*_runnable_idx` で実行可能集合を絞り込む」側に立っている（修正後はこれがそのまま真になる）
- **確認ポイント:** `spec/testcases/` への新規テストケース追加や `spec/inventory/test.md` の更新が紛れ込んでいないこと（plan.md「スコープ / 含まれないもの」）。`spec/testcases/async/outboxDelivery.md:14` の同型の一文も**触っていない**こと（射程外。是正は別 Issue が受け取る）

### 7. runbook 12.5 が改訂され、`#84` の追跡が2箇所とも落ちている

- **対応する受け入れ基準:** AC-8
- **検証手段:** api
- **目的:** runbook が本 Issue へ明示的に委ねていた2箇所（`:901` の保留文と章14 の行）が閉じ、12.5 の本文が修正後の実態へ揃っていることを確認する
- **手順:**
  1. 追跡が消えていること

     ```bash
     git grep -n "#84\|issues/84" -- docs packages apps spec README.md CLAUDE.md lint infra
     ```
  2. 12.5 の本文を読む

     ```bash
     git grep -n -A 16 "12.5 What the count limits do not bound" -- docs/runtime_cloudflare.md
     ```

     節は `:912`〜`:927` なので `-A 16` まで開く。**`-A 14` では `:927` の「`Two limits on that.`」が窓の外に出て、下の (v) が確認できない**
  3. 索引名と裏取りの所在が同じ場所に書かれていること

     ```bash
     git grep -n "runnable_idx\|rowRunner.integration.test.ts\|sqlite_stat1\|ANALYZE" -- docs/runtime_cloudflare.md
     ```
- **期待結果:**
  - 手順1: **0 件**（着手前は `docs/runtime_cloudflare.md:901` と `:984` の 2 件）
  - 手順2: 次の5点をすべて満たす
    - (i) 節の導入文（`:916`。着手前 `:892` の `The claim SELECT reads the runnable set and sorts the part of it that is due:`）が「**実行可能集合 ∧ due** を読む」形へ差し替わっている — `The claim SELECT reads the due part of the runnable set and sorts it:`
    - (ii) `:918` の bullet で、走査は `*_runnable_idx` により `next_run_at` が**索引制約として効く**と書かれている（着手前の bullet「The leased status is a bind parameter, so the planner cannot use the partial index …」が残っていない）
    - (iii) **ソートは依然として件数上限で有界にならない**という結論（着手前 `:896` / `:897` の「`Neither is bounded by jobsMaxJobsPerPass or relayMaxRowsPerPass.`」「`One wake-up is not independent of backlog size.`」）が `:920` / `:921` にそのまま残っている
    - (iv) `:925` に索引名（`jobs_runnable_idx` / `outbox_runnable_idx`）が書かれ、それを支えるのが `rowRunner.integration.test.ts` の EQP アサーションであることが**同じ段落に**書かれている
    - (v) `:927`「`Two limits on that.`」で限界が **2つ並記**されている — SQLite のバージョン依存であること、および**空の DO・`sqlite_stat1` 無しで測っており統計が入った状態のプランは測っていない**こと
  - 手順3: 出力は **20 行**（7.2 側が `:365` / `:424` / `:428` / `:435` / `:439` / `:445`〜`:455` / `:463`、12.5 側が `:918` / `:925` / `:927`）。うち `sqlite_stat1` / `ANALYZE` に触れた限界の記述が **12.5 の `:927` と 7.2 の `:463` の両方**に現れる
- **確認ポイント:** **「1起床のコストが backlog サイズから独立した」と書いていないこと** — `LIMIT` は取得件数に掛かってソート対象に掛からないので、独立していないという結論は変わらない。着手前 `:899` の「ソートを受け入れるのは飢餓回避のため」の段落が残っていること

### 8. 「EQP テストは1本だけ」の4箇所と Limit の一文3箇所が実測形へ揃っている

- **対応する受け入れ基準:** AC-9
- **検証手段:** api
- **目的:** claim 側に2本目のアサーションが増えたことで偽になる既存の断定が、3箇所とも実測どおりの形へ置き換わっていることを確認する
- **手順:**
  1. 索引を限定しない Limit の一文が消えていること

     ```bash
     git grep -n "narrowing a partial predicate" -- packages apps docs
     ```
  2. 「唯一」の射程が再武装の4本へ限定され、claim 側が並記されていること

     ```bash
     git grep -n "rowRunner.integration.test.ts" -- docs/runtime_cloudflare.md packages/core/src/adapters/cloudflare/schema/plan.ts packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts
     git grep -n "EXPLAIN QUERY PLAN" -- docs/runtime_cloudflare.md
     ```
  3. 置き換え後の文言を3箇所とも読む（**アンカーは各ブロック固有の1行に取る** — `applyAsyncWorkTables` や `TC-outboxDelivery-006` を検索語にすると、当たるのが関数宣言・ケース名の側なので JSDoc / コメント本体が窓に入らない）

     ```bash
     # コード側2箇所（3命題の散文）
     git grep -n -A 19 "Measured on the DO pool, identically for both tables" -- packages/core/src/adapters/cloudflare/schema/plan.ts
     git grep -n -B 1 -A 10 "depends on how the narrowing is spelled" -- packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts
     # runbook 7.2 側（散文ではなく表。ADR-009 / ADR-010）
     git grep -n -A 22 "Which of the two goes red is stated only as a cell of the table below" -- docs/runtime_cloudflare.md
     ```
  4. 実測の記録があり、文言がそれと一致していること

     ```bash
     git grep -n "ステップ5 の「置き換え文の実測」の記録" -- .thread/84/progress.md
     ```
  5. 触らない5箇所目が据え置かれていること（**`The only thing that notices` を検索語にしない** — JSDoc の折り返しで `:37` が `… nothing thrown. The` で終わり `:38` が `only thing that notices …` で始まるので、行内に存在せず 0 件になる）

     ```bash
     git grep -n -A 6 "Scope of the protection" -- packages/core/src/adapters/cloudflare/alarmSchedule.ts
     ```
- **期待結果:**
  - 手順1: **0 件**（着手前は 3 件 — `docs/runtime_cloudflare.md:439` / `alarmSchedule.integration.test.ts:114` / `schema/plan.ts:97`）
  - 手順2: `rowRunner.integration.test.ts` への参照が **3 ファイルすべて**に現れる。runbook 側の「`The EXPLAIN QUERY PLAN test`」（着手前 `:365` の単数形）が複数形へ直り、`:439` の「`What only the EQP assertion in alarmSchedule.integration.test.ts catches …`」が**再武装の4本についての射程**であると明示されている
  - 手順3: **コード側2箇所**（`schema/plan.ts:101-119` / `alarmSchedule.integration.test.ts:117-127`）に、書かれているのが次の3命題だけである
    - (i) `*_runnable_idx` の部分述語を **`status = 'pending'` の形へ狭めた**場合 — 再武装アサーションは検知せず、`rowRunner.integration.test.ts` の claim アサーションが落とす
    - (ii) 同じ述語を **`status IN ('pending')` の形へ狭めた**場合 — **両方が落ちる**
    - (iii) `*_lease_idx` の部分述語に項を足して狭めた場合 — `alarmSchedule.integration.test.ts` 自身が落とす
    - あわせて「**検知するアサーションの顔ぶれは狭め方の綴りに依存する**」形になっており、**「狭める変更は検知できない」とも「狭める変更は必ず claim 側が検知する」とも書かれていない**
    - **3箇所目の runbook 7.2（`:441-463`）だけは散文ではなく「索引 × 変更の種類」の15行の表**である（ADR-009 / ADR-010 が「7.2 はセルのみで述べ、散文で断定しない」と確定させた結果）。上の3命題は表の `narrowed to status = 'pending'`（`:449`）/ `narrowed to status IN ('pending')`（`:450`）/ `*_lease_idx` の `an added term`（`:458`）の3行に対応する。表の直前 `:441` に「**どちらが赤になるかは表のセルとしてのみ述べ、散文では述べない**」と書かれており、直後 `:461` の総括と `:463` の Limits まで含めて読む
  - 手順4: 節が **1 件**存在し、`jobs` / `outbox_events` の両表について狭め方3形 × アサーション2本の赤／緑が記録されている。**手順3 で読んだ文言がこの出力と一致している**
  - 手順5: `alarmSchedule.ts:34-40` 相当の一文が**そのまま残っている**（射程が「冗長述語を落とした場合」に限定されているので修正後も真）
- **確認ポイント:** 残る限界として書いてよいのは (i) 選ばれる索引名が変わらない変更（末尾列の追加など）は検知できない、(ii) 空の DO・`sqlite_stat1` 無しで測っている、(iii) SQLite のバージョンに依存する — の3点だけであること。**再武装側の言葉を claim 側へ書き写していないこと**（claim の文は実行可能集合そのものを綴るので、含意の向きが逆になり断定が偽になる）

### 9. `rowRunner.ts` の JSDoc が補間の射程と再発の帰結を書いている

- **対応する受け入れ基準:** AC-12 / AC-13
- **検証手段:** api
- **目的:** リテラル埋め込みという不自然な形の理由が次の読み手に伝わる形で残っていることを確認する
- **手順:**
  1. `RowTableDescriptor` の JSDoc

     ```bash
     git grep -n -B 12 "export type RowTableDescriptor" -- packages/core/src/adapters/cloudflare/rowRunner.ts
     ```
  2. `claimRows` の JSDoc

     ```bash
     git grep -n -B 30 "export function claimRows" -- packages/core/src/adapters/cloudflare/rowRunner.ts
     ```
  3. `claimCandidatesQuery` の JSDoc

     ```bash
     git grep -n -B 10 "export function claimCandidatesQuery" -- packages/core/src/adapters/cloudflare/rowRunner.ts
     ```
- **期待結果:**
  - 手順1: 着手前の「`Table and column names are interpolated into SQL. They come from this closed descriptor and never from input, which is what keeps that safe.`」が、**テーブル名・列名に加えて status リテラルの補間まで射程に含む**形へ広がっており、「**このリテラル union を `string` へ広げると安全性の根拠が同時に壊れる**」という依存が書かれている
  - 手順2: leased 側の status を**バインドへ戻すと `*_completed_idx` へ静かに落ち、`next_run_at` が残余述語になる**こと、および**落ちても例外は上がらないので検知するのは `rowRunner.integration.test.ts` の EQP アサーションだけ**であることが書かれている。着手前の「`The order is a real sort, not index order.`」の段落は**そのまま残っている**（リテラル化しても `USE TEMP B-TREE FOR ORDER BY` は残るので真のまま）
  - 手順3: **export の理由**（テストが本体の文そのものを測れるようにするため。内部関数へ戻すとテストが写しへ退化する）が書かれている
- **確認ポイント:** 実行時のエスケープや allowlist 検査を足していないこと（担保は型で閉じる方針。plan.md「リスクと注意点」）

### 10. 既存の claim 系テストが緑のまま通る（返す行・順序・CAS が不変）

- **対応する受け入れ基準:** AC-10
- **検証手段:** api
- **目的:** 変わったのはプランだけで答えは1つも変わっていないことの裏取りを取る
- **手順:**
  1. ```bash
     pnpm test:integration:cf packages/core/src/adapters/cloudflare/__tests__/outboxRelay.integration.test.ts
     pnpm test:integration:cf packages/core/src/adapters/cloudflare/__tests__/jobRunner.integration.test.ts
     pnpm test:integration:cf packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts
     ```
  2. 裏取りの本体が実際に走っていることを確認する

     ```bash
     git grep -n "TC-outboxDelivery-004\|TC-outboxDelivery-011" \
       -- packages/core/src/adapters/cloudflare/__tests__/outboxRelay.integration.test.ts
     ```
- **期待結果:**
  - 手順1: **3ファイルとも `Test Files 1 passed (1)`、failed 0**
  - 手順2: `TC-outboxDelivery-004`（`next_run_at` 順の claim と `publishing` へのマーク／lease 満了行の優先）と `TC-outboxDelivery-011`（backoff 未経過の行を残す）が該当ファイルに存在し、手順1 で緑になっている
- **確認ポイント:** **`TC-outboxDelivery-007` はこの裏取りに数えない** — `alarmSchedule.integration.test.ts` の Alarm 再武装のケースであり claim を通らない。全体テスト（確認項目11）まで待たずにここで先に1本ずつ走らせる — 全体まで待つとどの変更が壊したかの切り分けが失われる

### 11. 静的ゲートと全テストが通る

- **対応する受け入れ基準:** AC-11
- **検証手段:** api
- **目的:** 型・lint・format・テストの4ゲートが実装後の全ファイルで通ることを確認する
- **手順:**
  1. ```bash
     pnpm typecheck && pnpm lint:fix && pnpm format
     ```
  2. 書き込みなしで改めて取る

     ```bash
     pnpm lint
     pnpm format:check
     ```
  3. ```bash
     pnpm test
     ```
- **期待結果:**
  - 手順1・2: すべて **exit 0**（`biome lint` / `biome format` が `No fixes applied.` を出す）
  - 手順3: `pnpm test:unit` と `pnpm test:integration` の両方が **failed 0**。統合側は project `d1` / `durable-objects` の両方が走り、`durable-objects` に `rowRunner.integration.test.ts` が**含まれている**（`vitest.config.do.ts` の include に一致するので追加設定は要らない）。**着手前のベースラインは unit が 39 files / 1020 tests、integration が 16 files / 230 tests**（本計画の作成時に実測）。本 Issue が増やすのは `rowRunner.integration.test.ts` の1ファイル・2ケースだけなので、統合側は **17 files / 232 tests** になり、unit 側は動かない。他に増減があればスコープ外の変更が入った徴候である
- **確認ポイント:** `pnpm typecheck` は `tsgo` + `pnpm -r typecheck` の2段なので出力を最後まで見る。手順1 で `lint:fix` / `format` が書き換えを行った場合、その差分が意図した範囲（本 Issue の対象ファイル）に収まっていることを `git diff` で確認する

---

## エッジケース・異常系

### 1. バインド数の不一致で落ちていないこと（赤の理由の取り違え）

- **対応する受け入れ基準:** AC-2 / AC-4
- **検証手段:** api
- **目的:** workerd の `SqlStorage.exec` は `EXPLAIN QUERY PLAN` でもバインド数を検査するので、**アサーションの失敗と exec の失敗を取り違えていない**ことを確認する
- **手順:**
  1. 確認項目3 の手順1 を実行し、出力全文を読む
  2. 出力に `Wrong number of parameter bindings for SQL query.` が現れないことを確認する

     ```bash
     pnpm test:integration:cf packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts 2>&1 \
       | grep -c "Wrong number of parameter bindings"
     ```
  3. テストのコメントにこの落とし穴が書かれていることを確認する

     ```bash
     git grep -n "Wrong number of parameter bindings" -- packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts
     ```
- **期待結果:**
  - 手順2: **`0`**
  - 手順3: **1 件以上** — describe の冒頭に「この文のバインド数は本体の発行形に従う／バインド数エラーで落ちたときは、まず本体がリテラルを綴っているかを疑う」旨が書かれている
- **確認ポイント:** この一文が無いと、本 Issue が再発したとき（リテラルをバインドへ戻す）に**最初に出る赤が索引名の不一致ではなくバインド数エラー**になり、次の人が「テストの不備」と読んでダミー値を1つ足し、アサーション本体に到達する前に納得してしまう

### 2. 検知力の実地確認 — リテラルをバインドへ戻すと赤になる

- **対応する受け入れ基準:** AC-2 / AC-3
- **検証手段:** api
- **目的:** 置いたアサーションが本 Issue の**再発そのもの**を検知することを、修正後のツリー上で分離して観測する
- **手順:**
  1. **改変前に対象ファイルをコピーして退避する**（`git checkout` は同ファイルの未コミット変更ごと捨てるので使わない）。**手順4 でテスト側も書き換えるので、退避は2本とも取る**

     ```bash
     cp packages/core/src/adapters/cloudflare/rowRunner.ts /tmp/rowRunner.ts.bak
     cp packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts /tmp/rowRunner.integration.test.ts.bak
     ```
  2. `claimCandidatesQuery` の `'${descriptor.leasedStatus}'` を `?` へ戻し、`claimRows` の `exec` に `descriptor.leasedStatus` のバインドを**先頭に**足す
  3. ```bash
     pnpm test:integration:cf packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts
     ```
  4. さらにテスト側のダミー値を3つへ揃えたうえで同じコマンドを再実行し、赤の理由を読む
  5. 退避したコピーから2本とも戻し、緑に復帰することと**作業ツリーに差分が残っていない**ことを確認する

     ```bash
     cp /tmp/rowRunner.ts.bak packages/core/src/adapters/cloudflare/rowRunner.ts
     cp /tmp/rowRunner.integration.test.ts.bak packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts
     git status --porcelain packages/
     pnpm test:integration:cf packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts
     ```
- **期待結果:**
  - 手順3: **2ケースとも赤**。理由は `Error: Wrong number of parameter bindings for SQL query.`（本体の `?` が3つに戻り、テストが渡す2つと合わない）。落ちる位置は `rowRunner.integration.test.ts:74` の `.exec<{ detail: string }>(` — **アサーション行（`:84`）に到達していない**
  - 手順4: **2ケースとも赤**で、理由が `AssertionError: expected 'SEARCH jobs USING INDEX jobs_complete…' to contain 'jobs_runnable_idx'`（`outbox_events` 側も同型）に変わり、落ちる位置が `:84` の `expect(plan).toContain(index)` へ移る。これが AC-5 の記録と同じ形の失敗である
  - 手順5: `git status --porcelain packages/` が**空**で、**2ケースとも緑**（`Test Files 1 passed (1)` / `Tests 2 passed (2)`）に戻る
- **確認ポイント:** 手順4 で `SCAN` 不在の条件は**赤にならない**（フォールバック先も `SEARCH` である）。**索引名の条件だけが落ちる**ことを確認する — これが「`SCAN` 不在は単独では何も守らない」の実地の裏取りである

### 3. 一時ファイル・DDL・ローカル state の副作用が残っていないこと

- **対応する受け入れ基準:** AC-7 / AC-11
- **検証手段:** api
- **目的:** 調査用の probe テストが残っていないこと、および DDL が1文字も動いていないことを確認する
- **手順:**
  1. ```bash
     git status --porcelain
     ```
  2. ```bash
     git diff $(git merge-base main HEAD) -- packages/core/src/adapters/cloudflare/schema/plan.ts
     ```
  3. ```bash
     git grep -n "console.log" -- packages/core/src/adapters/cloudflare
     ```
- **期待結果:**
  - 手順1: 出力に現れる変更・未追跡が `.thread/84/` 配下（レビューの中間成果物。Phase 7 で削除される）だけで、**`packages/` 配下が1行も現れない** — probe / 一時テストが1つも残っていない。新規テスト `rowRunner.integration.test.ts` はステップ2 の時点でコミット済みなので、ここには未追跡としては現れない。DO プールの include（`packages/core/src/adapters/cloudflare/**/*.integration.test.ts`）に一致するファイルは追加設定なしで `pnpm test` に拾われるので、残すと調査用の出力が恒久化する
  - 手順2: 差分が **JSDoc のみ**で、`CREATE TABLE` / `CREATE INDEX` の文字列が1文字も変わっていない
  - 手順3: 新規テストと本体に調査用の `console.log` が残っていない
- **確認ポイント:** DDL が動いていない以上、**`rm -rf apps/web/.wrangler/state` は不要である**（runbook 6章の手順を「索引定義を変えた」と誤読して要求しない）。逆に DDL の差分が出ていたら、それはスコープ外の変更が入った徴候である

### 4. 測定条件の限界がテストと runbook の両方に書かれていること

- **対応する受け入れ基準:** AC-3 / AC-8
- **検証手段:** api
- **目的:** アサーションが**空の DO・`sqlite_stat1` 無し**という条件で測っていることが、テスト側と runbook 側の両方に残っていることを確認する
- **手順:**
  1. ```bash
     git grep -n "sqlite_stat1\|ANALYZE\|version" -- packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts
     ```
  2. ```bash
     git grep -n "sqlite_stat1\|ANALYZE" -- docs/runtime_cloudflare.md
     ```
  3. テストが空の DO に対して回っていることを確認する

     ```bash
     git grep -n "initialiseBucket\|nextBucket" -- packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts
     ```
- **期待結果:**
  - 手順1・2: 両方に (i) SQLite のバージョン依存であること、(ii) 空の DO・`sqlite_stat1` 無しで測っており統計が入った状態のプランは測っていないこと（`ANALYZE` を足す変更はこの前提を黙って崩す）が書かれている
  - 手順3: `initialiseBucket(nextBucket())` で空の Identity Directory DO を用意し、行を1件も入れずに EQP を掛けている
- **確認ポイント:** 判定の権威は **DO プール（workerd 同梱の SQLite）** であってローカルの `sqlite3` ではない。ローカルの実測だけで緑を宣言していないこと

---

## 既存機能への影響確認

- **ジョブの claim（`jobRunner`）と relay の claim（`outboxRelay`）** — 変わるのはプランだけで、返す行・順序・件数上限・行ごとの CAS は不変である。確認項目10 の3ファイルを1本ずつ走らせて緑を確認する。とくに `TC-outboxDelivery-004` の「lease 満了行を pending より優先する」が claim の選択と順序を測る本体である
- **Alarm 再武装（`alarmSchedule`）** — 本 Issue は再武装の4本を触らないが、AC-9 で同ファイルのコメントを書き替える。`pnpm test:integration:cf packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts` が緑（着手前は `Test Files 1 passed (1) / Tests 12 passed (12)`）のままであることを確認する
- **索引の存在と名前（`schema.integration.test.ts`）** — DDL を触らないので索引名の一覧は不変である。緑のまま通ること（確認項目10 の手順1）
- **DO の初期化・マイグレーション（`migrationGate` / `durableObject` / `unitOfWork`）** — `schema_version` も DDL も動かないので影響しないはずである。`pnpm test`（確認項目11）で全体が failed 0 であることをもって確認する
- **UI / 利用者から観測できる挙動** — 変化なし。ブラウザでの確認は行わない（返す行・順序・CAS のいずれも不変で、変わるのはプランだけ）

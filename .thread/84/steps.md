# 実装手順 — Issue #84

## 設計

### レイヤーの所在

**本 Issue はアダプター層（`packages/core/src/adapters/cloudflare/`）に閉じる。** ドメイン・ユースケース・プレゼンテーションへの影響は無い。

- ドメインモデル: 影響なし
- ユースケース / アプリケーションロジック: 影響なし（`claimRows` の呼び出し元は `alarm()` の中の relay パスとジョブパスだけであり、どちらもアダプター層）
- UI / プレゼンテーション: 影響なし

### アダプター / 永続化

**変わるのはクエリのプランだけであり、契約は1つも変わらない。** claim が選ぶ行の集合（実行可能集合 ∧ `next_run_at <= now`）、順序（`next_run_at` 昇順）、件数上限、行ごとの CAS、返す `ClaimedRow` — いずれも不変である。DDL も索引定義も動かさない。

#### 1. claim の `SELECT` の形

現状の文（`rowRunner.ts:176-178`）は `descriptor.leasedStatus` をバインドで渡している。プランナは**部分索引 `*_runnable_idx` の述語 `status IN ('pending','running')` をバインド値が満たすことを証明できない**ので、この索引を候補から外し、非部分索引である `*_completed_idx` の先頭列等値へ落ちる。その帰結として `next_run_at <= ?` は索引制約にならず残余述語になる。

**リテラルへ変える。**

```ts
export function claimCandidatesQuery(descriptor: RowTableDescriptor): string {
  return `SELECT * FROM ${descriptor.table}
     WHERE status IN ('pending', '${descriptor.leasedStatus}')
       AND next_run_at IS NOT NULL AND next_run_at <= ?
     ORDER BY next_run_at ASC LIMIT ?`;
}
```

これで文が索引の部分述語を**構文的に**満たすので `*_runnable_idx` が選ばれ、`next_run_at` が索引制約に入る。

#### 2. 補間する値が閉じていることの担保

**実行時のエスケープや allowlist 検査は置かない。** `CLAUDE.md`「型で不可能にしてから実行時検査へ落ちる」に従い、次の3点で閉じる。

1. `RowTableDescriptor.leasedStatus` の型は `"running" | "publishing"` の**リテラル union**である。`string` を代入できない
2. その union の実体は `JOBS_TABLE` / `OUTBOX_TABLE` の**モジュール定数2つだけ**であり、どちらも `RowTableDescriptor` の注釈付きで宣言されている。外部入力から descriptor を組み立てる経路が存在しない
3. `table` / `keyColumn` は**既に同じ経路で補間されている**（`rowRunner.ts:176` / `:192` / `:240` ほか）。本変更は既存の不変条件の射程を1語広げるだけで、新しい種類の面を開かない

**したがって担保の方法は「JSDoc の不変条件文を status リテラルまで広げること」である。** 現在の文（`rowRunner.ts:29-31`）は「Table and column names are interpolated into SQL. They come from this closed descriptor and never from input, which is what keeps that safe.」であり、**status リテラルを射程に含んでいない。** ここを広げないと、次の読み手には「名前だけが補間される」と読めてしまう。あわせて「この union を `string` へ広げると安全性の根拠が同時に壊れる」ことを書く。

#### 3. テストが測る対象

**索引が落ちても例外は上がらず黙って遅くなるだけなので、`EXPLAIN QUERY PLAN` のアサーションだけが検知手段である。** 再武装の4本について `.thread/38/adr.md` ADR-025 が確立した形をそのまま踏襲する — **本体が発行する文そのものを export し、テストはその文に対して EQP を掛ける。** テスト側に文を書き写すと、写しが本体からずれた瞬間にテストが「かつて本体が発行していた文」を測るようになり、静かに嘘になる。

再武装側との違いは2つ:

- 再武装は4本の**定数配列**（`ALARM_MINIMUM_QUERIES`）だが、claim は descriptor で決まるので**関数**（`claimCandidatesQuery`）として export する。対応づけは位置ではなく引数そのものになるので、順序依存が無い
- 再武装の4本はパラメータレスだが claim の文はバインドを2つ持つ。**workerd の `SqlStorage.exec` は EQP でもバインド数を検査する**ので、テストはダミー値を2つ渡す

**期待索引名はテスト側が持つ**（production コードにテスト専用のデータを入れない。ADR-025 と同じ）。

#### 4. アサーションの条件と、その強さ

| 条件 | 位置づけ | 検知するもの |
|---|---|---|
| プランが `*_runnable_idx` を含む | **primary** | 部分述語の広がり、索引の列構成の変更、リテラルのバインドへの差し戻し（＝本 Issue の再発） |
| **`SEARCH` の行が** `next_run_at` を含む | 補助 | `next_run_at` が索引制約から残余述語へ落ちたこと |
| プランが `SCAN` を含まない | secondary | 索引が完全に効かなくなったこと |

**`SCAN` 不在は単独では何も守らない** — 修正前の誤ったプラン（`*_completed_idx` へのフォールバック）も `SEARCH` だからである。索引名の一致が判定の中心であり、この構成は `alarmSchedule.integration.test.ts:120-129` の判断をそのまま引き継いでいる。

**部分一致で書く理由:** 実測されたプラン詳細は `SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>? AND next_run_at<?)` であり、`next_run_at>?` の項は `next_run_at IS NOT NULL` 由来である。完全一致で書くと、無害な `IS NOT NULL` の削除で落ちる。

**部分一致の対象を `SEARCH` の行に限る理由:** 全 detail 行を連結した文字列に `next_run_at` の部分一致を掛けると、`SEARCH` 行以外に `next_run_at` が現れるプラン（`USE TEMP B-TREE FOR ORDER BY` が列名を出す形、自動索引の行が増える形）で**索引制約に入っていないのに緑になる**。判定の中心（索引名の一致）は変わらず、部分一致で書く意図も保てる。

**限界（テストのコメントに書く）— 再武装側からコピーしない。** claim の文が綴るのは**実行可能集合そのもの**（`status IN ('pending','<leasedStatus>')`）であり、再武装の文が綴る**最も狭い項**（`AND status = 'pending'`）とは含意の向きが逆になる。したがって再武装側の限界（「部分述語を狭める変更は検知できない」）は**claim 側では成り立たない**。実測（同一 DDL）では次のとおりで、書き写すとリポジトリに偽の断定を1つ足すことになる。

| `*_runnable_idx` の部分述語への変更 | claim 側のアサーション |
|---|---|
| `status IN ('pending')` / `status = 'pending'` へ**狭める** | **赤**（`*_completed_idx` へ落ちる） |
| `status IN ('pending','running','done')` へ**広げる** | **赤**（同上） |
| 列構成を `(next_run_at, status)` へ入れ替える | **赤**（同上） |
| リテラルをバインドへ戻す（本 Issue の再発） | **赤**（同上） |

書くべき限界は次の3点である。

1. **`*_runnable_idx` については広げても狭めても列構成を変えても赤になる** — **この索引に限れば**再武装アサーションより検知力が広い（再武装側は `status = 'pending'` の綴りへ狭めた場合を見逃す）。**`*_lease_idx` は claim の文が触れないので、そちらの検知は再武装アサーションの持ち分である** — 「claim 側が一般に強い」とは書かない
2. **検知できないのは「選ばれた索引よりよい索引があったはずの場合」** — 見ているのは選ばれた索引名が期待どおりであることだけである
3. **空の DO・`sqlite_stat1` 無しで測る** — 統計が入った状態のプランは測っていない。加えて SQLite のバージョンに依存する

## 実装ステップ

### 1. claim の `SELECT` を `claimCandidatesQuery` として export する（文面は変えない）

- **対象ファイル:** `packages/core/src/adapters/cloudflare/rowRunner.ts`
- **変更内容:** `claimRows` にリテラルとして埋め込まれている `SELECT` を `claimCandidatesQuery(descriptor: RowTableDescriptor): string` として切り出し、export する。`claimRows` は `sql.exec<TRow>(claimCandidatesQuery(descriptor), descriptor.leasedStatus, options.now, options.limit)` を呼ぶ形にする。**この時点では文面もバインドも1文字も変えない。**
- **理由:** ステップ2 のテストが本体の文そのものを測れるようにする。文面を変えない純粋な構造変更なので、ステップ2 の「赤になること」の判定に影響しない（ADR-025 が再武装側で通った順序と同じ）。

### 2. EQP アサーションを置き、**2ケースとも赤になることを確認する**

- **対象ファイル:** `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts`（新規）
- **変更内容:**
  - `initialiseBucket(nextBucket())` で空の Identity Directory DO を用意する（両表を持ち、`sqlite_stat1` が無いのでプランは行数に依存しない）
  - `it.each` で `[JOBS_TABLE, "jobs_runnable_idx"]` / `[OUTBOX_TABLE, "outbox_runnable_idx"]` の2ケースを回し、`EXPLAIN QUERY PLAN ${claimCandidatesQuery(descriptor)}` を**バインド3つ**で実行して primary / 補助 / secondary の3条件を assert する。**primary（索引名）と secondary（`SCAN` 不在）はプラン全体に掛け、補助（`next_run_at`）は `SEARCH` を含む detail 行だけに掛ける**（設計 #4。全 detail 行の連結に掛けると `SEARCH` 行以外に `next_run_at` が現れるプランで空振りする）
  - **この時点で渡すダミー値は3つ、順序は文の `?` の出現順**である。プランは値そのものに依存しないので、値は形さえ合っていればよい。
    - 1つ目 `descriptor.leasedStatus`（`IN ('pending', ?)` の `?`。`JOBS_TABLE` なら `"running"`、`OUTBOX_TABLE` なら `"publishing"`。**descriptor から取るので表ごとの分岐を書かない**）
    - 2つ目 `now`（`next_run_at <= ?`。`0` でよい）
    - 3つ目 `limit`（`LIMIT ?`。`1` でよい）
    - **ステップ3 で外すのは1つ目だけ**であり、残る2つは `0` / `1` のまま動かさない
  - describe の冒頭に、(i) これが claim の `SELECT` のプランについての唯一の検知手段であること、(ii) `SCAN` 不在が単独では何も守らないこと、(iii) 設計 #4 の3点の限界、(iv) **この文のバインド数は本体の発行形に従うこと** — を書く。(iv) は「バインド数エラー（`Wrong number of parameter bindings for SQL query.`）で落ちたときは、まず本体がリテラルを綴っているかを疑うこと」まで書く。**本 Issue の再発（リテラルをバインドへ戻す）が起きたとき、最初に出る赤は索引名の不一致ではなくバインド数エラーである**（本体の `?` が3つに戻り、テストが渡す2つと合わなくなる）。この一文が無いと、次の人が「テストの不備」と読んでダミー値を1つ足し、アサーションの本体に到達する前に納得してしまう
- **調査用の一時ファイルを残さない。** 手元で probe テストを置いて測った場合は、**測定結果を `.thread/84/progress.md` へ移したうえで必ず削除する。** DO プールの include パターン（`packages/core/src/adapters/cloudflare/**/*.integration.test.ts`）に一致するファイルは追加設定なしで `pnpm test` に拾われるので、残すと調査用の `console.log` が恒久化し、**テスト側に文を書き写した probe は ADR-003 が構造的に排除した形そのものとしてリポジトリに残る。**
- **検証:** リポジトリルートで次を打ち、**2ケースとも赤**になり、失敗の内容が「`jobs_completed_idx` が返っていて `jobs_runnable_idx` を含まない」であること。**exec のバインド数エラー（`Wrong number of parameter bindings for SQL query.`）で落ちている場合はテストの不備なので、そちらを先に直す。**

  ```sh
  pnpm test:integration:cf packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts
  ```

  `test:integration:cf` は `vitest run --config vitest.config.integration.ts` であり、末尾のパスは vitest のファイル名フィルタとして渡る（`vitest.config.d1.ts` 側は一致するファイルを持たないので、DO プールの1ファイルだけが走る）。**この形が実際に1ファイルだけを走らせることは既存の DO テストで確認済みである。** ステップ7 の全体実行（`pnpm test`）とは別物として読む。
- **記録:** この時点の失敗出力を `.thread/84/progress.md` の「ステップ2 の『赤の確認』の記録」節へ残す（`.thread/38/progress.md` の同名節と同じ形。ステップ3 後の緑も同じ節へ追記する）。AC-5 はこの節を見て判定する。
- **理由:** 検知力の証明。最初から緑になるアサーションは何も守っていない。#38 が同じ失敗様式（`SCAN` 不在だけを見る assertion）を実測で潰している。

### 3. `leasedStatus` をリテラル埋め込みへ変える

- **対象ファイル:** `packages/core/src/adapters/cloudflare/rowRunner.ts`
- **変更内容:** `claimCandidatesQuery` の `IN ('pending', ?)` を `IN ('pending', '${descriptor.leasedStatus}')` へ変え、`claimRows` の `exec` から `descriptor.leasedStatus` のバインドを外す（バインドは `options.now` / `options.limit` の2つになる）。ステップ2 のテストのバインドも2つへ合わせる。
- **検証:** ステップ2 と同じコマンド（`pnpm test:integration:cf packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts`）で2ケースが緑になること（結果を `.thread/84/progress.md` の同じ節へ追記する）。既存の `jobRunner.integration.test.ts` / `outboxRelay.integration.test.ts` / `schema.integration.test.ts` が**この時点で**緑のままであること（同じ形でファイル名を渡して1本ずつ走らせる） — 挙動不変の裏取りはここで最初に効く（`TC-outboxDelivery-004` の lease 満了行の優先が claim の選択と順序を測る本体である）。全体テストまで待つと、どの変更が壊したかの切り分けが失われる。
- **理由:** プランナが部分索引の述語を構文的に満たしていると判定できるようにする。**claim の CAS の `status = ?` はそのままにする** — 主キー等値で引くので索引選択の問題が無く、変える理由が無い。

### 4. `rowRunner.ts` の JSDoc を実態へ合わせる

- **対象ファイル:** `packages/core/src/adapters/cloudflare/rowRunner.ts`
- **変更内容:**
  - `RowTableDescriptor` の JSDoc 末尾（`:29-31`）の安全性の断定を、**テーブル名・列名に加えて status リテラルも補間される**形へ広げる。あわせて「安全性を支えているのはリテラル union であり、この union を広げると根拠が同時に壊れる」ことを書く
  - `claimRows` の JSDoc に**なぜ leased 側の status がリテラルでなければならないか**を1段落足す — プランナは部分索引の述語をバインド値が満たすことを証明できないので、バインドに戻すと `*_completed_idx` へ静かに落ち、`next_run_at` が残余述語になる。落ちても例外は上がらないので、検知するのは `rowRunner.integration.test.ts` の EQP アサーションだけである
  - `claimCandidatesQuery` の JSDoc に**なぜ export しているか**を書く — テスト（`rowRunner.integration.test.ts`）が本体の文そのものを測れるようにするためである。**内部関数へ戻すとテストは写しを測るようになり、ADR-003 が構造的に消した失敗様式が戻る。** 呼び出し元が1箇所しか無いことは内部へ戻す理由にならない
  - 既存の「The order is a real sort, not index order.」の段落（`:150-156`）は**そのまま残す** — リテラル化しても `USE TEMP B-TREE FOR ORDER BY` は残るので、この記述は真のままである
- **理由:** `CLAUDE.md`「WHY が自明でないときだけコメントを置く」。リテラル埋め込みは見た目が不自然なので、理由が無いと次の人がバインドへ戻す。

### 5. 「EQP テストは1本だけ」という前提の記述を4箇所直し、Limit の一文3箇所を実測形へ置き換える

- **対象ファイル:**
  - `packages/core/src/adapters/cloudflare/schema/plan.ts`（`applyAsyncWorkTables` の JSDoc、`:93-100`）
  - `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`（EQP の describe 冒頭コメント、`:111-118`）
  - `docs/runtime_cloudflare.md:365`（「**The** `EXPLAIN QUERY PLAN` **test**」の単数形）
  - `docs/runtime_cloudflare.md:439`（「What **only** the EQP assertion in `alarmSchedule.integration.test.ts` catches …」）
- **変更内容:**
  - いずれも「唯一」の射程を**再武装の4本について**と明示し、claim の `SELECT` のプランは `rowRunner.integration.test.ts` が測ると並記する。runbook `:365` は複数形にする（`vitest.config.do.ts` が `miniflare.persist` を設定していないという事実そのものは両方に等しく掛かる）
  - **「唯一」の射程を直すだけでは足りない。** 「**部分述語を狭める変更は検知できない**」という**索引を限定しない**一文が、コード／docs に**3箇所**ある — `schema/plan.ts:97-100`（`applyAsyncWorkTables` の JSDoc、つまり6本の索引の DDL そのものに掛かる位置）、runbook `:439`、`alarmSchedule.integration.test.ts:114-116`。**3箇所とも削除して実測された形へ置き換える**（据え置きは無い。判定は adr.md ADR-006）。**`:114-116` を据え置くと、同じ PR の中で「狭める変更は検知しない」と「まさにその describe が落とす」が並ぶ**ので、3箇所を1つの形に揃える。
  - **置き換える内容（実測は adr.md ADR-003。DO プールで測った狭め方マトリクスに一致させる）:**
    - **`*_runnable_idx` の部分述語を `status = 'pending'` の形へ狭めた場合** — 再武装の runnable 文は `AND status = 'pending'` を綴るので狭めた述語を構文的に満たし続け、**再武装アサーションは検知しない**。一方 claim の文は `status IN ('pending','<leasedStatus>')` を綴るので満たせなくなり `*_completed_idx` へ落ちる → **`rowRunner.integration.test.ts` が落ちる**
    - **同じ述語を `status IN ('pending')` の形へ狭めた場合** — SQLite は等値から1要素の `IN` への含意を証明しないので、再武装の runnable 文も `*_completed_idx` へ落ちる → **`alarmSchedule.integration.test.ts` と `rowRunner.integration.test.ts` の両方が落ちる**
    - **`*_lease_idx` の部分述語に項を足して狭めた場合**（`AND lease_until IS NOT NULL` など）— 再武装の leased 文（`WHERE status = 'running'` / `'publishing'`）は索引の部分述語と**同一の項**を綴るので、狭めれば構文的に満たせなくなり `*_completed_idx` へ落ちる → **`alarmSchedule.integration.test.ts` 自身が落ちる**
    - **書き方の核心は「検知するアサーションの顔ぶれは狭め方の綴りに依存する」ことである。** 「狭める変更は検知できない」とも「狭める変更は必ず claim 側が検知する」とも書かない — **どちらも実測に反する。** 実測した綴りのいずれについても少なくとも1本が落ちるので、**「狭める変更がどのアサーションからも検知されない」という限界は実測した綴りの範囲では残らない** — 書ける結論はこの形までである
  - **残る限界として書くのは、実測された次の3点だけである**（設計 #4 と同じ）: (i) 検知できないのは「選ばれた索引よりよい索引があったはずの場合」＝**選ばれる索引名が変わらない変更**（末尾列の追加など）、(ii) 空の DO・`sqlite_stat1` 無しで測っている（統計が入った状態のプランは測っていない）、(iii) SQLite のバージョンに依存する
  - **書く文言は、書く前に実測し、実測出力を成果物として残す。** ADR-003 が claim 側の限界について課した規律（**再武装側の言葉を流用しない／書く前に測る**）は、この3箇所の書き換えにも同じく掛かる。**書き込む文はテスト自身の検知力についての断定であり、それを守るテストは原理的に置けないので、記録が唯一の裏取りになる。**
    - **測る対象:** `*_runnable_idx` の狭め方2形（`status = 'pending'` / `status IN ('pending')`）と `*_lease_idx` の狭め（述語に項を足す形）を、**`jobs` / `outbox_events` の両表**について。各セルで「再武装アサーション」「claim アサーション」がそれぞれ緑か赤かを記録する
    - **測り方:** DO プール上に同型テーブルを作って部分述語を変え、`EXPLAIN QUERY PLAN` の選択索引を見る。**判定の権威は DO プール（workerd 同梱の SQLite）であり、ローカルの `sqlite3` ではない**
    - **記録先:** `.thread/84/progress.md` の「**ステップ5 の『置き換え文の実測』の記録**」節（AC-5 の「ステップ2 の『赤の確認』の記録」節と同じ形）。**AC-9 はこの節と書かれた文言の一致を見て判定する**
    - **測定に使った probe は残さない** — ステップ2 と同じ理由（DO プールの include に一致するファイルは `pnpm test` に拾われる）。出力を節へ移したうえで削除する
- **理由:** claim 側に2本目を置いた時点でこれらの断定は偽になる。コードだけ直してドキュメントを置き去りにすると、`CLAUDE.md`「乖離を docs に記録しない」の逆側へ倒れる。
- **触らない5箇所目:** `packages/core/src/adapters/cloudflare/alarmSchedule.ts:34-40`（「The only thing that notices is the EQP assertion in `alarmSchedule.integration.test.ts`」）は**射程が「冗長述語を落とした場合」に限定されているので修正後も真**である。除外の判定基準は adr.md ADR-006 が持つ。
- **`spec/` 側の同型の一文も触らない — ただし理由は「真だから」ではない:** `spec/testcases/async/outboxDelivery.md:14` が「部分述語を**狭める**変更だけは検知できない」を持つ。**この一文は本 Issue の変更と無関係に現状すでに不正確である**（`TC-outboxDelivery-006` の射程は再武装4本＝2種の部分索引すべてであり、lease 側の狭めも `IN ('pending')` 形の狭めも現に検知される）。**触らない理由は `spec/` が本 Issue の射程外だから（AC-7）であって、この一文が真だからではない。** 是正は spec 側整備の持ち分である。判定は adr.md ADR-006 が持つ。

### 6. runbook の 12.5 を改訂し、章14 から `#84` の行を落とす

- **対象ファイル:** `docs/runtime_cloudflare.md`
- **変更内容:**
  - **12.5（`:892-901`）** — **節の導入文（`:892`）と1つ目の bullet（`:894`）の両方が修正後は偽になるので、2つとも差し替える。**
    - **`:892` の導入文**「The claim `SELECT` **reads the runnable set** and sorts the part of it that is due:」— 読むのは実行可能集合そのものではなく「**実行可能集合 ∧ due**」になるので、「reads the due part of the runnable set and sorts it」に相当する形へ書き換える。この文は直下の bullet 群の主語を与えているので、`:894` だけを差し替えると**節の見出し文と bullet が食い違う**
    - **`:894` の bullet**「The leased status is a bind parameter, so the planner cannot use the partial index …」— 走査は「実行可能集合 ∧ due」に比例する（**実行可能集合そのものではなくなった**）。索引は `*_runnable_idx` であり、`next_run_at` は索引制約として効く
    - **ソートは変わらず「実行可能集合 ∧ due」ぶん載り、件数上限では有界にならない**（`LIMIT` は取得件数に掛かってソート対象には掛からない）。したがって**「1起床のコストが backlog サイズから独立した」とは書かない** — 独立していないという結論（`:896` / `:897`）はそのまま残る
    - `:899` の「ソートを受け入れるのは飢餓回避のため」はそのまま残す
  - **`:901`（No index name is given here）を削除し、索引名を書く。** 書けるようになった条件は「プランを測るアサーションが `rowRunner.integration.test.ts` にあること」なので、その1文を同時に置く（`CLAUDE.md`「保証は破れたときに落ちるテストを伴う」）
  - **章14 の `:984`「Which index the claim `SELECT` resolves to | #84」の行を削除する。**
  - **限界を2つ並記する:** (i) 実測は SQLite の特定バージョンのプランナに対するものであり、workerd 同梱の SQLite が変われば選択は変わりうる（それを検知するのは同じアサーションである）、(ii) アサーションは**空の DO・`sqlite_stat1` 無し**で測っており、統計が入った状態のプランは測っていない（このリポジトリで `ANALYZE` を誰も実行しないことが前提を成立させている）
- **理由:** runbook が明示的に本 Issue へ委ねている2箇所であり、閉じないと「#84 は閉じたのに runbook が未決だと言っている」状態が残る。

### 7. 検証

- **変更内容:**
  - `pnpm typecheck && pnpm lint:fix && pnpm format`
  - `pnpm test`（DO プールを含む全体）
  - `git status --porcelain spec/` の**出力が空であること**を確認する（AC-7）。**`git diff --name-only` は使わない** — インデックスに入った変更も未追跡ファイルも映さないので、`spec/` 配下に新規ファイルが置かれても検知できない
  - `git status --porcelain` 全体を見て、**想定外の未追跡ファイルが残っていないこと**を確認する（調査用の probe テストなど。DO プールの include に一致するファイルは追加設定なしで `pnpm test` に拾われる）
  - `git diff` で `schema/plan.ts` の**DDL 文字列が1文字も変わっていないこと**を確認する（JSDoc だけを触ったこと。DDL が動くと初期化済みのローカル DO の作り直しが要る話になる）
- **理由:** 本 Issue の主張は「コードを直すと spec の断定が真になる」であり、spec が動いていないことは主張の一部である。

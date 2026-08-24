# 進捗と観測記録 — Issue #84

## ステップ2 の「赤の確認」の記録

EQP アサーション（`packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts`）をステップ3 のリテラル化より**先に**置き、その時点（`leasedStatus` がバインドのまま、テストのバインドは3つ）で実行した結果:

```
❯ packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts (2 tests | 2 failed)
  × resolves 'jobs''s claim from 'jobs_runnable_idx'
  × resolves 'outbox_events''s claim from 'outbox_runnable_idx'

AssertionError: expected 'SEARCH jobs USING INDEX jobs_complete…' to contain 'jobs_runnable_idx'
- jobs_runnable_idx
+ SEARCH jobs USING INDEX jobs_completed_idx (status=?)
+ USE TEMP B-TREE FOR ORDER BY

AssertionError: expected 'SEARCH outbox_events USING INDEX outb…' to contain 'outbox_runnable_idx'
- outbox_runnable_idx
+ SEARCH outbox_events USING INDEX outbox_completed_idx (status=?)
+ USE TEMP B-TREE FOR ORDER BY

Test Files  1 failed (1)
     Tests  2 failed (2)
```

**2ケースとも赤。失敗理由は `*_completed_idx` が返っていて期待索引名を含まないことである**（exec のバインド数エラーではない）。

ステップ3（`IN ('pending', '<leasedStatus>')` へのリテラル化 + `exec` のバインドを2つへ）を入れたあと、同じコマンドで:

```
Test Files  1 passed (1)
     Tests  2 passed (2)
```

回帰（ステップ3 直後に1本ずつ実行）:

```
jobRunner.integration.test.ts     Tests  15 passed (15)
outboxRelay.integration.test.ts   Tests  13 passed (13)
schema.integration.test.ts        Tests   7 passed  (7)
```

## ステップ5 の「置き換え文の実測」の記録

**測り方:** DO プール（workerd 同梱の SQLite）上で初期化済みの Identity Directory DO に対し、`*_runnable_idx` / `*_lease_idx` を `DROP INDEX` して狭めた部分述語で作り直し、(i) 再武装の runnable 文（`ALARM_MINIMUM_QUERIES[0]` / `[2]`）、(ii) 再武装の leased 文（`[1]` / `[3]`）、(iii) `claimCandidatesQuery(descriptor)`（バインド2つ）の3本について `EXPLAIN QUERY PLAN` の選択索引を読んだ。GREEN / RED は各アサーションの判定条件そのもの（再武装＝期待索引名を含み `SCAN` を含まない／claim＝`*_runnable_idx` を含み `SCAN` を含まず `SEARCH` 行が `next_run_at` を含む）。**測定に使った probe は記録後に削除した。**

生の出力:

```
### jobs / baseline (current DDL)
rearm-runnable: GREEN :: SEARCH jobs USING COVERING INDEX jobs_runnable_idx (status=?)
rearm-lease   : GREEN :: SEARCH jobs USING COVERING INDEX jobs_lease_idx (status=?)
claim         : GREEN :: SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY

### jobs / runnable narrowed to status = 'pending'
rearm-runnable: GREEN :: SEARCH jobs USING COVERING INDEX jobs_runnable_idx (status=?)
rearm-lease   : GREEN :: SEARCH jobs USING COVERING INDEX jobs_lease_idx (status=?)
claim         : RED :: SEARCH jobs USING INDEX jobs_completed_idx (status=?) | USE TEMP B-TREE FOR ORDER BY

### jobs / runnable narrowed to status IN ('pending')
rearm-runnable: RED :: SEARCH jobs USING INDEX jobs_completed_idx (status=?)
rearm-lease   : GREEN :: SEARCH jobs USING COVERING INDEX jobs_lease_idx (status=?)
claim         : RED :: SEARCH jobs USING INDEX jobs_completed_idx (status=?) | USE TEMP B-TREE FOR ORDER BY

### jobs / lease narrowed with AND lease_until IS NOT NULL
rearm-runnable: GREEN :: SEARCH jobs USING COVERING INDEX jobs_runnable_idx (status=?)
rearm-lease   : RED :: SEARCH jobs USING INDEX jobs_completed_idx (status=?)
claim         : GREEN :: SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY

### outbox_events / baseline (current DDL)
rearm-runnable: GREEN :: SEARCH outbox_events USING COVERING INDEX outbox_runnable_idx (status=?)
rearm-lease   : GREEN :: SEARCH outbox_events USING COVERING INDEX outbox_lease_idx (status=?)
claim         : GREEN :: SEARCH outbox_events USING INDEX outbox_runnable_idx (status=? AND next_run_at>? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY

### outbox_events / runnable narrowed to status = 'pending'
rearm-runnable: GREEN :: SEARCH outbox_events USING COVERING INDEX outbox_runnable_idx (status=?)
rearm-lease   : GREEN :: SEARCH outbox_events USING COVERING INDEX outbox_lease_idx (status=?)
claim         : RED :: SEARCH outbox_events USING INDEX outbox_completed_idx (status=?) | USE TEMP B-TREE FOR ORDER BY

### outbox_events / runnable narrowed to status IN ('pending')
rearm-runnable: RED :: SEARCH outbox_events USING INDEX outbox_completed_idx (status=?)
rearm-lease   : GREEN :: SEARCH outbox_events USING COVERING INDEX outbox_lease_idx (status=?)
claim         : RED :: SEARCH outbox_events USING INDEX outbox_completed_idx (status=?) | USE TEMP B-TREE FOR ORDER BY

### outbox_events / lease narrowed with AND lease_until IS NOT NULL
rearm-runnable: GREEN :: SEARCH outbox_events USING COVERING INDEX outbox_runnable_idx (status=?)
rearm-lease   : RED :: SEARCH outbox_events USING INDEX outbox_completed_idx (status=?)
claim         : GREEN :: SEARCH outbox_events USING INDEX outbox_runnable_idx (status=? AND next_run_at>? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY
```

**マトリクス（`jobs` / `outbox_events` で完全に一致した）:**

| 狭め方 | 再武装アサーション（`alarmSchedule.integration.test.ts`） | claim アサーション（`rowRunner.integration.test.ts`） |
|---|---|---|
| `*_runnable_idx` を `status = 'pending'` へ | **緑（検知しない）** | **赤** |
| `*_runnable_idx` を `status IN ('pending')` へ | **赤** | **赤** |
| `*_lease_idx` に `AND lease_until IS NOT NULL` を足す | **赤**（leased 文） | 緑（claim はこの索引を触らない） |

**書ける結論:** 検知するアサーションの顔ぶれは**狭め方の綴りに依存する**。実測した3つの綴りのいずれについても少なくとも1本が落ちるので、**「狭める変更がどのアサーションからも検知されない」という限界は、実測した綴りの範囲では残らない。** 「狭める変更は検知できない」とも「狭める変更は必ず claim 側が検知する」とも書けない — どちらも上の表に反する。

**残る限界（実測されたのはこの3点だけ）:** (i) 検知できないのは「選ばれた索引よりよい索引があったはずの場合」＝選ばれる索引名が変わらない変更（末尾列の追加など）、(ii) 空の DO・`sqlite_stat1` 無しで測っており、統計が入った状態のプランは測っていない、(iii) SQLite のバージョンに依存する。

### 追記（レビュー3周目）— 列構成の組み替え・部分述語を広げる変更を、両アサーションについて測る

上の表は**狭める変更**しか持たず、**列構成の組み替え／部分述語を広げる変更**については claim 側の probe 出力（「レビュー2周目の実測」節）しか残っていなかった。runbook 7.2 の表を「索引 × 変更の種類」へ拡張するにあたり、**未記録の4行**（`*_runnable_idx` × 2種の**再武装側**、`*_lease_idx` × 2種の**両側**）を測った。

**測り方:** probe ではなく `schema/plan.ts` の DDL を1シナリオずつ書き換え、`rowRunner.integration.test.ts` と `alarmSchedule.integration.test.ts` の2ファイルを同時に走らせた（`pnpm test:integration:cf <2ファイル>`）。判定は各アサーションが実際に赤になるかどうかそのものである。**各シナリオの実行後に DDL は `git checkout` で元へ戻した。**

ベースライン: `Test Files 2 passed (2) / Tests 14 passed (14)`。

```
### *_runnable_idx / 列構成を (next_run_at, status) へ組み替え
× resolves 'jobs''s claim from 'jobs_runnable_idx'
× resolves 'outbox_events''s claim from 'outbox_runnable_idx'
× resolves the 'jobs, runnable minimum' from 'jobs_runnable_idx'
× resolves the 'outbox_events, runnable minimum' from 'outbox_runnable_idx'
AssertionError: expected 'SEARCH jobs USING INDEX jobs_complete…' to contain 'jobs_runnable_idx'
Test Files  2 failed (2) / Tests  4 failed | 10 passed (14)

### *_runnable_idx / 部分述語を広げる（jobs: IN ('pending','running','done') / outbox_events: IN ('pending','publishing','published')）
× resolves 'jobs''s claim from 'jobs_runnable_idx'
× resolves 'outbox_events''s claim from 'outbox_runnable_idx'
× resolves the 'jobs, runnable minimum' from 'jobs_runnable_idx'
× resolves the 'outbox_events, runnable minimum' from 'outbox_runnable_idx'
AssertionError: expected 'SEARCH jobs USING INDEX jobs_complete…' to contain 'jobs_runnable_idx'
Test Files  2 failed (2) / Tests  4 failed | 10 passed (14)

### *_lease_idx / 列構成を (lease_until, status) へ組み替え
× resolves the 'jobs, leased minimum' from 'jobs_lease_idx'
× resolves the 'outbox_events, leased minimum' from 'outbox_lease_idx'
AssertionError: expected 'SEARCH jobs USING INDEX jobs_complete…' to contain 'jobs_lease_idx'
Test Files  1 failed | 1 passed (2) / Tests  2 failed | 12 passed (14)
（rowRunner.integration.test.ts は 2 ケースとも緑）

### *_lease_idx / 部分述語を広げる（jobs: IN ('running','done') / outbox_events: IN ('publishing','published')）
× resolves the 'jobs, leased minimum' from 'jobs_lease_idx'
× resolves the 'outbox_events, leased minimum' from 'outbox_lease_idx'
AssertionError: expected 'SEARCH jobs USING INDEX jobs_complete…' to contain 'jobs_lease_idx'
Test Files  1 failed | 1 passed (2) / Tests  2 failed | 12 passed (14)
（rowRunner.integration.test.ts は 2 ケースとも緑）
```

**読み取れること（`jobs` / `outbox_events` で完全に一致した）:**

| 索引 | 変更の種類 | 再武装アサーション | claim アサーション |
|---|---|---|---|
| `*_runnable_idx` | 列構成の組み替え | **赤** | **赤** |
| `*_runnable_idx` | 部分述語の拡大 | **赤** | **赤** |
| `*_lease_idx` | 列構成の組み替え | **赤** | 緑（claim はこの索引を読まない） |
| `*_lease_idx` | 部分述語の拡大 | **赤** | 緑（同上） |

**この4行は「索引を限定せずに『両方が赤になる』とは書けない」ことを示す。** 索引を限定しない断定を置かないという規律は ADR-009 が持つ。狭める3行（上の表）とあわせた7行が runbook 7.2 の表の全行であり、**同じ7シナリオを同じ手順で再実行して7行とも再現することを確認済みである。**

### 追記（レビュー4周目）— 7.2 の散文の断定を表の行へ吸収するための4行を測る

runbook 7.2 に残っていた散文の断定（「冗長述語の削除」「末尾列の追加」）を表の行として吸収するにあたり、**その4行を独立に実測した。** ADR-009 の「セルは実測に1対1で対応する」に従い、**各出力がどのセルに対応するかを併記する。**

**測り方:** 前節と同じ — 1シナリオずつ `schema/plan.ts` の DDL または `alarmSchedule.ts` / `rowRunner.ts` の文を書き換え、`rowRunner.integration.test.ts` と `alarmSchedule.integration.test.ts` の2ファイルを同時に走らせた（`pnpm test:integration:cf <2ファイル>`）。判定は各アサーションが実際に赤になるかどうかそのもの。**各シナリオの実行後に `git checkout` で元へ戻した。**

ベースライン: `Test Files 2 passed (2) / Tests 14 passed (14)`。

```
### 再武装の runnable 文が冗長項 `AND status IN ('pending','running')` を落とす（→ WHERE status = 'pending'）
× resolves the 'jobs, runnable minimum' from 'jobs_runnable_idx'
× resolves the 'outbox_events, runnable minimum' from 'outbox_runnable_idx'
AssertionError: expected 'SEARCH jobs USING INDEX jobs_complete…' to contain 'jobs_runnable_idx'
Test Files  1 failed | 1 passed (2) / Tests  2 failed | 12 passed (14)
（rowRunner.integration.test.ts は 2 ケースとも緑。alarmSchedule の挙動ケースも全緑＝答えは変わらない）

### claim の SELECT が冗長項 `AND next_run_at IS NOT NULL` を落とす
Test Files  2 passed (2) / Tests  14 passed (14)

### *_runnable_idx に末尾列を追加（(status, next_run_at, attempt)）
Test Files  2 passed (2) / Tests  14 passed (14)

### *_lease_idx に末尾列を追加（(status, lease_until, attempt)）
Test Files  2 passed (2) / Tests  14 passed (14)
```

**セルとの対応（`jobs` / `outbox_events` で完全に一致した）:**

| 出力 | 対応する 7.2 の表の行 | 再武装アサーション | claim アサーション |
|---|---|---|---|
| 1本目 | `*_runnable_idx` / 「再武装の runnable 文が冗長な `IN` 項を落とす」 | **赤** | 緑 |
| 2本目 | `*_runnable_idx` / 「claim の `SELECT` が冗長な `next_run_at IS NOT NULL` を落とす」 | 緑 | 緑 |
| 3本目 | `*_runnable_idx` / 「末尾列を追加」 | 緑 | 緑 |
| 4本目 | `*_lease_idx` / 「末尾列を追加」 | 緑 | 緑 |

### 追記（レビュー4周目）— 削除した散文が名指ししていた項は、冗長な項ではなかった

削除した `:441` の段落は「a runnable minimum that loses its `AND status = 'pending'`」が `*_completed_idx` へ落ちて再武装アサーションが落とす、と書いていた。**この綴りは実測に反する。** `AND status = 'pending'` は答えを決める項のほうであり、冗長なのは `:435` が書いているとおり `IN` 項のほうである。実際に `AND status = 'pending'` を落として測ると:

```
### 再武装の runnable 文から `AND status = 'pending'` を落とす（→ WHERE status IN ('pending','running')）
× takes the minimum across both tables and both row states (TC-outboxDelivery-006)
× counts a leased row by its lease, not its past due time (TC-outboxDelivery-007)
AssertionError: expected 1000 to be 3000 / expected 1000 to be 8000
Test Files  1 failed | 1 passed (2) / Tests  2 failed | 12 passed (14)
```

**EQP アサーションは4本とも緑のまま**（プランは `*_runnable_idx` を選び続ける）で、赤になったのは**再武装の挙動ケース2本**である — つまりこの変更は「プランではなく答え」を変える。`:437`（「dropping either mechanism costs a plan, not an answer」）が成り立つのは `IN` 項を落とす綴りのほうであり、表へ吸収する行はそちらで書いた。**表の行が `AND status = 'pending'` ではなく `IN` 項を名指しているのはこの実測による。**

## レビュー2周目の実測

### 索引の削除・改名（`rowRunner.integration.test.ts:14-16` の帰属の裏取り）

**測り方:** DO プール上で初期化済みの Identity Directory DO に対し、`*_runnable_idx` を `DROP INDEX`（削除）または `DROP INDEX` + `*_runnable_v2` として同一定義で作り直し（改名）、`claimCandidatesQuery(descriptor)`（バインド2つ）に `EXPLAIN QUERY PLAN` を掛けた。GREEN / RED は `rowRunner.integration.test.ts` の3アサーションそのもの（期待索引名を含む／`SCAN` を含まない／期待索引名の `SEARCH` 行が `next_run_at` を含む）を probe 内で評価した値である。**probe は記録後に削除した。**

```
jobs / baseline: GREEN :: SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY
outbox_events / baseline: GREEN :: SEARCH outbox_events USING INDEX outbox_runnable_idx (status=? AND next_run_at>? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY
jobs / deleted (index dropped): RED :: SEARCH jobs USING INDEX jobs_completed_idx (status=?) | USE TEMP B-TREE FOR ORDER BY
outbox_events / deleted (index dropped): RED :: SEARCH outbox_events USING INDEX outbox_completed_idx (status=?) | USE TEMP B-TREE FOR ORDER BY
jobs / renamed to *_runnable_v2: RED :: SEARCH jobs USING INDEX jobs_runnable_v2 (status=? AND next_run_at>? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY
outbox_events / renamed to *_runnable_v2: RED :: SEARCH outbox_events USING INDEX outbox_runnable_v2 (status=? AND next_run_at>? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY
```

**4通り（`jobs` / `outbox_events` × 削除 / 改名）すべてで claim 側も RED。** 削除ではプランが `*_completed_idx` へ落ち、改名ではプランが新しい名前を名乗るので、どちらも `toContain(<期待索引名>)` が不成立になる。したがって「削除・改名は `schema.integration.test.ts` を赤にし本テストは赤にしない」は偽であり、**両方が赤になる**。原因を名指しできるのは名前の一覧全体を比較する `schema.integration.test.ts` の側だけである。

### 冗長述語（`AND next_run_at IS NOT NULL`）の削除

`claimCandidatesQuery` からこの項だけを落とした状態で本テストを実行:

```
Test Files  1 passed (1)
     Tests  2 passed (2)
```

**緑。claim 側では冗長述語の削除は検知されない**（`rowRunner.integration.test.ts:88-91` が `next_run_at` を部分一致で書いているのは、まさにこの変更で落ちないようにするため）。測定後に述語は元へ戻した。

### 列構成の組み替え・部分述語を広げる変更

同じ probe で、`*_runnable_idx` を `(next_run_at, status)` へ組み替えた場合と、部分述語を広げた場合（`jobs` は `IN ('pending','running','done')`、`outbox_events` は `IN ('pending','publishing','published')`）を測った:

```
jobs / column list reworked to (next_run_at, status): RED :: SEARCH jobs USING INDEX jobs_completed_idx (status=?) | USE TEMP B-TREE FOR ORDER BY
outbox_events / column list reworked to (next_run_at, status): RED :: SEARCH outbox_events USING INDEX outbox_completed_idx (status=?) | USE TEMP B-TREE FOR ORDER BY
jobs / partial predicate widened: RED :: SEARCH jobs USING INDEX jobs_completed_idx (status=?) | USE TEMP B-TREE FOR ORDER BY
outbox_events / partial predicate widened: RED :: SEARCH outbox_events USING INDEX outbox_completed_idx (status=?) | USE TEMP B-TREE FOR ORDER BY
```

**両表とも RED。** 「列構成の組み替え」「部分述語を広げる変更」は claim 側でも検知される。

## レビュー5周目の実測 — 補助条件を `next_run_at<` へ狭めた後の検知力（B-001）

**測り方:** `rowRunner.integration.test.ts` の補助条件を `toContain("next_run_at")` から `toContain("next_run_at<")` へ狭めた状態で、`claimCandidatesQuery` の `WHERE` 句を3通りに書き換えて `pnpm test:integration:cf packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts` を走らせた。プラン文字列は `details` を一時的に `console.log` して採取した（採取後に削除。本体の書き換えはいずれも実行後に `git checkout` で復元した）。

```
### control（現状） :: 緑（Test Files 1 passed (1) / Tests 2 passed (2)）
SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY
SEARCH outbox_events USING INDEX outbox_runnable_idx (status=? AND next_run_at>? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY

### `AND next_run_at IS NOT NULL` を削除 :: 緑（Test Files 1 passed (1) / Tests 2 passed (2)）
SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY
SEARCH outbox_events USING INDEX outbox_runnable_idx (status=? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY

### due を索引制約から外す（`next_run_at <= ?` を `attempt <= ?` へ差し替え） :: 赤（Test Files 1 failed (1) / Tests 2 failed (2)）
SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>?) | USE TEMP B-TREE FOR ORDER BY
SEARCH outbox_events USING INDEX outbox_runnable_idx (status=? AND next_run_at>?) | USE TEMP B-TREE FOR ORDER BY

AssertionError: expected 'SEARCH jobs USING INDEX jobs_runnable…' to contain 'next_run_at<'
  Expected: "next_run_at<"
  Received: "SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>?)"
AssertionError: expected 'SEARCH outbox_events USING INDEX outb…' to contain 'next_run_at<'
  Expected: "next_run_at<"
  Received: "SEARCH outbox_events USING INDEX outbox_runnable_idx (status=? AND next_run_at>?)"
```

狭めた後は **control と `IS NOT NULL` 削除で緑、due を索引制約から外した形でのみ2ケースとも赤** になる。

対照として、補助条件を狭める前の `toContain("next_run_at")` のまま、同じ「due を索引制約から外す」書き換えを本体へ入れて走らせると:

```
Test Files  1 passed (1)
     Tests  2 passed (2)
```

**緑。** プランに残る下限 `next_run_at>?` だけで部分一致が成立するため、狭める前の綴りはこの書き換えを検知しない（B-001 の指摘そのもの）。この対照も実行後に本体・テストとも元へ戻した。

## レビュー6周目の実測

R5 で claim 側の補助条件を `next_run_at<` へ狭めた後、**(1) 7.2 の表へ足す新しい行、(2) 末尾列追加の2行の測り直し、(3) `not.toContain("SCAN")` が単独で赤になる変異の有無**を実測した。ADR-003（書く文言は実測して成果物に残す）と ADR-009（セルは実測に1対1）に従い、各出力がどのセルに対応するかを併記する。

**測り方:** 1シナリオずつ `packages/core/src/adapters/cloudflare/rowRunner.ts` の `claimCandidatesQuery` または `schema/plan.ts` の DDL を書き換え、`pnpm test:integration:cf --silent=false --reporter=verbose` で `rowRunner.integration.test.ts` と `alarmSchedule.integration.test.ts` の2ファイルを同時に走らせた。**アサーションごとの緑/赤を採るために**、`rowRunner.integration.test.ts` の3アサーションの直前へ一時的に `console.log` を1つ入れ、プラン文字列と3アサーションそれぞれの評価値を出力させた（`vitest` は最初に落ちたアサーションで停止するので、赤の内訳は実行結果だけからは読めない）。表記は `A1-name` = `toContain(<期待索引名>)`、`A2-noSCAN` = `not.toContain("SCAN")`、`A3-due` = 期待索引名を含む `SEARCH` 行が `next_run_at<` を含む、である。**書き換えと `console.log` はいずれも実行後に `git checkout` で復元した。**

### control（現状）

```
PROBE[jobs_runnable_idx] PLAN= SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY :: A1-name=GREEN A2-noSCAN=GREEN A3-due=GREEN
PROBE[outbox_runnable_idx] PLAN= SEARCH outbox_events USING INDEX outbox_runnable_idx (status=? AND next_run_at>? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY :: A1-name=GREEN A2-noSCAN=GREEN A3-due=GREEN
Test Files  2 passed (2) / Tests  14 passed (14)
```

### (1) 7.2 の表へ足す新しい行 — claim の `SELECT` が due 項を索引制約から落とす

`claimCandidatesQuery` の `next_run_at <= ?` を `attempt <= ?` へ差し替えた（バインド数は2のまま）。

```
PROBE[jobs_runnable_idx] PLAN= SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>?) | USE TEMP B-TREE FOR ORDER BY :: A1-name=GREEN A2-noSCAN=GREEN A3-due=RED
PROBE[outbox_runnable_idx] PLAN= SEARCH outbox_events USING INDEX outbox_runnable_idx (status=? AND next_run_at>?) | USE TEMP B-TREE FOR ORDER BY :: A1-name=GREEN A2-noSCAN=GREEN A3-due=RED
× the claim SELECT seeks the runnable index > resolves 'jobs''s claim from 'jobs_runnable_idx'
× the claim SELECT seeks the runnable index > resolves 'outbox_events''s claim from 'outbox_runnable_idx'
AssertionError: expected 'SEARCH jobs USING INDEX jobs_runnable…' to contain 'next_run_at<'
AssertionError: expected 'SEARCH outbox_events USING INDEX outb…' to contain 'next_run_at<'
Test Files  1 failed | 1 passed (2) / Tests  2 failed | 12 passed (14)
```

**再武装アサーション: 緑（`alarmSchedule.integration.test.ts` は14件中12件すべて緑 — EQP 4件も挙動ケースも落ちない）。claim アサーション: 赤（2ケースとも）。** 対応するセル: `*_runnable_idx` × 「claim の `SELECT` が due 項を索引制約から落とす」 → 再武装 = 緑（再武装の4文は `next_run_at` の上限項を持たない）／ claim = **赤**。**赤になるのは3アサーションのうち `A3-due` だけである**（`jobs` / `outbox_events` で一致）。

### (2) 末尾列追加の測り直し（R5 で `next_run_at<` へ狭めた後）

#### `*_runnable_idx` に末尾列を追加（`(status, next_run_at, attempt)`）

```
PROBE[jobs_runnable_idx] PLAN= SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY :: A1-name=GREEN A2-noSCAN=GREEN A3-due=GREEN
PROBE[outbox_runnable_idx] PLAN= SEARCH outbox_events USING INDEX outbox_runnable_idx (status=? AND next_run_at>? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY :: A1-name=GREEN A2-noSCAN=GREEN A3-due=GREEN
Test Files  2 passed (2) / Tests  14 passed (14)
```

#### `*_lease_idx` に末尾列を追加（`(status, lease_until, attempt)`）

```
PROBE[jobs_runnable_idx] PLAN= SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY :: A1-name=GREEN A2-noSCAN=GREEN A3-due=GREEN
PROBE[outbox_runnable_idx] PLAN= SEARCH outbox_events USING INDEX outbox_runnable_idx (status=? AND next_run_at>? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY :: A1-name=GREEN A2-noSCAN=GREEN A3-due=GREEN
Test Files  2 passed (2) / Tests  14 passed (14)
```

**どちらも両アサーションとも緑で、既存のセル値（7.2 の表の「a column appended」2行 = 緑／緑）は R5 の狭めのあとも真である。** claim 側のプラン文字列も control と1文字も変わらない — 末尾列は索引制約の並び（`status=? AND next_run_at>? AND next_run_at<?`）を動かさないので、`next_run_at<` へ狭めた綴りでも一致し続ける。**訂正の必要は無い。**

### (3) `not.toContain("SCAN")` が単独で赤になる変異はあるか

同じ probe で、`SCAN` を出す2つの形と、`*_completed_idx` へ落ちる形を測った。

#### `*_runnable_idx` の部分述語を `status = 'pending'` へ狭める（7.2 の既存行の内訳を採る）

```
PROBE[jobs_runnable_idx] PLAN= SEARCH jobs USING INDEX jobs_completed_idx (status=?) | USE TEMP B-TREE FOR ORDER BY :: A1-name=RED A2-noSCAN=GREEN A3-due=RED
PROBE[outbox_runnable_idx] PLAN= SEARCH outbox_events USING INDEX outbox_completed_idx (status=?) | USE TEMP B-TREE FOR ORDER BY :: A1-name=RED A2-noSCAN=GREEN A3-due=RED
AssertionError: expected 'SEARCH jobs USING INDEX jobs_complete…' to contain 'jobs_runnable_idx'
Test Files  1 failed | 1 passed (2) / Tests  2 failed | 12 passed (14)
```

#### claim の `SELECT` が `status IN (…)` 項ごと落ちる（全表走査）

```
PROBE[jobs_runnable_idx] PLAN= SCAN jobs | USE TEMP B-TREE FOR ORDER BY :: A1-name=RED A2-noSCAN=RED A3-due=RED
PROBE[outbox_runnable_idx] PLAN= SCAN outbox_events | USE TEMP B-TREE FOR ORDER BY :: A1-name=RED A2-noSCAN=RED A3-due=RED
AssertionError: expected 'SCAN jobs\nUSE TEMP B-TREE FOR ORDER …' to contain 'jobs_runnable_idx'
Test Files  1 failed | 1 passed (2) / Tests  2 failed | 12 passed (14)
```

#### 索引の全走査（`SCAN … USING INDEX <期待索引名>`）

`SCAN` と期待索引名が**同じ行に同居する**唯一の形を作為的に構成した — `*_runnable_idx` を非部分索引 `(next_run_at)` へ再定義し、claim の `WHERE` を `attempt >= ?` へ差し替えて `ORDER BY next_run_at` だけが索引に懸かる状態にした（バインド数は2のまま）。

```
PROBE[jobs_runnable_idx] PLAN= SCAN jobs USING INDEX jobs_runnable_idx :: A1-name=GREEN A2-noSCAN=RED A3-due=RED
PROBE[outbox_runnable_idx] PLAN= SCAN outbox_events USING INDEX outbox_runnable_idx :: A1-name=GREEN A2-noSCAN=RED A3-due=RED
AssertionError: expected 'SCAN jobs USING INDEX jobs_runnable_i…' not to contain 'SCAN'
AssertionError: expected 'SCAN outbox_events USING INDEX outbox…' not to contain 'SCAN'
Test Files  1 failed (1) / Tests  2 failed (2)
```

**`A2-noSCAN` が最初に落ちるアサーションになるのはこの形だけであり、そこでも `A3-due` が同時に赤になる。単独で赤になる変異は観測できなかった。**

**構造的な説明（実測で裏づけた形）:** claim の文は**単表・副問合せ無し**なので、SQLite が出す access 行は1本だけである。上で測った6通りのプランはいずれも access 行が1本（`SEARCH …` か `SCAN …`）で、残りは `USE TEMP B-TREE FOR ORDER BY` の1行だけだった。したがって access 行が `SCAN` になった瞬間に**期待索引名を含む `SEARCH` 行は0本**になり、`searchLines.join("\n")` が空文字列になって `A3-due` が必ず赤になる。**課題文が示した説明（「`SCAN` が出れば `SEARCH` 行が0本になり他のアサーションも同時に赤になる」）は成り立つが、成り立つ相手は `A1-name` ではなく `A3-due` である** — `SCAN … USING INDEX <期待索引名>` の形では access 行が期待索引名を綴るので `A1-name` は緑のまま残る（上の3本目）。**「`SCAN` が赤なら `A3-due` も赤」が実測された不変条件であり、「`A1-name` も赤」ではない。**

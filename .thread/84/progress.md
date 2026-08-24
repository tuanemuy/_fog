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

## レビュー7周目の実測 — claim の `SELECT` が leased status をバインドへ戻す

`rowRunner.ts:196-198`（「leased status をバインドへ戻すのを検知するのは `EXPLAIN QUERY PLAN` アサーションだけ」）は ADR-010 の追記で**許可側**と判定されたが、判別式 (3) が要求する実測セルが 7.2 の表に無く、12.5 の散文（`docs/runtime_cloudflare.md:915`）はプランの帰結だけを述べて検知側を書いていない。**セルを埋めるために、この1変更を独立に実測した。**

**測り方:** これまでの節と同じ — `packages/core/src/adapters/cloudflare/rowRunner.ts` を1シナリオずつ書き換え、`pnpm test:integration:cf` を `rowRunner.integration.test.ts` と `alarmSchedule.integration.test.ts` の2ファイルに対して走らせた。**書き換えはいずれも実行後に `git checkout` で復元した。**

ベースライン: `Test Files 2 passed (2) / Tests 14 passed (14)`。

```
### (A) 本体だけをバインド形へ戻す（`IN ('pending', ?)` + `claimRows` の exec へ `descriptor.leasedStatus` を追加。テストのダミー値は2つのまま）
× resolves 'jobs''s claim from 'jobs_runnable_idx'
× resolves 'outbox_events''s claim from 'outbox_runnable_idx'
Error: Wrong number of parameter bindings for SQL query.
  ❯ rowRunner.integration.test.ts:74:12  （`exec` の呼び出しそのもの。アサーションには到達していない）
Test Files  1 failed | 1 passed (2) / Tests  2 failed | 12 passed (14)

### (B) (A) に加えて、テストのダミー値を3つへ増やす（冒頭コメントが「してはならない」と名指ししている編集）
× resolves 'jobs''s claim from 'jobs_runnable_idx'
× resolves 'outbox_events''s claim from 'outbox_runnable_idx'
AssertionError: expected 'SEARCH jobs USING INDEX jobs_complete…' to contain 'jobs_runnable_idx'
+ SEARCH jobs USING INDEX jobs_completed_idx (status=?)
+ USE TEMP B-TREE FOR ORDER BY
AssertionError: expected 'SEARCH outbox_events USING INDEX outb…' to contain 'outbox_runnable_idx'
+ SEARCH outbox_events USING INDEX outbox_completed_idx (status=?)
+ USE TEMP B-TREE FOR ORDER BY
  ❯ rowRunner.integration.test.ts:84:22  （`A1-name`）
Test Files  1 failed | 1 passed (2) / Tests  2 failed | 12 passed (14)
```

**セルとの対応（`jobs` / `outbox_events` で完全に一致した）:**

| 出力 | 対応する 7.2 の表の行 | 再武装アサーション | claim アサーション |
|---|---|---|---|
| (A) | `*_runnable_idx` / 「claim の `SELECT` が leased status をバインドへ戻す」 | 緑（`alarmSchedule.integration.test.ts` は12件すべて緑） | **赤**（バインド数エラー。アサーション到達前） |
| (B) | 同上 | 緑（同上） | **赤**（`A1-name`。プランが `*_completed_idx` へ落ちる） |

**2通りとも claim = 赤・再武装 = 緑なので、セルは1行で書ける。** 表のセルには両方の赤の出方を書いた — (A) だけを書くと「ダミー値を足せば緑になる」と読め、冒頭コメントが名指ししている失敗様式そのものを許すことになる。

## レビュー7周目の実測（追補）— 索引の削除・改名を表の行にする

突き合わせで、`rowRunner.integration.test.ts:15-20` が索引の削除・改名について検知結果（「`schema.integration.test.ts` を赤にし**このテストも赤にする**」）を述べているのに、**その変更種別が 7.2 の表に行を持たない**ことが分かった。断定自体は「レビュー2周目の実測」節の probe 出力と一致していて偽ではないので、閉じ方は**表に行を足す側**を採った（メインの裁定）。改名は「改名一般」ではなく、**実測に使った綴り `*_runnable_v2` を行に書く**ことで判別式 (2) を満たす。

**測り方:** 前節と同じ — `packages/core/src/adapters/cloudflare/schema/plan.ts` の DDL を1シナリオずつ書き換え、`pnpm test:integration:cf` を `rowRunner.integration.test.ts` と `alarmSchedule.integration.test.ts` の2ファイルに対して走らせた。判定は各アサーションが実際に赤になるかどうかそのものである。**書き換えは Edit の逆操作で1文字ずつ元へ戻した**（`packages/core/` に他作業の未コミット編集が同居しているため、`git checkout` によるファイル単位の巻き戻しは使っていない）。

ベースライン: `Test Files 2 passed (2) / Tests 14 passed (14)`。

```
### (C) `*_runnable_idx` を DDL から削除する（両表の CREATE INDEX を落とす）
× resolves 'jobs''s claim from 'jobs_runnable_idx'
× resolves 'outbox_events''s claim from 'outbox_runnable_idx'
× resolves the 'jobs, runnable minimum' from 'jobs_runnable_idx'
× resolves the 'outbox_events, runnable minimum' from 'outbox_runnable_idx'
Test Files  2 failed (2) / Tests  4 failed | 10 passed (14)

claim  : Received "SEARCH jobs USING INDEX jobs_completed_idx (status=?)
                   USE TEMP B-TREE FOR ORDER BY"
         Received "SEARCH outbox_events USING INDEX outbox_completed_idx (status=?)
                   USE TEMP B-TREE FOR ORDER BY"
再武装 : Received "SEARCH jobs USING INDEX jobs_completed_idx (status=?)"
         Received "SEARCH outbox_events USING INDEX outbox_completed_idx (status=?)"

### (D) `*_runnable_idx` を `*_runnable_v2` へ改名する（定義は1文字も変えない）
× resolves 'jobs''s claim from 'jobs_runnable_idx'
× resolves 'outbox_events''s claim from 'outbox_runnable_idx'
× resolves the 'jobs, runnable minimum' from 'jobs_runnable_idx'
× resolves the 'outbox_events, runnable minimum' from 'outbox_runnable_idx'
Test Files  2 failed (2) / Tests  4 failed | 10 passed (14)

claim  : Received "SEARCH jobs USING INDEX jobs_runnable_v2 (status=? AND next_run_at>? AND next_run_at<?)
                   USE TEMP B-TREE FOR ORDER BY"
再武装 : Received "SEARCH jobs USING COVERING INDEX jobs_runnable_v2 (status=?)"
         Received "SEARCH outbox_events USING COVERING INDEX outbox_runnable_v2 (status=?)"
```

**セルとの対応（`jobs` / `outbox_events` で完全に一致した）:**

| 出力 | 対応する 7.2 の表の行 | 再武装アサーション | claim アサーション |
|---|---|---|---|
| (C) | 表1 = `*_runnable_idx` / 「DDL から削除する」 | **赤**（`*_completed_idx` へ落ちる） | **赤**（同じ落ち方） |
| (D) | 表2 = `*_runnable_idx` / 「`*_runnable_v2` へ改名する」 | **赤**（プランは seek のままで、新しい綴りを名乗る） | **赤**（同上。索引制約の並びは control と同一） |

**削除と改名で赤の出方が違うので、セルにはその違いを書いた。** 削除は索引が無くなるので `*_completed_idx` へ落ち、改名は**プランが依然として同じ形の seek** でありながら `toContain(<期待索引名>)` が新しい名前と一致しないために落ちる。**表そのものの読み（緑/緑の3行）は変わらない** — 2行とも両列が赤だからである。

## レビュー7周目の突き合わせ — 規則の文言 ↔ 実在の記述

ADR-009（7.2 の検知性質は表のセルとしてのみ）と ADR-010（コード側は 7.2 の実測セルに解決できる文だけ / クラス量化は書かない）が、実在する記述のすべてに対して成り立っているかを**1文ずつ**突き合わせた。対象は ADR-010 が名指しする4ブロック（`schema/plan.ts` の `applyAsyncWorkTables` JSDoc、`rowRunner.ts` のガード関連、2つの EQP テストファイルの冒頭コメント）と、ADR-009 が名指しする 7.2 節（散文と表の全セル）である。

**判定の読み方.** 「検知範囲」を述べていない文（DDL の説明、正しさの説明、Limits、export の理由）は判別式の対象外なので `—` と記す。対象の文には ADR-010 の (1) 索引/文の名指し・(2) 具体的な綴りの名指し・(3) 対応する実測セル を順に当て、3つすべてを満たすものを**許可**、1つでも欠けるものを**禁止**とする。7.2 の行番号は上から `表1`〜`表15` で参照する（`表1` / `表2` / `表11` の3行が本ラウンドで足した行である）。

**7.2 の行の対応表:**

| 索引 | 変更 | 再武装 / claim | 実測の出所 |
|---|---|---|---|
| 表1 | `*_runnable_idx` を DDL から削除する | 赤 / 赤 | **R7（追補の節）** |
| 表2 | `*_runnable_idx` を `*_runnable_v2` へ改名する（定義はそのまま） | 赤 / 赤 | **R7（追補の節）** |
| 表3 | `*_runnable_idx` 列構成を `(next_run_at, status)` へ | 赤 / 赤 | R3 追記 1本目 |
| 表4 | `*_runnable_idx` 部分述語の拡大 | 赤 / 赤 | R3 追記 2本目 |
| 表5 | `*_runnable_idx` を `status = 'pending'` へ狭める | 緑 / 赤 | ステップ5 の表・R6 (3) |
| 表6 | `*_runnable_idx` を `status IN ('pending')` へ狭める | 赤 / 赤 | ステップ5 の表 |
| 表7 | `*_runnable_idx` に末尾列 `attempt` | 緑 / 緑 | R4 追記 3本目・R6 (2) |
| 表8 | 再武装の runnable 文が冗長 `IN` 項を落とす | 赤 / 緑 | R4 追記 1本目 |
| 表9 | claim が `next_run_at IS NOT NULL` を落とす | 緑 / 緑 | R4 追記 2本目・R5 |
| 表10 | claim が due 上限を索引制約から落とす | 緑 / 赤 | R6 (1) |
| 表11 | claim が leased status をバインドへ戻す | 緑 / 赤 | **R7（上節）** |
| 表12 | `*_lease_idx` 列構成を `(lease_until, status)` へ | 赤 / 緑 | R3 追記 3本目 |
| 表13 | `*_lease_idx` 部分述語の拡大 | 赤 / 緑 | R3 追記 4本目 |
| 表14 | `*_lease_idx` に `AND lease_until IS NOT NULL` | 赤 / 緑 | ステップ5 の表 |
| 表15 | `*_lease_idx` に末尾列 `attempt` | 緑 / 緑 | R4 追記 4本目・R6 (2) |

### ブロックA — `schema/plan.ts` の `applyAsyncWorkTables` JSDoc（15文）

| # | 文 | 判別式 | 根拠 | 対応する 7.2 の行 | 実測との一致 |
|---|---|---|---|---|---|
| A1 | "DDL shared by both DO classes: the two asynchronous-work tables and their three indexes each." | — | 検知範囲を述べていない（DDL の宣言） | — | — |
| A2 | "The Alarm multiplexes both tables, so both classes carry both." | — | 同上 | — | — |
| A3 | "**The `status` column of `*_lease_idx` is redundant with that index's own partial predicate, and is there anyway.**" | — | 索引定義の理由。検知範囲ではない | — | — |
| A4 | "SQLite does not use a partial index's predicate to satisfy a `WHERE` term, only to decide the index is usable, so without the leading column the leased minimum has no equality to seek on and the planner answers it from `*_completed_idx` instead." | — | プランの帰結であって、どのアサーションが赤かを述べていない | — | 7.2 `:435` / `:437` と同じ内容 |
| A5 | "The runnable minima solve the mirror-image problem from the query side, in `alarmSchedule.ts`." | — | 文の形の説明 | — | — |
| A6 | "That each index exists under the name declared here is pinned by `schema.integration.test.ts`, which compares the whole list of names." | — | 別テストの射程の説明。EQP ガードの検知範囲ではない | — | 7.2 `:439` 前半と同じ |
| A7 | "A change that leaves the names and the count alone — a column list reworked to `(next_run_at, status)` or `(lease_until, status)`, or a partial predicate widened by a further status — costs the plan and not the answer, so only an `EXPLAIN QUERY PLAN` assertion catches it." | **許可** | (1) 綴り `(next_run_at, status)` は `*_runnable_idx`、`(lease_until, status)` は `*_lease_idx` を一意に指す。(2) 変更後の DDL が1通りに書き下せる。(3) 表3・表12・表4・表13 が対応 | 表3 / 表4 / 表12 / 表13 | 4行とも少なくとも一方が赤＝EQP が検知する。`schema.integration.test.ts` は名前と本数を見るので影響なし |
| A8 | "There are **two**, covering different statements: `alarmSchedule.integration.test.ts` for the Alarm's four re-arm minima, and `rowRunner.integration.test.ts` for the claim `SELECT`." | — | ガードの員数と射程の宣言。どの変更を検知するかを述べていない | — | 7.2 `:439` 末尾と一致 |
| A9 | "Measured on the DO pool, identically for both tables:" | — | 導入句 | — | 全実測が `jobs` / `outbox_events` で一致 |
| A10 | "`*_runnable_idx` narrowed to `status = 'pending'` — the re-arm's runnable statement spells that same term out, so it stays syntactically satisfied and **the re-arm assertion does not catch it**." | **許可** | (1) `*_runnable_idx` を名指し。(2) 綴り `status = 'pending'` を名指し。(3) 表5 の再武装列 = 緑 | 表5 | 一致（ステップ5 の表・R6 (3)） |
| A11 | "The claim spells `status IN ('pending','<leasedStatus>')`, which no longer is, so it falls to `*_completed_idx` and `rowRunner.integration.test.ts` turns red." | **許可** | 同上。(3) 表5 の claim 列 = 赤 | 表5 | 一致（R6 (3) の内訳は `A1-name`=RED / `A3-due`=RED） |
| A12 | "The same predicate narrowed to `status IN ('pending')` — SQLite does not derive the one-element `IN` from the equality either, so the re-arm statement falls too and **both** assertions turn red." | **許可** | (1) 同じ索引。(2) 綴り `status IN ('pending')`。(3) 表6 = 赤 / 赤 | 表6 | 一致（ステップ5 の表） |
| A13 | "`*_lease_idx` narrowed by an added term (`AND lease_until IS NOT NULL`) — the leased statements spell the predicate's only term, so they stop satisfying it and `alarmSchedule.integration.test.ts` turns red on its own." | **許可** | (1) `*_lease_idx`。(2) 綴り `AND lease_until IS NOT NULL`。(3) 表14 = 赤 / 緑 | 表14 | 一致（ステップ5 の表） |
| A14 | "The claim never reads this index." | **許可** | A13 と同じ索引を承ける文で、表14 の claim 列（緑・理由も同じ）に解決する | 表14 | 一致 |
| A15 | "Limits — both assertions measure an empty DO with no `sqlite_stat1`, so the plan under gathered statistics is unmeasured, and the plan is SQLite's, hence version-dependent." | — | 測定条件の限界。検知範囲ではない | — | 7.2 `:461` と同文 |

### ブロックB — `rowRunner.ts` のガード関連（`claimCandidatesQuery` JSDoc と `claimRows` JSDoc の該当2段落、10文）

| # | 文 | 判別式 | 根拠 | 対応する 7.2 の行 | 実測との一致 |
|---|---|---|---|---|---|
| B1 | "The candidate `SELECT` {@link claimRows} issues, as text." | — | 宣言の説明 | — | — |
| B2 | "**Exported so the plan assertion measures the statement this module actually issues.**" | — | export の理由（ADR-003）。検知範囲ではない | — | — |
| B3 | "A copy in the test would go on being measured after the body moved on, reporting the plan of a statement nobody runs — which is the failure the assertion exists to rule out." | — | 同上 | — | — |
| B4 | "That there is a single call site is not a reason to make it internal again." | — | 同上 | — | — |
| B5 | "**The second disjunct must name the leased status.**" | — | 答えの正しさ（claim の対象集合）についての文 | — | — |
| B6 | "Without it, a `done` / `poison` row still carrying a past `lease_until` would come back into scope for claiming." | — | 同上 | — | — |
| B7 | "**The leased status is spelled as a literal, not bound.**" | — | 発行形の宣言 | — | — |
| B8 | "SQLite decides a partial index is usable by matching the statement's terms against the index predicate syntactically; a bind parameter proves nothing about the value it will hold, so `status IN ('pending', ?)` cannot satisfy `*_runnable_idx`'s `status IN ('pending','<leasedStatus>')` and the planner falls back to `*_completed_idx` — a seek to a status group, with `next_run_at` demoted from an index constraint to a residual filter." | **許可** | (1) `*_runnable_idx` と claim の `SELECT` を名指し。(2) 綴り `IN ('pending', ?)`。(3) 表11 の claim 列（(B) のプラン = `*_completed_idx`）と一致 | 表11 | 一致（R7 (B)。プラン文字列は `SEARCH jobs USING INDEX jobs_completed_idx (status=?)`） |
| B9 | "Nothing throws when that happens and the same rows come back in the same order, so **the only thing that notices is the `EXPLAIN QUERY PLAN` assertion in `__tests__/rowRunner.integration.test.ts`.**" | **許可** | ADR-010 追記の判定どおり。括っているのは変更の集合ではなく1つの綴りの観測者である。(3) 表11 = 再武装 緑 / claim 赤 | 表11 | 一致（R7 (A)(B) とも再武装12件すべて緑・claim 2件とも赤） |
| B10 | "The CAS below keeps its `status = ?` bind: it seeks by primary key, so no index choice turns on it." | — | 射程の限定（ADR-001）。検知範囲ではない | — | — |

### ブロックC — `rowRunner.integration.test.ts` の冒頭コメント（13文）

| # | 文 | 判別式 | 根拠 | 対応する 7.2 の行 | 実測との一致 |
|---|---|---|---|---|---|
| C1 | "This measures the plan of the claim `SELECT`." | — | 測定対象の宣言（R6 の裁定で残した形） | — | — |
| C2 | "That the index exists under its declared name is pinned separately, by `schema.integration.test.ts` comparing the whole list of names." | — | 別テストの射程 | — | 7.2 `:439` 前半と一致 |
| C3 | "Deleting or renaming the index turns that red **and this one too** (…measured on the DO pool…) — what the two do not share is which one names the cause, and that one is `schema.integration.test.ts`." | **許可** | (1) `*_runnable_idx`（C1/C2 が名指しする claim の `SELECT` が読む索引）。(2) 削除は変更後の DDL が1通り、改名は表2 が実測に使った綴り `*_runnable_v2` を名指しする。(3) 表1・表2 が本ラウンドで足された | 表1 / 表2 | 一致（R7 (C)(D)。claim 列は2行とも赤で、C3 が言う「and this one too」と一致する。R2 の probe 出力とも一致） |
| C4 | "A *narrowed* partial predicate splits by how it is spelled (measured the same way): `*_runnable_idx` narrowed to `status = 'pending'` is caught here alone, while narrowed to `status IN ('pending')` it turns the re-arm assertions in `alarmSchedule.integration.test.ts` red as well." | **許可** | (1) `*_runnable_idx`。(2) 2つの綴りを名指し。(3) 表5・表6 | 表5 / 表6 | 一致（ステップ5 の表） |
| C5 | "The fallback costs the plan, not the answer: the same rows come back in the same order, nothing throws, and the only visible difference is that the seek stops being bounded by `next_run_at`." | — | 答えとプランの区別。どのアサーションが赤かを述べていない | — | 7.2 `:437` と同型 |
| C6 | "Asserting \"no `SCAN`\" does not stand in for the index-name assertion below: the fallback to `*_completed_idx` is itself a `SEARCH`, so the absence of `SCAN` holds for the very plan this exists to reject." | — | 自ファイルのアサーション構成の説明（`A2-noSCAN` は `A1-name` の代わりにならない） | — | R6 (3) と一致（`*_completed_idx` へ落ちた3例で `A2-noSCAN`=GREEN） |
| C7 | "The `SCAN` check is kept below as a secondary condition only." | — | 同上 | — | — |
| C8 | "**The bind count here follows whatever the body emits.**" | — | テストの書き方の規約 | — | — |
| C9 | "If this fails with `Wrong number of parameter bindings for SQL query.`, suspect the body first — a leased status turned back into a bind parameter puts a third `?` into the statement, and that error, not a mismatched index name, is the first red a regression produces." | **許可** | (1) claim の `SELECT`（`*_runnable_idx`）。(2) 綴り「leased status をバインドへ戻す＝3つ目の `?`」。(3) 表11 | 表11 | 一致（R7 (A) が文字どおり `Wrong number of parameter bindings for SQL query.` で 74行目に落ちた） |
| C10 | "Adding a dummy value to make it pass would settle the complaint without ever reaching the assertions." | **許可** | 同じ綴りの続き。(3) 表11 の claim 列が (B) の側として同じ内容を持つ | 表11 | 一致（R7 (B)。ダミー値を3つにすると `A1-name` が赤になる＝赤は消えない） |
| C11 | "It is measured on an empty DO with no `sqlite_stat1`, which is why the plan does not depend on row counts." | — | 測定条件の限界 | — | 7.2 `:461` と一致 |
| C12 | "The plan under gathered statistics is not measured; adding `ANALYZE` anywhere would break that premise silently." | — | 同上 | — | ADR-001 の限界（`ANALYZE` を誰も実行しない前提）と一致 |
| C13 | "The plan is SQLite's, so it depends on the version workerd bundles." | — | 同上 | — | 7.2 `:461` と一致 |

### ブロックD — `alarmSchedule.integration.test.ts` の冒頭コメント（11文）

| # | 文 | 判別式 | 根拠 | 対応する 7.2 の行 | 実測との一致 |
|---|---|---|---|---|---|
| D1 | "This measures the plan of the Alarm's four re-arm minima." | — | 測定対象の宣言 | — | — |
| D2 | "The claim `SELECT` is a different statement and has an assertion of its own, in `rowRunner.integration.test.ts`." | — | 員数と射程の宣言 | — | 7.2 `:439` 末尾と一致 |
| D3 | "That the indexes exist under their declared names is pinned separately, by `schema.integration.test.ts` comparing the whole list of names." | — | 別テストの射程 | — | 7.2 `:439` 前半と一致 |
| D4 | "**Which of the two assertions catches a *narrowed* partial predicate depends on how the narrowing is spelled** (…): `*_runnable_idx` narrowed to `status = 'pending'` is **not** caught here — the runnable statements below spell that same term out, so it stays syntactically satisfied — and is caught by the claim assertion, whose `IN` term stops being satisfied." | **許可** | (1) `*_runnable_idx`。(2) 綴り `status = 'pending'`。(3) 表5 | 表5 | 一致 |
| D5 | "Narrowed to `status IN ('pending')` instead, SQLite does not derive the one-element `IN` from the equality, so both assertions turn red." | **許可** | (2) 綴り `status IN ('pending')`。(3) 表6 | 表6 | 一致 |
| D6 | "`*_lease_idx` narrowed by an added term is caught here alone: the leased statements spell the predicate's only term, and the claim never reads that index." | **許可** | (1) `*_lease_idx`。(2) 綴りは A13 と同じ `AND lease_until IS NOT NULL`（`plan.ts` 側が同じ変更を綴りで名指ししている）。(3) 表14 | 表14 | 一致 |
| D7 | "Neither the index definitions nor the redundant predicates are load-bearing for correctness: drop either and every statement still answers, silently falling back to `*_completed_idx` — a seek to the status group followed by a scan of it." | — | 答えとプランの区別。どのアサーションが赤かを述べていない | — | 7.2 `:437` と同型。R4 追記（冗長 `IN` 項を落としても挙動ケースは全緑）と一致 |
| D8 | "Nothing throws." | — | 同上 | — | — |
| D9 | "Asserting \"no `SCAN`\" does not stand in for the index-name assertion below: …" | — | 自ファイルのアサーション構成の説明 | — | C6 と同型 |
| D10 | "The `SCAN` check is kept below as a secondary condition only." | — | 同上 | — | — |
| D11 | "Limits — this measures an empty DO with no `sqlite_stat1`, so the plan under gathered statistics is unmeasured, and the plan is SQLite's, hence version-dependent." | — | 測定条件の限界 | — | 7.2 `:461` と一致 |

### ブロックE — `docs/runtime_cloudflare.md` 7.2 節の散文（23文）

| # | 文（先頭） | 判別式 | 根拠 | 対応する 7.2 の行 | 実測との一致 |
|---|---|---|---|---|---|
| E1 | "The next wake-up is the minimum of four separate statements — never one composed expression:" | — | 文の構成の宣言 | — | — |
| E2 | "`min(max(next_run_at, lease_until))` as a single statement would need an index keyed on that expression." | — | 採らなかった形の説明 | — | — |
| E3 | "None exists, so it would scan both runnable sets on every wake-up." | — | 同上 | — | — |
| E4 | "**Only the runnable statements carry a redundant predicate, and they need it.**" | — | 文の形の説明 | — | — |
| E5 | "SQLite does not infer that `status = 'pending'` implies `*_runnable_idx`'s partial predicate `status IN ('pending','running')`, so the `IN` term is written out to satisfy the predicate syntactically." | — | プランナの性質。検知範囲ではない | — | B8 と同じ機序 |
| E6 | "The leased statements need no such term because `*_lease_idx` leads on `status` — a column that is redundant with that index's own partial predicate and is there for exactly this reason." | — | 索引定義の理由 | — | A3 / A4 と一致 |
| E7 | "**Dropping either mechanism costs a plan, not an answer.**" | — | 答えとプランの区別 | — | R4 追記と一致 |
| E8 | "Remove the redundant term or the leading column and every statement still returns the right time; it just falls back to `*_completed_idx` and scans a status group." | — | 同上 | — | R4 追記 1本目（冗長 `IN` 項の削除で挙動ケースは全緑）と一致 |
| E9 | "Nothing throws." | — | 同上 | — | — |
| E10 | "That each index exists and is named as declared is pinned by `…schema.integration.test.ts`, which compares the whole list, so a deletion or a rename turns that file red." | — | 別テストの射程。EQP 側については何も述べていない | — | R2 の実測と矛盾しない |
| E11 | "**What only an `EXPLAIN QUERY PLAN` assertion catches is the change that keeps every name and the count and breaks the plan anyway** — a reworked column list or a *widened* partial predicate — because it asserts the plan a statement resolves to." | **許可** | 述べているのは「`schema.integration.test.ts` ではなく EQP が検知する」であって「2本のどちらが赤か」ではない（それは E14 が表へ差し向ける）。(2)(3) は表3・表4・表12・表13 が支える | 表3 / 表4 / 表12 / 表13 | 一致（A7 と同じ4行） |
| E12 | "\"No `SCAN`\" would not do: the fallback to `*_completed_idx` is a `SEARCH` as well." | — | アサーション構成の説明 | — | R6 (3) と一致 |
| E13 | "**There are two such assertions, over different statements:** … for the four re-arm minima above, and … for the claim `SELECT` (12.5)." | — | 員数と射程の宣言 | — | A8 / D2 と一致 |
| E14 | "**Which of the two goes red is stated only as a cell of the table below, never in prose.**" | — | ADR-009 の規則そのもの | — | — |
| E15 | "A row is one index and one kind of change — and a change to a *statement* is one too, belonging to the index its seek hangs on." | — | 規則の読み方 | — | 表11 はこの規則に従って `*_runnable_idx` に帰属させた |
| E16 | "A kind of change with no row there is unmeasured against these two, and nothing here says which of them it would turn red." | — | 規則の読み方（沈黙の宣言） | — | — |
| E17 | "Measured on the DO pool, identically for `jobs` and `outbox_events`:" | — | 導入句 | — | 全13行が両表で一致 |
| E18 | "**Twelve of the fifteen rows above are red in one column or the other.**" | — | 表そのものの読み（ADR-009 が許す形） | 表1〜表15 | **一致（本ラウンドで 9/12 → 10/13 → 12/15 へ2度更新した）**。緑/緑は表7・表9・表15 の3行 |
| E19 | "The three that are green in both are the two appended-column rows and the claim's dropped `next_run_at IS NOT NULL`, and their cells say why." | — | 同上 | 表7 / 表9 / 表15 | 一致（本ラウンドで足した表1・表2・表11 はいずれも赤の列を持つので、3行の顔ぶれは変わらない） |
| E20 | "**Limits** — both assertions run against an empty DO with **no `sqlite_stat1`**, so the plan under gathered statistics is unmeasured, and the plan is SQLite's, hence dependent on the version workerd bundles." | — | 測定条件の限界 | — | A15 / C11 / C12 / D11 と一致 |
| E21 | "**Leased rows count by `lease_until`, not `next_run_at`.**" | — | 再武装の意味論。検知範囲ではない | — | — |
| E22 | "The claim CAS requires the lease to have expired, so a DO holding nothing but claimed rows would otherwise re-arm on a past `next_run_at`, wake, claim nothing, and re-arm on the same past time — spinning." | — | 同上 | — | — |
| E23 | "On a leased row `next_run_at <= lease_until` always holds, so the four-way minimum agrees with the \"count leased rows as `max(next_run_at, lease_until)`\" reading." | — | 同上 | — | — |

### ブロックF — 7.2 節の表の全セル（15行 × 4列 = 60セル）

1列目（索引名）15セルはいずれも `*_runnable_idx` / `*_lease_idx` のどちらかで、ADR-009 が言う「1列目が索引名を強制する」形を満たしている。2列目（変更）15セルはいずれも変更後の SQL または DDL が1通りに書き下せる綴りである（改名は表2 が綴り `*_runnable_v2` を書いているので1通りに定まる）。3列目・4列目（各アサーションの緑/赤）30セルの実測の出所は上の「7.2 の行の対応表」に1対1で書いた。

| 行 | 1列目（索引） | 2列目（変更の綴りが1通りか） | 3列目（再武装） | 4列目（claim） | 実測との一致 |
|---|---|---|---|---|---|
| 表1 | `*_runnable_idx` | ○ DDL から `CREATE INDEX` を落とす | 赤（理由付き） | 赤（理由付き） | **R7（追補の節）(C) と一致** |
| 表2 | `*_runnable_idx` | ○ `*_runnable_v2` へ改名 | 赤（理由付き） | 赤（理由付き） | **R7（追補の節）(D) と一致** |
| 表3 | `*_runnable_idx` | ○ `(next_run_at, status)` | 赤 | 赤 | R3 追記 1本目（4ケース赤）と一致 |
| 表4 | `*_runnable_idx` | ○ 状態を1つ足す | 赤 | 赤 | R3 追記 2本目と一致 |
| 表5 | `*_runnable_idx` | ○ `status = 'pending'` | 緑（理由付き） | 赤（理由付き） | ステップ5 の表・R6 (3) と一致 |
| 表6 | `*_runnable_idx` | ○ `status IN ('pending')` | 赤（理由付き） | 赤 | ステップ5 の表と一致 |
| 表7 | `*_runnable_idx` | ○ `(status, next_run_at, attempt)` | 緑 | 緑（理由付き） | R4 追記 3本目・R6 (2)（プラン文字列が control と同一）と一致 |
| 表8 | `*_runnable_idx` | ○ `WHERE status = 'pending'` へ | 赤（理由付き） | 緑（理由付き） | R4 追記 1本目と一致 |
| 表9 | `*_runnable_idx` | ○ `next_run_at IS NOT NULL` の削除 | 緑（理由付き） | 緑（理由付き） | R4 追記 2本目・R5（`next_run_at<` へ狭めた後も緑）と一致 |
| 表10 | `*_runnable_idx` | ○ `next_run_at <= ?` → `attempt <= ?` | 緑（理由付き） | 赤（理由付き） | R6 (1)（赤になるのは `A3-due` のみ）と一致 |
| 表11 | `*_runnable_idx` | ○ `IN ('pending', ?)` | 緑（理由付き） | 赤（2通りの赤の出方を併記） | **R7（上節）(A)(B) と一致** |
| 表12 | `*_lease_idx` | ○ `(lease_until, status)` | 赤 | 緑（理由付き） | R3 追記 3本目と一致 |
| 表13 | `*_lease_idx` | ○ 状態を1つ足す | 赤 | 緑（理由付き） | R3 追記 4本目と一致 |
| 表14 | `*_lease_idx` | ○ `AND lease_until IS NOT NULL` | 赤（理由付き） | 緑（理由付き） | ステップ5 の表と一致 |
| 表15 | `*_lease_idx` | ○ `(status, lease_until, attempt)` | 緑 | 緑（理由付き） | R4 追記 4本目・R6 (2) と一致 |

### 集計

**突き合わせた件数: 132**（文72 = A15 + B10 + C13 + D11 + E23、セル60 = 15行 × 4列）。

- 判別式の対象（検知範囲を述べている文）: **16文** — A7・A10・A11・A12・A13・A14（6）、B8・B9（2）、C3・C4・C9・C10（4）、D4・D5・D6（3）、E11（1）
- うち**許可**: **16文**。いずれも (1) 索引または文、(2) 具体的な綴り、(3) 対応する 7.2 のセル をすべて満たし、述べている緑/赤がセルと一致した
- うち**禁止**: **0文**
- 残る56文は検知範囲を述べていない（DDL・文の形の説明、答えとプランの区別、ガードの員数と射程の宣言、アサーション構成の説明、測定条件の限界、表そのものの読み）ので判別式の対象外である
- 7.2 の散文（E1〜E23）: ADR-009 が禁じる「索引を限定しない検知性質の断定」は**0件**。E11 は「`schema.integration.test.ts` か EQP か」の帰属であって「2本のどちらが赤か」ではなく、E14 がその後者を表へ差し向けている
- 7.2 の表の60セル: **未実測のセルは0件**。実測の出所を持たないセルは無い

**不一致: 0件。**

初回の突き合わせでは1件（C3）が禁止側だった — `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:15-20` が索引の削除・改名について「`schema.integration.test.ts` を赤にし、**このテストも赤にする**」と検知結果を述べているのに、**その変更種別が 7.2 の表に行を持たなかった**ためである（ADR-010 の「7.2 に行の無い変更種別についてコード側が沈黙を破ることはできない」に抵触し、7.2 の E16 が宣言している沈黙と食い違っていた）。

**閉じ方は「表に行を足す」側を採った**（メインの裁定）。根拠は、断定そのものが偽ではないこと — 「レビュー2周目の実測」節が `jobs` / `outbox_events` × 削除 / 改名 の4通りすべてで claim 側も RED であることを記録しており、**実測はあるがセルになっていない**という形の食い違いだったこと。したがって落とすより足すほうが情報が増える。

- 表1（削除）と表2（改名）を**独立に測り直して**足した（「レビュー7周目の実測（追補）」節）。R2 の probe 出力と一致し、再武装列も同時に測ったので4セルとも実測に1対1で対応する
- 判別式 (2)（1通りに書き下せる綴り）は、**改名を「改名一般」ではなく実測に使った綴り `*_runnable_v2` として行に書く**ことで満たした
- 表そのものの読み（E18 / E19）は行数だけ更新した（10/13 → 12/15）。**足した2行は両列とも赤なので、緑/緑の3行の顔ぶれは変わらない**

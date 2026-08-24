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

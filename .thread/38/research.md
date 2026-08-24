# 調査 — Issue #38

ステップ1 の実測結果と、`spec/` からの委任の全数対応表。

---

## 1. Alarm 再武装の EQP（ADR-020 の裏取り）

SQLite 3.51.0、`packages/core/src/adapters/cloudflare/schema/plan.ts` と同一の DDL。

### 着手時点（現行の索引定義・冗長述語なし）

| 文 | EQP |
|---|---|
| `min(next_run_at) … jobs WHERE status = 'pending'` | `SEARCH jobs USING INDEX jobs_completed_idx (status=?)` |
| `min(lease_until) … jobs WHERE status = 'running'` | `SEARCH jobs USING INDEX jobs_completed_idx (status=?)` |
| `min(next_run_at) … outbox_events WHERE status = 'pending'` | `SEARCH outbox_events USING INDEX outbox_completed_idx (status=?)` |
| `min(lease_until) … outbox_events WHERE status = 'publishing'` | `SEARCH outbox_events USING INDEX outbox_completed_idx (status=?)` |

**4本とも `SCAN` を含まない。** これが「`SCAN` の有無を見る assertion では修正前に通ってしまう」ことの実測での裏づけであり、AC-20 が索引名を assert する理由である。

### `*_lease_idx` を `(status, lease_until)` へ変えたあと

| 文 | EQP |
|---|---|
| lease 側2本（冗長述語なし・`INDEXED BY` なし） | `SEARCH … USING COVERING INDEX *_lease_idx (status=?)` |
| runnable 側2本（`WHERE status IN (…) AND status = 'pending'`） | `SEARCH … USING COVERING INDEX *_runnable_idx (status=?)` |
| runnable 側2本（冗長述語を外した対照） | `SEARCH … USING INDEX *_completed_idx (status=?)` ← 落ちる |

**ADR-020 の形（索引定義の変更 + runnable 側の冗長述語、`INDEXED BY` なし）がそのまま成立する。** 冗長述語を外すと例外は上がらず黙って `*_completed_idx` に落ちる（保護は EQP アサーションだけ、という記述の裏づけ）。

## 2. claim の `SELECT` の EQP（ADR-008 / ADR-021）

`rowRunner.ts:174-181` の現物の文（`WHERE status IN ('pending', ?)`。第2項はバインド）をそのままの形で測った。

| 文 | EQP |
|---|---|
| 現物（バインド） | `SEARCH jobs USING INDEX jobs_completed_idx (status=?)` + `USE TEMP B-TREE FOR ORDER BY` |
| `?` を `'running'` のリテラルにしたもの（**採らない案の対照**） | `SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>? AND next_run_at<?)` + `USE TEMP B-TREE FOR ORDER BY` |
| 現物を **C1 後の DDL** に対して測ったもの | 変わらず `jobs_completed_idx (status=?)` + `USE TEMP B-TREE FOR ORDER BY` |

`outbox_events` も同型・同結果。**記録するのは2つ** — 走査量は「実行可能集合」そのものに比例する（`next_run_at` が索引制約ではなく残余述語に落ちる）／ソート対象は「実行可能集合 ∧ `next_run_at <= now`」の件数である。**どちらも `LIMIT` では有界にならない。** C1 は claim 側のプランを1文字も動かさない。→ 追跡は **#84**。

## 3. DLQ の実体（ADR-019）

- `apps/web/app/worker/cloudflare/queueHandlers.ts:192-209` の `handleDlqBatch` は `retry()` を1箇所も持たず、全メッセージを `message.ack()` する。ログが throw しても catch して ack する
- `runQueueBatch:282-` はバッチ全体の失敗時、DLQ バッチについて `ackAll()`（events バッチは `retryAll()`）
- DLQ には consumer が紐付いている — `apps/web/wrangler.toml:76-80`、`wrangler.staging.toml.tpl:76-80`、`wrangler.production.toml.tpl:76-80` の3箇所すべて

**「DLQ の滞在」も「DLQ の再駆動」も実体として存在しない。** → runbook 章 8.6 の入力。追跡は **#83**。

## 4. `getResetMailMaterials` の所要時間（ADR-014 / AC-39）

一過性の計測。テストには残していない（一時ファイルを作って測り、削除した）。

| | |
|---|---|
| 実測 | 500 回の warm 呼び出しで合計 342 ms、**平均 0.684 ms/回**。p50 / p95 とも 1 ms（計測分解能の下限）、warm 最大 8 ms、cold（初回）8 ms |
| 計測条件 | miniflare / workerd（`vitest.config.do.ts`）、ローカル、メモリ上の DO。Identity Directory bucket 1個に `published` 行を 520 件投入。**呼び出し側（テストランナー）から RPC 境界をまたいで計測**したので stub のホップを含む。`materialSource` を差し替えて `send` 分岐（HMAC 導出を含む）を通した |
| 計測日 | 2026-08-24 |

**限界:** workerd はタイマー分解能を 1 ms に丸め、I/O 境界でしか時計を進めない。したがって **p50 / p95 は「観測できる最小値」であって測定値ではない。** 意味を持つのは多数の I/O 境界をまたいだ合計だけである。ローカルのメモリ上の値であり本番を語らない。**判断（#58 の差し戻し条件）は行わない。**

## 5. `wrangler queues info` が成立するか（ステップ1(5)）

コマンド自体は存在する（wrangler 4.114.0）。ただし非対話環境では `CLOUDFLARE_API_TOKEN` を要求し、かつ `infra/cloudflare/pulumi/{resources,routes}/Pulumi.{staging,production}.yaml` の `accountId` が `REPLACE_WITH_CF_ACCOUNT_ID` のままでどのスタックも `up` されていない。**問い合わせる queue が存在しないので、今日は確認手段として成立しない。** → runbook 章5 に「スタックが up されれば、このコマンドがその確認手段になる」と書いた。

## 6. DO 内データの確認方法（ADR-022 / AC-28）

`apps/web/.wrangler/state/v3/do/<script>-<ClassName>/<hash>.sqlite` を `sqlite3` で開いて全走査した結果:

- 各ファイルは miniflare が張る **`__miniflare_do_name (id INTEGER PRIMARY KEY, name TEXT)`** を持ち、**`idFromName` に渡した locator をそのまま保持している**。現物: `IdentityDirectoryDurableObject` 側に `dir:g1:b0` 〜 `dir:g1:b15` の 16 バケット、`UserDataDurableObject` 側に `01a02dba-…` という userId そのもの。**hash → locator の逆引き表は全走査で作れる**
- **現物のファイルはいずれも `__miniflare_do_name` しか持たない。** `_meta` も業務表も無い — DO が作られただけで migration ゲートを通っていない状態である。**業務表・索引を見るにはゲートを通す操作（ログイン等）まで踏む必要がある**
- 各ディレクトリの `metadata.sqlite` は miniflare 自身のもので `_cf_ALARM` だけを持ち、`__miniflare_do_name` を持たない
- **本番側は逆引き以前にファイルへ触れる手段が無い。** 得られるのは `read-schema-version` が返す1値だけであり、その診断ルート自体が本番の config に無い

## 7. リモートに DO インスタンスが存在しないことの確認（ステップ1(8)）

**今日は確認手段が無い。** `CLOUDFLARE_API_TOKEN` が無く、Pulumi のどのスタックも `up` されていないので、そもそもデプロイ先が存在しない。**「未配備」として記録し、これを (b')（`schema_version` を動かさず v1 の DDL を拡張する）の根拠とする。** 判定基準は #73 ではない — `deploy:<stage>:state` はコマンドとしては通るので、判定を #73 に預けると state だけ先にデプロイされた瞬間に根拠が切れる。本当の条件は「DO を叩く経路が無いのでインスタンスが作られていない」ことである。

**万一リモートに v1 の DO が存在した場合**、`CREATE INDEX IF NOT EXISTS` は新定義を張らず、EQP テストは新規 DO しか見ないので何も検出しない。そのときは C1 の形が v2 の migration step へ変わる。→ runbook 章6 に同じ内容を書いた。

---

## 8. `spec/` からの委任 → 対応 AC（全数）

`spec/` に literal `#38` は0件で、委任は「実体は運用設計が定める」という脱番号化された形なので機械的なゲートでは追えない。`git grep -n "運用設計" -- spec`（40行）と `git grep -n "運用で\|運用手順\|運用側\|runbook\|運用が定める\|運用に委ね\|運用ドキュメント" -- spec`（26行）の和集合 62 行から、「正常運用では到達しない」という防衛的分岐の説明5行（`spec/domains/identity.md:818` / `spec/manual-tests/account.md:763` / `spec/rotation/index.md:117` / `spec/testcases/identity/executePasswordReset.md:18` / `spec/usecases/identity.md:267`）を誤検出として除いた **57 行**が委任である。

**全 57 行に AC 番号か「本 Issue の委任ではない」理由のどちらかが入っている。空欄は無い。**

| # | 委任元 | 委ねている実体 | 対応 AC / 委任でない理由 |
|---|---|---|---|
| 1 | `spec/async/index.md:121` | 配送の運用値2本の実値確定 | **AC-14 / AC-15**（章12.1・12.3） |
| 2 | `spec/async/index.md:123` | DLQ そのものへの到達制御 | **AC-11**（章 8.7） |
| 3 | `spec/async/index.md:130` | スロットル窓の長さと窓行 `expires_at` の猶予 | **AC-16**（章 12.4） |
| 4 | `spec/async/index.md:157` | mail consumer と DLQ ハンドラを別 Worker に物理分離するかの判断 | **本 Issue の委任ではない** — 「運用の材料が出てから判断する」という条件つきの先送りであり、材料（本番の負荷）が本 Issue の射程外。章1 は現状（同居）を記述するだけで判断しない |
| 5 | `spec/async/index.md:170` | operator 導線2つを明示する運用手順 | **AC-7**（章 8.1）/ **AC-8 / AC-9 / AC-10** |
| 6 | `spec/database/index.md:480` | 3階層の上限値 + relay パスの独立上限 | **AC-15 / AC-22**（章 12.1、spike 条件はステップ2 で spec 側も訂正） |
| 7 | `spec/database/index.md:486` | `published` 行の保持期間ほか制約2本を満たす実値 | **AC-14 / AC-15**（章 12.1・12.3） |
| 8 | `spec/database/index.md:588` | 一斉隔離で増えた `quarantined` を止める手段の駆動 | **AC-8 / AC-13**（章 8.4 のページングの回し方・章 8.8） |
| 9 | `spec/database/index.md:724` | 予約 TTL の実値 | **AC-15**（章 12.2 の `reservationTtlMs`） |
| 10 | `spec/database/index.md:786` | スロットル窓の長さと `expires_at` の猶予の実値 | **AC-16**（章 12.4） |
| 11 | `spec/database/index.md:889` | fail-closed の DO をメトリクスで検知する観測手段 | **AC-29**（章 7.4。検知手段と**その限界**の両方） |
| 12 | `spec/database/index.md:898` | PITR 必須ステップの実行手順・承認・監査の様式 | **AC-30 (a)**（章 11.3 の必須ステップ表と (a)） |
| 13 | `spec/database/index.md:924` | operator 専用 maintenance 経路の到達制御・監査ログ・運用手順 | **AC-12**（章 8.2）/ **AC-31**（章10） |
| 14 | `spec/database/index.md:930` | `list-quarantined-events` の件数上限と続きの引き方 + 一括再駆動の要否 | **AC-8**（章 8.4。件数上限 50 / keyset `(completed_at, id)` / ページングの回し方。一括再駆動は置かない） |
| 15 | `spec/database/index.md:938` | `quarantined` の明示削除の口の名前と、その到達制御・監査・手順 | **AC-8**（章 8.4 の `delete-quarantined-event`）/ **AC-12**（到達制御は 8.2 に相乗り） |
| 16 | `spec/database/index.md:942` | `list-poisoned-jobs` の件数上限と続きの引き方 | **AC-38 (a)**（章 8.5。50 / keyset `(completed_at, operation_key)`） |
| 17 | `spec/database/index.md:949` | `poison` の明示削除の口の名前 | **AC-38 (b)**（章 8.5 の `delete-poisoned-job`） |
| 18 | `spec/domains/identity.md:415` | 濫用抑止3規則の具体値 | **AC-15**（章 12.2 の `loginLockout*` / `loginAttemptDecayMs`） |
| 19 | `spec/domains/identity.md:720` | スロットル窓の長さの実値 | **AC-16**（章 12.4） |
| 20 | `spec/inventory/adapter.md:169` | DLQ ハンドラが前提とする配送運用値2本と DLQ への到達制御 | **AC-14 / AC-11**（章 12.3・章 8.7） |
| 21 | `spec/inventory/adapter.md:198` | `list-poisoned-jobs` / `requeue-poisoned-job` の上限・続きの引き方・到達制御・監査 | **AC-38**（章 8.5 と、到達制御は 8.2） |
| 22 | `spec/inventory/domain.md:39` | DOM-identity-036（濫用抑止3規則）の具体値 | **AC-15**（18 と同じ実体。章 12.2） |
| 23 | `spec/inventory/test.md:883` | TC-outboxDelivery-015 の上限件数の実値 | **AC-15**（章 12.1 の `listQuarantinedEventsLimit` = 50） |
| 24 | `spec/manual-tests/account.md:24` | 配送機構の観測手段6つ | **AC-32**（章13 の 6・7・8・9・10・16・17・18・19・20 行） |
| 25 | `spec/manual-tests/account.md:29` | backoff の上限回数と各回の待ち時間、Queue 側 retry の短縮手段 | **AC-15**（章 12.1 の backoff 系）/ **AC-32**（章13 の 6・7行） |
| 26 | `spec/manual-tests/account.md:30` | スロットル窓の長さと、窓を明けさせる手段 | **AC-16**（章 12.4）/ **AC-32**（章13 の 20 行） |
| 27 | `spec/manual-tests/account.md:31` | saga の終端と回収の観測手段3つ | **AC-32**（章13 の 11・12・13・21 行） |
| 28 | `spec/manual-tests/account.md:36` | ロックアウトの発動回数と先送り幅 | **AC-15**（章 12.2）/ **AC-32**（章13 の 25 行） |
| 29 | `spec/manual-tests/account.md:633` | Queue の retry が焼き切れるまでの所要時間 | **AC-15**（章 12.1 の `queueMaxRetryPeriodMs` と章5 の「宣言値は保証ではない」） |
| 30 | `spec/manual-tests/account.md:636` | 制約1 を満たすための設定値の見直し | **AC-14**（章 12.3） |
| 31 | `spec/manual-tests/account.md:808` | 非同期配送の運用観測手段 | **AC-32**（24 と同じ実体。章13） |
| 32 | `spec/manual-tests/settings.md:37` | 過去投稿日のメモを DO へ直接投入する手段 | **AC-32**（章13 の 1・3 行） |
| 33 | `spec/manual-tests/timeline.md:28` | 同上 | **AC-32**（章13 の 1・3・38 行） |
| 34 | `spec/manual-tests/trash.md:22` | 保持期限切れ状態を作る手段と `purge-trash` の強制発火 | **AC-32**（章13 の 2・4・5 行） |
| 35 | `spec/manual-tests/trash.md:215` | `purge_after` が過ぎた状態を作る手段 | **AC-32**（章13 の 2・4 行） |
| 36 | `spec/manual-tests/trash.md:216` | `purge-trash` を Alarm 待ちなしで発火させる手段 | **AC-32**（章13 の 5 行） |
| 37 | `spec/recovery/index.md:262` | 予約 TTL の不等式の具体値 | **AC-15**（9 と同じ実体。章 12.2） |
| 38 | `spec/recovery/index.md:284` | `list-poisoned-jobs` の件数上限と続きの引き方 | **AC-38 (a)**（16 と同じ実体。章 8.5） |
| 39 | `spec/recovery/index.md:296` | `cleanup-material-lost:*` 行に対する明示削除の口の名前 | **AC-38 (b)**（章 8.5 の `delete-poisoned-job` と、その行を再投入対象から外す規則） |
| 40 | `spec/recovery/index.md:447` | 運用一式（poison 経路・予約 TTL・容量解消の先行・`purge-user-mappings` → `requeue-poisoned-job` の順序・レート制限） | **AC-38**（章 8.5）/ **AC-15**（章 12.2）/ **AC-31**（章 11.2 の順序）/ **AC-33**（章 9.4） |
| 41 | `spec/rotation/index.md:16` | 旧 bucket 宛リセットリンク失効の利用者告知 | **本 Issue の委任ではない** — ローテーション運用の実体は **#67** が受け取る（章10 の脚注で明示的に委譲済み） |
| 42 | `spec/rotation/index.md:52` | 移送の実行前承認・実行監査の様式とチャンクサイズ | **本 Issue の委任ではない** — 同上（**#67**） |
| 43 | `spec/rotation/index.md:103` | cross-DO RPC の実行寿命の platform 上限の確認と実値 | **本 Issue の委任ではない** — 移送（未実装）の駆動条件であり、確認対象のローテーション経路そのものが **#67** の持ち分 |
| 44 | `spec/rotation/index.md:157` | 2種のローテーションのデプロイ順序の手順化 | **本 Issue の委任ではない** — 同上（**#67**） |
| 45 | `spec/rotation/index.md:159` | 両鍵同時漏えい時の順序の選択と手順 | **本 Issue の委任ではない** — 同上（**#67**） |
| 46 | `spec/rotation/index.md:172` | maintenance 経路と移送の併走を直列化する運用手順 | **本 Issue の委任ではない** — 同上（**#67**） |
| 47 | `spec/rotation/index.md:198` | ローテーション maintenance 経路の到達制御・実行前承認・監査 | **AC-12 に部分的にかかる**（到達制御は章 8.2 の設計に相乗りし、章10 の表に4エントリを載せた）。**実行前承認と監査の様式は #67**（章10 の脚注） |
| 48 | `spec/rotation/index.md:205` | PITR 復元 bucket の checkpoint 無効化・移送の再駆動・退役デプロイ直前の再読 | **AC-30 (c)**（章 11.3 (c)。rotation の委任のうちここだけを本 Issue に残す。落とすと漏えい鍵の退役判定が安全側に倒れない） |
| 49 | `spec/rotation/index.md:250` | 運用一式（到達制御・承認・監査・チャンクサイズ・退役判定・PITR 復元後の再駆動・実行寿命上限・リンク失効告知・衝突分岐の対応・同時漏えい時の順序） | **AC-30 (c) が PITR 復元後の再駆動だけを受け取り、残りはすべて #67**（章10 の脚注） |
| 50 | `spec/testcases/async/outboxDelivery.md:23` | `list-quarantined-events` の上限件数と続きの引き方 | **AC-8 / AC-15**（14・23 と同じ実体。章 8.4・12.1） |
| 51 | `spec/testcases/async/outboxDelivery.md:26` | 配送運用値2本の実値 | **AC-14**（1・7 と同じ実体。章 12.3） |
| 52 | `spec/testcases/export/exportAllData.md:46` | 1回のエクスポートの総バイト数上限 | **AC-17**（章 11.1 の導出規則。数値の確定は **#15**） |
| 53 | `spec/testcases/identity/requestPasswordReset.md:22` | 0通経路の復旧は運用の責務であること | **AC-7 / AC-10**（章 8.1 の責務分界と 8.6。**0通経路の Queue 側の復旧手段が実在しないことを実体として書いた**） |
| 54 | `spec/testcases/identity/requestPasswordReset.md:31` | 窓の長さの設定値の実値 | **AC-16**（3・10・19 と同じ実体。章 12.4） |
| 55 | `spec/testcases/recovery/sagaRecovery.md:55` | `poison` 行を一律再投入しない運用手順 | **AC-38**（章 8.5 の「`cleanup-material-lost:*` は再駆動の対象ではない」） |
| 56 | `spec/usecases/identity.md:208` | スロットル窓の長さの実値（単一の合成根から配る） | **AC-16**（章 12.4 の「2箇所に別々の定数を置かない」と置き場所） |
| 57 | `spec/usecases/identity.md:226` | 0通経路の復旧は operator 経路だけであり運用の責務であること | **AC-7 / AC-10**（53 と同じ実体。章 8.1・8.4・8.6） |

### 集計

| 区分 | 件数 |
|---|---|
| 本 Issue の AC が受け取った | **50** |
| 本 Issue の委任ではない（#67 が受け取る / 条件つき先送り） | **7**（#4, #41〜#46） |
| 空欄 | **0** |

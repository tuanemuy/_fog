# Adapter / Infrastructure Review #003

**Date:** 2026-08-24
**Round:** 3回目

## Summary

- **Blockers:** 1
- **Warnings:** 3
- **Verdict:** CHANGES REQUESTED

索引変更そのもの（`jobs_lease_idx` / `outbox_lease_idx` の `(status, lease_until)` 化と runnable 側2本の冗長述語）は**実測で正しい**。EQP アサーションも実効的で、索引の削除・改名・lease 側の先頭列削除・冗長述語の削除・クエリの増減のすべてで赤くなることを**実際に変更して確認した**（確認後はすべて復元し、作業ツリーは clean・全 1250 テスト緑）。障害モードも増えていない（`INDEXED BY` は0件、索引が落ちても文は答えを返すので `rearm()` は throw しない）。

ただし **「部分述語の変更でも落ちる」という断定だけは偽である。** 索引の部分述語を*狭める*方向の変更は EQP テストを素通りする。この断定はコード JSDoc・テストのヘッダ・runbook・spec testcase の4箇所に書かれており、CLAUDE.md の「docs に書いた保証はテストか型で守るか、限界を並記する」に正面から当たる。

## Blockers

### [B-001] `alarmSchedule.integration.test.ts` / `schema/plan.ts` / `docs/runtime_cloudflare.md` / `spec/testcases/async/outboxDelivery.md` — 「部分述語の変更でも落ちる」が偽（実測）

**該当箇所（同一の断定が4箇所）**

- `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts:111-114`
  「detects a change breaking the plan while leaving the index names and their count alone — a reworked column list **or partial predicate**, or a deleted redundant predicate」
- `packages/core/src/adapters/cloudflare/schema/plan.ts:93-97`
  「the only place a change that leaves the names and the count alone — a reworked column list **or partial predicate** — can be caught」
- `docs/runtime_cloudflare.md:432`
  「What only the `EXPLAIN QUERY PLAN` assertion ... catches is ... an index's column list **or partial predicate**」
- `spec/testcases/async/outboxDelivery.md:14`
  「索引の削除・改名・**部分述語の変更**・runnable 側の冗長述語の削除のいずれでも落ちる」

**実測（この場で実行し、確認後に復元済み）**

`schema/plan.ts:114` の `jobs_runnable_idx` の部分述語だけを狭める:

```
- WHERE status IN ('pending','running')
+ WHERE status = 'pending'
```

→ `alarmSchedule.integration.test.ts` **12 テスト全緑**。`schema.integration.test.ts` も緑（名前一覧しか見ないため）。**リポジトリ全体で1本も赤くならない。**

理由は明確で、発行する文が `WHERE status IN ('pending','running') AND status = 'pending'` である以上、狭めた述語 `status = 'pending'` を**そのまま構文的に満たしてしまう**。索引は使えるままなので EQP は `jobs_runnable_idx` を返し続ける。

対照として、同じ列を*広げる*方向（`IN ('pending','running','done')`）は落ちることも確認した。**落ちるのは広げたときだけで、狭めたときは落ちない。**

**なぜ潰す必要があるか**

1. **CLAUDE.md の規約に正面から当たる。**「`CLAUDE.md` / `docs/` に書いた保証は、それが破れたときに落ちるテストか型を持つか、限界をその場で1文として並記する」。この断定はテストを持たず、限界も書かれていない。しかも `spec/testcases/` にまで昇格しているので、次に索引を触る人はこの保証を根拠に狭める変更を出す。
2. **狭める方向こそ危険側である。** `jobs_runnable_idx` / `outbox_runnable_idx` の部分述語は「実行可能集合の定義」そのもの（`spec/database/index.md`「実行可能集合は `status` だけで定義する」）であり、`status='pending'` へ狭めると lease 満了行の回収経路（claim の `WHERE status IN ('pending', ?)`）が定義上この索引から永久に外れる。「pending しか min を取らないのだから述語も pending でよい」という一見自然な最適化が、**この PR が唯一の検知手段だと宣言している機構をすり抜ける。**
3. **本 PR の C1 の価値の中心がこの断定である。** ADR-020 が `INDEXED BY` を採らず「守りは EQP テストだけ」と決めた以上、その守りの射程を実際より広く書くことは、判断の根拠を後退させる。

**直し方（どちらでもよい。行を足す必要はない）**

- (a) 列挙から `partial predicate` / 「部分述語の変更」を落とし、`column list` と `redundant predicate` の2つに絞る。
- (b) 列挙は残し、限界を1文で並記する。例:「a partial-predicate change that the statements' own terms still satisfy — narrowing `*_runnable_idx` to `status = 'pending'` — is **not** caught, because the statement spells that term out.」

4箇所すべてを同じ形で直すこと。`docs/runtime_cloudflare.md:432` と `spec/testcases/async/outboxDelivery.md:14` を残すと、B-001 は spec 側に残り続ける。

## Warnings

### [W-001] `spec/inventory/adapter.md:167` / `spec/testcases/async/outboxDelivery.md:14` — 4本の列挙が「素朴な形」のまま残り、正本とだけ食い違う

`spec/database/index.md:508-511` のコードブロックは**発行形**（`WHERE status IN ('pending','running') AND status = 'pending'`）へ更新された。一方、`ADP-outbox-relay-001` と `TC-outboxDelivery-006` の本文は依然として `min(jobs.next_run_at) WHERE status='pending'` という**素朴な形**で4本を列挙し、その直後に「素朴に書くと選ばれない」という注記を足している。

同じ段落の中で「この形で書け」と「この形では駄目だ」を並べているので、列挙だけを写した実装者は必ず外す。**注記を足すのではなく、列挙そのものを発行形に置き換えるのが `spec/database/index.md` と揃った形である**（それでも行数は増えない）。

なお `alarmSchedule.ts:10-16` の JSDoc は「restatements は誰も突き合わせない」と限界を明示しているので、この乖離は**限界の宣言どおりに発生した1件目**である。宣言があることは免責にならない。

### [W-002] `packages/core/src/adapters/cloudflare/alarmSchedule.ts:10-16` — 冒頭段落が「ドキュメント運用についてのメタ記述」で、CLAUDE.md のコメント方針から外れている

```
**This block is the canonical statement of the mechanism below.**
Whoever restates part of it — `schema/plan.ts`, the integration tests
over the schema and the plan, `docs/runtime_cloudflare.md`,
`spec/database/index.md` — does so because that reader needs it where
they stand. Limit — nothing compares the restatements with this one ...
```

- **列挙自体が腐る。** 4ファイル名を手で持っているのに、同じ段落が「何も突き合わせない」と認めている。W-001 が示すとおり、この列挙は既に不完全である（`spec/inventory/adapter.md` / `spec/testcases/async/outboxDelivery.md` が漏れている）。
- **コードの WHY ではない。** CLAUDE.md「Default to no comments. Add one only when the WHY is non-obvious — a hidden constraint, an invariant, a workaround」。この段落が説明しているのは*ドキュメントを重複させた事情*であり、レビューを通すための弁明の色が強い。**この機構について本当に非自明な WHY（4文に分けた理由 / 冗長述語が要る理由 / 保護の射程）は、続く3段落が既に過不足なく持っている。**

削るか、残すなら「Limit — nothing compares the restatements with this one」の1文だけにするのが妥当。

### [W-003] `packages/core/src/application/delivery/types.ts:157-160` — 非 null の根拠に「2文で全数」と書いているが、`?? 0` の防御が同居している

新 JSDoc は「`listQuarantinedEvents` (`durableObjectBase.ts`) may read the column as non-null」と書く。**不変条件の記述自体は現物と一致することを確認した** — `outbox_events` に `completed_at = NULL` を書く文は `durableObjectBase.ts:339`（再駆動。同じ文で `status='pending'` にして集合から外す）の1本だけで、`quarantined` へ落とす文は `rowRunner.ts:290-321` の `finalizeRow` の1本だけ、`releaseWithBackoff` / `releaseForNextWakeUp` は `completed_at` に触れない。`jobWriter.ts` の `completed_at = NULL` は `jobs` 側で射程外。よって **2文で全数という断定は正しい。**

ただし実装は `durableObjectBase.ts:299` / `:478` で `row.completed_at ?? 0` と受けており、**非 null として読んでいない**。「読んでよい」と書きながら防御が入っていると、次に触る人はどちらが意図か判断できない（`?? 0` はカーソル値を 0 に潰すので、万一 NULL 行が生まれたときの挙動は JSDoc が書く「keyset 述語から完全に外れる」とも一致しない）。**JSDoc 側で `?? 0` が何のために残っているかを1句添えるか、`?? 0` を落として不変条件に賭けるか、どちらかに寄せる**のが望ましい。

## カバレッジ

変更ファイル一覧と1対1。

| ファイル | 判定 |
|---|---|
| `.thread/38/adr.md` | **スキップ**（レビューの足場。Phase 7 で削除される） |
| `.thread/38/plan.md` | 読了（契約として参照。受け入れ基準 AC-20 / AC-21 / AC-27 の検証に使用） |
| `.thread/38/progress.md` | **スキップ**（足場） |
| `.thread/38/research.md` | **スキップ**（足場） |
| `.thread/38/steps.md` | 読了（C1 の設計意図の確認のみ。`INDEXED BY` を採らない判断の照合） |
| `.thread/38/testing.md` | 部分確認（確認手順4・773 行の「値は変わらず索引だけが変わる」の主張を実測で裏取り） |
| `.thread/38/review/*`（14ファイル） | **スキップ**（レビューの足場。まとめてスキップ申告） |
| `README.md` | **スキップ**（runbook / doc 観点の担当） |
| `apps/web/app/worker/cloudflare/state.ts` | **確認済み・問題なし。** JSDoc の訂正「The `fetch` handler answers 404 unconditionally and routes nothing」は現物（`:22-26` の `fetch(): Response { return new Response("Not found", { status: 404 }); }`）と一致する。旧記述「There is no `fetch` handler」が偽だったのを正しく直している |
| `docs/runtime_cloudflare.md` | **索引・EQP・ローカル DO 再作成の3節のみ確認**（他は runbook 観点の担当）。`:363`（初期化済み DO は `schema_version=1` を持つのでゲートが v1 の step を飛ばす）は `migrationGate.ts:143-144` の `if (step.version <= meta.schema_version) continue;` と一致。`:365`（`vitest.config.do.ts` は `miniflare.persist` を置かないので EQP テストは `.wrangler/state` を1バイトも読まない）は現物と一致（`persist` の記述なし）。`:428` / `:430` の冗長述語・先頭列の理由も実測と一致。`:432` のみ **B-001**。`:887` / `:890` / `:894`（claim の走査量・索引名を書かない）は実測（下記）と一致 |
| `__tests__/alarmSchedule.integration.test.ts` | **実効性を実験で確認。** 索引改名 → 赤 / lease 索引の先頭列削除 → 赤 / runnable 側の冗長述語削除 → 赤 / 部分述語を広げる → 赤 / クエリを5本に増やす → 赤（`toHaveLength` が効く）。**部分述語を狭める → 緑（B-001）。** `not.toContain("SCAN")` が単独では守れないという記述も実測で裏取り（フォールバック先は `SEARCH jobs USING INDEX jobs_completed_idx (status=?)` で `SCAN` を含まない）。位置ペアリング・`toHaveLength` の役割分担の記述も正確 |
| `__tests__/durableObject.integration.test.ts` | **確認済み・問題なし。** 2件のコメント差し替えは実装と一致（`:469-500` の `listQuarantinedEventsLimit: 2` の上書き、`patchRunner` の per-pass 上限の縮小）。`#38` / `provisional` の自称が消え、代わりに「宣言値に対してアサートしない理由」が書かれており、経緯ではなく設計理由になっている |
| `__tests__/schema.integration.test.ts` | **確認済み・問題なし。** 訂正されたコメント（lease 側は索引定義の先頭列ゆえ / runnable 側は文が部分述語を綴るゆえ、という「前提の2つの半分は同じではない」）は実測と一致。「このファイルは名前と存在を留め、プランは `alarmSchedule.integration.test.ts` が見る」という役割分担も現物どおり（`indexesOf` は名前一覧のみを比較し、定義文は見ない） |
| `alarmSchedule.ts` | **索引選択は実測で正しい。** 冗長述語は結果集合を変えない（`status` は `NOT NULL`、`status IN ('pending','running') AND status='pending'` ≡ `status='pending'`。既存の `nextAlarmTime` 振る舞いテスト4本が緑のまま）。旧「Limit: none of the four is a seek」は削除済み。`INDEXED BY` は0件で、**索引が落ちても文は答えを返すので `rearm()` が throw して `alarm()` の catch（`durableObjectBase.ts:378-384` / `:445-451`）に握られ Alarm が張られないまま静止する経路は作られていない**（ADR-020 の狙いどおり）。JSDoc は **W-002** のみ |
| `schema/plan.ts` | **索引変更は正しい。** (1) 部分述語は両方とも保存されている（`WHERE status='running'` / `WHERE status='publishing'`）。(2) 既初期化 DO への非到達の説明は `migrationGate.ts:143-144` と一致（実測: v2 step を起こさない以上、既存 DO には届かない。`applyInitialSchema` は全 step を回すので新規 DO だけが新定義を得る）。(3) **他のクエリのプランを壊していない** — 実測で claim の `SELECT`（`status IN ('pending', ?)` + バインド）は変更前後とも `SEARCH ... USING INDEX *_completed_idx (status=?)` + `USE TEMP B-TREE FOR ORDER BY`、claim の CAS と finalize は `sqlite_autoindex_*` (PK)、prune / `list-quarantined-events` は `*_completed_idx` のまま。`ANALYZE` / `sqlite_stat1` / `PRAGMA optimize` はツリーに0件なので、空テーブル上の EQP は本番でも同じプランを表す。**ストレージ上限への影響は無視できる** — 追加した先頭列は部分索引（lease 中の行のみ、常時ごく少数）の各エントリに定数 TEXT を1つ足すだけで、10 GB の見積りに効かない。JSDoc は **B-001** の1点のみ |
| `application/delivery/__tests__/tuning.test.ts` | 参照のみ（application 観点の担当）。`QUEUE_RETRY_FLOOR_MS` を両側から留める形は妥当で、緑 |
| `application/delivery/tuning.ts` | 参照のみ。**インフラ側の断定だけ裏取り済み** — 「`wranglerConfig.test.ts` が request Worker のconfig 3本すべてと4宣言を突き合わせる」は現物と一致（`REQUEST_CONFIGS = ["wrangler.toml", "wrangler.staging.toml.tpl", "wrangler.production.toml.tpl"]`、`:235-249` で `eventsMaxRetries` / `dlqMaxRetries` / `eventsMaxBatchTimeoutMs` / `eventsRetryDelayMs` を比較）。「同テストは未設定の `retry_delay` を `0` として読む」も一致（`(events?.retryDelay ?? 0) * 1000`）。「`message_retention_period` は wrangler の key ではない」も一致（テストは deploy テンプレートのヘッダから `--message-retention-period-secs` を拾っている） |
| `application/delivery/types.ts` | **不変条件の記述は現物と一致**（W-003 に詳細）。`?? 0` との整合だけ **W-003** |
| `application/identity/tuning.ts` | 参照のみ（application 観点の担当）。`provisional` / `#38` の除去は確認 |
| `spec/database/index.md` | **索引まわりのみ確認。** `:458` / `:565` の lease 側索引定義セルは `(status, lease_until)` へ更新され、行数は増えていない。「先頭列は部分述語と冗長だが必須」の理由も実測と一致。`:517` のコードブロックが発行形へ更新され、runnable 側2本にだけ条件が並記され lease 側2本には無い形になっている（AC-21 を満たす）。`:1027` / `:1030`（lease 満了行の回収は claim と同じ経路で、`lease_until` を絞り込みに使わない）は `rowRunner.ts:174-183` の実装と一致 |
| `spec/inventory/adapter.md` | **W-001** |
| `spec/inventory/test.md` | 確認済み・問題なし。TC-outboxDelivery-006 の PASS 条件に EQP が入り、「実装レビューの確認項目とする」という逃げが消えている |
| `spec/testcases/async/outboxDelivery.md` | **B-001**（「部分述語の変更」）／ **W-001**（4本の列挙が素朴な形のまま） |
| `spec/usecases/identity.md` | **スキップ**（usecase 観点の担当。`:11` の「暫定値」→「実走行の測定ではない」の書き替えのみで、アダプター層に触れない） |

### 実験の後始末

上記の変異テスト（索引改名・列削除・述語の拡大/縮小・冗長述語削除・5本目の追加）と一時的な EQP プローブ用テストファイルはすべて削除・復元済み。`git status --porcelain` は空、`vitest run`（1020）と `vitest run --config vitest.config.integration.ts`（230）はともに全緑。

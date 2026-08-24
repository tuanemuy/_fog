# Adapter / Infrastructure Review #005

**Date:** 2026-08-24
**Round:** 5回目

## Summary

- **Blockers:** 0
- **Warnings:** 0
- **Verdict:** APPROVED

4周目までの指摘は反映済みで、本ラウンドはゼロベースで索引変更・EQP テスト・JSDoc の事実照合を実測から取り直した。**新規の指摘は無い。**

### 本ラウンドで実測したこと

**1. 索引選択（`EXPLAIN QUERY PLAN`。ローカル `sqlite3 3.51.0` = JSDoc が名指すバージョンと一致）**

一時 DB を scratchpad に作り（リポジトリ外）、`schema/plan.ts` の DDL を新旧2通り張って4本を実行した。実行後は一時ファイルを削除し、`git status --porcelain` が空であることを確認済み。

| 文 | 新定義 | 旧定義（lease 索引が `(lease_until)` のみ / 冗長述語なし） |
|---|---|---|
| `min(next_run_at)` jobs runnable | `SEARCH jobs USING COVERING INDEX jobs_runnable_idx (status=?)` | `SEARCH ... jobs_completed_idx (status=?)` |
| `min(lease_until)` jobs | `SEARCH jobs USING COVERING INDEX jobs_lease_idx (status=?)` | `SEARCH ... jobs_completed_idx (status=?)` |
| `min(next_run_at)` outbox runnable | `SEARCH outbox_events USING COVERING INDEX outbox_runnable_idx (status=?)` | `SEARCH ... outbox_completed_idx (status=?)` |
| `min(lease_until)` outbox | `SEARCH outbox_events USING COVERING INDEX outbox_lease_idx (status=?)` | `SEARCH ... outbox_completed_idx (status=?)` |

4本とも目的の索引を seek する。**`alarmSchedule.ts` / `schema/plan.ts` の JSDoc が書いている「落ちる先は `*_completed_idx`」も両方向で再現した**（冗長述語を外すと runnable 側が落ち、先頭列 `status` を外すと lease 側が落ちる）。

**2. 部分述語の保持と、JSDoc が宣言する「限界」の実測**

- lease 側2本の部分述語（`WHERE status = 'running'` / `= 'publishing'`）は変更後も保たれており、変わったのは索引の列リストだけ。
- **述語を広げた場合**（`jobs_runnable_idx` の述語を `IN ('pending','running','done')` に）→ `jobs_completed_idx` へ落ちる = 検知できる。
- **述語を狭めた場合**（`= 'pending'` に）→ そのまま `jobs_runnable_idx` が選ばれ続ける = 検知できない。

これは `plan.ts` / テストの「Limit — narrowing a partial predicate is not detected」と**実測が一致**する。限界が並記されており、事実誤りではない。

**3. 他クエリのプランを壊していないか**

新旧の DDL で以下すべてのプランが**完全に同一**であることを確認した。索引変更の影響は Alarm の4本に閉じている。

- `claimRows` の `SELECT`（`jobs` / `outbox_events`）→ 両方とも `SEARCH ... *_completed_idx (status=?)` + `USE TEMP B-TREE FOR ORDER BY`（**変化なし**。ADR-021 が追跡する実測形もそのまま）
- `pruneCompleted` の `DELETE`（両表）→ `*_completed_idx (status=? AND completed_at<?)`
- `listQuarantinedEvents` のカーソル有無2本 → `outbox_completed_idx` + `USE TEMP B-TREE FOR LAST TERM OF ORDER BY`（`durableObjectBase.ts:256-259` の記述と一致）
- `hasRunnableRows` → 変化なし

**4. 冗長述語が結果集合を変えていないか**

`status` は `NOT NULL` かつ `CHECK` で値域が閉じているので `status IN ('pending','running') AND status='pending'` ≡ `status='pending'`。4状態すべてを含むデータを投入して両形の `min(next_run_at)` が一致することも実測で確認した（どちらも 100）。

**5. EQP テストが実効的か（一時的に壊して確認 → 復元）**

`schema/plan.ts` の `jobs_lease_idx` を旧定義に戻し、`ALARM_MINIMUM_QUERIES` の outbox runnable から冗長述語を落とした状態で実行 → **該当2ケースが期待どおり FAIL**（`expected ... to contain 'jobs_lease_idx'` / `'outbox_runnable_idx'`）。復元後に `pnpm test:integration` 相当を全量実行し **16 files / 230 tests すべて緑**、`git status` も空であることを確認した。

テストは `expected` 配列との長さ照合（文の削除を検知）と位置ペアリングを併用しており、`ALARM_MINIMUM_QUERIES` を export して**現物の文字列そのものを計測している**ので、文と assertion が乖離しない形になっている。`not.toContain("SCAN")` が副条件に留められている理由（`*_completed_idx` へのフォールバックも `SEARCH` なので単独では拒否できない）もコメントどおりで、実測と一致する。

**6. 索引欠落時の障害モード**

`INDEXED BY` は全ツリーで0件。索引が落ちても文は答えを返し例外は上がらないので、`rearm()` が throw して `alarm()` の catch に握られ Alarm が張られないまま静止する経路は作られていない（ADR-020 の意図どおり）。検知手段が EQP テスト1本であることは `alarmSchedule.ts` / `plan.ts` / テストの3箇所に射程つきで明記されている。

**7. 既に初期化済みの DO への適用**

`plan.ts` の新しい Limit 段落（「gate は `version <= schema_version` の step を飛ばすので定義変更は既存 DO に届かない」）は実装と一致する — `migrationGate.ts:144` が `if (step.version <= meta.schema_version) continue;`。`IF NOT EXISTS` が定義変更を運ばないことも SQLite の仕様どおりで、記述に誤りは無い。

**8. DO のストレージ上限への影響**

`*_lease_idx` に先頭列 `status` が加わるが、両索引とも部分索引であり対象は `running` / `publishing`（= lease 保持中の一過性の行）に限られる。定常状態の行数が小さいうえ、増分は1行あたり短い status 文字列1つ。10 GB の上限に対して有意な影響は無く、`spec/database/index.md` の上限計算の材料を動かす規模ではない。

**9. JSDoc・コメントと実装の照合（事実誤りの有無）**

- `state.ts` — 現物は `export default { fetch(): Response { return new Response("Not found", { status: 404 }); } }`。「`fetch` handler answers 404 unconditionally and routes nothing」は**現物と1対1で一致**（旧記述「There is no `fetch` handler」が事実誤りだったのを訂正した形で、plan.md「3群のほかに、事実誤りの JSDoc 訂正がある」の条件どおり export も挙動も型も動いていない）。
- `durableObjectBase.ts` の `requeueQuarantinedEvent` — 現物の `UPDATE` は `status` / `next_run_at` / `attempt` / `completed_at` / `owner_token` の**5列1文**で、「Five columns are written in one statement」と一致。
- `durableObjectBase.ts` の `?? 0` 段落 — カーソル側（`:309`）と行側（`toQuarantinedSummary`）の両方に `?? 0` があり「both into the cursor and into each row」と一致。「`quarantined` を書くのは `finalizeRow` 経由の1文だけ / `completed_at = NULL` を書き戻すのは operator 再駆動の1文だけ」も grep で全数確認した（`failedStatus: "quarantined"` は `rowRunner.ts:55` の1箇所）。
- `alarmSchedule.ts` の4本は `spec/database/index.md:507-512` のコードブロックと**文字どおり一致**しており、「canonical は spec」という宣言が空手形になっていない。
- `schema.integration.test.ts` のコメント訂正（lease 側と runnable 側で seek になる理由が別であること）は上記の実測と一致する。

**10. 変更の経緯・弁明の混入**

`#38` / `provisional` は `packages/core/src/adapters` と `apps/web/app/worker` の全体で0件。追加された JSDoc・コメントはいずれも「なぜその形か」「何が守られ何が守られないか」の記述であり、レビューの経緯・修正履歴の類は入っていない。

### 受け入れ基準（本観点に関わるもの）

| AC | 判定 | 根拠 |
|---|---|---|
| AC-20 | **満たす** | 4本が EQP で目的の索引名を選ぶことをテストが確認。壊すと落ちることを実測（上記5）。`"Limit: none of the four is a seek"` は0件、`INDEXED BY` も0件 |
| AC-27（索引定義変更 → ローカル DO 破棄が必須） | **満たす（コード側）** | `plan.ts` の Limit 段落と `migrationGate.ts:144` が一致。runbook 側の手順は runbook 観点の担当 |
| AC-19（`#38` / provisional の除去） | **満たす（本観点の範囲）** | adapter / worker 配下で0件 |
| AC-40（runbook に索引名を書かない） | **本観点では該当なし** | claim 側のプランは今回の変更で1文字も動いていないことを実測で確認（上記3） |

## Blockers

なし。

## Warnings

なし。

## カバレッジ

| ファイル | 判定 | 備考 |
|---|---|---|
| `.thread/38/{adr,plan,progress,research,steps,testing}.md`（A） | 参照 | `plan.md` の受け入れ基準・ADR-020 / ADR-021 / ADR-022 を判定材料として読んだ。成果物としてのレビューは対象外 |
| `.thread/38/review/*`（A） | **スキップ申告** | レビューの足場。`triage-keys.md` のみ既出判定のため参照 |
| `README.md`（M） | スキップ | runbook / ドキュメント観点の担当 |
| `apps/web/app/worker/cloudflare/state.ts`（M） | **確認・指摘なし** | 現物の `fetch` が 404 を無条件返却することを照合。export・挙動・型は不変（上記9） |
| `docs/runtime_cloudflare.md`（M） | スキップ | runbook 観点の担当 |
| `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`（M） | **確認・指摘なし** | 一時的に実装を壊して FAIL を確認 → 復元 → 全量緑を確認（上記5） |
| `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts`（M） | **確認・指摘なし** | コメントから `#38` / provisional が消え、「宣言値ではなく上書き値で挙動を検証する」という理由の記述に置き換わっている。テスト本体の挙動は不変 |
| `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts`（M） | **確認・指摘なし** | コメント訂正が実測（lease 側は先頭列、runnable 側は冗長述語）と一致。索引名の全数比較は健在 |
| `packages/core/src/adapters/cloudflare/alarmSchedule.ts`（M） | **確認・指摘なし** | 4本の EQP・冗長述語の結果集合不変・JSDoc の全主張を実測（上記1・2・4・9） |
| `packages/core/src/adapters/cloudflare/durableObjectBase.ts`（M） | **確認・指摘なし** | `?? 0` 段落と `requeue` の5列宣言を現物と照合（上記9） |
| `packages/core/src/adapters/cloudflare/schema/plan.ts`（M） | **確認・指摘なし** | 索引定義2行の変更が他クエリのプランを1つも動かさないことを実測（上記3）。Limit 段落が `migrationGate.ts:144` と一致（上記7）。ストレージ影響は無視できる規模（上記8） |
| `packages/core/src/application/delivery/__tests__/tuning.test.ts`（M） | スキップ | application 観点の担当 |
| `packages/core/src/application/delivery/tuning.ts`（M） | スキップ | 同上 |
| `packages/core/src/application/delivery/types.ts`（M） | 参照のみ | `QuarantinedEventCursor` の JSDoc が `durableObjectBase.ts` の `?? 0` 段落の {@link} 先として成立していることだけ確認。値・契約のレビューは application 観点の担当 |
| `packages/core/src/application/identity/tuning.ts`（M） | スキップ | application 観点の担当 |
| `spec/database/index.md`（M） | 参照のみ | `#### Alarm の多重化` のコードブロックが `ALARM_MINIMUM_QUERIES` と文字どおり一致することを確認。spec 全体のレビューは spec 観点の担当 |
| `spec/inventory/adapter.md`（M） | スキップ | spec 観点の担当 |
| `spec/inventory/test.md`（M） | スキップ | 同上 |
| `spec/testcases/async/outboxDelivery.md`（M） | スキップ | 同上 |
| `spec/usecases/identity.md`（M） | スキップ | 同上 |

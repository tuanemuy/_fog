# 動作確認の観測結果 — Issue #84

**実行日:** 2026-08-25
**ブランチ:** issue/84/claim-select-runnable-index
**コミット:** ac1a666

**実行前 `git status --porcelain`:** （空）
**実行後 `git status --porcelain`:** （空。実行前と同じ）

---

## 確認項目 1: claim の `SELECT` が leased status をリテラルで綴り、バインドが2つになっている

**期待結果（testing.md より転記）:**
- 手順1: 1本目が `rowRunner.ts:159` の `WHERE status IN ('pending', '${descriptor.leasedStatus}')` 1 件だけ。2本目（着手前の形）が 0 件（exit 1）
- 手順2: `claimCandidatesQuery(descriptor)` を渡す `sql.exec` のバインドが `options.now` / `options.limit` の2つだけで、`descriptor.leasedStatus` が引数に現れない
- 手順3: claim の CAS（`UPDATE ... SET status = ?` 側）の `status` バインドはそのまま残っている

**実行したコマンド:**
```
git grep -n "WHERE status IN" -- packages/core/src/adapters/cloudflare/rowRunner.ts
git grep -n "WHERE status IN ('pending', ?)" -- packages/core/src/adapters/cloudflare/rowRunner.ts
git grep -n -A 8 "export function claimCandidatesQuery" -- packages/core/src/adapters/cloudflare/rowRunner.ts
git grep -n -A 6 "claimCandidatesQuery(descriptor)" -- packages/core/src/adapters/cloudflare/rowRunner.ts
git diff $(git merge-base main HEAD) -- packages/core/src/adapters/cloudflare/rowRunner.ts
```

**観測した出力:**
```
===CMD1===
packages/core/src/adapters/cloudflare/rowRunner.ts:159:         WHERE status IN ('pending', '${descriptor.leasedStatus}') AND next_run_at IS NOT NULL AND next_run_at <= ?
EXIT:0
===CMD2===
EXIT:1

===CMD3(claimCandidatesQuery本体)===
packages/core/src/adapters/cloudflare/rowRunner.ts:157:export function claimCandidatesQuery(descriptor: RowTableDescriptor): string {
packages/core/src/adapters/cloudflare/rowRunner.ts-158-  return `SELECT * FROM ${descriptor.table}
packages/core/src/adapters/cloudflare/rowRunner.ts-159-         WHERE status IN ('pending', '${descriptor.leasedStatus}') AND next_run_at IS NOT NULL AND next_run_at <= ?
packages/core/src/adapters/cloudflare/rowRunner.ts-160-         ORDER BY next_run_at ASC LIMIT ?`;
packages/core/src/adapters/cloudflare/rowRunner.ts-161-}

===CMD4(claimRowsのexec呼び出し)===
packages/core/src/adapters/cloudflare/rowRunner.ts:210:      .exec<TRow>(claimCandidatesQuery(descriptor), options.now, options.limit)
packages/core/src/adapters/cloudflare/rowRunner.ts-211-      .toArray();

===diff (抜粋)===
diff --git a/packages/core/src/adapters/cloudflare/rowRunner.ts b/packages/core/src/adapters/cloudflare/rowRunner.ts
index 91835aa..f7fccff 100644
--- a/packages/core/src/adapters/cloudflare/rowRunner.ts
+++ b/packages/core/src/adapters/cloudflare/rowRunner.ts
@@ -163,6 +185,19 @@ export function updateMatchedRow(
     const candidates = sql
-      .exec<TRow>(
-        `SELECT * FROM ${descriptor.table}
-         WHERE status IN ('pending', ?) AND next_run_at IS NOT NULL AND next_run_at <= ?
-         ORDER BY next_run_at ASC LIMIT ?`,
-        descriptor.leasedStatus,
-        options.now,
-        options.limit,
-      )
+      .exec<TRow>(claimCandidatesQuery(descriptor), options.now, options.limit)
       .toArray();
```
（diff全文は上記の通り。CAS 側の `status = ?` バインドは diff に現れておらず変更なし）

---

## 確認項目 2: `RowTableDescriptor.leasedStatus` が2値のリテラル union のままである

**期待結果（testing.md より転記）:**
- 手順1: `leasedStatus: "running" | "publishing";` の宣言が残っている
- 手順2: `RowTableDescriptor` の注釈付き定数が `JOBS_TABLE` / `OUTBOX_TABLE` の2つだけ
- 手順3: exit 0

**実行したコマンド:**
```
git grep -n "leasedStatus" -- packages/core/src/adapters/cloudflare/rowRunner.ts
git grep -n "RowTableDescriptor = {" -- packages/core/src
git grep -n "RowTableDescriptor" -- packages apps
pnpm typecheck
```

**観測した出力:**
```
===CMD1===
packages/core/src/adapters/cloudflare/rowRunner.ts:42:  leasedStatus: "running" | "publishing";
packages/core/src/adapters/cloudflare/rowRunner.ts:51:  leasedStatus: "running",
packages/core/src/adapters/cloudflare/rowRunner.ts:60:  leasedStatus: "publishing",
packages/core/src/adapters/cloudflare/rowRunner.ts:159:         WHERE status IN ('pending', '${descriptor.leasedStatus}') AND next_run_at IS NOT NULL AND next_run_at <= ?
packages/core/src/adapters/cloudflare/rowRunner.ts:193: * `*_runnable_idx`'s `status IN ('pending','<leasedStatus>')` and the
packages/core/src/adapters/cloudflare/rowRunner.ts:222:        descriptor.leasedStatus,
packages/core/src/adapters/cloudflare/rowRunner.ts:226:        descriptor.leasedStatus,

===CMD2a===
packages/core/src/adapters/cloudflare/rowRunner.ts:48:export const JOBS_TABLE: RowTableDescriptor = {
packages/core/src/adapters/cloudflare/rowRunner.ts:57:export const OUTBOX_TABLE: RowTableDescriptor = {

===CMD2b===
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:7:  type RowTableDescriptor,
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:53:    descriptor: RowTableDescriptor;
packages/core/src/adapters/cloudflare/rowRunner.ts:22: *     That difference is {@link RowTableDescriptor.clearsOwnerTokenOnTerminal}.
packages/core/src/adapters/cloudflare/rowRunner.ts:39:export type RowTableDescriptor = Readonly<{
packages/core/src/adapters/cloudflare/rowRunner.ts:48:export const JOBS_TABLE: RowTableDescriptor = {
packages/core/src/adapters/cloudflare/rowRunner.ts:57:export const OUTBOX_TABLE: RowTableDescriptor = {
packages/core/src/adapters/cloudflare/rowRunner.ts:157:export function claimCandidatesQuery(descriptor: RowTableDescriptor): string {
packages/core/src/adapters/cloudflare/rowRunner.ts:204:  descriptor: RowTableDescriptor,
packages/core/src/adapters/cloudflare/rowRunner.ts:258:  descriptor: RowTableDescriptor,
packages/core/src/adapters/cloudflare/rowRunner.ts:291:  descriptor: RowTableDescriptor,
packages/core/src/adapters/cloudflare/rowRunner.ts:320:  descriptor: RowTableDescriptor,
packages/core/src/adapters/cloudflare/rowRunner.ts:371:  descriptor: RowTableDescriptor,

===CMD3===
$ tsgo && pnpm -r typecheck
Scope: 3 of 4 workspace projects
packages/core typecheck$ tsgo
infra/cloudflare/pulumi typecheck$ tsc --noEmit
packages/core typecheck: Done
infra/cloudflare/pulumi typecheck: Done
apps/web typecheck$ tsgo && tsgo -p tsconfig.state.json
apps/web typecheck: Done
EXIT:0
```

---

## 確認項目 3: EQP アサーションが2ケースとも目的の索引名を選ぶ

**期待結果（testing.md より転記）:**
- 手順1: `Test Files 1 passed (1)` / `Tests 2 passed (2)`。2ケースとも実行されて緑。verbose の2行が `jobs` / `outbox_events` の両方
- 手順2: 期待索引名がテスト側（`it.each`, `:56` / `:60`）に現れる。`INDEXED BY` が現れない
- 手順3: 副条件が `SEARCH` を含む行に限定して掛かっている。当てている文字列は `next_run_at<`

**実行したコマンド:**
```
pnpm test:integration:cf packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts --reporter=verbose
git grep -n "EXPLAIN QUERY PLAN\|jobs_runnable_idx\|outbox_runnable_idx\|SCAN\|SEARCH\|next_run_at" -- packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts
git grep -n -B 4 -A 4 "next_run_at" -- packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts
```

**観測した出力:**
```
$ vitest run --config vitest.config.integration.ts packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts --reporter=verbose

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog

 ✓ |durable-objects| packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts > the claim SELECT seeks the runnable index > resolves 'jobs''s claim from 'jobs_runnable_idx' 10ms
 ✓ |durable-objects| packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts > the claim SELECT seeks the runnable index > resolves 'outbox_events''s claim from 'outbox_runnable_idx' 4ms

 Test Files  1 passed (1)
      Tests  2 passed (2)
   Start at  06:23:26
   Duration  725ms (transform 123ms, setup 0ms, import 254ms, tests 14ms, environment 0ms)

EXIT:0

===grep(索引名等)===
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:28:// the seek stops being bounded by `next_run_at`.
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:30:// Asserting "no `SCAN`" does not stand in for the index-name assertion
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:31:// below: the fallback to `*_completed_idx` is itself a `SEARCH`, so the
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:32:// absence of `SCAN` holds for the very plan this exists to reject. The
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:33:// `SCAN` check is kept below as a secondary condition only.
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:56:    { table: "jobs", descriptor: JOBS_TABLE, index: "jobs_runnable_idx" },
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:60:      index: "outbox_runnable_idx",
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:71:        // `EXPLAIN QUERY PLAN`. The values themselves do not reach the
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:75:            `EXPLAIN QUERY PLAN ${claimCandidatesQuery(descriptor)}`,
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:84:        expect(plan).not.toContain("SCAN");
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:86:        // Matches the upper bound alone — `next_run_at<`, which is how the
...(略)...
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:100:          (detail) => detail.includes("SEARCH") && detail.includes(index),
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:102:        expect(searchLines.join("\n")).toContain("next_run_at<");

===B4/A4(next_run_at周辺)===
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts-82-
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts-83-        expect(plan).toContain(index);
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts-84-        expect(plan).not.toContain("SCAN");
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts-85-
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:86:        // Matches the upper bound alone — `next_run_at<`, which is how the
...
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts-99-        const searchLines = details.filter(
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts-100-          (detail) => detail.includes("SEARCH") && detail.includes(index),
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts-101-        );
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:102:        expect(searchLines.join("\n")).toContain("next_run_at<");
```
`INDEXED BY` の grep は手順に含まれていないため実行していない（期待結果側の付帯記述であり手順のコマンドではない）。

---

## 確認項目 4: アサーションが本体の発行文そのものを測っている（写しではない）

**期待結果（testing.md より転記）:**
- 手順1: `claimCandidatesQuery` が `rowRunner.ts` と `rowRunner.integration.test.ts` の両方に現れる
- 手順2: 0 件（SQL 本文の写しが無い）
- 手順3: ダミー値が2つ

**実行したコマンド:**
```
git grep -n "claimCandidatesQuery" -- packages/core/src/adapters/cloudflare
git grep -n "SELECT \* FROM\|ORDER BY next_run_at" -- packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts
git grep -n -A 6 "EXPLAIN QUERY PLAN" -- packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts
```

**観測した出力:**
```
===CMD1===
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:4:  claimCandidatesQuery,
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:75:            `EXPLAIN QUERY PLAN ${claimCandidatesQuery(descriptor)}`,
packages/core/src/adapters/cloudflare/rowRunner.ts:157:export function claimCandidatesQuery(descriptor: RowTableDescriptor): string {
packages/core/src/adapters/cloudflare/rowRunner.ts:210:      .exec<TRow>(claimCandidatesQuery(descriptor), options.now, options.limit)

===CMD2===
EXIT:1

===CMD3===
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:71:        // `EXPLAIN QUERY PLAN`. The values themselves do not reach the
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts-72-        // planner, so only their shape matters.
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts-73-        const details = state.storage.sql
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts-74-          .exec<{ detail: string }>(
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:75:            `EXPLAIN QUERY PLAN ${claimCandidatesQuery(descriptor)}`,
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts-76-            0,
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts-77-            1,
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts-78-          )
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts-79-          .toArray()
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts-80-          .map((row) => row.detail);
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts-81-        const plan = details.join("\n");
```

---

## 確認項目 5: ステップ2 の「赤の確認」が記録されている

**期待結果（testing.md より転記）:**
- 手順1: 1 件（`.thread/84/progress.md:3`）
- 手順2: 節 `:3-41` の範囲に (i) 2ケース分の失敗出力、(ii) 失敗理由が `*_completed_idx` を返し期待索引名を含まないこと、(iii) ステップ3後に緑になったこと の3点

**実行したコマンド:**
```
git grep -n "ステップ2 の「赤の確認」の記録" -- .thread/84/progress.md
```
（節本文は Read ツールで `.thread/84/progress.md` の 1〜45 行を確認）

**観測した出力:**
```
.thread/84/progress.md:3:## ステップ2 の「赤の確認」の記録
```

`.thread/84/progress.md:1-45` の内容（該当節 `:3-41` を含む）:
```
1	# 進捗と観測記録 — Issue #84
2	
3	## ステップ2 の「赤の確認」の記録
4	
5	EQP アサーション（`packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts`）をステップ3 のリテラル化より**先に**置き、その時点（`leasedStatus` がバインドのまま、テストのバインドは3つ）で実行した結果:
6	
7	```
8	❯ packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts (2 tests | 2 failed)
9	  × resolves 'jobs''s claim from 'jobs_runnable_idx'
10	  × resolves 'outbox_events''s claim from 'outbox_runnable_idx'
11	
12	AssertionError: expected 'SEARCH jobs USING INDEX jobs_complete…' to contain 'jobs_runnable_idx'
13	- jobs_runnable_idx
14	+ SEARCH jobs USING INDEX jobs_completed_idx (status=?)
15	+ USE TEMP B-TREE FOR ORDER BY
16	
17	AssertionError: expected 'SEARCH outbox_events USING INDEX outb…' to contain 'outbox_runnable_idx'
18	- outbox_runnable_idx
19	+ SEARCH outbox_events USING INDEX outbox_completed_idx (status=?)
20	+ USE TEMP B-TREE FOR ORDER BY
21	
22	Test Files  1 failed (1)
23	     Tests  2 failed (2)
24	```
25	
26	**2ケースとも赤。失敗理由は `*_completed_idx` が返っていて期待索引名を含まないことである**（exec のバインド数エラーではない）。
27	
28	ステップ3（`IN ('pending', '<leasedStatus>')` へのリテラル化 + `exec` のバインドを2つへ）を入れたあと、同じコマンドで:
29	
30	```
31	Test Files  1 passed (1)
32	     Tests  2 passed (2)
33	```
34	
35	回帰（ステップ3 直後に1本ずつ実行）:
36	
37	```
38	jobRunner.integration.test.ts     Tests  15 passed (15)
39	outboxRelay.integration.test.ts   Tests  13 passed (13)
40	schema.integration.test.ts        Tests   7 passed  (7)
41	```
```

---

## 確認項目 6: spec が1文字も動いていない

**期待結果（testing.md より転記）:**
- 手順1: 出力が空
- 手順2: 出力が空
- 手順3: 出力は8行（`:457` / `:471` / `:508` / `:510` / `:564` / `:1026` / `:1029` / `:1032`）

**実行したコマンド:**
```
git status --porcelain spec/
git diff $(git merge-base main HEAD) --stat -- spec/
git grep -n "runnable_idx" -- spec/database/index.md
```

**観測した出力:**
```
===CMD1(git status --porcelain spec/)===
EXIT:0
（出力なし）

===CMD2(git diff --stat)===
EXIT:0
（出力なし）

===CMD3(git grep runnable_idx)===
spec/database/index.md:457:| `jobs_runnable_idx` | (`status`, `next_run_at`) WHERE `status IN ('pending','running')` | claim（実行可能集合の絞り込み。`next_run_at` の昇順はこの索引では解けずソートが要る）と Alarm の張り直し |
spec/database/index.md:471:  - **「上限件数まで claim」の実装形を確定させる。**...（略。1026文字級の長文のため中略）...
spec/database/index.md:508:    min(jobs.next_run_at)          WHERE status IN ('pending','running')   AND status = 'pending',  -- jobs_runnable_idx
spec/database/index.md:510:    min(outbox_events.next_run_at) WHERE status IN ('pending','publishing') AND status = 'pending', -- outbox_runnable_idx
spec/database/index.md:564:| `outbox_runnable_idx` | (`status`, `next_run_at`) WHERE `status IN ('pending','publishing')` | relay の claim（実行可能集合の絞り込み。`next_run_at` の昇順はこの索引では解けずソートが要る）と Alarm の張り直し |
spec/database/index.md:1026:| ジョブの claim（実行可能集合を `next_run_at` の昇順で上限件数まで） | `jobs_runnable_idx`（集合の絞り込みまで。...） |
spec/database/index.md:1029:| relay の claim（実行可能集合を `next_run_at` の昇順で上限件数まで） | `outbox_runnable_idx`（同上。ソートが要る点も `jobs` と同じ） |
spec/database/index.md:1032:| Alarm の張り直し（4本の min の合成。「Alarm の多重化」） | `jobs_runnable_idx`（...）/ `jobs_lease_idx`（...）/ `outbox_runnable_idx`（...）/ `outbox_lease_idx`（...） |
```
（計8行: :457, :471, :508, :510, :564, :1026, :1029, :1032）

---

## 確認項目 7: runbook 12.5 が改訂され、`#84` の追跡が2箇所とも落ちている

**期待結果（testing.md より転記）:**
- 手順1: 0 件（着手前は `docs/runtime_cloudflare.md:901` と `:984` の2件）
- 手順2: 5点（(i)〜(v)）すべて満たす
- 手順3: 出力は20行

**実行したコマンド:**
```
git grep -n "#84\|issues/84" -- docs packages apps spec README.md CLAUDE.md lint infra
git grep -n -A 16 "12.5 What the count limits do not bound" -- docs/runtime_cloudflare.md
git grep -n "runnable_idx\|rowRunner.integration.test.ts\|sqlite_stat1\|ANALYZE" -- docs/runtime_cloudflare.md
```

**観測した出力:**
```
===CMD1===
EXIT:1
（0件）

===CMD2(12.5節)===
docs/runtime_cloudflare.md:912:### 12.5 What the count limits do not bound
docs/runtime_cloudflare.md-913-
docs/runtime_cloudflare.md-914-The per-pass limits cap **how many rows are taken from the result**, not how much work produced it.
docs/runtime_cloudflare.md-915-
docs/runtime_cloudflare.md-916-The claim `SELECT` reads the due part of the runnable set and sorts it:
docs/runtime_cloudflare.md-917-
docs/runtime_cloudflare.md-918-- **Scanning is proportional to "runnable ∧ due".** The statement spells the leased status as a literal, so it satisfies `*_runnable_idx`'s partial predicate syntactically and the planner seeks that index with `next_run_at` as an index constraint rather than a residual filter. A bind parameter there proves nothing about the value it will hold, which is why the literal is load-bearing — put a bind back and the plan falls to `*_completed_idx`, silently, with the same rows returned.
docs/runtime_cloudflare.md-919-- **Sorting is over "runnable ∧ due"** as well, which the count limit does not restrict — the limit applies after the sort, to the rows taken.
docs/runtime_cloudflare.md-920-- **Neither is bounded by `jobsMaxJobsPerPass` or `relayMaxRowsPerPass`.**
docs/runtime_cloudflare.md-921-- **The Alarm's re-arm being a set of index seeks does not change this.** The re-arm and the claim are different statements: the re-arm costs four seeks, and the claim stays proportional to "runnable ∧ due". **One wake-up is not independent of backlog size.**
docs/runtime_cloudflare.md-922-
docs/runtime_cloudflare.md-923-The sort is accepted deliberately: ordering by `next_run_at` is what stops rows left behind by a DO reset from starving behind a steady supply of `pending` rows. The trade is the opposite of the Alarm's, where decomposition avoided a sort.
docs/runtime_cloudflare.md-924-
docs/runtime_cloudflare.md-925-**The index is `jobs_runnable_idx` / `outbox_runnable_idx`.** The name can be written here because something turns red when it stops being true: the `EXPLAIN QUERY PLAN` assertion in `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts`, which measures the statement the module itself issues and asserts both the index name and that `next_run_at` is an index constraint.
docs/runtime_cloudflare.md-926-
docs/runtime_cloudflare.md-927-**Two limits on that.** The plan is SQLite's, so the choice can change if the version workerd bundles does — the same assertion is what would report it. And the assertion measures an **empty DO with no `sqlite_stat1`**, so the plan under gathered statistics is not measured; nothing in this repository runs `ANALYZE`, which is what keeps the measured plan the one that runs.
docs/runtime_cloudflare.md-928-

===CMD3(索引名・裏取り箇所)===
docs/runtime_cloudflare.md:365:**The `EXPLAIN QUERY PLAN` tests are not affected by any of this** — there are two, `alarmSchedule.integration.test.ts` for the Alarm's re-arm minima and `rowRunner.integration.test.ts` for the claim `SELECT`. `vitest.config.do.ts` sets no `miniflare.persist`, so the DO pool builds its objects in memory and reads zero bytes of `.wrangler/state`. If either is red, local state is not the reason.
docs/runtime_cloudflare.md:424:  WHERE status IN ('pending','running') AND status = 'pending'      -- jobs_runnable_idx
docs/runtime_cloudflare.md:428:  WHERE status IN ('pending','publishing') AND status = 'pending'   -- outbox_runnable_idx
docs/runtime_cloudflare.md:435:**Only the runnable statements carry a redundant predicate, and they need it.**...
docs/runtime_cloudflare.md:439:That each index exists and is named as declared is pinned by `schema.integration.test.ts`...**There are two such assertions, over different statements:** `__tests__/alarmSchedule.integration.test.ts` for the four re-arm minima above, and `__tests__/rowRunner.integration.test.ts` for the claim `SELECT` (12.5).
docs/runtime_cloudflare.md:445: (以下、表の行 :445-455 略)
docs/runtime_cloudflare.md:446:
docs/runtime_cloudflare.md:447:
docs/runtime_cloudflare.md:448:
docs/runtime_cloudflare.md:449:
docs/runtime_cloudflare.md:450:
docs/runtime_cloudflare.md:451:
docs/runtime_cloudflare.md:452:
docs/runtime_cloudflare.md:453:
docs/runtime_cloudflare.md:454:
docs/runtime_cloudflare.md:455:
docs/runtime_cloudflare.md:463:**Limits** — both assertions run against an empty DO with **no `sqlite_stat1`**, so the plan under gathered statistics is unmeasured, and the plan is SQLite's, hence dependent on the version workerd bundles.
docs/runtime_cloudflare.md:918:(前掲)
docs/runtime_cloudflare.md:925:(前掲)
docs/runtime_cloudflare.md:927:(前掲)
```
出力行数を数えると20行（`:365, :424, :428, :435, :439, :445, :446, :447, :448, :449, :450, :451, :452, :453, :454, :455, :463, :918, :925, :927`）で期待どおり。

---

## 確認項目 8: 「EQP テストは1本だけ」の4箇所と Limit の一文3箇所が実測形へ揃っている

**期待結果（testing.md より転記）:**
- 手順1: 0件（着手前は3件）
- 手順2: `rowRunner.integration.test.ts` への参照が3ファイルすべてに現れる
- 手順3: コード側2箇所に3命題、runbook 7.2側は表形式（散文で断定しない）
- 手順4: 節が1件存在し、狭め方3形×アサーション2本の赤/緑が記録されている
- 手順5: `alarmSchedule.ts:34-40` 相当の一文がそのまま残っている

**実行したコマンド:**
```
git grep -n "narrowing a partial predicate" -- packages apps docs
git grep -n "rowRunner.integration.test.ts" -- docs/runtime_cloudflare.md packages/core/src/adapters/cloudflare/schema/plan.ts packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts
git grep -n "EXPLAIN QUERY PLAN" -- docs/runtime_cloudflare.md
git grep -n -A 19 "Measured on the DO pool, identically for both tables" -- packages/core/src/adapters/cloudflare/schema/plan.ts
git grep -n -B 1 -A 10 "depends on how the narrowing is spelled" -- packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts
git grep -n -A 22 "Which of the two goes red is stated only as a cell of the table below" -- docs/runtime_cloudflare.md
git grep -n "ステップ5 の「置き換え文の実測」の記録" -- .thread/84/progress.md
git grep -n -A 6 "Scope of the protection" -- packages/core/src/adapters/cloudflare/alarmSchedule.ts
```

**観測した出力:**
```
===手順1===
EXIT:1
（0件）

===手順2a(rowRunner.integration.test.ts参照)===
docs/runtime_cloudflare.md:365:**The `EXPLAIN QUERY PLAN` tests are not affected by any of this** — there are two, `alarmSchedule.integration.test.ts` for the Alarm's re-arm minima and `rowRunner.integration.test.ts` for the claim `SELECT`. ...
docs/runtime_cloudflare.md:439:...`__tests__/alarmSchedule.integration.test.ts` for the four re-arm minima above, and `__tests__/rowRunner.integration.test.ts` for the claim `SELECT` (12.5).
docs/runtime_cloudflare.md:925:**The index is `jobs_runnable_idx` / `outbox_runnable_idx`.** ...the `EXPLAIN QUERY PLAN` assertion in `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts`, ...
packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts:113:// `rowRunner.integration.test.ts`. That the indexes exist under their
packages/core/src/adapters/cloudflare/schema/plan.ts:98: * for the Alarm's four re-arm minima, and `rowRunner.integration.test.ts`
packages/core/src/adapters/cloudflare/schema/plan.ts:108: *    `rowRunner.integration.test.ts` turns red.

===手順2b(EXPLAIN QUERY PLAN in runbook)===
docs/runtime_cloudflare.md:365:**The `EXPLAIN QUERY PLAN` tests are not affected by any of this** — there are two, ...
docs/runtime_cloudflare.md:439:...**What only an `EXPLAIN QUERY PLAN` assertion catches is the change...**There are two such assertions, over different statements:**...
docs/runtime_cloudflare.md:925:**The index is `jobs_runnable_idx` / `outbox_runnable_idx`.**...the `EXPLAIN QUERY PLAN` assertion in `rowRunner.integration.test.ts`...

===手順3(schema/plan.ts)===
packages/core/src/adapters/cloudflare/schema/plan.ts:101: * Measured on the DO pool, identically for both tables:
packages/core/src/adapters/cloudflare/schema/plan.ts-102- *
packages/core/src/adapters/cloudflare/schema/plan.ts-103- *  - `*_runnable_idx` narrowed to `status = 'pending'` — the re-arm's
packages/core/src/adapters/cloudflare/schema/plan.ts-104- *    runnable statement spells that same term out, so it stays
packages/core/src/adapters/cloudflare/schema/plan.ts-105- *    syntactically satisfied and **the re-arm assertion does not catch
packages/core/src/adapters/cloudflare/schema/plan.ts-106- *    it**. The claim spells `status IN ('pending','<leasedStatus>')`,
packages/core/src/adapters/cloudflare/schema/plan.ts-107- *    which no longer is, so it falls to `*_completed_idx` and
packages/core/src/adapters/cloudflare/schema/plan.ts-108- *    `rowRunner.integration.test.ts` turns red.
packages/core/src/adapters/cloudflare/schema/plan.ts-109- *  - The same predicate narrowed to `status IN ('pending')` — SQLite does
packages/core/src/adapters/cloudflare/schema/plan.ts-110- *    not derive the one-element `IN` from the equality either, so the
packages/core/src/adapters/cloudflare/schema/plan.ts-111- *    re-arm statement falls too and **both** assertions turn red.
packages/core/src/adapters/cloudflare/schema/plan.ts-112- *  - `*_lease_idx` narrowed by an added term (`AND lease_until IS NOT NULL`)
packages/core/src/adapters/cloudflare/schema/plan.ts-113- *    — the leased statements spell the predicate's only term, so they
packages/core/src/adapters/cloudflare/schema/plan.ts-114- *    stop satisfying it and `alarmSchedule.integration.test.ts` turns red
packages/core/src/adapters/cloudflare/schema/plan.ts-115- *    on its own. The claim never reads this index.
packages/core/src/adapters/cloudflare/schema/plan.ts-116- *
packages/core/src/adapters/cloudflare/schema/plan.ts-117- * Limits — both assertions measure an empty DO with no `sqlite_stat1`, so
packages/core/src/adapters/cloudflare/schema/plan.ts-118- * the plan under gathered statistics is unmeasured, and the plan is
packages/core/src/adapters/cloudflare/schema/plan.ts-119- * SQLite's, hence version-dependent.
packages/core/src/adapters/cloudflare/schema/plan.ts-120- */

===手順3(alarmSchedule.integration.test.ts)===
packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts-117-// **Which of the two assertions catches a *narrowed* partial predicate
packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts:118:// depends on how the narrowing is spelled** (measured on the DO pool,
packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts-119-// identical for both tables): `*_runnable_idx` narrowed to
packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts-120-// `status = 'pending'` is **not** caught here — the runnable statements
packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts-121-// below spell that same term out, so it stays syntactically satisfied —
packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts-122-// and is caught by the claim assertion, whose `IN` term stops being
packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts-123-// satisfied. Narrowed to `status IN ('pending')` instead, SQLite does not
packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts-124-// derive the one-element `IN` from the equality, so both assertions turn
packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts-125-// red. `*_lease_idx` narrowed by an added term is caught here alone: the
packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts-126-// leased statements spell the predicate's only term, and the claim never
packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts-127-// reads that index.
packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts-128-//

===手順3(runbook 7.2 表)===
docs/runtime_cloudflare.md:441:**Which of the two goes red is stated only as a cell of the table below, never in prose.**...
docs/runtime_cloudflare.md-443-| Index | Change | Re-arm assertion | Claim assertion |
docs/runtime_cloudflare.md-444-| ----- | ------ | ---------------- | --------------- |
docs/runtime_cloudflare.md-445-| `*_runnable_idx` | dropped from the DDL altogether | **red** ... | **red** ... |
docs/runtime_cloudflare.md-446-| `*_runnable_idx` | renamed... | **red** ... | **red** ... |
docs/runtime_cloudflare.md-447-| `*_runnable_idx` | reworked column list... | **red** | **red** |
docs/runtime_cloudflare.md-448-| `*_runnable_idx` | widened partial predicate... | **red** | **red** |
docs/runtime_cloudflare.md-449-| `*_runnable_idx` | narrowed to `status = 'pending'` | green ... | **red** ... |
docs/runtime_cloudflare.md-450-| `*_runnable_idx` | narrowed to `status IN ('pending')` | **red** ... | **red** |
docs/runtime_cloudflare.md-451-| `*_runnable_idx` | a column appended... | green | green ... |
docs/runtime_cloudflare.md-452-| `*_runnable_idx` | the re-arm's runnable minimum drops its redundant `IN` term... | **red** ... | green ... |
docs/runtime_cloudflare.md-453-| `*_runnable_idx` | the claim `SELECT` drops its redundant `next_run_at IS NOT NULL` | green ... | green ... |
docs/runtime_cloudflare.md-454-| `*_runnable_idx` | the claim `SELECT` drops its due upper bound... | green ... | **red** ... |
docs/runtime_cloudflare.md-455-| `*_runnable_idx` | the claim `SELECT` puts the leased status back into a bind, `IN ('pending', ?)` | green ... | **red**, ... |
docs/runtime_cloudflare.md-456-| `*_lease_idx` | reworked column list... | **red** | green ... |
docs/runtime_cloudflare.md-457-| `*_lease_idx` | widened partial predicate... | **red** | green ... |
docs/runtime_cloudflare.md-458-| `*_lease_idx` | an added term... | **red** ... | green ... |
docs/runtime_cloudflare.md-459-| `*_lease_idx` | a column appended... | green | green ... |
docs/runtime_cloudflare.md-460-
docs/runtime_cloudflare.md-461-**Twelve of the fifteen rows above are red in one column or the other. The three that are green in both are the two appended-column rows and the claim's dropped `next_run_at IS NOT NULL`, and their cells say why.**
docs/runtime_cloudflare.md-462-
docs/runtime_cloudflare.md-463-**Limits** — both assertions run against an empty DO with **no `sqlite_stat1`**...

===手順4(progress.md節)===
.thread/84/progress.md:43:## ステップ5 の「置き換え文の実測」の記録
（本文（.thread/84/progress.md:43-45）:「測り方: DO プール（workerd 同梱の SQLite）上で初期化済みの Identity Directory DO に対し、`*_runnable_idx` / `*_lease_idx` を `DROP INDEX` して狭めた部分述語で作り直し、(i) 再武装の runnable 文...(ii) 再武装の leased 文...(iii) `claimCandidatesQuery(descriptor)`（バインド2つ）の3本について `EXPLAIN QUERY PLAN` の選択索引を読んだ。GREEN / RED は各アサーションの判定条件そのもの...測定に使った probe は記録後に削除した。」）

===手順5(alarmSchedule.ts)===
packages/core/src/adapters/cloudflare/alarmSchedule.ts:34: * **Scope of the protection: dropping either mechanism costs a plan, not
packages/core/src/adapters/cloudflare/alarmSchedule.ts-35- * an answer.** Without the redundant term the runnable minima fall back
packages/core/src/adapters/cloudflare/alarmSchedule.ts-36- * to `*_completed_idx (status, completed_at)` — a seek to the status
packages/core/src/adapters/cloudflare/alarmSchedule.ts-37- * group followed by a scan of it — silently, with nothing thrown. The
packages/core/src/adapters/cloudflare/alarmSchedule.ts-38- * only thing that notices is the `EXPLAIN QUERY PLAN` assertion in
packages/core/src/adapters/cloudflare/alarmSchedule.ts-39- * `alarmSchedule.integration.test.ts`, which is why the four statements
packages/core/src/adapters/cloudflare/alarmSchedule.ts-40- * are exported rather than inlined.
```

---

## 確認項目 9: `rowRunner.ts` の JSDoc が補間の射程と再発の帰結を書いている

**期待結果（testing.md より転記）:**
- 手順1: `RowTableDescriptor` の JSDoc がリテラル補間まで射程を広げ、「literal union を `string` へ広げると安全性の根拠が同時に壊れる」旨が書かれている
- 手順2: バインドに戻すと `*_completed_idx` へ落ち検知するのは EQP アサーションだけである旨、および「order は real sort」の段落が残っている
- 手順3: export の理由が書かれている

**実行したコマンド:**
```
git grep -n -B 12 "export type RowTableDescriptor" -- packages/core/src/adapters/cloudflare/rowRunner.ts
git grep -n -B 30 "export function claimRows" -- packages/core/src/adapters/cloudflare/rowRunner.ts
git grep -n -B 10 "export function claimCandidatesQuery" -- packages/core/src/adapters/cloudflare/rowRunner.ts
```

**観測した出力:**
```
===手順1(RowTableDescriptor JSDoc)===
packages/core/src/adapters/cloudflare/rowRunner.ts-29- * Table names, column names **and the leased status literal** are
packages/core/src/adapters/cloudflare/rowRunner.ts-30- * interpolated into SQL. They come from this closed descriptor and never
packages/core/src/adapters/cloudflare/rowRunner.ts-31- * from input, which is what keeps that safe. **What carries that safety is
packages/core/src/adapters/cloudflare/rowRunner.ts-32- * the literal unions below, not a runtime check** — there is none, and
packages/core/src/adapters/cloudflare/rowRunner.ts-33- * none is wanted: widening any of those three to `string` would let a
packages/core/src/adapters/cloudflare/rowRunner.ts-34- * value that never passed through this file reach a statement, so such a
packages/core/src/adapters/cloudflare/rowRunner.ts-35- * change breaks the reason interpolation is allowed at the same moment it
packages/core/src/adapters/cloudflare/rowRunner.ts-36- * is made. `completedStatus` and `failedStatus` are passed as bind
packages/core/src/adapters/cloudflare/rowRunner.ts-37- * parameters everywhere they are used, so they carry none of that.
packages/core/src/adapters/cloudflare/rowRunner.ts-38- */
packages/core/src/adapters/cloudflare/rowRunner.ts:39:export type RowTableDescriptor = Readonly<{

===手順2(claimRows JSDoc、-B30の末尾付近抜粋)===
packages/core/src/adapters/cloudflare/rowRunner.ts-172- * The order is a real sort, not index order. `*_runnable_idx` is
packages/core/src/adapters/cloudflare/rowRunner.ts-173- * `(status, next_run_at)`, so index order puts every `pending` row ahead
packages/core/src/adapters/cloudflare/rowRunner.ts-174- * of every lease-expired leased row; while `pending` rows keep arriving,
packages/core/src/adapters/cloudflare/rowRunner.ts-175- * the rows left behind by a DO reset would starve at the back forever.
packages/core/src/adapters/cloudflare/rowRunner.ts-176- * The cost of that sort is accepted because the ordering is what prevents
packages/core/src/adapters/cloudflare/rowRunner.ts-177- * the starvation — the opposite trade-off from the Alarm re-arm, which was
packages/core/src/adapters/cloudflare/rowRunner.ts-178- * decomposed to keep each statement inside a single `status` group.
...
packages/core/src/adapters/cloudflare/rowRunner.ts-185- * **The second disjunct must name the leased status.** Without it, a
packages/core/src/adapters/cloudflare/rowRunner.ts-186- * `done` / `poison` row still carrying a past `lease_until` would come
packages/core/src/adapters/cloudflare/rowRunner.ts-187- * back into scope for claiming.
packages/core/src/adapters/cloudflare/rowRunner.ts-188- *
packages/core/src/adapters/cloudflare/rowRunner.ts-189- * **The leased status is spelled as a literal, not bound.** SQLite decides
packages/core/src/adapters/cloudflare/rowRunner.ts-190- * a partial index is usable by matching the statement's terms against the
packages/core/src/adapters/cloudflare/rowRunner.ts-191- * index predicate syntactically; a bind parameter proves nothing about the
packages/core/src/adapters/cloudflare/rowRunner.ts-192- * value it will hold, so `status IN ('pending', ?)` cannot satisfy
packages/core/src/adapters/cloudflare/rowRunner.ts-193- * `*_runnable_idx`'s `status IN ('pending','<leasedStatus>')` and the
packages/core/src/adapters/cloudflare/rowRunner.ts-194- * planner falls back to `*_completed_idx` — a seek to a status group, with
packages/core/src/adapters/cloudflare/rowRunner.ts-195- * `next_run_at` demoted from an index constraint to a residual filter.
packages/core/src/adapters/cloudflare/rowRunner.ts-196- * Nothing throws when that happens and the same rows come back in the same
packages/core/src/adapters/cloudflare/rowRunner.ts-197- * order, so **the only thing that notices is the `EXPLAIN QUERY PLAN`
packages/core/src/adapters/cloudflare/rowRunner.ts-198- * assertion in `__tests__/rowRunner.integration.test.ts`.** The CAS below
packages/core/src/adapters/cloudflare/rowRunner.ts-199- * keeps its `status = ?` bind: it seeks by primary key, so no index choice
packages/core/src/adapters/cloudflare/rowRunner.ts-200- * turns on it.
packages/core/src/adapters/cloudflare/rowRunner.ts-201- */
packages/core/src/adapters/cloudflare/rowRunner.ts:202:export function claimRows<TRow extends Record<string, SqlStorageValue>>(

===手順3(claimCandidatesQuery JSDoc)===
packages/core/src/adapters/cloudflare/rowRunner.ts-147-
packages/core/src/adapters/cloudflare/rowRunner.ts-148-/**
packages/core/src/adapters/cloudflare/rowRunner.ts-149- * The candidate `SELECT` {@link claimRows} issues, as text.
packages/core/src/adapters/cloudflare/rowRunner.ts-150- *
packages/core/src/adapters/cloudflare/rowRunner.ts-151- * **Exported so the plan assertion measures the statement this module
packages/core/src/adapters/cloudflare/rowRunner.ts-152- * actually issues.** A copy in the test would go on being measured after
packages/core/src/adapters/cloudflare/rowRunner.ts-153- * the body moved on, reporting the plan of a statement nobody runs — which
packages/core/src/adapters/cloudflare/rowRunner.ts-154- * is the failure the assertion exists to rule out. That there is a single
packages/core/src/adapters/cloudflare/rowRunner.ts-155- * call site is not a reason to make it internal again.
packages/core/src/adapters/cloudflare/rowRunner.ts-156- */
packages/core/src/adapters/cloudflare/rowRunner.ts:157:export function claimCandidatesQuery(descriptor: RowTableDescriptor): string {
```

---

## 確認項目 10: 既存の claim 系テストが緑のまま通る（返す行・順序・CAS が不変）

**期待結果（testing.md より転記）:**
- 手順1: 3ファイルとも `Test Files 1 passed (1)`、failed 0
- 手順2: `TC-outboxDelivery-004` / `TC-outboxDelivery-011` が存在し緑

**実行したコマンド:**
```
pnpm test:integration:cf packages/core/src/adapters/cloudflare/__tests__/outboxRelay.integration.test.ts
pnpm test:integration:cf packages/core/src/adapters/cloudflare/__tests__/jobRunner.integration.test.ts
pnpm test:integration:cf packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts
git grep -n "TC-outboxDelivery-004\|TC-outboxDelivery-011" -- packages/core/src/adapters/cloudflare/__tests__/outboxRelay.integration.test.ts
```

**観測した出力:**
```
===outboxRelay===
 Test Files  1 passed (1)
      Tests  13 passed (13)
EXIT:0

===jobRunner===
 Test Files  1 passed (1)
      Tests  15 passed (15)
EXIT:0

===schema===
 Test Files  1 passed (1)
      Tests  7 passed (7)
EXIT:0

===grep(TC-outboxDelivery)===
packages/core/src/adapters/cloudflare/__tests__/outboxRelay.integration.test.ts:135:  it("claims in `next_run_at` order and marks the rows publishing (TC-outboxDelivery-004)", async () => {
packages/core/src/adapters/cloudflare/__tests__/outboxRelay.integration.test.ts:162:  it("prefers a lease-expired row with an earlier due time over a pending one (TC-outboxDelivery-004)", async () => {
packages/core/src/adapters/cloudflare/__tests__/outboxRelay.integration.test.ts:212:  it("leaves a row whose backoff has not elapsed alone (TC-outboxDelivery-011)", async () => {
packages/core/src/adapters/cloudflare/__tests__/outboxRelay.integration.test.ts:297:  it("backs one failing row off without touching the others (TC-outboxDelivery-011 / TC-outboxDelivery-012)", async () => {
```

---

## 確認項目 11: 静的ゲートと全テストが通る

**期待結果（testing.md より転記）:**
- 手順1・2: すべて exit 0
- 手順3: unit / integration とも failed 0。unit 39 files/1020 tests、integration 17 files/232 tests

**実行したコマンド:**
```
pnpm typecheck && pnpm lint:fix && pnpm format
pnpm lint
pnpm format:check
pnpm test
```

**観測した出力:**
```
===typecheck===
$ tsgo && pnpm -r typecheck
Scope: 3 of 4 workspace projects
infra/cloudflare/pulumi typecheck$ tsc --noEmit
packages/core typecheck$ tsgo
packages/core typecheck: Done
infra/cloudflare/pulumi typecheck: Done
apps/web typecheck$ tsgo && tsgo -p tsconfig.state.json
apps/web typecheck: Done
EXIT_TYPECHECK:0

===lint:fix===
$ biome check --write
Checked 222 files in 186ms. No fixes applied.
EXIT_LINTFIX:0

===format===
$ biome format --write
Formatted 221 files in 41ms. No fixes applied.
EXIT_FORMAT:0

===lint===
$ biome lint
Checked 202 files in 82ms. No fixes applied.
EXIT_LINT:0

===format:check===
$ biome format
Checked 221 files in 35ms. No fixes applied.
EXIT_FORMATCHECK:0

===git status --porcelain (lint:fix/format後)===
（出力なし）

===pnpm test===
$ pnpm test:unit && pnpm test:integration
$ vitest run

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog

 Test Files  39 passed (39)
      Tests  1020 passed (1020)
   Start at  06:24:13
   Duration  1.58s (transform 1.45s, setup 0ms, import 3.29s, tests 1.26s, environment 3ms)

$ pnpm test:integration:cf
$ vitest run --config vitest.config.integration.ts

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog

 Test Files  17 passed (17)
      Tests  232 passed (232)
   Start at  06:24:16
   Duration  3.71s (transform 2.70s, setup 153ms, import 7.39s, tests 4.66s, environment 3ms)

EXIT_TEST:0
```

---

## エッジケース 1: バインド数の不一致で落ちていないこと（赤の理由の取り違え）

**期待結果（testing.md より転記）:**
- 手順2: `0`
- 手順3: 1件以上（バインド数エラー時に本体を疑う旨のコメント）

**実行したコマンド:**
```
pnpm test:integration:cf packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts 2>&1 | grep -c "Wrong number of parameter bindings"
git grep -n "Wrong number of parameter bindings" -- packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts
```

**観測した出力:**
```
===手順2===
0

===手順3===
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:36:// with `Wrong number of parameter bindings for SQL query.`, suspect the

（前後文脈、-B6/-A2）
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts-30-// Asserting "no `SCAN`" does not stand in for the index-name assertion
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts-31-// below: the fallback to `*_completed_idx` is itself a `SEARCH`, so the
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts-32-// absence of `SCAN` holds for the very plan this exists to reject. The
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts-33-// `SCAN` check is kept below as a secondary condition only.
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts-34-//
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts-35-// **The bind count here follows whatever the body emits.** If this fails
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:36:// with `Wrong number of parameter bindings for SQL query.`, suspect the
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts-37-// body first — a leased status turned back into a bind parameter puts a
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts-38-// third `?` into the statement, and that error, not a mismatched index
```

---

## エッジケース 2: 検知力の実地確認 — リテラルをバインドへ戻すと赤になる

**手順:** 本項目は一時的にコードを書き換える。実行前にバックアップを取り、確認後に復元した（手順どおり）。

**期待結果（testing.md より転記）:**
- 手順3: 2ケースとも赤。理由は `Wrong number of parameter bindings for SQL query.`。落ちる位置は `:74` の `.exec<{ detail: string }>(` — アサーション行（`:84`）に到達していない
- 手順4: 2ケースとも赤で、理由が `AssertionError: expected ... to contain 'jobs_runnable_idx'` へ変わり、落ちる位置が `:84` の `expect(plan).toContain(index)` へ移る
- 手順5: `git status --porcelain packages/` が空で、2ケースとも緑に戻る

**実行したコマンド:**
```
cp packages/core/src/adapters/cloudflare/rowRunner.ts /tmp/rowRunner.ts.bak
cp packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts /tmp/rowRunner.integration.test.ts.bak
# (Edit) claimCandidatesQuery の '${descriptor.leasedStatus}' を ? へ戻し、claimRows の exec に descriptor.leasedStatus のバインドを先頭に追加
pnpm test:integration:cf packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts
# (Edit) テスト側のダミー値を 0, 1 → 0, 0, 1 の3つへ
pnpm test:integration:cf packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts
cp /tmp/rowRunner.ts.bak packages/core/src/adapters/cloudflare/rowRunner.ts
cp /tmp/rowRunner.integration.test.ts.bak packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts
git status --porcelain packages/
pnpm test:integration:cf packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts
```

**観測した出力:**
```
===手順3(2つのバインドのまま、本体だけ改変)===
 ❯ |durable-objects| packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts (2 tests | 2 failed) 18ms
     × resolves 'jobs''s claim from 'jobs_runnable_idx' 14ms
     × resolves 'outbox_events''s claim from 'outbox_runnable_idx' 4ms

Error: Wrong number of parameter bindings for SQL query.
 ❯ packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:74:12
     72|         // planner, so only their shape matters.
     73|         const details = state.storage.sql
     74|           .exec<{ detail: string }>(
       |            ^
     75|             `EXPLAIN QUERY PLAN ${claimCandidatesQuery(descriptor)}`,
     76|             0,

 Test Files  1 failed (1)
      Tests  2 failed (2)
EXIT:1

===手順4(テスト側ダミー値を3つへ揃えた後)===
 ❯ |durable-objects| packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts (2 tests | 2 failed) 20ms
     × resolves 'jobs''s claim from 'jobs_runnable_idx' 15ms
     × resolves 'outbox_events''s claim from 'outbox_runnable_idx' 4ms

FAIL  |durable-objects| ... > resolves 'jobs''s claim from 'jobs_runnable_idx'
AssertionError: expected 'SEARCH jobs USING INDEX jobs_complete…' to contain 'jobs_runnable_idx'

- Expected
+ Received

- jobs_runnable_idx
+ SEARCH jobs USING INDEX jobs_completed_idx (status=?)
+ USE TEMP B-TREE FOR ORDER BY

 ❯ packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:84:22
     82|         const plan = details.join("\n");
     83|
     84|         expect(plan).toContain(index);
       |                      ^
     85|         expect(plan).not.toContain("SCAN");

FAIL  |durable-objects| ... > resolves 'outbox_events''s claim from 'outbox_runnable_idx'
AssertionError: expected 'SEARCH outbox_events USING INDEX outb…' to contain 'outbox_runnable_idx'

- Expected
+ Received

- outbox_runnable_idx
+ SEARCH outbox_events USING INDEX outbox_completed_idx (status=?)
+ USE TEMP B-TREE FOR ORDER BY

 ❯ packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:84:22

 Test Files  1 failed (1)
      Tests  2 failed (2)
EXIT:1

===手順5(復元後)===
git status --porcelain packages/
（出力なし）
EXIT_STATUS:0

 Test Files  1 passed (1)
      Tests  2 passed (2)
EXIT:0
```

---

## エッジケース 3: 一時ファイル・DDL・ローカル state の副作用が残っていないこと

**期待結果（testing.md より転記）:**
- 手順1: `.thread/84/` 配下だけが現れ、`packages/` 配下が1行も現れない
- 手順2: 差分がJSDocのみ、DDLは1文字も変わっていない
- 手順3: 調査用の `console.log` が残っていない

**実行したコマンド:**
```
git status --porcelain
git diff $(git merge-base main HEAD) -- packages/core/src/adapters/cloudflare/schema/plan.ts
git grep -n "console.log" -- packages/core/src/adapters/cloudflare
```

**観測した出力:**
```
===手順1===
（出力なし。.thread/84/ 配下も含め何も表示されない — 手順書は「.thread/84/ 配下だけが現れる」ことを期待しているが、実際は git status --porcelain 自体が完全に空だった。packages/ 配下は含め一切現れていない）

===手順2===
diff --git a/packages/core/src/adapters/cloudflare/schema/plan.ts b/packages/core/src/adapters/cloudflare/schema/plan.ts
index 04e4903..69731f6 100644
--- a/packages/core/src/adapters/cloudflare/schema/plan.ts
+++ b/packages/core/src/adapters/cloudflare/schema/plan.ts
@@ -89,15 +89,34 @@ export type MigrationPlan<
  * `*_completed_idx` instead. The runnable minima solve the mirror-image
  * problem from the query side, in `alarmSchedule.ts`. That each index
  * exists under the name declared here is pinned by
- * `schema.integration.test.ts`, which compares the whole list of names;
- * which index each of the Alarm's four statements ends up on is asserted
- * in `alarmSchedule.integration.test.ts`, the only place a change that
- * leaves the names and the count alone — a reworked column list, or a
- * widened partial predicate — can be caught, because such a change costs
- * the plan, not the answer. Limit — narrowing a partial predicate is not
- * caught: the statement spells `AND status = 'pending'` out, so the
- * narrowed predicate stays syntactically satisfied and the index goes on
- * being chosen.
+ * `schema.integration.test.ts`, which compares the whole list of names. A
+ * change that leaves the names and the count alone — a column list
+ * reworked to `(next_run_at, status)` or `(lease_until, status)`, or a
+ * partial predicate widened by a further status — costs the plan and not
+ * the answer, so only an `EXPLAIN QUERY PLAN` assertion catches it. There
+ * are **two**, covering different statements: `alarmSchedule.integration.test.ts`
+ * for the Alarm's four re-arm minima, and `rowRunner.integration.test.ts`
+ * for the claim `SELECT`.
+ *
+ * Measured on the DO pool, identically for both tables:
+ *
+ *  - `*_runnable_idx` narrowed to `status = 'pending'` — the re-arm's
+ *    runnable statement spells that same term out, so it stays
+ *    syntactically satisfied and **the re-arm assertion does not catch
+ *    it**. The claim spells `status IN ('pending','<leasedStatus>')`,
+ *    which no longer is, so it falls to `*_completed_idx` and
+ *    `rowRunner.integration.test.ts` turns red.
+ *  - The same predicate narrowed to `status IN ('pending')` — SQLite does
+ *    not derive the one-element `IN` from the equality either, so the
+ *    re-arm statement falls too and **both** assertions turn red.
+ *  - `*_lease_idx` narrowed by an added term (`AND lease_until IS NOT NULL`)
+ *    — the leased statements spell the predicate's only term, so they
+ *    stop satisfying it and `alarmSchedule.integration.test.ts` turns red
+ *    on its own. The claim never reads this index.
+ *
+ * Limits — both assertions measure an empty DO with no `sqlite_stat1`, so
+ * the plan under gathered statistics is unmeasured, and the plan is
+ * SQLite's, hence version-dependent.
  */
 export function applyAsyncWorkTables(sql: SqlStorage): void {
   sql.exec(`CREATE TABLE IF NOT EXISTS jobs (
（差分は JSDoc コメントのみで、`CREATE TABLE` / `CREATE INDEX` の行は変更されていない）

===手順3===
EXIT:1
（0件）
```

---

## エッジケース 4: 測定条件の限界がテストと runbook の両方に書かれていること

**期待結果（testing.md より転記）:**
- 手順1・2: 両方に (i) SQLiteのバージョン依存、(ii) 空のDO・`sqlite_stat1`無しで測っている旨が書かれている
- 手順3: `initialiseBucket(nextBucket())` で空のDOを用意している

**実行したコマンド:**
```
git grep -n "sqlite_stat1\|ANALYZE\|version" -- packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts
git grep -n "sqlite_stat1\|ANALYZE" -- docs/runtime_cloudflare.md
git grep -n "initialiseBucket\|nextBucket" -- packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts
```

**観測した出力:**
```
===手順1(テスト側)===
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:45://  1. It is measured on an empty DO with no `sqlite_stat1`, which is why
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:47://     statistics is not measured; adding `ANALYZE` anywhere would break
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:49://  2. The plan is SQLite's, so it depends on the version workerd bundles.

===手順2(runbook側)===
docs/runtime_cloudflare.md:463:**Limits** — both assertions run against an empty DO with **no `sqlite_stat1`**, so the plan under gathered statistics is unmeasured, and the plan is SQLite's, hence dependent on the version workerd bundles.
docs/runtime_cloudflare.md:927:**Two limits on that.** The plan is SQLite's, so the choice can change if the version workerd bundles does — the same assertion is what would report it. And the assertion measures an **empty DO with no `sqlite_stat1`**, so the plan under gathered statistics is not measured; nothing in this repository runs `ANALYZE`, which is what keeps the measured plan the one that runs.

===手順3===
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:9:import { initialiseBucket, nextBucket } from "./helpers";
packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:67:      const stub = await initialiseBucket(nextBucket());
```

---

## 既存機能への影響確認

**期待結果（testing.md より転記）:**
- claim 系（jobRunner / outboxRelay）: 確認項目10 の3ファイルが緑
- Alarm 再武装（alarmSchedule）: `pnpm test:integration:cf .../alarmSchedule.integration.test.ts` が緑（着手前 `Test Files 1 passed (1) / Tests 12 passed (12)`）
- 索引の存在と名前（schema.integration.test.ts）: 緑（確認項目10の手順1に含む）
- DO の初期化・マイグレーション: `pnpm test`（確認項目11）で全体 failed 0
- UI: 変化なし（ブラウザ確認不要）

**実行したコマンド:**
```
pnpm test:integration:cf packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts
```
（jobRunner / outboxRelay / schema.integration.test.ts は確認項目10で実行済み、DO初期化・マイグレーションは確認項目11の `pnpm test` で実行済みのため再掲しない）

**観測した出力:**
```
$ vitest run --config vitest.config.integration.ts packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog

 Test Files  1 passed (1)
      Tests  12 passed (12)
   Start at  06:25:14
   Duration  794ms (transform 131ms, setup 0ms, import 266ms, tests 69ms, environment 0ms)

EXIT:0
```

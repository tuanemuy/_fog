# レビュー5周目 — Adapter / Infrastructure 観点（PR #86 / Issue #84）

## Adapter / Infrastructure

### Blockers

- **[B-001] EQP の補助条件が「due の上限が索引制約から落ちたこと」を検知しない — 12.5 が新しく書いた保証を、名指しされたアサーションが支えていない**
  - **場所:** `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:92-101`（`searchLines.join("\n")` に対する `toContain("next_run_at")`）。影響する断定は `docs/runtime_cloudflare.md` 12.5（「**Scanning is proportional to "runnable ∧ due"**」「the planner seeks that index with `next_run_at` as an index constraint rather than a residual filter」「asserts both the index name and that `next_run_at` is an index constraint」）、`.thread/84/steps.md` 設計 #4 の表（「補助 | `next_run_at` が索引制約から残余述語へ落ちたこと」）、`.thread/84/adr.md` ADR-003。
  - **問題:** 発行文には `next_run_at` の項が**2つ**ある。`next_run_at IS NOT NULL`（下限 `next_run_at>?` になる。冗長項）と `next_run_at <= ?`（上限 `next_run_at<?` になる。**due そのもの**）である。アサーションは `SEARCH` 行に `next_run_at` が**含まれるか**しか見ないので、**due の上限だけが索引制約から落ちても下限が残っていれば緑のまま通る。** つまり「走査が実行可能集合 ∧ due に比例する」という本 Issue の中心的な性質は、このアサーションでは守られていない（守られているのは「実行可能集合 ∧ `next_run_at IS NOT NULL`」までである）。
  - **実測（DO プール / clean tree で確認。probe は削除済み、`git status` clean）:**

    ```
    ### control jobs (body)        :: SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY
    ### control outbox (body)      :: SEARCH outbox_events USING INDEX outbox_runnable_idx (status=? AND next_run_at>? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY
    ### jobs / drop IS NOT NULL    :: SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY
    ### outbox / drop IS NOT NULL  :: SEARCH outbox_events USING INDEX outbox_runnable_idx (status=? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY
    ### jobs / due demoted         :: SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>?) | USE TEMP B-TREE FOR ORDER BY
    ### outbox / due demoted       :: SEARCH outbox_events USING INDEX outbox_runnable_idx (status=? AND next_run_at>?) | USE TEMP B-TREE FOR ORDER BY
    ```

    「due demoted」は `next_run_at <= ?` を `attempt <= ?` へ差し替えた形（＝ due の絞り込みが索引制約から消え、走査が実行可能集合ぶんに戻る形）。この状態で本体を書き換えて実テストを走らせると **`Test Files 1 passed (1) / Tests 2 passed (2)`** であり、**2ケースとも緑のまま通る**（実行後に `git checkout` で復元済み）。
  - **理由:** `CLAUDE.md`「Any guarantee written in `CLAUDE.md` or `docs/` needs either a test or a type that fails when it breaks, or its limit stated alongside it in its own sentence.」に対して、12.5 は保証を書いたうえで `rowRunner.integration.test.ts` を**その保証が破れたときに赤になるもの**として名指ししている。実際には破れても赤にならず、7.2 / 12.5 / テストコメント / `schema/plan.ts` の Limits 3点（索引名が変わらない変更・空 DO・SQLite バージョン）にもこの限界は書かれていない。現実の綴りとしては「`IS NOT NULL` の冗長性を整理するつもりで due 側を式へ包む」「due の絞り込みを JS 側の `filter` へ移す」が該当し、どちらも **#84 の病理をそのまま復活させながら全テストが緑**になる。
  - **提案:** 部分一致の対象語を `next_run_at` から **`next_run_at<`** へ狭める（`expect(searchLines.join("\n")).toContain("next_run_at<")`）。上の実測どおり、control と「`IS NOT NULL` を落とした形」の両方で成立し（SQLite は `<` も `<=` も `next_run_at<?` と綴る）、「due demoted」でだけ落ちる。ADR-003 が完全一致を退けた理由（無害な `IS NOT NULL` 削除で落ちない）は保たれる。あわせて 7.2 の該当セル（「the claim `SELECT` drops its redundant `next_run_at IS NOT NULL` → green — deliberate: … matches `next_run_at` as a substring」）の説明文を新しい綴りへ合わせ、実測出力を `.thread/84/progress.md` へ追記する。狭めない判断を採るなら、**その限界を 12.5 の Limits と 7.2 の Limits とテストの Limits に1文で明記する**（どちらでも `CLAUDE.md` の要求は満たせるが、現状はどちらでもない）。

### Warnings

- なし

### 確認したこと（実行したコマンド）

- `pnpm test:integration:cf packages/core/src/adapters/cloudflare/__tests__/` → `Test Files 8 passed (8) / Tests 108 passed (108)`（AC-10 の回帰は緑）
- `pnpm typecheck` → 全パッケージ Done、`pnpm lint` → `Checked 202 files. No fixes applied.`（AC-11 の静的ゲート）
- `git status --porcelain spec/` → 空（AC-7）
- 検知力の実測2件（いずれも実行後に復元。作業ツリーは clean）
  - `jobs_runnable_idx` を `(status, attempt)` へ組み替え → `jobs` ケースが赤（`jobs_completed_idx` が返る）。索引名 primary が効いている
  - due の上限を索引制約から外す → **2ケースとも緑**（B-001）

### 個別の検証結果

- **SQL リテラル補間の安全性:** 問題なし。`RowTableDescriptor.leasedStatus` は `"running" | "publishing"` のリテラル union のままで（`rowRunner.ts:42`）、実体は `JOBS_TABLE` / `OUTBOX_TABLE` の2定数のみ、`claimRows` の呼び出し元は `jobRunner.ts:146` / `outboxRelay.ts:88` の2箇所でどちらも定数を直接渡す。外部入力が到達する経路は無く、引用符を含む値は型が拒む。`RowTableDescriptor` の JSDoc が status リテラルまで射程を広げ、union を `string` へ広げると根拠が同時に壊れる依存も書かれている（AC-12 充足）。
- **claim の契約の不変性:** 充足。`claimCandidatesQuery` の述語・`ORDER BY`・`LIMIT` は着手前と同一で、変わったのは `?` が `'running'` / `'publishing'` になった1語のみ。`exec` のバインドは `now` / `limit` の2つ。行ごとの CAS（`status = ?` バインド、第2選言の leased status）は 1 文字も変わっていない。回帰は上記 108 件緑で裏取り済み。
- **DDL の不変性:** 充足。`schema/plan.ts` の差分は `applyAsyncWorkTables` の JSDoc のみで、`CREATE TABLE` / `CREATE INDEX` の文字列は6本とも未変更（差分本文で確認、および実測プランが `(status, next_run_at)` / 部分述語を反映していることで裏取り）。
- **本体の発行文そのものを測っているか:** 充足。テストは `claimCandidatesQuery(descriptor)` を import して `EXPLAIN QUERY PLAN` を前置するだけで、SQL の写しを持たない。primary（索引名）は実測で検知力あり、secondary（`SCAN` 不在）が単独では何も守らないことも位置づけとして明示されている。残る穴は B-001 の補助条件だけである。
- **docs / JSDoc の断定と実測の一致:** B-001 を除き一致。runbook 7.2 の11行の表は `.thread/84/progress.md` の実測記録（ステップ5 / 3周目追記 / 4周目追記 / 2周目実測）と1対1に対応し、「両方緑の3行」の数え上げも正しい。`alarmSchedule.ts:34-40` の「唯一」の断定は射程が「冗長な `IN` 項を落とした場合」に限定されており、実測（その綴りでは claim 側は緑）と整合するので据え置きで正しい。
- **層の責務 / エラーハンドリング:** 逸脱なし。変更はアダプター層に閉じ、`try / catch` も新しい throw も増えていない。スコープ外の変更（索引の再定義・`INDEXED BY`・CAS のリテラル化・運用値の変更）は紛れていない。
- **コメント方針:** 新規コメントはいずれも WHY（リテラルが load-bearing である理由、export の理由、バインド数エラーの読み方、実測された検知力の分担）で、経緯・弁明の記述は無い。`schema/plan.ts` へのマトリクス再掲は triage 済み（`wont-fix`）なので触れない。

### カバレッジ

- 確認: `packages/core/src/adapters/cloudflare/rowRunner.ts`, `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`, `packages/core/src/adapters/cloudflare/schema/plan.ts`, `docs/runtime_cloudflare.md`（差分3箇所: `:362` 付近 / 7.2 / 12.5 / 章14）, `.thread/84/plan.md`, `.thread/84/adr.md`, `.thread/84/steps.md`, `.thread/84/progress.md`
- 参照（差分外・判断のため）: `packages/core/src/adapters/cloudflare/alarmSchedule.ts`, `packages/core/src/adapters/cloudflare/__tests__/helpers.ts`, `packages/core/src/adapters/cloudflare/schema/identityDirectory.ts`, `packages/core/src/adapters/cloudflare/jobRunner.ts`, `packages/core/src/adapters/cloudflare/outboxRelay.ts`, `vitest.config.integration.ts`, `vitest.config.do.ts`, `spec/database/index.md`
- スキップ: `.thread/84/review/*`（レビューの中間成果物。Phase 7 で削除される）
- 部分確認: `.thread/84/testing.md` — 確認環境とコマンドの実在性・確認項目1〜6 まで読み、残りは docs 観点の持ち分として深追いしていない

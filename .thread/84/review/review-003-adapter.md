# レビュー 003 — Adapter / Infrastructure 観点

3周目。前2回の指摘・結論は前提にせず、差分本文と実コードから独立に検証した。**実測はすべて DO プール（workerd 同梱 SQLite）上で行い、終了後にツリーをクリーンへ戻した**（`git status --porcelain` が空、`schema/plan.ts` の DDL 4行が元の文字列であることを確認済み。一時ファイルは作っていない）。

## 実測したこと

1. **ベースライン:** `pnpm test:integration:cf .../rowRunner.integration.test.ts` → `Tests 2 passed (2)`。`rowRunner` + `alarmSchedule` を同時に走らせて `14 passed (14)`。
2. **AC-10 の回帰を独立に再実行:** `jobRunner` / `outboxRelay` / `schema` の3ファイルで `Tests 35 passed (35)`（= 15 + 13 + 7。`progress.md` の記録と一致）。
3. **検知力（形骸化していないこと）:** `schema/plan.ts` の DDL で `jobs_runnable_idx` / `outbox_runnable_idx` の部分述語を `WHERE status = 'pending'` へ狭めた状態で、`rowRunner.integration.test.ts` は **2ケースとも赤**、`alarmSchedule.integration.test.ts` は `12 passed`（緑）。**3箇所に書かれた狭め方マトリクスの1行目（唯一「再武装側が検知しない」と断定している行）は両表について記載どおり**であり、claim アサーションは本物の検知力を持つ。
4. **`*_lease_idx` を変えた場合（下の B-001 の根拠）:**
   - 列構成を `(lease_until, status)` へ組み替え（名前・本数は不変）→ `alarmSchedule` は leased 2ケースが赤（`SEARCH … USING INDEX *_completed_idx (status=?)`）、**`rowRunner` は `2 passed`（緑）**
   - 部分述語を広げる（`WHERE status IN ('running','done')` / `IN ('publishing','published')`）→ 同じく `alarmSchedule` が leased 2ケース赤、**`rowRunner` は `2 passed`（緑）**
5. **`USE TEMP B-TREE` 行が列名を出すか（下の W-001 の根拠）:** 本 PR 自身の記録（`progress.md` の生出力）でも、ローカル `sqlite3 3.51.0` の `EXPLAIN QUERY PLAN` でも、この行は `USE TEMP B-TREE FOR ORDER BY` であり**列名を含まない**。
6. **DDL:** `schema/plan.ts` の差分は JSDoc の1ハンクのみ。`CREATE TABLE` 2本・`CREATE INDEX` 6本は**1文字も動いていない**（差分本文と実ファイルの両方で確認）。
7. **claim の契約:** 行の集合（`status IN ('pending', <leased>) AND next_run_at IS NOT NULL AND next_run_at <= ?`）・順序（`next_run_at ASC`）・件数上限（`LIMIT ?`）・行ごとの CAS（第2選言つき、`status = ?` はバインド据え置き）はいずれも文字列として不変で、変わったのはバインド1つがリテラルへ移った点だけ。バインドの並び（`now` / `limit`）も `?` の出現順と一致する。
8. **補間値の閉じ:** `RowTableDescriptor` を構築する箇所はリポジトリ全体で `JOBS_TABLE` / `OUTBOX_TABLE` の2定数だけ（`grep -rn "RowTableDescriptor\|JOBS_TABLE\|OUTBOX_TABLE" packages apps infra --include=*.ts`）。呼び出し元は `jobRunner.ts:146` / `outboxRelay.ts:88` の2箇所で、どちらも定数を直接渡す。**外部入力が `leasedStatus` へ到達する経路は存在せず、`"running" | "publishing"` のリテラル union が型で閉じている。** 実行時検査を置かない判断は `CLAUDE.md`「型で不可能にしてから実行時検査へ」に沿う。
9. **JSDoc の断定の裏取り:** 「The CAS below … seeks by primary key」は DDL の `operation_key TEXT PRIMARY KEY` / `id TEXT PRIMARY KEY` と一致。「`completedStatus` and `failedStatus` are passed as bind parameters everywhere they are used」も、両者の使用箇所（`finalizeRow:339-348` / `pruneCompleted:375-385`）がすべてバインドであることと一致（他ファイルに使用は無い）。
10. **層の責務・エラーハンドリング:** `claimCandidatesQuery` は例外を投げない純関数でアダプター層に閉じる。ポート契約・エラー契約への影響なし。スコープ外の変更（`spec/`、運用値、索引定義、CAS のリテラル化）は1件も混入していない。

## Adapter / Infrastructure

#### Blockers

- **[B-001]** runbook `:439` の末尾の一文「**Measured on the DO pool, each of those two changes turns both assertions red.**」が、実測では偽である
  - 場所: `docs/runtime_cloudflare.md:439`（7.2）
  - 理由: 「those two changes」は同じ文の前段が挙げた **a reworked column list / a widened partial predicate** を指し、**索引を限定していない**。7.2 が扱う索引は `*_runnable_idx` と `*_lease_idx` の両方であり、直後の `:441` と `:443-449` の表は他の変更種別についてわざわざ索引ごとに書き分けているので、この一文だけが「索引を問わず両方が赤」と読める。実測（上記4）では、**`*_lease_idx` に対して同じ2種の変更を加えると再武装アサーションだけが赤になり、claim アサーションは緑のまま通る** — 列構成の組み替えでも部分述語の拡大でも同じ結果で、`jobs` / `outbox_events` で一致した。これは `:449` の表自身が書いている「the claim never reads this index」および `schema/plan.ts:116` の同じ一文と正面から食い違う。
  - あわせて: `.thread/84/progress.md` に**この一文を支える実測が無い**。記録されているのは claim 側の RED だけ（「列構成の組み替え・部分述語を広げる変更」節は claim の3行しか持たない）で、「再武装側も赤になる」ことも「索引を問わない」ことも測られていない。ADR-003 が明文化した規律（**書く文言は書く前に実測し、出力を progress.md に残す**）と AC-9 の判定方法（progress.md の節と文言の一致で判定する）に対して、**同じ様式の未実測の断定を1つ新設した**形になる。害は具体的で、`*_lease_idx` を触った人が「claim アサーションも赤になるはずだ」と読み、緑を見て変更が無害だと結論する。
  - 提案: 索引を限定して事実に揃える。例 — 「Measured on the DO pool, either change **to `*_runnable_idx`** turns both assertions red; the same change to `*_lease_idx` turns only the re-arm assertion red, since the claim never reads that index.」 文言を変えたら、規律どおり実測を `.thread/84/progress.md` へ残すこと（本レビューの実測4がそのまま使える）。

#### Warnings

- **[W-001]** 新設テストのコメントが、`EXPLAIN QUERY PLAN` の出力について実測と食い違う例を挙げている
  - 場所: `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:95-100`（"… because the column name also shows up on lines that say nothing about that seek — **a temp B-tree for the `ORDER BY`**, an automatic index, another `SEARCH` —"）
  - 理由: `USE TEMP B-TREE FOR ORDER BY` の行は列名を含まない。本 PR 自身が `progress.md` に残した生出力（`… | USE TEMP B-TREE FOR ORDER BY`）でもそうであり、ローカル `sqlite3 3.51.0` でも同じ（実測5）。残る2例（自動索引の行、別の `SEARCH` 行）は成り立つので、**この1例だけが未実測で、しかも唯一このプランに実在する行を名指ししている** — 読み手はまず現在のプランと突き合わせるので、そこで食い違う。アサーション自体は `SEARCH` かつ期待索引名を含む行に限定されていて緩む方向の欠陥は無く、影響はコメントの正確さに閉じる。
  - 提案: その1例を落とす（「an automatic index, another `SEARCH`」だけで理由は十分に立つ）。残すなら実測形にする。
- **[W-002]** runbook の行番号参照が、指している当の実装を含んでいない
  - 場所: `docs/runtime_cloudflare.md:441` 末尾の `(rowRunner.integration.test.ts:88-96)`
  - 理由: そこで説明しているのは「`next_run_at` を完全な制約リストではなく部分一致で見ている」ことだが、その `filter` と `expect` は `:101-104` にあり、理由を述べたコメントは `:92-100` である。`:88-96` が実際に含むのは空行・索引名と `SCAN` の2アサーション・理由コメントの前半だけで、**参照先の本体（部分一致そのもの）が範囲外**にある。
  - 提案: `:92-104` へ直す（あるいは行番号を落として `rowRunner.integration.test.ts` の該当コメントを指す形にする）。

#### 所見（指摘ではない）

- リテラル埋め込みという不自然な形に対する再発防止の設計（本体の文を `claimCandidatesQuery` として export し、テストが写しを持たない／バインド数エラーが1段目の赤になることを describe 冒頭で予告する）は、実測3の赤の出方と整合しており、意図どおり機能している。`SCAN` 不在が secondary、索引名一致が primary という位置づけも実測で裏取りできた（狭めた状態で赤になるのは索引名の条件だけ）。
- 実測マトリクスが3箇所に複製されている件、および `schema.integration.test.ts:51-58` の案内の追随は `triage-keys.md` で wont-fix 済みのため、再指摘しない。
- 追加されたコメントは B-001 / W-001 を除きすべて WHY / WHY-NOT であり、指摘への弁明や修正の経緯を残した記述はコード側に無い（`CLAUDE.md`「Default to no comments」の例外に当たる範囲に収まっている）。

#### カバレッジ

- 確認: `packages/core/src/adapters/cloudflare/rowRunner.ts`, `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts`, `packages/core/src/adapters/cloudflare/schema/plan.ts`, `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`, `docs/runtime_cloudflare.md`, `.thread/84/plan.md`, `.thread/84/adr.md`, `.thread/84/steps.md`, `.thread/84/progress.md`, `.thread/84/testing.md`
- 参照（差分外／判断材料）: `packages/core/src/adapters/cloudflare/jobRunner.ts`, `.../outboxRelay.ts`, `.../alarmSchedule.ts`, `.../schema/identityDirectory.ts`, `.../__tests__/helpers.ts`, `.../__tests__/schema.integration.test.ts`, `vitest.config.do.ts`, `vitest.config.integration.ts`
- スキップ: `.thread/84/review/*` — レビューの中間成果物。Phase 7 で削除されるため（タスク指示による明示的な除外）

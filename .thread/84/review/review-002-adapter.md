# レビュー 002 — Adapter / Infrastructure 観点

2周目。前回の指摘を前提にせず、差分本文と実コードから独立に検証した。**すべての実測は DO プール（workerd 同梱 SQLite）上で行い、終了時にツリーをクリーンへ戻した**（`git status --porcelain` が空であることを確認済み）。

## 実測したこと

1. **現状の緑:** `pnpm test:integration:cf .../rowRunner.integration.test.ts` → `Tests 2 passed (2)`。`packages/core/src/adapters/cloudflare` 全体で `12 files / 149 tests passed`（AC-10 の回帰はここに含まれる）。`pnpm lint` は 202 files でクリーン。
2. **再発（リテラル → バインドへ差し戻し）の検知力:**
   - 本体だけ戻す → 2ケースとも `Error: Wrong number of parameter bindings for SQL query.`（describe 冒頭コメントが予告している1段目の赤。**コメントの記述どおり**）
   - テスト側のダミー値も3つへ揃える → 2ケースとも `AssertionError: expected 'SEARCH jobs USING INDEX jobs_complete…' to contain 'jobs_runnable_idx'` / `outbox_completed_idx` 同型。**アサーションは形骸化していない。**
3. **狭め方マトリクスの1行目（唯一「再武装側が検知しない」と断定している行）の追試:** `schema/plan.ts` の DDL で `jobs_runnable_idx` の部分述語を `WHERE status = 'pending'` へ狭めた状態で、`alarmSchedule.integration.test.ts` は `12 passed`（緑＝検知せず）、`schema.integration.test.ts` は `7 passed`（緑）、`rowRunner.integration.test.ts` は `jobs` ケースが赤。**3箇所に書かれた実測形の記載どおり。**
4. **索引を削除した場合:** `DROP INDEX <*_runnable_idx>` した状態で `rowRunner.integration.test.ts` は**2ケースとも赤**（`*_completed_idx` へ落ちる）。→ B-001 の根拠。
5. **測る対象が本体の文そのものであること（AC-4）:** テストは `claimCandidatesQuery(descriptor)` を呼んでおり写しを持たない。バインド数も本体（2）と一致する。
6. **DDL:** `schema/plan.ts` の差分は JSDoc の1ハンクのみ。`CREATE TABLE` / `CREATE INDEX` は1文字も動いていない。
7. **claim の契約:** 行の集合（`status IN ('pending', <leased>) AND next_run_at IS NOT NULL AND next_run_at <= ?`）、順序（`next_run_at ASC`）、件数上限（`LIMIT ?`）、行ごとの CAS（第2選言つき、`status = ?` バインド据え置き）はいずれも文字列として不変。バインドの並び（`now` / `limit`）も `?` の出現順と一致している。
8. **補間値の閉じ（Input validation）:** `RowTableDescriptor` を構築する箇所はリポジトリ全体で `JOBS_TABLE` / `OUTBOX_TABLE` の2定数のみ（`grep -rn RowTableDescriptor packages apps infra --include="*.ts"`）。呼び出し元は `jobRunner.ts:146` / `outboxRelay.ts:88` の2箇所で、どちらも定数を直接渡す。**外部入力が `leasedStatus` へ到達する経路は存在せず、`"running" | "publishing"` のリテラル union が型で閉じている。** CLAUDE.md「型で不可能にしてから実行時検査へ」に沿っており、実行時検査を足さない判断は妥当。
9. **補間される field の実際の範囲:** SQL へ**文字列補間**されるのは `table` / `keyColumn` / `leasedStatus` の3つだけ。`completedStatus`（`pruneCompleted:381` / `finalizeRow:342`）と `failedStatus`（`finalizeRow:342`）は**バインド**であり補間されない。→ W-001 の根拠。
10. **JSDoc の帰属:** `claimCandidatesQuery`（`:156`）は `claimRows` の JSDoc（`:162-200`）より**前**に置かれており、`claimRows` の宣言（`:201`）に doc ブロックが隣接している。前ラウンドの帰属ズレは解消されている。
11. **据え置いた5箇所目（`alarmSchedule.ts:34-40`）:** 射程が「冗長述語を落とした場合」に限定されており、その場合に落ちるのは再武装アサーションだけなので**修正後も真**。触っていないのが正しい。
12. **スコープ:** `git status --porcelain spec/` は空。`git grep "narrowing a partial predicate" -- packages apps docs` は 0 件（`apps/web/dist` のビルド成果物を除く）。`#84` / `issues/84` の残存も 0 件。追跡先 Issue #87 は OPEN で実在する。**スコープ外の変更は見当たらない。**

#### Blockers

- **[B-001]** 新設テストの冒頭コメントが「索引の削除・改名ではこのテストは赤にならない」と述べているが、**実測では2ケースとも赤になる**
  - 場所: `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:14-16`（"That the index exists under its declared name is pinned separately, by `schema.integration.test.ts` comparing the whole list of names, **so a deleted or renamed index turns that red rather than this.**"）
  - 理由: DO プール上で `DROP INDEX jobs_runnable_idx` / `DROP INDEX outbox_runnable_idx` した状態で本テストを走らせると、プランは `SEARCH jobs USING INDEX jobs_completed_idx (status=?)` へ落ち、**2ケースとも `AssertionError` で赤になる**（改名も同じ結果になる — 部分索引が名前ごと消えるので落ち方は削除と同一）。つまり「rather than this」は測れば偽である。1つ前の文（"the only thing that detects **its plan** leaving `*_runnable_idx` while the index names and their count stay alone"）は射程が「名前と本数を保ったまま」に限定されているので真であり、**偽なのは後付けされたこの従属節だけ**である。隣接する `alarmSchedule.integration.test.ts:109-111` は同じ趣旨を "That the indexes exist under their declared names is pinned separately again, by `schema.integration.test.ts` comparing the whole list of names." と書いて**帰属の断定を足していない** — 新設側だけが一歩踏み込んで偽になっている。
  - 影響: 本 PR は「検知するアサーションの顔ぶれ」についての無限定な断定を4箇所＋3箇所から取り除くことを AC-9 の中心に据えており、ADR-003 は「書く文言は書く前に実測する」を明文の規律にしている。**その PR が、同じ種類の未実測の帰属断定を1つ新設した**形になる。読み手は赤の原因を `schema.integration.test.ts` に求めて空振りする。CLAUDE.md「保証は破れたときに落ちるテストか型を伴う／乖離を docs に記録しない」に対しても逆向きである。
  - 提案: 従属節を落として隣接ファイルと同じ形にする（例: "That the index exists under its declared name is pinned separately, by `schema.integration.test.ts` comparing the whole list of names."）。帰属を書きたいなら実測形にする — 「削除・改名は `schema.integration.test.ts` **と本テストの両方**が落とす」。文言を変えたら、ADR-003 の規律どおり実測を `.thread/84/progress.md` へ残すこと（本レビューの実測4がそのまま使える）。

#### Warnings

- **[W-001]** `RowTableDescriptor` の安全性の断定が「これらの field のいずれかを `string` へ広げると」と**補間されない field まで含む形**で書かれており、AC-12 が唯一の伝達手段として置いた依存関係が特定できない
  - 場所: `packages/core/src/adapters/cloudflare/rowRunner.ts:31-36`（"widening **any of these fields** to `string` would let a value that never passed through this file reach a statement"）
  - 理由: 実際に SQL へ**文字列補間**されるのは `table` / `keyColumn` / `leasedStatus` の3つだけである。`completedStatus` は `finalizeRow:342` と `pruneCompleted:381` で、`failedStatus` は `finalizeRow:342` で、いずれも**バインドとして渡っている**ので、`string` へ広げても「補間が許される理由」は壊れない（`clearsOwnerTokenOnTerminal` は `boolean` なので `string` へ広げる話自体が成り立たない）。直前の文が「Table names, column names **and the leased status literal** are interpolated」と3つを正しく名指しているだけに、続く断定が `any of these fields` へ広がると**どの型変更が安全性を壊すのかが読み取れなくなる**。ADR-002 は「型を広げる変更を機械的に検知するものは無い。JSDoc の1文が唯一の伝達手段である」と限界を明記しており、その1文の精度がそのまま担保の強さになる。射程が広すぎる断定は、`completedStatus` を見て「これはバインドだ」と気づいた読み手に文全体を割り引かせる方向にも効く。
  - 提案: `any of these fields` を、直前の文が名指した3つに限定する（例: "widening **any of those three** to `string` …"）。バインドされる `completedStatus` / `failedStatus` は補間の担保とは無関係である旨を足してもよいが、限定するだけで断定は真になる。

#### 所見（指摘ではない）

- 前ラウンドの `next_run_at` 部分一致の強化（`details.filter((d) => d.includes("SEARCH") && d.includes(index))`）は、期待索引名の `SEARCH` 行に限定されており、**該当行が無ければ空文字列との `toContain` で赤になる**ので緩む方向の副作用が無い。AC-3 の要求より強い。
- リテラル埋め込みという不自然な形に対する再発防止（本体の文を export／バインド数エラーが1段目の赤になることを describe 冒頭で予告）は、実測2で意図どおりに機能していた。とくに1段目の誤読はコメントが無ければ確実に起きる。
- 層の責務・エラーハンドリング規約への影響は無い（`claimCandidatesQuery` は純関数で例外を投げず、アダプター層に閉じている）。追加コメントは B-001 / W-001 を除きすべて WHY / WHY-NOT であり、指摘への弁明や修正の経緯を残した記述はコード側に見当たらない。
- 実測マトリクスが3箇所に複製されている件は `triage-keys.md` で wont-fix 済みのため、再指摘しない。

#### カバレッジ

- 確認: `packages/core/src/adapters/cloudflare/rowRunner.ts`, `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts`, `packages/core/src/adapters/cloudflare/schema/plan.ts`, `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`, `docs/runtime_cloudflare.md`, `.thread/84/plan.md`, `.thread/84/adr.md`, `.thread/84/steps.md`, `.thread/84/progress.md`, `.thread/84/testing.md`
- 参照（差分外／判断材料）: `packages/core/src/adapters/cloudflare/alarmSchedule.ts`, `packages/core/src/adapters/cloudflare/__tests__/helpers.ts`, `packages/core/src/adapters/cloudflare/schema/{userData,identityDirectory}.ts`, `vitest.config.do.ts`, `spec/testcases/async/outboxDelivery.md`
- スキップ: `.thread/84/review/*`（レビューの中間成果物。Phase 7 で削除される）

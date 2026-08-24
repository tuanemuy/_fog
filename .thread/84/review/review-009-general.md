# General Review — Round 9（完了確認ラウンド）

PR #86 / base `main` / 契約 `.thread/84/plan.md`

ゼロベースで全変更ファイルを読み、受け入れ基準 AC-1 〜 AC-13 を1件ずつ実地に検証した。
静的ゲートと全テストは自分で実行して確認した（結果は AC-10 / AC-11 の根拠欄）。

## 受け入れ基準の検証

| AC | 満たされているか | 根拠 |
|---|---|---|
| AC-1 | ✅ | `rowRunner.ts:157-161` の `claimCandidatesQuery` が `WHERE status IN ('pending', '${descriptor.leasedStatus}')` を綴っている。`claimRows` の発行は `rowRunner.ts:210` の `.exec<TRow>(claimCandidatesQuery(descriptor), options.now, options.limit)` で、バインドは `now` / `limit` の2つ。`descriptor.leasedStatus` は `exec` の引数に現れない |
| AC-2 | ✅ | `__tests__/rowRunner.integration.test.ts:51-105`。`it.each` が `{JOBS_TABLE, "jobs_runnable_idx"}` / `{OUTBOX_TABLE, "outbox_runnable_idx"}` の2ケースを回し、`EXPLAIN QUERY PLAN ${claimCandidatesQuery(descriptor)}` の結果に `expect(plan).toContain(index)` を掛ける。DO プール（`vitest.config.do.ts` の include に一致）で走ることを実行して確認 — `pnpm test` の integration 側が 17 files / 232 tests で全緑（着手前 16 / 230 に対し +1 file / +2 cases、testing.md 確認項目11 の予測と一致） |
| AC-3 | ✅ | 同ファイル `:85` の `expect(plan).not.toContain("SCAN")`（secondary）と `:100-104`。副条件は `details.filter((detail) => detail.includes("SEARCH") && detail.includes(index))` で **`SEARCH` かつ期待索引名を含む行だけ**を抜き出してから `toContain("next_run_at<")` を掛けており、プラン全体の連結文字列には掛けていない。AC-3 が要求する形より狭い（`next_run_at` ではなく `next_run_at<`）。狭めた根拠と、狭めた後も `IS NOT NULL` の削除で落ちないことは progress.md「レビュー5周目の実測」に実測記録がある |
| AC-4 | ✅ | テストは `rowRunner.ts` から `claimCandidatesQuery` を import（`:4`）して `:75` で呼ぶだけで、SQL の写しを持たない（`git grep "SELECT \* FROM\|ORDER BY next_run_at" -- __tests__/rowRunner.integration.test.ts` が 0 件）。`claimCandidatesQuery` の出現は本体2箇所（定義 `:157` / 呼び出し `:210`）とテスト2箇所のみ。ダミーバインドは `0, 1` の2つ（`:76-77`）で本体と一致 |
| AC-5 | ✅ | `.thread/84/progress.md:3-41`「ステップ2 の『赤の確認』の記録」。(i) 2ケース分の失敗出力そのもの（`× resolves 'jobs''s claim from 'jobs_runnable_idx'` ほか）、(ii) 失敗理由が `SEARCH jobs USING INDEX jobs_completed_idx (status=?)` で期待索引名を含まないこと（バインド数エラーではないと明記）、(iii) ステップ3 後に `Tests 2 passed (2)` になったこと — 3点とも揃っている |
| AC-6 | ✅ | `rowRunner.ts:42` が `leasedStatus: "running" \| "publishing";` のまま。`RowTableDescriptor` の注釈付き定数は `JOBS_TABLE`(`:48`) / `OUTBOX_TABLE`(`:57`) の2つだけ（`git grep "RowTableDescriptor = {" -- packages/core/src` が2件）。差分外を含めて `RowTableDescriptor` を参照するのは本体とテストの型注釈のみで、外部入力から組み立てる経路は無い。`pnpm typecheck` exit 0 |
| AC-7 | ✅ | 差分本文に `spec/` のファイルが1つも現れない（`diff --git` の全10エントリを列挙して確認）。`git status --porcelain spec/` の出力が空（未追跡ファイルも含む形）。`spec/database/index.md` の索引利用表（`jobs_runnable_idx` / `outbox_runnable_idx` の claim 行）を読み、修正後にそのまま真になることも突き合わせた |
| AC-8 | ✅ | `docs/runtime_cloudflare.md` 12.5（`:912-`）。(i) 導入文が `The claim SELECT reads the due part of the runnable set and sorts it:`、(ii) 1つ目の bullet が「リテラルなので `*_runnable_idx` の部分述語を構文的に満たし、`next_run_at` が残余述語ではなく索引制約になる」形へ差し替わっている、(iii) `Neither is bounded by jobsMaxJobsPerPass or relayMaxRowsPerPass.` と `One wake-up is not independent of backlog size.` がそのまま残り、ソート受容の段落も残存、(iv) `:925` が索引名と `rowRunner.integration.test.ts` の EQP アサーションを**同じ段落**で述べている、(v) `:927`「Two limits on that.」が バージョン依存 と 空の DO・`sqlite_stat1` 無し の2つを並記。`:901` の保留文は削除済み、章14 の `#84` 行も削除済み（`git grep "#84\|issues/84" -- docs packages apps spec README.md CLAUDE.md lint infra` が 0 件） |
| AC-9 | ✅ | 索引を限定しない Limit の一文は3箇所とも消えている（`git grep "narrowing a partial predicate" -- packages apps docs` が 0 件）。4箇所の更新も確認 — runbook `:365`（単数形→ `tests are not affected` + 2本の名指し）、runbook `:439`（射程を再武装4本へ限定 + 2本並記）、`schema/plan.ts:89-120`、`alarmSchedule.integration.test.ts:111-141`。置き換え文は3命題（`status = 'pending'` へ狭める / `status IN ('pending')` へ狭める / `*_lease_idx` に項を足す）を綴り、「狭める変更は検知できない」とも「必ず claim 側が検知する」とも書いていない。裏取りの実測は progress.md `:43-101`「ステップ5 の『置き換え文の実測』の記録」にあり、マトリクスと文言が一致している。除外の5箇所目 `alarmSchedule.ts:34-40` は差分に現れず据え置き（該当文が `:36-40` に現存）。**runbook 側だけは3命題の散文ではなく「索引 × 変更の種類」15行の表になっているが、これは ADR-009 / ADR-010 が同じ内容をより検証可能な形式へ確定させた結果であり（既決）、progress.md「レビュー7周目の突き合わせ」が全60セルと全72文を実測へ1対1で対応づけている。AC-9 の実質（索引非限定の断定の除去と実測との一致）は満たされている** |
| AC-10 | ✅ | `pnpm test` を実行 — integration 17 files / 232 tests 全緑。`outboxRelay.integration.test.ts` の `TC-outboxDelivery-004`（`next_run_at` 順の claim / lease 満了行の優先、`:135` と `:162`）、`TC-outboxDelivery-011`（`:212`）、`jobRunner.integration.test.ts` の claim 系、`schema.integration.test.ts` がいずれも含まれている |
| AC-11 | ✅ | 自分で実行 — `pnpm typecheck` exit 0（`tsgo` + `pnpm -r typecheck` の3プロジェクトすべて Done）、`pnpm lint` `Checked 202 files. No fixes applied.`、`pnpm format:check` `Checked 221 files. No fixes applied.`、`pnpm test` unit 39 files / 1020 tests + integration 17 files / 232 tests、failed 0 |
| AC-12 | ✅ | `rowRunner.ts:29-37`。安全性の断定が `Table names, column names **and the leased status literal** are interpolated into SQL` へ広がり、「担保はリテラル union であって実行時検査ではない」「いずれかを `string` へ広げると補間が許される理由が同時に壊れる」という依存が書かれている。`completedStatus` / `failedStatus` がバインドであり射程外であることも明記。実行時エスケープ・allowlist は足されていない |
| AC-13 | ✅ | `rowRunner.ts:189-200`（`claimRows` JSDoc）— バインドへ戻すと `*_completed_idx` へ落ち `next_run_at` が索引制約から残余述語へ降格すること、例外は上がらないので気づくのは `__tests__/rowRunner.integration.test.ts` の EQP アサーションだけであること、CAS の `status = ?` は主キーシークなので射程外であることを述べている。`claimCandidatesQuery` JSDoc（`:148-156`）は export の理由（テストが本体の発行文そのものを測るため／写しは「誰も走らせない文のプラン」を報告するようになる／呼び出し元が1つでも内部へ戻す理由にならない）を述べている |

**満たされている 13 / 満たされていない 0。**

### スコープ超過の確認

- 変更ファイルは `docs/runtime_cloudflare.md` / `rowRunner.ts` / `schema/plan.ts` / `alarmSchedule.integration.test.ts` / 新規 `rowRunner.integration.test.ts` と `.thread/84/` のみ。`spec/` は0件（AC-7）
- `schema/plan.ts` の差分は `applyAsyncWorkTables` の JSDoc だけで、`CREATE TABLE` / `CREATE INDEX` の文字列は1文字も動いていない。DDL 不変なので `.wrangler/state` の作り直しは不要
- `alarmSchedule.integration.test.ts` の差分は describe 冒頭コメントのみ（アサーション本体は不変）
- 「含まれないもの」の各項に抵触なし — CAS / `finalizeRow` / `pruneCompleted` の `status` バインドはそのまま、`next_run_at IS NOT NULL` は残置、索引定義・`INDEXED BY`・運用値・再武装側はいずれも未変更、`spec/testcases/` と `spec/inventory/test.md` への追加も無し
- `git grep "console.log" -- packages/core/src/adapters/cloudflare` が 0 件、調査用 probe の残骸も無し（未追跡は `.thread/84/review/review-008*.md` のみ＝Phase 7 で削除される中間成果物）

### `.thread/84/` 成果物どうしの整合

- plan.md の AC ↔ steps.md のステップ（1〜7）↔ progress.md の観測記録 ↔ testing.md の確認項目1〜11 が、AC 番号で相互に参照し合っており対応の欠けが無い
- adr.md ADR-001〜010 は plan.md の判断を覆さず、ADR-009 / ADR-010 が「7.2 は表のセルのみ」「コード側は実測セルに解決できる文のみ」として書き方を確定させている。ADR-010 の追記（R7）が初版 Decision 冒頭との自己不整合を明示的に訂正しており、現在のコード側3ブロックと矛盾しない
- P-001（`spec/testcases/async/outboxDelivery.md:14` の乖離）は Issue #87 として実在・OPEN であることを `gh issue view 87` で確認。CLAUDE.md「乖離は閉じるか issue tracker で追跡する — docs に記録しない」に沿っている
- CLAUDE.md 規約（レイヤーの責務＝アダプター層に閉じる／エラーハンドリングの変更なし／コメントは WHY のみ／型で不可能にする）に対する違反は見当たらない

## Blockers

なし。

## Warnings

- **[W-001]** `.thread/84/testing.md` 確認項目1・手順1／期待結果 — **grep の期待件数が最終状態と合わず、追試すると偽の赤になる**
  - 場所: `.thread/84/testing.md:73`（コマンド）と `:87`（期待結果）
  - 事実: 期待結果は「`WHERE status IN ('pending', '${descriptor.leasedStatus}')` の形が **1 件**。着手前の形（`status IN ('pending', ?)`）が **0 件**」と書いているが、実際に `git grep -c "status IN ('pending'" -- packages/core/src/adapters/cloudflare/rowRunner.ts` を打つと **3 件**（`:159` の発行文に加え、`:192` / `:193` の JSDoc が説明のために両方の綴りを引用している）。さらに着手前の形 `status IN ('pending', ?)` も JSDoc `:192` に**文字どおり存在する**ので「0 件」にならない
  - 理由: この JSDoc は AC-13 が要求して置いたものであり、コード側は正しい。問題は検証手順の期待出力だけだが、手順どおりに追試した人は「修正が入っていない／旧形が残っている」と誤読する
  - 提案: 期待結果を「発行文は `rowRunner.ts:159` の1行のみ。`:192-193` の2件は JSDoc の引用であり `claimCandidatesQuery` の本体ではない」旨へ直すか、コマンドを `git grep -n "WHERE status IN" -- …` のように発行文だけに当たる形へ絞る

- **[W-002]** `.thread/84/testing.md` 確認項目8・手順5 — **grep 文字列が改行をまたぐため 0 件になり、据え置きの確認ができない**
  - 場所: `.thread/84/testing.md:279`（`git grep -n -B 3 -A 6 "The only thing that notices" -- packages/core/src/adapters/cloudflare/alarmSchedule.ts`）と期待結果 `:290`
  - 事実: 該当の一文は `alarmSchedule.ts` に**現存している**が、JSDoc の折り返しで `:37` が `... silently, with nothing thrown. The` で終わり `:38` が `only thing that notices is the ...` で始まるため、この検索語は行内に存在せず `git grep` は 0 件を返す
  - 理由: ADR-006 が「触らない5箇所目」として据え置きを判断した箇所であり、その据え置きを確かめる手順が機械的に空振りする。実物は据え置かれている（差分に `alarmSchedule.ts` は含まれない）ので、影響は検証手順の追試可能性に限られる
  - 提案: 検索語を `only thing that notices`（`The` を落とす）へ変えるか、`git grep -n -A 3 "Scope of the protection"` のように改行をまたがない語へ差し替える

いずれもコード・docs・spec の内容には影響せず、`.thread/84/testing.md` の追試手順の精度の問題である。**マージの妨げにはならない。**

## カバレッジ

- 確認: `.thread/84/plan.md`, `.thread/84/adr.md`, `.thread/84/steps.md`, `.thread/84/testing.md`, `.thread/84/progress.md`（全616行）, `.thread/84/review/triage-keys.md`, `docs/runtime_cloudflare.md`（7.2 / 12.5 / 章14 と差分全体）, `packages/core/src/adapters/cloudflare/rowRunner.ts`, `packages/core/src/adapters/cloudflare/schema/plan.ts`, `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`, `packages/core/src/adapters/cloudflare/alarmSchedule.ts`（据え置き確認）, `packages/core/src/adapters/cloudflare/__tests__/outboxRelay.integration.test.ts`（TC 存在確認）, `CLAUDE.md`, `spec/database/index.md`（索引定義・索引利用表）
- スキップ: `.thread/84/review/review-00{1..8}*.md`, `.thread/84/review/triage.md` — レビューの中間成果物で Phase 7 に削除される（タスク指示によりスキップ可）

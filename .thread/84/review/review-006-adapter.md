# レビュー6周目 — Adapter / Infrastructure

## Adapter / Infrastructure

### Blockers

- **[B-001]** 「検知しているのは選ばれた索引名だけ」という**索引・アサーションを限定しない断定**が4箇所にあり、**同じテストファイルが持つ3本目のアサーション（`next_run_at<`）と実測に反する。**

  **場所**
  - `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:29-30` — 「Asserting the chosen index name is the whole of the protection.」
  - 同ファイル `:47-50`（Limits 1）— 「the assertion only says the chosen name is the expected one, so a change that leaves that name alone (a column appended to the index, say) passes」
  - `packages/core/src/adapters/cloudflare/schema/plan.ts:118-121` — 「Limits — what is not caught is a change that leaves the *chosen index name* the same (a column appended, say)」（この JSDoc は**両アサーションを射程に持つ**）
  - `docs/runtime_cloudflare.md:457` — 「…the *chosen* index name, **which is the whole of what is asserted**」／ `:459` — 「**Limits** — what is caught is only that the *chosen* index name is the expected one」

  **理由（今回 DO プールで実測。手順と生出力は下の「実測」節）**

  `claimCandidatesQuery` の `next_run_at <= ?` を `attempt <= ?` へ差し替える（＝ due 項を索引制約から残余述語へ落とす）と、プランは

  ```
  SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>?) | USE TEMP B-TREE FOR ORDER BY
  ```

  となり、**選ばれた索引名は `*_runnable_idx` のまま／`SCAN` も無い／3本目の `next_run_at<` だけが赤**になる。したがって「索引名が同じままの変更は通る」「検知しているのは索引名だけ」はいずれも偽である。これは前ラウンドで補助条件を `next_run_at<` へ狭めた結果として**新たに獲得された検知力**であり、上の4文はその獲得をそのまま打ち消している。

  さらに `docs/runtime_cloudflare.md` は同一文書内で正面から矛盾している。`:921`（12.5）は「asserts **both** the index name **and that `next_run_at` is an index constraint**」と書き、`:451` の表の行も `next_run_at<` を照合していることを明記しているのに、`:459` は「what is caught is **only** that the chosen index name is the expected one」と書いている。

  加えて `:457` / `:459` は **ADR-009 が禁じた形式そのもの**である（「索引を限定しない散文の断定は置かない」「表の外へ一般化する文は置かない」）。ADR-009 の「追記（レビュー4周目）」は当時の `:457` を同じ理由で違反と判定し「散文の断定は削除し、実測して表の行として吸収する」と決めているが、今回の版は吸収されず**より強い一般化**（「what is caught is only …」）として残っている。ADR-009 が数えた失敗様式の4回目にあたる。

  **提案**
  1. 4箇所の Limit を「**選ばれた索引名 と、その `SEARCH` 行が `next_run_at` を索引制約として持つこと**」を射程とする形へ直す（「索引名だけ」を削る）。`rowRunner.integration.test.ts:29-30` は隣の `alarmSchedule.integration.test.ts:136` と違って `here` の限定が無く、しかも自ファイルの3本目を否定しているので、この一文は削除でよい。
  2. `docs/runtime_cloudflare.md` 7.2 の表に **1行足す**（ADR-009 が指定する是正形そのもの）: 索引 `*_runnable_idx` / 変更「claim の `SELECT` が due 項を索引制約から外す（残余述語へ落ちる）」/ 再武装＝緑 / claim＝**赤**。実測は `.thread/84/progress.md`「レビュー5周目の実測」に既にあり、今回同じ結果を再現した。行を足せば `:459` の Limits から索引名限定の一般化を落としても「未実測だから沈黙している」という誤読が生じない。

### Warnings

- **[W-001]** `rowRunner.integration.test.ts:100-105` の「`SEARCH` 行へスコープする理由」が、`next_run_at<` へ狭めた**現在の照合語の下では未実測かつ手元の唯一の実測に反する。**

  該当文は「…any wider match would pass on a plan where `next_run_at` had fallen through to a residual filter」。しかし B-001 で測ったとおり、due が残余述語へ落ちたプランは `SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>?) | USE TEMP B-TREE FOR ORDER BY` であり、**プラン全体の連結文字列にも `next_run_at<` は現れない** — つまりスコープを外しても赤になる。この一文は照合語がブロードな `next_run_at` だった時代の残骸で、そのときは真だったが今は「スコープが検知力を足している」ことの根拠になっていない。

  スコープ自体は plan.md AC-3 の要求なので残してよい。理由づけを「同一プラン内の他行（自動索引・別の `SEARCH`）に列名が現れる形への予防であり、現行の `next_run_at<` の綴りではその形は未実測」という、実測と一致する書き方へ直すこと。

- **[W-002]** `rowRunner.integration.test.ts:90` の `expect(plan).not.toContain("SCAN")` は、この文形では**単独で赤になるケースが1つも無い**（形骸化）。

  今回と過去ラウンドで測られた全変異 — leased status のバインド化（→ `*_completed_idx`）、索引の削除／改名、部分述語の狭め／拡大／列構成の組み替え、due の残余述語化 — のいずれでも `SCAN` は現れず、赤になるのは1本目か3本目である。単一表・先頭列に等値/`IN` 制約という文形では `SCAN ... USING INDEX *_runnable_idx` を作るのが難しく、仮に出たとしても 3本目（`SEARCH` 行が0本になる）が同時に赤になるので、**単独の検知者になれない**。同様に1本目の `toContain(index)` は3本目に論理的に含意される（3本目が通れば必ず通る）ため、検知力としては3本目の下位集合であり、価値は失敗メッセージの明快さにある。

  コメントは "It is kept below as a secondary condition only." と断っており**偽ではない**ので、対応は任意。残すなら「この文形では単独赤になる変異は未観測」と一言添えるか、落として3本目に集約するか、どちらでも整合する。

### 問題が無いことを確認した点

- **SQL 文字列補間の安全性。** `claimCandidatesQuery` が埋めるのは `descriptor.table` と `descriptor.leasedStatus` のみ。`RowTableDescriptor.leasedStatus` は `"running" | "publishing"` のリテラル union のままで（AC-6）、`RowTableDescriptor` を構築しているのは同ファイルの `JOBS_TABLE` / `OUTBOX_TABLE` の2つだけ（リポジトリ全体を grep 済み。他ファイルは型名すら参照していない）。外部入力が到達する経路は無い。JSDoc（`rowRunner.ts:29-37`）が `string` へ広げると根拠が同時に壊れる依存を明記しており AC-12 を満たす。`completedStatus` / `failedStatus` がバインドのままである旨の断定も実コードと一致。
- **claim の契約が不変。** 差分は文をインライン文字列から `claimCandidatesQuery(descriptor)` へ移し、`leasedStatus` のバインドを外しただけ。`SELECT *` / `WHERE` の意味／`ORDER BY next_run_at ASC` / `LIMIT ?` / 行ごとの CAS（`WHERE <keyColumn> = ? AND (status='pending' OR (status = ? AND lease_until < ?))`）は1文字も動いていない。バインド順（`now`, `limit`）は文中の `?` の出現順と一致。`keyColumn` は両表とも `PRIMARY KEY`（`jobs.operation_key` / `outbox_events.id`）なので「CAS は主キーでシークするから索引選択が懸からない」という JSDoc の断定も正しい。
- **DDL が1文字も変わっていない。** `schema/plan.ts` の差分は `applyAsyncWorkTables` の JSDoc 1ハンクのみで、`CREATE TABLE` / `CREATE INDEX` は無変更（AC-10 / plan.md「リスク」の `.wrangler/state` 再作成不要の前提が保たれている）。
- **スコープ逸脱なし。** `git diff main...HEAD` のコード側は 5 ファイルのみ、`spec/` は 0 ファイル（AC-7）。runbook 14章の `#84` 行も削除されている。
- **ゲート。** `pnpm test:integration:cf`（17 files / 232 tests）、`pnpm typecheck`、`pnpm lint`、`pnpm format:check` すべて緑（AC-10 / AC-11）。

### 実測（本ラウンドで DO プール上で実行。すべて実行後に `git checkout` で復元済み・一時ファイルは削除済み）

`console.log` でプラン文字列を採取しつつ `pnpm test:integration:cf packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts` を走らせた。

```
### control（現状） :: 緑（Test Files 1 passed (1) / Tests 2 passed (2)）

### `next_run_at <= ?` を `attempt <= ?` へ差し替え（due を索引制約から外す） :: 赤（2ケースとも）
PROBE jobs_runnable_idx :: SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>?) | USE TEMP B-TREE FOR ORDER BY
PROBE outbox_runnable_idx :: SEARCH outbox_events USING INDEX outbox_runnable_idx (status=? AND next_run_at>?) | USE TEMP B-TREE FOR ORDER BY
AssertionError: expected 'SEARCH jobs USING INDEX jobs_runnable…' to contain 'next_run_at<'
AssertionError: expected 'SEARCH outbox_events USING INDEX outb…' to contain 'next_run_at<'
→ 1本目（索引名）緑 / 2本目（SCAN 不在）緑 / 3本目（next_run_at<）赤

### leased status をバインドへ戻す（テストのバインドも3つへ） :: 赤（2ケースとも）
PROBE jobs_runnable_idx :: SEARCH jobs USING INDEX jobs_completed_idx (status=?) | USE TEMP B-TREE FOR ORDER BY
PROBE outbox_runnable_idx :: SEARCH outbox_events USING INDEX outbox_completed_idx (status=?) | USE TEMP B-TREE FOR ORDER BY
AssertionError: expected 'SEARCH jobs USING INDEX jobs_complete…' to contain 'jobs_runnable_idx'
→ 1本目 赤（3本目も赤）/ 2本目 緑

### `AND next_run_at IS NOT NULL` を削除 :: 緑（Test Files 1 passed (1) / Tests 2 passed (2)）
→ 3本目が `next_run_at<`（上限のみ）を照合しているという意図どおりの許容
```

各アサーションの検知力のまとめ:

| アサーション | 検知するもの（実測） | 検知しないもの（実測） |
|---|---|---|
| `toContain(index)` | 索引が `*_completed_idx` へ落ちる変更（バインド化・索引削除）、索引の改名 | due の残余述語化、冗長項 `IS NOT NULL` の削除、末尾列の追加 |
| `not.toContain("SCAN")` | **単独で赤になる変異は未観測**（この文形では 1本目か3本目が同時に赤になる） | 上記すべて |
| `SEARCH` 行に `next_run_at<` | due の残余述語化（**1本目・2本目が緑のまま赤になる唯一のケース**）、`*_completed_idx` への転落 | 冗長項 `IS NOT NULL` の削除（意図的）、末尾列の追加 |

### カバレッジ

- 確認: `packages/core/src/adapters/cloudflare/rowRunner.ts`, `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`, `packages/core/src/adapters/cloudflare/schema/plan.ts`, `docs/runtime_cloudflare.md`, `.thread/84/plan.md`, `.thread/84/progress.md`, `.thread/84/adr.md`（ADR-009 と判定表）, `.thread/84/steps.md`（設計節）, `.thread/84/testing.md`（確認環境節）
- 差分外の参照: `packages/core/src/adapters/cloudflare/alarmSchedule.ts`, `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts`, `vitest.config.integration.ts` / `vitest.config.do.ts`
- スキップ: `.thread/84/review/*` — レビューの中間成果物であり Phase 7 で削除されるため

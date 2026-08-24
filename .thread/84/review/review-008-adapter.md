# レビュー8周目 — Adapter / Infrastructure

## Adapter / Infrastructure

### Blockers

なし

### Warnings

なし

### 検証の内容（ゼロベース）

差分の記述を鵜呑みにせず、DO プール上で変異を7件走らせて検知力と記述の一致を独立に確認した。
測定後はすべて復元済み（`git status --porcelain` 空・一時ファイル削除済み）。

#### 1. リテラル埋め込みの安全性

- `RowTableDescriptor.leasedStatus` は `"running" | "publishing"` のリテラル union のまま（`rowRunner.ts:42`）。
  AC-6 が要求する「`string` へ広げる変更が同時に入っていない」を満たす。
- 実体は `JOBS_TABLE` / `OUTBOX_TABLE` のモジュール定数2つだけ。
  `packages/` / `apps/` 全体を grep しても `RowTableDescriptor` を構築する箇所は他に無く、
  外部入力（リクエストボディ・RPC ペイロード・env）が `leasedStatus` へ到達する経路は存在しない。
- 補間されるのは `table` / `keyColumn` / `leasedStatus` の3つで、いずれも閉じた union。
  `completedStatus` / `failedStatus` はバインドのままである（`finalizeRow` / `pruneCompleted`）ことを実物で確認した。
  JSDoc の記述（`rowRunner.ts:29-37`）と一致する。

#### 2. EQP アサーション3本の検知力（実測）

| # | 変異 | 期待（差分の記述） | 実測 |
|---|---|---|---|
| A | claim の `leasedStatus` をバインドへ戻す（文だけ） | claim 赤 = `Wrong number of parameter bindings for SQL query.` | 一致（2ケースとも赤・そのエラー） |
| A' | 同上＋テストに3つ目のダミー値 | `*_completed_idx` へ落ち索引名不一致で赤 | 一致（`SEARCH outbox_events USING INDEX outbox_completed_idx (status=?)`） |
| A'' | claim を**挙動ごと**旧形へ完全に戻す（バインド3つ渡す） | 「気付くのは rowRunner の EQP アサーションだけ」 | 一致（cf 統合 232件中、赤は rowRunner の2件のみ・他230件緑） |
| B | `*_runnable_idx` を `status = 'pending'` へ狭める | claim 赤 / 再武装 緑 | 一致（claim 2赤、alarmSchedule 12緑） |
| C | 同 `status IN ('pending')` へ狭める | 両方赤 | 一致（claim 2赤＋再武装 runnable 2赤 = 4赤） |
| D | `*_runnable_idx` に末尾列 `attempt` を追加 | 両方緑 | 一致（14件すべて緑） |
| E | claim から `next_run_at IS NOT NULL` を落とす | claim 緑 | 一致 |
| F | claim の due 項を `attempt <= ?` へ差し替える | claim 赤（`next_run_at<` 不在） | 一致（`expected ... to contain 'next_run_at<'`） |
| G | `*_lease_idx` に `AND lease_until IS NOT NULL` を足す | 再武装のみ赤・claim 緑 | 一致（`jobs, leased minimum` 1赤のみ） |
| H | `jobs_runnable_idx` → `jobs_runnable_v2` へ改名 | 再武装 `SEARCH jobs USING COVERING INDEX jobs_runnable_v2 (status=?)` / claim `SEARCH jobs USING INDEX jobs_runnable_v2 (status=? AND next_run_at>? AND next_run_at<?)` | **プラン文字列が1文字違わず一致**（claim 側はプローブで実出力を採取して照合） |

runbook 7.2 の表15行のうち、実測で照合できたのは12行（A'/A''/B/C/D/E/F/G/H が対応）。
「Twelve of the fifteen rows above are red in one column or the other」も数え直して正しい
（両側緑は末尾列追加2行＋claim の `IS NOT NULL` 削除の3行、15−3=12）。

形骸化していないことの根拠:

- 測る文は `claimCandidatesQuery(descriptor)` そのもの（`rowRunner.ts:210` と同じ export）で、テスト側に写しは無い（AC-4）。
- `searchLines` が空になる場合は `"".toContain("next_run_at<")` が赤になる＝fail-closed。
  変異 B / C で実際に索引名側が先に落ちることを確認済み。
- 索引名一致が primary、`SCAN` 不在が secondary という構成は `alarmSchedule.integration.test.ts` と同型で、
  変異 A' の実出力（`*_completed_idx` も `SEARCH`）がその設計理由を再現している。

#### 3. claim の契約の不変性

- 発行される `WHERE` は `status IN ('pending','<leased>') AND next_run_at IS NOT NULL AND next_run_at <= ?`、
  `ORDER BY next_run_at ASC LIMIT ?` で、旧形と論理的に同一。バインドは `now` / `limit` の2つ（AC-1）。
- 行ごとの CAS（`UPDATE ... WHERE key = ? AND (status = 'pending' OR (status = ? AND lease_until < ?))`）は無改変。
- 変異 A''（挙動ごと旧形へ戻す）で cf 統合 232件中 230件が緑のまま＝
  返す行・順序・件数上限・CAS のいずれも変わっていないことの裏取りになっている（AC-10）。
- 復元後の `pnpm test:integration:cf` は 17ファイル / 232件すべて緑。

#### 4. DDL

`schema/plan.ts` の差分は `applyAsyncWorkTables` の JSDoc のみで、
関数本体（7つの `CREATE TABLE` / `CREATE INDEX`）は1文字も変わっていない（差分ハンクが関数シグネチャで終わっている）。
索引定義は `(status, next_run_at) WHERE status IN ('pending','running')` 等のまま。

#### 5. 規約

- 層の責務: 変更は `adapters/cloudflare/` 内に閉じており、application / domain へ漏れていない。
- error handling: 例外の扱いに変更なし。`claimCandidatesQuery` は純関数で `try/catch` を増やしていない。
- `spec/` は1ファイルも変更・追加されていない（`git status --porcelain spec/` 空 / `main...HEAD -- spec/` の差分も空）。AC-7 充足。
- `spec/database/index.md:457` / `:564` / `:1026` / `:1029` の断定（claim の絞り込みが `*_runnable_idx`、順序はソートが要る）が、
  変更後のプラン実測（`SEARCH ... USING INDEX jobs_runnable_idx (status=? AND next_run_at>? AND next_run_at<?)` ＋ `USE TEMP B-TREE FOR ORDER BY`）と一致し、真に戻っている。
- `#84` への参照は `docs/` / `spec/` / コードから消えている（grep で0件）。
- `pnpm typecheck` / `pnpm lint` 通過。

#### 6. ADR-009 / ADR-010 の規則との整合

新設された断定を1文ずつ見たが、runbook 7.2 のセルに解決できない**クラス量化は新設されていない**。
`schema/plan.ts` / 両テストのコメント / runbook のいずれも、索引名と具体的な綴り（`status = 'pending'` /
`status IN ('pending')` / `AND lease_until IS NOT NULL` / `(next_run_at, status)` / `*_runnable_v2` など）を名指ししており、
上表のとおり実測と食い違う記述も見つからなかった。

除外扱いの `alarmSchedule.ts:34-40`（「気付くのは alarmSchedule の EQP アサーションだけ」）も、
射程が再武装文の冗長項・先頭列に限定されており、7.2 の該当行（再武装の runnable 文が冗長 `IN` 項を落とす → 再武装赤 / claim 緑）と矛盾しない。

### カバレッジ

- 確認: `packages/core/src/adapters/cloudflare/rowRunner.ts`,
  `packages/core/src/adapters/cloudflare/schema/plan.ts`,
  `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts`,
  `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`,
  `docs/runtime_cloudflare.md`,
  `.thread/84/plan.md`
- 差分外で参照: `packages/core/src/adapters/cloudflare/alarmSchedule.ts`,
  `packages/core/src/adapters/cloudflare/__tests__/helpers.ts`,
  `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts`,
  `packages/core/src/adapters/cloudflare/schema/identityDirectory.ts`,
  `spec/database/index.md`,
  `.thread/84/review/triage-keys.md`
- スキップ: `.thread/84/review/*` — レビューの中間成果物（Phase 7 で削除）
- スキップ: `.thread/84/adr.md`, `.thread/84/steps.md`, `.thread/84/testing.md` — プロセス成果物。
  ADR-006 / ADR-009 / ADR-010 の内容は依頼文で与えられており、判定に必要な範囲は満たしている
- 部分参照: `.thread/84/progress.md` — 実測記録の節見出しの存在と、
  自分で採った実測との一致だけを確認（全文は読んでいない）

# レビュー7周目 — Adapter / Infrastructure

## Adapter / Infrastructure

### Blockers

- **[B-001]** **ADR-010 が禁じた「ガードの検知範囲」の記述が、コード側コメントに3ブロック残っている（同一 PR 内で規則が偽）**

  **場所:**
  - `packages/core/src/adapters/cloudflare/schema/plan.ts:95`「so **only** an `EXPLAIN QUERY PLAN` assertion catches it」
  - 同 `:100-116`「Which of the two catches a *narrowed* partial predicate depends on how the narrowing is spelled」ブロック全体。うち `:106-107`「**the re-arm assertion does not catch it**」、`:115-116`「turns red **on its own**」、`:116`「The claim **never** reads this index」
  - `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts:117-127`「`status = 'pending'` is **not** caught here」「`*_lease_idx` narrowed by an added term is caught here **alone**」「the claim **never** reads that index」
  - `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:18-24`「what the two **do not** share is which one names the cause」「narrowed to `status = 'pending'` is caught here **alone**」
  - `packages/core/src/adapters/cloudflare/rowRunner.ts:196-198`「**the only thing that notices is the `EXPLAIN QUERY PLAN` assertion in `__tests__/rowRunner.integration.test.ts`.**」

  **理由:** `adr.md` ADR-010 の Decision は「**ガードの検知範囲についての負の全称は `docs/runtime_cloudflare.md` 7.2 の表のセルとしてのみ書く。コード側コメントは述べない。**」であり、コード側コメントが述べてよいのは (i) 何を測っているか (ii) 環境限界の2種類**だけ**、「**検知範囲（何を検知し、何を検知しないか）は述べない**」と明示している。上記5箇所はいずれも (i)(ii) のどちらでもなく、「何を検知しないか」を名指しで述べている。

  R6 のコミット `7e55243` が落としたのは「this is the only thing that detects …」「asserting the chosen index name is the whole of the protection」「what is not detected is …」の6文だけで、**狭め方マトリクスそのもの（3ブロック）はコード側に据え置かれている。** その結果、コミットメッセージの「このクラスをコード側コメントの8箇所から物理的に落とす。生息地は…runbook 7.2 の表だけになる」と ADR-010 の「R6 で6箇所の負の全称を削除した」＋Decision は、HEAD 時点で偽である。ADR-009 の「追記（レビュー4周目）— 規則は導入コミットの中で既に破れていた」と同じ様式の2度目になる。

  さらに、残っている3ブロックの内容は **runbook 7.2 の表の行3 / 行4 / 行11 と同一命題の重複**であり（下記の実測で一致を確認済み）、ADR-010 が「複製が同期しないことが R5 で実証された」として閉じようとした複製そのものである。

  なお `rowRunner.ts:196-198` は **AC-13 が明示的に要求している文**（「検知するのは `rowRunner.integration.test.ts` の EQP アサーションだけであることを述べている」）でもあり、AC-13 と ADR-010 が正面から衝突している。どちらを動かすかを決めずに片方だけ直すと次のラウンドで鏡像が出る。

  **提案:** 次のいずれかを取り、決めた側を1コミットで通す。
  1. ADR-010 の Decision どおりに、3ブロックと `rowRunner.ts:196-198` の断定を削除する。plan.ts / 両テストの describe コメントは「この文の plan を測る」＋Limits（空の DO・`sqlite_stat1` 無し・SQLite バージョン依存）だけにする。あわせて AC-13 の該当条項を ADR-010 に合わせて訂正し、`adr.md` ADR-009 末尾の「コード側のコメントには掛けない」段落を ADR-010 で上書きされた旨に改める（W-002 と同じ箇所）。
  2. ADR-010 の射程を狭める（例: 禁じるのは「これが保護の全体である」型の全称のみで、per-index の実測セルはコード側にも置いてよい）と書き直し、Decision の「(i)(ii) だけ」を実態に合わせる。

### Warnings

- **[W-001]** **R6 の削除で `that` の係り先が消えた文が2箇所ある**

  **場所:** `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts:129-137` / `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:26-33`

  **理由:** どちらも「Asserting "no `SCAN`" cannot carry **that** on its own」という文で始まる段落を持つが、`that` の先行詞だった文が `7e55243` で削除されている。

  - alarmSchedule: 旧「Nothing throws, **so asserting the chosen index name is the whole of the protection here.**」→ 新「Nothing throws.」。`that` が指していた「the protection」が消えた。
  - rowRunner: 旧「… the seek stops being bounded by `next_run_at`. **Asserting the chosen index name is the whole of the protection.**」→ 新は末尾の1文が消え、同じく先行詞が無い。

  現状は「no `SCAN` は何を単独で担えないのか」が文面から復元できない。

  **提案:** `that` を指示語のまま残さず、「the index-name assertion below」のように対象を名指しするか、段落ごと「`SCAN` 不在は補助条件として置いている」という**測っている対象の記述**に畳む（B-001 の是正方針1と同じ向き）。

- **[W-002]** **`adr.md` の ADR-009 末尾と ADR-010 が矛盾したまま並んでいる**

  **場所:** `.thread/84/adr.md:309`（ADR-009 末尾）と `:327-331`（ADR-010 Decision）

  **理由:** ADR-009 末尾は「**この規則の射程は runbook 7.2 に限る。** コード側のコメント（`schema/plan.ts` の `applyAsyncWorkTables` JSDoc、`alarmSchedule.integration.test.ts` / `rowRunner.integration.test.ts` の describe コメント）には掛けない。…コード側のコメントは自ファイルの射程を自分の文で述べ、その文が実測と一致していれば足りる」と書いている。ADR-010 はまさにその3箇所について「述べない」を決めており、「ADR-009 の拡張であり、覆すものではない」と自称しているが、実際には ADR-009 末尾の免除を上書きしている。将来この ADR 群を照会する読み手は、同じ3ファイルについて逆の指示を2つ読む。

  **提案:** ADR-010 の Decision に「ADR-009 末尾の免除段落は本 ADR が置き換える」を1行足すか、ADR-009 末尾に取り消し線相当の追記を置く。

### 検証済み（実測）

DO プール上で以下を測り直した（一時テストは削除済み。`git status` clean）。**コード／runbook に書かれた断定はすべて実測と一致した。**

`jobs` の claim `SELECT`（`claimCandidatesQuery(JOBS_TABLE)` そのもの）:

| 発行形 | プラン | 索引名 | `next_run_at<` |
|---|---|---|---|
| 現状（リテラル） | `SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>? AND next_run_at<?)` | 緑 | 緑 |
| leased を bind へ戻す（bind 3個） | `SEARCH jobs USING INDEX jobs_completed_idx (status=?)` | **赤** | **赤** |
| leased を bind へ戻す（bind 2個のまま） | `Wrong number of parameter bindings for SQL query.` | — | — |
| `next_run_at IS NOT NULL` を落とす | `jobs_runnable_idx (status=? AND next_run_at<?)` | 緑 | 緑（意図どおり許容） |
| due 上限を `attempt <= ?` へ差し替え | `jobs_runnable_idx (status=? AND next_run_at>?)` | 緑 | **赤** |
| リテラルを別値へ | `jobs_completed_idx (status=?)` | **赤** | **赤** |

部分述語の狭め方マトリクス（同型テーブルを DO 内に作って測定。claim 文 / 再武装 runnable 最小値の両方）:

| 索引定義 | 再武装 | claim（索引名 / due） |
|---|---|---|
| 宣言どおり `IN ('pending','running')` | 緑 | 緑 / 緑 |
| `status = 'pending'` へ狭める | 緑 | **赤** / **赤** |
| `status IN ('pending')` へ狭める | **赤** | **赤** / **赤** |
| `IN ('pending','running','done')` へ広げる | **赤** | **赤** / **赤** |
| 列構成を `(next_run_at, status)` へ | **赤** | **赤** / **赤** |
| 列を1本足す `(status, next_run_at, attempt)` | 緑 | 緑 / 緑 |

- `schema/plan.ts:100-116`・`alarmSchedule.integration.test.ts:117-127`・`rowRunner.integration.test.ts:20-24`・runbook 7.2 の行3/4/5/1/2 の断定は**すべて実測と一致**（内容は正しい。B-001 は形式の問題であって事実誤りではない）。
- runbook 7.2 の「Nine of the twelve rows … The three that are green in both are …」は数え上げも顔ぶれも正しい（両列緑は appended-column 2行と claim の `next_run_at IS NOT NULL` 削除の1行）。
- **AC-1 / AC-4 / AC-6:** `claimCandidatesQuery` はバインド2個（`now` / `limit`）、`leasedStatus` はリテラル。テストは `../rowRunner` から本体と同じ関数を引いており写しではない。`RowTableDescriptor.leasedStatus` は `"running" | "publishing"` のリテラル union のままで、実体は `JOBS_TABLE` / `OUTBOX_TABLE` の2定数のみ。
- **SQL 補間の安全性:** `leasedStatus` / `table` / `keyColumn` の3つだけが補間され、いずれもリテラル union。リポジトリ全体を grep した結果、`leasedStatus` / `completedStatus` / `failedStatus` を読むコードは `rowRunner.ts` 以外に1つも無く、descriptor を外部入力から組み立てる経路も無い。`RowTableDescriptor` JSDoc の「`completedStatus` と `failedStatus` はどこでも bind である」という断定も実際のコードと一致する（`finalizeRow` / `pruneCompleted` の2箇所とも bind）。
- **claim 契約の不変性:** `SELECT` の述語・`ORDER BY`・`LIMIT`・行ごとの CAS はいずれも変更なし（リテラル化前後で意味は同一）。`pnpm test:integration:cf` 全量 17 files / 232 tests がグリーン。
- **DDL:** `schema/plan.ts` の差分は `applyAsyncWorkTables` の JSDoc 1ハンクのみ。`CREATE TABLE` / `CREATE INDEX` は1文字も変わっていない。
- **`not.toContain("SCAN")`:** 上表の全変種で `SCAN` は一度も現れず、単独の検知力はゼロであることを再確認した（triage-keys で `wont-fix` 済みのため指摘しない）。

### カバレッジ

- 確認: `packages/core/src/adapters/cloudflare/rowRunner.ts`, `packages/core/src/adapters/cloudflare/schema/plan.ts`, `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`, `docs/runtime_cloudflare.md`（差分ハンク: `:365` / `:439` 周辺 / 12.5 / 章14）, `.thread/84/plan.md`, `.thread/84/adr.md`
- 参照（差分外）: `packages/core/src/adapters/cloudflare/alarmSchedule.ts`, `packages/core/src/adapters/cloudflare/__tests__/helpers.ts`, `.thread/84/review/triage-keys.md`
- スキップ: `.thread/84/progress.md` / `.thread/84/steps.md` / `.thread/84/testing.md` — 実測記録・手順書であり Adapter 観点の判定対象外。AC-9 が要求する「文言と実測の一致」は progress.md を読む代わりに **DO プール上で測り直して**裏を取った（上記「検証済み（実測）」）
- スキップ: `.thread/84/review/*` — レビューの中間成果物（Phase 7 で削除）

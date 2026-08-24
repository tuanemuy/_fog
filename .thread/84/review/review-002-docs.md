# レビュー 002 — Documentation / 断定の真偽

## Documentation / 断定の真偽

### 検証したこと（実測）

判定の権威を DO プール（workerd 同梱の SQLite）に置き、`.thread/84/progress.md`「ステップ5 の『置き換え文の実測』の記録」と**同じ測り方をゼロから再現した**（一時 probe を2本置き、いずれも実行後に削除済み。`git status --porcelain` が空であることを確認）。

1. **狭め方マトリクスの3行を独立に再測定** — `jobs` / `outbox_events` の両表について、`*_runnable_idx` / `*_lease_idx` を `DROP INDEX` して狭めた述語で作り直し、再武装の runnable 文（`ALARM_MINIMUM_QUERIES[0]` / `[2]`）・leased 文（`[1]` / `[3]`）・`claimCandidatesQuery(descriptor)` の3本に `EXPLAIN QUERY PLAN` を掛けた。判定条件は各アサーションの本文そのもの。**結果は progress.md の生出力と1行も違わなかった。**

   | 狭め方 | 再武装 | claim |
   |---|---|---|
   | `*_runnable_idx` → `status = 'pending'` | GREEN | RED（`*_completed_idx` へ落ちる） |
   | `*_runnable_idx` → `status IN ('pending')` | RED | RED |
   | `*_lease_idx` に `AND lease_until IS NOT NULL` | RED（leased 文） | GREEN |

2. **記録に無い綴りも追加で測り、docs `:439` と `schema/plan.ts` の残りの断定を裏取りした** — `*_runnable_idx` を**広げた**場合（`IN ('pending','<leased>','<completed>')`）は両表とも再武装・claim ともに RED、**列構成を `(next_run_at, status)` へ組み替えた**場合も両方 RED、**末尾に列を足した**場合（`(status, next_run_at, attempt)`）は両方 GREEN。**「広げる変更・列構成の組み替えは検知される」「選ばれる索引名が変わらない変更（末尾列の追加）は検知されない」という限界の記述は、claim 側についても真である。**
3. **`spec/` 不変（AC-7）** — `git status --porcelain spec/` が空。差分本文にも `spec/` のハンクが1つも無い。
4. **`spec/database/index.md` の断定が真になったこと** — `:457`（`jobs_runnable_idx` の用途「claim（実行可能集合の絞り込み）」）/ `:564`（`outbox_runnable_idx` の同型行）/ `:1026`・`:1029`（索引選択表の claim の2行）は、いずれも本文が着手前のまま残っており、上の baseline 実測（`SEARCH … USING INDEX *_runnable_idx (status=? AND next_run_at>? AND next_run_at<?)`）がそのまま裏付ける。
5. **`#84` の追跡が2箇所とも落ちたこと** — `git grep "#84\|issues/84" -- docs spec packages apps` が **0 件**（着手前は runbook `:901` / `:984`）。
6. **章全体の整合** — 7.2（`:439`–`:449`）と 12.5（`:902`–`:913`）を通読。前ラウンドで指摘された `:904` / `:907` の食い違い（走査だけが due で絞られる／ソートは実行可能集合ぶん、という修正後は偽の対比）は解消され、両方が "runnable ∧ due" に揃っている。`:906`（件数上限で有界にならない）と `:907` 末尾（1起床のコストは backlog サイズから独立ではない）は残っており、ADR-005 が禁じた「1起床のコストが独立した」は**書かれていない**。`:365` の単数形も複数形へ直っている。
7. **`.thread/84/` 成果物との突き合わせ** — progress.md の回帰記録（`jobRunner` 15 / `outboxRelay` 13 / `schema` 7）は実行して一致（5ファイル計 49 = 2 + 12 + 15 + 13 + 7）。ステップ2 の失敗出力の形（`expected 'SEARCH jobs USING INDEX jobs_complete…' to contain 'jobs_runnable_idx'`）も、リテラルを差し戻さずとも再現条件が揃った偶発的な赤で同一の文面を確認した。ADR-006 の判定表が「触らない」とした5箇所目 `alarmSchedule.ts:34-40` は据え置かれており、その射程（「冗長述語を落とした場合」）では修正後も真である。DO 統合スイート全体（17 files / 232 tests）を3回走らせて緑。

#### Blockers

- **[B-001]** 新設テストの冒頭コメントが「索引の削除・改名はこのテストではなく `schema.integration.test.ts` を赤にする」と断定しているが、**実測では両方が赤になる**
  - 場所: `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:14-16`（`… is pinned separately, by `schema.integration.test.ts` comparing the whole list of names, **so a deleted or renamed index turns that red rather than this.**`）
  - 理由 / 提案: DO プール上で `jobs_runnable_idx` を落として測ると `SEARCH jobs USING INDEX jobs_completed_idx (status=?)`、`jobs_runnable_v2` へ改名して測ると `SEARCH jobs USING INDEX jobs_runnable_v2 (…)` が返る。**どちらも `expect(plan).toContain("jobs_runnable_idx")` を満たさないので、このファイル自身が赤になる。**「that red rather than this」は測って書かれていない。しかも害が具体的で、**このテストが赤のときに削除・改名を原因候補から外す読み方**を次の読み手へ渡す — 本 Issue が潰しているのと同じ種類の誤診である。隣の `alarmSchedule.integration.test.ts:116-118` は同趣旨を「pinned separately again, by `schema.integration.test.ts` …」とだけ書いて**帰属を主張していない**ので、そちらへ揃えるか、「削除・改名では両方が赤になり、原因を名指しするのは `schema.integration.test.ts` の側である」と実測どおりに書き直す。文言だけの修正で閉じる

#### Warnings

- **[W-001]** runbook `:439` が列挙する「EQP アサーションだけが検知する変更」の3種のうち **`a deleted redundant term` は claim 側では検知されない**のに、同じ文が2本のアサーションを射程に取る形へ広げられている
  - 場所: `docs/runtime_cloudflare.md:439`
  - 理由 / 提案: 着手前は「the `EXPLAIN QUERY PLAN` assertion in `alarmSchedule.integration.test.ts`」と名指しされていたので、列挙3種は再武装4本の話だと閉じていた。今回 `an EXPLAIN QUERY PLAN assertion` へ一般化したうえで直後に「**There are two such assertions**」と続けたため、3種が両方に掛かるとも読める。claim 側の冗長述語は `next_run_at IS NOT NULL` であり、`rowRunner.integration.test.ts:88-91` は**それを落としても赤にならないように意図して**部分一致で書かれている（コメントに明記がある）。つまり「a deleted redundant term」は claim 側では偽である。列挙を「for the re-arm minima」に係る形へ戻すか、claim 側の例外を1節添えるのが提案。文の分割だけで閉じる
- **[W-002]** `claimRows` の JSDoc が `*_runnable_idx` の部分述語を `status IN ('pending','running')` と**1表ぶんだけ**書いている
  - 場所: `packages/core/src/adapters/cloudflare/rowRunner.ts:191-193`
  - 理由 / 提案: この JSDoc は descriptor で2表に共有される関数のものであり、`OUTBOX_TABLE` の実際の述語は `status IN ('pending','publishing')` である。`*_runnable_idx` とワイルドカードで主語を取りながら述語だけ `jobs` の実体を書いているので、`outbox_events` については字面が事実と合わない。`status IN ('pending','<leasedStatus>')` と descriptor の語で書けば、同じ JSDoc の1行上（`status IN ('pending', ?)`）と揃い、両表について真になる
- **[W-003]** `schema.integration.test.ts` の「どのプランになるかは `alarmSchedule.integration.test.ts` が assert する」という案内が、2本目が増えた後も1本目だけを指している
  - 場所: `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts:51-58`
  - 理由 / 提案: 段落の主語が「the Alarm's four-way minimum」に限定されているので**偽ではない**（ADR-006 の基準3「射程が再武装側に限定されているなら触らない」に当たる）。ただしこの段落の書き出しは「The three indexes per asynchronous-work table」であり、そのうち `*_runnable_idx` は本 PR 以降 claim の前提でもある。索引の一覧を読む人が最初に当たる案内がここなので、runbook `:365` を複数形へ直したのと同じ**編集上の追随**として1句添える価値がある（据え置く判断なら ADR-006 の判定表に6行目として残しておくと、将来 grep で「漏れ」として再検出されない）

#### カバレッジ

- 確認: `docs/runtime_cloudflare.md`（`:362-366` / `:435-451` / `:898-913` / 章14）, `packages/core/src/adapters/cloudflare/rowRunner.ts`, `packages/core/src/adapters/cloudflare/schema/plan.ts`, `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`, `.thread/84/plan.md`, `.thread/84/adr.md`, `.thread/84/progress.md`, `.thread/84/testing.md`, `.thread/84/steps.md`
- 参照のみ（変更対象外だが断定の真偽を突き合わせた）: `spec/database/index.md`（`:457` / `:471` / `:564` / `:1020-1035`）, `spec/testcases/async/outboxDelivery.md:14`, `spec/inventory/adapter.md`, `packages/core/src/adapters/cloudflare/alarmSchedule.ts`, `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts`
- スキップ: `.thread/84/review/*` — Phase 7 で削除されるレビューの中間成果物

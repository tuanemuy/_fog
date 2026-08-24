# レビュー 003 — Documentation / 断定の真偽

3周目。前回までの指摘を前提にせず、差分本文と実コードから独立に検証した。**疑わしい断定はすべて DO プール（workerd 同梱 SQLite）上で実測し、終了時にツリーをクリーンへ戻した**（`git status --porcelain` が空であることを確認済み。一時ファイルは残していない — 実測は `schema/plan.ts` の DDL を一時的に書き換えて既存の2本のテストを走らせる形で行い、バックアップから復元した）。

## 検証したこと（実測）

### 1. ベースライン

- `pnpm test:integration:cf .../rowRunner.integration.test.ts .../alarmSchedule.integration.test.ts` → `Test Files 2 passed (2) / Tests 14 passed (14)`
- `pnpm test:integration` 全体 → `Test Files 17 passed (17) / Tests 232 passed (232)`。`testing.md` 確認項目11 が予告した「17 files / 232 tests」と一致（AC-10 / AC-11 の統合側）

### 2. 「列構成の組み替え／部分述語を広げる変更」の帰属（runbook `:439` 末尾の新設断定の追試）

`schema/plan.ts` の DDL を1本ずつ狭義に書き換え、2本の EQP テストを同時に走らせた。判定は各アサーションの本文そのもの。

| 変更した索引と内容 | 再武装アサーション | claim アサーション |
|---|---|---|
| `jobs_runnable_idx` の列構成を `(next_run_at, status)` へ | **赤** | **赤** |
| `jobs_runnable_idx` の部分述語を `IN ('pending','running','done')` へ広げる | **赤** | **赤** |
| `jobs_lease_idx` の列構成を `(lease_until, status)` へ | **赤**（`jobs_lease_idx` → `jobs_completed_idx`） | **緑**（`Tests 1 failed \| 13 passed`。落ちたのは leased minimum の1件のみ） |
| `jobs_lease_idx` の部分述語を `IN ('running','done')` へ広げる | **赤** | **緑**（同上） |

**`*_runnable_idx` については runbook の記述どおりだが、`*_lease_idx` については claim 側は緑のままである。** → B-001 の根拠。

### 3. `spec/` 不変（AC-7）

`git status --porcelain spec/` が空。差分本文にも `spec/` のハンクが1つも無い。`spec/testcases/async/outboxDelivery.md:14` の同型の一文は着手前のまま残っており、追跡先 Issue **#87 は OPEN で実在する**（`[修正] spec/testcases/async/outboxDelivery.md の「狭める変更は検知できない」を実測形へ揃える`）。plan.md P-001 / ADR-006 / ADR-007 から辿れる形になっており、`CLAUDE.md`「乖離は閉じるか issue tracker で追跡する」を満たす。

### 4. `spec/database/index.md` の断定が真になったこと

- `:457`（`jobs_runnable_idx` の用途「claim（実行可能集合の絞り込み。`next_run_at` の昇順はこの索引では解けずソートが要る）と Alarm の張り直し」）/ `:564`（`outbox_runnable_idx` の同型行）/ `:1026`・`:1029`（索引選択表の claim の2行）— いずれも本文が着手前のまま。ベースラインの実測プラン `SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY` が、**索引の用途（実行可能集合の絞り込み）とソートが残ること**の両方をそのまま裏付ける。**訂正なしで真である。**
- `:1029` の lease 系2行（「`*_lease_idx` は Alarm の張り直しの材料であって claim の入口ではない」）も、上の実測2（lease 索引を壊しても claim 側は緑）が独立に裏付ける。

### 5. AC-8（runbook 12.5）

5点すべて満たす。(i) 導入文が `reads the due part of the runnable set and sorts it` へ、(ii) `Scanning is proportional to "runnable ∧ due"` + 索引制約の記述、(iii) `Neither is bounded by …` と `One wake-up is not independent of backlog size.` が残存、(iv) 索引名（`:913`）と裏取りの所在が同じ段落、(v) 限界2点（`:915`）。`:901` の保留文と章14 の `#84` 行は消えており、`git grep "#84\|issues/84" -- docs spec packages apps lint infra README.md CLAUDE.md` は **0 件**。`:913` の「asserts both the index name and that `next_run_at` is an index constraint」も真である（EQP の `SEARCH` 行で `next_run_at` が現れうるのは括弧内の索引制約リストだけなので、テストの部分一致は索引制約であることと同値になる）。

### 6. AC-9 の是正対象と据え置き

- `git grep "narrowing a partial predicate" -- packages apps docs` は **0 件**。索引を限定しない Limit の一文は3箇所とも消えている
- 3箇所（`schema/plan.ts:100-116` / `alarmSchedule.integration.test.ts:120-130` / `docs:443-451`）に書かれた狭め方マトリクスの3命題は、`progress.md`「ステップ5 の『置き換え文の実測』の記録」と一致し、独立の再測定でも `*_lease_idx` 行（claim 側が触らない）が再現した。「狭める変更は検知できない」も「必ず claim 側が検知する」も書かれていない
- 据え置いた5箇所目 `alarmSchedule.ts:34-40` は射程が「冗長述語を落とした場合」に限定されており、runbook `:441` の新設段落（`A deleted redundant term is the re-arm assertion's alone.`）とも整合する。**触っていないのが正しい**
- `schema.integration.test.ts:51-58` は triage で wont-fix 済みのため再指摘しない

### 7. `rowRunner.ts` の JSDoc

- `RowTableDescriptor`（`:29-37`）— `completedStatus`（`finalizeRow:343` / `pruneCompleted:382`）と `failedStatus`（`finalizeRow:343`）が**実際にバインドである**ことをコード上で確認した。「passed as bind parameters everywhere they are used」は真。補間されるのは `table` / `keyColumn` / `leasedStatus` の3つだけで、`widening any of those three` の射程も正しい
- `claimRows`（`:189-200`）— 「The CAS below keeps its `status = ?` bind: it seeks by primary key」は真（`jobs.operation_key` / `outbox_events.id` はいずれも `TEXT PRIMARY KEY`）。`*_runnable_idx` の述語を `status IN ('pending','<leasedStatus>')` と descriptor の語で書いており、2表とも真になる形（前ラウンドの1表決め打ちは解消）
- `claimCandidatesQuery`（`:148-156`）— JSDoc が `claimRows` の doc ブロックより前にあり、帰属ズレは解消されている

## Blockers

- **[B-001]** runbook `:439` の末尾「**each of those two changes turns both assertions red**」が、`*_lease_idx` について**実測で偽**である
  - 場所: `docs/runtime_cloudflare.md:439`（`… __tests__/rowRunner.integration.test.ts` for the claim `SELECT` (12.5). **Measured on the DO pool, each of those two changes turns both assertions red.**）
  - 理由: この段落の主語は「**each index**（この章の6本＝2表 × runnable / lease / completed）」であり（段落冒頭が `That each index exists and is named as declared is pinned by … schema.integration.test.ts, which compares the whole list`）、「those two changes」は直前に挙げた `a reworked column list or a widened partial predicate` である。**DO プール上で実測すると、`*_lease_idx` に対するこの2種の変更では claim アサーションは緑のままである** — `jobs_lease_idx` の列構成を `(lease_until, status)` へ組み替えた場合も、部分述語を `IN ('running','done')` へ広げた場合も、`alarmSchedule.integration.test.ts` の leased minimum 1件だけが赤になり、`rowRunner.integration.test.ts` は 2 ケースとも緑（`Tests 1 failed | 13 passed`）だった。**そもそも同じ文書の3行下の表（`:449`）が「`*_lease_idx` … green — the claim never reads this index」と書いており、`:439` は自分の表と矛盾している。** 実測で真なのは `*_runnable_idx` に限った場合だけである（同じ2種の変更を `jobs_runnable_idx` に対して行うと両方赤になることは確認した）
  - 裏取りの欠落: `.thread/84/progress.md`「列構成の組み替え・部分述語を広げる変更」節が記録しているのは **`*_runnable_idx` × claim 側だけ**であり、「both assertions」への一般化も `*_lease_idx` への適用も、progress.md のどこにも実測記録が無い。**ADR-003 が明文化した規律（「再武装側の言葉を流用せず、書く文言を先に実測し、実測出力を progress.md に残す」）が、この一文についてだけ適用されていない。** 1周目（JSDoc の帰属）・2周目（削除・改名の帰属）と同じ様式が4度目として残っている
  - 提案: 射程を `*_runnable_idx` に限定する。例: 「Measured on the DO pool, **on `*_runnable_idx`** each of those two changes turns both assertions red; **on `*_lease_idx` only the re-arm assertion does, since the claim `SELECT` never reads that index**（下の表の3行目と同じ理由）」。あわせて、書いた文言の根拠となる実測（re-arm 側 × 2種 × 2索引）を `.thread/84/progress.md` の「ステップ5 の『置き換え文の実測』の記録」節へ追記する（本レビューの実測2 がそのまま使える）。**同じ形の断定が `schema/plan.ts:93-98` と `alarmSchedule.integration.test.ts:111-114` にもあるが、そちらは「only an EQP assertion catches it / There are two」までしか言っておらず「両方が赤になる」とは書いていないので偽ではない — 是正が要るのは runbook の1文だけである**

## Warnings

- **[W-001]** runbook `:441` の行番号参照 `rowRunner.integration.test.ts:88-96` が、指している当のアサーションを含んでいない
  - 場所: `docs/runtime_cloudflare.md:441` 末尾（`… that assertion matches next_run_at as a substring rather than as the full constraint list, precisely so that losing this harmless lower bound does not turn it red (rowRunner.integration.test.ts:88-96)`）
  - 理由: 現在のファイルでは `:89` が `expect(plan).toContain(index)`、`:90` が `expect(plan).not.toContain("SCAN")` であり、**部分一致で書いた理由を述べるコメントは `:92-100`、`next_run_at` の部分一致アサーション本体は `:101-104`** である。つまり参照範囲は「部分一致で書いた」という主張とは別のアサーション2本＋コメントの前半だけを指しており、範囲の後半（実物）に届いていない。前ラウンドで `SEARCH` 行への絞り込み（`details.filter(...)`）が入って行がずれたまま、参照だけが追随していない
  - 提案: `:92-104` へ直すか、行番号を落として `rowRunner.integration.test.ts` のファイル名参照だけにする（runbook のほかの参照はファイル名止まりであり、行番号を持つのはここだけである）
- **[W-002]** 新設テストの冒頭コメントの「A *narrowed* partial predicate is shared ground too」が、続く自身の2例のうち1例と食い違う
  - 場所: `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:21-25`
  - 理由: 直前の文（削除・改名は両方が赤）を受けて「狭める変更も shared ground である」と述べているが、続く例の1つ目は「`status = 'pending'` へ狭めた場合は **caught here alone**」であり、これは shared ではない（実測でも再武装側は緑）。shared なのは2つ目（`status IN ('pending')`）だけである。この PR が是正した3箇所は「顔ぶれは**綴りに依存する**」という形で書かれており、ここだけ「shared ground である」という一段強い枕がついて、直後に自分で反証している
  - 提案: 枕を綴り依存の形へ揃える。例: 「A *narrowed* partial predicate splits by how it is spelled (measured the same way): …」。以降の2例の本文は実測どおりなので1文字も変えなくてよい

## カバレッジ

- 確認: `docs/runtime_cloudflare.md`（`:362-366` / `:435-453` / `:900-916` / 章14）, `packages/core/src/adapters/cloudflare/rowRunner.ts`, `packages/core/src/adapters/cloudflare/schema/plan.ts`, `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`, `.thread/84/plan.md`, `.thread/84/adr.md`, `.thread/84/steps.md`, `.thread/84/progress.md`, `.thread/84/testing.md`
- 参照のみ（変更対象外だが断定の突き合わせに使った）: `spec/database/index.md`（`:457` / `:471` / `:564` / `:1018-1035`）, `spec/testcases/async/outboxDelivery.md:14`, `spec/inventory/test.md:874`, `packages/core/src/adapters/cloudflare/alarmSchedule.ts`, `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts`, `vitest.config.do.ts`, `package.json`
- スキップ: `.thread/84/review/*` — レビューの中間成果物（Phase 7 で削除される）

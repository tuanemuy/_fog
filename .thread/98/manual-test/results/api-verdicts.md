# api 項目の判定 — Issue #98

観測ログは `.thread/98/manual-test/api-results.md`（サブエージェントが転記。判定なし）。判定はメインが付けた。

| 項目 | 対応 AC | 判定 | 根拠（観測） |
|---|---|---|---|
| 1. 静的ゲートと自動テストの通過 | AC-5/6/7/8/9/10 | **PASS** | `cf:types` / `typecheck` / `lint` / `format:check` / `test` すべて exit 0。unit 1379 passed / integration 585 passed。TS2578 なし（AC-7 の `@ts-expect-error` は使用済みのまま）。`git status --porcelain packages/core/src/application` は空 |
| 2. 発行 SQL に `body` が現れず、プランが索引を選ぶ | AC-5/6/8/9 | **PASS** | document 41 / memo 32 / knowledgeReads 28 すべて failed 0・skipped 0。SQL 固定・`EXPLAIN QUERY PLAN` 固定・スキーマ CHECK 固定・N+1 不在の4種が実在。`docs_topic_active_idx` を名指しするアサーション（`documentRepository.integration.test.ts:498,516`）が緑 = 実測どおり索引が選ばれている |
| 3. 旧メソッドがポートと spec から消えている | AC-2/3/4/11 | **PASS** | ポートの0件ゲート2本とも0ヒット。据え置き（`listActiveByTopic` 単数形 / `findRevision` / memo 側 `listByIdsIncludingTrashed`）は存在。spec 件数 0/8/9/17、`spec/domains/index.md` 単体 1/1/1/0 — すべて AC-4 の期待値と一致 |
| 4. `apps/web` 無差分・`#98` の Limit 記述の消失 | AC-10/13 | **PASS** | `git diff --stat main -- apps/` 空、`grep -rn "#98" packages apps spec docs` 0件 |
| 5. フォローアップの起票が残っている | AC-12/14 | **PASS** | #113 が存在し本文に P-07 / P-08 / P-09 と `TopicRepository.listByIds` を含む。#98 のコメントに #113 の記載。#6 のコメントに規約と spec パス7件（`spec/domains/knowledge.md:491` を含む）の列挙 |
| E5. 本文が `MemoBody` の制約を満たさない行 | AC-8 | **PASS**（手順書を訂正のうえ） | `memoRepository.integration.test.ts:617` の `it("reads past a body no MemoBody could hold, which findRevision cannot")` が「射影読みは成功」「`findRevision` は `DataIntegrityError`」の**両方**を検証していて緑。当初の手順書は独立した `it` 2本を期待していたが、対比そのものが1ケースなので手順書側の記述が誤り。testing.md を訂正した（**手順書起因** — 検証サイクルは消費せず、Phase 3 への戻りも不要） |

**api 項目 6件: PASS 6 / FAIL 0**

# レビュー5周目 — Documentation / 断定の真偽

### Documentation / 断定の真偽

#### Blockers

なし

#### Warnings

なし

---

## 検証の内容

### 1. runbook 7.2 の表（11行）を全行実測した

`schema/plan.ts` の DDL、`alarmSchedule.ts` の再武装文、`rowRunner.ts` の claim 文を1シナリオずつ書き換え、`rowRunner.integration.test.ts` と `alarmSchedule.integration.test.ts` の2ファイルを走らせた（ベースライン `Test Files 2 passed (2) / Tests 14 passed (14)`）。**11行すべてが表のセルと一致した。**

| # | 表の行（Index / Change） | 表のセル（再武装 / claim） | 実測で赤になったテスト | 判定 |
|---|---|---|---|---|
| 1 | `*_runnable_idx` / 列構成を `(next_run_at, status)` へ | red / red | claim 2本 + 再武装 runnable 2本（4 failed \| 10 passed） | 一致 |
| 2 | `*_runnable_idx` / 部分述語の拡大 | red / red | 同上（4 failed \| 10 passed） | 一致 |
| 3 | `*_runnable_idx` / `status = 'pending'` へ狭める | green / red | claim 2本のみ（2 failed \| 12 passed） | 一致 |
| 4 | `*_runnable_idx` / `status IN ('pending')` へ狭める | red / red | claim 2本 + 再武装 runnable 2本（4 failed \| 10 passed） | 一致 |
| 5 | `*_runnable_idx` / 末尾列の追加 | green / green | なし（14 passed） | 一致 |
| 6 | `*_runnable_idx` / 再武装の runnable 文が冗長 `IN` 項を落とす | red / green | 再武装 runnable 2本のみ（2 failed \| 12 passed） | 一致 |
| 7 | `*_runnable_idx` / claim が `next_run_at IS NOT NULL` を落とす | green / green | なし（14 passed） | 一致 |
| 8 | `*_lease_idx` / 列構成を `(lease_until, status)` へ | red / green | 再武装 leased 2本のみ（2 failed \| 12 passed） | 一致 |
| 9 | `*_lease_idx` / 部分述語の拡大 | red / green | 同上（2 failed \| 12 passed） | 一致 |
| 10 | `*_lease_idx` / `AND lease_until IS NOT NULL` を足す | red / green | 同上（2 failed \| 12 passed） | 一致 |
| 11 | `*_lease_idx` / 末尾列の追加 | green / green | なし（14 passed） | 一致 |

**両列が緑になる3行（5 / 7 / 11）は、並行セッションによる `git checkout` の巻き込みで偽の緑になっていないことを確かめるため、書き換えの有無をテスト実行の前後に `grep -c` で数えたうえで再実行した**（前後とも書き換えが残っていることを確認済み）。したがって表直後の「両列が緑なのは3行だけで、他の8行はどちらかが赤である」という表の読みも実測どおりである。

セル内の理由づけも実測と一致する:

- 行3の claim 側「falls to `*_completed_idx`」→ 実測の受領値は `SEARCH jobs USING INDEX jobs_completed_idx (status=?)`
- 行4の再武装側「SQLite は等値から1要素の `IN` を導出しない」→ 再武装 runnable 文が赤（受領値は `*_completed_idx`）
- 行6の再武装側「構文的に述語を満たすものが残らず `*_completed_idx` へ落ちる」→ 受領値 `SEARCH jobs USING INDEX jobs_completed_idx (status=?)` / `SEARCH outbox_events USING INDEX outbox_completed_idx (status=?)` を単独で再実測して確認
- 行7の claim 側「`next_run_at` を完全な制約リストではなく部分一致で見ているので落ちない」→ 緑

**すべてのシナリオで `git checkout` により元へ戻し、最終的な作業ツリーが clean であることを確認した**（`git status --porcelain` が空。一時スクリプトは scratchpad に置き、削除済み）。

### 2. 表の外に「検知性質の断定」が残っていないか（ADR-009）

7.2 節（`:418`–`:461`）の散文を全文読み、表の外に「どちらのアサーションが赤になるか」を述べる文が無いことを確認した。

- `:437`「Dropping either mechanism costs a plan, not an answer … falls back to `*_completed_idx`」— アサーションの顔ぶれを述べていない。かつ実測と一致する（行6 = 冗長 `IN` 項の削除、行8 = lease の先頭列の喪失、いずれも受領値が `*_completed_idx`）
- `:439`「What only an `EXPLAIN QUERY PLAN` assertion catches is … a reworked column list or a *widened* partial predicate」— 「2本のうちどちらか」を述べていない。かつ列挙された2種の変更種別は表の4行（1 / 2 / 8 / 9）で実測済み。**この文が名指す削除・改名についても、cf 統合スイート全体で実測し、`schema.integration.test.ts` が赤になることを確認した**
- `:441` の運用規則文、`:455` の表の読み、`:457` の Limits — いずれも表を越えた一般化をしていない

`git grep -n -i -E "EXPLAIN QUERY PLAN|EQP|only thing that (notices|detects|catches)|is not (caught|detected)|narrow"` をリポジトリ全体（`docs` / `packages` / `apps` / `spec` / `infra` / `lint`）に掛け、**改訂対象から漏れた断定は無い**ことを確認した。ヒットしたのは次のとおりで、すべて是正済みか射程内で真である。

| 箇所 | 判定 |
|---|---|
| `docs/runtime_cloudflare.md:365` | 複数形へ是正済み。`vitest.config.do.ts` に `persist` キーが無いことを実ファイルで確認 |
| `docs/runtime_cloudflare.md:439` / 表 / `:457` | 上記のとおり |
| `docs/runtime_cloudflare.md:921`（12.5） | 索引名 + 支えるアサーションを名指す。ADR-009 の射程外（7.2 に限る）であり AC-8 (iv) が要求する形そのもの |
| `packages/core/src/adapters/cloudflare/alarmSchedule.ts:34-40` | 射程が「冗長述語を落とした場合」に限定。行6 の実測（再武装 EQP のみ赤・claim 緑・挙動ケース緑）と一致 → 触らないという ADR-006 の判定は正しい |
| `packages/core/src/adapters/cloudflare/rowRunner.ts:197` | 「気づくのは `rowRunner.integration.test.ts` の EQP アサーションだけ」— **リテラルをバインドへ戻して cf 統合スイート全体（17ファイル / 232テスト）を走らせ、赤になったのがこの2ケースだけであることを実測した**（`Tests 2 failed \| 230 passed`）。さらにその赤が `Wrong number of parameter bindings for SQL query.` であることも確認 → テスト側コメント（`:36-42`）の読み方の断定も真 |
| `__tests__/alarmSchedule.integration.test.ts:111-146` | 射程が「4本の再武装 minima」に限定され、綴り依存のマトリクスが実測（行3 / 4 / 10）と一致 |
| `__tests__/rowRunner.integration.test.ts:11-55` | 削除・改名の帰属を実テストで裏取り（下記）。狭め方の分岐も行3 / 4 と一致 |
| `packages/core/src/adapters/cloudflare/schema/plan.ts:93-120` | 3つの箇条書きが行3 / 4 / 10 と一致。Limits も一致 |
| `spec/testcases/async/outboxDelivery.md:14` | 未変更。ADR-006 / P-001 / #87 の判定どおり（AC-7 が優先） |

`rowRunner.integration.test.ts:14-20` の「削除・改名は `schema.integration.test.ts` も本テストも赤にし、原因を名指せるのは前者だけ」を、probe ではなく実テストで裏取りした:

```
A: runnable 索引を削除 → claim 2本 + 再武装 runnable 2本 + schema 2本が赤（6 failed | 15 passed）
   Received: "SEARCH jobs USING INDEX jobs_completed_idx (status=?)"
B: *_runnable_v2 へ改名 → 同じ6本が赤（6 failed | 15 passed）
   Received: "SEARCH jobs USING COVERING INDEX jobs_runnable_v2 (status=?)"
```

「削除ではプランが `*_completed_idx` へ落ち、改名では新しい名前を名乗る」というコメントの断定どおりである。

### 3. progress.md の記録と、書かれた文言の突き合わせ

- 「ステップ2 の『赤の確認』の記録」— 失敗出力・失敗理由（`*_completed_idx` が返る）・ステップ3 後の緑、AC-5 の3点をすべて含む。上記の再現実測と一致
- 「ステップ5 の『置き換え文の実測』の記録」（狭める3行）/ 3周目追記（列構成・拡大の4行）/ 4周目追記（冗長項・末尾列の4行）— **合計11行が 7.2 の表の11行と1対1で対応し、行の欠けも余りも無い。** 11行すべてを本レビューで独立に再実測し、全行が再現した
- 4周目追記「削除した散文が名指ししていた項は冗長な項ではなかった」— 表の行6が `AND status = 'pending'` ではなく `IN` 項を名指していることと整合する
- **逆向き（裏付けの無い断定）も探したが、コード・docs に書かれた検知性質の断定で progress.md（および本レビューの実測）に対応が無いものは見つからなかった**

### 4. AC-7 / AC-8 / AC-9 / スコープ

- **AC-7**: `git status --porcelain spec/` は空。`git diff main...HEAD --stat` の24ファイルに `spec/` は1件も無い。**`spec/` は1文字も動いていない**
- **AC-8**: (i) `:912`「reads the due part of the runnable set」/ (ii) `:914` リテラルと索引制約 / (iii) `:915`–`:917` の結論（ソートは件数上限で有界にならない・1起床は backlog から独立ではない）が残存 / (iv) `:921` に索引名と `rowRunner.integration.test.ts` が同じ場所にある / (v) `:923` に限界2点（SQLite バージョン依存・空 DO / `sqlite_stat1` 無し）。`:901` の保留文と章14 の `#84` 行は削除済み。`git grep "#84"` は docs / spec / packages / apps に0件
- **AC-9**: 「only」4箇所（`:365` / `:439` / `alarmSchedule.integration.test.ts:111` / `schema/plan.ts:93`）と Limit の一文3箇所すべてが是正済み。3命題（(i) `= 'pending'` 形 → claim だけが赤 / (ii) `IN ('pending')` 形 → 両方赤 / (iii) `*_lease_idx` に項を足す → 再武装だけが赤）は本レビューの実測（行3 / 4 / 10）と一致し、「狭める変更は検知できない」も「必ず claim が検知する」も書かれていない
- **`spec/database/index.md` の断定が真に戻ったこと**: `:457` / `:564` / `:1026` / `:1029` の「claim（実行可能集合の絞り込み）」は、実測プラン `SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>? AND next_run_at<?)` で真。併記された「`next_run_at` の昇順はこの索引では解けずソートが要る」も `USE TEMP B-TREE FOR ORDER BY` が出ているので真のまま。`:1032`（再武装の発行形）も行6 の実測どおり真
- **スコープ越え無し**: コード側の差分は `rowRunner.ts` の文の切り出しと JSDoc、`schema/plan.ts` と `alarmSchedule.integration.test.ts` のコメントのみ。DDL は1文字も動いていない（AC-6 の `leasedStatus` の2値 union も維持され、`completedStatus` / `failedStatus` は `finalizeRow` / `pruneCompleted` の両方でバインドのままであることを確認 → `RowTableDescriptor` JSDoc の「補間は3つだけ」という断定も真）

## カバレッジ

- 確認: `docs/runtime_cloudflare.md`, `packages/core/src/adapters/cloudflare/rowRunner.ts`, `packages/core/src/adapters/cloudflare/schema/plan.ts`, `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`, `.thread/84/plan.md`, `.thread/84/adr.md`, `.thread/84/progress.md`, `CLAUDE.md`, `spec/database/index.md`, `spec/async/index.md`（該当分）, `spec/testcases/async/outboxDelivery.md`, `spec/inventory/adapter.md`（該当分）, `packages/core/src/adapters/cloudflare/alarmSchedule.ts`, `packages/core/src/adapters/cloudflare/__tests__/helpers.ts`, `vitest.config.do.ts`
- スキップ: `.thread/84/review/*` — レビューの中間成果物（Phase 7 で削除）
- スキップ: `.thread/84/steps.md`, `.thread/84/testing.md` — 本観点の対象（docs / コードの断定）ではなく、内容は plan.md / adr.md / progress.md で代替確認済み

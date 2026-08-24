# Documentation / 断定の真偽

観点: この PR が書いた／書き換えた／あえて残した断定の一つ一つが真か。疑わしいものは DO プール（workerd 同梱の SQLite）上で実測して確かめた。

## 実測でこの PR の断定が真だと確認できたもの

一時 probe（`__tests__/zzprobe84.integration.test.ts`）を置いて DO プール上で計測し、**記録後に削除した**（`git status --porcelain` 清浄を確認済み）。得られたプランは次のとおりで、**`.thread/84/progress.md` の生の出力・マトリクスと1セルも食い違わなかった**。

```
== baseline ==
  jobs   claim   :: SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY
  outbox claim   :: SEARCH outbox_events USING INDEX outbox_runnable_idx (status=? AND next_run_at>? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY
  rearm[0] j-run :: SEARCH jobs USING COVERING INDEX jobs_runnable_idx (status=?)
  rearm[1] j-lea :: SEARCH jobs USING COVERING INDEX jobs_lease_idx (status=?)
== runnable narrowed to status = 'pending' ==
  jobs   claim   :: SEARCH jobs USING INDEX jobs_completed_idx (status=?) | USE TEMP B-TREE FOR ORDER BY     ← claim 赤
  rearm[0] j-run :: SEARCH jobs USING COVERING INDEX jobs_runnable_idx (status=?)                            ← 再武装 緑
== runnable narrowed to status IN ('pending') ==
  jobs   claim   :: SEARCH jobs USING INDEX jobs_completed_idx (status=?) | ...                              ← claim 赤
  rearm[0] j-run :: SEARCH jobs USING INDEX jobs_completed_idx (status=?)                                    ← 再武装 赤
== lease narrowed with AND lease_until IS NOT NULL ==
  jobs   claim   :: SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>? AND next_run_at<?) ← claim 緑
  rearm[1] j-lea :: SEARCH jobs USING INDEX jobs_completed_idx (status=?)                                    ← 再武装 赤
```

`outbox_events` 側も同一の形（progress.md の記載どおり「両表で完全に一致」）。したがって次はすべて**真**である。

- `docs/runtime_cloudflare.md:904` / `:911` の「走査は `runnable ∧ due` に比例」「索引は `*_runnable_idx`」「`next_run_at` が索引制約」
- `schema/plan.ts:100-116` / `docs/runtime_cloudflare.md:444-450` / `alarmSchedule.integration.test.ts:120-131` の**狭め方マトリクス3命題**（3箇所とも実測と一致。「狭める変更は検知できない」も「必ず claim 側が検知する」も書かれていない）
- `rowRunner.ts:172-182` の「バインドへ戻すと `*_completed_idx` へ静かに落ち `next_run_at` が残余述語になる」
- `docs/runtime_cloudflare.md:915` の限界2点（バージョン依存／空の DO・`sqlite_stat1` 無し）。`initialiseBucket` は行を1件も入れずに測っているので条件記述も正しい

そのほか機械的に確認したもの。

- **AC-7**: `git status --porcelain spec/` が空、差分一覧にも `spec/` が1件も無い。**`spec/` は1文字も動いていない**
- `spec/database/index.md:457` / `:564` / `:1026` / `:1029`（および `outbox_*` の同型行）は、この変更後**訂正なしで真**になっている（claim が `*_runnable_idx` で実行可能集合を絞る、という側に立っている）
- **AC-8**: 章14 の `#84` 行は消えており、`git grep "#84\|issues/84" -- docs packages apps spec README.md CLAUDE.md lint infra` が **0 件**。`:896`/`:897` の結論（件数上限で有界にならない／1起床は backlog から独立でない）は残っている
- **AC-9 の「only」4箇所・Limit の一文3箇所**: `git grep "narrowing a partial predicate" -- packages apps docs` が **0 件**。据え置き対象の `alarmSchedule.ts:34-40` は射程が「冗長述語を落とした場合」に限定されており、実測でもその場合に再武装アサーションだけが落ちるので**真のまま**（触っていないのが正しい）
- **AC-6**: `leasedStatus: "running" | "publishing"` のまま、実体は `JOBS_TABLE` / `OUTBOX_TABLE` の2定数のみ
- `schema.integration.test.ts:52-58` の「which plan each statement actually gets is asserted in `alarmSchedule.integration.test.ts`」は主語が Alarm の4本に限定されているので**偽になっていない**（漏れではない）
- **progress.md の回帰記録**（jobRunner 15 / outboxRelay 13 / schema 7 / alarmSchedule 12）を再実行して **4 files / 47 tests passed** を確認。記録どおり
- `rowRunner.integration.test.ts` 単体実行も緑（2 tests passed）

## Blockers

- **[B-001]** `claimRows` の JSDoc が**関数に付いていない**。この PR が `claimCandidatesQuery` を `claimRows` の JSDoc とその宣言の**あいだ**に差し込んだため、AC-13 が要求した記述を含む doc ブロック全体が宙に浮き、`claimRows` は doc コメントを1つも持たない export になった。
  - 場所: `packages/core/src/adapters/cloudflare/rowRunner.ts:147-185`（宙に浮いたブロック）／`:186-195`（`claimCandidatesQuery` の JSDoc と宣言）／`:201`（`claimRows` の宣言）
  - 理由: TypeScript の checker で実測した結果、`claimRows` の documentation comment は**長さ 0**、`claimCandidatesQuery` は直前の1ブロックだけを拾う。つまり (i) AC-13 が「`claimRows` の JSDoc が述べている」と要求した「リテラルでなければならない理由／検知するのは `rowRunner.integration.test.ts` だけ」は、**`claimRows` の JSDoc としては存在しない**（エディタのホバーにも API ドキュメントにも出ない）。(ii) 同時に、そのブロックの1行目「Claims up to `limit` runnable rows inside one `transactionSync`.」が `claimCandidatesQuery`（文字列を返すだけで claim も transaction もしない）の直上に立つ形になり、**位置が語る断定のほうが偽**になっている。CLAUDE.md「Library-level JSDoc on exported APIs is welcome」に対しても、export された関数の唯一の説明を落としている。
  - 提案: `claimCandidatesQuery` とその JSDoc を `claimRows` の doc ブロック**より前**（例: `updateMatchedRow` の直後）へ移し、`claimRows` の doc ブロックが `claimRows` の宣言に隣接する状態へ戻す。移動後に `claimRows` の doc が空でないことを確認する（`ts.getSymbolAtLocation(...).getDocumentationComment(checker)` で機械的に見られる）。

- **[B-002]** plan.md が PR 提出時の義務として課した「`spec/` 側整備の Issue 起票」が**行われていない**。結果として、実測で偽と確認できる断定が `spec/` に残ったまま、追跡先がリポジトリのどこにも無い。
  - 場所: `.thread/84/plan.md:75`（引き継ぎ）／ 対象は `spec/testcases/async/outboxDelivery.md:14`
  - 理由: `gh issue list --state all` に該当 Issue は無く（最新は #84）、PR 本文にも起票への言及が無い。一方で `spec/testcases/async/outboxDelivery.md:14` の「**部分述語を狭める変更だけは検知できない** — 文が `AND status='pending'` を綴るので…」は、**私の実測で偽**である（`*_lease_idx` を狭めた場合と `*_runnable_idx` を `IN ('pending')` へ狭めた場合、`TC-outboxDelivery-006` のアサーション自身が赤になる）。この PR は同じ文言をコード／docs の3箇所で実測形へ直したので、**同一リポジトリ内で spec だけが古い断定を保持する状態**が確定した。`CLAUDE.md`「A gap where the code has not caught up with a documented rule is closed, or tracked on the issue tracker — never recorded in the docs」に対し、現状この乖離は `.thread/84/plan.md` と `adr.md` ADR-006 という**成果物の中にしか記録されていない**。AC-7 により spec を触らない判断そのものは正しいので、閉じ方は起票しか無い。
  - 提案: PR をマージする前に Issue を1件起票する（内容: `spec/testcases/async/outboxDelivery.md:14` の Limit の一文を、コード側と同じ実測形＝「検知するアサーションの顔ぶれは狭め方の綴りに依存する」へ揃える。#68 の台帳総数の乖離とは別物）。起票後、`.thread/84/plan.md` の P-001 と `adr.md` ADR-006 の表からその Issue 番号を辿れるようにする。

## Warnings

- **[W-001]** 新設テストの冒頭の「only」が、この PR 自身が測ったこと・隣のテストが書いていることと食い違う。
  - 場所: `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:10-11`（"This is the only thing that detects the claim `SELECT` losing `*_runnable_idx`."）
  - 理由: 索引が削除・改名された場合も claim はこの索引を失うが、それは `schema.integration.test.ts` が名前の全一覧比較で落とす。さらにこの PR 自身のマトリクスによれば、`*_runnable_idx` を `IN ('pending')` の綴りへ狭めた変更では `alarmSchedule.integration.test.ts` も同時に赤になる（私の実測でも再現）。隣の `alarmSchedule.integration.test.ts:110-116` は同じ「only」に対して**「index names and their count alone を保ったまま」という射程**と**「名前の実在は `schema.integration.test.ts` が別に留める」という併記**を付けているのに、新設側にはどちらも無い。steps.md が要求した文言は「claim の `SELECT` の**プラン**についての唯一の検知手段」であり、書かれた「losing `*_runnable_idx`」はそれより広い。
  - 提案: 隣のファイルと同じ射程を付ける。例: 「名前と本数を保ったまま claim の**プラン**が `*_runnable_idx` を外れる変更を検知するのはこれだけである。索引の削除・改名は `schema.integration.test.ts` が落とす」。

- **[W-002]** 12.5 に「the claim stays proportional to the backlog」が改訂されずに残っており、3行上の新しい bullet と語の使い方が食い違う。
  - 場所: `docs/runtime_cloudflare.md:907`（対比先は `:904`「Scanning is proportional to "runnable ∧ due"」）
  - 理由: 本文書は「backlog」を**溜まった `outbox_events` 行そのもの**の意味で使っている（`:303` / `:348` / `:525` 8.3「Watching the backlog」）。その語義で読むと、backoff で `next_run_at` が未来へ押された行が大量にある DO では走査もソートも backlog に比例しなくなったので、この一文は**この PR によって偽になった側**である。AC-8 (iii) が残すよう求めたのは `:897` の結論文（`One wake-up is not independent of backlog size.`）であって、`:907` の「proportional to the backlog」という**より強い形**ではない。ADR-005 が「非対称なのは『修正で何が変わったか』であって修正後の状態ではない」と書いた線とも、この一文だけがずれている。
  - 提案: `:907` を `:904` と同じ語へ揃える（例: 「the claim stays proportional to the due part of the backlog」）。結論文 `:897` はそのままでよい。

## カバレッジ

- 確認: `.thread/84/adr.md`, `.thread/84/plan.md`, `.thread/84/progress.md`, `.thread/84/steps.md`, `.thread/84/testing.md`, `docs/runtime_cloudflare.md`, `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts`, `packages/core/src/adapters/cloudflare/rowRunner.ts`, `packages/core/src/adapters/cloudflare/schema/plan.ts`
- スキップ: なし

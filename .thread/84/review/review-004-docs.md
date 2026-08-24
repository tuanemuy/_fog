# レビュー 004 — Documentation / 断定の真偽

4周目。前回までの指摘を前提にせず、差分本文と実コードから独立に検証した。**検知性質の断定はすべて DO プール（workerd 同梱 SQLite）上で自分で実測し直し、終了時にツリーをクリーンへ戻した**（`git status --porcelain` が空であることを確認済み。一時スクリプトはスクラッチパッドに置き、リポジトリには1ファイルも作っていない）。

## 実測したこと

**測り方:** `schema/plan.ts` の DDL（または `alarmSchedule.ts` / `rowRunner.ts` の文）を1シナリオずつ書き換え、`rowRunner.integration.test.ts` と `alarmSchedule.integration.test.ts` の2ファイルを同時に走らせた。判定は各アサーションが実際に赤になるかどうかそのもの。**各シナリオの実行後に `git checkout` で元へ戻し、最後に `git status --porcelain` が空であることを確認した。** ベースライン `Test Files 2 passed (2) / Tests 14 passed (14)`。

### 1. runbook 7.2 の表（7行）— 7行とも再現した

```
=== S1 *_runnable_idx 列構成を (next_run_at, status) へ ===
  × claim jobs / claim outbox / rearm runnable jobs / rearm runnable outbox   → Tests 4 failed | 10 passed
=== S2 *_runnable_idx 部分述語を広げる ===
  × claim jobs / claim outbox / rearm runnable jobs / rearm runnable outbox   → Tests 4 failed | 10 passed
=== S3 *_runnable_idx を status = 'pending' へ狭める ===
  × claim jobs / claim outbox のみ（alarmSchedule は 12 passed）             → Tests 2 failed | 12 passed
=== S4 *_runnable_idx を status IN ('pending') へ狭める ===
  × claim jobs / claim outbox / rearm runnable jobs / rearm runnable outbox   → Tests 4 failed | 10 passed
=== S5 *_lease_idx 列構成を (lease_until, status) へ ===
  × rearm leased jobs / rearm leased outbox のみ（rowRunner は 2 passed）     → Tests 2 failed | 12 passed
=== S6 *_lease_idx 部分述語を広げる ===
  × rearm leased jobs / rearm leased outbox のみ（rowRunner は 2 passed）     → Tests 2 failed | 12 passed
=== S7 *_lease_idx に AND lease_until IS NOT NULL を足す ===
  × rearm leased jobs / rearm leased outbox のみ（rowRunner は 2 passed）     → Tests 2 failed | 12 passed
```

**7行とも `docs/runtime_cloudflare.md:445-453` の表のセルと一致した**（`jobs` / `outbox_events` で完全に同一。表の直後の「No row above is green in both columns.」も成り立つ）。表のセル内の因果の注記（S3 の「the runnable minimum spells that same term」／S4 の「SQLite does not derive the one-element `IN` from the equality」／S7 の「the leased minimum spells the predicate's only term」）も、失敗した／しなかったアサーションの顔ぶれと矛盾しない。**`.thread/84/progress.md` の「ステップ5」節（3行）と「追記（レビュー3周目）」節（4行）を合わせた7行とも、1セルも食い違わない。**

### 2. 索引の削除・改名（`rowRunner.integration.test.ts:16-21` の帰属の裏取り）

```
=== *_runnable_idx を削除 ===
  × claim jobs / claim outbox + schema.integration.test.ts 7 ケース全滅  → Tests 9 failed (9)
=== *_runnable_idx を *_runnable_v2 へ改名 ===
  × claim jobs / claim outbox（'SEARCH jobs USING INDEX jobs_runnable…' to contain 'jobs_runnable_idx'）
  × schema の索引名一覧2ケース                                          → Tests 4 failed | 5 passed
```

**削除・改名とも「`schema.integration.test.ts` **と本テストの両方**が赤になる」— テストコメントの記述どおり**（原因を名指しするのは名前一覧を比較する側だけ、という併記も正しい）。

### 3. 冗長述語の削除（7.2 の新設段落 `:441` の裏取り）

```
=== A: 再武装の runnable 文から `AND status = 'pending'` を落とす ===
  × rearm runnable jobs / rearm runnable outbox のみ（rowRunner は 2 passed）  → Tests 2 failed | 12 passed
=== B: claim の文から `AND next_run_at IS NOT NULL` を落とす ===
  （赤なし）                                                                  → Tests 14 passed (14)
```

A・B とも `:441` の本文の記述と一致する。ただし **B は「どのアサーションも赤にならない」ケースであり、`:441` の見出し文の射程はそこまで届いていない**（W-001）。

### 4. 機械的に確認したもの

- **AC-7:** `git status --porcelain spec/` が空。`git diff --stat main...HEAD -- spec/` も空。**`spec/` は1文字も動いていない。**
- **`spec/database/index.md` の断定が訂正なしで真になったこと:** `:457`（`jobs_runnable_idx` の用途「claim（実行可能集合の絞り込み。`next_run_at` の昇順はこの索引では解けずソートが要る）と Alarm の張り直し」）/ `:564`（`outbox_runnable_idx` の同型行）/ `:1026`・`:1029`（索引利用表の claim の2行）。ベースラインのプラン `SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>? AND next_run_at<?) | USE TEMP B-TREE FOR ORDER BY` が、絞り込みも「ソートが要る」の側も同時に裏付ける。**`outbox_*` の同型行も同じ。**
- **AC-8:** 12.5 は (i) 導入文が「the due part of the runnable set」、(ii) 走査が `*_runnable_idx` により `next_run_at` を索引制約として効かせる形、(iii) `:912`（件数上限で有界にならない）と「One wake-up is not independent of backlog size.」が残存、(iv) 索引名と支えるアサーション（`rowRunner.integration.test.ts`）が同じ場所、(v) 限界2つ並記 — の5点をすべて満たす。`:901` の保留文は消え、`git grep "#84\|issues/84" -- docs spec packages apps README.md CLAUDE.md lint infra` が **0 件**（章14 の行も消えている）。
- **AC-9 の是正漏れ:** `git grep "narrowing a partial\|narrowed predicate stays" -- packages apps docs spec lint infra` が **0 件**。「only / 唯一」を持つ箇所をリポジトリ全体で洗い、EQP に関わるのは 4 箇所（`alarmSchedule.integration.test.ts:111` / `rowRunner.integration.test.ts:11` / `alarmSchedule.ts:38` / `schema/plan.ts:95`）+ runbook `:365` / `:439` / `:919`。**`alarmSchedule.ts:38` は射程が「冗長述語を落とした場合」に限定されており、実測 3-A でその場合に落ちるのは再武装アサーションだけなので真のまま**（触っていないのが正しい）。`schema.integration.test.ts:51-58` は `triage-keys.md` の wont-fix 済みなので再指摘しない。
- **`ANALYZE` の不在:** `git grep ANALYZE -- packages apps infra` はテストのコメント1件のみ。「nothing in this repository runs `ANALYZE`」（`:921`）は真。
- **空の DO で測っている条件:** 両アサーションとも `initialiseBucket(nextBucket())` を使い、行を1件も挿入していない（`helpers.ts:60-74` は migration gate を回すだけ）。「both assertions measure an empty DO with no `sqlite_stat1`」（`schema/plan.ts:119-122` / runbook `:455`）は真。
- **`schema.integration.test.ts` が索引の**名前だけ**を比較していること**（`indexesOf` は `sqlite_master.name` のみ）。したがって「列構成の組み替え・部分述語の拡大は名前と本数を保つので EQP アサーションしか捕まえない」（runbook `:439` / `schema/plan.ts:93-98`）は真。
- **補間される field の実際の範囲:** `${descriptor.…}` の出現は `table` / `keyColumn` / `leasedStatus` の3つだけ（`rowRunner.ts:158,159,219,220,266,268,298,300,341,342,376-378`）。`completedStatus` / `failedStatus` はバインド。`RowTableDescriptor` の JSDoc の「those three」と「`completedStatus` and `failedStatus` are passed as bind parameters everywhere they are used」は真。
- **`rowRunner.ts:190-201` の JSDoc の断定**（バインドへ戻すと `*_completed_idx` へ静かに落ち `next_run_at` が残余述語になる／検知するのは `rowRunner.integration.test.ts` だけ）は、progress.md ステップ2 の赤の出力と一致し、他に測っているテストは存在しない。
- **runbook `:919` の「asserts both the index name and that `next_run_at` is an index constraint」**は、`searchLines` を期待索引名の `SEARCH` 行に限定したうえで `next_run_at` を部分一致で見る実装と一致する（EQP の `SEARCH … USING INDEX <name> (…)` の行で列名が現れうるのは制約リストの中だけなので、断定は弱すぎない）。

## Blockers

- **[B-001]** 7.2 の運用規則の一文（`docs/runtime_cloudflare.md:443`）が、**同じ節の2行上にある自分自身の段落によって偽になっている**
  - 場所: `docs/runtime_cloudflare.md:443`（「**This section states which assertion catches what only as a cell of the table below. A kind of change with no row there is unmeasured, and nothing here asserts anything about it.**」）／原因は `:441`（「**A deleted redundant term is the re-arm assertion's alone.** …」の段落）
  - 理由: `:443` は2つのことを断定している。(1) 「この節は**どのアサーションが何を検知するかを表のセルとしてのみ**述べる」、(2) 「表に行の無い変更種別は**未実測**であり、この節はそれについて**何も主張していない**」。**どちらもこの PR 自身が置いた `:441` によって偽である。** `:441` は「a deleted redundant term」という**表に行の無い変更種別**について、散文で、しかも2本のアサーションのどちらが検知するかまで名指しで述べている（「the re-arm assertion's alone」「deliberately outside the claim assertion's scope」）。そのうえ、この種別は**未実測ではない** — 私の実測3（A / B）で両側とも再現したし、claim 側は `.thread/84/progress.md`「レビュー2周目の実測 / 冗長述語の削除」に記録がある。
  - 影響: これは語の選び方の粗ではなく、**ADR-009 が「3ラウンド連続で同じ失敗を繰り返したので、注意ではなく形式で閉じる」として導入した規則そのものが、導入したコミットの中で既に破れている**という事実である。ADR-009 の Decision は「表の直前に運用規則を1行置き、行の無い種別について散文が何も主張していないことを明示する」と書いており、その1行が現に嘘になっている。ADR-009 自身が「限界: この規律を機械的に検知するものは無い。7.2 に散文の断定が再び生えたことは、レビューで読まれて初めて分かる」と書いているとおり、**読んで見つけるしかない類の破れがまさに1件ある。** 次の読み手は「行が無い＝未実測＝何も書かれていない」という規則を信じて 7.2 を読むので、`:441` の帰属を規則の例外なのか規則の失効なのか判断できない。また `CLAUDE.md`「乖離を docs に記録しない」に対しても、自分の形式を偽って記述した節が残る。
  - なお **`:441` の内容そのものは真である**（実測3 で確認）。偽なのは「この節には表の外に断定が無い」という自己記述のほうである。
  - 提案: どちらか一方に寄せる。(a) `:443` の射程を**索引定義の変更に限定**する（「For changes to an index definition, this section states which assertion catches what only as a cell of the table below. …」）。「a deleted redundant term」は**索引ではなく文への変更**であり、`Index × Change` を軸に持つ表では原理的にセルにできない以上、規則の側を index-definition change に限るのが素直である。(b) あるいは `:441` を表の**後ろ**（Limits の直前）へ移し、`:443` を「表より下では index 定義以外の変更について述べる」と明示する。いずれの場合も、`:441` が主張する検知の顔ぶれの実測記録を `.thread/84/progress.md` へ足すこと（W-001 と同じ穴）。

## Warnings

- **[W-001]** `:441` の見出し文「A deleted redundant term is the re-arm assertion's alone.」が、**その段落の本文自身が述べている反例を射程に含んでしまっている**。加えて、この段落の帰属の実測記録が `.thread/84/progress.md` に無い
  - 場所: `docs/runtime_cloudflare.md:441`
  - 理由: 見出し文は「冗長述語の削除は再武装アサーション**だけ**のもの（＝それが検知する）」と読める全称の形である。ところが同じ段落の後半が書いているとおり、**claim の `SELECT` も自分の冗長述語（`next_run_at IS NOT NULL`）を持っており、そちらを削除した場合に赤になるアサーションは1本も無い**（実測3-B: `Tests 14 passed (14)`。これは意図的な設計であり、`rowRunner.integration.test.ts:73-80` のコメントが理由を書いている）。つまり「a deleted redundant term」という種別を全称で取ると、**再武装アサーションのものである場合と、誰のものでもない場合の2通りがある。** 見出しはその一方だけを述べており、本文が直後に他方を打ち消す形になっている。**これは本 Issue が3ラウンド潰してきた「射程過大な断定」と同じ様式**であり、しかも見出しはスキャンされる位置にある。
  - あわせて、この段落の再武装側の帰属（「that assertion rejects it」）は本 PR の成果物のどこにも実測記録が無い（`progress.md` にあるのは claim 側の緑だけ）。ADR-003 が明文化した規律（「書き込む文はテスト自身の検知力についての断定であり、それを守るテストは原理的に置けない — 記録が唯一の裏取りである」）と AC-9 の判定手順（progress.md の節を見て文言と突き合わせる）に対して、この1段落だけが記録の外にある。**内容は真である**（実測3-A で確認済みなので、その出力をそのまま記録に使える）。
  - 提案: 見出しを両方の場合を含む形へ直す（例: 「**The re-arm statements' redundant term is the re-arm assertion's; the claim's own is nobody's.**」）。そのうえで実測3-A / 3-B の出力を `.thread/84/progress.md` へ1節足し、`:441` がその節に対応することを分かる形にする。B-001 の (b) を採って段落を移す場合も、記録の追加は同じく要る。

## カバレッジ

- 確認: `docs/runtime_cloudflare.md`（`:362-366` / `:433-457` / `:898-923` / 章14 全体を通読）, `packages/core/src/adapters/cloudflare/rowRunner.ts`, `packages/core/src/adapters/cloudflare/schema/plan.ts`, `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`, `.thread/84/plan.md`, `.thread/84/adr.md`, `.thread/84/progress.md`, `.thread/84/steps.md`, `.thread/84/testing.md`
- 参照のみ（差分外。断定の突き合わせに使った）: `spec/database/index.md`（`:457` / `:471` / `:564` / `:1020-1035`）, `spec/testcases/async/outboxDelivery.md:14`, `packages/core/src/adapters/cloudflare/alarmSchedule.ts`, `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/helpers.ts`, `CLAUDE.md`, `README.md`
- スキップ: `.thread/84/review/*` — レビューの中間成果物（Phase 7 で削除される）

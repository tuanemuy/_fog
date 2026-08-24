# レビュー 004 — Adapter / Infrastructure 観点

4周目。前回までの指摘を前提にせず、差分本文と実コードから独立に検証した。**実測はすべて DO プール（workerd 同梱 SQLite）で行い、終了時にツリーをクリーンへ戻した**（`git status --porcelain` が空であることを確認済み。一時ファイルは残していない）。

## 実測したこと

1. **現状の緑:** `pnpm test:integration:cf .../rowRunner.integration.test.ts` → `Tests 2 passed (2)`。`packages/core/src/adapters/cloudflare/__tests__/` 全体で `8 files / 108 tests passed`（AC-10 の回帰はここに含まれる）。`pnpm lint` は 202 files でクリーン、`packages/core` の `typecheck` も通る。
2. **アサーションが形骸化していないこと（本体の発行文を測っているか）:** `claimCandidatesQuery` を `IN ('pending', ?)` へ差し戻し、`claimRows` のバインドを3つへ、テストのダミー値も3つへ揃えたうえで実行 → **2ケースとも赤**。失敗内容は
   `AssertionError: expected 'SEARCH jobs USING INDEX jobs_complete…' to contain 'jobs_runnable_idx'` / 同 `outbox_events`。`progress.md`「ステップ2 の『赤の確認』の記録」と同一の形を再現した。**`SCAN` 不在の条件は赤にならず、索引名の条件だけが落ちる**ことも確認（primary / secondary の位置づけは実測と一致）。測定後に3ファイルとも元へ戻した。
3. **未実測だった Limit の一文を実測で追試:** 4箇所に書かれている「選ばれた索引名が変わらない変更（末尾列の追加など）は検知しない」の唯一の未実測命題。`schema/plan.ts` の DDL で `*_runnable_idx` を `(status, next_run_at, attempt)` へ**末尾列だけ追加**し、`rowRunner` / `alarmSchedule` の2ファイルを実行 → `Test Files 2 passed (2) / Tests 14 passed (14)`（両アサーションとも緑＝検知しない）。**記載どおり。** 測定後に `git checkout` で DDL を戻した。
4. **DDL:** `schema/plan.ts` の差分は `applyAsyncWorkTables` の JSDoc 1ハンクのみ。`CREATE TABLE` / `CREATE INDEX` は1文字も動いていない（AC-6 / plan.md「DDL は1文字も変えない」）。
5. **claim の契約:** 発行文は `'pending'` の隣の `?` が `'${descriptor.leasedStatus}'` へ変わった1語だけで、選択述語（`status IN (…) AND next_run_at IS NOT NULL AND next_run_at <= ?`）・順序（`next_run_at ASC`）・件数上限（`LIMIT ?`）・行ごとの CAS（第2選言 `status = ? AND lease_until < ?` を含む）はいずれも不変。インデントも含めて他は同一である。バインドは `now` / `limit` の2つ（AC-1）。
6. **補間値が閉じていること:** `RowTableDescriptor.leasedStatus` は `"running" | "publishing"` のリテラル union のままで、実体は `JOBS_TABLE` / `OUTBOX_TABLE` の2定数のみ（`grep -rn "leasedStatus" packages/core/src apps/web/app` の結果がその2つと本体・JSDoc だけ）。外部入力から descriptor を組み立てる経路は存在しない。**実行時検査を置かない判断は `CLAUDE.md`「型で不可能にしてから実行時検査へ」に沿う。** `claimCandidatesQuery` が export されて補間面への入口が1つ増えたが、引数の型ゲートは `claimRows` / `finalizeRow` / `pruneCompleted` と同一で、新しい種類の面は開いていない。
7. **JSDoc の「`completedStatus` と `failedStatus` はバインドで渡す」の裏取り:** `finalizeRow:339-348` と `pruneCompleted:375-385` のどちらもバインド。補間しているのは `table` / `keyColumn` / `leasedStatus` の3つだけで、JSDoc の射程（「those three」）は実コードと一致する。
8. **`schema.integration.test.ts` が名前しか比較していないことの裏取り:** `indexesOf` は `sqlite_master.name` のみを読む（`sql` は `IS NOT NULL` のフィルタにしか使っていない）。したがって runbook `:439` の「列構成の組み替え・部分述語の拡大は EQP アサーションだけが捉える」は真である。
9. **補助条件の健全性:** `SEARCH` 行のうち期待索引名を含む行だけに `next_run_at` の部分一致を掛けている（`:101-104`）。プラン行の構成上、テーブル名にも索引名にも `next_run_at` は現れないので、この一致は索引制約リストに入っていることと同値になる。runbook `:919` の「索引名と `next_run_at` が索引制約であることの両方を assert する」と強さが一致している。

## Adapter / Infrastructure

### Blockers

なし。

### Warnings

- **[W-001]** 新設テスト冒頭の「only」が名指しする2つの変更種別は、この PR 自身の実測では**再武装アサーションも同時に赤**になる。同じコメントは他の変更種別についてだけ「両方赤」を明記しているので、非対称が読み手を誤らせる
  - 場所: `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:11-13`
  - 理由: 「**For the claim `SELECT`, this is the only thing that detects its plan leaving `*_runnable_idx` …** — a reworked column list, a widened partial predicate.」の em-dash 以下が名指しする2種は、`progress.md`「追記（レビュー3周目）」の実測表では**どちらも「再武装アサーション: 赤 / claim アサーション: 赤」**であり、runbook `:445-446` の表もそう書いている。文の主語を「its plan（claim の文のプラン）」と読めば真だが、**同じコメントは続く2文で「削除・改名は `schema.integration.test.ts` を赤にし**and this one too**」「`IN ('pending')` の綴りへ狭めると再武装アサーションも赤になる」と、他の3種については共検知を明示している。** 明示する側とされない側の差が「only の直後に名指しされた2種だけは本当にここだけが落ちる」という読みを作る。実際には DDL を触った開発者は先に `alarmSchedule.integration.test.ts` の赤を見る
  - 提案: em-dash 以下に隣接2文と同じ形の1句を足す（例: 「— a reworked column list or a widened partial predicate, either of which turns the re-arm assertions red as well; what is only here is the claim statement's own plan」）。断定を弱めるのではなく、既に実測済みの共検知を他の3種と同じ粒度で書けば揃う

- **[W-002]** runbook 7.2 が「検知の顔ぶれは表のセルとしてのみ述べる」と自ら宣言した直後・直前に、表に行の無い変更種別についての散文の断定が2つ並んでいる
  - 場所: `docs/runtime_cloudflare.md:443`（宣言文）に対して `:441`（「A deleted redundant term is the re-arm assertion's alone.」）と `:457`（「Limits — … a change leaving that name the same (a column appended, say) passes」）
  - 理由: `:443` は「**This section states which assertion catches what only as a cell of the table below. A kind of change with no row there is unmeasured, and nothing here asserts anything about it.**」と述べ、ADR-009 の Decision も「表の後に置いてよいのは表そのものの読みだけで、表の外へ一般化する文は置かない」としている。しかし `:441` は「deleted redundant term」について、`:457` は「a column appended」について、どちらも**どのアサーションが検知するかを散文で断定している**。両方とも表に行が無い。**内容自体は偽ではない**（`:441` の claim 側は `progress.md`「レビュー2周目の実測」で緑と測られており、`:457` は今回私が末尾列追加を実測して両アサーションとも緑であることを確認した）ので Blocker には当たらないが、**ADR-009 が「注意ではなく形式で閉じる」ために置いた規律が、その規律を書いた節の中で2回破られている**状態は、3ラウンド続いた失敗様式が再発する余地をそのまま残す
  - 提案: どちらかに寄せる。(a) 表に2行足す（`*_runnable_idx` / `*_lease_idx` の「a deleted redundant term」と「an appended column」。前者は既測、後者は本レビューで実測済みなので追加コストは無い）、または (b) `:443` の宣言を「どの索引がどの狭め方でどちらを落とすかは表のセルとしてのみ述べる」まで射程を絞り、`:441` / `:457` が宣言の外にあることを構文的に明らかにする

### 所見（指摘ではない）

- リテラル埋め込みの安全性は型で閉じており、`RowTableDescriptor` の JSDoc が射程（3つの union）と依存（`string` へ広げると根拠が同時に壊れる）を正確に述べている。`completedStatus` / `failedStatus` を射程から外した一文も実コードと一致していた（実測 7.）。
- `claimCandidatesQuery` の JSDoc 帰属（1周目 B-001）は解消済み。`claimRows` の doc ブロックは宣言に隣接しており、`claimCandidatesQuery` は `updateMatchedRow` の直後へ移っている。
- 「バインド数エラーが再発時の1段目の赤である」という describe 冒頭の一文は、実測 2. でそのとおりに再現した（本体だけ戻すと `Wrong number of parameter bindings for SQL query.`）。この一文が無いとダミー値を足して納得される形になるので、残す価値がある。
- 層の責務・エラーハンドリング規約への影響は無い（`claimCandidatesQuery` は純関数で例外を投げず、アダプター層に閉じている）。コメント方針についても、追加分はすべて WHY / 限界の記述であり、指摘への弁明・修正の経緯を記した記述はコード側に見当たらない。
- 実測マトリクスが3箇所に複製されている件と `schema.integration.test.ts:51-58` の案内の追随漏れは `triage-keys.md` で `wont-fix` 判定済みのため、蒸し返していない。

### カバレッジ

- 確認: `/Users/hikaru/github.com/tuanemuy/fog/packages/core/src/adapters/cloudflare/rowRunner.ts`, `/Users/hikaru/github.com/tuanemuy/fog/packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts`, `/Users/hikaru/github.com/tuanemuy/fog/packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`, `/Users/hikaru/github.com/tuanemuy/fog/packages/core/src/adapters/cloudflare/schema/plan.ts`, `/Users/hikaru/github.com/tuanemuy/fog/docs/runtime_cloudflare.md`, `/Users/hikaru/github.com/tuanemuy/fog/.thread/84/plan.md`, `/Users/hikaru/github.com/tuanemuy/fog/.thread/84/adr.md`, `/Users/hikaru/github.com/tuanemuy/fog/.thread/84/steps.md`, `/Users/hikaru/github.com/tuanemuy/fog/.thread/84/progress.md`, `/Users/hikaru/github.com/tuanemuy/fog/.thread/84/testing.md`
  - 差分外で判断のために読んだもの: `/Users/hikaru/github.com/tuanemuy/fog/packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts`（実測 8.）, ルート `package.json` / `vitest.config.integration.ts`
- スキップ: `/Users/hikaru/github.com/tuanemuy/fog/.thread/84/review/*`（レビューの中間成果物。Phase 7 で削除されるため）

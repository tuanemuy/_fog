# レビュー 001 — Adapter / Infrastructure 観点

## Adapter / Infrastructure

### 検証したこと（実測）

すべてリポジトリルート・DO プール（workerd 同梱 SQLite）で実行し、**終了時にツリーをクリーンへ戻した**（`git status --porcelain` が空であることを確認済み）。

1. **現状の緑:** `pnpm test:integration:cf .../rowRunner.integration.test.ts` → `Tests 2 passed (2)`
2. **再発の検知力（リテラル → バインドへ差し戻し）:**
   - 本体だけ戻す → 2ケースとも `Error: Wrong number of parameter bindings for SQL query.`（describe 冒頭コメントが書いているとおりの1段目の赤）
   - テスト側のダミー値も3つへ揃える → 2ケースとも `AssertionError: expected 'SEARCH jobs USING INDEX jobs_complete…' to contain 'jobs_runnable_idx'` / 同 `outbox_...`。**`progress.md` の「ステップ2 の『赤の確認』の記録」と一字一句同じ形の失敗を再現した**（アサーションは形骸化していない。`SCAN` 不在の条件は赤にならず、索引名の条件だけが落ちることも確認）
3. **docs／コメントに書かれた狭め方マトリクスの1行目（最も非対称で、唯一「再武装側が検知しない」と断定している行）を実測で追試:** `jobs_runnable_idx` の部分述語を `WHERE status = 'pending'` へ狭めた状態で、`alarmSchedule.integration.test.ts` は `Tests 12 passed (12)`（緑＝検知せず）、`rowRunner.integration.test.ts` は `jobs` ケースが赤。**記載どおり。**
4. **回帰（AC-10）:** `outboxRelay` 13 passed / `jobRunner` 15 passed / `schema` 7 passed — `progress.md` の記録と一致。
5. **DDL:** `schema/plan.ts` の差分は JSDoc の1ハンクのみで、`CREATE TABLE` / `CREATE INDEX` は1文字も動いていない（差分本文で確認）。
6. **補間値の閉じ:** `RowTableDescriptor` は `leasedStatus: "running" | "publishing"` のリテラル union のままで、実体は `JOBS_TABLE` / `OUTBOX_TABLE` の2定数のみ。リポジトリ全体を走査しても他の生成箇所は無く（`grep -rn RowTableDescriptor packages apps infra` の結果は本体と新規テストの型注釈だけ）、外部入力から descriptor を組む経路は存在しない。**インジェクション面は型で閉じており、実行時検査を足さない判断は CLAUDE.md「型で不可能にしてから実行時検査へ」に沿う。** `claimRows` の CAS / `finalizeRow` / `pruneCompleted` の `status` バインドが据え置かれていることも確認（スコープどおり）。
7. **claim の契約:** 返す行の集合（`status IN ('pending', <leased>) AND next_run_at IS NOT NULL AND next_run_at <= ?`）・順序（`next_run_at ASC`）・件数上限（`LIMIT ?`）・行ごとの CAS（第2選言つき）はいずれも文字列として不変。変わったのはバインドがリテラルへ移った1語のみ。
8. **両 DO クラスへの適用:** `jobs` / `outbox_events` の DDL は `applyAsyncWorkTables` 1本を User Data DO と Identity Directory DO の双方が呼ぶので、Identity バケット上での測定が両クラスを代表する（測定場所の選択は妥当）。

#### Blockers

- **[B-001]** `claimRows` の JSDoc が `claimCandidatesQuery` へ付け替わっており、`claimRows` は無記述の公開 API になっている
  - 場所: `packages/core/src/adapters/cloudflare/rowRunner.ts:147-201`（`claimRows` 用の JSDoc が `:147-185`、`claimCandidatesQuery` 用の JSDoc が `:186-194`、関数定義が `:195`、`claimRows` の定義が `:201`）
  - 理由: 新設した `claimCandidatesQuery` を**既存の `claimRows` の JSDoc と `claimRows` 本体の間**へ挿入したため、`claimRows` の直前に JSDoc が無い。TypeScript の AST 上でも機械的に確認できる（`ts.FunctionDeclaration.jsDoc` は **`claimRows` が 0 件、`claimCandidatesQuery` が 2 件**）。結果、エディタのホバー・API ドキュメント・`{@link}` の帰属のいずれでも、「Claims up to `limit` runnable rows inside one `transactionSync`」「The order is a real sort」「**The second disjunct must name the leased status.**」「**The leased status is spelled as a literal, not bound.** …The CAS below keeps its `status = ?` bind」が `claimCandidatesQuery`（CAS も第2選言も持たない、文字列を返すだけの関数）の説明として読める。とくに「The CAS below」「the second disjunct」は `claimCandidatesQuery` の本文には存在しないものを指しており、文としても成り立たない。AC-13 は「**`claimRows` の JSDoc が**…述べている」を基準にしており、文言は存在するが**係り先が違う**ので基準を満たしていない。CLAUDE.md「Library-level JSDoc on exported APIs is welcome」に対しても、再発防止の2本柱の片方（JSDoc）が本体から外れた位置にある状態になる
  - 提案: `claimCandidatesQuery`（自身の JSDoc ごと）を `updateMatchedRow` の直後など、`claimRows` の JSDoc より**手前**へ移す。文言は1文字も変えずに順序だけで解消できる。移動後に `claimRows` の JSDoc が 1 件、`claimCandidatesQuery` が 1 件になることを確認すること

#### Warnings

- **[W-001]** 補助条件（`next_run_at` が索引制約に入っていること）が「`SEARCH` を含む**全**行の連結」に掛かっており、期待索引名を持つ行に限定されていない
  - 場所: `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts:87-90`
  - 理由: 直前のコメントが「プラン全体の連結に掛けると、`SEARCH` 行以外に列名が現れるプランで空振りする」と説明している論法は、**一段下でもそのまま成り立つ**。`SEARCH` 行が複数になるプラン（自動索引、将来サブクエリが入る形）では、目的のシークが `next_run_at` を残余述語へ落としていても、別の `SEARCH` 行が列名を出しさえすれば緑になる。`docs/runtime_cloudflare.md:911` は「index name と `next_run_at` が index constraint であることの**両方**を assert する」と書いており、実際のアサーションはそれよりわずかに弱い（＝docs 側がテストより強い断定を持っている）
  - 提案: `details.filter((detail) => detail.includes("SEARCH") && detail.includes(index))` へ狭める。該当行が無ければ `join` が空文字になって赤のままなので、検知力は単調に強くなるだけで緩む方向の副作用が無い
- **[W-002]** 実測マトリクスが3箇所に全文複製されており、整合を守る仕組みが無い
  - 場所: `packages/core/src/adapters/cloudflare/schema/plan.ts:100-117` / `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts:120-129` / `docs/runtime_cloudflare.md:441-452`
  - 理由: この3つが述べているのは**テスト自身の検知力についての断定**であり、ADR-003 が認めるとおりそれを守るテストは原理的に置けない。にもかかわらず同じ表を3枚持つと、将来どれか1枚だけを直す変更で静かに食い違い、しかも赤くならない。本 PR が是正した「1本だけ」という前提の断定が4箇所へ散っていたのと**同じ形の再生産**である（是正コストが3倍になったのはまさにこの複製が原因である）
  - 提案: 正本を DDL と同居する `schema/plan.ts` の JSDoc 1箇所に置き、残る2箇所は「狭め方ごとの検知の顔ぶれは `schema/plan.ts` の `applyAsyncWorkTables` を見よ」の1行参照にする。AC-9 の「3箇所とも索引を限定しない断定を削除し実測形へ揃える」は参照でも満たせる（偽の断定が残らないことが要件であり、表の複製は要件ではない）
- **[W-003]** `spec/testcases/async/outboxDelivery.md` の同型の一文が偽のまま残り、plan.md P-001 が引き継ぎ条件にした追跡 Issue が未起票である
  - 場所: `spec/testcases/async/outboxDelivery.md:14`（本 PR は未変更。射程外なのは AC-7 のとおりで妥当）／`.thread/84/plan.md` 未解決事項 P-001
  - 理由: 本 PR がコード／docs 側の3箇所を「検知するアサーションの顔ぶれは狭め方の綴りに依存する」形へ是正した結果、**同じリポジトリの中で spec だけが「狭める変更だけは検知できない」と述べる**状態になった（私の実測 3. でも、その一文が説明できるのは `= 'pending'` の綴りだけであることを確認している）。plan.md P-001 は「**PR を出す段で** spec 側整備の Issue を1件起票して追跡へ載せる」を明示的な引き継ぎにしているが、`gh issue list --state all` に該当 Issue が無く、PR #86 の本文にも言及が無い。CLAUDE.md「乖離は閉じるか issue tracker で追跡する — docs に記録しない」に対して、閉じても追跡してもいない状態が残る
  - 提案: マージ前に Issue を1件起票し、PR 本文（または ADR-006 / ADR-007 の該当行）から辿れるようにする。`spec/` 自体は AC-7 のとおり触らない

#### 所見（指摘ではない）

- リテラル埋め込みという「見た目が不自然な形」に対する再発防止の設計（本体の文を export してテストが写しを持たない／バインド数エラーが1段目の赤になることを describe 冒頭に書く）は、実測で意図どおりに機能している。とくに **2. の1段目（バインド数エラー）を先に踏ませる設計はコメントが無ければ確実に誤読される**ので、あの一文は残す価値がある
- `SCAN` 不在が secondary、索引名一致が primary という位置づけは実測で裏取りできた（差し戻し時に `SCAN` 条件は赤にならない）。`alarmSchedule.integration.test.ts:139-143` と同じ構成で一貫している
- 層の責務・エラーハンドリング規約への影響は無い（`claimCandidatesQuery` は純関数、例外を投げず、アダプター層に閉じている）。コメント方針についても、追加分はすべて WHY / WHY-NOT であり、指摘への弁明や修正の経緯を記した記述はコード側に見当たらない

#### カバレッジ

- 確認: `packages/core/src/adapters/cloudflare/rowRunner.ts`, `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts`, `packages/core/src/adapters/cloudflare/schema/plan.ts`, `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`, `docs/runtime_cloudflare.md`, `.thread/84/plan.md`, `.thread/84/adr.md`, `.thread/84/steps.md`, `.thread/84/progress.md`, `.thread/84/testing.md`
- スキップ: なし（変更ファイル 10 件すべてを確認した）

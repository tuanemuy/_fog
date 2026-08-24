# General Review #006（スコープラウンド — Phase 4 戻り）

**Date:** 2026-08-25
**Round:** 6回目

## Summary

- **Blockers:** 0
- **Warnings:** 1
- **Verdict:** APPROVED WITH WARNINGS（W-001 は1文の訂正で閉じる。手順の実行可能性・受け入れ基準の充足・スコープはいずれも満たしている）

対象は `git diff HEAD~1...HEAD` の4ファイルのみ。R1〜R5 で確認済みの範囲には立ち入っていない。

## Blockers

なし。

## Warnings

- **[W-001]** エッジケース3 の「前提」が `plan.ts` の差分を「索引 DDL の文字列2本だけ」と書いているが、merge-base との差分には JSDoc 2ブロック（約27行）も含まれる

  **場所:** `.thread/38/testing.md` エッジケース3「前提（手順が変わった理由）」

  **理由:** `git diff $(git merge-base main HEAD)...HEAD -- packages/core/src/adapters/cloudflare/schema/plan.ts` が返すのは、索引 DDL の文字列2本（`jobs_lease_idx` / `outbox_lease_idx`）に加えて `MigrationPlan` 型に付いた「Limit — …」の JSDoc と `applyAsyncWorkTables` に付いた「`status` 列は partial predicate と冗長で…」の JSDoc である。手順1 の `git checkout <merge-base> -- plan.ts` はこの2ブロックも一緒に巻き戻す。挙動への影響は無い（コメントであり、「型も export も動かない」という結論自体は正しい）が、**差分の内容についての事実記述が実物と食い違っている**。手順1 の `grep -n "lease_idx ON"` は旧定義2行だけを返すので、手順の判定は影響を受けない。

  **提案:** 「差分は索引 DDL の文字列2本だけ」を「差分は索引 DDL の文字列2本と JSDoc だけ」等、実物に合わせた表現へ直す（1文の訂正）。

## カバレッジ

### 1. `docs/runtime_cloudflare.md`（章6「Reading what is inside a DO」）

現物と突き合わせた。**すべて一致。**

- **業務表の DO ごとの内訳** — `packages/core/src/adapters/cloudflare/schema/` を直接読んで確認した。`identityDirectory.ts` は `credential_mappings` のみを持ち、`applyAsyncWorkTables`（`jobs` / `outbox_events`）と `applyMetaTable`（`_meta`）を呼ぶ。`userData.ts` は `account` / `user_settings` / `credential_locators` / `operations` を持ち、同じ2つの共有 apply を呼ぶ。FTS5 の仮想表はまだ無い（`CREATE VIRTUAL TABLE` のヒット 0）。runbook 401行目の内訳（Identity Directory = `credential_mappings` / `jobs` / `outbox_events` / `_meta`、User Data = `account` / `user_settings` / `credential_locators` / `operations` / `jobs` / `outbox_events` / `_meta`）は**過不足なく現物と一致**する。「A single sign-up therefore populates two files, one of each class.」も `browser-results.md` 手順4 の観測と一致。
- **bucket ファイルが現れる規則** — 「One file exists per bucket a stub has been selected for, and none for the rest.」は観測（サインアップ1回 → Identity Directory 1件 `dir:g1:b12`、User Data 1件）と一致。エッジケース3 手順3 の観測（`rm -rf` 後に Cookie 由来のリクエストで `__miniflare_do_name` しか持たない User Data ファイルが再出現）が「stub が選ばれた時点でファイルができる」の裏付けになっている。「Sixteen … takes many accounts」も 16 bucket に対する記述として妥当。
- **`rm -rf` 直後の状態** — 「there is no `<hash>.sqlite` at all / `metadata.sqlite` alone / `no such table: __miniflare_do_name`」は `browser-results.md` 確認項目19 手順2 の `find` 出力と `sqlite3` のエラー出力に一致。「the sweep prints its line with an empty name field」も逆引き表の観測（`metadata.sqlite` 行が空欄）に一致。
- **章番号・見出し文言・実体3値** — `git grep` で確認。見出しは `## 6. Schema migration and local state` / `### Discarding local DO state` / `### Reading what is inside a DO`、その直下の `**Reality: Local only.**` とも**変更なし**（差分は 388〜401 行の本文のみで、見出し行・`Reality` 行・冒頭 11〜13 行の `Available` / `Local only` / `None (#N)` の表にはヒットしない）。`.thread/38/testing.md` が grep で観測している語（確認項目16 の `Available\|Local only\|None (\[#`、エッジケース3 の `mandatory after any index-definition change` / `the gate skips every step whose`）はすべて現在も1件以上ヒットする。
- **経緯・弁明・次の編集者への指示** — 追加された記述は現象の記述のみで、「今回の検証で分かった」「以前はこう書いていた」の類は**1文も無い**。
- **限界の並記** — 「The limit is production, and it is total.」は残っている（AC-28）。

### 2. `.thread/38/testing.md`（確認項目18 / 19 / エッジケース3）

- **確認項目18** — 手順1 の期待が「ログは Worker 名も binding も出さない」「見るのは (a) `Using secrets defined in .dev.vars` が2回 / (b) `➜ Local:` / (c) エラー行なし」へ直っている。`browser-results.md` の起動ログ観測と一致し、「binding の証拠は手順3 で取る」という切り分けも `pnpm preview` 側のログ（2つの Worker がそれぞれの `.dev.vars` を読む）で裏づけられている。手順2 の `307 → /login?redirect=%2F` と `/login` が 200 も観測と一致。追加された `curl` 2行は実行可能。
- **確認項目19** — 手順2 の期待が「(a) `<hash>.sqlite` が1つも無い / (b) `__miniflare_do_name` しか持たない」の2状態へ、手順4 が「業務表は2つの DO ファイルに分かれる」へ、手順6 が「個数は判定条件ではない（サインアップ1回なら1行）」へ直っている。いずれも現物のスキーマ・観測と一致。確認ポイントの理由が `CREATE INDEX IF NOT EXISTS` から「初期化済み DO は `schema_version = 1` を持ち、ゲートが v1 の step を読み飛ばす」へ直っており、`migrationGate.ts:144`（`if (step.version <= meta.schema_version) continue;`）・runbook 338 / 363 行・`plan.ts` の `MigrationPlan` JSDoc と**同じ主張**になっている。
- **エッジケース3** — 新しい再現手順を実際に踏んだ（下記「再現手順の実踏」）。手順1・4 の `git checkout` 往復は**実物どおりに動く**。期待結果に並ぶ `git grep` 3本（runbook 2本 + `migrationGate.ts` 1本）は**すべて現在ヒットする**。手順5 の「新しいコードで起動してログインしても旧定義のまま」という主張は、ゲートの版比較（`migrationGate.ts:144`）から必然で、runbook 363 行と同一。
- 差分は `.thread/38/testing.md` の当該3項目に閉じており、他の確認項目・plan.md のスコープへは踏み出していない。
- 指摘は **W-001（前提の1文）** のみ。

### 3. `.thread/38/manual-test/api-results.md`（新規）

- 全1154行を確認。構成は「手順 → **期待** → **観測**（コマンド出力の引用）」で統一されており、**確認項目ごとの PASS / FAIL 判定は1つも無い**。`PASS` / `FAIL` の文字列が現れるのは (a) vitest の出力そのもの、(b) `spec/` の引用文の中だけで、レポート自身の判定ではない。
- 「1件のみ、期待通り。」「57行一致。」「差分なし。」といった数の突き合わせは観測の言い直し（観測値と期待値の照合）であって合否宣言ではないので、指摘には挙げない。
- エッジケース4 手順2 で `rm -rf apps/web/.wrangler/state` を実行したことが「手順逸脱の申告」として明記されており、隠されていない。末尾の `git status --short` が空であることも記録されている。
- 増分としてはスコープ内（Phase 4 の観測記録）。

### 4. `.thread/38/manual-test/browser-results.md`（新規）

- 全641行を確認。**判定の混入は無い。** 期待は確認項目/エッジケース側の文言をそのまま写し、観測はコマンド出力・agent-browser の snapshot の引用のみ。
- 変更起因の FAIL（Identity Directory ファイルが16個ではなく1個）は 484 行で**旧 runbook の記述を引用したうえで観測値を並べる**形になっており、「FAIL」と断定せず事実だけを置いている。この扱いは観測記録として正しい。
- 後片付け（ブラウザセッションの close、ポート 3000 / 4173 / 8787 の空き、`pgrep` の空、`git status --short` が `?? .thread/38/manual-test/` のみ）が記録されている。
- 増分としてはスコープ内。

### 受け入れ基準の確認（この増分が触れるもの）

- **AC-27**（lazy migration / v2 を新設しない規則 / `rm -rf apps/web/.wrangler/state` と索引定義変更時に必須であること）— 章6「Discarding local DO state」は本増分で**変更されておらず**、363 行の「This is mandatory after any index-definition change.」とその理由（ゲートが v1 の step を読み飛ばす）が残っている。testing.md 側の理由づけも今回この記述へ揃った。**充足。**
- **AC-28**（DO 内データの確認方法 / `__miniflare_do_name` から locator を引けること / 全走査で逆引き表が作れること / コマンドを載せること / 限界は本番側にあること / `__miniflare_do_name` しか持たない状態がありうること / 業務表を見るにはゲートを通す操作が要ること）— 追加後も7点すべてが章6 に残り、さらに「`rm -rf` 直後はファイルが1つも無い」「業務表は2クラスに分かれる」の2点が実測どおりに補われている。AC-28 が括弧書きで持つ実測値（`dir:g1:b14`）は AC の根拠であって runbook への転記要求ではないので、runbook が bucket 名を固定しない書き方に変わったことは AC に反しない。**充足。**

## 再現手順の実踏

エッジケース3 の `git checkout` 往復を実際に実行した。

- 手順1 `git checkout $(git merge-base main HEAD) -- packages/core/src/adapters/cloudflare/schema/plan.ts` → `grep -n "lease_idx ON" …/plan.ts` は**旧定義2行だけ**を返した（`ON jobs (lease_until) WHERE status = 'running'` / `ON outbox_events (lease_until) WHERE status = 'publishing'`）。期待結果の記述どおり。
- 手順4 `git checkout HEAD -- …/plan.ts` → `git status --short` は**空**、同じ `grep` は新定義2行（`(status, lease_until)`）を返した。**往復は完全に元へ戻る。**
- 併走して差分の内容も確認し、W-001 を得た。
- `pnpm dev` の起動・サインアップを伴う手順2・3・5・6 は、レビューとして state を作らない方針で未実行（`browser-results.md` の観測がこの経路を既に踏んでいる）。
- **作業ツリーはクリーンに戻した**（`git status --short` が空）。

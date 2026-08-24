# General Review #007（スコープラウンド — 確認）

**Date:** 2026-08-25
**Round:** 7回目

## Summary

- **Blockers:** 0
- **Warnings:** 0
- **Verdict:** APPROVED（R6 の W-001 は閉じた。訂正は実物と一致し、エッジケース3 の手順の判定は影響を受けていない）

対象は `git diff HEAD~1...HEAD -- .thread/38/testing.md` の1ファイル・1行のみ。R5 のフルレビューと R6 のスコープラウンドで確認済みの範囲には立ち入っていない。

## Blockers

なし。

## Warnings

なし。

## カバレッジ

### 1. 増分の内容

差分は `.thread/38/testing.md` エッジケース3「前提（手順が変わった理由）」の1行のみ。

- 変更前: 「`plan.ts` の差分は**索引 DDL の文字列2本だけ**で、型も export も動かないので dev はそのまま起動する」
- 変更後: 「`plan.ts` の差分は**索引 DDL の文字列2本と JSDoc だけ**で、型も export も動かないので dev はそのまま起動する」

R6 の W-001 が求めた1文の訂正そのもの。他の行・他のファイルへは踏み出していない。

### 2. 訂正が実態と合っているかの検証

`git diff $(git merge-base main HEAD)...HEAD -- packages/core/src/adapters/cloudflare/schema/plan.ts` を実行し、内訳を数えた。

- **統計:** `1 file changed, 29 insertions(+), 2 deletions(-)`
- **ハンク1（+9 行）** — `MigrationPlan` 型の JSDoc に「Limit — what that rule covers is **adding new objects**. …」の段落を追加。型宣言そのもの（`export type MigrationPlan<…>`）は無変更。
- **ハンク2（+18 行）** — `applyAsyncWorkTables` の JSDoc に「**The `status` column of `*_lease_idx` is redundant with that index's own partial predicate, and is there anyway.**…」の段落を追加。関数シグネチャは無変更。
- **ハンク3（+1 / -1）** — `jobs_lease_idx` を `ON jobs (lease_until)` → `ON jobs (status, lease_until)` へ。
- **ハンク4（+1 / -1）** — `outbox_lease_idx` を `ON outbox_events (lease_until)` → `ON outbox_events (status, lease_until)` へ。

内訳は **JSDoc 2ブロック（27行）＋ 索引 DDL の文字列2本** に尽きる（27 + 2 = 29 insertions、2 deletions は DDL の旧行2本）。**「索引 DDL の文字列2本と JSDoc だけ」は実物と一致する。**

同じ文が続けて主張する「型も export も動かない」も引き続き正しい — 差分に型定義の本体変更も `export` の増減も無く、追加はいずれもコメントブロックである。したがって「dev はそのまま起動する」という結論も維持される。

### 3. 手順の判定への影響

`git show $(git merge-base main HEAD):packages/core/src/adapters/cloudflare/schema/plan.ts | grep -n "lease_idx ON"` を実行した。

```
93:    `CREATE INDEX IF NOT EXISTS jobs_lease_idx ON jobs (lease_until) WHERE status = 'running'`,
122:    `CREATE INDEX IF NOT EXISTS outbox_lease_idx ON outbox_events (lease_until) WHERE status = 'publishing'`,
```

**旧定義2行だけ**を返す。エッジケース3 手順1 の期待結果（「`grep` が出すのは**旧定義**（`ON jobs (lease_until)` / `ON outbox_events (lease_until)`）だけである」）はそのまま成立する。

追加された JSDoc は索引名を `*_lease_idx` の形でしか綴らず `lease_idx ON` という並びを含まないため、`grep -n "lease_idx ON"` のヒットは新旧いずれの版でも DDL の2行に限られる（現ブランチ側で同じ `grep` を実行すると 120 / 149 行の新定義2行のみ）。**JSDoc の巻き戻しは判定条件に一切干渉しない。**

手順4 の復帰（`git checkout HEAD -- …/plan.ts` → `git status --short` が空）も、JSDoc を含めて元へ戻すので確認ポイントの「必ず対にして戻す」は成り立ったまま。

## 実行したコマンド

- `git diff HEAD~1...HEAD -- .thread/38/testing.md` — 1行の訂正のみを確認
- `git diff $(git merge-base main HEAD)...HEAD -- packages/core/src/adapters/cloudflare/schema/plan.ts`（`--stat` 併用）— JSDoc 2ブロック + DDL 2本という内訳を確認
- `git show $(git merge-base main HEAD):packages/core/src/adapters/cloudflare/schema/plan.ts | grep -n "lease_idx ON"` — 旧定義2行だけを確認

作業ツリーは**クリーン**（`git status --short` が空。本ラウンドは読み取りのみで、ファイルの巻き戻しは行っていない）。

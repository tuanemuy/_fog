# 既出判定（薄いビュー） — Issue #2 / PR #88

`wont-fix` / `defer` と判定済みの指摘。**これらを蒸し返さないこと。**

| Key | 判定 | Issue番号 |
|---|---|---|
| `application/memo/postMemo.ts + userDataDurableObject.ts:spec-drift` | defer | #89 |
| `spec/database/index.md:search_fts/delete-claim` | defer | #89 |
| `timeline/TimelineBoard/index.tsx:newer-load/上方向スクロール駆動の不在` | wont-fix（ADR-014 で決着） | — |

補足: `spec/` の記述の食い違いは **すべて Issue #89 に束ねて追跡している**（`plan.md` が spec の書き換えをスコープ外と明記しているため）。`packages/core` 側の JSDoc は本 PR で実測に合わせて訂正済みなので、**コード内に誤った保証は残っていない**。

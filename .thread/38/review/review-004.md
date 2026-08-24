# PR Review #004 — [docs] Durable Objects 構成の運用 runbook を書き下ろす (#38)

**PR:** #85
**Date:** 2026-08-24
**Round:** 4回目

## Summary

- Blockers: 0
- Warnings: 8
- Verdict: **APPROVED**（Blocker ゼロ。完了判定は台帳の fix ゼロなので R5 の確認ラウンドへ進む）

## レイヤー別ファイル

- Runbook / Documentation: review-004-runbook.md（B: 0 / W: 1）
- Adapter / Infrastructure: review-004-adapter.md（B: 0 / W: 1）
- Application / 運用値: review-004-application.md（B: 0 / W: 3）
- Spec / 台帳整合: review-004-spec.md（B: 0 / W: 3）

## カバレッジ

- 確認申告ゼロのファイル: なし（`.thread/38/review/` 配下は足場として全員スキップ申告）

## 指摘一覧

- [W-001] docs/runtime_cloudflare.md:484/事実誤り — 「request Worker からの DO 呼び出しは診断経路だけ」が偽（実際は3経路）（runbook）
- [W-001] alarmSchedule.ts:ALARM_MINIMUM_QUERIES/正本の二重宣言 — 同じ4文について正本を名乗る場所が2つ（adapter）
- [W-001] delivery/tuning.ts:136/pruneMaxRowsPerPass — 100 bind の天井はこの値に掛からない（application）
- [W-002] docs/runtime_cloudflare.md:806/全数宣言 — 「機械的に突き合わされる唯一の例外は `dlqRetentionMs`」が偽（application）
- [W-003] delivery/tuning.ts:41-44/dlqMaxRetries — config 側の対応物は DLQ consumer の `max_retries`（application）
- [W-001] .thread/38/testing.md:148/偽 FAIL — 期待行番号が古い（spec）
- [W-002] .thread/38/{steps,testing,progress}.md/宣言と出荷の食い違い — `durableObjectBase.ts` の JSDoc 出荷・変更ファイル数・#80 骨子の旧断定（spec）
- [W-003] .thread/38/review/triage-keys.md/既出判定 — 更新されていない（→ メインが更新済みのため `wont-fix`）（spec）

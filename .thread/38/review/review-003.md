# PR Review #003 — [docs] Durable Objects 構成の運用 runbook を書き下ろす (#38)

**PR:** #85
**Date:** 2026-08-24
**Round:** 3回目

## Summary

- Blockers: 6
- Warnings: 17
- Verdict: **BLOCKED**

## レイヤー別ファイル

- Runbook / Documentation: review-003-runbook.md（B: 2 / W: 6）
- Adapter / Infrastructure: review-003-adapter.md（B: 1 / W: 3）
- Application / 運用値: review-003-application.md（B: 1 / W: 6）
- Spec / 台帳整合: review-003-spec.md（B: 2 / W: 2）

## カバレッジ

- 確認申告ゼロのファイル: なし（`.thread/38/review/` 配下14件は足場として全員スキップ申告）

## 指摘一覧

### Runbook / Documentation

- [B-001] docs/runtime_cloudflare.md:328,837/事実の正確性 — 「90,000 ms の床は pin されていない」が本 PR の新テストで偽（runbook）
- [B-002] docs/runtime_cloudflare.md:603,581/実体3値 — 「Workers Logs に残る」を無限定に断定（`[observability]` 不在・#22 は OPEN）（runbook）
- [W-001] docs/runtime_cloudflare.md:831/数値の根拠 — `pruneMaxRowsPerPass` の 100-bind 上限は現物の sub-query 形では効かない（runbook）
- [W-002] docs/runtime_cloudflare.md:829,838/相互参照 — 「constraint 1/2 from above」の番号定義は下の 12.3（runbook）
- [W-003] docs/runtime_cloudflare.md:330,668/実体3値 — 同じ WAF ルールに `Available` と `None (#18)` の2マーカー（runbook）
- [W-004] docs/runtime_cloudflare.md:488/シンボル — diagnostic handler は `server.cloudflare.ts` にある（runbook）
- [W-005] docs/runtime_cloudflare.md:538/契約の一義性 — `requeue-quarantined-event` は「4列」ではなく5列（runbook）
- [W-006] docs/runtime_cloudflare.md:486,708,898,457/残す必要のない記述 — 次の編集者への指示と編集判断の弁明（runbook）

### Adapter / Infrastructure

- [B-001] spec/testcases/async/outboxDelivery.md:14 ほか4箇所/テスト実効性 — 「部分述語の変更でも EQP が落ちる」が偽（adapter）
- [W-001] spec/inventory/adapter.md:167 ほか/仕様の一貫性 — 4本の min の列挙が素朴形のまま（adapter）
- [W-002] alarmSchedule.ts:10-16/コメント方針 — 冒頭段落がドキュメント運用のメタ記述で腐る4ファイル列挙を持つ（adapter）
- [W-003] delivery/types.ts:157-160/JSDoc整合 — 「非 null として読んでよい」と書きつつ実装は `?? 0`（adapter）

### Application / 運用値

- [B-001] docs/runtime_cloudflare.md:328,837/担保主体 — runbook B-001 と同一（application）
- [W-001] delivery/types.ts:158/根拠と現物 — adapter W-003 と同一（application）
- [W-002] delivery/tuning.ts:6-9,190-196/限界の欠落 — miniflare 定数を「platform ceiling」と書き production 未検証の限界が正本側に無い（application）
- [W-003] delivery/__tests__/tuning.test.ts:100-108/テストの実効性 — 床が片側からしか固定されていない（application）
- [W-004] delivery/tuning.ts:264-268/帰結 — 「the far end of that bound」に配送は無い（application）
- [W-005] docs/runtime_cloudflare.md:808/閉じた全数宣言 — 「takes four forms」と言い切った直後に自分で開いている（application）
- [W-006] docs/runtime_cloudflare.md:810/依存関係 — 「三階層すべて」を spike で見直すと書くが tier 3 は動かない（application）
- [W-007] .thread/38/plan.md:132/スコープ — 「テストは1本も足さない」方針に反して2本追加、方針未更新（application）

### Spec / 台帳整合

- [B-001] .thread/38/adr.md ADR-030・testing.md:157/台帳整合 — C3 の最終範囲の宣言が実態（16行 / 12:12）と食い違う（spec）
- [B-002] .thread/38/plan.md:132/スコープ宣言 — テスト追加を決着させた ADR が無い（spec）
- [W-001] apps/web/app/worker/cloudflare/state.ts/スコープ — plan.md の「3群だけ」に入らない JSDoc 訂正（spec）
- [W-002] spec/inventory/adapter.md:167/誤読リスク — 「こう書き」の列挙が素朴形で但し書きが2文あと（spec）

# PR Review #002 — [docs] Durable Objects 構成の運用 runbook を書き下ろす (#38)

**PR:** #85
**Date:** 2026-08-24
**Round:** 2回目

## Summary

- Blockers: 3
- Warnings: 24
- Verdict: **BLOCKED**

## レイヤー別ファイル

- Runbook / Documentation: review-002-runbook.md（B: 2 / W: 9）
- Adapter / Infrastructure: review-002-adapter.md（B: 0 / W: 4）
- Application / 運用値: review-002-application.md（B: 1 / W: 7）
- Spec / 台帳整合: review-002-spec.md（B: 0 / W: 4）

## カバレッジ

- 確認申告ゼロのファイル: なし（`.thread/38/review/` 配下8件は足場として全員スキップ申告 — 指示による）

## 指摘一覧

### Runbook / Documentation

- [B-001] docs/runtime_cloudflare.md:291-293/事実誤り — デプロイスキューの機構を誤って2 Worker のギャップに帰属（runbook）
- [B-002] docs/runtime_cloudflare.md:738/事実誤り — 「PITR 必須ステップの3表が未実装」は偽（未実装は2つ）（runbook）
- [W-001] docs/runtime_cloudflare.md:451-455/実体3値 — 7.5 が Reality マーカー無しで現在形（runbook）
- [W-002] docs/runtime_cloudflare.md:929/手順が実行不能 — TTL 短縮手順が構築時の下限に当たる（runbook）
- [W-003] docs/runtime_cloudflare.md:881,963,581/規約違反 — spec との乖離を本文に記録（runbook）
- [W-004] docs/runtime_cloudflare.md:807/数値の根拠 — 予約 TTL 床を relay 曲線に帰属（実際は jobs 曲線）（runbook）
- [W-005] docs/runtime_cloudflare.md:639-643/検証コマンド — 実行すると記載の期待と不一致（runbook）
- [W-006] docs/runtime_cloudflare.md:424,877,505,852,775/編集残滓 — 変更履歴と次の編集者への禁止文（runbook）
- [W-007] spec/usecases/identity.md:622/スコープ — plan C3 の「4点」に無い5本目の spec 編集（runbook）
- [W-008] docs/runtime_cloudflare.md:474/事実 — 「state Worker には fetch handler が無い」は偽（runbook）
- [W-009] README.md:55/相互参照 — state 側 `.tpl` にチェックリストは無い（runbook）

### Adapter / Infrastructure

- [W-001] alarmSchedule.integration.test.ts:111/断定 — 「索引欠落を検知する唯一の手段」は偽（adapter）
- [W-002] schema/plan.ts:63-67/機構の誤り — 「定義変更が既存 DO に届かない」理由が誤り（adapter）
- [W-003] spec/database/index.md:1032/索引利用表 — 訂正した断定が素朴形のまま1行残る（adapter）
- [W-004] alarmSchedule.ts:10-16 ほか8箇所/duplication — 正本宣言が写しを減らさず9つ目を足している（adapter）

### Application / 運用値

- [B-001] delivery/tuning.ts:5-17/根拠の全数宣言 — 「settled by derivation」の根拠列挙が閉じた形で偽（application）
- [W-001] delivery/tuning.ts:29-37/担保主体の誤記 — 実際は `wranglerConfig.test.ts` が機械的に固定（application）
- [W-002] delivery/types.ts:150-159/型と追跡 — NULL でページングが巻き戻る欠陥を JSDoc にだけ記録（application）
- [W-003] docs/runtime_cloudflare.md:807/依存関係 — 予約 TTL 床を relay 曲線の行に置く（application）
- [W-004] delivery/tuning.ts:52-55/保証の固定 — 床 90,000 ms を固定するテストが無い（application）
- [W-005] delivery/tuning.ts:247-248/制約1の根拠 — 「予算を丸ごと使った配送」は実装に存在しない（application）
- [W-006] spec/usecases/identity.md:11/spec の主張 — 予約 TTL を「導出」と書くが実装は固定リテラル（application）
- [W-007] docs/runtime_cloudflare.md:826-828/出所 — Queue 3上限を「measured ceiling」と書くが miniflare 定数（application）

### Spec / 台帳整合

- [W-001] spec/database/index.md:1032/索引利用表 — 再武装行が素朴形のまま（spec）
- [W-002] spec/database/index.md:480/spike の確定根拠 — 「＋ #37 の過去実測1件」が落ちている（spec）
- [W-003] .thread/38/adr.md:873/ADR-028 — 覆されているのに却下・改訂の印が無い（spec）
- [W-004] .thread/38/{plan,steps,testing}.md/C3 の範囲宣言 — 実際は6箇所なのに全成果物が「4点」（spec）

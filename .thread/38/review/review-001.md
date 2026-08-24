# PR Review #001 — [docs] Durable Objects 構成の運用 runbook を書き下ろす (#38)

**PR:** #85
**Date:** 2026-08-24
**Round:** 1回目

## Summary

- Blockers: 8
- Warnings: 25
- Verdict: **BLOCKED**

## レイヤー別ファイル

- Runbook / Documentation: review-001-runbook.md（B: 5 / W: 8）
- Adapter / Infrastructure: review-001-adapter.md（B: 0 / W: 5）
- Application / 運用値: review-001-application.md（B: 2 / W: 7）
- Spec / 台帳整合: review-001-spec.md（B: 1 / W: 5）

## カバレッジ

- 確認申告ゼロのファイル: なし（変更ファイル20件すべてに1体以上の確認申告あり）

## 指摘一覧

### Runbook / Documentation

- [B-001] docs/runtime_cloudflare.md:17,915/事実誤り — 「実装済み maintenance RPC 3本に呼び出し元が無い」は偽（runbook）
- [B-002] docs/runtime_cloudflare.md:445/事実誤り — 8.2 の「実装済み3本」は2本（runbook）
- [B-003] docs/runtime_cloudflare.md:765,766/backoff 曲線 — relay backoff の根拠が算術的に不成立（runbook）
- [B-004] docs/runtime_cloudflare.md:705,735/相互参照 — 退会済みアカウントへの PITR 禁止が双方向とも空を指す（runbook）
- [B-005] docs/runtime_cloudflare.md:219-232/手順の実行不能 — `Reality: Available` の `pulumi up` が前提未記入で必ず失敗（runbook）
- [W-001] docs/runtime_cloudflare.md:67/D1 era 検出語 — literal 未記載で素直な読みでは偽（runbook）
- [W-002] docs/runtime_cloudflare.md:307,331/経緯記述 — 解決先の無い "this issue" 2箇所（runbook）
- [W-003] docs/runtime_cloudflare.md:173,177/曖昧参照 — 「the three」が2つの異なる集合を指す（runbook）
- [W-004] docs/runtime_cloudflare.md:292,299/矛盾 — 「観測できない3つ」を「すべて設定できる」と締める（runbook）
- [W-005] docs/runtime_cloudflare.md:33-49/図 — Queue consumer 矢印が Queue を迂回（runbook）
- [W-006] docs/runtime_cloudflare.md:189,221,240/前提未記載 — 実行ディレクトリ・認証前提・`sqlite3` の前提（runbook）
- [W-007] docs/runtime_cloudflare.md:84/コマンド — レンダーコマンドに `--show-secrets` が欠けている（runbook）
- [W-008] docs/runtime_cloudflare.md:856/参照 — CLOSED 済みの #58 を判断の帰属先に指す（runbook）

### Adapter / Infrastructure

- [W-001] alarmSchedule.ts:7-58/JSDoc — `nextAlarmTime` の JSDoc が新定数へ付け替わり API 説明が0行（adapter）
- [W-002] alarmSchedule.integration.test.ts:120-129/test-coverage — EQP の対応付けが位置ベースで長さ assert 不在（adapter）
- [W-003] schema/plan.ts ほか7箇所/duplication — 同一の機構説明が写しで散在（adapter）
- [W-004] alarmSchedule.integration.test.ts:118-120,151/comment — 経緯参照が残り、コメントと assert が不整合（adapter）
- [W-005] schema/plan.ts:56-61/migration — `CREATE INDEX IF NOT EXISTS` の限界が規則の隣にない（adapter）

### Application / 運用値

- [B-001] docs/runtime_cloudflare.md:765-766/backoff 曲線 — 隔離までの所要時間の確定根拠が算術的に誤り（application）
- [B-002] spec/usecases/identity.md:11/spec 整合 — identity 運用値が spec 側で「暫定値」のまま残り新 JSDoc と矛盾（application）
- [W-001] docs/runtime_cloudflare.md:767-768/3階層上限 — tier 1 / tier 2 の確定根拠欄が空（application）
- [W-002] docs/runtime_cloudflare.md:762/relayMaxRowsPerPass — 根拠が ADR の判断と別物（application）
- [W-003] identity/tuning.ts:18-21/reservationTtlMs — 「curve が動けば一緒に動く」は偽（application）
- [W-004] delivery/types.ts:149-153/QuarantinedEventCursor — 新 Limit が軽すぎる（`?? 0` で巻き戻る）（application）
- [W-005] docs/runtime_cloudflare.md:823/スロットル窓 — spec の制約が並記されず検査も無い（application）
- [W-006] docs/runtime_cloudflare.md:758-798/値の二重管理 — 32個の宣言値を Markdown へ複製（application）
- [W-007] delivery/tuning.ts:245-247/制約1の理由 — 理由文が同ファイルの別記述と噛み合わない（application）

### Spec / 台帳整合

- [B-001] spec/database/index.md:1027,1030/台帳整合 — 索引利用表との食い違いが #84 の射程外で無追跡（spec）
- [W-001] spec/database/index.md:508,510/二重記述 — 否定された素朴な形が誤った索引名の注記つきで残る（spec）
- [W-002] spec/database/index.md:480/記法 — `****` で強調が閉じていない（spec）
- [W-003] alarmSchedule.integration.test.ts/台帳↔テスト紐づけ — EQP アサーションに TC ID が無い（spec）
- [W-004] .thread/38/testing.md:548/計画成果物 — 全数ゲートの期待「45 箇所」が research.md と不一致（spec）
- [W-005] .thread/38/adr.md:588, steps.md:72/参照ずれ — DLQ の章を 8.5 と参照（実際は 8.6）（spec）

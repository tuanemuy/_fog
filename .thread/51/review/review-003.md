# PR Review #003 — [実装] DOローカルOutbox + Alarm relay + Queue配送を実装する

**PR:** #72
**Date:** 2026-08-22
**Round:** 3回目

## Summary

- Blockers: 0
- Warnings: 12
- Verdict: **APPROVED**（Blocker ゼロ。完了判定は台帳の fix ゼロなので、この周の fix を反映してから再レビューする）

## レイヤー別ファイル

- Domain: review-003-domain.md（B: 0 / W: 2）
- Application: review-003-application.md（B: 0 / W: 3）
- Adapter / 永続化: review-003-adapter.md（B: 0 / W: 2）
- Worker / Infra: review-003-worker-infra.md（B: 0 / W: 5）

## カバレッジ

- 確認申告ゼロのファイル: なし（`.thread/51/**` は計画・レビュー成果物として全観点がスキップ申告。意図どおり）

## 指摘一覧

### Warnings

- [W-001] `adapters/cloudflare/outboxRelay.ts:runRelayPass/相3` — 相2と相3が同じ `try` にあり、**publish 成功後の finalize 失敗が publish 失敗として扱われる**。上限に達していればその行が `quarantined` になり、メッセージは Queue 上にあるのに `nothing-to-send` になってメールが届かない。同型が `jobRunner.ts` にもある（Adapter W-001）
- [W-002] `apps/web/app/worker/cloudflare/queueHandlers.ts:handleDlqBatch/catch-boundary` — DLQ ハンドラに catch 境界が無く、throw が `queue()` から抜けるとメッセージが恒久破棄される（`max_retries=1` で先の DLQ も無い）（Application W-001）
- [W-003] `adapters/cloudflare/stores/operationsStore.ts:writeUpdatedOperation` — `terminalReason` を省いた `updateOperation` が既存の `terminal_reason` を無条件で NULL に潰す（同関数内の `targetLocators` は保持しており非対称）（Adapter W-002）
- [W-004] `apps/web/app/worker/cloudflare/queueHandlers.ts:handleEventsBatch/catch-boundary` — メッセージ本体の分割代入と `createQueueContainer(env)` が catch 境界の外にある（Application W-002）
- [W-005] `adapters/cloudflare/durableObjectBase.ts:serializeRpcError/hygiene` — 同 PR の `failureLabel` が拒否している `error.message` を RPC エンベロープ側では丸ごと載せている（Application W-003）
- [W-006] `apps/web/package.json:7-8/型生成の衝突` — `worker-configuration.state.d.ts` が request 側と TS2717 / TS2300 で衝突し、`skipLibCheck: true` だけが typecheck を green にしている。ADR-023 の記述が不正確で `StateEnv` も未使用（Worker W-002）
- [W-007] `apps/web/app/worker/cloudflare/queueHandlers.ts:153/ログ衛生` — DLQ ハンドラが `attempts` を載せ、spec の許可リストをコードコメントだけの例外で上書きしている（Worker W-003）
- [W-008] `apps/web/wrangler.{staging,production}.toml.tpl:29/docs` — deploy 手順書に未確定の `#NN` が残っている（Worker W-001）
- [W-009] `apps/web/wrangler.*.toml.tpl:20/設定整合` — `--message-retention-period-secs 600` と `dlqRetentionMs` を繋ぐテストが無く、他の宣言値／実設定ペアと形が揃っていない（Worker W-004）
- [W-010] `CLAUDE.md:117/docs` — 運用ガイダンスの宛先が、本 PR が「コマンドは存在しない」と宣言した `docs/runtime_cloudflare.md` のまま（Worker W-005）
- [W-011] `domain/common/event.ts:EventId/テスト・正規化` — 非空不変条件を検証するテストが0件で、`trim()` した値で判定して raw を返すため `UserId` と正規化が非対称（Domain W-001）
- [W-012] `docs/backend_implementation_example.md:Domain Event 章/退役 API` — バナーは付いたが本文が退役 API を教え続けている（Domain W-002。**Round 1 の同 Key は `fix`（バナー追加）で決着済み**）

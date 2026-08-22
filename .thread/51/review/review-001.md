# PR Review #001 — [実装] DOローカルOutbox + Alarm relay + Queue配送を実装する

**PR:** #72
**Date:** 2026-08-22
**Round:** 1回目

## Summary

- Blockers: 2
- Warnings: 35
- Verdict: **BLOCKED**

## レイヤー別ファイル

- Domain: review-001-domain.md（B: 0 / W: 7）
- Application: review-001-application.md（B: 1 / W: 8）
- Adapter / 永続化: review-001-adapter.md（B: 0 / W: 10）
- Worker / Infra: review-001-worker-infra.md（B: 1 / W: 10）

## カバレッジ

- 確認申告ゼロのファイル: なし（`.thread/51/*.md` の5件は計画成果物であり、コードレビューの対象外として全観点がスキップ申告。意図どおり）

## 指摘一覧

### Blockers

- [B-001] `adapters/cloudflare/identityDirectoryDurableObject.ts:send分岐/テスト` — `send` 応答3項目・`providerIdempotencyKey` の決定性・consumer への受け渡しが1件もテストされていない（Application）
- [B-002] `README.md:79,107/docs-drift` — `pnpm preview` を「boot しない」と書いたままで、原因として本 PR が削除したファイルを名指ししている（Worker/Infra）

### Warnings

- [W-001] `application/execution/unitOfWork.ts:enqueueEvent/型安全` — DO クラス別のイベント roster で拘束されず「User Data DO のイベント型0件」が型で守られていない（Domain W-001 / Adapter W-004）
- [W-002] `apps/web/app/worker/cloudflare/queueHandlers.ts:ログ衛生` — `cause: error` を丸ごと載せ、許可リスト宣言と食い違う（Domain W-004 / Application W-001）
- [W-003] `adapters/cloudflare/jobRunner.ts:terminal_reason/衛生規則` — 例外メッセージを丸写しで、恒久保持列に PII・秘密が載りうる（Adapter W-005）
- [W-004] `apps/web/app/worker/cloudflare/queueHandlers.ts:未知type/配送契約` — 未知の `event.type` を ack で破棄し operator 導線に残らない（Application W-002 / Adapter W-003）
- [W-005] `apps/web/app/server.cloudflare.ts:DLQ判定` — `batch.queue.endsWith("-dlq")` が命名規約に無検証で依存、無テスト（Application W-003 / Worker W-003）
- [W-006] `application/di/types.ts:層帰属` — application のコンテナ型がアダプター型 `DurableObjectBindings` を直接参照（Domain W-005 / Application W-005）
- [W-007] `application/delivery/tuning.ts:queueMaxRetryPeriodMs/運用値` — config にも他の宣言値にも係留されず AC-17 の不等式の左辺が自由変数（Adapter W-009 / Worker W-004）
- [W-008] `コメント/弁明調の記述` — `resetMailMaterials.ts:41` / `queueHandlers.ts:89,91` ほかに指摘への反論調の記述が残る（Domain W-007 / Adapter W-010）
- [W-009] `domain/identity/passwordResetRequested.ts:payload型/契約の実効性` — 読み手が0件で、唯一の実読み手がキー名を再宣言（Domain W-002）
- [W-010] `domain/common/event.ts:7/陳腐化した保証` — 「rehydration 時に storage adapter が検証」が D1 outbox 削除で偽になった（Domain W-003）
- [W-011] `.thread/51/testing.md:133/回帰の番人` — `event.type` roster の全数検証が一度きりの grep（`jobs.kind` 側と非対称）（Domain W-006）
- [W-012] `application/execution/unitOfWork.ts:型ピン/負のコントロール` — async コールバック拒否（AC-2 の中核）に負のコントロールが無い（Application W-004）
- [W-013] `adapters/cloudflare/durableObjectBase.ts:エラー分類` — 未分類の throw が一律 `DATABASE_ERROR`（Application W-006）
- [W-014] `apps/web/app/server.cloudflare.ts:診断経路/入力検証` — `locator` が境界で未検証（存在オラクル）（Application W-007）
- [W-015] `application/di/serverCloudflare.ts:MailSender` — console アダプター固定でデプロイ時にメールが黙って消える（Application W-008）
- [W-016] `adapters/cloudflare/alarmSchedule.ts:11-53/索引と実行計画` — 4本の min が宣言済み部分索引では seek に解けず実行可能集合を走査（EXPLAIN で実測）。JSDoc の断定が実態と不一致（Adapter W-001）
- [W-017] `adapters/cloudflare/identityDirectoryDurableObject.ts:130-146/列挙オラクル` — 導出鍵未設定時の応答種別が宛先の登録有無を区別する（Adapter W-002）
- [W-018] `adapters/cloudflare/__tests__/durableObject.integration.test.ts:496/テスト実効性` — TC-025 が判別力を持たない（上限を共有する誤実装でも合格）（Adapter W-006）
- [W-019] `adapters/d1/migrations/meta/_journal.json/migration` — `0001_snapshot.json` が無く journal だけ手書き。次回 generate が同じ DROP を再出力（Adapter W-007）
- [W-020] `adapters/cloudflare/rowRunner.ts:275/正確性` — `cursor.rowsWritten` を一致行数として返している（索引書き込みを含む）（Adapter W-008）
- [W-021] `apps/web/package.json:14/AC-15` — `pnpm start` 未達（#51 以前からの事象）の追跡 Issue が未起票（Worker W-001）
- [W-022] `apps/web/app/worker/cloudflare/__tests__/wranglerConfig.test.ts:60/テスト実効性` — `new_sqlite_classes` を固定しておらず `new_classes` 化が緑のまま通る（Worker W-002）
- [W-023] `apps/web/wrangler.{staging,production}.toml.tpl:34/diagnostics` — `DIAGNOSTICS_ENABLED` が deployed config に無いことをコメントだけが守っている（Worker W-005）
- [W-024] `apps/web/.dev.vars.example:12-40/secrets` — ローカルでは `.dev.vars` が両 Worker に丸ごと配られる点が帰属表に未記載（Worker W-006）
- [W-025] `apps/web/package.json:7,8,17/build-wiring` — state 側 `wrangler types` が runtime types ごと二重生成（552KB×2）（Worker W-007）
- [W-026] `vitest.config.do.ts:37-49/drift` — `queueConsumers` が手写しで突き合わせ対象外（Worker W-008）
- [W-027] `docs/backend_implementation_example.md/docs-drift` — 削除済み `collectEvents` / `outboxRepository` / `pruneOutbox` を教え続けている（Worker W-009）
- [W-028] `apps/web/app/worker/cloudflare/__tests__/queueHandlers.integration.test.ts:181/テスト実効性` — 「DLQ を外部転送しない」テストが `toString()` の `fetch(` 検査のみで実質空（Worker W-010）

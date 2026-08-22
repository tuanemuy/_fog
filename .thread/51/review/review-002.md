# PR Review #002 — [実装] DOローカルOutbox + Alarm relay + Queue配送を実装する

**PR:** #72
**Date:** 2026-08-22
**Round:** 2回目

## Summary

- Blockers: 1
- Warnings: 17
- Verdict: **BLOCKED**

## レイヤー別ファイル

- Domain: review-002-domain.md（B: 0 / W: 3）
- Application: review-002-application.md（B: 0 / W: 4）
- Adapter / 永続化: review-002-adapter.md（B: 0 / W: 7）
- Worker / Infra: review-002-worker-infra.md（B: 1 / W: 3）

## カバレッジ

- 確認申告ゼロのファイル: なし（`.thread/51/**` の13件は計画・レビュー成果物として全観点がスキップ申告。意図どおり）

## 指摘一覧

### Blockers

- [B-001] `docs/test.md:46,50,61/docs-drift` — vitest プロジェクト分割に追随せず、存在しない `include` / `setupFiles` を指している（Worker/Infra）

### Warnings

- [W-001] `adapters/cloudflare/rowRunner.ts:claimRows ほか/spec-conformance` — 条件付き `UPDATE` の0行判定に spec が名指しで禁じた `cursor.rowsWritten`（課金カウンタ）を使っている（Adapter W-001）
- [W-002] `adapters/cloudflare/rowRunner.ts:finalizeRow ほか/CAS` — `owner_token` CAS の matched-row count を読み戻しておらず、CAS 敗北が成功として通る（Adapter W-003）
- [W-003] `adapters/cloudflare/payloadDigest.ts:canonicalPayloadDigest/schema-intent` — `payload_digest` に正規化 payload 全文を格納。`operations` は spec が `payload` 列を持たせなかった表（Adapter W-002）
- [W-004] `application/execution/unitOfWork.ts:enqueueEvent/payload型拘束` — payload が `Record<string, unknown>` のままで DOM-identity-046（PII を載せない）を守る型もテストも0件（Domain W-002）
- [W-005] `domain/identity/ports/mailSender.ts:sendPasswordResetMail/spec逸脱` — 第1引数が `to: string` で spec の `to: Email` から弱められ、逸脱の記帳も無い（Domain W-001）
- [W-006] `apps/web/app/worker/cloudflare/queueHandlers.ts:routingKey検証` — consumer が routing key を無検証で直結し、`allowInitialize: true` のため不正 locator で bucket が新規生成されうる（Application W-001）
- [W-007] `adapters/cloudflare/schema/plan.ts:MigrationJobSeed/kind roster` — ゲートの job 投入だけ DO クラス別 kind roster に束縛されておらず、テストが全数表外の組み合わせを固定（Application W-002）
- [W-008] `adapters/cloudflare/rpcErrors.ts:rebuildRpcError/フォールバック` — 未知 kind / 未知 code が `DatabaseError` に落ち、同 PR が追加した `UnclassifiedError` の理由に反する（Application W-003）
- [W-009] `application/delivery/tuning.ts:dlqRetentionMs/運用値` — 宣言値と Queue 既定値（4日）の乖離で、帯域外設定なしでは制約2本が両方破れることが未記載（Application W-004）
- [W-010] `adapters/cloudflare/durableObjectBase.ts:listQuarantinedEvents/jsdoc-accuracy` — 「索引だけでソート不要」の JSDoc が実クエリの `ORDER BY` と一致しない（Adapter W-004）
- [W-011] `adapters/cloudflare/identityDirectoryDurableObject.ts:readTokenId/robustness` — payload の `JSON.parse` 失敗が `nothing-to-send` ではなく `SystemError` になり DLQ へ落ちる（Adapter W-005）
- [W-012] `adapters/cloudflare/doStubs.ts:userDataStub ほか/dead-surface` — 本番の読み手が0の公開面が2つ（Adapter W-006）
- [W-013] `adapters/cloudflare/durableObjectBase.ts:migrationPlan/test-driven-production-code` — 「テストのために可変」という JSDoc の理由がテストの実態と一致しない（Adapter W-007）
- [W-014] `adapters/cloudflare/__tests__/unitOfWork.integration.test.ts:User Data の enqueueEvent/保証の未固定` — 「空配列だけが通る」型の保証が壊れても赤くならない（Domain W-003）
- [W-015] `apps/web/wrangler.{staging,production}.toml.tpl:17-19/deploy-wiring` — `pnpm deploy:<stage>` / `:all` は request Worker のバンドルに失敗する（dry-run で実測）のに完走する手順として書かれた（Worker W-001）
- [W-016] `README.md:55,81,126/docs-drift` — 「コマンドは存在しない」と宣言した `docs/runtime_cloudflare.md` を無条件の配備手順の参照先として3箇所で指している（Worker W-002）
- [W-017] `vitest.config.do.ts:5-8 / testWorker.ts:15/comment-drift` — コメントが test entry を「queue ハンドラを持つ」と誤説明、名残の `TestQueueContainer` が参照0件（Worker W-003）

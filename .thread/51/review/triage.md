# PR #72 指摘台帳 — Issue #51

判定: `fix` / `fix-editorial` / `wont-fix` / `defer`。照合キーは Key（ファイル＋シンボル＋問題カテゴリ）。

## Round 1

判定の詳細と実行計画は `triage-plan.md` を正とする。ここには判定の結論だけを記録する。

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `adapters/cloudflare/identityDirectoryDurableObject.ts:send分岐/テスト` | R1 | fix | ADR-002 が #51 側で契約検証まで求めており、`send` 応答3項目・鍵の決定性・受け渡しが1件も検証されていない | 0 |
| `README.md:79,107/docs-drift` | R1 | fix | 本 PR が削除したファイルを名指ししたまま。L39 / L51 の 4 Worker 記述も同じ原因 | 0 |
| `application/execution/unitOfWork.ts:enqueueEvent/型安全` | R1 | fix | 「User Data DO のイベント型0件」が型で守られておらず `enqueueJob` と非対称 | 0 |
| `apps/web/app/worker/cloudflare/queueHandlers.ts:ログ衛生` | R1 | fix | `cause: error` の素通しが許可リスト宣言と食い違う | 0 |
| `adapters/cloudflare/jobRunner.ts:terminal_reason/衛生規則` | R1 | fix | 恒久保持列に例外メッセージを丸写ししており PII・秘密が載りうる | 0 |
| `apps/web/app/worker/cloudflare/queueHandlers.ts:未知type/配送契約` | R1 | fix | ack による恒久的な取りこぼしが operator 導線に残らない。**裁定: `retry()` に倒して DLQ へ落とす** | 0 |
| `apps/web/app/server.cloudflare.ts:DLQ判定` | R1 | fix | 接尾辞判定が無検証・無テスト。**裁定: 判定は維持し config 突き合わせ + `queue()` 駆動テストで固定** | 0 |
| `application/di/types.ts:層帰属` | R1 | fix | application の汎用型がアダプター型を参照。**裁定: `di/serverCloudflare.ts` へ移す**（ポート化は消費者が揃う #12 / #64 で） | 0 |
| `application/delivery/tuning.ts:queueMaxRetryPeriodMs/運用値` | R1 | fix | AC-17 の不等式の左辺が自由変数のまま | 0 |
| `コメント/弁明調の記述` | R1 | fix | 指摘への反論調の記述は残す必要がない | 0 |
| `domain/identity/passwordResetRequested.ts:payload型/契約の実効性` | R1 | fix | 読み手0件で唯一の実読み手がキー名を再宣言している | 0 |
| `domain/common/event.ts:7/陳腐化した保証` | R1 | fix | D1 outbox 削除で記述が偽になった | 0 |
| `testing.md:133/回帰の番人` | R1 | fix | `event.type` roster の全数検証が一度きりの grep で `jobs.kind` 側と非対称 | 0 |
| `application/execution/unitOfWork.ts:型ピン/負のコントロール` | R1 | fix | AC-2 の中核（async コールバック拒否）に負のコントロールが無い | 0 |
| `adapters/cloudflare/durableObjectBase.ts:エラー分類` | R1 | fix | 未分類の throw が一律 `DATABASE_ERROR` | 0 |
| `apps/web/app/server.cloudflare.ts:診断経路/入力検証` | R1 | fix | `locator` が境界で未検証（存在オラクル） | 0 |
| `adapters/cloudflare/alarmSchedule.ts:JSDocの断定` | R1 | fix | 索引で seek に解ける旨の断定が EXPLAIN の実測と一致しない | 0 |
| `spec/database/index.md:索引定義の是正` | R1 | defer | 索引定義の変更は spec 改訂であり本 PR で黙って直せない。#38 の件数上限決定の材料でもある → Phase 5 で起票 | 0 |
| `adapters/cloudflare/identityDirectoryDurableObject.ts:130-146/列挙オラクル` | R1 | fix | 応答種別が宛先の登録有無を区別する | 0 |
| `adapters/cloudflare/__tests__/durableObject.integration.test.ts:496/テスト実効性` | R1 | fix | TC-025 が上限を共有する誤実装でも合格する（方針フェーズが本文を読んで成立を確認） | 0 |
| `adapters/d1/migrations/meta/_journal.json/migration` | R1 | fix | `0001_snapshot.json` 不在で次回 generate が同じ DROP を再出力する | 0 |
| `adapters/cloudflare/rowRunner.ts:275/正確性` | R1 | fix | `cursor.rowsWritten` を一致行数として返している（索引書き込みを含む） | 0 |
| `apps/web/package.json:14/AC-15 pnpm start` | R1 | defer | ADR-022 が「原因は TanStack Start の仮想モジュール・#51 以前からの事象」と決着済み。コード修正は無く起票が作業 → Phase 5 | 0 |
| `apps/web/app/worker/cloudflare/__tests__/wranglerConfig.test.ts:60/テスト実効性` | R1 | fix | `new_sqlite_classes` を固定しておらず `new_classes` 化が緑のまま通る | 0 |
| `apps/web/wrangler.{staging,production}.toml.tpl:34/diagnostics` | R1 | fix | `DIAGNOSTICS_ENABLED` の不在をコメントだけが守っている | 0 |
| `apps/web/.dev.vars.example:12-40/secrets` | R1 | fix | ローカルで `.dev.vars` が両 Worker に配られる点が帰属表に未記載 | 0 |
| `apps/web/package.json:7,8,17/build-wiring` | R1 | fix | state 側の型生成が runtime types ごと二重生成（`--include-runtime=false` が使える） | 0 |
| `vitest.config.do.ts:37-49/drift` | R1 | fix | `queueConsumers` が手写しで突き合わせ対象外 | 0 |
| `docs/backend_implementation_example.md/docs-drift` | R1 | fix | 削除済み API を教え続けている | 0 |
| `apps/web/app/worker/cloudflare/__tests__/queueHandlers.integration.test.ts:181/テスト実効性` | R1 | fix | 「DLQ を外部転送しない」テストが `toString()` 検査のみで実質空 | 0 |
| `application/di/serverCloudflare.ts:MailSender/console固定` | R1 | wont-fix | ADR-004 が「#51 は dev アダプターまで、本番 provider は #12」と決着済み。API キー検知 warn は過度に防御的 | 0 |

### 要確認の裁定（メイン）

1. **未知 `event.type` の処分** → `message.retry()` に倒して DLQ へ落とす。ack による黙殺は at-least-once と operator 可観測性の両方に反し、spec を触らずに失敗経路を統一できる
2. **DLQ 判定の是正手段** → 接尾辞判定は維持し、`wranglerConfig.test.ts` の突き合わせと `queue()` 駆動テストで固定する。`[vars]` 宣言化は #38
3. **`QueueContainer` の層帰属** → `application/di/serverCloudflare.ts`（既にプラットフォーム固有の DI ファイル）へ移す。ポート化は消費者が揃う #12 / #64 で判断する
4. **README の書き替え範囲** → L79 / L107 に加え L39 / L51 の 4 Worker 記述も直す。`pnpm start` の追跡 Issue 番号は Phase 5 で追記する

### ラウンドブロック

R1: 新規 31 / fix 28 / fix-editorial 0 / wont-fix 1 / defer 2 / 継承 0（方針フェーズ: 実施）
fix内訳: domain 5 / application 6 / adapter 10 / worker-infra 7

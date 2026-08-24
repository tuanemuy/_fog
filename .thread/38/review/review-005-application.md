# Application / 運用値 Review #005

**Date:** 2026-08-24
**Round:** 5回目（確認ラウンド）

## Summary

- **Blockers: 0**
- **Warnings: 0**
- **Verdict: Approved** — 運用値は1つも動いておらず、`createDeliveryTuning` / `createIdentityTuning` の構築時検証はゼロベースで手計算しても全て通る。JSDoc の数値・依存関係・担保主体・限界の記述は、実際に読んだ実装（`rowRunner.ts` / `durableObjectBase.ts` / `queueHandlers.ts` / `wranglerConfig.test.ts` / miniflare の broker 定数）と全数で一致した。追加テスト2本は実際に値を動かして赤化することを確認済み。R4 の W-001 / W-002 / W-003 はいずれも実物で解消を確認した。

### ゼロベースで実際に計算・実行した確認

| 検証 | 結果 |
|---|---|
| 値が1つでも動いていないか | `delivery/tuning.ts` / `delivery/types.ts` / `identity/tuning.ts` の diff hunk は**全て JSDoc 領域**。`DELIVERY_TUNING_DEFAULTS` / `IDENTITY_TUNING_DEFAULTS` の本体、`createDeliveryTuning` / `createIdentityTuning` の式・分岐・メッセージに hunk が1つも掛かっていない ✅（AC-19 の「値は1つも動いていない」） |
| 配送の制約1 | 300,000 + 600,000 = **900,000 < 3,600,000** ✅（余裕 4×） |
| 配送の制約2 | 900,000 ≤ **86,400,000** ✅（余裕 96×） |
| queue retry 期間の床（第3のチェック） | `3 × (0 + 30,000)` = **90,000** ≤ 300,000 ✅（余裕 3.33×）。JSDoc `:70-75` の書き下ろしと一致 |
| identity の予約 TTL の床 | `totalBackoffMs` = 1,000+2,000+4,000+8,000+16,000 = 31,000、床 = `2 × 31,000` = **62,000** < 3,600,000 ✅。JSDoc `:22-24` の「62,000 ms」および runbook 12.2 の「58× 越え」（3,600,000 / 62,000 = 58.06）と一致 |
| backoff の所要時間 | 実所要は 2+4+8+16 = **30 s**、attempt 0 から数えた曲線全体は **31 s**。`totalBackoffMs` は後者を合算しており、床は安全側（過大）に出る。runbook 12.1 が両者を書き分けている ✅ |
| 上限の到達点 | `*BackoffMaxDelayMs = 300,000` は 1 s 基準で attempt 9 が初出（attempt 8 = 256,000）→「5回では bind しない」は正しい ✅ |
| 帯域外の既定4日の帰結 | 300,000 + 345,600,000 = 345,900,000 は 3,600,000 も 86,400,000 も超える →「既定のままだと制約2本が同時に破れる」は正しい ✅ |
| queue ceiling 3値 | miniflare 4.20260625.0 `dist/src/workers/queues/broker.worker.js:81` の `MAX_MESSAGE_SIZE_BYTES = 128 * 1e3` / `MAX_MESSAGE_BATCH_COUNT = 100` / `MAX_MESSAGE_BATCH_SIZE = 288 * 1e3` と**完全一致** ✅ |
| runbook 12.1 / 12.2 の全数と実値 | `DeliveryTuning` 27 フィールド ↔ 12.1 の 27 行、`IdentityTuning` 5 フィールド ↔ 12.2 の 5 行。**27 + 5 行すべて値が一致** ✅ |
| 正本の明示 | runbook 12 章前文 `:804-806` が「2つの宣言が source of truth、表は写し」「機械的な比較は無い」を明記し、機械的に pin される例外（consumer 由来4宣言 + `dlqRetentionMs`）を正しく限定している ✅ |
| `wranglerConfig.test.ts` の担保範囲 | `REQUEST_CONFIGS` = `wrangler.toml` + `.tpl` 2本の**3本**に対し `eventsMaxRetries` / `dlqMaxRetries`（DLQ consumer 側）/ `eventsMaxBatchTimeoutMs` / `retry_delay ?? 0` の4宣言を突き合わせ（`:235-250`）、`dlqRetentionMs` は `.tpl` 2本の header のみ（`:267-269`）→ JSDoc `:41-54` と runbook `:806` の記述はどちらも正しい ✅（R4 W-002 / W-003 の解消を確認） |
| `pruneMaxRowsPerPass` の bind 上限 | `rowRunner.pruneCompleted`（`:347-357`）は `DELETE … WHERE key IN (SELECT … LIMIT ?)` で **bind は status / completedBefore / limit の3本固定**。JSDoc `:137-144` の「bind 上限はこの値に届かない、3 bind」は現物と一致 ✅（R4 W-001 の解消を確認） |
| `jobsMaxRowsPerChunk` の記述 | 「100 は SQLite の per-statement bind 上限であって行数の上限ではない／1行あたり2 bind の文なら 50 行」は `CLAUDE.md` の 100 bind と整合し、`pruneMaxRowsPerPass` 側と逆のことを言っていた矛盾は解消済み ✅ |
| 制約1 の「DLQ の脚は配送を運ばない」 | `apps/web/app/worker/cloudflare/queueHandlers.ts:192-209` の `handleDlqBatch` は `loggableIdentity` で `eventId` / `type` だけをログし、全メッセージを `ack()` する。送信は1つも行わない ✅ |
| `dlqRetentionMs` の限界（未配送分を縛るのであって DLQ 滞在時間ではない） | 上記 `handleDlqBatch` の即 ack と整合。`tuning.ts:180-188` / runbook 5章 / 12.1 の3箇所が同じことを言っている ✅ |
| `types.ts` の「2文で全数」 | `finalizeRow`（`rowRunner.ts:303-320`）は単一代入リストで `status` と `completed_at` を同時に書く。`completed_at = NULL` を書くのは再駆動（`durableObjectBase.ts:350`）だけで、同じ文で `status='pending'` にして集合から外す。`quarantined` を書く文は他に存在しない（`git grep 'quarantined'` の書き込み側は上記2文のみ）✅ |
| `?? 0` の限界の記述 | 「`NULL` はキーセット述語の外に落ちる（比較が UNKNOWN）／ページ最終行だと cursor が 0 に潰れて次ページが先頭から返る」は `durableObjectBase.ts:283-309` の実際の述語・cursor 生成と一致 ✅ |
| 「spike はまだ無い、かつ今日は不可能」 | `JobHandlerRegistry` を実際に登録しているのは `__tests__/jobRunner.integration.test.ts` だけで、production 配線（`durableObjectBase.ts` の `jobRegistry?`）は空。JSDoc `:24-29` の断定は正しい ✅ |
| 偽の全数宣言の有無 | `tuning.ts:6-22` は「四つの理由が繰り返し現れる。**網羅でも排他でもない**。どれにも当たらない値は判断であって導出ではない」という**開いた形**で、27 フィールドを閉じた4分類に押し込んでいない。runbook 12.1 の行ごとの「What fixes it」が受け皿になっている ✅。12.3 の「制約は2本で全数」は据え置かれ、スロットル窓は 12.4 の別1本として外に置かれている ✅ |
| 追加テストの実効性 | `eventsMaxBatchTimeoutMs` を 30,000 → 20,000 に**実際に書き換えて実行** → 3本が赤（新設2本を含む）。復旧後 16 件全緑・`git status` clean を確認済み ✅ |
| 追加テストが偽陽性で通っていないか | `queueMaxRetryPeriodMs = 89,999` は制約1（689,999 < 3,600,000）にも制約2（≤ 86,400,000）にも掛からないので、赤くなるのは床のチェックだけ。「他の checker が代わりに throw していて通っている」形にはなっていない ✅ |
| 床 62,000 の担保 | 既存の `identity/__tests__/tuning.test.ts` が `RESERVATION_FLOOR_MS = 62_000` をちょうどで reject / +1 で accept の両側から固定している ✅（`CLAUDE.md` の保証則） |
| `provisional` / literal `#38` の残存 | `git grep -in provisional -- packages apps` 0件、`git grep -n "#38" -- packages/core/src/application` 0件 ✅（AC-19） |
| JSDoc に経緯・弁明が混入していないか | 追記はすべて「現在の状態」「限界」「再測定の条件」の形。「以前は provisional だった」「#38 が決めた」式の履歴・弁明は0件 ✅ |
| スコープ越え | application 層の変更は JSDoc と `__tests__/tuning.test.ts` の追加2本のみ。ロジック変更0、値変更0、export 変更0 ✅ |

## Blockers

なし。

## Warnings

なし。

## 蒸し返しの回避

`triage-keys.md` の6件はいずれも本レビューで扱っていない — `spec/usecases/identity.md` の C3 範囲 / `alarmSchedule.ts` の正本宣言の段落 / `types.ts` の `completed_at` nullability と `?? 0` の追跡 / 床のテストを3本目（90,000 ちょうどを accept する側）まで足すこと / 制約1 の左辺第2項の意味 / 運用値の写しが複数箇所にあること。上表で `?? 0` と制約1 に触れているのは、**JSDoc の記述が現物と一致しているかの確認**であって、決着済みの設計判断の蒸し返しではない。

## カバレッジ

変更ファイル一覧と1対1で対応させる。

| ファイル | 扱い | 結果 |
|---|---|---|
| `.thread/38/{adr,plan,progress,research,steps,testing}.md` | 契約確認のため `plan.md` を全読（受け入れ基準 AC-14 / AC-15 / AC-19 / AC-40 と本観点の対応を確認）。`adr.md` / `progress.md` / `research.md` / `steps.md` / `testing.md` は本ラウンドの判定に必要なかったので未読 | 指摘なし |
| `.thread/38/review/*` | **スキップ申告**（レビューの足場）。ただし `triage-keys.md` と `review-004-application.md` は既出判定と前ラウンド指摘の解消確認のために読了 | — |
| `README.md` | 差分読了。運用値の写しは1つも含まれず、`tuning.ts` と衝突しうる記述は無い | 指摘なし |
| `apps/web/app/worker/cloudflare/state.ts` | 差分読了。運用値・tuning への参照は無い（事実誤りの JSDoc 訂正のみ） | 指摘なし |
| `docs/runtime_cloudflare.md` | 本観点に当たる **12 章（12.1〜12.7）を全読**し、27 + 5 行の全値を `tuning.ts` / `identity/tuning.ts` と1行ずつ突き合わせ、12.3 の不等式と 12.4 の窓の不等式（900,000 < 3,600,000）、12.5 の「件数上限が縛らないもの」を実装と照合。他の章は runbook 観点の持ち分として未読 | 指摘なし。**値の一致は全行**。正本宣言（`:804-806`）と、写しが機械的に比較されないという限界の並記も現物どおり。R4 の W-002 は「例外は5宣言」の形へ開いて解消済み |
| `packages/core/src/adapters/cloudflare/__tests__/{alarmSchedule,durableObject,schema}.integration.test.ts` | **スキップ**（adapter 観点の持ち分） | — |
| `packages/core/src/adapters/cloudflare/alarmSchedule.ts` | **スキップ**（adapter 観点）。`tuning.ts` の「再武装を seek にしても1起床のコストは backlog から独立しない」の裏取りにのみ差分 hunk を参照 | — |
| `packages/core/src/adapters/cloudflare/durableObjectBase.ts` | 差分読了 + `listQuarantinedEvents` / `requeueQuarantinedEvent` の現物（`:256-355`）を確認。`types.ts` の JSDoc の裏取りに使用 | 指摘なし。`?? 0` の限界の記述が `types.ts` と同じ結論で、片方だけが育っている状態にはなっていない |
| `packages/core/src/adapters/cloudflare/schema/plan.ts` | **スキップ**（adapter 観点） | — |
| `packages/core/src/application/delivery/__tests__/tuning.test.ts` | 差分 + 現物全読。**実際に `eventsMaxBatchTimeoutMs` を 20,000 に変えて赤化を確認し、復旧済み**（16 件全緑・`git status` clean） | 指摘なし。追加2本は形骸化していない。宣言から床を再計算する側と床の直下を弾く側の対で、JSDoc / runbook が書き下ろした 90,000 が置き去りにならない |
| `packages/core/src/application/delivery/tuning.ts` | 現物全読 + 全数値を手計算で検証 + 主張の裏取り（`rowRunner.ts` / `queueHandlers.ts` / `wranglerConfig.test.ts` / miniflare broker） | 指摘なし。R4 の W-001（`pruneMaxRowsPerPass` の bind 上限）と W-003（`dlqMaxRetries` の対応キー）はいずれも現物で解消を確認 |
| `packages/core/src/application/delivery/types.ts` | 差分読了 + 主張の裏取り（`rowRunner.finalizeRow` / `durableObjectBase.requeueQuarantinedEvent`） | 指摘なし。「2文で全数」「順序が total なのは列型ではなく2文が担保」「`?? 0` は total read であって recovery ではない」はいずれも現物と一致 |
| `packages/core/src/application/identity/tuning.ts` | 現物全読 + 既存 `identity/__tests__/tuning.test.ts` を全読 | 指摘なし。床 62,000 と「58× 越え」は手計算と一致し、既存テストが両側から固定している。「スロットル窓をここに置かない」理由も実装（フィールド不在）と一致 |
| `spec/database/index.md` | 差分 hunk 読了（本観点は spike の訂正と `:471` の走査量の記述のみ） | 指摘なし。`tuning.ts` の「spike はまだ無く、今日は不可能」と runbook 12 章前文の三者が同じことを言っている |
| `spec/inventory/adapter.md` | 差分読了 | 指摘なし（運用値の記述は伸びていない） |
| `spec/inventory/test.md` | 差分読了 | 指摘なし（変更は TC-outboxDelivery-006 の EQP 判定点の1行のみで、運用値の記述は含まれない） |
| `spec/testcases/async/outboxDelivery.md` | 差分読了 | 指摘なし |
| `spec/usecases/identity.md` | 差分読了 + `identity/tuning.ts` との突き合わせ | 指摘なし。全数宣言も委任先も増えていない |

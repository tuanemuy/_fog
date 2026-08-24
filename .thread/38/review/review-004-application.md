# Application / 運用値 Review #004

**Date:** 2026-08-24
**Round:** 4回目

## Summary

- **Blockers: 0**
- **Warnings: 3**
- **Verdict: Approved（条件つき）** — 運用値は1つも動いておらず、`createDeliveryTuning` / `createIdentityTuning` の構築時検証は実際に計算しても全て通る。JSDoc の数値・依存関係・担保主体もほぼ全て実装と一致している。残る3件はいずれも**同じ値について2箇所が食い違った根拠を述べている**類のもので、値そのものは正しい。次のコミットで潰せる範囲。

### ゼロベースで実際に計算・実行した確認

| 検証 | 結果 |
|---|---|
| 配送の制約1（`queueMaxRetryPeriodMs + dlqRetentionMs < resetTokenTtlMs`） | 300,000 + 600,000 = **900,000 < 3,600,000** ✅（余裕 4×） |
| 配送の制約2（`… <= publishedRetentionMs`） | 900,000 ≤ **86,400,000** ✅（余裕 96×） |
| queue retry 期間の床（第3のチェック） | `3 × (0 + 30,000)` = **90,000** ≤ 300,000 ✅（余裕 3.33×） |
| identity の予約 TTL の床 | `2 × (1,000+2,000+4,000+8,000+16,000)` = **62,000** < 3,600,000 ✅（余裕 58.06×） |
| 帯域外の既定4日の帰結 | 300,000 + 345,600,000 = 345,900,000 > 3,600,000 かつ > 86,400,000 → **制約2本が同時に破れる**の記述は正しい ✅ |
| queue ceiling 3値 | miniflare 4.20260722.0 `broker.worker.js:84` の `MAX_MESSAGE_SIZE_BYTES = 128*1e3` / `MAX_MESSAGE_BATCH_COUNT = 100` / `MAX_MESSAGE_BATCH_SIZE = 288*1e3` と**完全一致** ✅ |
| 値が1つも動いていないか | `tuning.ts` の diff hunk は全て JSDoc 領域（`DELIVERY_TUNING_DEFAULTS` / `IDENTITY_TUNING_DEFAULTS` の本体に hunk が1つも掛かっていない）✅ |
| `provisional` / literal `#38` の残存 | `packages/core/src/application/` 配下0件、`.thread` を除く追跡対象で `#38` 0件 ✅ |
| runbook 12.1 / 12.2 の全数 | `DeliveryTuning` 27 フィールド ↔ 12.1 の 27 行、`IdentityTuning` 5 フィールド ↔ 12.2 の 5 行、**値も全て一致** ✅ |
| backoff の所要時間 | `applyPublishFailure` / `applyJobFailure` は `nextAttempt = attempt + 1` で `backoffDelayMs` を呼ぶので実所要は 2+4+8+16 = **30 s**、`totalBackoffMs` は attempt 0..4 を合算して **31 s**。runbook 12.1 の `relayMaxAttempts` 行が「実際に取られる遅延は 2/4/8/16 で ≈30 s、attempt 0 から数えた曲線全体は 31 s」と**両方を書き分けている**ので偽ではなく、床は安全側（過大）に出ている ✅ |
| 上限の到達点 | `*BackoffMaxDelayMs = 300,000` は 1 s 基準で attempt 9 で初めて到達（attempt 8 は 256,000）→ runbook「5回では bind しない」は正しい ✅ |
| 追加テストの実効性 | `eventsMaxBatchTimeoutMs` を 30,000 → 20,000 に一時的に変えたところ **3本が赤**（`puts the declared consumer settings at the quoted floor` を含む）。確認後 `git status` clean に復旧済み ✅ |
| `wranglerConfig.test.ts` の担保範囲 | `REQUEST_CONFIGS` = ローカル + `.tpl` 2本の3本に対し `eventsMaxRetries` / `dlqMaxRetries` / `eventsMaxBatchTimeoutMs` / `retry_delay ?? 0` の4宣言を突き合わせ、`.tpl` 2本の header の `--message-retention-period-secs 600` を `dlqRetentionMs / 1000` と突き合わせている → JSDoc の「4宣言を全 request Worker config と突き合わせる」は正しい ✅ |
| `types.ts` の「2文で全数」 | `outbox_events` に `completed_at` を書く文は INSERT（`outboxWriter.ts:37`、`status='pending'` 同時書き）/ `finalizeRow`（`rowRunner.ts:303-310`、単一代入リストで `status` と同時）/ 再駆動（`durableObjectBase.ts:350`、`status='pending'` と同時に `NULL`）の3文のみ。**INSERT は `pending` を書くので `quarantined ∧ completed_at IS NULL` を作れず、不変条件は成立する** ✅ |
| `spec/usecases/identity.md:11` の持ち分 | 「暫定値」→「実走行の測定ではない」への書き替えは、(i)(ii)(iii) それぞれの確定形を述べるだけで**全数宣言も委任先も増やしていない**。(ii) の「床は不等式の右辺に追随するが宣言値は追随しない」は `createIdentityTuning` の実装（床は `delivery` から毎回再計算、宣言値は literal）と一致 ✅ |
| JSDoc に経緯・弁明が混入していないか | 新規追記はすべて「現在の状態」「限界」「再測定の条件」の形で、「以前は provisional と書いていた」式の履歴・弁明は0件 ✅ |
| スコープ越え | application 層で触れたのは `delivery/tuning.ts` / `delivery/types.ts` / `identity/tuning.ts` / `delivery/__tests__/tuning.test.ts` の4本のみ。ロジック変更0、値変更0 ✅ |

## Blockers

なし。

## Warnings

### W-001 — `delivery/tuning.ts:136` / `pruneMaxRowsPerPass` — 「100 bind の内側に収めた」という根拠が、runbook とアダプター自身の JSDoc の両方と正面から矛盾する

`packages/core/src/application/delivery/tuning.ts:136`:

```ts
  /** Rows one prune sweep may delete (kept inside the 100-bind ceiling). */
  pruneMaxRowsPerPass: number;
```

一方 `docs/runtime_cloudflare.md:831`（本 PR が新設した 12.1 の行）:

> `pruneMaxRowsPerPass` | 50 | a judgement about how much one pass may delete inside a single transaction. **The bind ceiling does not apply here**: the `DELETE … WHERE key IN (SELECT … LIMIT ?)` form spends three binds whatever the row count

さらに `packages/core/src/adapters/cloudflare/rowRunner.ts:333-335`（`pruneCompleted` の JSDoc）:

> the subquery's `LIMIT` consumes no bind parameter per row, so the 100-parameter ceiling is not in play.

**実装を確認した結果、runbook とアダプターが正しい。** `pruneMaxRowsPerPass` の唯一の読み手は `jobRunner.ts:361,367` → `rowRunner.pruneCompleted`（`rowRunner.ts:347-357`）であり、発行される文は `DELETE … WHERE key IN (SELECT … WHERE status = ? AND completed_at < ? ORDER BY completed_at LIMIT ?)` の**3 bind 固定**。行数に比例する bind は存在しない。

**実害**: 本 PR の C2 は「`tuning.ts` の JSDoc を確定形にする」ことであり、runbook 12 章の前文は `tuning.ts` を**正本**と宣言している。その正本側だけが、この1行について「100 bind の上限に収めた値である」という**掛かっていない制約**を確定根拠として述べている。この値を将来 100 を越えて上げようとする読み手は、正本を読むと存在しない天井に当たり、runbook を読むと自由だと分かる。どちらを信じるかで判断が割れる。値（50）は正しいので、直すのは括弧内の1句だけで足りる（例: 上限ではなく「1トランザクションで消してよい量の判断であり、bind 上限は掛からない」）。

なお `jobsMaxRowsPerChunk` 側に本 PR が足した「1行あたり1 bind を超える文はこの値を割る」という記述は正しく、そちらと**同じ括弧書きの形で逆のことを言っている**のが紛らわしさの原因になっている。

### W-002 — `docs/runtime_cloudflare.md:806` — 「機械的に突き合わされる唯一の例外は `dlqRetentionMs`」が偽（同じテストが他に4宣言を突き合わせている）

12 章の前文:

> The limit that comes with the copy: **nothing compares the two mechanically.** … **The single exception is `dlqRetentionMs`**, and even there the test (`wranglerConfig.test.ts`) pins the declaration against the `.tpl` headers, not against this document.

`wranglerConfig.test.ts:234-258`（`queue consumer config matches the declared delivery tuning`）は `REQUEST_CONFIGS` 3本すべてに対して **`eventsMaxRetries` / `dlqMaxRetries` / `eventsMaxBatchTimeoutMs` / `eventsRetryDelayMs`（`retry_delay ?? 0`）の4宣言**を突き合わせている。`dlqRetentionMs` はその5つ目にすぎない。

しかも `tuning.ts` の JSDoc は**正しく**「4宣言を全 request Worker config と突き合わせる」と書いており（`tuning.ts:41-53`）、runbook 12 章の前文だけが「例外は1つ」と述べている。つまり**正本と写しが、機械的担保の広さについて食い違っている**。

**実害**: この前文は「この章が古びても誰も気づかない」という**限界の宣言**として置かれており（`CLAUDE.md` の保証則を満たすための一句）、その限界の範囲を過大に述べている。`eventsMaxRetries` を動かした人が「機械的な担保は無いから自分で全部追う」と思い込み、実際には赤くなるテストの意味を取り違える。逆方向のリスクは無いが、**閉じた形（"The single exception is …"）で書かれた偽の全数宣言**である点は本ラウンドの観点そのものに当たる。「例外は `dlqRetentionMs` を含む queue consumer 由来の5宣言であり、いずれも `.tpl` / `wrangler.toml` に対する pin であってこの文書に対する pin ではない」に開けば足りる。

### W-003 — `delivery/tuning.ts:41-44` — `dlqMaxRetries` の config 側の対応キーが `dead_letter_queue` になっている

```
 * **Where a declared value meets the real setting.** `eventsMaxRetries`,
 * `dlqMaxRetries` and `eventsMaxBatchTimeoutMs` also appear in the request
 * Worker's wrangler config (the events consumer's `max_retries` /
 * `dead_letter_queue` / `max_batch_timeout`), …
```

3値と3キーが位置対応で並んでいるが、`dlqMaxRetries` の対応物は **DLQ consumer の `max_retries`**（`wrangler.toml:80`、テストは `wranglerConfig.test.ts:241` で `dlq?.maxRetries` と突き合わせている）であり、`dead_letter_queue` ではない。`dead_letter_queue` はそもそも数値宣言の対応物を持たず、テストでは `events?.deadLetterQueue === dlq?.queue` という**名前の一致**として別に検証されている（同 254 行）。runbook 12.1 の該当行（`:833`）は「mirrors the DLQ consumer's `max_retries`」と**正しく**書いているので、ここでも正本側だけが誤っている。

**実害**: 小さいが実在する。`dlqMaxRetries` を動かす読み手が JSDoc の案内どおり `dead_letter_queue` を見に行くと、そこには文字列しか無く、動かすべき `max_retries = 1`（DLQ consumer 側）に辿り着かない。`(the events consumer's max_retries / max_batch_timeout, and the DLQ consumer's max_retries)` のように主語を分ければ足りる。

## 蒸し返しの回避

指示のあった3件（ADR-036 / ADR-033 決着済み）は本レビューで一切扱っていない — `?? 0` の挙動 / 運用値の写しが複数箇所にあること / 床のテストを3本目（`90,000` ちょうどを accept する側）まで足すこと。`triage-keys.md` は R1 時点で `wont-fix` / `defer` ゼロ件なので、他に回避対象は無い。

## カバレッジ

変更ファイル一覧と1対1で対応させる。

| ファイル | 扱い | 結果 |
|---|---|---|
| `.thread/38/{adr,plan,progress,research,steps,testing}.md` | 契約確認のため `plan.md` を全読、`adr.md` の ADR-007 / ADR-008 を精読（3階層上限・#37 実測 3.4 ms/1,000 行の導出根拠の照合）。`progress.md` / `research.md` / `steps.md` / `testing.md` は本観点の判定に必要なかったので未読 | 指摘なし |
| `.thread/38/review/*`（20ファイル） | **スキップ申告**（レビューの足場） | — |
| `README.md` | 差分全読。運用値の写しは1つも含まれておらず、`tuning.ts` と衝突しうる記述は無い。D1 / #73 / #79 の記述はいずれも別観点の持ち分 | 指摘なし |
| `apps/web/app/worker/cloudflare/state.ts` | 差分 + 現物全読。「`fetch` handler が無条件 404 を返す」は `export default { fetch(): Response { … 404 } }` と一致（事実誤りの訂正が正しく入っている） | 指摘なし |
| `docs/runtime_cloudflare.md` | 本観点に当たる **5章（帯域外設定3つ）と 12 章（12.1 / 12.2 / 12.3 / 12.4 / 12.5）を全読**し、27+5 行の全値を `tuning.ts` と突き合わせ、12.3 / 12.4 の不等式と `spec/database/index.md:786` を突き合わせた。他の章は runbook 観点の持ち分として未読 | **W-002**。値の一致は全行 ✅。`message_retention_period` が縛るのは未配送分であって DLQ 滞在時間ではないという限界（5章 :326 / 12.1 `dlqRetentionMs` 行 / `tuning.ts:173-181`）は3箇所で整合。12.3 の「制約は2本で全数」とスロットル窓を外側の別1本として扱う形も `spec/async/index.md` の全数宣言を壊していない |
| `packages/core/src/adapters/cloudflare/__tests__/{alarmSchedule,durableObject,schema}.integration.test.ts` | **スキップ**（adapter 観点の持ち分）。差分本文の該当 hunk のみ通読 | — |
| `packages/core/src/adapters/cloudflare/alarmSchedule.ts` | **スキップ**（adapter 観点）。`tuning.ts` の「再武装を seek にしても1起床のコストは backlog から独立しない」の裏取りのため `:34` の索引コメントのみ参照 | — |
| `packages/core/src/adapters/cloudflare/durableObjectBase.ts` | 差分読了 + `listQuarantinedEvents` / `requeueQuarantinedEvent` の現物（`:256-310` / `:340-355`）を確認。`types.ts` の JSDoc が主張する「2文で全数」と `?? 0` の限界の記述が現物と一致することの裏取りに使用 | 指摘なし |
| `packages/core/src/adapters/cloudflare/schema/plan.ts` | **スキップ**（adapter 観点）。差分 hunk のみ通読 | — |
| `packages/core/src/application/delivery/__tests__/tuning.test.ts` | 差分 + 現物全読。**実際に `eventsMaxBatchTimeoutMs` を 20,000 に変えて赤化を確認し、復旧済み**（`git status` clean、16件全緑に復帰） | 指摘なし。追加2本は形骸化していない。`QUEUE_RETRY_FLOOR_MS` を宣言から再計算する側（`:92-98`）と床の直下を弾く側（`:100-108`）の対で、JSDoc / runbook が書き下ろした 90,000 が置き去りにならない形になっている |
| `packages/core/src/application/delivery/tuning.ts` | 現物全読 + 全数値を手計算で検証 | **W-001 / W-003**。それ以外の JSDoc は実装と一致。「4種の理由は網羅でも排他でもない」という**開いた形**が、runbook 12.1 の行ごとの「What fixes it」で受けられているので「何も言っていない記述」にはなっていない |
| `packages/core/src/application/delivery/types.ts` | 差分読了 + 主張の裏取り（`outboxWriter.ts` / `rowRunner.ts` / `durableObjectBase.ts`） | 指摘なし。「keyset の形は settled」「順序が total なのは列型ではなく2文が担保している」「`?? 0` は total read であって recovery ではない」はいずれも現物と一致し、限界も明記されている |
| `packages/core/src/application/identity/tuning.ts` | 現物全読 + `__tests__/tuning.test.ts`（既存）を全読 | 指摘なし。書き下ろされた床 62,000 は既存テストの `RESERVATION_FLOOR_MS` が両側から固定しており（`:26-45`）、`CLAUDE.md` の保証則を満たす。「スロットル窓はここに置かない」の理由（読み手が未着地、置くと roster が実装と食い違う）も実装と一致 |
| `spec/database/index.md` | 差分 hunk 全読 + `:786` / `:787`（窓の長さの制約と2層1定数）を参照 | 指摘なし。`:480` の spike の訂正は「成立条件（handler が1つ以上）＋それまでの値は導出」の形になっており、`tuning.ts` の「What has not happened is a spike … and it cannot」と runbook 12 章前文の3者が同じことを言っている |
| `spec/inventory/adapter.md` | 差分読了 | 指摘なし（本観点で見るべき運用値の記述は「制約2本」の再掲のみで、伸びていない） |
| `spec/inventory/test.md` | 差分読了 | 指摘なし |
| `spec/testcases/async/outboxDelivery.md` | 差分読了 | 指摘なし |
| `spec/usecases/identity.md` | 差分読了 + `identity/tuning.ts` との突き合わせ | 指摘なし。「3群」という既存の数を伸ばしておらず、委任先も増えていない。(i) の確定（900,000 / 300,000）は runbook 12.4 が持ち、コードに置かない理由も両方に書かれている |

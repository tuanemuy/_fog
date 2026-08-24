# Application / 運用値 Review #003

**Date:** 2026-08-24
**Round:** 3回目

## Summary

- **Blockers:** 1
- **Warnings:** 6
- **Verdict:** CHANGES REQUESTED

**数値は1つも動いていない。** 差分の該当ハンク（`delivery/tuning.ts` の `@@ -3,24 / -28,7 / -63,7 / -117,6 / -139,8 / -196,10`、`identity/tuning.ts` の `@@ -14,9`、`types.ts` の `@@ -141,9`）は全部 JSDoc で、`DELIVERY_TUNING_DEFAULTS` / `IDENTITY_TUNING_DEFAULTS` のリテラル領域にも `createDeliveryTuning` / `createIdentityTuning` の検証本体にも1行も掛かっていない。構築時バリデーションを自分で計算した:

- 第3チェック（`queueMaxRetryPeriodMs` の床）: `3 × (0 + 30,000) = 90,000 ≤ 300,000` ✅（JSDoc の「floor of 90,000 ms」と一致）
- 配送の制約1: `300,000 + 600,000 = 900,000 < 3,600,000` ✅（4倍の余裕）
- 配送の制約2: `900,000 ≤ 86,400,000` ✅（96倍の余裕）
- identity の予約 TTL 床: `totalBackoffMs = 1,000+2,000+4,000+8,000+16,000 = 31,000`、`2 × 31,000 = 62,000 < 3,600,000` ✅（58倍。`identity/__tests__/tuning.test.ts:18` が `RESERVATION_FLOOR_MS` として両側から固定済み）
- `dlqRetentionMs` 未設定時の既定4日: `300,000 + 345,600,000 = 345,900,000` は `resetTokenTtlMs` も `publishedRetentionMs` も超える ✅（「両方が同時に破れる」は正しい）
- runbook 章12 の全27行（delivery 22 + identity 5）を `tuning.ts` / `identity/tuning.ts` のリテラルと1つずつ突き合わせ、**全て一致**。正本の明示（`:806`「Those two declarations are the source of truth」）と、機械照合が無いという限界の並記もある ✅
- 12.1 の導出の検算: `10 × 2,000 = 20,000 行 × 3.4 ms/1,000 = 68 ms ≒ 70 ms` ✅ / `20 × 100 = 2,000 行 = 6.8 ms ≒ 7 ms` ✅ / `relayBackoffMaxDelayMs` が初めて拘束するのは attempt 9 ✅ / 実効遅延 `2+4+8+16 = 30 s`・attempt 0 からの総和 `31 s` の書き分け ✅
- 差分外の裏取り: `handleDlqBatch`（`queueHandlers.ts:192-209`）は `retry()` を1つも持たず全メッセージを `ack()` ✅ / `wranglerConfig.test.ts` は4宣言を request Worker 全3構成に、`--message-retention-period-secs 600` を `.tpl` 2本に突き合わせ、`retry_delay` 不在を `0` として読む ✅ / wrangler は `4.114.0`、`cli.js` に `message-retention-period-secs` と `1209600` / `86400` が実在 ✅ / `git grep "#38"` は `.thread/` 以外0件・`provisional` は全ツリー0件 ✅（AC-19 / AC-37）

Blocker は1件だけで、**この PR が自分で足したテストと、この PR が自分で書いた runbook の2文が、同じ事実について正面から食い違っている**という形のもの。潰さないと「何がその値を機械的に固定しているのか」という本 PR の中心的な主張が、runbook 側で偽のまま残る。

## Blockers

### [B-001] `docs/runtime_cloudflare.md:328` / `:837` — 90,000 ms の床が「どこにも固定されていない」と書いてあるが、この PR がそれを固定するテストを足している

- **場所:**
  - `docs/runtime_cloudflare.md:328` — 「a floor of 90,000 ms against the declared 300,000, **computed from today's declared values and not itself pinned anywhere**」
  - `docs/runtime_cloudflare.md:837`（12.1 の `queueMaxRetryPeriodMs` 行）— 「**That 90,000 is computed from today's declared values**: move `eventsMaxBatchTimeoutMs` or `eventsRetryDelayMs` and the floor moves while this figure goes stale in silence, **because the check compares the expression and not the number**」
- **食い違う相手:**
  - `packages/core/src/application/delivery/__tests__/tuning.test.ts:19-23` — `const QUEUE_RETRY_FLOOR_MS = 90_000;` と、そのコメント「Pinned from both sides below, so that moving one of those declarations lands here rather than **leaving the number quoted in the JSDoc and the runbook behind**」
  - 同ファイル `:92-98` — `expect(eventsMaxRetries * (eventsRetryDelayMs + eventsMaxBatchTimeoutMs)).toBe(QUEUE_RETRY_FLOOR_MS)`
  - `packages/core/src/application/delivery/tuning.ts:69-71` — 「a number computed from the three declarations above rather than one of its own, which `__tests__/tuning.test.ts` **recomputes and pins so that moving any of them cannot leave it behind**」
- **理由:** `eventsMaxBatchTimeoutMs` を 40,000 へ動かすと `3 × (0 + 40,000) = 120,000` になり、`tuning.test.ts:92-98` が**赤になる**。つまり「the check compares the expression and not the number」という理由づけは、**この PR の後では偽**である（式だけを見る第3チェックとは別に、数を見るテストが1本立った）。「not itself pinned anywhere」も同様に偽。
- **影響:** 本レビュー観点の中心（「担保主体 — 何がその値を機械的に固定しているのか」）そのものを、runbook が**実際より弱く**書いている。runbook は operator と次に値を動かす人が読む正本側の説明であり、そこに「この数は黙って古びる」と書いてあると、床の変更が無検査であるという誤った前提で作業される。加えて、同じ PR の中の JSDoc とテストコメントが正反対を主張しているので、どちらが現況かを読み手が判定できない。
- **背景（スコープの観点）:** R2 の application W-004 に対する取り決めは「**テストは足さない。** 90,000 に『今日の宣言値から計算した値であり、動かすと黙って古びる』を1句」（`.thread/38/review/plan-002.md:40` / `:58`）だった。実装は**テストを足す**方の選択肢を採った（`.thread/38/testing.md:240` に記録あり）が、runbook 側は**足さない前提で書いた限界の文**をそのまま残している。B-001 はその取り残しである。
- **提案:** テストを足した事実に runbook を合わせる。`:837` は「the floor is recomputed from the three declarations and pinned to 90,000 by `delivery/__tests__/tuning.test.ts`; moving one of them turns the suite red. **What is not pinned is this table's copy of the number** — chapter preamble の『nothing compares the two mechanically』がここにも掛かる」の形へ。`:328` の「not itself pinned anywhere」は削除するか同じ形へ書き替える。**逆向き（テストを外して文を残す）は採らない** — CLAUDE.md の保証則に対してテストのほうが強い担保である。

## Warnings

### [W-001] `packages/core/src/application/delivery/types.ts:158-159` — 「non-null として読んでよい」の根拠が現物と合っていない

- **場所:** `QuarantinedEventCursor` の JSDoc、「That is why `listQuarantinedEvents` (`durableObjectBase.ts`) may read the column as non-null.」
- **理由:** 現物は non-null として読んでいない。`durableObjectBase.ts:299` は `{ completedAt: last.completed_at ?? 0, ... }`、`:478`（`toQuarantinedSummary`）も `completedAt: row.completed_at ?? 0` で、**行の型は `completed_at: number | null`（`:468`）のまま `?? 0` で潰している**。段落が組み立てている不変条件（2文だけが `status` を書くので `quarantined` の行は必ず `completed_at` を持つ）自体は現物と一致している（`rowRunner.ts:303-310` の単一代入リストと `durableObjectBase.ts:338-340` の再駆動文を確認）が、**その不変条件に寄りかかっている読みがコードに1つも無い**ので、結論の1文だけが宙に浮いている。
- **さらに:** `?? 0` は安全な退避でもない。仮に `NULL` の行が末尾に来ると cursor は `{completedAt: 0}` になり、次ページの述語 `completed_at > 0 OR (completed_at = 0 AND id > ?)` が**先頭から全件を返す**（無限ページング）。段落の「Limit」節は「`NULL` は述語の外に落ちる」と正しく書いているのに、その帰結が `?? 0` の側に及ぶことは書かれていない。
- **提案:** (a) 最後の1文を落として「不変条件はあるが、コードは `?? 0` で防御的に読んでいる」と書くか、(b) 実際に non-null で読む（`completed_at` を `number` として扱い、`?? 0` を外す）かのどちらか。**現状は「根拠を書いたが誰もその根拠を使っていない」形**であり、JSDoc の主張と現物のどちらが正かを次の読み手が判定できない。

### [W-002] `packages/core/src/application/delivery/tuning.ts:6-9` / `:190-196` — 「platform ceiling」「Measured Cloudflare Queue ceilings」に、runbook が持っている限界が並記されていない

- **場所:** 新しい前文の「a platform ceiling this module records (**the three queue ceilings**, and the bind-parameter budget behind `jobsMaxRowsPerChunk`)」と、`queueMaxBatchCount` / `queueMaxBatchBytes` / `queueMaxMessageBytes` の JSDoc「**Measured Cloudflare Queue ceilings** (miniflare's queues broker: …)」。
- **理由:** 3値の出所は miniflare の queues broker の定数であって Cloudflare の Queue ではない。runbook 12.1 は3行とも「**Unverified against the production Queue**」を明記している（`:839-841`）が、**正本として指名されているモジュール側にその限界が無い**。前文が「The values are settled」と宣言したことで、「プラットフォームの天井として確定済み」と読める強さになった。`jobsMaxRowsPerChunk` の 100 は CLAUDE.md が持つ本物のプラットフォーム上限なので、同じ「platform ceiling」の括りに入れると差が消える。
- **提案:** フィールド JSDoc に「miniflare の定数であり production の Queue に対しては未検証」を1文足す（runbook 側の文言を写す）。`Measured` の語も「read off miniflare's broker constants」へ。**runbook にしか限界が無い状態は、正本を `tuning.ts` に置いた本 PR の設計と逆向きである。**

### [W-003] `packages/core/src/application/delivery/__tests__/tuning.test.ts:100-108` — 床が片側からしか固定されていない

- **場所:** `rejects a retry period one millisecond below that floor`（`QUEUE_RETRY_FLOOR_MS - 1` が弾かれることだけを見る）。
- **理由:** 「床がちょうど 90,000 である」を主張するには**通る側**も要る。第3チェックを `<` から `<=` に変えると実効的な床は 90,001 になるが、89,999 は依然として弾かれるのでこのテストは緑のまま、JSDoc の「a floor of 90,000 ms」だけが 1 ms ずれる。**identity 側は同じ形を両側から固定している**（`identity/__tests__/tuning.test.ts:26-39` の `rejects … at the floor exactly` + `accepts … one millisecond above the floor`）ので、delivery 側だけ非対称。
- **副次:** 追加2本とも `isSystemError` と `CONFIGURATION_ERROR` しか見ない。3つのチェックが同じコードを投げるので、**どのチェックが throw したかは固定されていない**。今日は 89,999 を渡すと第3チェックしか成立しえないので実効的だが、既定値が動くと形骸化しうる。
- **提案:** `accepts a retry period exactly at the floor`（`createDeliveryTuning({ queueMaxRetryPeriodMs: QUEUE_RETRY_FLOOR_MS })` が通る）を1本足す。可能なら `error.message` に `queueMaxRetryPeriodMs must cover` が含まれることも見る。

### [W-004] `packages/core/src/application/delivery/tuning.ts:264-268` / `docs/runtime_cloudflare.md:860` — 「the far end of that bound」で何かが届くことになっているが、そこには配送が無い

- **場所:** 制約1の理由「the second term is the worst-case age a message can reach on its way to the DLQ handler … **Holding the sum under the TTL is what makes the link still work at the far end of that bound.**」（runbook 12.3 も「a delivery that takes the whole budget must still carry a link that works」）。
- **理由:** その「far end」は DLQ ハンドラであり、`handleDlqBatch` はログ1行を書いて `ack()` するだけでメールを1通も出さない（8.6 が同じ文書の中でそう書いている）。**実際にリンクを届けうる最後の機会は events queue の最終 retry** であり、それは `queueMaxRetryPeriodMs` だけで押さえられる。`+ dlqRetentionMs` は保守側へのマージンとして正しい（したがって値としては安全）が、**帰結の帰属先が実体の無い点になっている**。旧稿の「re-driving from the DLQ late in its stay」を落とした狙いは実在しない操作を書かないことだったのに、同じ形が「far end」という言い方で残っている。
- **提案:** 「what has to hold is that the **last events-queue retry** still finds the token live; the sum is a conservative stand-in for that window, since the DLQ leg carries no delivery」の形へ。`spec/async/index.md` の制約2本の全数宣言には触れない（左辺は据え置き）。

### [W-005] `docs/runtime_cloudflare.md:808` — 「takes four forms」が閉じた宣言に読め、次の句が自分でそれを開いている

- **場所:** 「**These are settled, and what settles them takes four forms** — …。**A value that matches none of the four is a judgement** …」
- **理由:** 「四つの形を採る」と言い切った直後に「四つのどれにも当たらない値」を認めているので、その1文だけを読むと矛盾する。`tuning.ts:7` は同じ分類に「**they are neither exhaustive nor disjoint**」を付けており、そちらは矛盾しない。逆に開きすぎて無内容にもなっていない（catch-all の「judgement」があるので分類は全域を覆う）。**壊れているのは runbook 側の言い方だけ。**
- **提案:** 「four forms recur, and they are neither exhaustive nor disjoint」へ揃える。

### [W-006] `docs/runtime_cloudflare.md:810` — spike で見直す対象を「三階層すべて」と書いているが、tier 3 は spike では動かない

- **場所:** 「the spike runs once the first handler lands …, and **the three-tier job bound is what to revisit** then」
- **理由:** `tuning.ts:25-27` は「**tiers 1 and 2 are the values to revisit then (tier 3 is the bind ceiling and moves only with SQLite)**」と正しく書いており、tier 3（`jobsMaxRowsPerChunk = 100`）は SQLite の bind 上限なので実走行の測定では1ミリも動かない。12.1 の当該行（`:823`）も「SQLite's 100-bind ceiling」と書いているので、矛盾しているのは章の前文1行だけ。
- **提案:** 「tiers 1 and 2 are what to revisit; tier 3 is the bind ceiling and moves only with SQLite」へ。

### [W-007] スコープ — `delivery/__tests__/tuning.test.ts` に2本足したことが plan.md のテスト方針に反映されていない

- **場所:** `.thread/38/plan.md:132`「**テストは1本も足さない — 上の EQP アサーション以外は。**」/ `.thread/38/steps.md:116`「**テストを1本も足さない**」/ `.thread/38/review/plan-002.md:40`「**テストは足さない。**」
- **理由:** 実装は `puts the declared consumer settings at the quoted floor` と `rejects a retry period one millisecond below that floor` の2本を足している。`.thread/38/testing.md:240` には記録があるが、plan.md / steps.md の方針文と ADR には反映されていない（ADR-032 まで見て該当なし）。
- **判定:** **足したこと自体は正しい**（CLAUDE.md の保証則に対して、限界の並記よりテストのほうが強い担保である）。問題は、方針を書き替えないまま実装だけ動かした結果として **B-001 の取り残しが生まれた**こと。
- **提案:** plan.md のテスト方針と steps.md の該当行を「EQP アサーションと、床 90,000 を固定する2本」に更新し（または ADR を1本起こし）、B-001 と同じコミットで runbook の2文を直す。**方針・テスト・runbook の3つが揃って初めて「担保主体が正しく書かれている」になる。**

## カバレッジ

| ファイル | 判定 | 備考 |
|---|---|---|
| `.thread/38/review/*`（14ファイル） | **スキップ** | レビューの足場。Phase 7 で削除される。ただし `plan-002.md` / `review-002-application.md` は B-001 / W-007 の背景確認のためだけに参照した |
| `.thread/38/adr.md` | 参照のみ | ADR-008 / 013 / 019 / 021 / 027 / 030 / 032 を確認。テスト追加を認める ADR は無い（W-007） |
| `.thread/38/plan.md` | **確認・W-007** | 受け入れ基準 AC-14 / AC-15 / AC-16 / AC-17 / AC-19 / AC-40 を担当分として検証（下記）。テスト方針が実装と食い違う |
| `.thread/38/progress.md` | 参照のみ | 起票候補と AC-36 の突き合わせ表。本観点の判断材料にはならない |
| `.thread/38/research.md` | 参照のみ | |
| `.thread/38/steps.md` | 参照のみ | `:116`「テストを1本も足さない」が W-007 の根拠 |
| `.thread/38/testing.md` | 参照のみ | `:240` が追加2本を記録している（W-007 の唯一の記録先） |
| `README.md` | **確認・問題なし** | 運用値の記述を持たない。`#38` 0件 |
| `apps/web/app/worker/cloudflare/state.ts` | **確認・問題なし** | JSDoc 1箇所。運用値に無関係 |
| `docs/runtime_cloudflare.md` | **B-001 / W-004 / W-005 / W-006** | 章12 の全27行を `tuning.ts` / `identity/tuning.ts` と1対1で突き合わせて**全て一致**。正本の明示と機械照合が無いという限界の並記もある。章5 の帯域外3件・章4 の step 4（既定4日）・12.3 の制約2本・12.4 のスロットル窓（900,000 < 3,600,000）・12.5 の「索引名を書かない」（AC-40）はいずれも成立している |
| `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts` | **スキップ**（adapter 観点） | 運用値の判断点を含まない |
| `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts` | **確認・問題なし** | 「provisional（#38 が決める）」→「宣言値に縛らず上限を override する」へ。アサーションは1つも変わっていない。`listQuarantinedEventsLimit` / `jobsMaxJobsPerPass` / `relayMaxRowsPerPass` の override 形も従前どおり |
| `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts` | **スキップ**（adapter 観点） | コメントのみ。運用値を含まない |
| `packages/core/src/adapters/cloudflare/alarmSchedule.ts` | **スキップ**（adapter 観点） | 12.5 との整合（1起床のコストが backlog から独立しないこと）だけ確認し、矛盾なし |
| `packages/core/src/adapters/cloudflare/schema/plan.ts` | **スキップ**（adapter 観点） | |
| `packages/core/src/application/delivery/__tests__/tuning.test.ts` | **W-003**（B-001 の相手方） | 追加2本は実効的（`eventsMaxBatchTimeoutMs` を動かせば確実に赤になる）。既存アサーションは1つも変わっていない。床の通る側が無いのが唯一の穴 |
| `packages/core/src/application/delivery/tuning.ts` | **W-002 / W-004**（B-001 の相手方） | 値は不変。3チェックを実計算で確認。`wranglerConfig.test.ts` への担保主体の帰属（4宣言 × request 全3構成、`retry_delay` 不在 = 0、`.tpl` ヘッダの 600 秒）はすべて現物と一致。`dlqRetentionMs` の帯域外性と既定4日の帰結も正しい。`jobsMaxRowsPerChunk` の「1行あたり2 bind なら 50 行」も正しい |
| `packages/core/src/application/delivery/types.ts` | **W-001** | keyset を採る理由は正しい。`finalizeRow` / 再駆動文の全数主張も現物どおり。結論の1文だけが現物と食い違う |
| `packages/core/src/application/identity/tuning.ts` | **確認・問題なし** | 「床は不等式の右辺に追随するが、宣言値は追随しない」は現物どおり。**62,000 ms は `identity/__tests__/tuning.test.ts:18` の `RESERVATION_FLOOR_MS` が両側から固定しており、90,000 側の非対称（W-003）の反例になっている。** スロットル窓を置かない理由（#12 / 読み手が無い）も runbook 12.4 と一致 |
| `spec/database/index.md` | **確認・問題なし**（運用値の観点） | `:480` の spike の書き替えは `tuning.ts:22-27` と一致。`reset_request_windows` の「窓の長さ < TTL」「単一の設定値を2層が読む」「配送の制約2本の外側の別の1本」は runbook 12.3 / 12.4 と完全に一致し、**全数宣言はどれも伸びていない**。索引セル2つは adapter 観点 |
| `spec/inventory/adapter.md` | **スキップ**（adapter 観点） | `ADP-outbox-relay-001` の索引の並記のみ。運用値の制約2本の記述は無変更 |
| `spec/inventory/test.md` | **スキップ**（test 観点） | TC-outboxDelivery-006 の判定点。運用値を含まない |
| `spec/testcases/async/outboxDelivery.md` | **スキップ**（test 観点） | 同上 |
| `spec/usecases/identity.md` | **確認・問題なし** | `:11` の1文の書き替え。**持ち分は増えても減ってもいない** — (i) は正本（`spec/database/index.md` の `reset_request_windows` 節）を指し直しただけ、(ii) の「床は追随するが宣言値は追随しない」は `createIdentityTuning` の現物どおり、(iii) の「実ログイン traffic の field data は存在しない」は `identity/tuning.ts:29-30` と runbook 12.2 の3箇所で同文。「3群である」という既存の全数宣言も、行数も伸びていない |

### 受け入れ基準（本観点の担当分）

| # | 判定 | 根拠 |
|---|---|---|
| AC-14 | **満たす** | 制約2本を実計算で確認（900,000 < 3,600,000 / 900,000 ≤ 86,400,000）。`createDeliveryTuning` を通る。runbook 12.3 が「exactly two, and that is all of them」を保ち、スロットル窓は 12.4 の「外側の別の1本」として書かれている |
| AC-15 | **満たす** | 全27フィールドが確定根拠つきで 12.1 / 12.2 にある。読み手の無い3値は 12.4 に置き場所（モジュール・フィールド名）と Issue つき。帯域外3つは章5 の1箇所に集約され、`message_retention_period` が縛るのは未配送分であるという限界が並記されている |
| AC-16 | **満たす** | 12.4 に窓長 900,000 / 猶予 300,000、単一の設定値を DI コンテナ経由で2層が読む規則と置き場所、900,000 < 3,600,000 の検算、および「不等式を機械が見ていない」限界 |
| AC-17 | **満たす** | 12.4 の表で #15 に帰属、導出規則は 11.1 |
| AC-19 | **満たす** | `provisional` は全ツリー0件、`#38` は `.thread/` 以外0件。値は1つも動いていない（`wranglerConfig.test.ts` の 600 秒突き合わせも緑のまま） |
| AC-40 | **満たす** | 12.5 が走査量・ソート対象・件数上限で有界にならないこと・再武装を seek にしても独立しないことを書き、**索引名を1つも書いていない**（#84 へ委譲）。`tuning.ts:29-37` も同じ内容で索引名を書いていない |

**スコープ超過:** W-007 の1点（テスト2本）以外に、運用値の数値変更も、spec の全数宣言の伸長も、`.tpl` の変更も無い。

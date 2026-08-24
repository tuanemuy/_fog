# Application / 運用値 Review #001

**Date:** 2026-08-24
**Round:** 1回目

---

## Summary

- Blockers: 2
- Warnings: 7
- Verdict: **BLOCKED**

---

### Application / 運用値

#### 前提の確認（合格した項目）

**数値は1つも動いていない。** 差分の `delivery/tuning.ts` / `delivery/types.ts` / `identity/tuning.ts` の変更は全ハンクが JSDoc であり、`DELIVERY_TUNING_DEFAULTS` / `IDENTITY_TUNING_DEFAULTS` のリテラルにも `createDeliveryTuning` / `createIdentityTuning` の検証にも `-` 行が1本も無い（差分 3699-3860）。念のため制約を実際に計算した:

- 第3チェック（下限）: `3 × (0 + 30,000) = 90,000 ≤ 300,000` ✅
- 制約1: `300,000 + 600,000 = 900,000 < 3,600,000` ✅
- 制約2: `900,000 ≤ 86,400,000` ✅
- 予約 TTL 下限: `2 × (1,000+2,000+4,000+8,000+16,000) = 62,000 < 3,600,000` ✅

**runbook 12.1 / 12.2 の値は全32フィールドとも `tuning.ts` の実値と一致する**（1件ずつ突き合わせ済み）。`max_batch_size = 25` / `max_retries = 3` / DLQ `max_retries = 1` / `max_batch_timeout = 30` も `wrangler.toml` および `.tpl` 2本と一致する。

**`dlqRetentionMs` の帯域外性**は JSDoc（`tuning.ts:35-43,131-160`）と runbook（章5 / 12.1）の両方で説明されており、「誰も設定しなければ Cloudflare 既定の4日（345,600,000 ms）になり制約2本が両方破れる」という帰結も明記されている（`tuning.ts:131-140` / 実際に 300,000+345,600,000 = 345,900,000 が 3,600,000 と 86,400,000 の両方を超えることを検算した）。`handleDlqBatch` が全件 ack するという新 JSDoc の前提も現物（`apps/web/app/worker/cloudflare/queueHandlers.ts:192-209`）とテストで裏が取れている。

**スロットル窓は2箇所に定数が置かれていない。** `resetRequestWindow*` はコードに1件も存在せず（grep 0件）、runbook 12.4 が「単一の設定値を DI コンテナ経由で2層が読む」規則と置き場所を書き、`identity/tuning.ts:28-32` が「ここには置かない」理由を書いている。`types.ts` の変更は JSDoc のみで型の意味は変わっていない。JSDoc に指摘への弁明・修正経緯の類は含まれていない。

#### Blockers

- **[B-001]** runbook の backoff 曲線の「確定根拠」が算術的に誤っており、`poison` / `quarantined` 到達までの所要時間を1桁誤って伝える
  - 場所: `docs/runtime_cloudflare.md:765`, `docs/runtime_cloudflare.md:766`（および `same` で継承する `:772` / `:773`）
  - 理由: `backoffDelayMs(attempt, 1_000, 300_000) = 1_000 × 2^attempt` であり、`outboxRelay.ts:169-184` / `jobRunner.ts:286-302` はいずれも `nextAttempt = attempt + 1` を渡して `nextAttempt < maxAttempts(=5)` のあいだだけ再試行する。したがって実際に掛かる待ちは 2,000 / 4,000 / 8,000 / 16,000 ms の**合計 30 秒**であり、`relayBackoffMaxDelayMs = 300,000` には**一度も到達しない**（到達には attempt ≥ 9、すなわち maxAttempts 10 が要る）。
    - `:765`「the cap; five attempts from a 1 s base reach it」は偽。5回では最大 16,000 ms までしか伸びない。
    - `:766`「with the curve above, the run spans ≈ 5 minutes before quarantine」は偽。実際は ≈30 秒で、**10倍の誤り**である。
    - これは本 PR 自身の `.thread/38/adr.md:241`（ADR-008「backoff 総経過 = 1+2+4+8+16 = **31 秒**」）とも食い違っており、転記時に「天井 300,000 ms = 5分」と「総経過」を取り違えたものと見える。
  - 影響: 章12 は AC-15 が要求する「確定根拠つきの全数表」そのものである。隔離までの待ち時間は operator が滞留を疑い始める判断の基準であり、10倍ずれた値は「まだ再試行中のはず」と誤読させる。同じ数字（31 秒 × 2 = 62 秒）が `createIdentityTuning` の予約 TTL 下限の導出でもあるため、runbook だけが別の数を言う状態になる。
  - 提案: `:765` を「天井であり、現行の `*MaxAttempts = 5` では到達しない（到達には10回が要る）。曲線が伸びたときの歯止めとして持つ」の形に、`:766` を「1+2+4+8+16 = 31 秒（実際に掛かる待ちは 2+4+8+16 = 30 秒）で隔離に達する。`createIdentityTuning` の予約 TTL 下限 62,000 ms はこの2周ぶんである」の形に訂正する。`:772` / `:773` の `same` は訂正後の文を指すので追随する。

- **[B-002]** identity の運用値が「暫定値」であるという記述が spec に残り、本 PR が書いた JSDoc と正面から矛盾する
  - 場所: `spec/usecases/identity.md:11`（対する変更は `packages/core/src/application/identity/tuning.ts:17-26`）
  - 理由: `spec/usecases/identity.md:11` は identity が読む運用値3群を「(i) スロットル窓の長さ / (ii) クレデンシャル予約の TTL / (iii) ログインの濫用抑止の値（閾値・初期幅・天井・減衰）」と列挙したうえで、**「いずれも暫定値であって測定値ではない」**と締めている。この (ii)(iii) は `IdentityTuning` の全5フィールドそのものであり、本 PR はまさにその5つについて JSDoc を「**The values are settled**」へ書き替えた。結果として、**spec（正本）が「暫定値」と言い、コードが「確定済み」と言う**状態が残る。ADR-008 が `spec/database/index.md:480` について「spec が spike と言い、コードが確定と言い、runbook が導出と言う三重の状態を残さない」ために spec を訂正した判断と、同じ理由がこちらにも掛かるのに片方だけ閉じている。
  - 影響: `CLAUDE.md`「実装が規則に追いついていない箇所は閉じるか Issue で追跡し、docs に記録しない」の裏側であり、ここでは**規則の側が実装に追いついていない**まま残る。AC-19 はコード側しか判定しないので、静的ゲートでは検出されない。
  - 提案: `spec/usecases/identity.md:11` の末尾を、`spec/database/index.md:480` へ加えた訂正と同型に書き替える —「(ii) は構築時の下限不等式からの導出、(iii) はドメインの3規則が要求する形からの選択であって、いずれも実走行の測定ではない。測定の材料（実ログイン traffic の field data）は存在しない」。C3 と同じく**文の書き替えだけで行を足さない**ので、「spec の全数宣言を伸ばさない」制約にも当たらない。

#### Warnings

- **[W-001]** 3階層の上限のうち tier 1 / tier 2 だけ、「確定根拠」欄に根拠が書かれていない
  - 場所: `docs/runtime_cloudflare.md:767-768`（および `packages/core/src/application/delivery/tuning.ts:9-10`）
  - 理由: tier 3 は「SQLite の 100 bind 上限」と具体的に書かれているのに、tier 1（10）と tier 2（20）は「**derived, pending the spike**」としか書かれておらず、**何から derive したのかが章12 のどこにも無い**。`tuning.ts:9-10` は「for the three-tier job bound — to one past reading of how much work a wake-up can carry」と書くが、その reading が何であるかを名指ししていない。実際には `.thread/38/adr.md:238-239` に導出（20 × 100 = 2,000 行/ジョブ ≒ 7 ms、10 × 2,000 = 20,000 行/起床 ≒ 70 ms、#37 の実測 3.4 ms/1,000 行から）が書かれている。**`.thread/` は作業成果物であり、runbook が残る記録である。**
  - 提案: `:767` / `:768` の「What fixes it」欄に ADR-008 の導出（行数の積と #37 の実測レートからの見積り、Workers の CPU 予算に対する余裕）をそのまま移す。`tuning.ts:9-10` の "one past reading" も、どの測定かを1句で特定できる形（何行あたり何 ms の実測か）にする。

- **[W-002]** `relayMaxRowsPerPass` の「確定根拠」が ADR の判断と別物になっており、根拠として成立していない
  - 場所: `docs/runtime_cloudflare.md:762`
  - 理由: 「matches the queue consumer's `max_batch_size`; a pass that claims more than one batch's worth buys nothing」と書かれているが、relay は `sendBatch` ではなく**1行1 `send()`** で publish する（`tuning.ts:171-177` 自身がそう書いている）。consumer 側の `max_batch_size` は consumer 1呼び出しが受け取る件数であって、producer が1起床で claim してよい件数を1つも縛らない。50行 claim すれば consumer 側で2バッチになるだけで、「buys nothing」は成り立たない。`.thread/38/adr.md:240` は別の根拠（「1行1 `send()` の**ネットワーク**上限であり CPU ではない。jobs と独立に持つ」）を採っており、runbook だけが違う理由を書いている。
  - 提案: ADR-008 の根拠へ差し替える。数値の一致は偶然ではなく「同じ 25 を選んだ」だけなので、`max_batch_size` との一致に因果があるかのように書かない。

- **[W-003]** `reservationTtlMs` の「導出」の説明が実際の挙動と違う
  - 場所: `packages/core/src/application/identity/tuning.ts:18-21`
  - 理由: 「it is pinned above the floor `createIdentityTuning` computes ... **so it moves whenever that curve does**」と書かれているが、`reservationTtlMs` は `IDENTITY_TUNING_DEFAULTS` の固定リテラル 3,600,000 であり、job curve が動いても**自動では1ミリも動かない**。動くのは下限（現在 62,000 ms）だけで、フィードバックは「下限を割ったときに構築時 throw する」ことである。現行値は下限の約58倍あるので、曲線が相当に伸びるまで何の反応も起きない。runbook 12.2 の書き方（「must exceed two runs ... `createIdentityTuning` computes that floor and rejects a value at or below it」）は正確なので、JSDoc だけがずれている。
  - 提案: 「it moves whenever that curve does」を「the floor moves with that curve, and a value that falls to or below it is rejected at construction」へ書き替える。

- **[W-004]** `QuarantinedEventCursor` の新しい「Limit」が、実際の破れ方より軽く書かれている
  - 場所: `packages/core/src/application/delivery/types.ts:149-153`
  - 理由: 「a row that somehow carried `NULL` would sort outside the cursor's reach rather than at either end」— NULL 行自身が keyset 述語（`completed_at > ?1 OR (completed_at = ?1 AND id > ?2)`）で常に UNKNOWN になり見えなくなる、という点は正しい。しかし現物の `durableObjectBase.ts:299` は次カーソルを `{ completedAt: last.completed_at ?? 0, eventId: last.id }` として組む。**ページ境界の行が NULL だった場合、カーソルが 0 に潰れて次ページが先頭から回り直す** — 1行が見えないのではなく、**一覧全体が重複して返り、ページングが終わらなくなる**。「一斉隔離をページングで回す」という、この limit が守ろうとしている状況そのもので効く。
  - 提案: `?? 0` の存在を limit に含める（「境界行が NULL ならカーソルが 0 へ潰れ、次ページが先頭へ巻き戻る」）。あるいは `?? 0` をやめて NULL 境界を検出可能な形にする（本 Issue のスコープ外なら追跡 Issue へ）。

- **[W-005]** スロットル窓の確定値に、spec が掛けている制約が並記されていない
  - 場所: `docs/runtime_cloudflare.md:823`（および `:811`）
  - 理由: `spec/database/index.md:786` は窓の長さに **`スロットル窓の長さ < リセットトークンの TTL`** という制約を1本明示している（破ると「リンク切れの利用者が窓の明けるまで再送を得られない」= `spec/scenario/account.md` の異常系と衝突する）。runbook は 12.3 で「The throttle window's constraint is a third value, and it is outside this pair」と**存在だけ**を書き、12.4 で 900,000 ms を「Settled」として宣言するが、**その制約の内容も、900,000 < 3,600,000 を満たしていることも書いていない**。読み手が居ないので `createIdentityTuning` 相当の構築時検査も無く、テストも型も無い。`CLAUDE.md`「Any guarantee written in docs/ needs either a test or a type that fails when it breaks, or its limit stated alongside it in its own sentence.」に対して、確定値だけが単独で立っている。
  - 提案: 12.4 の「Settled values」の直後に、制約（`window < resetTokenTtlMs`）と現行値での成立（900,000 < 3,600,000）、および**読み手が入るまで何もこれを検査しない**（#12 が入る時点で `createIdentityTuning` に第3の検査として追加する）ことを1文で並記する。

- **[W-006]** 章12 が 32個の宣言値を Markdown へ複製しており、ずれても何も落ちない
  - 場所: `docs/runtime_cloudflare.md:758-798`
  - 理由: 12.1 / 12.2 は `DELIVERY_TUNING_DEFAULTS`（27フィールド）と `IDENTITY_TUNING_DEFAULTS`（5フィールド）の値をそのまま転記している。**今日は全件一致している**（1件ずつ突き合わせ済み）が、`tuning.ts` を動かしても赤くなるものが1つも無い。機械が守っているのは `dlqRetentionMs` だけで、それも `.tpl` のヘッダとの突き合わせ（`wranglerConfig.test.ts:264-270`）であって runbook との突き合わせではない。B-001 は「根拠が古びた」例であり、値そのものが古びる経路も同じ形で開いている。章12 冒頭（`:754`）はモジュール名を挙げて出所を示してはいるが、「こちらが正本で、この表は写しなので古びうる」とは書かれていない。
  - 提案: `:754` に「正本は `tuning.ts` の宣言であり、この表はその写しである。値を動かしたらこの表も動かす（機械的な突き合わせは無い）」を1文足す。あるいは `.tpl` と同型に、runbook の表を読んで宣言値と突き合わせるテストを1本置く（後者なら限界の記述が不要になる）。

- **[W-007]** `createDeliveryTuning` の制約1の理由が、同じファイルが記録した実体と噛み合わない
  - 場所: `packages/core/src/application/delivery/tuning.ts:245-247`（および同旨の `__tests__/tuning.test.ts:25-26`）
  - 理由: 制約1の理由は「**re-driving from the DLQ late in its stay** must still deliver a link that works」と書かれている。一方、本 PR が足した `:152-160` は「`handleDlqBatch` acks every message it is handed ... **nothing here buys an operator time to act on a message**」と記録した。DLQ 滞在も再駆動も実体として存在しない以上、制約1 の理由文が名指しする操作は行えない。ADR-019 は「乖離は runbook に書かず Issue で追跡する」と決めており、その方針自体は妥当だが、**同じファイルの中で片方が「再駆動できる前提の理由」、もう片方が「再駆動の時間は買えない」と書いている**状態は読み手を迷わせる。
  - 提案: 制約1 の理由を、実体に依存しない形（「配送が budget を使い切って届いたときに、リンクがまだ TTL の内側であること」）へ言い換える。runbook 12.3 の `:806` は既にその形（"a delivery that takes the whole budget must still carry a link that works"）になっているので、JSDoc とテストのコメントをそちらへ揃えれば乖離を書かずに閉じる。

#### カバレッジ

- 確認: `packages/core/src/application/delivery/tuning.ts`, `packages/core/src/application/delivery/types.ts`, `packages/core/src/application/identity/tuning.ts`, `docs/runtime_cloudflare.md`（章5 / 章12 を精読、他章は運用値への参照箇所のみ）, `spec/database/index.md`（差分3箇所 + `reset_request_windows` の節 `:761-796` と `:480`）, `.thread/38/plan.md`（スコープ / 受け入れ基準 AC-14〜AC-19・AC-40）, `.thread/38/adr.md`（ADR-008 / ADR-019 / ADR-021 を根拠照合のため）
- 差分外で照合したもの: `packages/core/src/adapters/cloudflare/outboxRelay.ts`, `packages/core/src/adapters/cloudflare/jobRunner.ts`, `packages/core/src/adapters/cloudflare/durableObjectBase.ts`, `packages/core/src/application/delivery/__tests__/tuning.test.ts`, `apps/web/app/worker/cloudflare/queueHandlers.ts`, `apps/web/app/worker/cloudflare/__tests__/wranglerConfig.test.ts`, `apps/web/wrangler.toml`, `apps/web/wrangler.{staging,production}.toml.tpl`, `spec/async/index.md`, `spec/usecases/identity.md`
- スキップ: `packages/core/src/adapters/cloudflare/alarmSchedule.ts` — 再武装クエリの索引形は索引 / アダプター観点の担当
- スキップ: `packages/core/src/adapters/cloudflare/schema/plan.ts` — 同上（索引定義の変更）
- スキップ: `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts` — EQP アサーションはテスト / 索引観点の担当
- スキップ: `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts` — 同上（運用値の変更を伴わないコメント訂正のみ）
- スキップ: `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts` — 同上
- スキップ: `spec/inventory/adapter.md` — 差分は `ADP-outbox-relay-001` の索引条件の並記のみで、運用値の記述を含まない（索引観点の担当）
- スキップ: `spec/inventory/test.md` — TC-outboxDelivery-006 の判定点の追加のみ（テスト観点の担当）
- スキップ: `spec/testcases/async/outboxDelivery.md` — 同上
- スキップ: `README.md` — 運用値の記述を含まない（doc 観点の担当）
- スキップ: `.thread/38/progress.md`, `.thread/38/research.md`, `.thread/38/steps.md`, `.thread/38/testing.md` — 作業記録であり運用値の正本ではない（AC-41 / 手順の網羅は doc 観点の担当）

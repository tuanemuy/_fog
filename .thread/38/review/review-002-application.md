# Application / 運用値 Review #002

**Date:** 2026-08-24
**Round:** 2回目

---

## Summary

- Blockers: 1
- Warnings: 7
- Verdict: **BLOCKED**

---

### Application / 運用値

#### 前提の確認（合格した項目）

**数値は1つも動いていない。** `delivery/tuning.ts` / `delivery/types.ts` / `identity/tuning.ts` / `delivery/__tests__/tuning.test.ts` の差分（4513-4728行）は全ハンクが JSDoc とコメントで、ハンクヘッダ（`@@ -3,8` / `-19,8` / `-28,7` / `-63,7` / `-117,6` / `-139,8` / `-196,10`、identity は `-14,9` のみ）が `DELIVERY_TUNING_DEFAULTS` / `IDENTITY_TUNING_DEFAULTS` のリテラル領域にも `createDeliveryTuning` / `createIdentityTuning` の検証本体にも1行も掛かっていない。構築時バリデーションを実際に計算した:

- 第3チェック（下限）: `eventsMaxRetries × (eventsRetryDelayMs + eventsMaxBatchTimeoutMs) = 3 × (0 + 30,000) = 90,000 ≤ 300,000` ✅
- 制約1: `300,000 + 600,000 = 900,000 < 3,600,000` ✅（strict）
- 制約2: `900,000 ≤ 86,400,000` ✅
- 予約 TTL 床: `totalBackoffMs = 1,000+2,000+4,000+8,000+16,000 = 31,000`、`2 × 31,000 = 62,000 < 3,600,000` ✅。JSDoc の「floor of 62,000 ms」と一致し、`identity/__tests__/tuning.test.ts:18` が同じ値を両側から固定している

**backoff の到達点も検算した。** `outboxRelay.ts:169-184` は `nextAttempt = attempt + 1` を渡して `nextAttempt < 5` のあいだだけ再試行するので、実際に掛かる待ちは 2/4/8/16 秒＝**30 秒**、`backoffDelayMs` の全曲線（attempt 0..4）の和は **31 秒**、天井 300,000 ms は attempt 9 でしか触らない。runbook 12.1 の `relayMaxAttempts` / `jobsMaxAttempts` / `*BackoffMaxDelayMs` の各行はこの3点をいずれも正しく書いている（R1 の B-001 は解消）。

**runbook 12.1 / 12.2 の値は `DeliveryTuning` の27フィールド・`IdentityTuning` の5フィールドと全数で一致する**（1件ずつ突き合わせ済み）。`wrangler.toml` の `max_batch_size = 25` / `max_retries = 3` / DLQ `max_retries = 1` / `max_batch_timeout = 30` / `retry_delay` 未設定とも一致する。**正本の明示**も `docs/runtime_cloudflare.md:795` にあり、「機械的に突き合わせるものは無い」という限界が同じ文で並記されている（CLAUDE.md の保証則を満たす）。

**`dlqRetentionMs` の帯域外性**は JSDoc（`tuning.ts:37-45,130-163`）と runbook（4.1 の step 4 / 章5 / 12.1）の**両方**で説明され、「誰も設定しなければ Cloudflare 既定の4日で制約2本が同時に破れる」という帰結も両方にある（検算: `300,000 + 345,600,000 = 345,900,000` は 3,600,000 と 86,400,000 の両方を超える）。`handleDlqBatch` が全件 ack するという新 JSDoc の前提も現物（`apps/web/app/worker/cloudflare/queueHandlers.ts:192-209`）で裏が取れた。

**スロットル窓は単一値・2層の形が保たれている。** `resetRequestWindow*` はコードに0件、`identity/tuning.ts:32-37` が「ここに置かない理由（#12）」を書き、runbook 12.4 が長さ 900,000 ms・猶予 300,000 ms・DI コンテナが単一の根であること・`900,000 < 3,600,000` の不等式と「今は誰も検査しない」限界まで書いている。

**テストの実効性は落ちていない。** `delivery/__tests__/tuning.test.ts` の差分はコメント2箇所のみで、アサーションは1つも変わっていない。

**スコープ逸脱は無い。** 担当分の変更は plan の C2（JSDoc の確定形化、値は据え置き）の内側にあり、AC-19 の「provisional の自称と literal `#38` が消える」も4ファイルすべてで満たされている（`git grep` 相当の確認で担当4ファイルに `#38` は0件）。**JSDoc に指摘への弁明・修正経緯の類は無い。**

#### Blockers

- **[B-001]** `delivery/tuning.ts` / `docs/runtime_cloudflare.md` 章12 / `spec/database/index.md` が、同じ運用値群について**互いに矛盾する3通りの「確定根拠」**を全数宣言の形で書いており、いずれも実際の値の大半に当たらない
  - 場所: `packages/core/src/application/delivery/tuning.ts:5-17`（`Each one is pinned either to a platform ceiling …, or to the constraints createDeliveryTuning enforces, or — for the three-tier job bound — to one past measurement …`）、`docs/runtime_cloudflare.md:797`、`spec/database/index.md:480`（本 PR が追加した「それまでの値はプラットフォーム上限からの導出であって実走行の測定ではない」）
  - 理由: 「Each one is pinned either to A / B / C」は**閉じた全数宣言**だが、27フィールドのうち A（このモジュールが記録するプラットフォーム上限）に当たるのは `queueMaxBatchCount` / `queueMaxBatchBytes` / `queueMaxMessageBytes` / `jobsMaxRowsPerChunk` の4本、B（`createDeliveryTuning` が検査する制約）に名前が現れるのは `queueMaxRetryPeriodMs` / `dlqRetentionMs` / `resetTokenTtlMs` / `publishedRetentionMs` の4本、C（#37 の 3.4 ms/1,000 行）に当たるのは `jobsMaxJobsPerPass` / `jobsMaxChunkIterations` の2本だけである。残る **17本**（`relayMaxRowsPerPass` / `relayLeaseMs` / `relayBackoffBaseMs` / `relayBackoffMaxDelayMs` / `relayMaxAttempts` / `jobsLeaseMs` / `jobsBackoffBaseMs` / `jobsBackoffMaxDelayMs` / `jobsMaxAttempts` / `failClosedRearmIntervalMs` / `doneRetentionMs` / `pruneMaxRowsPerPass` / `eventsMaxRetries` / `dlqMaxRetries` / `eventsMaxBatchTimeoutMs` / `eventsRetryDelayMs` / `listQuarantinedEventsLimit`）はどれにも当たらない。しかも矛盾は**同じファイルの2段落先**で自明になる — `tuning.ts:29-37` は「wrangler config を写したもの」という**第4のカテゴリ**を自分で書いており、runbook 12.1 の「What fixes it」欄も 17本については判断（`comfortably longer than one publish round trip` / `below the noise floor` / `a network bound, not a CPU one`）を書いていて、導出でもプラットフォーム上限でも測定でもない。
    - B に当たるとされる4本も「pin」されていない。`resetTokenTtlMs = 3,600,000` に対して左辺は 900,000、`publishedRetentionMs = 86,400,000` に対しても 900,000 で、制約は値を**96分の1まで**しか縛らない。runbook 12.1 の当該行が書いているのも `Bounds constraint 1 from above` / `Bounded below by constraint 2` という**制約への参加**であって、1時間・24時間という値を決めた根拠ではない。同じことが `reservationTtlMs = 3,600,000` にも当たる（床 62,000 の **58倍**。`identity/tuning.ts:22-24` はその事実を限界として正しく書いているが、では何が 3,600,000 を決めたのかはどこにも無い）。
    - `dlqRetentionMs = 600,000` の根拠は循環している。runbook 12.1 は「the out-of-band `--message-retention-period-secs 600`」を根拠に挙げるが、その `.tpl` ヘッダの秒数は `wranglerConfig.test.ts:266-271` が**宣言値そのもの**に固定している。どちらも他方を指しており、10分を選んだ根拠は外側に無い。
    - 3文書が同じ3階層上限について**逆のことを言う**。`tuning.ts:5-11` は「三階層の上限は #37 の測定に紐づく」と言い、`tuning.ts:90-99` は tier 3 を「bind パラメータの上限そのもの」と言い、本 PR が追加した `spec/database/index.md:480` は三階層すべてを「プラットフォーム上限からの導出」と言う。tier 1（10）/ tier 2（20）はプラットフォーム上限からは1つも導けず、tier 3（100）は #37 の測定とは無関係である。
  - 影響: 章12 と `tuning.ts` の JSDoc は AC-15 / AC-19 の成果物そのもので、**「provisional」を降ろした代わりに置いた保証がこれである**。CLAUDE.md「Any guarantee written in CLAUDE.md or docs/ needs either a test or a type that fails when it breaks, or its limit stated alongside it in its own sentence.」に照らすと、この全数宣言はテストも型も持たず、限界（大半の値は判断であって導出ではない）が並記されていない。次に値を動かす人が「A/B/C のどれかが縛っているはず」と読んで、実際には何も縛っていない17本を制約由来だと誤認する。R1 で `provisional` を外した目的が「実際に確定していると言えるか」の担保である以上、ここが緩いと PR の中心が空洞になる。
  - 提案: 「Each one is pinned either to …」を**閉じた宣言でない形**に落とす。たとえば「値の確定根拠は4種類ある — プラットフォーム上限 / `createDeliveryTuning` が検査する制約 / #37 の測定 / **wrangler config の写し**。**これらのいずれにも当たらない値は、要求される形から選んだ判断であって導出ではなく、その旨と選定理由は runbook 12.1 の各行が持つ**」。あわせて (a) `resetTokenTtlMs` / `publishedRetentionMs` / `reservationTtlMs` / `dlqRetentionMs` の4本については「制約は満たすが値を決めてはいない（余裕は N 倍）」と runbook 12.1 の欄に1句ずつ足す、(b) `spec/database/index.md:480` の「プラットフォーム上限からの導出」を「tier 3 はプラットフォーム上限、tier 1 / tier 2 は #37 の測定からの見積り」の形へ直す（AC-22 の文言をそのまま採ると tier 1 / tier 2 について偽になる）。

#### Warnings

- **[W-001]** `tuning.ts` が「config review が担保している」と書いている一致を、実際にはテストが機械的に固定している
  - 場所: `packages/core/src/application/delivery/tuning.ts:29-37`（`the agreement between the two is held by config review`、および `eventsRetryDelayMs` の「a config that starts setting `retry_delay` has to move this one with it」）
  - 理由: `apps/web/app/worker/cloudflare/__tests__/wranglerConfig.test.ts:234-250` は `REQUEST_CONFIGS` 全本（ローカル + `.tpl`）に対して `events.max_retries === eventsMaxRetries` / `dlq.max_retries === dlqMaxRetries` / `max_batch_timeout × 1000 === eventsMaxBatchTimeoutMs` / `(retry_delay ?? 0) × 1000 === eventsRetryDelayMs` を assert している。4本とも人手のレビューではなくテストが持っている。
  - 影響: CLAUDE.md の保証則は「テストがあるならそれを名指す」方向を求めている。弱く書くと、値を動かす人が「レビューで見ればよい」と読んで赤くなる理由を探すことになる。逆向きの誤記だが、本 PR が「何が何を担保しているか」を確定させる PR である以上、直す価値がある（当該段落は本 PR が末尾を書き替えている）。
  - 提案: 「held by config review」を「held by `wranglerConfig.test.ts`（`.tpl` 2本とローカル config の全部に対して4値を突き合わせる）」へ。`retry_delay` の句も「未設定であること自体がテストで固定されている」ことを書く。

- **[W-002]** `types.ts` が、operator のページングが先頭へ巻き戻る欠陥を、型でもテストでも Issue でもなく JSDoc に記録している
  - 場所: `packages/core/src/application/delivery/types.ts:150-159`（本 PR の追加）。当該コードは `packages/core/src/adapters/cloudflare/durableObjectBase.ts:299`（`completedAt: last.completed_at ?? 0`）と `:478`
  - 理由: JSDoc 自身が「`quarantined` へ落とす文が `completed_at` を書くので `NULL` は現れない — が、列は nullable で、その規則を保持しているのはその文の外に何も無い」「`NULL` が last row に来ると `completedAt` が `0` に潰れ、次ページが集合の先頭から始まる」と書いている。`QuarantinedEventSummary.completedAt: number` も同じ `?? 0` で nullability を消している。CLAUDE.md は「Make illegal states unrepresentable at the type level before falling back to runtime checks」と、「実装が規則に追いついていない箇所は**閉じるか Issue で追跡する。docs に記録しない**」を両方要求している。ここは追跡 Issue の番号も無い。
  - 影響: 記述された失敗形は「一斉隔離中の operator が同じページを延々と受け取る」であり、`listQuarantinedEventsLimit = 50` を置いた当のユースケースで起きる。JSDoc に限界を並記した点は保証則の逃げ道を満たすが、**欠陥そのものの追跡が無い**のは別の規則に当たる。
  - 提案: (a) 行の型を `completed_at: number`（非 null）として読む側で narrow するか、`nextCursor` を `last.completed_at` が `NULL` のとき `null` にして打ち切る、のどちらかで型に落とす。すぐ直さないなら (b) 追跡 Issue を起票して JSDoc から番号で参照する。**JSDoc に書いて終わりにしない。**

- **[W-003]** runbook 12.1 が予約 TTL 床の依存先を取り違えている（`relayMaxAttempts` の行に置かれているが、床を作るのは jobs 側の曲線）
  - 場所: `docs/runtime_cloudflare.md:807`（`… which is the form createIdentityTuning sums; its reservation-TTL floor of 62,000 ms is two of these runs`）
  - 理由: `identity/tuning.ts:90-100` の `totalBackoffMs` が読むのは `jobsMaxAttempts` / `jobsBackoffBaseMs` / `jobsBackoffMaxDelayMs` であって relay 側の3値ではない。今日は両曲線の値が同一（5 / 1,000 / 300,000）なので数字は一致するが、**依存関係の記述としては偽**である。`relayMaxAttempts` を動かしても床は動かず、`jobsMaxAttempts` を動かすと床は動くのにこの行は 62,000 のままになる。runbook 12.2 の `reservationTtlMs` 行と `jobsMaxAttempts` 行（`:814`）は正しいので、誤っているのはこの1行だけである。
  - 影響: 本レビュー観点の中心の1つ（「何が何に追随するのか」）そのもの。`identity/__tests__/tuning.test.ts:18` は 62,000 を固定するが、**どちらの曲線から来た 62,000 かは固定しない**ので、この誤りはテストでは落ちない。
  - 提案: 床の説明を `jobsMaxAttempts` の行（`:814`）へ移すか、`:807` の当該句を「`createIdentityTuning` が同じ形で **jobs 側の曲線**を合計する（両曲線は今日たまたま同値）」と明記する形に直す。

- **[W-004]** `queueMaxRetryPeriodMs` の床「90,000 ms」がどこにも固定されていない（identity 側の床 62,000 は固定されているのと非対称）
  - 場所: `packages/core/src/application/delivery/tuning.ts:52-55`（本 PR の追加）、`docs/runtime_cloudflare.md:824` / `:322`
  - 理由: `delivery/__tests__/tuning.test.ts:77-83` は `queueMaxRetryPeriodMs >= eventsMaxRetries × (eventsRetryDelayMs + eventsMaxBatchTimeoutMs)` を assert するだけで、床の**値**には触れない。`eventsMaxBatchTimeoutMs` を 40,000 に動かせば床は 120,000 になるが、テストは緑のままで JSDoc と runbook の「90,000 ms」だけが黙って古びる。対する identity 側は `RESERVATION_FLOOR_MS = 62_000` を定数として両側から固定しており（`identity/__tests__/tuning.test.ts:18-45`）、同じ種類の記述が守られている。
  - 影響: CLAUDE.md の保証則（テストか型か、限界の並記）に対して、この1文だけが3つとも欠く。JSDoc は「the slack is margin for a scheduler this module cannot see rather than a measurement of one」と**別の**限界は書いているが、90,000 という数が古びうることは書いていない。
  - 提案: `delivery/__tests__/tuning.test.ts` に `expect(3 * (0 + 30_000)).toBe(90_000)` 相当（宣言値から床を計算して 90,000 と突き合わせる1本）を足すのが最小。テストを足さない方針を採るなら、JSDoc / runbook の 90,000 を「今日の宣言値から計算した値」と明記する。

- **[W-005]** 制約1の書き替えた根拠が、実装に存在しない経路を指している
  - 場所: `packages/core/src/application/delivery/tuning.ts:247-248`、`delivery/__tests__/tuning.test.ts:25-26`、`docs/runtime_cloudflare.md:847`（いずれも `a delivery that takes the whole budget must still carry a link that works`）
  - 理由: 左辺は `queueMaxRetryPeriodMs + dlqRetentionMs` で、第2項は DLQ の保持期間である。だが `handleDlqBatch` は全メッセージを即 ack し、DLQ からメールは1通も出ない（本 PR 自身が `tuning.ts:153-162` と runbook 8.6 でそう書いている）。したがって **`dlqRetentionMs` を消費する「配送」は存在しない** — 「予算を丸ごと使った配送」という主語が実在しない。旧文（DLQ 末期の再駆動）は少なくとも spec の根拠（`spec/async/index.md` 運用値の制約 1.）を写していたが、新文は spec とも実装とも対応しない第三の説明になっている。
  - 影響: 制約自体は保守的（上に緩めていない）ので実害は無いが、**第2項が今日なぜ左辺に載っているのかを説明する文が3箇所とも消えた**。次に「DLQ には滞在が無いのだから第2項は落とせる」と読む人を止めるものが無い。ADR-019 は「乖離を runbook に書かない」だけで、「根拠を実在しない経路に置き換える」ことまでは求めていない。
  - 提案: 「左辺は保守的な上界である — 第2項は DLQ ハンドラに届くまでのメッセージの最悪齢であって、成功する配送が使う時間ではない。2本は `spec/async/index.md` が全数として宣言する対であり、DLQ 側の乖離は #83 が持つ」と1句で書く（runbook 章5 `:320` は既にほぼこの形の説明を持っているので、そこへ相互参照するだけでもよい）。

- **[W-006]** `spec/usecases/identity.md` の書き替えが、予約 TTL について実装が否定している「導出」を主張している
  - 場所: `spec/usecases/identity.md:11`（`(ii) は構築時に検査する下限の不等式からの導出`）
  - 理由: `identity/tuning.ts:17-22` は「`reservationTtlMs` は床に**追随しない** — 床は曲線に合わせて動くが、宣言値は人が動かすまで動かない固定リテラルである」と明示しており、実際 3,600,000 は床 62,000 の58倍で、不等式からは1つも導けない。spec 側だけが「不等式からの導出」と読める形になっている。**持ち分（正本の所在）は動いていない**ので指摘はこの1点に限る。あわせて末尾の「測定の材料（実ログイン traffic の field data）は存在しない」は (iii) についての限界であって (i) / (ii) には当たらないが、3群すべてを受ける位置に置かれている。
  - 影響: 「暫定値」を降ろす書き替えの中で、code / runbook / spec の3者が予約 TTL について別のことを言う状態が新たに生じる（B-001 と同じ根）。
  - 提案: `(ii) は構築時に検査する下限の不等式を満たすことだけが担保された選択` の形にし、末尾の一文の射程を `(iii)` に限定する。

- **[W-007]** runbook が Queue の3上限を「measured Cloudflare Queue ceiling」と書き、`tuning.ts` が持つ出所の但し書き（miniflare の定数）を落としている
  - 場所: `docs/runtime_cloudflare.md:826-828`。対する `packages/core/src/application/delivery/types.ts` 側の記述は `delivery/tuning.ts:173-179`（`Measured Cloudflare Queue ceilings (miniflare's queues broker: MAX_MESSAGE_BATCH_COUNT / …)`）
  - 理由: 測ったのは miniflare の broker 定数であって本番の Queue ではない。同じ章の 12.6 は「実測不能・出典は公式ドキュメント」と出所を明記し、12.7 は計測条件と限界を丁寧に並記しているので、この3行だけが基準を外している。章5 の「観測できない帯域外設定」の表にも入っていない。
  - 影響: 「measured」と読んだ人が本番の上限を確かめたと誤認する。`sendBatch` へ移る将来の実装が最初に読む3値である（`tuning.ts:173-179` がそう書いている）。
  - 提案: 3行の「What fixes it」を「miniflare の queues broker が持つ定数（`MAX_MESSAGE_BATCH_COUNT` ほか）。本番の Queue に対しては未確認」の形にする。

#### カバレッジ

| 観点 | 結果 |
|---|---|
| 本当に数値が変わっていないか（差分で1つずつ） | ✅ 4ファイルとも JSDoc / コメントのみ。ハンクヘッダが宣言リテラルに1本も掛かっていないことを確認 |
| `createDeliveryTuning` の3つの構築時バリデーションを実際に計算 | ✅ 90,000 ≤ 300,000 / 900,000 < 3,600,000 / 900,000 ≤ 86,400,000 |
| `createIdentityTuning` の予約 TTL 床（`2 × totalBackoffMs`） | ✅ 62,000 < 3,600,000。ただし依存先の記述に誤り（**W-003**）、値の確定根拠が空（**B-001**） |
| JSDoc と実装の一致（backoff 所要時間・上限の到達点・依存関係） | ⚠️ 所要時間（30 秒 / 全曲線 31 秒）と天井の到達点（attempt 9）は一致。依存関係で **W-003**、担保主体の記述で **W-001** |
| 「settled」と書き替えた記述が実際に確定していると言えるか / 限界の明記 | ❌ **B-001**（3文書が互いに矛盾する全数宣言。17本がどの根拠にも当たらない）、**W-004**（90,000 に固定が無い） |
| runbook の運用値と `tuning.ts` の実値の一致 / 正本の明示 | ✅ 全32フィールド一致。正本は `docs/runtime_cloudflare.md:795` が明示し、限界も並記。ただし出所の但し書きで **W-007** |
| `dlqRetentionMs` の帯域外性と既定4日の帰結（JSDoc / runbook 両方） | ✅ 両方にあり、算術も正しい（345,900,000 が両上限を超える） |
| `spec/usecases/identity.md` の変更が持ち分を暗黙に変えていないか | ⚠️ 持ち分（正本の所在）は不変。ただし **W-006** |
| スロットル窓が単一の設定値で2層が同じ値を読む形か | ✅ コードに定数0件、runbook 12.4 が単一根（DI コンテナ）・置き場所・受け取る Issue・不等式・「今は誰も検査しない」限界まで記載 |
| `types.ts` の型が不正状態を排除する設計を保っているか | ❌ **W-002**（`completed_at` の nullability を `?? 0` で消し、失敗形を JSDoc に記録するだけで型・テスト・Issue のいずれも持たない） |
| `__tests__/tuning.test.ts` の変更が実効性を落としていないか | ✅ コメント2箇所のみ。アサーション・ケース数とも不変。ただし制約1のコメントの根拠は **W-005** |
| JSDoc に弁明・修正経緯など残す必要のない記述が無いか | ✅ 無し。追加された段落はいずれも現在の制約・限界の記述 |
| 受け入れ基準（AC-14 / 15 / 16 / 17 / 18 / 19）とスコープ | ⚠️ AC-14 / 16 / 17 / 18 は充足。AC-15（確定根拠つきの全数表）と AC-19（provisional の代わりに置く限界）は **B-001** により未充足。スコープ逸脱は無し |

#### スキップしたファイル

- `.thread/38/review/` 配下7ファイル（Phase 7 で削除されるレビューの足場。指示によりスキップ）
- `.thread/38/{adr,plan,progress,research,steps,testing}.md` / `README.md` / `spec/inventory/{adapter,test}.md` / `spec/testcases/async/outboxDelivery.md` / `spec/database/index.md` の索引まわり / `adapters/cloudflare/**`（他観点の担当。ただし B-001 / W-003 / W-005 / W-007 の判断に必要な範囲は読んだ）

# 修正の実行計画 — R2

**対象:** R2 の27件のうち `fix` 20 件 + `fix-editorial` 4 件 = **24 件**。`wont-fix` 3 件（runbook W-007 / adapter W-004 / application W-002）は触らない。

**委譲単位は5つ。ファイルは1単位ずつに閉じており、重なりは無い**（`docs/runtime_cloudflare.md` は U1 に一本化）。

## 単位をまたぐ取り決め（各単位はこれに従えば互いに調整不要）

同じ命題が複数の単位に写しとして現れる。**先に文言を確定させておくので、各単位はこれをそのまま使う。**

1. **運用値の確定根拠の類型**（U1 の `:797` と U2 の `tuning.ts:5-17` が共有） — 閉じた「Each one is pinned either to A / B / C」をやめ、次の**開いた**形にする:
   > 確定根拠には4種類ある — プラットフォーム上限 / `createDeliveryTuning` が検査する制約 / #37 の測定（三階層のジョブ上限） / wrangler config の写し。**これらのいずれにも当たらない値は、要求される形から選んだ判断であって導出ではない。**その選定理由は runbook 12.1 / 12.2 の各行が持つ。
2. **予約 TTL 床 62,000 ms の出どころ** — 「**jobs 側の** backoff 曲線を `createIdentityTuning` が合計したもの。relay 側の3値とは無関係で、今日たまたま同値」。記述は runbook 12.2 の `reservationTtlMs` 行に一本化し、12.1 の `relayMaxAttempts` 行からは落とす。
3. **`spec/database/index.md:480` の spike の provenance** — 「それまでの値は**プラットフォーム上限と1件の過去実測（#37）**からの導出であって実走行の測定ではない」。U4 が書き、U1 / U2 はこれと矛盾する形を書かない。
4. **v1 拡張規則の限界の機構** — 「既に v1 を通した DO には**ステップ自体が実行されない**（`runMigrationGate` は `step.version <= schema_version` を読み飛ばす）。`IF NOT EXISTS` は初回適用の再入可能性のためのもので、定義変更を運ぶ手段ではない」。U3 が `schema/plan.ts` に、U1 が runbook `:332` に同じ機構で書く。
5. **制約1（`< resetTokenTtlMs`）の根拠** — 「左辺は保守的な上界である。第2項は**メッセージが DLQ ハンドラに届くまでの最悪齢**であって、成功する配送が使う時間ではない」（`delivery/tuning.ts:158-162` が既に持っている言い方）。**乖離そのものは書かない。**
6. **行を足さない**（`spec/` は C3 の制約、runbook は該当箇所の書き替えで吸収する）。**テストは1本も足さない**（plan.md テスト方針）。**運用値の数値は1つも動かさない。**

---

## U1 — runbook と README

**担当する指摘:** runbook B-001 / B-002 / W-001 / W-002 / W-003 / W-004 / W-005 / W-006 / W-008 / W-009、application B-001（runbook `:797` 側）/ W-004（`:824` `:322` 側）/ W-005（`:847` 側）/ W-007、adapter W-001（`:424` 側）/ W-002（`:332` 側）

**触るファイル:** `docs/runtime_cloudflare.md`, `README.md`

**方針の要点:**

- **B-001（4.4 の機構）** — `:291` の前提文と `:293` の引用ブロックを書き直す。(a) migration ゲート由来の焼き切りは**ロールバック（および state Worker 自身の版の伝播窓）**の帰結なので章4.3 側へ寄せる、(b) 2 Worker のスキューの帰結は「state を先にデプロイするので emitter がこのビルドの知らない `event.type` を publish しうる → 古い consumer が routing できず `retry()` → DLQ」（`queueHandlers.ts:117-124` / `spec/inventory/adapter.md` の `ADP-mail-consumer-001`）として書く。`:579`（8.6）と章14 の DLQ 行は 4.4 を参照し続ける形を保つ。**AC-6 / ADR-024 の文言に触れるので、着手前にメインの裁定を取る（要確認1）。**
- **B-002（11.3）** — `:738` を「4つのうち**2つ**（`ai_client_connections` / `password_reset_tokens`）は表そのものが未実装、残る2つ（`account.session_epoch` / `credential_mappings.failed_attempts`・`next_attempt_allowed_at`）は**列は実在するが書き込む operator 経路が無い（#80）**」に書き分ける。必須ステップ表 `:746-751` の Object 欄もテーブル名と列名を区別する。結論（今日 restore すると失効を戻せない）は変えない。
- **W-001（7.5）** — 節頭に `**Reality: None ([#12](…))**` を付け、「設計上の帰結であり、リセット依頼の経路が landing するまでは発生しない」と1文で限定する。内容は AC-29 が要求しているので削らない。
- **W-002（章13 行23）** — Reality 欄に「`dlqRetentionMs` / `queueMaxRetryPeriodMs` も一緒に下げないと構築時チェックに落ちる（12.3）」を1句足す。
- **W-003（乖離の本文記載）** — `:881` は索引名を書かない理由を「#84 が持つ」だけに、`:963` の章14 行は「claim の `SELECT` の索引選択 | #84」に、`:581` は「queue 側で得られるのはログ1行だけである。設計の見直しは #83」に削る。**削るだけで足さない。**
- **W-004 / application W-003（`:807`）** — 取り決め2 のとおり、`relayMaxAttempts` 行から「its reservation-TTL floor of 62,000 ms is two of these runs」を落とし、12.2 側に一本化する。
- **W-005（`:639-643`）** — パターンを `"message\.body"` にエスケープするか、期待出力に「JSDoc の1行が散文としてヒットする（`queueHandlers.ts:79`）」を明記する。**実行して5行が説明できる状態にする。**
- **W-006（`:424` `:877` `:505` `:852` `:775`）** — 前2者を現在形の事実へ（`:424`「`*_completed_idx` への fallback も `SEARCH` なので『no `SCAN`』では検出できない」/ `:877`「再武装のコストと claim のコストは別の文である」）。後3者は**断定だけ残して禁止文を落とす** — `:852` の「制約は2本で全数、窓はその外側」という断定は spec の全数宣言を守っているので残す。
- **W-008（`:474`）** — 「the state Worker's `fetch` answers 404 unconditionally and routes nothing」へ。**`state.ts:16` の同文を含めるかは要確認2**（含めるならこの単位ではなく U3 へ回す）。
- **W-009（`README.md:55`）** — 同 README `:84` と同じ単数形（`apps/web/wrangler.<stage>.toml.tpl` のみ）に揃える。
- **application B-001（`:797`）** — 取り決め1 の開いた形へ。あわせて 12.1 の `resetTokenTtlMs` / `publishedRetentionMs` / `dlqRetentionMs` と 12.2 の `reservationTtlMs` の「What fixes it」欄に「制約は満たすが値を決めてはいない（余裕は N 倍）」を1句ずつ足す。
- **application W-004（`:824` / `:322`）** — 90,000 に「今日の宣言値から計算した値であり、`eventsMaxBatchTimeoutMs` 等を動かすと黙って古びる」を1句。**テストは足さない。**
- **application W-005（`:847`）** — 取り決め5 の言い方へ。
- **application W-007（`:826-828`）** — 3行の「What fixes it」を「miniflare の queues broker が持つ定数（`MAX_MESSAGE_BATCH_COUNT` ほか）。本番の Queue に対しては未確認」へ。「measured」を落とす。
- **adapter W-001（`:424`）** — 列挙から `or rename an index` を外し（改名は `schema.integration.test.ts` が拾う）、「唯一」の射程を「**名前も本数も変えずにプランだけを壊す改変**（索引の列構成・部分述語の変更、runnable 側の冗長述語の削除）」に限定する。
- **adapter W-002（`:332`）** — 取り決め4 の機構へ。「`CREATE INDEX IF NOT EXISTS` が再定義しない」ではなく「ステップ自体が実行されない」を理由に据える（結論「v2 ステップが要る」は変えない）。

---

## U2 — 運用値の JSDoc（application）

**担当する指摘:** application B-001（`tuning.ts` 側）/ W-001 / W-004（`tuning.ts` 側）/ W-005（`tuning.ts` + テストコメント側）

**触るファイル:** `packages/core/src/application/delivery/tuning.ts`, `packages/core/src/application/delivery/__tests__/tuning.test.ts`

**方針の要点:**

- **B-001** — `tuning.ts:5-17` の「Each one is pinned either to A / B / C」を取り決め1 の開いた4類型 + 「いずれにも当たらない値は判断であって導出ではない」へ。**閉じた全数宣言をやめることが要点**であり、17本を列挙し直すことではない（列挙し直せば同じ失敗を繰り返す）。tier 1 / tier 2 / tier 3 の出どころが `:5-11` と `:90-99` で食い違う点も、tier 3 を「bind 上限」、tier 1 / tier 2 を「#37 の測定からの見積り」と書き分けて解消する。
- **W-001** — `:29-37` の「held by config review」を「held by `wranglerConfig.test.ts`（`.tpl` 2本とローカル config の全部に対して4値を突き合わせる）」へ。`retry_delay` の句には「未設定であること自体がテストで固定されている」を足す（`(events?.retryDelay ?? 0) * 1000` の assert が現物）。
- **W-004** — `:52-55` の 90,000 ms に「今日の宣言値から計算した値」という限界を1句。**`tuning.test.ts` にケースを足さない。**
- **W-005** — `:247-248` と `tuning.test.ts:25-26` を取り決め5 の言い方へ。**実在しない操作も乖離も書かない。**
- **アサーション・値・ケース数はいずれも動かさない**（差分は JSDoc とコメントに閉じる）。

---

## U3 — アダプターのコメント

**担当する指摘:** adapter W-001（`plan.ts` / テスト側）/ W-002、adapter W-004 の断片（数を持たない指示のみ）

**触るファイル:** `packages/core/src/adapters/cloudflare/schema/plan.ts`, `packages/core/src/adapters/cloudflare/alarmSchedule.ts`, `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`

**方針の要点:**

- **W-001** — 3箇所のうちこの単位が持つ2つ（`alarmSchedule.integration.test.ts:111` の「This is the only thing that detects a missing index.」と `plan.ts:88-90` の「nowhere else can catch it」）を、実体に合わせて書き直す: 「索引の**存在と名前**は `schema.integration.test.ts` が配列の完全一致で固定する。このテストが唯一なのは、名前も本数も変えずにプランだけを壊す改変である」。R1 の裁定（`plan.ts` と2つのテストコメントは縮めてよい）と同じ方向なので、**縮めるついでに射程を直す**。
- **W-002** — `plan.ts:63-67` を取り決め4 の機構へ。「DO インスタンスが1つでも存在したら、定義変更には新しいバージョンのステップと `targetVersion` の前進が要る」という結論は保つ。
- **W-004 の断片** — `alarmSchedule.ts:10-16` の**段落は残す**（R1 の裁定）。ただし「the two integration tests」という数を持たない指示だけを、数に依存しない言い方（「これを restate する読み手」）へ落とす。
- **`ALARM_MINIMUM_QUERIES` の export・4本の SQL・アサーション・`INDEXED BY` を使わない形はいずれも動かさない。**

---

## U4 — spec の訂正

**担当する指摘:** adapter W-003 = spec W-001、spec W-002 = application B-001 (b)、application W-006

**触るファイル:** `spec/database/index.md`, `spec/usecases/identity.md`

**方針の要点:**

- **`:1032`（索引利用表の再武装行）** — runnable 側2つの括弧を `:508-511` と同じ発行形（`status IN ('pending','running') AND status = 'pending'` の `min(next_run_at)`）へ揃えるか、括弧を落として「（『Alarm の多重化』の4本。発行形はそちらが正本）」へ縮める。**どちらもセル内の書き替えで行は増えない。** lease 側2つ（ADR-029 で直した `:1027` / `:1030` とは別行）は触らない。
- **`:480`（spike）** — 取り決め3 の文言へ。1語ぶん広げるだけ。
- **`spec/usecases/identity.md:11`** — (ii) を「構築時に検査する**下限の不等式を満たすことだけが担保された選択**」へ（実装が「床に追随しない固定リテラル」と書いているのと整合させる）。末尾「**測定の材料（実ログイン traffic の field data）は存在しない**」の射程を (iii) に限定する。**行は増やさない。**
- **全数列挙・全数表・制約2本・`TC-` / `ADP-` の行数はいずれも動かさない**（`git diff --stat main...HEAD -- spec/` の 1:1 を維持する）。

---

## U5 — `.thread/38` の記録

**担当する指摘:** spec W-003 / W-004

**触るファイル:** `.thread/38/adr.md`, `.thread/38/testing.md`

**方針の要点:**

- **ADR-028 の印** — 見出しを `## ADR-028（覆された → ADR-029 が差し替え）: …` にし、本文冒頭に他の却下 ADR と同じ blockquote を置く（`> **覆された**（理由: 前提「#84 が閉じる範囲に入る」が偽だった）。代わりの判断は **ADR-029**。以下は覆した案の記録である。`）。ADR-002 / 003 / 004 / 007 / 009 の既存書式に揃える。
- **最終範囲の一元化** — ADR-030 の Consequences の「4点から5点へ。広げたのはこの1点だけ」を、ADR-029 の追加分（`:1027` / `:1030` / `:471`）を含めた形へ直し、**C3 の最終範囲を ADR 側に1行でまとめる**。`plan.md` / `steps.md` は着手時点の契約なので据え置く。
- **testing.md 確認項目3** — 見出しを「spec の最小訂正（4点 + ADR-029 / ADR-030 の追加分）」へ改め、手順1 の期待結果に `:1027` / `:1030` / `:471` の期待形を書き、`git grep -n "実走行の測定ではない" -- spec/usecases/identity.md` を1手順として足す。**出荷された spec 変更で検証されない箇所を0にすることが判定点。**
- あわせて R1 の `.thread/38/adr.md:588 / steps.md:72` の章番号（8.5 → 8.6）と `testing.md:548` の期待件数の修正がこの単位に同居する場合は、同じ編集にまとめてよい。

---

## 要確認（メインの裁定が要るもの）

| # | 指摘 | 論点 |
|---|---|---|
| 1 | runbook B-001 | 機構を直すと **AC-6 の1句**（「スキーマを進めるリリースは publish 済みメッセージを送信材料 RPC の migration ゲートで焼き切って DLQ へ落とす」）と **ADR-024 の Decision 文**が現物と食い違う。AC / ADR を改訂して runbook を直すのか、runbook だけを直して ADR に「前提が誤っていた」旨を追記するのか |
| 2 | runbook W-008 | 同じ偽の文が `apps/web/app/worker/cloudflare/state.ts:16` の JSDoc にもある。PR の差分外だが「片方だけ直すと残る」パターン。含めるか、runbook だけに留めて別 Issue で追うか |
| 3 | adapter W-004 | R1 の裁定（写しを減らさず限界を並記）を**維持**した。R2 は同じ写しを削減せよと言っており、方針を反転させるならここ。維持する場合、`alarmSchedule.ts:10-16` の段落は残る |
| 4 | application W-002 | R1 は `?? 0` の変更を「過度に防御的」として退け、限界の並記だけを採った。R2 は CLAUDE.md の別条（型で不正状態を排除 / gap は Issue で追跡）から型修正か Issue 起票を求めている。R1 の判定を維持したが、判断が割れうる |

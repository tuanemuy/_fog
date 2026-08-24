# 修正の実行計画 — R4（4周目）

**前提:** Blocker ゼロ。fix 7 件（+ `wont-fix` 1 件は作業なし）。**このラウンドで潰し切り、R5 は fix ゼロの確認ラウンドにする。**

**全件に共通する不変量（1つも破らない）**

- **運用値の数値は1つも変えない**（`DELIVERY_TUNING_DEFAULTS` / `IDENTITY_TUNING_DEFAULTS` の本体に hunk を掛けない）
- **`spec/` は1ファイルも触らない** — R4 の7件はすべて `docs/` / コード JSDoc / `.thread/` に閉じる。C3 は6点・5ファイルのまま（ADR-030 / ADR-034）
- **テストを1本も足さない / 消さない**（ADR-033 で認めた2本が全数）
- **`docs/runtime_cloudflare.md` は1単位に閉じる**（2観点の指摘が同一ファイルに載るため、分けると衝突する）
- **経緯・弁明・次の編集者への指示を書かない**（ADR-036 / R3 runbook W-006 の決着）
- 作業後: `pnpm typecheck && pnpm lint:fix && pnpm format`、`pnpm test`（JSDoc・散文のみの変更なので**件数も結果も着手前と同じ**であるべき）

---

## 委譲単位

### U1 — runbook（`docs/runtime_cloudflare.md` のみ）

担当: **runbook W-001** / **application W-002**

触るファイル: `docs/runtime_cloudflare.md`（この1本だけ）

1. **`:484`（8.2 の Reality ブロック）の3句目に射程の限定語を入れる。**
   - 現状: `and the request Worker's only DO call is the local-only schema-version diagnostic`
   - **偽である**。request Worker から DO を取る経路は3本ある — 診断（`server.cloudflare.ts:92-96`）／mail consumer（`queueHandlers.ts:135-136` → `getResetMailMaterials`）／identity ゲートウェイの業務 RPC（`identityGateway.ts`、`di/serverCloudflare.ts:144` で container に配線）
   - **直し方:** 「maintenance エントリを叩く DO 呼び出し」へ射程を絞る（例: `the request Worker's only DO call that reaches a maintenance entry is the local-only schema-version diagnostic`）。**業務 RPC と送信材料 RPC は DO を叩くが maintenance エントリは1つも叩かない**、が言いたいこと
   - **Reality 判定（`None (#80)`）も、段落の結論（`Outside a test process, no code path invokes them.`）も動かさない。** 直すのは3句目だけ
   - 4.3（`:287`）/ 8.6（`:589`）/ 2章（`:130`）は**既に正しい**ので触らない

2. **`:806`（12章前文）の閉じた全数宣言を開く。**
   - 現状: `The single exception is dlqRetentionMs, and even there the test (wranglerConfig.test.ts) pins …`
   - **偽である**。`wranglerConfig.test.ts` の `queue consumer config matches the declared delivery tuning` は `REQUEST_CONFIGS` 3本すべてに対し `eventsMaxRetries` / `dlqMaxRetries` / `eventsMaxBatchTimeoutMs` / `eventsRetryDelayMs` の**4宣言**を突き合わせている。`dlqRetentionMs` は5つ目
   - **直し方:** 「例外は queue consumer 由来の5宣言であり、いずれも `.tpl` / `wrangler.toml` に対する pin であって**この文書に対する pin ではない**」へ開く。**「この章が古びても誰も気づかない」という限界宣言そのものは残す**（`CLAUDE.md` の保証則を満たしている一句）
   - **`tuning.ts:41-53` は正しいので触らない**（U3 が別の箇所を直すが、この記述には手を入れない）

**やらないこと:** 12.1 の表の値・行、8.2 の (a)〜(c) の設計本文、`spec/` の全数宣言に触れる書き替え。

---

### U2 — adapter（`alarmSchedule.ts` のみ）

担当: **adapter W-001**

触るファイル: `packages/core/src/adapters/cloudflare/alarmSchedule.ts`（この1本だけ）

- `:10` の `**This block is the canonical statement of the mechanism below.**` を、**正本が spec 側であることを明示する形**へ書き替える（例: 「このブロックは**コード側の一次記述**であり、発行形の正本は `spec/database/index.md`「Alarm の多重化」である」）
- **裁定の根拠（実行担当が迷わないように）:** `spec/database/index.md:1032` と `spec/inventory/adapter.md:167` の**2箇所が既に spec を正本と指している**。spec を書き替える向きは C3 を7点目へ広げて ADR-030 / ADR-034 を覆すが、この JSDoc の1語は **ADR-035**（事実誤りの JSDoc 訂正はどの群にも属さない）で収まる
- **段落そのものは削らない。** ADR-036 が「写しは AC-15 / AC-20 / AC-21 が要求しており、この段落は限界の並記そのもの」と決着させている。直後の `Limit — nothing compares the restatements with this one` も**そのまま残す**
- **`ALARM_MINIMUM_QUERIES` の4本の SQL 文字列・並び・`as const` は1文字も動かさない**（`spec/database/index.md:508-511` / `spec/inventory/adapter.md:167` と1文字単位で対応している。EQP テストもこの配列に対して回る）
- `:16` 以降の3段落（4文の理由 / 冗長述語の非対称 / 保護の射程）も動かさない

---

### U3 — application 運用値 JSDoc（`delivery/tuning.ts` のみ）

担当: **application W-001** / **application W-003**

触るファイル: `packages/core/src/application/delivery/tuning.ts`（この1本だけ）

1. **`:136` の `pruneMaxRowsPerPass` の括弧書き。**
   - 現状: `/** Rows one prune sweep may delete (kept inside the 100-bind ceiling). */`
   - **掛かっていない制約を確定根拠として書いている。** `rowRunner.ts:347-357` の発行文は `DELETE … WHERE key IN (SELECT … WHERE status = ? AND completed_at < ? ORDER BY completed_at LIMIT ?)` で **bind は行数に依らず常に3個**
   - **直し方:** 括弧内を「1トランザクションで消してよい量の**判断**であり、bind 上限は掛からない」の趣旨へ。**値 50 は動かさない**
   - **`jobsMaxRowsPerChunk` 側の「1行あたり1 bind を超える文はこの値を分母で割る」は正しいので触らない**（`testing.md:241` の確認項目4 がこの追記を期待している）。同じ括弧書きの形で逆のことを言っている紛らわしさが原因なので、**書き分けが読み取れる形にする**

2. **`:41-44` の `dlqMaxRetries` の対応キー。**
   - 現状: 3値（`eventsMaxRetries` / `dlqMaxRetries` / `eventsMaxBatchTimeoutMs`）と3キー（`max_retries` / `dead_letter_queue` / `max_batch_timeout`）が位置対応で並ぶ
   - **`dlqMaxRetries` の対応物は DLQ consumer の `max_retries`**（`apps/web/wrangler.toml:80`。テストも `dlq?.maxRetries` と突き合わせる）。`dead_letter_queue`（`wrangler.toml:72`）は events consumer 側の**文字列**で、数値宣言の対応物ではなく `events?.deadLetterQueue === dlq?.queue` の名前一致として別に検証されている
   - **直し方:** 主語を分ける（events consumer の `max_retries` / `max_batch_timeout` と、**DLQ consumer の `max_retries`**）。runbook `:833` は正しいので**そちらへ揃える**

**やらないこと:** `DELIVERY_TUNING_DEFAULTS` の値、`createDeliveryTuning` の検証ロジック、`identity/tuning.ts`、`delivery/types.ts`、テスト。

---

### U4 — 計画成果物（`.thread/38/` のみ）

担当: **spec W-001** / **spec W-002**

触るファイル: `.thread/38/testing.md` / `.thread/38/steps.md` / `.thread/38/progress.md`（+ 要確認: GitHub #80 の本文）

1. **`testing.md:148`（確認項目2 手順3）の期待行番号を落とす。**
   - 現物は `:24` / `:42` / `:46`、記載は `:26` / `:44` / `:48`（R3 の `nextAlarmTime` JSDoc 復元で2行ずれた）
   - **行番号を書かず「3 件ヒット — 発行文2本と JSDoc 1件」の形にする。** 同ファイルの確認項目15 が既に「行番号では判定しない」と宣言しており、更新ではなく削除のほうが同じずれの再発を止める
   - **他の行番号付き期待（確認項目1 / 3 / 4 / 17）は R4 レビューで全数一致が確認されているので触らない**

2. **`testing.md:780` の変更ファイル数 17 → 18。**
   - 実測: `git diff --name-only $(git merge-base main HEAD)...HEAD -- . ':(exclude).thread'` = **18**。差の1本が `durableObjectBase.ts`

3. **`steps.md:48` の「`durableObjectBase.ts` — 触らない。」を実態へ。**
   - 「maintenance RPC は1本も足さない。**JSDoc の事実訂正は ADR-035 / ADR-036 に従う**」の形へ。**変更内容自体は正しい**（ADR-036 の 2 が指示した `?? 0` の射程と「五列」の訂正）ので、直すのは宣言のほう

4. **`progress.md:43` の #80 骨子から旧断定を落とす。**
   - 「state Worker は `fetch` を持たない（常に 404）」→「state Worker の `fetch` は 404 を無条件に返すだけで何もルーティングしない」
   - **同じ文が起票済み #80 の本文にも実在する**（`gh issue view 80` で確認済み）。**#80 側も直すかは要確認**（下記）

**やらないこと:** `plan.md`（着手時点の契約として据え置く。C3 の最終範囲の正本は ADR-030 / ADR-034）、`adr.md`（R4 は ADR を1本も起こさない — 3回目の再指摘に達した件が無いため）、`triage-keys.md`（**既に最新。spec W-003 は対応済み**）。

---

## 実行順序と衝突

4単位は**触るファイルが1つも重ならない**ので並行してよい。

| 単位 | ファイル | 他単位との重なり |
|---|---|---|
| U1 | `docs/runtime_cloudflare.md` | なし（2観点の指摘を1単位に束ねてある） |
| U2 | `packages/core/src/adapters/cloudflare/alarmSchedule.ts` | なし |
| U3 | `packages/core/src/application/delivery/tuning.ts` | なし |
| U4 | `.thread/38/{testing,steps,progress}.md` | なし |

**U4 は最後に回すのが安全** — U1〜U3 が終わってから変更ファイル数（18）を再測すると、単位間で数がずれない（**U1〜U3 はいずれも既存ファイルの編集で、新規ファイルを1本も足さないので 18 は動かない**。動いたら誰かが範囲を越えている）。

## 完了後の確認（R5 を fix ゼロで通すために）

1. `pnpm typecheck && pnpm lint:fix && pnpm format`
2. `pnpm test`（unit 1020 / integration 230。**件数も結果も着手前と同じ**であるべき — 変えたのは散文と JSDoc だけ）
3. `git diff --numstat $(git merge-base main HEAD)...HEAD -- packages apps` で**数値リテラルの変更が0であること**
4. `git diff --name-only $(git merge-base main HEAD)...HEAD -- . ':(exclude).thread' | wc -l` が **18**
5. `git diff $(git merge-base main HEAD)...HEAD -- spec/ | wc -l` が**着手前と同一**（R4 は `spec/` を1バイトも動かさない）

## 要確認

- **起票済み #80 の本文を直すか。** `progress.md:43` の骨子と #80 の本文は同じ「state Worker は `fetch` を持たない（常に 404）」を持つ。`progress.md` だけを直すと**記録と実際に起票されたものが食い違う**。一方 #80 は既に外部へ出た成果物で、「operator 到達経路の実装はスコープ外」という決着の対象でもある。**(a) #80 の本文を1行編集して `progress.md` もそれに合わせる、(b) `progress.md` だけ直して #80 は #38 のマージ後に別途直す、のどちらを採るか。** 方針担当としては (a) を推す — 1行の事実訂正で、#80 の実装者が読む前に直るほうが安い。

上記1件のほかに、判断が割れるもの・設計判断を伴うものは**なし**。

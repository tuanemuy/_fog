# 修正の実行計画 — R3

**対象:** R3 の 20 件（生の指摘 24 件から重複4組を統合）のうち `fix` 15 件 + `fix-editorial` 3 件 = **18 件**。`wont-fix` 2 件（adapter W-002 の段落削除部分 / application W-003）は触らない。

**委譲単位は5つ。ファイルは1単位ずつに閉じており、重なりは無い**（`docs/runtime_cloudflare.md` は U1 に一本化、`.thread/38/*` の計画成果物は U5 に一本化）。

**このラウンドの性格:** 事実の誤りは4件（B-002 の Workers Logs / W-001 の bind 上限 / adapter B-001 の部分述語 / spec B-001 の行数）で、いずれも**自分で現物・実測に当たって真であることを確認済み**。残りは「同一 PR 内の2箇所が正反対を言う」形の食い違いである。**4件が再指摘3回目に達しており、今回は1箇所ずつ直すのをやめて全数を洗って閉じる。**

---

## 単位をまたぐ取り決め（各単位はこれに従えば互いに調整不要）

同じ命題が複数の単位に写しとして現れる。**先に文言を確定させておくので、各単位はこれをそのまま使う。**

1. **90,000 ms の床の担保主体**（U1 の runbook `:328` / `:837` が共有。正本は `tuning.ts:67-71` の既存 JSDoc）:
   > 床は3つの宣言（`eventsMaxRetries` / `eventsRetryDelayMs` / `eventsMaxBatchTimeoutMs`）から再計算され、`delivery/__tests__/tuning.test.ts` が `QUEUE_RETRY_FLOOR_MS = 90_000` として両側から留めている。どれを動かしてもスイートが赤くなる。**pin されていないのはこの表が持つ数の写しのほうであり、それは章12冒頭の「nothing compares the two mechanically」が既に持っている。**

   「not itself pinned anywhere」「goes stale in silence, because the check compares the expression and not the number」は**両方とも削除する**。逆向き（テストを外して文を残す）は採らない。

2. **EQP アサーションの射程**（U1 の runbook `:432`、U2 の `alarmSchedule.integration.test.ts:111-114` と `schema/plan.ts:93-97`、U3 の `spec/testcases/async/outboxDelivery.md:14` の**4箇所が共有**）—— 列挙から「部分述語の変更 / partial predicate」を落とし、**限界を1文で並記する**:
   > 検知できるのは、索引名も本数も変えずにプランを壊す改変のうち **列構成の変更**と**runnable 側の冗長述語の削除**である。**部分述語を狭める変更は検知できない** —— 文が `AND status = 'pending'` を綴るので、狭めた述語をそのまま構文的に満たし、索引は選ばれ続ける。広げる方向は検知できる。

   **実測の根拠（この方針フェーズで確認済み）:** `jobs_runnable_idx` の述語を `IN ('pending','running')` → `= 'pending'` へ狭めると `alarmSchedule.integration.test.ts` は 12 passed、統合スイート全体も 230 passed で1本も赤くならない。確認後に復元し、作業ツリーは clean。

   **テストを強くする案は採らない** —— `sqlite_master` の DDL 本文を assert する形は索引定義の写しをもう1つ増やし、ADR-020 が「守りは EQP テストだけ」と決めた射程を本 PR で拡張することになる。CLAUDE.md は「テストか型、またはその場での限界の並記」を等価に認めており、後者で閉じる。

3. **4本の min の発行形**（U3 の `spec/inventory/adapter.md:167` と `spec/testcases/async/outboxDelivery.md:14` が共有。正本は `spec/database/index.md:508-511`）—— **列挙そのものを発行形へ置き換える**（注記を足すのではなく）。runnable 側2本は `WHERE status IN ('pending','running') AND status='pending'`、lease 側2本は現状のまま。**行は増えない。**

4. **制約1（`< resetTokenTtlMs`）の根拠 —— 3回目なので今回で確定させる**（U1 の runbook `:860`、U4 の `delivery/tuning.ts:264-268` が共有）:
   > 押さえるべきは、**events queue の最終 retry がトークンの生存中に届くこと**である。左辺の和はそのための保守的な代用であり、第2項は DLQ ハンドラに届くまでの最悪齢を上乗せしたマージンにすぎない —— **DLQ 側の脚は配送を1つも運ばない。**

   「the far end of that bound」「a delivery that takes the whole budget must still carry a link that works」はどちらも落とす。**乖離そのものは書かない。** `spec/async/index.md` の制約2本の全数宣言と左辺には触れない。

5. **本文に編集方針を書かない —— 3回目なので今回で確定させる**（U1 が単独で持つ）—— 「Changing it means editing this section first」「Settling them here is what lets #74 and #80 implement rather than design」「It is recorded so that #15 does not rediscover it」「This is a known limit, not an oversight」の4形はいずれも**運用者が手を動かすための情報ではない**。事実だけを残す。`:486` と `:708` は同じ主張の2度目なので 8.2 側に寄せる。

6. **行を足さない**（`spec/` は C3 の制約、runbook は該当箇所の書き替えで吸収する）。**運用値の数値は1つも動かさない。**

7. **テストは足さない。** 出荷済みの2本（U5 が plan.md 側を実態へ合わせる）を超えて増やさない —— application W-003 は `wont-fix`。

---

## U1 —— runbook（`docs/runtime_cloudflare.md` 単独）

**担当する指摘:** runbook B-001（= application B-001）/ B-002 / W-001 / W-002 / W-003 / W-004 / W-005 / W-006、adapter B-001（`:432` 側のみ）、application W-004（`:860` 側のみ）/ W-005 / W-006

**触るファイル:** `docs/runtime_cloudflare.md`

**方針の要点:**

- **B-001（`:328` / `:837`）** —— 取り決め1 の文へ書き替える。`:837` の「goes stale in silence」の一文は削除。
- **B-002（`:603` / `:581` / 章14）** —— `:603` の「it persists in Workers Logs for as long as retention holds」を「ログ行は消えないが、**それを production に残す設定はこのリポジトリのどこにも無い**（6本の wrangler 設定に `[observability]` が無く、整備は #22）。今日 production で読めるのは `wrangler tail` を張っているあいだの標準出力だけで、到達制御はその読み手にも掛かる」へ。`:581` の「it is the whole of what survives」にも同じ限界を1文で並記する。**章14 に「DLQ のログ行が production に残らない（Workers Logs 未設定）| #22」を1行足す**（章14 は追跡表なので行の追加が正しい形）。
- **W-001（`:831`）** —— 「inside the 100-bind ceiling with room for the sub-query form」を「**1トランザクションで消す量を有界にするための判断値。bind 上限は効かない**（sub-query 形なので件数に関わらず bind は3個）」へ。章12冒頭の「4形式のどれでもない値は判断である」に沿う形になる。
- **W-002（`:829` / `:838`）** —— 「constraint 2 from above」→「constraint 2 (12.3)」、「constraint 1 from above」→「constraint 1 (12.3)」。
- **W-003（`:330`）** —— 章5 から WAF の `Available` を落とし、**9.4 を唯一のマーカー保持者にする**。あわせて `queues info` / `queues update` を「どちらも 4.1 の手順1 の後にだけ意味を持つ」で揃える（現状は同じ前提に別の判定が付いている）。
- **W-004（`:488`）** —— 「ハンドラ本体は `apps/web/app/worker/cloudflare/` に置き（`queueHandlers.ts` と同じ形。TanStack Start のコードを1行も通さない）、`apps/web/app/server.cloudflare.ts` の `fetch` から diagnostic handler の隣で呼ぶ」と、**モジュールと配線点を分けて**書く。
- **W-005（`:538`）** —— 「1文で5列を書く —— 状態4列（`status` / `next_run_at` / `attempt` / `completed_at`）と、採り直した `owner_token`。`terminal_reason` は残す」へ。**コード側 JSDoc は U4 が同じ文言で揃える**（下記）。
- **W-006** —— 取り決め5。
- **adapter B-001（`:432` のみ）** —— 取り決め2 の文をそのまま置く。**他の3箇所は U2 / U3 が持つ。**
- **application W-004（`:860` のみ）** —— 取り決め4。
- **application W-005（`:808`）** —— 「four forms recur, and they are neither exhaustive nor disjoint」へ（`tuning.ts:5-7` と同じ言い方）。
- **application W-006（`:810`）** —— 「tiers 1 and 2 are what to revisit; tier 3 is the bind ceiling and moves only with SQLite」へ。

**やらないこと:** 運用値の数値の変更、章12 の27行の増減、`spec/` への波及、実体3値の数え方の変更（W-003 は片方を落とすだけで新しいマーカーを作らない）。

---

## U2 —— adapter のコードとテスト

**担当する指摘:** adapter B-001（`alarmSchedule.integration.test.ts` / `schema/plan.ts` 側）、adapter W-002 の**列挙削除部分のみ**

**触るファイル:** `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`, `packages/core/src/adapters/cloudflare/schema/plan.ts`, `packages/core/src/adapters/cloudflare/alarmSchedule.ts`

**方針の要点:**

- **B-001** —— `alarmSchedule.integration.test.ts:111-114` と `schema/plan.ts:93-97` の2つのコメントに取り決め2 の文を置く。**テストのアサーションは1行も変えない**（実効性は R3 adapter レビューが変異テストで確認済み、当方も実測で追認）。
- **W-002（列挙のみ）** —— `alarmSchedule.ts:10-16` の冒頭段落から**4ファイル名の列挙を落とす**（現に不完全 —— `spec/inventory/adapter.md` / `spec/testcases/async/outboxDelivery.md` が漏れている）。残すのは「Limit — nothing compares the restatements with this one」の1文。**段落そのものの削除は `wont-fix`**（R1・R2 の裁定を維持。写しは AC-15 / AC-20 / AC-21 が要求しており、この段落はその限界の並記そのもの）。

**やらないこと:** 索引定義の変更、`INDEXED BY` の導入、DDL 本文を assert するテストの追加、テストの本数の増減。

---

## U3 —— `spec/`

**担当する指摘:** adapter W-001（= spec W-002）、adapter B-001（`spec/testcases/async/outboxDelivery.md:14` 側のみ）

**触るファイル:** `spec/inventory/adapter.md`, `spec/testcases/async/outboxDelivery.md`

**方針の要点:**

- **adapter W-001 = spec W-002** —— 取り決め3。`spec/inventory/adapter.md:167` の `ADP-outbox-relay-001` と `spec/testcases/async/outboxDelivery.md:14` の `TC-outboxDelivery-006` の**4本の列挙を発行形へ置き換える**。「素朴に書くと選ばれない」という但し書きは、置き換え後は列挙自身が示すので**そのぶん縮める**。
- **adapter B-001（spec 側）** —— 同じ `outboxDelivery.md:14` の「索引の削除・改名・**部分述語の変更**・runnable 側の冗長述語の削除のいずれでも落ちる」から「部分述語の変更」を落とし、取り決め2 の限界を同じセル内に1句で並記する。

**3回目である以上、着手時に必ず全数を洗う:** `git grep -n "status='pending'" -- spec/` と `git grep -n "min(jobs.next_run_at)" -- spec/ docs/ packages/` を回し、**素朴形が残る箇所を1つ残らず拾う**。1箇所ずつ直すやり方をここで打ち切る。

**やらないこと:** 行を足すこと、`spec/` に Issue 番号を持ち込むこと（ADR-032）、全数列挙・索引一覧・台帳総数の伸長、C3 の範囲を7点目へ広げること（2ファイルとも既に C3 の (2) と (4) に入っている）。

---

## U4 —— application のコード

**担当する指摘:** adapter W-003（= application W-001）、application W-002 / W-004（`tuning.ts` 側のみ）、runbook W-005 のコード側 JSDoc

**触るファイル:** `packages/core/src/application/delivery/types.ts`, `packages/core/src/application/delivery/tuning.ts`, `packages/core/src/adapters/cloudflare/durableObjectBase.ts`（**JSDoc の該当1文のみ**）

**方針の要点:**

- **adapter W-003 = application W-001（`types.ts:157-160`）** —— 「That is why `listQuarantinedEvents` (`durableObjectBase.ts`) may read the column as non-null.」の1文を、**「不変条件は成り立つが、実装は `?? 0` で防御的に読む」**へ訂正する。**`?? 0` そのものは変えない**（R1・R2 の裁定を維持 —— NULL は同一文で書かれるので発生せず、変更は過度に防御的）。既存の Limit 節（「a third statement writing the status column would break it」）は残す。
- **application W-002（`tuning.ts:190-196`）** —— 「Measured Cloudflare Queue ceilings」を「read off miniflare's queues broker constants」へ改め、**「production の Queue に対しては未検証」を1文足す**（runbook `:839-841` と同じ文言）。あわせて前文 `:6-9` の「a platform ceiling this module records (the three queue ceilings, …)」が、本物のプラットフォーム上限である `jobsMaxRowsPerChunk` の 100-bind と同じ括りに読めないよう1句で区別する。
- **application W-004（`tuning.ts:264-268`）** —— 取り決め4。
- **runbook W-005 のコード側** —— `durableObjectBase.ts` の `requeueQuarantinedEvent` の JSDoc にある「4列」の捻れを、U1 と**同一の文言**（5列 = 状態4列 + 採り直した `owner_token`、`terminal_reason` は残す）へ揃える。**`UPDATE` 文そのものは1文字も変えない。**

**やらないこと:** 運用値の数値の変更、`?? 0` の除去、テストの追加（application W-003 は `wont-fix`）、`createDeliveryTuning` の検査本体への変更。

---

## U5 —— `.thread/38` の計画成果物と ADR

**担当する指摘:** application W-007（= spec B-002）、spec B-001、spec W-001、および3回目に達した4件の決着記録

**触るファイル:** `.thread/38/plan.md`, `.thread/38/steps.md`, `.thread/38/testing.md`, `.thread/38/adr.md`

**方針の要点:**

- **application W-007 = spec B-002（テスト方針）** —— `plan.md:132`「**テストは1本も足さない — 上の EQP アサーション以外は。**…足すべき新しいケースが無い」と `steps.md:116` を、**出荷形へ更新する**:
  > EQP アサーションに加えて、**床 90,000 ms を固定する2本**（`delivery/__tests__/tuning.test.ts`）を足す。それ以外は足さない。

  **ADR を1本起こす** —— 「`delivery/tuning.ts` の JSDoc が『a floor of 90,000 ms』という**数を伴う保証**を書き下ろした以上、CLAUDE.md の『a guarantee needs either a test or a type that fails when it breaks』がテストを要求する。限界の並記より強い担保を採り、その数を両側から留める2本だけを足す。**3本目（床の通る側）は足さない** —— 1 ms の差は operator の行動も設計判断も変えず、式そのものは既に両側から留まっている」。R2 の `plan-002.md:40` / `:58`（「テストは足さない」）が上書きされたことも同 ADR に書く。
- **spec B-001（C3 の最終範囲）** —— 実 diff は **5 files / 16 insertions / 16 deletions**、`spec/database/index.md` は **12:12**（当方で実行確認済み）。
  1. **ADR-030 Consequences** の「5ファイル・15 行 … `spec/database/index.md` のみ 11:11」を **16 行 / 12:12** へ訂正し、列挙の (2) に `spec/database/index.md:1032`（索引利用表の再武装行）を加える
  2. **ADR-029 Consequences** の「`:458` / `:565` / `:471` / `:1032` の4つとも一致する」を、`:1032` は**本 PR が発行形へ書き替えたうえで**一致する、と読める形にする
  3. **`testing.md:157`** の「5ファイル・15 行」を手順7 の期待結果（16 行 / 12:12）へ揃える
  4. **`plan.md` AC-21** の「断定2箇所」を、出荷された3箇所（`spec/database/index.md:517` / `:1032` / `spec/inventory/adapter.md:167`）へ合わせる
- **spec W-001（`state.ts` がスコープ3群の外）** —— `plan.md`「含まれるもの」の閉じた宣言に、**「事実誤りの JSDoc 訂正はどの群にも属さず随時行う」という但し書きを1行**置く（`state.ts` を4群目に昇格させるより軽い）。メインが「この PR に含める」と裁定済みなので、記録の形だけを整える。
- **3回目の4件の決着を ADR に記録する** —— adapter W-002（`alarmSchedule.ts:10-16` の段落は残す。R1・R2 の裁定を維持し、列挙だけ落とす）/ adapter W-003 = application W-001（`?? 0` は据え置き、JSDoc の1文のみ訂正）/ application W-004（制約1 の確定文は取り決め4）/ runbook W-006（本文に編集方針を書かない）。**以後のラウンドでこの4件が再提出されたら、ADR 番号を理由に `wont-fix` とする**ことを明記する。

**やらないこと:** `plan.md` / `steps.md` の「着手時点の契約」としての性格を壊すこと（C3 の4点はそのまま残し、最終範囲は ADR 側が正本という既存の形を維持する）、AC の数値の他の変更、`spec/` への波及。

---

## 単位の実行順と検証

1. **U5 を先に回す** —— 取り決め1・4・5 と ADR の決着が U1 / U2 / U4 の前提になる
2. **U2 / U3 / U4 は並行してよい**（ファイルが重ならない）
3. **U1 は最後** —— U2 / U3 / U4 が確定させた文言を写す側だから

**修正後のゲート:** `pnpm typecheck && pnpm lint:fix && pnpm format`、`pnpm test`（unit 1020 / integration 230 が緑のまま。**テストの本数は増減しない**）、`git grep -n "#38"` が `.thread/` 以外0件、`git diff --stat $(git merge-base main HEAD) -- spec/` が **5 files / 16:16**（U3 は行を足さないので不変。ADR-030 の宣言と一致するようになる）。

## 要確認（メインの裁定が要る）

1. **application W-003 を `wont-fix` にする判断** —— 指摘は技術的に正しい（第3チェックを `<` → `<=` にすると実効的な床は 90,001 になり、既存2本は緑のまま JSDoc の「90,000」が 1 ms ずれる）。テストを1本足せば閉じるが、W-007 で是正中のスコープをさらに広げる。
2. **adapter W-002（`alarmSchedule.ts:10-16` の段落削除）** —— 3回目。R1・R2 の裁定（写しは減らさず限界を並記する）を維持して `wont-fix` とし、列挙だけ落とす方針にしたが、方針を反転させるかどうか。
3. **adapter B-001 の直し方** —— 「4箇所の断定を実態へ合わせ、限界を1文で並記する」を採り、「テストを強くする」を採らなかった判断（ADR-020 の射程を本 PR で広げない、写しを1つ増やさない、という理由）。
4. **`delivery/types.ts` の `?? 0`** —— 3回目。JSDoc の1文だけを訂正し `?? 0` は据え置く（R1・R2 の裁定を維持）。
5. **application W-004（制約1 の「far end」）** —— 3回目。取り決め4 の文で確定させ、以後は蒸し返さないことを ADR に書く。

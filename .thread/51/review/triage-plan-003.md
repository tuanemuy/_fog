# Round 3 修正方針

対象: PR #72（Issue #51）Round 3 の指摘 12 件（Blockers 0 / Warnings 12。観点間の重複はサマリー `review-003.md` の統合をそのまま採用 — Round 3 は 1指摘 = 1観点で分割・統合の要る指摘は無い）。

判定内訳: fix 10 / fix-editorial 0 / wont-fix 2 / defer 0 / うち要確認 2 / 台帳からの継承 1。

## 判定

| Key（ファイル:シンボル/カテゴリ） | 元ID | 判定 | 理由（一行） |
|---|---|---|---|
| `adapters/cloudflare/outboxRelay.ts:runRelayPass/相2-相3 の分離` | adapter W-001 | fix（最優先） | 実読で成立を確認。`spec/database/index.md` L535 が「at-least-once の根拠は相 2 と 3 のあいだにある（DO リセット → lease 満了 → 再 claim → 再 publish）」と定めているのに、publish 成功後の finalize 失敗が `applyPublishFailure` に落ちて `attempt` を進め、上限で `quarantined` になる（= 呼び出しガードの 2. で `nothing-to-send`。Queue 上のメッセージは生きているのに配送が恒久的に落ちる）。同型が `jobRunner.ts:143-146`（ハンドラ成功後の `applyJobResult` 失敗が「ジョブ失敗」として `attempt` を進め、上限で `poison`） |
| `apps/web/app/worker/cloudflare/queueHandlers.ts:handleDlqBatch/catch境界` | application W-001 | fix（要確認: 失敗時の処分） | CLAUDE.md「Cross-layer catch policy」が queue consumer と **DLQ ハンドラ**の2つを名指しで境界に立てているのに、`handleDlqBatch` は `try` を1つも持たない。宣言された境界の実装が無い状態そのものが是正対象（今日踏める経路が無いことは限界として記録済み） |
| `adapters/cloudflare/stores/operationsStore.ts:writeUpdatedOperation/terminal_reason の消失` | adapter W-002 | fix | 実読で確認。同関数内の `targetLocators` は `undefined` のとき文を分けて保持しているのに、`terminal_reason` だけ `input.terminalReason ?? null` で毎回上書きされる。phase 前進だけの呼び出し（`spec/recovery/index.md` L149 の L3）が先に書かれた終端理由を黙って消す形で、#12 / #64 の最初の書き手が踏む |
| `apps/web/app/worker/cloudflare/queueHandlers.ts:handleEventsBatch/catch境界の外` + `server.cloudflare.ts:queue()` | application W-002 | fix | `message.body` の分割代入が `try` の外にあるためメッセージごとの隔離が「本体が読めたメッセージ」に限定され、`createQueueContainer(env)` が `handleQueueBatch` の引数位置にあるため `createDeliveryTuning()` の throw が `queue()` から未処理で抜ける。どちらも宣言済みの境界規約の内側へ入れるだけ |
| `adapters/cloudflare/durableObjectBase.ts:serializeRpcError/衛生規則` | application W-003 | fix | 同じ PR の `failureLabel`（`rowRunner.ts:63-88`）が「provider の SDK は拒否されたリクエスト（宛先と生トークン）を `message` に入れる」を理由に `.message` を**決して取らない**と宣言しているのに、`serializeRpcError` は `error.message` を丸ごと載せ、`errorResponse.ts` の設計（クライアント向けには潰すが**ロガー / トレーシングには生のまま残す**）でログへ届く。#12 が `getResetMailMaterials` の実材料源を差した時点で片方だけ守られている形になる |
| `apps/web/package.json:7-8,17 / tsconfig.json:21/型生成の衝突` | worker W-002 | fix（要確認: 手段） | 実物で確認。`worker-configuration.state.d.ts` は request 側と `TS2717`（`Cloudflare.GlobalProps.mainModule`）/ `TS2300`（`StringifyValues`）で衝突し、`skipLibCheck: true` だけが typecheck を green にしている。ADR-023 の Consequences「マージは型エラーにならない」は**その前提が書かれていない条件付きの真**であり、事実として不正確。`StateEnv` はリポジトリ全体で参照0件（生成物・生成コマンド以外の出現なし） |
| `apps/web/app/worker/cloudflare/queueHandlers.ts:153-157/ログ衛生` | worker W-003 | fix | spec 側の読み替えを持ち出すまでもなく、**AC-10 が「DLQ ハンドラは `event.id` / `type` のみログして ack し、外部転送しない」と明文で要求している**。`attempts` はその全数の外で、例外の宣言先（`spec/async/index.md`）にも無い。落とすのが最も安い |
| `apps/web/wrangler.*.toml.tpl:20/設定整合（DLQ 保持期間）` | worker W-004 | fix | 本 PR は「宣言値と実設定の一致をテストで押さえる」形を `wranglerConfig.test.ts`（`max_retries` / `max_batch_timeout` / `retry_delay` / `dead_letter_queue`）で確立した。`--message-retention-period-secs 600` は**リポジトリの中にあり観測できる**ので、`dlqRetentionMs` だけがその形から漏れている理由が無い（1ケースで閉じる） |
| `domain/common/event.ts:EventId/テスト・正規化` | domain W-001 | fix | `EventId` の唯一の実行時不変条件（非空）を検証するテストが0件。CLAUDE.md「保証にはテストか型か、限界の併記」に対し、ブランドは非空を保証しないのでテストしか残っていない。あわせて `trim()` した値で判定して raw を返す非対称は、JSDoc が「As with `UserId`」と書いている以上そのまま残せない |
| `docs/backend_implementation_example.md/docs-drift` | domain W-002 | fix（**判定継承 / 再指摘 +1**） | 台帳 R1 の同 Key（`fix` = バナー追加）を継承。そのうえで **新事実あり**: (1) バナーは「乖離範囲の列挙」を docs 本文に置く形で、CLAUDE.md「ギャップは閉じるか issue で追跡する — docs に記録しない」の禁じ手に接近している、(2) バナーが同期先として名指しする #38 は、`plan.md` のスコープ節では本ファイルを受けていない（受け皿の宣言が計画と一致しない）。射程を「Domain Event 章の退役 API の断片を消す」まで広げる |
| `apps/web/wrangler.{staging,production}.toml.tpl:29/未確定の #NN` | worker W-001 | wont-fix | R2 の `.tpl:17-19/deploy手順の但し書き` で「番号は Phase 5 で追記」と決着済みで、`#NN` は**その置換の合図として意図的に置いたプレースホルダ**である。番号なしの表現へ変えると置換の合図が消え、Phase 5 で追記されないまま残る経路がむしろ増える。**Phase 5 の作業として「両 `.tpl` の `#NN` を実番号へ置換し、`wranglerConfig.test.ts` に『`.tpl` に `#NN` が現れない』1ケースを足す」を引き継ぐ**（テストは番号が入るまで赤いので、置換と同時にしか足せない） |
| `CLAUDE.md:117/docs` | worker W-005 | wont-fix | **`CLAUDE.md` は本スキルでは書き換えない。** 指摘の中身（README は `.tpl` ヘッダ + `.dev.vars.example` へ差し替えたのに CLAUDE.md だけが「存在しないコマンドの集まり」と本 PR が宣言した文書を指し続けている）は妥当なので、**Phase 7 で提案としてユーザーに上げる** |

### 台帳への再指摘の記録

| 台帳の Key | 再指摘 | 備考 |
|---|---|---|
| `docs/backend_implementation_example.md/docs-drift` | +1 → 1 | R3 domain W-002。判定は `fix` のまま継承し、射程を「バナー追加」から「Domain Event 章の退役 API 断片の除去 + 受け皿の記帳」へ広げる |

### wont-fix の根拠（詳細）

- **worker W-001（`.tpl` の `#NN`）**: この PR で Issue 番号を埋められないこと自体は指摘者も前提にしている（「Phase 5 の起票後に実番号へ差し替える」）。争点は「それまでのあいだ `.tpl` に何を書くか」だけで、選択肢は (a) `#NN` を残す / (b) 番号を使わない表現に変える の2つ。**(a) を採る** — `#NN` は明らかに未充填と読める形なので「追跡されているという記述だけが残る」誤読は生まれにくく、Phase 5 の置換対象を機械的に見つけられる（`grep '#NN'`）。(b) は文面としては完結するが、Phase 5 で番号が採れたときに戻ってくる手掛かりを失う。**指摘が提案する「`#NN` が現れないことをテストで固定する」1行は、番号を埋める Phase 5 と同時にしか足せない**ので、そこまで含めて引き継ぐ。
- **worker W-005（`CLAUDE.md:117`）**: 本スキルの射程外（`CLAUDE.md` は書き換えない）。**Phase 7 でユーザーへ上げる提案文**: 「Operational guidance lives in `docs/runtime_cloudflare.md`.」を README と同じ形（deploy 手順は `apps/web/wrangler.<stage>.toml.tpl` のヘッダ、秘密の帰属は `apps/web/.dev.vars.example`、`docs/runtime_cloudflare.md` は #38 が書き直すまで D1 期の記述）へ1文で揃える。

### 検証記録（方針フェーズで実地確認したもの）

- **adapter W-001（相2 / 相3 の分離）— 主張は成立する。** `outboxRelay.ts:82-128` は `await queue.send(...)`（相2）と `storage.transactionSync(() => finalizeRow(...))`（相3）を同じ `try` に入れており、catch は無条件に `applyPublishFailure` を呼ぶ。`finalizeRow` は CAS 0行を `false` で返すだけなので throw するのはストレージ側の失敗時に限られるが、そのとき「finalize は落ちたが記帳の書き込みは通る」過渡状態では `attempt` が進み、上限で `quarantined` + `terminal_reason = 'Publish failed'` になる。spec の該当規定は2本:
  - `spec/database/index.md` L531-535 — 相の定義（1: claim / 2: publish / 3: 終端）と「**at-least-once の根拠は相 2 と 3 のあいだにある。そこで DO がリセットすると、`lease_until` の満了後に同じ行が再 claim され再 publish される**」。すなわち**相3 が完了しなかった行の正しい行き先は「leased のまま lease 満了による再 claim」であり、失敗記帳ではない**。
  - `spec/async/index.md` L167 の表 — `quarantined` に落ちるのは「**relay が Queue へ publish できない**（binding 障害・payload 不正）」場合と定義されている。publish が成功した行はこの行に該当しない。
  - **正しい形**: 相2 と相3 を別の `try` に分ける（または `published` フラグで catch を分岐させる）。相3 の失敗は `attempt` を進めず・状態も書き換えず、行を `publishing` のまま残して lease 満了の再 claim に委ね、ログだけを別ラベル（記帳失敗）で残す。`jobRunner.ts` も同形で、ハンドラ成功後の `applyJobResult` 失敗は `applyJobFailure` に落とさず `running` のまま lease 満了に委ねる（ハンドラは冪等が契約なので再実行が正しい側）。
- **application W-001 / W-002（catch 境界）**: `apps/web/wrangler.toml` の events consumer は `max_retries = 3` + `dead_letter_queue`、DLQ consumer は `max_retries = 1` で**その先の DLQ を持たない**。`queue()` から throw が抜けるとバッチ全体が retry 扱いになり、DLQ 側では1回の再配信のあと**恒久破棄**される（`spec/async/index.md` L172 の operator 導線2本のうち片方の記録がその場で消え、失われたこと自体もどこにも残らない）。CLAUDE.md「Cross-layer catch policy」は consumer と DLQ ハンドラの両方を「失敗を queue retry に変換し、`queue()` から逃がさない」境界として名指ししており、**宣言はあるが `handleDlqBatch` に実装が無い**。`handleEventsBatch` 側は catch はあるが `message.body` の分割代入が外にあり、隔離が「本体が読めたメッセージ」に限定される。
- **worker W-002（`skipLibCheck` と state 側型生成の要否）**: `apps/web/tsconfig.json` は `"skipLibCheck": true` を持ち、`"include": ["**/*"]` なので生成物2本がどちらも型検査の対象に入る（`worker-configuration.state.d.ts` は `.gitignore` 済みの生成物）。**`StateEnv` の参照は0件** — 出現するのは `package.json` の生成コマンド3箇所と生成物自身だけで、DO 側は手書きの `StateWorkerEnv` を使う。ただし **AC-15 が「state Worker 用の `wrangler types` が request 側とは別の出力ファイル・別の interface 名で生成され、`postinstall` / `predev:cf` / `cf:types` が2本走る」を明文で要求している**ので、**2本目の生成そのものは落とせない**（落とすと AC-15 が未達になる）。したがって是正は「衝突が成立しない形にする + ADR-023 の事実誤りを直す」の2点に閉じる。

## 要確認（メインの裁定を仰ぐ）

- **DLQ ハンドラの失敗時の処分（application W-001）** — (a) catch → **`message.ack()`** + 読めた範囲のログ: DLQ での retry は `max_retries = 1` かつ先の DLQ 無しなので「1回再配信して恒久破棄」と同義であり、ack して「`event.id` すら読めなかった」ことを operator に残すほうが情報が多い。(b) catch → `message.retry()`: CLAUDE.md の文面（「失敗を queue retry に変換する」）に字面で揃うが、DLQ では破棄までの経路が1本増えるだけで結果は変わらない。**推奨: (a)。** CLAUDE.md の当該文の主語は consumer 一般であり、DLQ ハンドラについては「`queue()` から逃がさない」ほうが本質で、処分は「記録して手放す」がハンドラの役目（`spec/async/index.md` L172 の operator 導線）と整合する。どちらを採っても `handleEventsBatch` の catch と**同じ形**に揃える。
- **型生成の衝突の閉じ方（worker W-002）** — (a) `apps/web/tsconfig.json` の `exclude` に `worker-configuration.state.d.ts` を足して衝突を成立させない + **ADR-023 の Consequences を実態へ直す**（「マージは型エラーにならない」→「同一プログラムに入れると `TS2717` / `TS2300` になる。`exclude` で同一プログラムに入れない形にした。`StateEnv` を使う側が来たら、その時点で参照の形を決める」）。(b) 据え置き、ADR-023 に「`skipLibCheck: true` が外れると `TS2717` / `TS2300` で落ちる」を限界として1文だけ足す。**推奨: (a)。** `StateEnv` の消費者が0件である以上、今日この生成物を型検査へ入れておく利得が無く、`skipLibCheck` という無関係な設定に typecheck の green がぶら下がっている状態を残す理由も無い。**どちらを採っても ADR-023 の「マージは型エラーにならない」は事実として誤りなので、ADR の記述の是正は必須。** なお 2本目の生成コマンド自体は AC-15 の要求なので**残す**（どちらの案でも触らない）。

## 実行計画

依存: なし。**8単位は互いに素なファイル集合を持つので全て並列に走らせてよい**（`queueHandlers.ts` は単位4 のみ、`.thread/51/adr.md` は単位5 のみ、`durableObject.integration.test.ts` は単位3 のみ、`unitOfWork.integration.test.ts` は単位2 のみ）。

### 単位1: relay / jobRunner の相分離（最優先）
- 指摘: adapter W-001（1件）
- ファイル: `packages/core/src/adapters/cloudflare/outboxRelay.ts`, `.../jobRunner.ts`, `.../__tests__/outboxRelay.integration.test.ts`, `.../__tests__/jobRunner.integration.test.ts`（4件）
- 要点: 相2（`queue.send`）と相3（`finalizeRow`）を別の `try` に分け、相3 の失敗では `attempt` を進めず状態も書き換えず、行を `publishing` のまま lease 満了の再 claim に委ねる（`spec/database/index.md` L535）。`jobRunner` も同形で、ハンドラ成功後の `applyJobResult` 失敗は `applyJobFailure` へ落とさない。どちらもログは記帳失敗として別ラベルにし、「publish 成功 + finalize 失敗の行が `quarantined` にならず再 publish される」ことをテストで固定する。

### 単位2: `operations` の `terminal_reason` 保持
- 指摘: adapter W-002（1件）
- ファイル: `packages/core/src/adapters/cloudflare/stores/operationsStore.ts`, `packages/core/src/application/execution/unitOfWork.ts`, `packages/core/src/adapters/cloudflare/__tests__/unitOfWork.integration.test.ts`（3件）
- 要点: `terminalReason` を `targetLocators` と同じ扱いにし、`undefined` のときは SET 句に含めない。`UpdateOperationInput.terminalReason?: string | null` として「未指定＝据え置き / `null`＝消去」を型で言い切り、phase 前進だけの呼び出しが先の終端理由を消さないことをテストで固定する。

### 単位3: RPC エンベロープの失敗射影
- 指摘: application W-003（1件）
- ファイル: `packages/core/src/adapters/cloudflare/durableObjectBase.ts`, `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts`（2件）
- 要点: `serializeRpcError` の非 `CodedError` 分岐で `.message` を採らず、`failureLabel` と同じ code 由来の射影（`error.name` / 固定文言）へ揃える。JSDoc に「2箇所で規則が割れない」ことを1文で残し、「秘密入り `message` を投げた DO エントリのエンベロープに原文が載らない」テストを relay / jobRunner の既存テストと同じ形で足す。

### 単位4: queue 境界（DLQ の catch・catch 外の2文・`attempts` ログ）
- 指摘: application W-001、application W-002、worker W-003（3件）
- ファイル: `apps/web/app/worker/cloudflare/queueHandlers.ts`, `apps/web/app/worker/cloudflare/__tests__/queueHandlers.integration.test.ts`, `apps/web/app/server.cloudflare.ts`（3件）
- 要点: `handleDlqBatch` のループ本体を `try / catch` で包む（裁定 (a) なら catch で ack + 読めた範囲のログ）。`handleEventsBatch` の `message.body` 読み出しを `try` の内側へ移し、catch 側は `eventId` / `type` を `unknown` から安全に射影する（読めなければ `null`）。`createQueueContainer(env)` を `queue()` 内の `try` に入れ、失敗は `batch.retryAll()` + ログに倒す。DLQ ログから `attempts` を落として AC-10 の全数（`event.id` / `type`）へ戻し、テストの期待値も同期する。

### 単位5: state 側型生成の衝突と ADR-023 の是正
- 指摘: worker W-002（1件）
- ファイル: `apps/web/tsconfig.json`, `.thread/51/adr.md`（2件）
- 要点: 裁定 (a) なら `exclude` に `worker-configuration.state.d.ts` を足す。いずれの裁定でも ADR-023 の Consequences から「マージは型エラーにならない」を落とし、実測（`TS2717` / `TS2300`・`skipLibCheck` 依存・`StateEnv` の消費者が0件）と採った形を書く。**生成コマンド2本は AC-15 の要求なので触らない。**

### 単位6: DLQ 保持期間の宣言値と手順書の突き合わせ
- 指摘: worker W-004（1件）
- ファイル: `apps/web/app/worker/cloudflare/__tests__/wranglerConfig.test.ts`（1件）
- 要点: 両 `.tpl` のヘッダから `--message-retention-period-secs` の値を読み、`DELIVERY_TUNING_DEFAULTS.dlqRetentionMs / 1000` と一致することを1ケースで固定する（既存の `max_retries` / `max_batch_timeout` / `retry_delay` の pin と同じ形）。

### 単位7: `EventId` のテストと正規化
- 指摘: domain W-001（1件）
- ファイル: `packages/core/src/domain/common/event.ts`, `packages/core/src/domain/common/__tests__/event.test.ts`（新規）（2件）
- 要点: 空文字・空白のみが `BusinessRuleError("INVALID_EVENT_ID")` になること、通常値が通ることを unit テストで固定する。あわせて `UserId.create` と同じく `trimmed` を返して非対称を解消する（採番元が `IdGenerator` の1本だけなので挙動は変わらない）。トリムしない形を選ぶ場合は、その理由を JSDoc の「限界」節に1文で足して非対称を明示する。

### 単位8: docs の退役 API 記述
- 指摘: domain W-002（1件・**判定継承 / 再指摘 +1**）
- ファイル: `docs/backend_implementation_example.md`, `.thread/51/progress.md`（2件）
- 要点: Domain Event 章の退役 API の断片（`:127` / `:159` / `:165-199`）を削除するか「現行は `enqueueEvent` + draft ファクトリ」の1段落へ置き換え、File Layout の `EventDecoder` 記述も落とす。バナーは残す場合でも射程を実態（残った乖離）へ縮める。ファイル全体の同期を #38 に残すぶんは `.thread/51/progress.md` の #38 引き継ぎ一覧に本ファイルを明示して、受け皿を計画側に実在させる。

## Phase 5 への引き継ぎ

- 両 `.tpl` の `#NN` を Phase 5 で採番した実番号へ置換し、同時に `wranglerConfig.test.ts` へ「`.tpl` に `#NN` が現れない」1ケースを足す（worker W-001 の wont-fix の対価）。
- `CLAUDE.md:117` の参照先の是正は Phase 7 でユーザーへ提案する（worker W-005）。

## 統合の見直し（サマリーの重複統合について）

- サマリーの統合はすべて妥当。Round 3 は 1指摘 = 1観点で、複数観点が同じ Key を別 ID で挙げた例が無く、分割が要る指摘も無い。
- **`queueHandlers.ts` に当たる3件（application W-001 / W-002 / worker W-003）は同一ファイルの同じ2関数**なので必ず同じ単位で扱う（単位4）。観点は分かれているが、catch 境界とログ許可リストは同じ関数の同じ行群に触れる。
- **adapter W-001 の `outboxRelay.ts` と `jobRunner.ts` は同型の欠陥**なので1単位にまとめる（片方だけ直すと「同じ形なのに片方だけ守られている」を新設することになる）。

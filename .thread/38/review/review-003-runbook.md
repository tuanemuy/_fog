# Runbook / Documentation Review #003

**Date:** 2026-08-24
**Round:** 3回目

## Summary

- **Blockers: 2**
- **Warnings: 6**
- **Verdict: CHANGES REQUESTED**

ゼロベースで `docs/runtime_cloudflare.md`（982行）全文と `README.md` / `state.ts` の JSDoc を現物と突き合わせた。**事実の正確性は総じて非常に高い。** 実際に実行して確認した検証コマンド（章1の陳腐化 grep / 章6の DO 逆引きスイープ / 章9.2 の2本の grep / 章9.1 の `idFromName` grep / `git grep "#38"`）は**すべて記述どおりの出力を返した**。数値の導出（backoff 曲線 2/4/8/16 s = 30 s と全曲線 31 s、予約 TTL の床 62,000 ms と 58× の余裕、queue retry の床 90,000 ms、96× / 4× の余裕、3.4 ms/1,000行 からの 70 ms / 7 ms、cap が attempt 9 で初めて効くこと、TTL の床 900,001 / 90,001 ms）も**全数を自分で再計算して一致**した。索引定義・RPC 契約・binding 名・npm script・Pulumi の require キー・秘密の帰属表・maintenance 経路15行・manual-test 38行の出典 TC も現物と一致しており、**存在しないコマンド・binding・script・シンボルは1つも見つからなかった。** D1 era の記述も残っていない（`docs/` 4ファイルのホワイトリスト2件は現物どおり）。

差し戻す理由は2つだけで、いずれも**「限界の書き方」が現物と食い違っている**類である。1つは本 PR が同時に追加したテストによって runbook の限界宣言が偽になったもの、もう1つは章8の operator 導線が唯一の成果物として頼っている「ログ1行」に、それを production で残す設定がリポジトリのどこにも無いことである。

## Blockers

- **[B-001]** 「90,000 ms の床はどこにも pin されていない / 黙って古びる」という限界宣言が、本 PR 自身が追加したテストによって偽になっている

  **場所:** `docs/runtime_cloudflare.md:328`（章5）および `:837`（12.1 の `queueMaxRetryPeriodMs` 行）

  **理由:** 章5 は「a floor of 90,000 ms against the declared 300,000, **computed from today's declared values and not itself pinned anywhere**」と書き、12.1 は「move `eventsMaxBatchTimeoutMs` or `eventsRetryDelayMs` and the floor moves while this figure goes stale in silence, because the check compares the expression and not the number」と書いている。**どちらも現状では偽である。** 本 PR は `packages/core/src/application/delivery/__tests__/tuning.test.ts` に

  ```ts
  const QUEUE_RETRY_FLOOR_MS = 90_000;
  it("puts the declared consumer settings at the quoted floor", () => { … expect(…).toBe(QUEUE_RETRY_FLOOR_MS); });
  ```

  を追加しており、`eventsMaxRetries` / `eventsRetryDelayMs` / `eventsMaxBatchTimeoutMs` のいずれを動かしてもこのテストが赤くなる（実行して green を確認済み: 16 passed）。さらに**同じ PR で書き換えた `packages/core/src/application/delivery/tuning.ts` の JSDoc は正反対のことを書いている** — 「a number computed from the three declarations above rather than one of its own, which `__tests__/tuning.test.ts` recomputes and pins **so that moving any of them cannot leave it behind**」。runbook とコードの JSDoc が同一 PR 内で正面から矛盾しており、しかも runbook 側が古い。CLAUDE.md の「docs に書いた保証はテストか型で支えるか、限界を並記する」に照らすと、**支えが実在するのに「支えは無い」と書いている**形であり、次に値を動かす人が「テストは赤くならないから doc を手で直せ」と誤読する。

  **提案:** 2箇所とも「`tuning.test.ts` が `QUEUE_RETRY_FLOOR_MS = 90_000` を両側から pin しているので、3つの宣言のどれを動かしてもここが赤くなる。残る限界は runbook 側のこの数字であって、それは章12冒頭の『表は宣言の写しであり機械的に比較されない』が既に持っている」に書き替える。12.1 の「goes stale in silence」の一文は削除する。

- **[B-002]** DLQ 経路の唯一の成果物である「ログ1行」が production に残る根拠が無いのに、無限定に「Workers Logs に残る」と断定している

  **場所:** `docs/runtime_cloudflare.md:603`（8.7）、`:581`（8.6「What you get is one log line, carrying `event.id` and `type` and nothing else. … it is the whole of what survives.」）、章14（該当行が無い）

  **理由:** 8.7 は「The log line is not — **it persists in Workers Logs for as long as retention holds**」と断定している。しかし **6本の wrangler 設定（`wrangler.toml` / `wrangler.state.toml` / `.tpl` 4本）のどれにも `[observability]` ブロックが無く**（`grep -rn observability apps/web/wrangler*` は0件）、Pulumi にも Workers Logs を有効化する資源が無い。wrangler は `observability` が宣言されていない設定でデプロイすると Workers Logs を有効にしない。しかもリポジトリ自身の追跡 Issue **#22「デプロイの可観測性を確保する（Workers Logs / ヘルスチェック / デプロイ後スモークテスト）」は OPEN** であり、「Workers Logs はまだ整っていない」がこのリポジトリの公式な現状である。

  これは章8全体の要になる事実である。8.6 の Reality は `None`（操作が実在しない）と正しく書かれているが、その代償として「得られるのはログ1行」という**唯一の残余**を提示しており、8.7 の到達制御（「ログの読み手も operator 監査の対象に含める」= AC-11）はそのログが実在することを前提に組まれている。実体が無いなら 8.6 の「what survives」は production では空であり、8.7 の到達制御は当面 `wrangler tail` を叩ける人だけを指す。**この PR は「実体を誤魔化さないこと」を品質の中心に据えているので、ここだけ実体より強く書かれているのは他の章と釣り合わない。**

  **提案:** 8.7 の当該文を「ログ行は消えないが、**それを production に残す設定はこのリポジトリのどこにも無い**（6本の wrangler 設定に `[observability]` が無く、整備は #22）。今日 production で読めるのは `wrangler tail` を張っているあいだの標準出力だけであり、到達制御はその読み手にも掛かる」に改める。8.6 の「it is the whole of what survives」にも同じ限界を1文で並記し、章14 に「DLQ のログ行が production に残らない（Workers Logs 未設定） | #22」の行を1つ足す。

## Warnings

- **[W-001]** `pruneMaxRowsPerPass` の「What fixes it」が、現物の実装では効かない根拠を挙げている

  **場所:** `docs/runtime_cloudflare.md:831`

  **理由:** 「inside the 100-bind ceiling with room for the sub-query form」と書いているが、現物の `pruneCompleted`（`packages/core/src/adapters/cloudflare/rowRunner.ts:341-358`）は `DELETE … WHERE key IN (SELECT key … ORDER BY completed_at LIMIT ?)` の形で、**bind は件数に関係なく常に3個**である。本 PR が同時に足した `tuning.ts` の `jobsMaxRowsPerChunk` の JSDoc 自身が「Sub-queries carrying their own `LIMIT` spend no binds per row and are unaffected」と明言している。章12冒頭は「What fixes it の欄は4形式のどれで決まったかを1行ずつ書く。4つのどれでもない値は判断である」と宣言しているので、**プラットフォーム上限を根拠として挙げたこの行は、宣言に照らして誤った分類である**。50 を 200 にしようとした人が存在しない天井に止められる。

  **提案:** 「1回の prune で消す行数の判断。**bind 上限は効かない**（sub-query 形なので件数に関わらず bind は3個）。1トランザクションで消す量を有界にするための判断値」に書き替える。

- **[W-002]** 12.1 の2行が「constraint 1 / 2 **from above**」と書いているが、その番号が定義されるのは下の 12.3 である

  **場所:** `docs/runtime_cloudflare.md:829`（`publishedRetentionMs`）/ `:838`（`resetTokenTtlMs`）

  **理由:** 制約に 1 / 2 の番号が振られるのは 12.3「The two delivery constraints」だけで、12.1 より**後ろ**にある。章4.1 と章5 は「both delivery constraints (chapter 12)」「the two delivery constraints」と番号なしで参照しているので、「from above」に対応する先行記述は存在しない。読み手が上へ探して見つからない。

  **提案:** 両行とも「constraint 2 (12.3)」「constraint 1 (12.3)」の形にする。

- **[W-003]** 発信元レート制限（WAF）の実体3値が章5 と 9.4 で食い違っている

  **場所:** `docs/runtime_cloudflare.md:330`（章5「the DLQ retention through `wrangler queues update`, and the WAF rule; **both are Available**」）と `:668`（9.4「**Reality: None (#18)**」）

  **理由:** 冒頭の規約は「マーカーが答えるのは『今日 production に対して実行できるか』の1問だけ」と宣言しているが、同じ WAF ルールに `Available` と `None` の2つが付いている。あわせて章5 は `wrangler queues update` を Available、`wrangler queues info` を「今日は使えない」と書き分けているが、**両者が要求する前提は同じ「provision 済みの Queue」**（どのスタックも `up` されていない）であり、書き分けの根拠は「4.1 の手順1 を踏んだ後か」という文脈依存の暗黙前提になっている。3値の判定規則を1箇所に置いた（AC-32）ことの価値が、この2例で目減りする。

  **提案:** 章5 は「WAF ルールはダッシュボードで今日でも置ける（= 手段は Available）が、置かれていないことは 9.4 の `None (#18)` が正本である」と一義に書くか、章5 側から `Available` の語を落として 9.4 を唯一のマーカー保持者にする。`queues info` / `queues update` も「どちらも手順1 の後にだけ意味を持つ」で揃える。

- **[W-004]** operator 経路の設置場所の記述が、参照先の現物と食い違っている

  **場所:** `docs/runtime_cloudflare.md:488`（8.2 (a)）

  **理由:** 「`POST /__operator/<entry>` on the request Worker, in `fetch`, **next to the diagnostic handler**. **It lives in `apps/web/app/worker/cloudflare/`**」と書いているが、diagnostic handler（`handleDiagnostic` / `DIAGNOSTIC_PATH`）は `apps/web/app/server.cloudflare.ts:46-96` にあり、`app/worker/cloudflare/` には無い。#80 が「契約を実装する」ための節なので、置き場所が2通りに読める。

  **提案:** 「ハンドラ本体は `apps/web/app/worker/cloudflare/` に置き（`queueHandlers.ts` と同じ形。TanStack Start のコードを1行も通さない）、`server.cloudflare.ts` の `fetch` から diagnostic handler の隣で呼ぶ」と、モジュールと配線点を分けて書く。

- **[W-005]** `requeue-quarantined-event` の「4列」が、現物の `UPDATE` の書き込み列数と合わない

  **場所:** `docs/runtime_cloudflare.md:538`（8.4）

  **理由:** 「Writes four columns in one transaction: `status` / `next_run_at` / `attempt` / `completed_at`」と書いた直後に「`owner_token` is **re-minted**」と書いている。現物（`durableObjectBase.ts:338-344`）の `UPDATE` は `status, next_run_at, attempt, completed_at, owner_token` の**5列**を1文で書く。「4列で全数」と読める書き方と、直後の5列目の記述が同居している（同じ捻れが `durableObjectBase.ts` の JSDoc にもある）。#80 がこの節を契約として実装する以上、列数は一義であるべき。

  **提案:** 「1文で5列を書く — 状態4列（`status` / `next_run_at` / `attempt` / `completed_at`）と、採り直した `owner_token`。`terminal_reason` は残す」に改める。コード側 JSDoc も同じ文言に揃えると2箇所で育たない。

- **[W-006]** 次の編集者への指示・編集判断の弁明が本文に残っている

  **場所:** `docs/runtime_cloudflare.md:486`（「The design below is settled so that #80 implements a contract rather than inventing one. **Changing it means editing this section first.**」）/ `:708`（「Settling them here is what lets #74 and #80 implement rather than design.」— 486 とほぼ同じ主張の2度目）/ `:898`（「It is recorded so that #15 does not rediscover it.」）/ `:457`（「This is a known limit, not an oversight — see chapter 14.」）

  **理由:** いずれも運用者が手を動かすための情報ではなく、**文書の編集方針の説明**である。`:486` と `:708` は同じ「先に契約を確定させた理由」を2箇所で育てており、章10 は maintenance 経路の全数表という別の役割を持つ節なので、そこに理由の写しが要らない。

  **提案:** `:486` の第2文と `:708` の第2文は片方に寄せる（8.2 側に残す）。`:898` / `:457` の弁明句は落とし、事実（「実測不能・出典は公式ドキュメント・依存する設計は今は無い」「横断発見の手段が無い。追跡は章14」）だけを残す。

## カバレッジ

変更ファイル一覧との1対1対応。

| ファイル | 確認 | 備考 |
|---|---|---|
| `.thread/38/adr.md` | スキップ | 差分本文で概要のみ確認。レビューの足場（Phase 7 で削除） |
| `.thread/38/plan.md` | 確認 | 受け入れ基準 AC-1〜AC-41 のうち runbook 観点に関わる全数を照合。スコープ外変更の混入は**無い**（コード変更は C1 の索引2行 + 冗長述語 + EQP テスト、C2 の JSDoc、C3 の spec 6点に収まっており、`.tpl` 2本と `wranglerConfig.test.ts` は無変更、運用値は1つも動いていない） |
| `.thread/38/progress.md` | スキップ | 足場 |
| `.thread/38/research.md` | スキップ | 足場 |
| `.thread/38/steps.md` | スキップ | 足場 |
| `.thread/38/testing.md` | 確認（差分本文） | 実機確認不可の全数列挙が runbook 章14 を参照する形になっている（計画どおり） |
| `.thread/38/review/*`（14件） | スキップ | 指示によりまとめてスキップ申告 |
| `README.md` | 確認 | 全151行を読み、runbook / `state.ts` との矛盾なし。D1 の残存と #79、`pnpm start` と request Worker デプロイ不可の #73 の1箇所化、`pnpm preview` と `APP_URL` の注記、per-stage D1 スクリプト名と Pulumi 資源名（`tanstack-start-template-d1-staging` vs `tanstack-start-template-staging-d1`）の食い違いの記述はいずれも現物と一致。`#38` 参照0件。指摘なし |
| `apps/web/app/worker/cloudflare/state.ts` | 確認 | JSDoc（DO クラスの再輸出 / relay に固有のエントリポイントが無いこと / `fetch` が無条件 404）は runbook 章1・章2 と完全に整合。指摘なし |
| `docs/runtime_cloudflare.md` | 確認（全982行） | **B-001 / B-002 / W-001〜W-006。** 章1〜14 の構成・コマンド・binding 名・章番号・相互参照・シンボル名を現物（`wrangler*.toml` 6本 / `.dev.vars.example` / root と `@repo/web` の `package.json` / `render-wrangler.ts` / `infra/cloudflare/pulumi/{resources,routes}` / `durableObjectBase.ts` / `alarmSchedule.ts` / `schema/plan.ts` / `queueHandlers.ts` / `rowRunner.ts` / `outboxRelay.ts` / `jobRunner.ts` / `server.cloudflare.ts` / `doStubs.ts` / `identityDirectory.ts` / `vitest.config.do.ts` / `wranglerConfig.test.ts` / `worker-configuration.d.ts` / `spec/manual-tests/` 8ファイル）と突き合わせ。**検証コマンドは4本とも実行して記述どおりの出力を確認**（章1の陳腐化 grep = 自己参照1件のみ / 章9.2 のログ×body grep = 出力なし / 章9.2 の `message.body` grep = 4件でエスケープ無しなら5件目が散文、記述どおり / 章6 の DO 逆引きスイープ = `dir:g1:b0`〜`b15` の16件と userId 1件、`metadata.sqlite` は `__miniflare_do_name` なし）。実体3値は15行の maintenance 経路・38行の manual-test 前提とも現物と一致（`list-quarantined-events` / `requeue-quarantined-event` は実装済み・呼び出し元0件、`read-schema-version` は診断ルートのみ）。参照 Issue（#2 / #12 / #13 / #14 / #15 / #18 / #22 / #23 / #37 / #58 / #67 / #73 / #74 / #79 / #80 / #81 / #82 / #83 / #84）は `gh issue list` で全数の実在と状態を確認。秘密の実値は0件、帰属表は `.dev.vars.example` と一致、「導出鍵は DO を出ない」は無限定に書かれていない（`DIRECTORY_ROUTING_SECRET` を明示的に除外）。衛生規則2条と PITR 必須ステップ4つは漏れなく存在 |
| `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts` | 確認 | EQP アサーション4本を実行して green（12 passed）。索引名を assert し `SCAN` は補助条件、という runbook 7.2 の記述と一致 |
| `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts` | 確認 | 「provisional / #38」のコメント2件が「宣言値を読まない理由」に置き換わっており、runbook 章12 の「宣言が正本」と整合 |
| `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts` | 確認 | コメントが「lease 側は先頭列で、runnable 側は述語の書き下しで seek になる」と非対称を書き分けており、runbook 7.2 と一致 |
| `packages/core/src/adapters/cloudflare/alarmSchedule.ts` | 確認 | `ALARM_MINIMUM_QUERIES` の4本が runbook 7.2 の SQL ブロックと文字列レベルで一致。"Limit: none of the four is a seek" は削除済み、`INDEXED BY` は0件 |
| `packages/core/src/adapters/cloudflare/schema/plan.ts` | 確認 | `jobs_lease_idx` / `outbox_lease_idx` が `(status, lease_until)` になっており、runbook 7.2 と spec の索引定義セルの3者が一致 |
| `packages/core/src/application/delivery/__tests__/tuning.test.ts` | 確認 | 実行して green（16 passed）。**B-001 の根拠** |
| `packages/core/src/application/delivery/tuning.ts` | 確認 | 「provisional」と literal `#38` は消えている。値は27フィールドすべて無変更（`dlqRetentionMs` = 600,000 のまま）。runbook 12.1 の27行が全フィールドを網羅していることを照合。**B-001 / W-001 の根拠** |
| `packages/core/src/application/delivery/types.ts` | 確認 | keyset カーソルの確定記述が runbook 8.4 と一致。`completed_at` が非 NULL である根拠（2文しか書き手が無い）も現物どおり |
| `packages/core/src/application/identity/tuning.ts` | 確認 | 「provisional」消滅、床 62,000 ms と 3,600,000 ms の関係は自分で再計算して一致。スロットル窓が未実装であることの記述も runbook 12.4 と整合 |
| `spec/database/index.md` | 確認（差分） | lease 側索引定義セル2つ / 断定2箇所（`:517` 相当と claim 経路表2行） / spike の条件 / 4本の min の発行形 の訂正。行数は増えておらず、全数宣言（3類型・制約2本・maintenance 経路）はいずれも据え置き |
| `spec/inventory/adapter.md` | 確認（差分） | `ADP-outbox-relay-001` に runnable 側だけの条件を並記。lease 側には条件が書かれていない（AC-21 どおり） |
| `spec/inventory/test.md` | 確認（差分） | TC-outboxDelivery-006 の判定点が「2点」→「3点（EQP）」に更新され、`spec/testcases/` 側と一致 |
| `spec/testcases/async/outboxDelivery.md` | 確認（差分） | 同上。「実装レビューの確認項目とする」→「EQP で機械的に確認する」へ |
| `spec/usecases/identity.md` | 確認（差分） | 「いずれも暫定値であって測定値ではない」→ 3群それぞれの確定根拠へ。runbook 12.2 の「field data が存在しない」と整合 |

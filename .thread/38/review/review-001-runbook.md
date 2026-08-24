# Runbook / Documentation Review #001

**Date:** 2026-08-24
**Round:** 1回目

---

## Summary

- Blockers: 5
- Warnings: 8
- Verdict: **BLOCKED**

総評として、`docs/runtime_cloudflare.md` は 13 行のスタブから 926 行の runbook へ書き切られており、**現物との突き合わせに耐える記述が大半である**。実際に手を動かして検証したもの（すべて記述どおりに一致）:

- 設定ファイル6本の実在と `main` / `script_name` / `[[migrations]]` / queue binding の帰属（`wrangler.toml` / `wrangler.state.toml` / `.tpl` 4本）
- 秘密5本の帰属表 ↔ `apps/web/.dev.vars.example` の現物
- `pnpm cf:render:<stage>` → `apps/web/scripts/render-wrangler.ts` の 6 placeholder
- Pulumi 2スタックの資源（Zone / D1 / Queue 2本）と `{ protect: true }` が D1 のみに付いていること、unprotect URN のプロジェクト名
- 9.1 / 9.2 の grep 3本を**実行**し、記述された期待出力と一致することを確認
- 6章の逆引きコマンドを**実行**し、`dir:g1:b0`…`b15` + userId 1件が実際に引けること
- 7.2 の SQL 4本 ↔ `alarmSchedule.ts:49-58`、索引定義 ↔ `schema/plan.ts:101-136`、EQP テストの実在 ↔ `alarmSchedule.integration.test.ts:128-145`
- 8.4 / 8.5 の列・ページサイズ・カーソル ↔ `durableObjectBase.ts:263-349` と `spec/database/index.md:928-949`
- 8.6 の DLQ 挙動 ↔ `queueHandlers.ts:192-208`（全件 ack・`retry()` 0件）
- 12.1 / 12.2 の全数性（delivery 27 フィールド / identity 5 フィールドが**過不足なく**表にある）と値の一致
- 参照している Issue 18本すべての実在（#58 のみ CLOSED）
- D1 era の検出語（`processed_events` / `relay worker` / `pruner` / `dlq worker`）が `docs/` 配下 0件
- `git grep -n "#38"` が追跡対象で 0件

Blocker は**事実誤り3件・手順の実行不能1件・相互参照の破断1件**である。いずれも局所修正で閉じる。

---

### Runbook / Documentation

#### Blockers

- **[B-001]** 「実装済みの maintenance RPC 3本にはツリーのどこにも呼び出し元が無い」が**偽**であり、同じ文書の3箇所と矛盾する
  - 場所: `docs/runtime_cloudflare.md:17`（"How to read this document"）、`docs/runtime_cloudflare.md:915`（章14）
  - 理由: 実装済みの maintenance RPC は `readSchemaVersion` / `listQuarantinedEvents` / `requeueQuarantinedEvent` の3本（`packages/core/src/adapters/cloudflare/durableObjectBase.ts:236,263,329`）。このうち **`read-schema-version` には呼び出し元がある** — `apps/web/app/server.cloudflare.ts:96` の `handleDiagnostic` が `stub.readSchemaVersion()` を呼ぶ。呼び出し元が無いのは残り2本だけである。しかも**同じ文書が3箇所でそう書いている**: 章10の表は `read-schema-version | yes | local only (diagnostic route)`（`:650`）、6章は「`GET /__diagnostics/schema-version` answers the version for one bucket」（`:321`）、13章の行15は「**Local only** — the diagnostic route」（`:878`）。`:17` は**実体3値の判定規則そのものを説明する唯一の worked example** なので、ここが誤っていると以降の全マーカーの読み方が壊れる。「実際は実行できるのに `None` と書かれている」型の誤りである
  - 提案: `:17` を「Two maintenance RPCs are implemented and have no caller anywhere in the tree（`list-quarantined-events` / `requeue-quarantined-event`）; they are **None**, not Available. A third, `read-schema-version`, is implemented *and* has a caller — but only the local diagnostic route, so it is **Local only**」の形へ直す。`:915` も「two implemented maintenance RPCs have no caller」へ揃える

- **[B-002]** 8.2 の「8.3–8.5 のエントリはすべて到達不能であり、そこには実装済みの3本も含まれる」が、60行下の 8.4 と直接矛盾する
  - 場所: `docs/runtime_cloudflare.md:445`
  - 理由: 8.3–8.5 が説明するエントリは `read-delivery-backlog` / `list-quarantined-events` / `requeue-quarantined-event` / `delete-quarantined-event` / `list-poisoned-jobs` / `requeue-poisoned-job` / `delete-poisoned-job` の7本で、**このうち実装済みは2本**である。8.4 自身が `:485` で「**Two of the three** entries are implemented in `durableObjectBase.ts`」と正しく書いており、8.5 は `:514` で「None of the three exists」と書いている。2 + 0 = 2 であって 3 ではない。B-001 の「3本」を射程の違う文へそのまま持ち込んだ結果と見える
  - 提案: `:445` を「including the **two** that are implemented」へ直す。B-001 と同じ修正のついでに、「3本」という数が出てくる箇所（`:17` / `:445` / `:668` / `:915`）の射程を1つずつ確かめること — `:668` の「Three entries have a settled name and contract with no implementation」は正しい（`read-delivery-backlog` / `delete-quarantined-event` / `delete-poisoned-job`）ので、**同じ「3」が2つの別の意味で使われている**のが混乱の源である

- **[B-003]** 12.1（運用値の全数表）の `relayBackoffMaxDelayMs` と `relayMaxAttempts` の確定根拠が**算術的に成り立たない**
  - 場所: `docs/runtime_cloudflare.md:765`（`relayBackoffMaxDelayMs | 300,000 | the cap; five attempts from a 1 s base reach it`）、`:766`（`relayMaxAttempts | 5 | with the curve above, the run spans ≈ 5 minutes before quarantine`）
  - 理由: `backoffDelayMs(attempt, base, max) = min(base * 2 ** attempt, max)`（`packages/core/src/application/delivery/tuning.ts:300-307`）であり、`outboxRelay.ts:169-183` は `nextAttempt = row.attempt + 1` で `nextAttempt < relayMaxAttempts` のあいだだけ backoff する。したがって実際に使われる遅延は **2 s / 4 s / 8 s / 16 s の4回で、隔離までの総経過は約 30 秒**である。(a) 1 s 基底の5回で 300,000 ms の cap に到達することはない（最大でも 16,000 ms で、cap は**一度も効かない**）。(b) 「≈ 5 minutes」は実際の約 10 倍である。最も寛容に `attempt` を 0..4 と読んでも 1+2+4+8+16 = 31 秒で、結論は変わらない。さらに `jobsBackoffMaxDelayMs` / `jobsMaxAttempts` は "same" でこの根拠を継承している（`:772-773`）ので、誤りは4セルに波及する。**運用者が「隔離まで5分の猶予がある」と読んで待つ**のが具体的な被害であり、AC-15 が求める「確定根拠つきの全数表」の中心が崩れる
  - 提案: `relayMaxAttempts` の根拠を「the run spans ≈ 30 s (2 + 4 + 8 + 16 s) before quarantine」へ、`relayBackoffMaxDelayMs` の根拠を「the cap; **not reached at `relayMaxAttempts` = 5**, it bounds the curve if the attempt count is ever raised」へ直す。jobs 側の "same" も同様に、cap が効かないことを書いた形にする

- **[B-004]** 退会済みアカウントへの PITR 禁止が、**双方向とも切れた相互参照**になっており、`spec` が委ねている承認手続きが書かれていない
  - 場所: `docs/runtime_cloudflare.md:705`（11.2）、`:735-746`（11.3 (a)）
  - 理由: 11.2 は「That is why PITR against a withdrawn account is forbidden **(11.3)**」と 11.3 を指すが、**11.3 のどこにもこの禁止は書かれていない**（11.3 は Reality / 保持期間 / 必須ステップ4本 / 配送の巻き戻し / (a) 承認と監査 / (b) `reset_request_windows` / (c) ローテーション checkpoint で構成される）。逆に 11.3 (a) は「This is a separate matter from the withdrawn-account prohibition **below**」と下方を指すが、下（(b)(c)）にも無い。結果として**両方の参照が空を指し、禁止則は 11.2 の1文にしか存在しない**。加えて `spec/database/index.md:902` は「退会済みアカウントの DO と、その credential が載っていた bucket への PITR 実行は禁止し、**承認手続きの対象とする**」と運用設計へ委ねており、plan の AC-30 (a) も「(`:902`) とは**別項として書く**」と明示しているが、その別項（禁止の例外をどう承認するか）は書かれていない。11.3 (a) は「That one is an exception to a ban」と存在を前提にしているだけである
  - 提案: 11.3 に「(d) 退会済みアカウントへの PITR は禁止であり、例外は承認手続きの対象である」の項を新設し、(a) の一般手続き（2名・事前承認記録）との差分（何を追加で承認するか、誰が承認できるか、PITR 保持期間の経過で退会が不可逆になること）を書く。そのうえで 11.2 の「(11.3)」を新設項へ、11.3 (a) の "below" を新設項へ向ける

- **[B-005]** 4.1「今日実行できる手順」の**第1手順が、書かれたままでは実行できない**
  - 場所: `docs/runtime_cloudflare.md:219-232`（"**Reality: Available.**" の直下、`# 1. persistent resources`）
  - 理由: `pulumi -C infra/cloudflare/pulumi/resources -s <stage> up` は、スタック設定が未記入のままでは成功しない。現物の `infra/cloudflare/pulumi/resources/Pulumi.staging.yaml` / `Pulumi.production.yaml` は `accountId: REPLACE_WITH_CF_ACCOUNT_ID` を持ち、`zoneName: example.com` / `appHostname` / `appUrl` もプレースホルダのままである（`routes/Pulumi.<stage>.yaml` の `accountId` も同じ）。**runbook はこの事実を5章で1度だけ触れる**が、そこでの役割は「`wrangler queues info` が使えない理由」であって、デプロイ手順の前提としては1行も書かれていない。4.1 を上から実行した読み手は第1手順で落ち、その原因は文書内のどこにも書かれていない。同じ空白は認証情報にも当たる — `pulumi login` / Cloudflare プロバイダのトークン / `wrangler login` はどこにも出てこず、`CLOUDFLARE_API_TOKEN` は5章に1度出るだけである。**Reality: Available と宣言した手順が最初の1歩で止まる**のは、この runbook が最も避けようとしている失敗形そのものである
  - 提案: 4.1 の先頭に「手順0: 前提」を置き、(i) `Pulumi.<stage>.yaml` の5値（`accountId` / `zoneName` / `appHostname` / `appUrl` / `resourcePrefix`）と `routes/Pulumi.<stage>.yaml` の2値を埋めること、(ii) `pulumi login` 済みでプロバイダのトークンが通ること、(iii) `wrangler` が認証済みであること、を書く。プレースホルダの実物（`REPLACE_WITH_CF_ACCOUNT_ID`）を名指しすると、5章の記述とも1箇所で繋がる

#### Warnings

- **[W-001]** D1 era 検出の「4語は `docs/` 配下に1つも現れない」が、書かれた形では再現できず、最も自然な読み方では偽である
  - 場所: `docs/runtime_cloudflare.md:67`
  - 理由: 文は「the four English terms ... appear nowhere under `docs/`」と断定するが、**その4語の literal を書いていない**。plan の AC-2 が採る検出語（`processed_events` / `relay worker` / `pruner` / `dlq worker`）で引けば確かに0件である（確認済み）が、読み手が素直に引く `processed-events` は `docs/backend_implementation_example.md:294` / `:460` と**この文自身**の計3件を返す。9.2 は自分の grep を実行可能なコマンドとして書いているのに、staleness チェックだけ散文に留まっているのが非対称である
  - 提案: 4語の literal と実行できる `git grep` を、9.2 と同じ体裁で書く。ホワイトリスト（D1 の2ファイル）は既に具体名つきで良い

- **[W-002]** 解決先の無い "this issue" が2箇所残っている（変更の経緯であって運用手順ではない）
  - 場所: `docs/runtime_cloudflare.md:307`（"The changes to `jobs_lease_idx` / `outbox_lease_idx` **in this issue** were made that way"）、`:331`（"It was required by **this issue's** change to `jobs_lease_idx` / `outbox_lease_idx`"）
  - 理由: AC-37 の要求どおり `#38` はツリー全体から消えているので、"this issue" の指す先が文書内にも外にも無い。半年後の読み手は何のことか分からない。内容自体も「規則」ではなく「この PR がそうした」という経緯であり、runbook に残す必要のない記述である
  - 提案: `:307` は「v1 の DDL を編集し migration step を足さず version を動かさない、が現行の唯一の形である」という規則だけに縮める。`:331` は「索引定義を変えたら必須」で文は完結しているので、後半の1文を落とす

- **[W-003]** 3章で「the three」が2つの異なる集合を指している
  - 場所: `docs/runtime_cloudflare.md:173` と `:177`
  - 理由: `:173` の「Two of the three do (`IDENTITY_MAIL_ENCRYPTION_KEY`, `PROVIDER_IDEMPOTENCY_KEY`)」は、残る1つを `DIRECTORY_ROUTING_SECRET` として読ませる。4行下の `:177` は「The **third derivation key**, the reset-token key, is declared by ... #12」で、第3の鍵を #12 の鍵にしている。現物の `apps/web/.dev.vars.example:40-42` は後者の数え方（「DO から出ない3つの鍵」= mail 暗号鍵 + provider 冪等鍵 + リセットトークン鍵）である。**「HMAC 導出鍵は DO から出ない」を無限定に書かない**という肝心の要求自体は `:173` で正しく満たされているので、壊れているのは数え方だけである
  - 提案: `:173` を「Of the two derivation keys declared here, both stay inside the DO; `DIRECTORY_ROUTING_SECRET` is a *mapping* key and lives on the request Worker by design」の形にして「three」を使わない

- **[W-004]** 5章が「観測できない3つ」を「すべて設定できる」と締めるが、真ん中の1つは設定項目ですらない
  - 場所: `docs/runtime_cloudflare.md:292`（表）と `:299`（"**Before the deploy** all three are settable"）
  - 理由: 表の2行目は "Queue maximum retry period | **nowhere** — a consequence of `max_retries`, `retry_delay` and `max_batch_timeout`" と書いている。設定できるのは DLQ 保持期間と WAF ルールの2つで、retry period は派生値である。`:297` 自身も「no wrangler key of its own ... a budget, not a guarantee」と正しく書いており、`:299` だけが浮いている
  - 提案: 「Before the deploy, **two of the three** are settable ...; the retry period is not a setting at all and moves only when the three consumer values do」へ

- **[W-005]** 章1のトポロジ図で "Queue consumer" の矢印が Queue を迂回して state Worker から request Worker へ直結している
  - 場所: `docs/runtime_cloudflare.md:33-49`
  - 理由: `└───────┬──…──▲────────┘` の `▲` は request Worker の下辺にあり、そこへ伸びる縦線は state Worker の上辺（`┴`）から出ている。一方 events queue は state Worker の**下**にぶら下がっている。図として読むと「state Worker → request Worker」の直接配送路が1本あることになり、`CLAUDE.md` が繰り返す「Queue が relay と consumer のあいだの唯一の transport である」と食い違う。ラベルが "Queue consumer"（= binding の所在）のつもりでも、矢頭が付いている以上フローに読める
  - 提案: consumer のエッジを `events queue` から出して request Worker へ戻す（queue を2つの Worker のあいだに置くか、右側へ回り込む線にする）

- **[W-006]** 実行ディレクトリと認証の前提が全編で書かれていない
  - 場所: `docs/runtime_cloudflare.md:189-195`（3章の `wrangler secret put`）、`:221-232`（4.1）、`:240-248`（4.2）
  - 理由: `wrangler` は `@repo/web` の devDependency にしか無く（`apps/web/package.json:64`）、`--config wrangler.staging.toml` は `apps/web/` 相対である。一方、同じコードブロックの `pulumi -C infra/cloudflare/pulumi/resources` と `pnpm cf:render:<stage>` はリポジトリルート相対である。**1つのブロックの中で cwd が混在している**が、どちらの前提も書かれていない。6章の `sqlite3` も外部ツールとして必要だが前提に無い（リポジトリの依存には含まれない）
  - 提案: 各コードブロックの直前に cwd を1行で書く（`# from apps/web` / `# from the repo root`）。3章の冒頭に `pnpm --filter @repo/web exec wrangler ...` の形を1つ示すのでもよい。6章に `sqlite3` が要ることを1句足す

- **[W-007]** レンダースクリプトが実際に発行するコマンドと、runbook の引用が食い違う
  - 場所: `docs/runtime_cloudflare.md:84`
  - 理由: 「It reads `pulumi -C infra/cloudflare/pulumi/resources -s <stage> stack output --json`」だが、現物の `apps/web/scripts/render-wrangler.ts:63-76` は `--show-secrets` を付けて実行する。読み手が手で再現するときに出力が変わりうる（secret 出力が欠ける）
  - 提案: `--show-secrets` を含めて引用する

- **[W-008]** 12.7 が CLOSED 済みの Issue を「判断の帰属先」として指している
  - 場所: `docs/runtime_cloudflare.md:856`
  - 理由: 「it is **not** applied to the revisit condition on [#58]; that decision is out of scope here」と書かれているが、#58 は既に **CLOSED**（`[設計] P-001（旧 send-mail の Outbox 分類）の差し戻し条件に、付随コストと「理由にならないもの」を足す`）。閉じた Issue を「判断の置き場」として指すと、この計測値をどこへ持ち込めばよいのかが読み手に分からない
  - 提案: 「#58 で決着済みの差し戻し条件に対して、この値は適用しない」と過去形で書くか、判断の受け皿が今どこにあるのかを1句添える

#### 良かった点（記録）

- **実体3値の設計そのものは強い。** 「マーカーはコードの有無で決まらない / 後段が塞がっていても下げない」という2規則を冒頭に置き、節見出しで「デプロイ前 / デプロイ後」を割る形は、この Issue の一番難しい要求（実体の無い手順を誤魔化さない）に正面から応えている。B-001 はその worked example の中身が間違っているだけで、規則の立て方には触れない
- **衛生規則2条（`:596-601`）が、根拠（`owner_token` の明示的例外の代償である）と確認手段（実行できる grep 2本）まで揃っている。** 実際に走らせて期待出力どおりであることを確認した
- **「DO の中から出ない」を無限定に書かない**という Issue の明示的禁止（`:173`, `:620-624`）が、9.3 で consumer 側のログ方針を緩める根拠に使わせないところまで書かれている
- **8.6 が「DLQ に滞在する」「DLQ を再駆動する」の両方を実在しないと明記し、再駆動があるかのような手順を1行も書いていない。** `handleDlqBatch` の現物（全件 ack・`retry()` 0件）と一致する
- **12.5 が索引名を書いていない**（#84 の持ち分だから）という自制が守られている
- **README は runbook と矛盾せず、#38 への「未執筆」参照が0件。** `pnpm db:migrate` を Quick Start から外し、外した理由（`d1/client.ts` に importer が無い）まで書いた変更は、実際に始める人にとって正しい

#### カバレッジ

- 確認: `docs/runtime_cloudflare.md`（全 926 行）, `README.md`（全 151 行）, `.thread/38/plan.md`, `.thread/38/progress.md`（計測記録の有無）, `.thread/38/testing.md`（runbook 章14 への参照が重複列挙になっていないこと）, `packages/core/src/adapters/cloudflare/alarmSchedule.ts`（7.2 の SQL 4本の突き合わせ）, `packages/core/src/adapters/cloudflare/schema/plan.ts`（索引定義の突き合わせ）, `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`（`:395` が名指しする EQP アサーションの実在確認のみ）, `packages/core/src/application/delivery/tuning.ts`（12.1 の全数性・値・確定根拠）, `packages/core/src/application/identity/tuning.ts`（12.2 の全数性・値）, `packages/core/src/application/delivery/types.ts`（8.4 のカーソル契約との一致）, `spec/database/index.md`（差分 + `:895-903` / `:922-949` の委任箇所）, `spec/inventory/adapter.md`（差分）
- 差分外で裏取りに読んだもの: `apps/web/wrangler.toml`, `apps/web/wrangler.state.toml`, `apps/web/wrangler.staging.toml.tpl`, `apps/web/wrangler.state.staging.toml.tpl`, `apps/web/.dev.vars.example`, `apps/web/package.json`, `package.json`, `apps/web/scripts/render-wrangler.ts`, `infra/cloudflare/pulumi/{package.json,resources/index.ts,routes/index.ts,resources/Pulumi*.yaml,routes/Pulumi*.yaml}`, `apps/web/app/server.cloudflare.ts`, `apps/web/app/worker/cloudflare/queueHandlers.ts`, `packages/core/src/adapters/cloudflare/durableObjectBase.ts`, `packages/core/src/adapters/cloudflare/outboxRelay.ts`, `packages/core/src/adapters/console/mailSender.ts`, `vitest.config.do.ts`, `spec/rotation/index.md:205`
- スキップ: `.thread/38/adr.md` — 計画フェーズの判断記録であり、runbook の事実正確性の判定材料にならない / `.thread/38/research.md` — 同上（AC-41 の対応表はレビュー観点の外） / `.thread/38/steps.md` — 同上 / `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts` — テスト観点の担当 / `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts` — テスト観点の担当 / `spec/inventory/test.md` — テスト観点の担当 / `spec/testcases/async/outboxDelivery.md` — テスト観点の担当

# Runbook / Documentation Review #002

**Date:** 2026-08-24
**Round:** 2回目

## Summary

- **Blockers:** 2
- **Warnings:** 9
- **Verdict:** CHANGES REQUESTED

runbook の事実関係は広範囲にわたって現物と一致していた。設定ファイル6本・binding・npm script・Pulumi のスタック構成と URN・秘密の帰属表・索引定義・運用値の全数表・backoff の算術・`.wrangler/state` の直読み手順・4本の検証コマンドのうち3本は、すべてリポジトリの現物と突き合わせて一致を確認した（詳細はカバレッジ欄）。存在しないコマンド・binding・npm script・シンボルは1つも見つからなかった。

一方で、**「今どうなっているか」を述べた2箇所が現物と食い違っている** — デプロイのスキュー期間が配送を焼き切る機構（章4.4、章8.6・章14 が参照）と、PITR 必須ステップの対象がどれだけ実在するか（章11.3）。どちらも実装コードを読めば直ちに反証できる形で書かれており、かつ運用判断を左右する（前者は「スキーマを進めるリリースは配送を焼く」という誤った忌避を生み、後者は復旧できない範囲を実際より広く見せる）。

---

#### Blockers

- **[B-001]** 章4.4 が「スキーマを進めるリリースが publish 済みメッセージを焼き切る」機構を **request / state の2 Worker 間のスキュー**に帰属させているが、migration ゲートはその差では発火しない
  - 場所: `docs/runtime_cloudflare.md:291-293`（参照側は `:579` の 8.6、`:960` 付近の章14 の DLQ 行）
  - 理由: ゲートの判定は `migrationGate.ts:132` の `meta.schema_version > input.plan.targetVersion` ただ1つで、`input.plan` は **DO を所有する state Worker 自身のバンドル**から来る。request Worker のコード世代はこの比較に一切入らない。したがって「state → request」の順で前進デプロイしても、DO の `schema_version` がその DO 自身のコードの target を超える瞬間は生じない（DO インスタンスは evict されるまで旧コードのまま v1 に留まり、新コードで再起動して初めて v2 へ上がる）。ゲートが `SystemError` を返すのは**ロールバック**（章4.3 が正しく書いている経路）か、state Worker 自身の版の伝播窓であって、**2 Worker のギャップではない**。
    さらに、2 Worker のスキューが実際に DLQ を生む経路は別にあり、runbook はそれを取り逃している — `spec/inventory/adapter.md` の `ADP-mail-consumer-001` が書くとおり「state を先にデプロイするので、emitter がこのビルドの知らない `event.type` を publish しうる。routing できないメッセージは retry され DLQ に落ちる」。実装も `queueHandlers.ts:117-124` でそのとおり `retry()` する。
    現状の記述は、前進デプロイのたびに配送が焼かれるという誤った期待を作り、逆に本物のスキュー経路を運用者に隠す。
  - 提案: 4.4 の前提文（`:291`）と引用ブロック（`:293`）を機構ごと書き直す。(1) migration ゲート由来の焼き切りは**ロールバック（および state Worker 自身の版の伝播窓）**の帰結として章4.3 に寄せる、(2) 2 Worker のスキューの帰結は「新しい `event.type` を古い consumer が routing できず retry → DLQ」として書く。8.6（`:579`）と章14 の DLQ 行はこの新しい章4.4 を参照し続ければよい（相互参照の形は維持できる）。

- **[B-002]** 章11.3 の「PITR 必須ステップが触る4つのテーブルのうち3つがまだ存在しない」が事実に反する — `session_epoch` は v1 スキーマに実在する
  - 場所: `docs/runtime_cloudflare.md:738`（および必須ステップ表 `:746-751`）
  - 理由: `session_epoch` は User Data DO の v1 スキーマの `account` テーブルの列として既に張られている（`packages/core/src/adapters/cloudflare/schema/userData.ts:40`。同ファイル :9-12 が「seven tables and that is all of them」として `account` を数えている）。必須ステップ4 の `failed_attempts` / `next_attempt_allowed_at` も `credential_mappings` に実在する（`packages/core/src/adapters/cloudflare/schema/identityDirectory.ts:68-69`）。実際に未実装なのは `ai_client_connections`（全ツリーに1件もヒットしない）と `password_reset_tokens`（`identityDirectory.ts:14` が #12 として明示的に不在と書いている）の**2つ**である。
    加えて「tables」という語も外れている — 4つのうち2つ（`session_epoch` / `failed_attempts`）は列であってテーブルではない。
    結論（「今日 restore を実行すると失効済みセッション等を消す手段が無い」）自体は正しいが、その**理由が違う** — `session_epoch` と `failed_attempts` については「表が無い」からではなく「それを書く operator 経路が無い」からである。理由を取り違えたまま #81 に渡すと、#81 が「表を作る」課題として読み替えられ、operator 経路（#80）への依存が落ちる。
  - 提案: `:738` を「4つのうち**2つ**（`ai_client_connections` / `password_reset_tokens`）は表そのものが未実装、残る2つ（`account.session_epoch` / `credential_mappings.failed_attempts`・`next_attempt_allowed_at`）は**列は実在するが書き込む operator 経路が無い**」と書き分ける。必須ステップ表の「Object」欄も、テーブル名と列名を区別して書く。

---

#### Warnings

- **[W-001]** 章7.5（`sweep-reset-tokens` がバケットの Alarm を張りっぱなしにする）が Reality マーカーを持たず、現在形で書かれているが、その挙動は今日1度も起きない
  - 場所: `docs/runtime_cloudflare.md:451-455`
  - 理由: `sweep-reset-tokens` は `application/delivery/types.ts:22` に `kind` として宣言されているだけで、**handler は登録されておらず**（`jobRunner.ts:101` が「No handlers and no stages are registered yet」と書いている。runbook 章12 `:797` も同じことを書いている）、投入元の `requestPasswordReset` ユースケースも存在しない（`git grep requestPasswordReset -- packages/core/src` はドメインイベント定義1ファイルのみ）。章13 の行19/20/22 も password reset 一式を `None (#12)` としている。したがって「リセット依頼を捌いたバケットは drain まで Alarm を張ったまま」も「Identity Directory の起床回数はリセット traffic に追従すると見込め」も、今日は観測されない。冒頭の読み方（`:7`「Every section that describes a procedure carries a **Reality** marker」/ `:20`「A section whose reality is `None` still carries its full procedure, and says so at the top」）に照らしても、7.3 / 7.4 がマーカーを持つのに 7.5 だけ持たないのは不整合である。
  - 提案: 7.5 に **Reality: None ([#12](…))** を付け、「設計上の帰結であり、リセット依頼の経路が landing するまでは発生しない」と1文で限定する。内容自体は AC-29 が要求しているので削らない。

- **[W-002]** 章13 の行23「リセットトークン TTL を短くする」の手順が、`createDeliveryTuning` の構築時チェックに当たって失敗する範囲を書いていない
  - 場所: `docs/runtime_cloudflare.md:929`
  - 理由: `createDeliveryTuning`（`application/delivery/tuning.ts:283`）は `queueMaxRetryPeriodMs + dlqRetentionMs < resetTokenTtlMs` を強制する。宣言値では左辺が 300,000 + 600,000 = **900,000 ms** なので、`resetTokenTtlMs` を 900,000 ms 以下に下げると `SystemError("CONFIGURATION_ERROR")` で container 構築が落ちる。この行が支えている TC-30（「期限切れのリセットリンク」）はまさに TTL を分単位まで縮めたいケースであり、runbook のとおり `resetTokenTtlMs` だけを編集すると必ず失敗する。runbook 自身が章12.3 でこの制約を正しく書いているのに、手順側にそれが反映されていない。
  - 提案: 行23 の Reality 欄に「`dlqRetentionMs` / `queueMaxRetryPeriodMs` も一緒に下げないと構築時チェックに落ちる（章12.3）」を1句足す。

- **[W-003]** spec と実装の乖離そのものが runbook の本文に書かれており、冒頭で宣言した方針・`CLAUDE.md`・plan.md の指示のいずれとも矛盾する
  - 場所: `docs/runtime_cloudflare.md:881`（12.5）、`:963`（章14 の行）、`:581`（8.6）
  - 理由: 冒頭 `:22` は「**This document records what is, not the gap between what is and what a spec says.** Where the two disagree, the disagreement is tracked on an issue and referenced by number here」と宣言している。ところが 12.5 は「Which index the claim actually resolves to **disagrees with what `spec/database/index.md` asserts**」、章14 は「so **`spec/database/index.md`'s assertion is currently false**」、8.6 は「`spec/async/index.md` names two operator paths … On the queue side that path has shrunk to reading a log. **The divergence** is tracked in #83」と、乖離の中身を本文に書いている。`CLAUDE.md`（「A gap where the code has not caught up with a documented rule is closed, or tracked on the issue tracker — **never recorded in the docs**」）と plan.md の risk 節（`plan.md:123`「**乖離を spec にも runbook にも書かず、追跡 Issue に載せる**」）にも反する。
  - 提案: 3箇所とも「性質 + Issue 番号」だけに削る。12.5 は「索引名は書かない。理由は #84 が持つ」、章14 の行は「claim の `SELECT` の索引選択 | #84」、8.6 は「queue 側で得られるのはログ1行だけである。設計の見直しは #83」で足りる。

- **[W-004]** 章12.1 の `relayMaxAttempts` 行が、予約 TTL の下限 62,000 ms を **relay の** backoff 曲線に帰属させている
  - 場所: `docs/runtime_cloudflare.md:807`
  - 理由: `createIdentityTuning` が合計するのは `totalBackoffMs`（`application/identity/tuning.ts:90-100`）であり、読むのは `jobsMaxAttempts` / `jobsBackoffBaseMs` / `jobsBackoffMaxDelayMs` — **jobs 側の曲線**である。今日 relay 側と数値が完全に一致している（5 / 1,000 / 300,000）ため 31,000 × 2 = 62,000 ms が偶然一致するだけで、relay 側だけを動かしても下限は動かない。章12.2 の `reservationTtlMs` 行は正しく「the job backoff curve」と書いており、12.1 と 12.2 で同じ数値の由来が食い違っている。
  - 提案: `:807` から「its reservation-TTL floor of 62,000 ms is two of these runs」を落とし、12.2 側の記述に一本化する（同じ事実を2箇所で育てない、という本 PR 自身の方針とも揃う）。

- **[W-005]** 章9.2 の2本目の grep の「期待される出力」が、実際に実行した出力と一致しない
  - 場所: `docs/runtime_cloudflare.md:639-643`
  - 理由: 記載どおり `git grep -n "message.body" -- apps/web/app/worker` を実行すると **5行**返る。うち `queueHandlers.ts:79` は JSDoc の散文「The routing key is a message body, …」であり（`.` が正規表現のワイルドカードなので「message body」にも当たる）、runbook が書く期待（「`handleEventsBatch` の分解と、`loggableIdentity()` だけ」）に含まれていない。1本目（章1 の staleness grep）・3本目（`logger.*` の grep、出力なし）・`idFromName` の grep はいずれも記載どおりだったので、この1本だけが外れている。運用者が「余計な1行」を毎回追いかけることになる。
  - 提案: パターンを `"message\.body"` にエスケープするか、期待出力に「JSDoc の1行が散文としてヒットする」を明記する。

- **[W-006]** 運用者ではなく「この文書の次の編集者」に宛てた指示と、本 PR 自身の変更履歴が本文に残っている
  - 場所: `docs/runtime_cloudflare.md:424`（「**before this change** all four answered from `*_completed_idx` with a `SEARCH`」）、`:877`（「Chapter 7.2 **removed** a cost proportional to a status group」）、`:505`（「so **do not describe the entry as** "passing the gate", which reads both ways」）、`:852`（「**Do not write** "there are three delivery constraints"」）、`:775`（「**This is a separate matter from** the withdrawn-account prohibition below」）
  - 理由: 前2者は本 PR の差分そのもの（「この変更の前は」「章7.2 が取り除いた」）を runbook に刻んだもので、半年後の読者には意味を持たない。後3者は「こう書くな」「これとあれは別件だ」という、レビュー指摘への応答の形をそのまま残した記述であり、運用手順としては読み手を持たない。
  - 提案: 前2者は現在形の事実に書き換える（`:424`「`*_completed_idx` への fallback も `SEARCH` なので "no `SCAN`" では検出できない」/ `:877`「再武装のコストと claim のコストは別の文である」）。後3者は該当の断定だけを残して禁止文を落とす。

- **[W-007]** plan の C3 が列挙した「spec の最小訂正4点」に含まれない spec ファイルが1本編集されている
  - 場所: `spec/usecases/identity.md:622`
  - 理由: `plan.md:41` は C3 を「lease 側の索引定義セル2つ / 断定2箇所 / spike の記述 / 索引形の検証手段の注記と判定点の数」の4点と宣言している。`spec/usecases/identity.md` の「いずれも暫定値であって測定値ではない」→「いずれも実走行の測定ではない …」の書き換えはこのどれにも当たらない。行を足していないので「行を1つも足さない」という制約は守られており、内容としても AC-19 の趣旨（provisional の自称を落とす）と整合するが、**スコープ宣言の側が更新されていない**。
  - 提案: plan の C3 を5点に更新するか、この1行を別 Issue へ回す。どちらでもよいが、宣言と現物のどちらかを合わせる。

- **[W-008]** 章8.2 の「the state Worker has no `fetch` handler」は文字どおりには偽
  - 場所: `docs/runtime_cloudflare.md:474`
  - 理由: `apps/web/app/worker/cloudflare/state.ts:21-25` は `export default { fetch(): Response { return new Response("Not found", { status: 404 }); } }` を持つ。直後の括弧「(it 404s unconditionally)」が意味を補正しているが、この節は #80 の実装者が契約として読む節であり、「fetch handler が無いから足す必要がある」と読まれうる（実際に足すべきなのは request Worker 側である、というのが (a) の主旨）。章1 の図（`:37`）は「fetch() always 404s」と正しく書いている。
  - 提案: 「the state Worker's `fetch` answers 404 unconditionally and routes nothing」に直す。

- **[W-009]** `README.md` が「per-stage のチェックリストは state 側の `.tpl` のヘッダにもある」と書いているが、state 側の `.tpl` にチェックリストは無い
  - 場所: `README.md:55`
  - 理由: `apps/web/wrangler.state.staging.toml.tpl` のヘッダは「このファイルは `pnpm cf:render:staging` が描画する」「request Worker より先にデプロイする」の2点だけで、`Before first deploy` の6手順は request 側の `.tpl`（`wrangler.staging.toml.tpl:10-35`）にしか無い。同じ README の `:84` は正しく単数形（「the header of `apps/web/wrangler.<stage>.toml.tpl`」）で書いており、2箇所で食い違っている。
  - 提案: `:55` を `:84` と同じ単数形に揃える。

---

#### カバレッジ

- 確認: `docs/runtime_cloudflare.md`（全969行）, `README.md`（全150行）, `.thread/38/plan.md`, `.thread/38/progress.md`（AC-36 の突き合わせ表）, `.thread/38/testing.md`（確認環境・確認項目の runbook 参照）, `spec/database/index.md`（差分該当箇所 + 索引一覧・claim・Alarm 多重化・`reset_request_windows` の制約・PITR の節）, `spec/inventory/adapter.md`（`ADP-outbox-relay-001` / `ADP-mail-consumer-001` / `ADP-dlq-handler-001`）, `spec/inventory/test.md`（TC-outboxDelivery-006）, `spec/testcases/async/outboxDelivery.md`, `spec/usecases/identity.md`, `packages/core/src/adapters/cloudflare/alarmSchedule.ts`, `packages/core/src/adapters/cloudflare/schema/plan.ts`, `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts`（差分該当箇所）, `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts`（差分該当箇所）, `packages/core/src/application/delivery/tuning.ts`, `packages/core/src/application/delivery/types.ts`, `packages/core/src/application/delivery/__tests__/tuning.test.ts`, `packages/core/src/application/identity/tuning.ts`
- 裏取りに読んだ差分外のファイル: `apps/web/wrangler.toml`, `apps/web/wrangler.state.toml`, `apps/web/wrangler.staging.toml.tpl`, `apps/web/wrangler.state.staging.toml.tpl`, `apps/web/.dev.vars.example`, `apps/web/worker-configuration.d.ts` / `.state.d.ts`, `apps/web/scripts/render-wrangler.ts`, `apps/web/vite.config.cloudflare.ts`, `apps/web/app/server.cloudflare.ts`, `apps/web/app/worker/cloudflare/state.ts`, `apps/web/app/worker/cloudflare/queueHandlers.ts`, `apps/web/app/worker/cloudflare/__tests__/wranglerConfig.test.ts`, `package.json` / `apps/web/package.json` / `infra/cloudflare/pulumi/package.json`, `infra/cloudflare/pulumi/{resources,routes}/{index.ts,Pulumi*.yaml}`, `packages/core/src/adapters/cloudflare/{durableObjectBase,migrationGate,rowRunner,outboxRelay,jobRunner,doStubs}.ts`, `packages/core/src/adapters/cloudflare/schema/{userData,identityDirectory}.ts`, `packages/core/src/adapters/cloudflare/crypto/keyring.ts`, `docs/test.md`, `docs/backend_implementation_example.md`, `spec/async/index.md`, `spec/manual-tests/`（ファイル一覧 + `account.md`）
- 実行して出力を突き合わせたコマンド: 章1 の staleness grep（1ヒット＝コマンド行自身。記載どおり）, 章9.1 の `idFromName` grep（記載どおり）, 章9.2 の `logger.*` grep（出力なし。記載どおり）, 章9.2 の `message.body` grep（**5ヒット。記載と不一致 → W-005**）, 章6 の `.wrangler/state` 逆引きループ（`dir:g1:b0`〜`b15` の16件 + `userId` 1件 + `metadata.sqlite`（`_cf_ALARM` のみ）。記載どおり）, `sqlite_master` の直読み（`__miniflare_do_name` しか持たないファイルの実在を確認。記載どおり）, `git grep -n "#38"`（追跡対象0件）, `npx vitest run --config vitest.config.integration.ts -t "index seeks"`（4 passed）, `gh issue list`（#2 / #12 / #13 / #14 / #15 / #18 / #22 / #23 / #67 / #73 / #74 / #79 / #80 / #81 / #82 / #83 / #84 が OPEN、#37 / #58 が CLOSED。runbook の参照と一致）
- 自分で検算した数値: backoff の実効遅延（2/4/8/16 s → 隔離まで ≈30 s、attempt 0 からの合計 31 s）, `relayBackoffMaxDelayMs` が初めて拘束する attempt = 9, 3階層の導出（10 × 2,000 = 20,000 行 ≈ 68 ms / 20 × 100 = 2,000 行 ≈ 6.8 ms、3.4 ms per 1,000 行）, `queueMaxRetryPeriodMs` の floor 90,000 = 3 × (0 + 30,000), 配送制約1（900,000 < 3,600,000）と制約2（900,000 ≤ 86,400,000）, 予約 TTL の下限 62,000 = 2 × 31,000, スロットル窓 900,000 < 3,600,000, 章12.7 の平均 342 / 500 = 0.684 ms, Identity Directory のバケット数 16（`INITIAL_DIRECTORY_BUCKET_COUNT`）
- スキップ: `.thread/38/review/plan-001.md`, `.thread/38/review/review-001-adapter.md`, `.thread/38/review/review-001-application.md`, `.thread/38/review/review-001-runbook.md`, `.thread/38/review/review-001-spec.md`, `.thread/38/review/review-001.md`, `.thread/38/review/triage.md` — Phase 7 で削除されるレビューの足場（`triage-keys.md` のみ既出判定の確認のため読んだ）
- スキップ: `.thread/38/adr.md`, `.thread/38/research.md`, `.thread/38/steps.md` — 本観点（runbook / README の事実性）の判定には plan.md / progress.md / testing.md で足り、ADR 本文・調査ログ・手順書は成果物そのものではないため通読していない（W-007 の判定に必要な範囲で `steps.md:157` のみ参照）

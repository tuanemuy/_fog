### Worker / Infra

#### 実地確認したこと（指摘の裏取り）

判定は読みだけでなく実行で取った。以下はすべて本レビューで実際に走らせた結果である。

| 確認 | 結果 |
|---|---|
| `pnpm typecheck` | 通る（`worker-configuration.d.ts` / `.state.d.ts` の `Cloudflare.Env` マージも型エラーにならない = ADR-023 のとおり） |
| `pnpm test`（unit 876 / integration 141） | 全通過 |
| `pnpm build` | 通る。`dist/server`（request）と `dist/tanstack_start_template_state`（state）の2 Worker が出る |
| `pnpm preview` + `curl` | **AC-19 を実測で満たす**。`/` → 307、`/__diagnostics/schema-version` → 200 `{"locator":"dir:g1:b0","schemaVersion":null}`。cross-worker DO binding が実際に張られている |
| `wrangler dev -c wrangler.toml -c wrangler.state.toml` | multi-config 分岐は動作（両 Worker の binding を認識）。**request Worker のバンドルが `#tanstack-start-entry` / `#tanstack-router-entry` / `tanstack-start-manifest:v` を解決できず起動しない** |
| `wrangler dev -c wrangler.toml`（単一 config） | **同じ3件で同じ形で失敗**。→ ADR-022 の「#51 以前からの事象」は独立に再現できた |
| `wranglerConfig.test.ts` の変異検査 | `wrangler.state.toml` の `name` を1文字変えると `local` ケースが落ちる。**不一致を実際に検出する** |
| `@cloudflare/vite-plugin@1.47.0` の `auxiliaryWorkers` | `AuxiliaryWorkerFileConfig { configPath }` が実在。`getWorkerNameToDurableObjectExportsMap` は `…get(value.script_name)?.add(value.class_name)` で、**不一致時に `?.` で黙って何もしない**（ADR-010 / テストの前提は正しい） |
| `wrangler@4.114.0` の `types` | `--include-runtime=false` オプションが実在（W-007 の根拠） |

**設計との整合**は問題なし。entry point の分界（request = fetch + `queue()` consumer/DLQ、state = DO クラスの所有）、**Outbox relay が独自 entry point を持たない**こと、Queue が「配送の transport 以上のもの」に使われていないこと、`deliveryTuning` の構築が module scope でなく DI factory / handler の中であること（#40 の再演なし）、旧4 Worker・cron・Service Binding とその deploy スクリプトの全消滅、`script_name` × `name` の3系統一致、DLQ consumer の存在と `dead_letter_queue` / `max_retries` の保存 — すべて確認した。新規アダプター群にも module scope の副作用は無い（`doStubs.ts` の正規表現リテラル、`identityDirectoryDurableObject.ts` の定数2本のみ）。

#### Blockers

- **[B-001]** README が「`pnpm preview` は boot しない」と書いたままで、原因として本 PR が削除したファイルを名指ししている
  - 場所: `README.md:79`, `README.md:93-94`, `README.md:107`（あわせて `README.md:39`, `README.md:51`）
  - 理由: L107 は *"`packages/core/src/application/workers/eventRelayWorker.ts` calls `crypto.randomUUID()` at module scope … The top-level Worker reaches that module through `server.cloudflare.ts → application/di/serverCloudflare.ts → application/di/env.ts → application/workers/eventRelayWorker.ts` … `pnpm preview` fails identically for the same reason"* と書いている。本 PR は `application/workers/eventRelayWorker.ts` も `application/di/env.ts` も削除し、`serverCloudflare.ts` からその import 連鎖を断ち切っている。**実測で `pnpm preview` は起動し、トップページも DO への往復も通る**（上表）。AC-19 は「#40 の解消確認」そのものであり、README は #40 の状態が記録されている唯一の場所なので、ここが古いままだと「このリポジトリは自分の修正が存在しないと主張する」状態になる。L79 の「build 出力はローカルで動かせない」「deploy も回避策にならない」も同じく偽になった。あわせて L39（`worker/` = relay / consumer / pruner / dlq）と L51（sibling Worker のマルチ Worker 構成）は消えた4 Worker 構成の記述である。CLAUDE.md の「コードが追いついていないギャップは閉じるか Issue で追跡する — docs に記録しない」に照らして、逆向き（docs がコードに追いついていない）でも同じ扱いが要る
  - 提案: L79 / L107 を書き替える。(1) `pnpm preview` は動く（判定は2点 — トップページ応答と `/__diagnostics/schema-version` の DO 往復）、(2) `pnpm start` は**別の原因**で今も動かない（TanStack Start の仮想モジュールを `wrangler dev` が解決できない。ADR-022 / W-001 の起票 Issue へリンク）、と分けて書く。L93-94 の注記も同様に原因を差し替える。L39 / L51 は `queueHandlers.ts` / `state.ts` の2 Worker 構成へ。plan.md のスコープ節が「README 同期」を #38 へ回している点は承知しているが、そこで #38 に渡されているのは**運用手順書**であって「#51 が解消した defect の状態記述」ではない。最低限 L79 / L107 の2段落だけは本 PR で直すべき

#### Warnings

- **[W-001]** AC-15 の `pnpm start` 条項が未達で、その事実を持っているのが `.thread/51/` だけ
  - 場所: `apps/web/package.json:14`, `.thread/51/progress.md`（(m)）, `.thread/51/adr.md:504-518`
  - 理由: 計画は AC-15 / P-104 で「この条項に退避路は置かない」「起動しなければ本節は未達」「落ちた場合は計画へ差し戻して ADR-010 の Decision ごと再検討する」と明記していた。実測では multi-config 分岐そのものは正しく動き、**失敗原因は #51 以前から存在する**（単一 config でも同一の3件で落ちることを独立に再現した）ので「2 Worker 化による退行」ではない。判断としては ADR-022 に同意する。ただし progress.md (m) が「起票対象」としているだけで **Issue はまだ存在しない**。CLAUDE.md は「ギャップは閉じるか Issue で追跡する」を要求しており、work log の記載はそのどちらでもない。加えて CLAUDE.md「Development Commands」は `pnpm start` を利用可能なコマンドとして列挙し続けている
  - 提案: マージ前に Issue を起票し、B-001 の README 書き替えと CLAUDE.md の `pnpm start` 行（または `preview` を推す1文）からリンクする。`start:cf` を multi-config 形にした変更自体は残してよい

- **[W-002]** `wranglerConfig.test.ts` は DO クラス名が state config の**どこかに**現れることしか見ておらず、`new_sqlite_classes` であることを固定していない
  - 場所: `apps/web/app/worker/cloudflare/__tests__/wranglerConfig.test.ts:60-61`
  - 理由: `expect(toml).toContain('"UserDataDurableObject"')` は、`[[migrations]]` を丸ごと消してコメントにクラス名が残っている場合も、`new_sqlite_classes` を `new_classes` に書き換えた場合も通る。後者は DO が KV バックエンドになり `ctx.storage.sql` / `transactionSync` が消える — plan.md のリスク節が名指ししている事故そのもので、しかも DO integration テスト側は `vitest.config.do.ts` の `useSQLite: true` で別に SQLite を強制しているため、**テストは全部緑のまま本番だけ壊れる**。このテストは「config の静的な突き合わせ」を担う唯一の層なので、ここで守らないとどこも守らない
  - 提案: `new_sqlite_classes = [...]` の行をパースして配列の中身を集合比較する。ついでに `[[migrations]]` の `tag` の存在も見ておくと、migration ブロックごと消える形も落ちる

- **[W-003]** `queue()` のハンドラ選択が `batch.queue.endsWith("-dlq")` という文字列規約で、config とも宣言値とも結び付いておらず、テストも無い
  - 場所: `apps/web/app/server.cloudflare.ts:116`
  - 理由: Queue 名は Pulumi 側の `${prefix}-events` / `${prefix}-events-dlq` から来る（`infra/cloudflare/pulumi/resources/index.ts`）。DLQ 名の付け方を変えた瞬間、DLQ メッセージが mail consumer 側へ流れる。DLQ には dead-letter 先が無いので、そこで `message.retry()` に入ると**同じメッセージを retry 上限まで回し続ける**（`max_retries = 1` なので上限は浅いが、意味論としては「DLQ 到達を記録して ack する」導線が消える）。`queueHandlers.integration.test.ts` は `handleEventsBatch` / `handleDlqBatch` を直接叩いており、この分岐そのものは1行も実行されない。AC-10 が「consumer と DLQ ハンドラが request Worker の `queue()` に居る」ことを要求している以上、`queue()` の振り分けは検証対象に入るべき箇所
  - 提案: 分岐条件を `env`（あるいは `deliveryTuning` に持たせた宣言済み DLQ 名）との一致に変え、どちらの名前とも一致しないバッチは「購読していないキュー」として ack + warn にする。あわせて `queue()` を1本のテストで駆動する（`createMessageBatch` で両キュー名を投げ、mailSender 呼び出しとログの向き先で分岐を測る）

- **[W-004]** `queueMaxRetryPeriodMs` と `eventsMaxRetries` のあいだに不変条件が無いので、AC-17 の制約2本は「宣言値どうしの整合」しか測っていない
  - 場所: `packages/core/src/application/delivery/tuning.ts:104-112`（`eventsMaxRetries` / `queueMaxRetryPeriodMs`）, 同 `createDeliveryTuning`
  - 理由: 制約の左辺は `queueMaxRetryPeriodMs + dlqRetentionMs` だが、`queueMaxRetryPeriodMs`（300,000 ms）は独立した宣言値で、`eventsMaxRetries`（3）や `retry_delay`（config に無く Cloudflare の既定に任せている）から導かれていない。`wranglerConfig.test.ts` は wrangler の `max_retries` を `eventsMaxRetries` にピン留めするので、**両方を一緒に引き上げても全テストが緑のまま**、実際の retry 期間だけが `queueMaxRetryPeriodMs` を超える。AC-17 が「制約が設定値バリデーションとして表現され」ることを求めた狙い（値を決める人が同時に成立しない2数を選べないようにする）が、この一辺だけ抜けている
  - 提案: `queueMaxRetryPeriodMs` を `eventsMaxRetries` と（宣言した）`retryDelayMs` から導く関数にするか、`queueMaxRetryPeriodMs >= f(eventsMaxRetries, retryDelayMs)` を3本目のバリデーションとして足す。実値は #38 のままでよく、ここで要るのは値ではなく関係

- **[W-005]** `DIAGNOSTICS_ENABLED` が deployed stage の config に**現れない**ことを守っているのがコメントだけ
  - 場所: `apps/web/wrangler.staging.toml.tpl:34-35`, `apps/web/wrangler.production.toml.tpl:34-35`, `apps/web/app/server.cloudflare.ts:76`
  - 理由: 診断経路は認証を通らず、`locator` クエリを検証せずに受ける（`dir:g\d+:b\d+` に一致しないものはすべて `USER_DATA.idFromName(locator)` として素通し）。書き込みは1行も起きないので露出は `schema_version` だけだが、公開判定は `[vars]` の文字列1本に載っている。`.tpl` に「deliberately absent」とコメントが付いているだけで、レンダリング結果に紛れ込む変更を落とす仕掛けが無い。W-002 と同じで、静的な突き合わせを担う層が既にあるのだから同じ場所で塞げる
  - 提案: `wranglerConfig.test.ts` に「`wrangler.toml` にはあり、`wrangler.staging.toml.tpl` / `wrangler.production.toml.tpl` には `DIAGNOSTICS_ENABLED` が1件も無い」を1本足す。3行で済み、AC-19 が入れた診断経路の限界を config レビュー任せでなくできる

- **[W-006]** 秘密の帰属表に「ローカルでは分界が成立しない」という限界が書かれていない
  - 場所: `apps/web/.dev.vars.example:12-40`
  - 理由: `wrangler dev -c wrangler.toml -c wrangler.state.toml` の出力を実測したところ、**state Worker にも `SESSION_SECRET` / `DIRECTORY_ROUTING_SECRET` / その他ローカル `.dev.vars` の全エントリが渡っている**。両 config が同じ `apps/web/` に置かれている以上これは避けられず（`.dev.vars` は config のディレクトリ基準で解決される）、表が主張する帰属は **`wrangler secret put --config` を使う deployed stage でのみ**成立する。表は "A secret belongs to whichever one reads it" と書いていて、読み手が「state Worker はセッション鍵を見られない」と受け取れる形になっている。CLAUDE.md の「保証にはテストか型か、さもなくば限界を並べて書く」に照らして限界の1文が要る
  - 提案: 帰属表の直後に「ローカルの `.dev.vars` は両 Worker に丸ごと配られる。分界が実際に効くのはステージ以降の `wrangler secret put --config` である」を1文足す

- **[W-007]** state Worker の型生成が runtime types ごと二重に出ており、552 KB の ambient global 定義がプロジェクトに2枚載る
  - 場所: `apps/web/package.json:7,8,17`
  - 理由: `wrangler types --config wrangler.state.toml --env-interface StateEnv worker-configuration.state.d.ts` は既定で `--include-runtime` が真なので、`worker-configuration.d.ts` とほぼ同一の 13,000 行超の runtime 型を丸ごともう1枚生成する（実物で確認: 両ファイルとも 552 KB、`declare namespace Cloudflare` が env 由来と runtime 由来で各2箇所）。tsgo とエディタが毎回2枚読むぶん重くなるうえ、将来 wrangler の版が上がって両者の runtime 型が食い違うと重複宣言の衝突として出る。**`wrangler types --include-runtime=false` は wrangler 4.114.0 に実在する**（`cli.js` を確認）
  - 提案: 2本目に `--include-runtime=false` を足す（3スクリプトとも）。`StateEnv` の宣言だけが残り、ADR-023 が受け入れた `Cloudflare.Env` の和集合マージはそのまま（`--include-env` 側の出力なので挙動は変わらない）

- **[W-008]** `vitest.config.do.ts` の `queueConsumers` が `wrangler.toml` の値の手写しで、突き合わせの対象外
  - 場所: `vitest.config.do.ts:37-49`
  - 理由: `maxRetries: 3` / `deadLetterQueue` / `maxRetries: 1` が `DELIVERY_TUNING_DEFAULTS` からでも wrangler config からでもなく直値で書かれている。`wranglerConfig.test.ts` は wrangler と `deliveryTuning` は突き合わせるがこのファイルは見ないので、3者のうち1つだけ動かすと「テスト環境の retry 予算だけ本番と違う」状態が黙って成立する。コメント自身が "Mirrors the request Worker's config so the disposition of a batch in tests matches what real queues would produce" と言っている以上、mirror が壊れたら落ちてほしい
  - 提案: `DELIVERY_TUNING_DEFAULTS` を import して `maxRetries` を埋めるか、`wranglerConfig.test.ts` の突き合わせ対象にこのファイルも加える

- **[W-009]** `docs/backend_implementation_example.md` が削除済みの Worker 側 API を教え続けており、陳腐化の告知も無い
  - 場所: `docs/backend_implementation_example.md`（`collectEvents` L156/244/266-301/343/387、`outboxRepository` L30/53/328/339、`pruneOutbox` L441、`idempotencyStore` L319）
  - 理由: CLAUDE.md は「具体的な実装パターンは `docs/backend_implementation_example.md` を見よ」と読者を送っている。本 PR は `collectEvents` / `outboxRepository` / `idempotencyStore` / `pruneOutbox` を全削除し、CLAUDE.md 本文の側は `enqueueJob` / `enqueueEvent` の2口へ書き替わっている。`docs/runtime_cloudflare.md` には冒頭に「D1 era の記述で現状と一致しない。#38 が書き直す」というバナーがあるが、こちらには何も無いので、読者が現行 API と誤読する経路が開いている（plan.md のスコープ節が #38 へ回しているのは `runtime_cloudflare.md` / README で、このファイルは名前が挙がっていない）
  - 提案: 最低限 `runtime_cloudflare.md` と同形の1行バナーを足し、追跡先 Issue を書く。ついでに `docs/runtime_cloudflare.md:121-136` の deploy スクリプト一覧は**もう存在しないコマンド**（`pnpm deploy:staging:relay` 等）なので、バナーの文言を「設計と一致しない」から「記載のコマンドは現存しない」へ強めておくとよい

- **[W-010]** 「DLQ を外部へ転送しない」を守るテストが実質ほぼ空
  - 場所: `apps/web/app/worker/cloudflare/__tests__/queueHandlers.integration.test.ts:181-184`
  - 理由: `handleDlqBatch.toString()` に `/fetch\s*\(/` が出ないことしか見ていない。`deps` 経由で注入された sink へ渡す形、別モジュールのヘルパー経由、`deps.logger` を外部転送する Logger 実装に差し替える形 — CLAUDE.md が禁じている「DLQ メッセージを外部の監視・ログ集約先へ転送する」の現実的な形はどれもすり抜ける。逆に、将来 `handleDlqBatch` が正当な理由で `fetch` を含むヘルパーをインライン化しただけでも落ちる。規約の担保として機能していないのに、テスト名が担保しているように読める
  - 提案: 実効的にするなら `QueueContainer` の口を「logger と mailSender だけ」と固定するテスト（既に `queueContainer.test.ts` がキー集合を固定しているので、そちらへ「DLQ ハンドラが触れる依存はこの集合が全数」を寄せる）に統合する。実効的にできないなら、テスト名とコメントを「限界: 直接の `fetch` 呼び出しのみを見る」と正直に書き直す

#### そのほか（指摘ではないが記録）

- `render-wrangler.ts` の2ファイル化は AC-15 の「同じ Pulumi 出力から両ファイルへ供給する」を素直に満たしている。`.tpl` 側が `${RESOURCE_PREFIX}` と `${RESOURCE_PREFIX}-state` という**同じ変数からの派生**なので、`script_name` と `name` は構造的にズレようがない。`wranglerConfig.test.ts` はその上でローカル config（Pulumi を経由しない唯一の系統）も含めて突き合わせており、二重化として妥当
- `deploy:*:all` が state → request の順になっており、`.tpl` の「Before first deploy」にも順序の理由（binding は先に script が実在しないと張れない）が書かれている。AC-15 のデプロイ順序の要求を満たす
- pulumi 側は Queue リソース2本のままで新構成と整合。`message_retention_period` が `QueueArgs` に無いことを実地確認したうえでコメントに帯域外操作として書き、`.tpl` の手順にも `wrangler queues update … --message-retention-period-secs` を置いている。P-107 の引き継ぎとして十分
- vitest の project 分割（d1 / do）は妥当。`setupFiles` が D1 project だけに載っており、DO project へ D1 の TRUNCATE が漏れない。`include` が両 project ともディレクトリの allow-list で、`apps/web/app/worker/cloudflare/**/*.integration.test.ts` が DO 側にあるので新しい queue ハンドラテストがどちらにも入らない事故は起きない
- `state.ts` の `default export { fetch: 404 }` は、DO namespace binding 経由でしか到達しない Worker に fetch ハンドラが要るという wrangler の制約への最小の答えで、余計な口を開けていない
- 指摘への弁明・修正経緯の類のコメントは、コード・config とも見当たらなかった（`.thread/51/` の work log にのみ存在し、そこは適切な置き場である）

#### カバレッジ

- 確認: `.gitignore`, `apps/web/.dev.vars.example`, `apps/web/app/server.cloudflare.ts`, `apps/web/app/worker/cloudflare/__tests__/env.d.ts`, `apps/web/app/worker/cloudflare/__tests__/handlers.integration.test.ts`, `apps/web/app/worker/cloudflare/__tests__/queueHandlers.integration.test.ts`, `apps/web/app/worker/cloudflare/__tests__/wranglerConfig.test.ts`, `apps/web/app/worker/cloudflare/consumer.ts`, `apps/web/app/worker/cloudflare/dlq.ts`, `apps/web/app/worker/cloudflare/handlers.ts`, `apps/web/app/worker/cloudflare/pruner.ts`, `apps/web/app/worker/cloudflare/relay.ts`, `apps/web/app/worker/cloudflare/queueHandlers.ts`, `apps/web/app/worker/cloudflare/state.ts`, `apps/web/package.json`, `apps/web/scripts/render-wrangler.ts`, `apps/web/vite.config.cloudflare.ts`, `apps/web/wrangler.production.toml.tpl`, `apps/web/wrangler.staging.toml.tpl`, `apps/web/wrangler.state.production.toml.tpl`, `apps/web/wrangler.state.staging.toml.tpl`, `apps/web/wrangler.state.toml`, `apps/web/wrangler.toml`, `infra/cloudflare/pulumi/resources/index.ts`, `package.json`, `packages/core/src/adapters/cloudflare/doStubs.ts`, `packages/core/src/adapters/cloudflare/queueMessage.ts`, `packages/core/src/adapters/cloudflare/serviceBindingRelayTrigger.ts`, `packages/core/src/adapters/cloudflare/__tests__/testWorker.ts`, `packages/core/src/adapters/console/mailSender.ts`, `packages/core/src/application/delivery/tuning.ts`, `packages/core/src/application/delivery/types.ts`, `packages/core/src/application/delivery/__tests__/tuning.test.ts`, `packages/core/src/application/di/__tests__/queueContainer.test.ts`, `packages/core/src/application/di/__tests__/serverCloudflare.test.ts`, `packages/core/src/application/di/env.ts`, `packages/core/src/application/di/serverCloudflare.ts`, `packages/core/src/application/di/types.ts`, `vitest.config.d1.ts`, `vitest.config.do.ts`, `vitest.config.integration.ts`
- スキップ: `.thread/51/*.md` — 計画成果物でコードではない（ただし `plan.md` / `adr.md` / `progress.md` は判定基準・裏取りとして参照した）
- スキップ: `packages/core/src/adapters/cloudflare/` のうち `alarmSchedule.ts` / `durableObjectBase.ts` / `identityDirectoryDurableObject.ts` / `jobRunner.ts` / `migrationGate.ts` / `outboxRelay.ts` / `payloadDigest.ts` / `resetMailMaterials.ts` / `rowRunner.ts` / `rpcErrors.ts` / `unitOfWork.ts` / `userDataDurableObject.ts` / `workers-runtime.d.ts` / `schema/*` / `stores/*` と対応する `__tests__/*` — DO 内部の機構でアダプター観点（module scope 副作用の有無だけは全ファイル横断で確認済み）
- スキップ: `packages/core/src/adapters/d1/**` — レガシー D1 パイプラインの削除でアダプター / DB 観点
- スキップ: `packages/core/src/application/` のうち `errors.ts` / `events/buildDecoder.ts` / `execution/*` / `identity/*` / `ports/*` / `workers/*` / `__tests__/helpers.ts` / `delivery/__tests__/jobKinds.test.ts` — アプリケーション層観点
- スキップ: `packages/core/src/domain/**` — ドメイン層観点

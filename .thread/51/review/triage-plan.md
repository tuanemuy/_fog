# Round 1 修正方針

対象: PR #72（Issue #51）Round 1 の指摘 30 件（観点間の重複はサマリー `review-001.md` の統合をそのまま採用。統合の当否は末尾「統合の見直し」に記載）。

判定内訳: fix 28 / wont-fix 1 / defer 2（W-016 を JSDoc 部分と索引是正部分に分割したため行数は 31）/ うち要確認 4。

## 判定

| Key（ファイル:シンボル/カテゴリ） | 元ID | 判定 | 理由（一行） |
|---|---|---|---|
| `adapters/cloudflare/identityDirectoryDurableObject.ts:send分岐 + queueHandlers.ts:受け渡し/テスト欠落` | application B-001 | fix | `deriveProviderIdempotencyKey` / `materialSource` を参照するテストが 0 件で、ADR-002 の Decision と AC-10 が名指しした「#51 で観測できる唯一の成功経路」が型以外の何にも守られていない |
| `README.md:39,51,79,93-94,107/docs-drift` | worker B-002 | fix（要確認: 範囲） | 本 PR が削除したファイルを原因として名指しした defect 記述が残り、docs が「この PR の修正は存在しない」と主張している（scope の #38 送りは運用手順書であって defect の状態記述ではない） |
| `application/execution/unitOfWork.ts:enqueueEvent/型安全` | domain W-001 / adapter W-004 | fix | `enqueueJob` が `TKind` で拘束される一方 `enqueueEvent` は `type: string` 素通しで、「User Data DO のイベント型 0 件」という全数宣言だけが型の外にある非対称 |
| `queueHandlers.ts / outboxRelay.ts / jobRunner.ts:ログ衛生（cause 素通し）` | domain W-004 / application W-001 | fix | JSDoc が「`event.id` と `type` まで」と断言しながら `cause: error` を丸ごと載せており、保証を持つ主体がコード上に存在しない（#12 の provider 挿入で発現） |
| `adapters/cloudflare/jobRunner.ts,outboxRelay.ts:terminal_reason/衛生規則` | adapter W-005 | fix | 恒久保持列に例外メッセージを丸写しで、`spec/async/index.md` の衛生規則を守る主体が無い（`CodedError.code` 優先 + 長さ上限が最小の是正） |
| `queueHandlers.ts:未知type/配送契約` | application W-002 / adapter W-003 | fix（要確認: 処分の向き） | deploy 順が state → request（ADR-010）なのでスキュー窓は構造的に存在し、そこで発行されたイベントだけが「滞留も DLQ も無く消える」第3の処分経路になっている |
| `apps/web/app/server.cloudflare.ts:queue()/DLQ判定` | application W-003 / worker W-003 | fix（要確認: 手段） | Queue 実名は Pulumi 側が決めるのに判定は接尾辞規約への暗黙依存で、`queue()` の分岐そのものを実行するテストが 1 本も無い |
| `application/di/types.ts:層帰属` | domain W-005 / application W-005 | fix（要確認: 手段） | 層中立の型定義モジュールがアダプター型 `DurableObjectBindings` を初めて import しており、ADR-014 が消した「置き場に説明が要る」状態が別の場所に再発している |
| `application/delivery/tuning.ts:queueMaxRetryPeriodMs/運用値` | adapter W-009 / worker W-004 | fix | AC-17 の不等式の左辺が他のどの宣言値からも導かれない自由変数で、`eventsMaxRetries` と一緒に引き上げても全テストが緑のまま（値は #38 のままでよく、要るのは関係） |
| `resetMailMaterials.ts:41 / queueHandlers.ts:89,91 / outboxRelay.ts:59-79 / payloadDigest.ts:19-45/コメント` | domain W-007 / adapter W-010 | fix | 「指摘に当たらない理由」を書いた弁明調の段落で、CLAUDE.md のコメント既定（自明でない WHY のみ）から外れる。ADR に写しがある論証は ADR 参照へ畳める |
| `domain/identity/passwordResetRequested.ts:payload型/契約の実効性` | domain W-002 | fix | 唯一の実読み手 `readTokenId` がキー名をリテラルで再宣言しており、「payload の形を決める唯一の場所」が型レベルで実効を持っていない |
| `domain/common/event.ts:7/陳腐化した保証` | domain W-003 | fix | 「rehydration 時に storage adapter が検証」が `D1OutboxRepository` 削除で偽になった（コメントを実態へ。検証の復活は不要） |
| `.thread/51/testing.md:133/event.type roster の回帰の番人` | domain W-006 | fix | 全数検証が一度きりの grep で CI に残らず、`jobs.kind` 側（`jobKinds.test.ts`）と非対称。`lint/banList.test.ts` の前例があり追加コストが小さい |
| `application/execution/unitOfWork.ts:型ピン/負のコントロール` | application W-004 | fix | AC-2 の中核（async コールバックを型で拒否）が誰も測っておらず、`@ts-expect-error` で固定する既存の作法が最も重い 1 本にだけ無い |
| `adapters/cloudflare/durableObjectBase.ts:エラー分類` | application W-006 | fix | 未分類の throw と stub 到達不能が同じ `DATABASE_ERROR` に集まり、operator の triage が DB へ誤誘導される（`SystemErrorCode` は spec 側の全数宣言ではなくコード所有なので追加は局所的） |
| `apps/web/app/server.cloudflare.ts:診断経路/入力検証` | application W-007 | fix | CLAUDE.md がいう検証 2 点の 1 点目そのものが未検証で、任意 `userId` に対する存在オラクルとして読める（`doStubs.ts` の `DIRECTORY_LOCATOR` を再利用すれば数行） |
| `application/di/serverCloudflare.ts:MailSender/console 固定` | application W-008 | wont-fix | ADR-004 が「#51 は dev アダプターまで、本番 provider は #12」と決着済み。`MAIL_PROVIDER_API_KEY` 検知 warn は過度に防御的で、#12 への引き継ぎ記帳は Phase 5 の Issue コメントで既に予定されている |
| `adapters/cloudflare/alarmSchedule.ts:11-14/JSDoc の断定` | adapter W-001（前半） | fix | 「各 min が seek に解ける」という保証が `EXPLAIN QUERY PLAN` の実測と食い違う。断定を実態に直すのは本 PR の責任（CLAUDE.md「保証にはテストか型か限界の併記」） |
| `spec/database/index.md:索引定義の是正（部分索引 → seek に解ける形）` | adapter W-001（後半） | defer | 索引定義は `spec/database/index.md` の変更であり本 PR で黙って直せない。#38 の件数上限決定の材料でもあるので Phase 5 で spec 側 Issue として起票する |
| `adapters/cloudflare/identityDirectoryDurableObject.ts:130-146/列挙オラクル` | adapter W-002 | fix | 導出鍵欠落時に「材料が実在する場合だけ」`SystemError` に分岐し、応答種別が宛先の登録有無を区別する。鍵検査を材料解決に依存しない位置（`enterRpc()` 先頭）へ動かすだけ |
| `adapters/cloudflare/__tests__/durableObject.integration.test.ts:496/テスト実効性` | adapter W-006 | fix | 実読して確認: outbox 1 行 + jobs 1 行なので上限を共有する誤実装でも合格し、コメントが主張する判別力を持たない（TC-025 の形骸化） |
| `adapters/d1/migrations/meta/_journal.json/migration` | adapter W-007 | fix | 実物確認: `meta/` に `0000_snapshot.json` しか無く、次の `drizzle-kit generate` が同じ DROP を再出力して以後の生成が誤った前状態から出発する |
| `adapters/cloudflare/rowRunner.ts:275/正確性` | adapter W-008 | fix | 実読して確認: `pruneCompleted` が `cursor.rowsWritten`（索引書き込み込み）を件数として返しており、返す以上いつか件数として読まれる |
| `apps/web/package.json:14/AC-15 `pnpm start`` | worker W-001 | defer | ADR-022 が「原因は TanStack Start の仮想モジュールで #51 以前からの事象、スコープ外の別 Issue として Phase 5 に起票」と決着済み。起票自体が Phase 5 の作業で、コード修正は無い |
| `apps/web/app/worker/cloudflare/__tests__/wranglerConfig.test.ts:60/テスト実効性` | worker W-002 | fix | 実読して確認: `toContain('"UserDataDurableObject"')` は `new_classes` 化でもコメント残存でも緑。SQLite backed を落とす事故を静的に守る唯一の層がここ |
| `apps/web/wrangler.{staging,production}.toml.tpl:34/diagnostics` | worker W-005 | fix | 未認証の診断経路の公開判定が `[vars]` 1 本に載っているのに、レンダリング結果への紛れ込みを守るのがコメントだけ（3 行のテストで塞げる） |
| `apps/web/.dev.vars.example:12-40/secrets` | worker W-006 | fix | 実測で state Worker にもローカル `.dev.vars` が丸ごと渡ることが確認済みで、帰属表が主張する分界の限界（成立するのは `wrangler secret put --config` 以降）が 1 文も書かれていない |
| `apps/web/package.json:7,8,17/build-wiring` | worker W-007 | fix | `--include-runtime=false` が wrangler 4.114.0 に実在することを確認済みで、552 KB の ambient 定義の二重載せを 3 スクリプトの 1 フラグで解消できる（ADR-023 の `Cloudflare.Env` マージは `--include-env` 側の出力なので不変） |
| `vitest.config.do.ts:37-49/drift` | worker W-008 | fix | `maxRetries` が `DELIVERY_TUNING_DEFAULTS` からも config からも導かれない直値で、コメント自身が mirror を主張しているのに壊れても落ちない |
| `docs/backend_implementation_example.md/docs-drift` | worker W-009 | fix | CLAUDE.md が読者を送る先が削除済み API（`collectEvents` / `outboxRepository` / `pruneOutbox` / `idempotencyStore`）を教え続けており、`runtime_cloudflare.md` と違って告知バナーも無い |
| `apps/web/app/worker/cloudflare/__tests__/queueHandlers.integration.test.ts:181/テスト実効性` | worker W-010 | fix | 実読して確認: `handleDlqBatch.toString()` の `fetch(` 検査のみで、注入された sink・別モジュール経由・Logger 差し替えのいずれもすり抜ける。担保しているように読めるテスト名だけが残っている |

### スコープ照合の結果（`plan.md`「含まれないもの」との突き合わせ）

- #12 / #10 / #64 依存を理由に wont-fix にすべき指摘は **W-015 のみ**。B-001 は #12 依存ではない（ADR-002 が「seam にテスト用材料源を注入して契約レベルまで #51 で検証する」と明記しており、#12 に残るのは実テーブル基盤だけ）。
- #38 送りの範囲は「運用値の実値確定・DLQ 到達制御・監視・運用手順書（`runtime_cloudflare.md` / README 同期）」。W-007 が求めるのは実値ではなく**関係**なのでスコープ内、B-002 が求めるのは運用手順書ではなく**本 PR が偽にした defect 記述の訂正**なのでスコープ内と判定した。

## 要確認（メインの裁定を仰ぐ）

- **未知 `event.type` の処分（W-004）** — (a) `message.retry()` に倒して DLQ へ落とす: 失敗経路が「滞留するか DLQ に残る」で統一され、spec の改訂が要らない。(b) ack を維持して `spec/async/index.md` の責務分界表に第3の処分経路として1行足す: spec 改訂が本 PR のスコープに入る（`spec/` は #50 で確定した正本）。**推奨: (a) retry()。** CLAUDE.md「publish の先は queue の retry と DLQ が完了を所有する」と整合し、spec を触らずに済む。
- **DLQ 判定の是正手段（W-005）** — (a) 判定は接尾辞のまま、`wranglerConfig.test.ts` に「`dead_letter_queue` が `-dlq` で終わる」「DLQ consumer の `queue` が同値」を足し、あわせて `queue()` を 1 本のテストで駆動する。(b) `[vars]` に Queue 名を宣言して一致比較に変える: 5 つの toml/tpl と Pulumi レンダリングまで波及する。**推奨: (a)。** 穴の原因（config とコードの分離）は静的突き合わせで塞げ、宣言化は運用値の帰属を持つ #38 に馴染む。
- **`QueueContainer` の層帰属の是正手段（W-006）** — (a) `QueueContainer` を composition root（`di/serverCloudflare.ts`）へ移し `di/types.ts` を層中立に戻す。(b) application 側に細いポート（送信材料 gateway）を 1 本置きアダプターに実装を置く: 抽象が 1 段増え、#12 が本番 provider を挿すときに再設計が要る可能性がある。**推奨: (a)。** ポート化は消費者（#12 / #64）が揃ってから判断する方が材料が多い。
- **README の書き替え範囲（B-002 / W-021 との関係）** — (a) L79 / L107（+ L93-94）の defect 記述だけを直す。(b) あわせて L39 / L51 の消えた 4 Worker 構成の記述も 2 Worker へ直す。いずれの場合も `pnpm start` 未達の追跡 Issue は Phase 5 起票なので、本 PR では**番号を書かずに原因（TanStack Start の仮想モジュール）だけを書き、番号は Phase 5 で追記**する形になる。**推奨: (b) + 番号は Phase 5 で追記。** L39 / L51 の修正コストは数行で、消えた構成の記述が残る方が高くつく。

## 実行計画

依存: 単位8 は単位4 の後（`QueueContainer` の移動で `queueHandlers.ts` の import 行に触れるため）。単位7 → 単位5 は緩い依存（`retryDelayMs` を宣言値として足す場合、名前が決まってから config 側の突き合わせを書く）。それ以外の 7 単位は並列で走らせてよい。

### 単位1: イベント契約の型付けと回帰の番人
- 指摘: domain W-001 / adapter W-004、domain W-002（テスト側）、domain W-003、domain W-006、application W-004
- ファイル: `packages/core/src/application/execution/unitOfWork.ts`, `packages/core/src/adapters/cloudflare/unitOfWork.ts`, `packages/core/src/domain/common/event.ts`, `packages/core/src/adapters/cloudflare/__tests__/unitOfWork.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`, 新規 `packages/core/src/domain/identity/__tests__/eventTypeRoster.test.ts`
- 要点: `CommonUnitOfWorkContext<TKind, TEventType extends string = never>` を足し、User Data は `never` / Identity Directory は `typeof PASSWORD_RESET_REQUESTED` に拘束する（テスト側の draft も型注釈が付く形になる）。`event.ts` の陳腐化した保証文を実態へ直し、`@ts-expect-error` の async コールバック負のコントロールを 1 行、`event.type` 全数の走査テストを 1 本足す。

### 単位2: DO 内部ランナーの衛生と精度
- 指摘: adapter W-005、application W-001（relay / jobRunner 部分）、application W-006、adapter W-001（JSDoc 部分）、adapter W-008、adapter W-010（outboxRelay / payloadDigest 部分）
- ファイル: `packages/core/src/adapters/cloudflare/jobRunner.ts`, `outboxRelay.ts`, `rowRunner.ts`, `durableObjectBase.ts`, `alarmSchedule.ts`, `payloadDigest.ts`, `__tests__/jobRunner.integration.test.ts`, `__tests__/outboxRelay.integration.test.ts`
- 要点: `terminal_reason` とログを「`CodedError.code` 優先 + 長さ上限」の決まった形の射影に落とし、素通しを止める。未分類 throw を `DATABASE_ERROR` から専用コードへ分ける（stub 到達不能側とも分ける）。`alarmSchedule.ts` の JSDoc から「seek に解ける」の断定を外して実測に合わせ、`pruneCompleted` の `rowsWritten` 返却を落とすか限界を明記する。弁明調の段落は ADR 参照へ畳む。

### 単位3: Identity Directory DO と送信材料 RPC
- 指摘: application B-001（DO 側）、adapter W-002、adapter W-006、domain W-002（`readTokenId` 部分）、domain W-007（`resetMailMaterials.ts` 部分）
- ファイル: `packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts`, `resetMailMaterials.ts`, `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts`, `__tests__/helpers.ts`
- 要点: 導出鍵の検査を `enterRpc()` 先頭へ移して列挙オラクルを消し、`readTokenId` をドメインの payload 型に結ぶ。`materialSource` にテスト材料源を注入して `send` 応答 3 項目とキーの決定性（同一 `event.id` で同値 / 別 `event.id` で相異）を測るケースを足す。TC-025 は `jobsMaxJobsPerPass` を絞って jobs を上限超過させ、outbox 行が独立に `published` になることを見る形に書き替える（逆向きも）。

### 単位4: request Worker の queue 経路
- 指摘: application B-001（consumer 側）、domain W-004 / application W-001（consumer 部分）、application W-002 / adapter W-003、application W-003 / worker W-003（コード側）、application W-007、worker W-010、adapter W-010（`queueHandlers.ts` 部分）
- ファイル: `apps/web/app/worker/cloudflare/queueHandlers.ts`, `apps/web/app/server.cloudflare.ts`, `apps/web/app/worker/cloudflare/__tests__/queueHandlers.integration.test.ts`
- 要点: consumer のエラーログから `cause` 素通しを外し、未知 type の処分を裁定に従って変更する（推奨は `retry()`）。診断経路の `locator` を `DIRECTORY_LOCATOR` で検証して外れは 400。`queue()` の分岐を実際に駆動するテストを 1 本置き、「外部転送しない」テストは `QueueContainer` の口の全数固定へ寄せるか、限界をテスト名とコメントに正直に書く。

### 単位5: config と静的突き合わせ
- 指摘: worker W-002、worker W-005、worker W-006、worker W-007、worker W-008、application W-003 / worker W-003（config 側の突き合わせ）
- ファイル: `apps/web/app/worker/cloudflare/__tests__/wranglerConfig.test.ts`, `apps/web/wrangler.state*.toml{,.tpl}`, `apps/web/wrangler{,.staging,.production}.toml{,.tpl}`, `apps/web/package.json`, `vitest.config.do.ts`, `apps/web/.dev.vars.example`
- 要点: `new_sqlite_classes` の配列中身を集合比較し（`[[migrations]]` の `tag` 存在も）、`DIAGNOSTICS_ENABLED` が両ステージ `.tpl` に 1 件も無いことと DLQ 名の対応を突き合わせる。`wrangler types` の 2 本目に `--include-runtime=false` を足す（3 スクリプト）。`vitest.config.do.ts` の `maxRetries` を `DELIVERY_TUNING_DEFAULTS` から埋める。`.dev.vars.example` の帰属表に「ローカルでは両 Worker に丸ごと配られる」限界を 1 文。

### 単位6: docs 同期
- 指摘: worker B-001、worker W-009
- ファイル: `README.md`, `docs/backend_implementation_example.md`, `docs/runtime_cloudflare.md`
- 要点: README の「`pnpm preview` は boot しない」を実測（トップページ応答 + 診断経路の DO 往復）に合わせて書き替え、`pnpm start` 未達は別原因として分けて書く（Issue 番号は Phase 5 で追記）。裁定に従い L39 / L51 の 4 Worker 記述も 2 Worker へ。`backend_implementation_example.md` に `runtime_cloudflare.md` と同形の陳腐化バナーを足し、後者のバナー文言は「記載のコマンドは現存しない」へ強める。

### 単位7: 配送運用値の係留
- 指摘: adapter W-009 / worker W-004
- ファイル: `packages/core/src/application/delivery/tuning.ts`, `packages/core/src/application/delivery/__tests__/tuning.test.ts`
- 要点: `retryDelayMs` を宣言値として置き、`queueMaxRetryPeriodMs >= f(eventsMaxRetries, retryDelayMs)` を 3 本目のバリデーションとして足す（実値は #38 のまま。導出に倒す場合も同じ）。導けない部分が残るなら `dlqRetentionMs` と同じ「宣言値であり実設定との一致は保証しない」但し書きを JSDoc に 1 文。

### 単位8: DI の層帰属（単位4 の後）
- 指摘: domain W-005 / application W-005
- ファイル: `packages/core/src/application/di/types.ts`, `packages/core/src/application/di/serverCloudflare.ts`, `packages/core/src/application/di/__tests__/queueContainer.test.ts`（+ `queueHandlers.ts` の import 行のみ）
- 要点: 裁定が (a) なら `QueueContainer` を `di/serverCloudflare.ts` へ移して `di/types.ts` を層中立に戻す。`RpcEnvelope` は据え置きだが「値エンベロープは CLAUDE.md の横断規約なので application に置く」を JSDoc に 1 文足して ADR-014 との線引きを読めるようにする。

### 単位9: D1 migration 生成物
- 指摘: adapter W-007
- ファイル: `packages/core/src/adapters/d1/migrations/0001_drop_d1_outbox.sql`, `packages/core/src/adapters/d1/migrations/meta/_journal.json`, 新規 `meta/0001_snapshot.json`
- 要点: `drizzle-kit generate` で正規に生成し直して `meta/0001_snapshot.json` を含める（SQL 本文は現行に合わせる）。手書き journal の限界を残さない。

## 統合の見直し（サマリーの重複統合について）

- サマリーの統合は概ね妥当。ただし 2 点だけ実行時に分割が要る:
  - **W-002（ログ衛生）** は `queueHandlers.ts`（単位4）と `outboxRelay.ts` / `jobRunner.ts`（単位2）にまたがるので、1 指摘を 2 単位で分担する。射影の形は単位2 の決定に合わせる。
  - **W-005（DLQ 判定）** はコード側（単位4）と config 突き合わせ側（単位5）に分かれる。
- **W-003（`terminal_reason`）と W-002（ログ）** は原因が同じ「例外の素通し」なので、単位2 では 1 つの射影ヘルパーで両方を直すのが自然。
- **W-009（payload 型の実効性）** はテスト側の型注釈が W-001 の型変更で自動的に満たされるため、残るのは `readTokenId`（単位3）のみ。

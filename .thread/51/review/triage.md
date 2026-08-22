# PR #72 指摘台帳 — Issue #51

判定: `fix` / `fix-editorial` / `wont-fix` / `defer`。照合キーは Key（ファイル＋シンボル＋問題カテゴリ）。

## Round 1

判定の詳細と実行計画は `triage-plan.md` を正とする。ここには判定の結論だけを記録する。

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `adapters/cloudflare/identityDirectoryDurableObject.ts:send分岐/テスト` | R1 | fix | ADR-002 が #51 側で契約検証まで求めており、`send` 応答3項目・鍵の決定性・受け渡しが1件も検証されていない | 0 |
| `README.md:79,107/docs-drift` | R1 | fix | 本 PR が削除したファイルを名指ししたまま。L39 / L51 の 4 Worker 記述も同じ原因 | 0 |
| `application/execution/unitOfWork.ts:enqueueEvent/型安全` | R1 | fix | 「User Data DO のイベント型0件」が型で守られておらず `enqueueJob` と非対称 | 0 |
| `apps/web/app/worker/cloudflare/queueHandlers.ts:ログ衛生` | R1 | fix | `cause: error` の素通しが許可リスト宣言と食い違う | 0 |
| `adapters/cloudflare/jobRunner.ts:terminal_reason/衛生規則` | R1 | fix | 恒久保持列に例外メッセージを丸写ししており PII・秘密が載りうる | 0 |
| `apps/web/app/worker/cloudflare/queueHandlers.ts:未知type/配送契約` | R1 | fix | ack による恒久的な取りこぼしが operator 導線に残らない。**裁定: `retry()` に倒して DLQ へ落とす** | 0 |
| `apps/web/app/server.cloudflare.ts:DLQ判定` | R1 | fix | 接尾辞判定が無検証・無テスト。**裁定: 判定は維持し config 突き合わせ + `queue()` 駆動テストで固定** | 0 |
| `application/di/types.ts:層帰属` | R1 | fix | application の汎用型がアダプター型を参照。**裁定: `di/serverCloudflare.ts` へ移す**（ポート化は消費者が揃う #12 / #64 で） | 0 |
| `application/delivery/tuning.ts:queueMaxRetryPeriodMs/運用値` | R1 | fix | AC-17 の不等式の左辺が自由変数のまま | 0 |
| `コメント/弁明調の記述` | R1 | fix | 指摘への反論調の記述は残す必要がない | 0 |
| `domain/identity/passwordResetRequested.ts:payload型/契約の実効性` | R1 | fix | 読み手0件で唯一の実読み手がキー名を再宣言している | 0 |
| `domain/common/event.ts:7/陳腐化した保証` | R1 | fix | D1 outbox 削除で記述が偽になった | 0 |
| `testing.md:133/回帰の番人` | R1 | fix | `event.type` roster の全数検証が一度きりの grep で `jobs.kind` 側と非対称 | 0 |
| `application/execution/unitOfWork.ts:型ピン/負のコントロール` | R1 | fix | AC-2 の中核（async コールバック拒否）に負のコントロールが無い | 0 |
| `adapters/cloudflare/durableObjectBase.ts:エラー分類` | R1 | fix | 未分類の throw が一律 `DATABASE_ERROR` | 0 |
| `apps/web/app/server.cloudflare.ts:診断経路/入力検証` | R1 | fix | `locator` が境界で未検証（存在オラクル） | 0 |
| `adapters/cloudflare/alarmSchedule.ts:JSDocの断定` | R1 | fix | 索引で seek に解ける旨の断定が EXPLAIN の実測と一致しない | 0 |
| `spec/database/index.md:索引定義の是正` | R1 | defer | 索引定義の変更は spec 改訂であり本 PR で黙って直せない。#38 の件数上限決定の材料でもある → Phase 5 で起票 | 0 |
| `adapters/cloudflare/identityDirectoryDurableObject.ts:130-146/列挙オラクル` | R1 | fix | 応答種別が宛先の登録有無を区別する | 0 |
| `adapters/cloudflare/__tests__/durableObject.integration.test.ts:496/テスト実効性` | R1 | fix | TC-025 が上限を共有する誤実装でも合格する（方針フェーズが本文を読んで成立を確認） | 0 |
| `adapters/d1/migrations/meta/_journal.json/migration` | R1 | fix | `0001_snapshot.json` 不在で次回 generate が同じ DROP を再出力する | 0 |
| `adapters/cloudflare/rowRunner.ts:275/正確性` | R1 | fix | `cursor.rowsWritten` を一致行数として返している（索引書き込みを含む） | 0 |
| `apps/web/package.json:14/AC-15 pnpm start` | R1 | defer | ADR-022 が「原因は TanStack Start の仮想モジュール・#51 以前からの事象」と決着済み。コード修正は無く起票が作業 → Phase 5 | 0 |
| `apps/web/app/worker/cloudflare/__tests__/wranglerConfig.test.ts:60/テスト実効性` | R1 | fix | `new_sqlite_classes` を固定しておらず `new_classes` 化が緑のまま通る | 0 |
| `apps/web/wrangler.{staging,production}.toml.tpl:34/diagnostics` | R1 | fix | `DIAGNOSTICS_ENABLED` の不在をコメントだけが守っている | 0 |
| `apps/web/.dev.vars.example:12-40/secrets` | R1 | fix | ローカルで `.dev.vars` が両 Worker に配られる点が帰属表に未記載 | 0 |
| `apps/web/package.json:7,8,17/build-wiring` | R1 | fix | state 側の型生成が runtime types ごと二重生成（`--include-runtime=false` が使える） | 0 |
| `vitest.config.do.ts:37-49/drift` | R1 | fix | `queueConsumers` が手写しで突き合わせ対象外 | 0 |
| `docs/backend_implementation_example.md/docs-drift` | R1 | fix | 削除済み API を教え続けている | 0 |
| `apps/web/app/worker/cloudflare/__tests__/queueHandlers.integration.test.ts:181/テスト実効性` | R1 | fix | 「DLQ を外部転送しない」テストが `toString()` 検査のみで実質空 | 0 |
| `application/di/serverCloudflare.ts:MailSender/console固定` | R1 | wont-fix | ADR-004 が「#51 は dev アダプターまで、本番 provider は #12」と決着済み。API キー検知 warn は過度に防御的 | 0 |

### 要確認の裁定（メイン）

1. **未知 `event.type` の処分** → `message.retry()` に倒して DLQ へ落とす。ack による黙殺は at-least-once と operator 可観測性の両方に反し、spec を触らずに失敗経路を統一できる
2. **DLQ 判定の是正手段** → 接尾辞判定は維持し、`wranglerConfig.test.ts` の突き合わせと `queue()` 駆動テストで固定する。`[vars]` 宣言化は #38
3. **`QueueContainer` の層帰属** → `application/di/serverCloudflare.ts`（既にプラットフォーム固有の DI ファイル）へ移す。ポート化は消費者が揃う #12 / #64 で判断する
4. **README の書き替え範囲** → L79 / L107 に加え L39 / L51 の 4 Worker 記述も直す。`pnpm start` の追跡 Issue 番号は Phase 5 で追記する

### ラウンドブロック

R1: 新規 31 / fix 28 / fix-editorial 0 / wont-fix 1 / defer 2 / 継承 0（方針フェーズ: 実施）
fix内訳: domain 5 / application 6 / adapter 10 / worker-infra 7

## Round 2

判定の詳細と実行計画は `triage-plan-002.md` を正とする。

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `docs/test.md:46,50,61/docs-drift` | R2 | fix | vitest プロジェクト分割に追随せず、存在しない `include` / `setupFiles` を指している | 0 |
| `adapters/cloudflare/rowRunner.ts:claimRows ほか/rowsWritten を0行判定に使用` | R2 | fix | `spec/database/index.md` L28 が課金カウンタを名指しで禁じている。**R1 の `rowRunner.ts:275/正確性` とは別の側面**（R1 は件数として返すこと、R2 は0行判定の唯一の材料にしていること） | 0 |
| `adapters/cloudflare/rowRunner.ts:finalizeRow ほか/CAS の読み戻し` | R2 | fix | L470 の CAS 規約を担保する主体が実装に無い。**今日は CAS 敗北を見逃さない**（単一 DO の Alarm は再入されない）が、保証がコードに無い | 0 |
| `application/execution/unitOfWork.ts:enqueueEvent/payload型拘束` | R2 | fix | payload が `Record<string, unknown>` のままで DOM-identity-046（PII を載せない）を守る型もテストも0件 | 0 |
| `domain/identity/ports/mailSender.ts:sendPasswordResetMail/spec逸脱` | R2 | fix | **裁定: spec / ADR-004 どおり `to: Email` に戻し、consumer で `Email.create(materials.to)` を通す**（RPC 応答は primitive で届くので、値オブジェクト構築は CLAUDE.md が定める2つ目の検証点そのもの） | 0 |
| `apps/web/app/worker/cloudflare/queueHandlers.ts:routingKey検証` | R2 | fix | consumer が routing key を無検証で直結し、`allowInitialize: true` のため不正 locator で bucket が新規生成されうる | 0 |
| `adapters/cloudflare/schema/plan.ts:MigrationJobSeed/kind roster` | R2 | fix | ゲートの job 投入だけ DO クラス別 kind roster に束縛されず、テストが全数表外の組み合わせを固定 | 0 |
| `adapters/cloudflare/rpcErrors.ts:rebuildRpcError/フォールバック` | R2 | fix | 未知 kind / 未知 code が `DatabaseError` に落ち、同 PR が追加した `UnclassifiedError` の理由に反する | 0 |
| `application/delivery/tuning.ts:dlqRetentionMs/運用値` | R2 | fix | 帯域外設定なしでは制約2本が両方破れることが未記載 | 0 |
| `adapters/cloudflare/durableObjectBase.ts:listQuarantinedEvents/jsdoc-accuracy` | R2 | fix | JSDoc が実クエリの `ORDER BY` と一致しない | 0 |
| `adapters/cloudflare/identityDirectoryDurableObject.ts:readTokenId/robustness` | R2 | fix | payload の `JSON.parse` 失敗が `nothing-to-send` ではなく `SystemError` になり DLQ へ落ちる | 0 |
| `adapters/cloudflare/doStubs.ts:userDataStub ほか/dead-surface` | R2 | fix | 本番の読み手が0の公開面が2つ | 0 |
| `adapters/cloudflare/durableObjectBase.ts:migrationPlan/test-driven-production-code` | R2 | fix | JSDoc の理由がテストの実態と一致しない | 0 |
| `adapters/cloudflare/__tests__/unitOfWork.integration.test.ts:User Data の enqueueEvent/保証の未固定` | R2 | fix | 「空配列だけが通る」型の保証が壊れても赤くならない | 0 |
| `apps/web/wrangler.{staging,production}.toml.tpl:17-19/deploy手順の但し書き` | R2 | fix | `.tpl` に「完走する手順」として新設した文言は #51 が作った状態なので直す（バンドル失敗そのものは下行の defer） | 0 |
| `README.md:55,81,126/docs-drift` | R2 | fix | 「コマンドは存在しない」と宣言した参照先を無条件の配備手順として3箇所で指している | 0 |
| `vitest.config.do.ts:5-8 / testWorker.ts:15/comment-drift` | R2 | fix | コメントが test entry を誤説明、名残の `TestQueueContainer` が参照0件 | 0 |
| `adapters/cloudflare/payloadDigest.ts:canonicalPayloadDigest/schema-intent` | R2 | wont-fix | ADR-013 が「`operations` に正規形が行の生存期間ずっと残る」を Consequences で逐語的に受け、同期ハッシュも選択肢 (2) として却下済み。覆すべき新事実が無い | 0 |
| `apps/web/package.json:14/AC-15 wrangler をソース entry に直接走らせる形` | R1 | defer | **判定継承**。ADR-022 の決着（TanStack Start の仮想モジュール・#51 以前からの事象）が dry-run の実測どおり deploy 側にも及ぶ。Phase 5 で起票し射程を dev / deploy 双方へ広げる | 1 |

### 検証で確定した事実（Round 2）

- **CAS の読み戻し**: 現状は CAS 敗北を**見逃さない**（単一 DO の Alarm は再入されず `rowsWritten` の「0 ⟺ 一致行なし」も今日は成立する）。是正は保証をコードに置くための措置。正しい手段は `sql.exec("UPDATE … RETURNING 1", …).toArray().length`（`@cloudflare/workers-types@4.20260702.1` の型定義で裏取り済み）
- **deploy のバンドル失敗**: `wrangler deploy --config wrangler.toml --dry-run` で再現（`#tanstack-router-entry` / `#tanstack-start-entry` / `tanstack-start-manifest:v` の3件が `Could not resolve`。state 側は成功）。`pnpm start` と**同じ根**

### ラウンドブロック

R2: 新規 18 / fix 17 / fix-editorial 0 / wont-fix 1 / defer 1 / 継承 1（方針フェーズ: 実施）
fix内訳: domain 3 / application 4 / adapter 6 / worker-infra 4

## Round 3

判定の詳細と実行計画は `triage-plan-003.md` を正とする。

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `adapters/cloudflare/outboxRelay.ts:runRelayPass/相3` | R3 | fix | **配送が落ちる実害**。相2と相3が同じ `try` にあり、publish 成功後の finalize 失敗が publish 失敗として `attempt` を進め、上限で `quarantined` になる。`spec/database/index.md` L535 は「at-least-once の根拠は相2と相3のあいだ」、`spec/async/index.md` L167 は `quarantined` を「publish **できない**」場合に限っている。`jobRunner.ts` も同型 | 0 |
| `apps/web/app/worker/cloudflare/queueHandlers.ts:handleDlqBatch/catch-boundary` | R3 | fix | DLQ ハンドラに catch 境界が無く throw が `queue()` から抜ける。**裁定: 失敗時は `ack` + 読めた範囲のベストエフォートのログ**（`max_retries=1` で先の DLQ も無いため retry は耐久性の錯覚にしかならない） | 0 |
| `adapters/cloudflare/stores/operationsStore.ts:writeUpdatedOperation` | R3 | fix | `terminalReason` を省いた `updateOperation` が既存値を無条件で NULL に潰す（`targetLocators` は保持しており非対称） | 0 |
| `apps/web/app/worker/cloudflare/queueHandlers.ts:handleEventsBatch/catch-boundary` | R3 | fix | 分割代入と `createQueueContainer(env)` が catch 境界の外にある | 0 |
| `adapters/cloudflare/durableObjectBase.ts:serializeRpcError/hygiene` | R3 | fix | `failureLabel` が拒否している `error.message` を RPC エンベロープ側では丸ごと載せている | 0 |
| `apps/web/package.json:7-8/型生成の衝突` | R3 | fix | `skipLibCheck: true` だけが TS2717 / TS2300 を隠している。**裁定: tsconfig の `exclude` で衝突を成立させない形にし、ADR-023 の記述を実態へ是正する。生成コマンド2本は AC-15 の要求なので残す** | 0 |
| `apps/web/app/worker/cloudflare/queueHandlers.ts:153/ログ衛生` | R3 | fix | DLQ ハンドラの `attempts` が spec の許可リストをコードコメントだけの例外で上書きしている | 0 |
| `apps/web/wrangler.*.toml.tpl:20/設定整合` | R3 | fix | `--message-retention-period-secs 600` と `dlqRetentionMs` を繋ぐテストが無く、他の宣言値／実設定ペアと形が揃っていない | 0 |
| `domain/common/event.ts:EventId/テスト・正規化` | R3 | fix | 非空不変条件のテストが0件で、`trim()` した値で判定して raw を返すため `UserId` と正規化が非対称 | 0 |
| `docs/backend_implementation_example.md/docs-drift` | R1 | fix | **判定継承**。R1 はバナー追加で決着したが、本文が退役 API を教え続けている点は残っている。バナーでは足りないという主張を新事実として採り、本文を直す | 1 |
| `apps/web/wrangler.{staging,production}.toml.tpl:29/未確定の #NN` | R3 | wont-fix | R2 で「番号は Phase 5 で追記」と決着済み。`#NN` は置換の合図として意図的なプレースホルダで、表現を変えると手掛かりが消える（Phase 5 で実番号へ置換する） | 0 |
| `CLAUDE.md:117/docs` | R3 | wont-fix | 本スキルでは `CLAUDE.md` を書き換えない。指摘の中身は妥当なので **Phase 7 で提案としてユーザーに上げる** | 0 |

### 要確認の裁定（メイン）

1. **DLQ ハンドラの失敗時の処分** → **`ack` + ベストエフォートのログ**。DLQ は終端のシンクで、ハンドラの契約は「記録して止まる」。`max_retries=1` かつ先の DLQ が無い以上 retry は結果を変えず、耐久性の錯覚を作るだけ。ログ自体が失敗しても catch して `ack` する（throw を `queue()` から出さないことが最優先）
2. **型生成の衝突の閉じ方** → **tsconfig の `exclude` で衝突を成立させない形にし、ADR-023 の「マージは型エラーにならない」という記述を実態（`skipLibCheck` が隠しているだけ）へ是正する**。生成コマンド2本は AC-15 が明文で要求しているので残す

### 検証で確定した事実（Round 3）

- **relay の相分離**: 主張は**成立する**。正しい形は相2と相3を別 `try` に分け、相3 の失敗では `attempt` を進めず行を `publishing`（jobs なら `running`）のまま残して lease 満了の再 claim に委ね、ログだけ記帳失敗の別ラベルで残すこと
- **型生成の衝突**: `apps/web/tsconfig.json` は `skipLibCheck: true` かつ `include: ["**/*"]` で、生成物2本が同一プログラムに入り `TS2717` / `TS2300` が隠れている。`StateEnv` は参照0件

### ラウンドブロック

R3: 新規 11 / fix 10 / fix-editorial 0 / wont-fix 2 / defer 0 / 継承 1（方針フェーズ: 実施）
fix内訳: domain 2 / application 3 / adapter 2 / worker-infra 3

## Round 4

判定の詳細と実行計画は `triage-plan-004.md` を正とする。

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `apps/web/app/server.cloudflare.ts:queue()/DLQ の retryAll` | R4 | fix | **R3 修正のリグレッション**。batch 全体 catch が DLQ にも `retryAll()` を呼び、R3 の裁定（DLQ は `ack`）を entry 側が破っている | 0 |
| `apps/web/tsconfig.json:exclude/型生成` | R4 | fix | **R3 修正のリグレッション**。`exclude` で state 側の生成物がどの program からも到達不能になり型検査が0になった | 0 |
| `apps/web/app/server.cloudflare.ts:138/cross-layer catch` | R4 | fix | 最外 catch のログが `retryAll()` の前に無防備で、ログが投げると rejection が `queue()` を抜ける | 0 |
| `adapters/cloudflare/durableObjectBase.ts:363/worker→root catch` | R4 | fix | fail-closed 経路の `setAlarm` だけ catch 外で「This never throws.」に担保が無い | 0 |
| `コメント/スコープ弁明の JSDoc` | R4 | fix | 「なぜ #51 でそうしなかったか」を述べる記述が本番モジュールに残っている | 0 |
| `adapters/cloudflare/jobRunner.ts + rowRunner.ts:releaseForNextWakeUp/チャンク上限` | R4 | fix | `spec/database/index.md` L481 の「同じトランザクション」を字面で満たしていない。**裁定: `yield` に同期 `commit` クロージャを足す**（ハンドラ0件の今が最小コスト。JSDoc の限界化は spec 差を docs に記録することになり CLAUDE.md に反する） | 0 |
| `adapters/cloudflare/durableObjectBase.ts:runUnitOfWork/migration ゲート` | R4 | fix | 書き込みの唯一の口がゲートを通らない穴が残る。**裁定: シーム先頭で `enterRpc()` を呼ぶ**（ゲートは冪等。読み取り専用エントリがあるのでエントリ側の呼び出しは残す） | 0 |
| `docs/runtime_cloudflare.md/旧 D1 本文とバナー` | R4 | fix | 旧 D1 本文が残ったままバナーが差分の経緯を列挙している（CLAUDE.md「経緯は docs に書かない」）。**裁定: 本文のスタブ化は #51 の後始末、新しい運用手順の執筆は #38** | 0 |
| `domain/identity/__tests__/eventTypeRoster.test.ts:74/テスト実効性` | R4 | fix | 常設ゲートが `identity.` 接頭辞の型しか見ておらず、その限界が限界節に無い | 0 |
| `domain/common/event.ts:11-15/限界記述の不正確さ` | R4 | fix | 「送信材料 RPC のガード」を「DO 自身の表から読み戻した id」に数えているが、その id は Queue を往復して戻る値。**裁定: 限界節を2文に割る**（`EventId.create()` 経由は応答契約に触るので不可） | 0 |
| `README.md:55,81,126/docs-drift` | R2 | wont-fix | **判定継承**。R2 の裁定で「参照先ごとに局所の但し書きを添える」と決めた産物。1箇所へ集約すると「無条件の配備手順として指している」という R2 指摘が再発する | 1 |

### 要確認の裁定（メイン）— いずれも方針フェーズの推奨を採用

1. **state 側の型検査** → `exclude` は維持したまま、生成物＋型表明だけを含む state 専用 program（`tsconfig.state.json`）を足して `typecheck` を2本走らせる。表明は config 由来の項目に限り、生成コマンド2本（AC-15）はそのまま
2. **チャンク上限の解放** → `yield` に同期 `commit` クロージャを足して同一トランザクションにする
3. **ゲートの責務** → `runUnitOfWork` 先頭で `enterRpc()` を呼び、RPC エントリ側の呼び出しも残す
4. **`EventId` の限界記述** → 限界節を2文に割る
5. **運用ドキュメントの線引き** → 本文のスタブ化は #51、新しい運用手順の執筆は #38、README は集約しない

### リグレッションを再発させない形（メイン確認済み）

- **DLQ の `retryAll`**: fallback を `queueHandlers.ts` のテスト可能な関数へ移し、`DLQ_QUEUE_SUFFIX` 判定で DLQ = `ackAll()` / events = `retryAll()` に分岐。ログは自前 `try/catch` で包んで disposition の後段へ。決定的 throw を2 batch で駆動するテストを2本置く（R3 の裁定と R1 の「接尾辞判定は1箇所」を同時に満たす）
- **state 側の型**: `exclude` は維持（衝突は成立させない）まま、state 専用 program を `typecheck` に載せる

### ラウンドブロック

R4: 新規 10 / fix 9 / fix-editorial 0 / wont-fix 1 / defer 0 / 継承 2（方針フェーズ: 実施）
fix内訳: domain 2 / application 3 / adapter 2 / worker-infra 2

## Round 5

新規指摘が2件・別ファイル・別原因・すべて fix なので、方針フェーズは省略してメインが直接仕分けた（`_shared/references/review-loop.md` の省略条件）。

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `apps/web/app/worker/cloudflare/queueHandlers.ts:runQueueBatch/observability` | R5 | fix | R4 の fallback は cause は記録するが、破棄されるメッセージの `event.id` / `type` を1件も残さない。DLQ は終端のシンクなので、ここが記録の最後の機会 | 0 |
| `application/delivery/tuning.ts:JSDoc/wrangler の版` | R5 | fix | 検証根拠の版がリポジトリの実際の版と違う（主張自体は両版で成立） | 0 |

### ラウンドブロック

R5: 新規 2 / fix 2 / fix-editorial 0 / wont-fix 0 / defer 0 / 継承 0（方針フェーズ: 省略 — 新規2件・独立・すべて fix）
fix内訳: domain 0→休止 / application 0→休止 / adapter 0→休止 / worker-infra 2

## Round 6（Worker / Infra の1観点のみ）

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `docs/test.md:36/docs整合` | R6 | fix-editorial | `FakeLogger` の説明が削除済みの `eventRelayWorker` を指し続けている。差分はドキュメント行に閉じる | 0 |
| `README.md:41/docs整合` | R6 | fix-editorial | `scripts/` の注記が1ステージ2本をレンダリングする実装と合っていない。差分はドキュメント行に閉じる | 0 |

### ラウンドブロック

R6: 新規 2 / fix 0 / fix-editorial 2 / wont-fix 0 / defer 0 / 継承 0（方針フェーズ: 省略 — 新規2件・独立・いずれも fix-editorial）
fix内訳: domain 0→休止 / application 0→休止 / adapter 0→休止 / worker-infra 0
**アクティブな観点で fix ゼロ。休止中の3観点があるため、Round 7 で General Review 1体の確認ラウンドを行う。**

## Round 7（General Review 1体の確認ラウンド）

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `adapters/cloudflare/__tests__/*.integration.test.ts:テスト命名/追跡性` | R7 | fix | `steps.md` ステップ13 が「28ケースを台帳 ID つきで実装」と定め、identity 系テストが `(TC-xxx-NNN)` 規約に従っているのに DO 系は1件も無い。AC-21 の充足を機械的に検証できない | 0 |

**受け入れ基準の突き合わせ結果: 22/23 が充足。未達は AC-15 の `pnpm start` 起動のみで、これは既に defer 済み（ADR-022）。**

### ラウンドブロック

R7: 新規 1 / fix 1 / fix-editorial 0 / wont-fix 0 / defer 0 / 継承 0（方針フェーズ: 省略 — 新規1件）
fix内訳: general 1（Domain / Application / Adapter / Worker-Infra は休止中で、その範囲は General Review が確認）
**`fix` を修正したラウンドは最終ラウンドにできないため、Round 8 で確認ラウンドを行う。**

## Round 8（確認ラウンド）

新規指摘ゼロ。台帳 ID の紐づけ44件・23 TC を spec の各行と照合して誤り0件を確認、受け入れ基準は 22/23 充足（残る1点は defer 済みの AC-15）。

### ラウンドブロック

R8: 新規 0 / fix 0 / fix-editorial 0 / wont-fix 0 / defer 0 / 継承 0（方針フェーズ: 省略 — 新規指摘ゼロ）
fix内訳: general 0（Domain / Application / Adapter / Worker-Infra は休止中で、その範囲は General Review が確認）
**`fix` ゼロのラウンドを観測。レビューループ完了 — APPROVED。**

## 総括

- ラウンド数: 8（フル4観点 = R1〜R5、Worker/Infra 単独 = R6、General Review 確認 = R7〜R8）
- 取り込んだ指摘: fix 66 / fix-editorial 2
- 見送り: wont-fix 5 / defer 3
- 再指摘は最大1回で、3回のエスカレーション閾値には到達しなかった

# Issue #51 実装の記録

## 実装の進捗

- [x] ステップ1 ドメイン: イベント契約の整理 — 完了（`domain/common/event.ts`、`domain/identity/passwordResetRequested.ts`（新設）、`domain/identity/events.ts`（削除）、`domain/identity/entity.ts`、`domain/identity/__tests__/entity.test.ts`）
- [x] ステップ2 アプリケーション: UoW 契約の差し替えとレガシー隔離 — 完了（`application/execution/unitOfWork.ts`（同期正本へ差し替え）、`application/execution/legacyUnitOfWork.ts`（新設）、`adapters/d1/unitOfWork.ts`、`application/identity/registerWithPassword.ts`、`application/di/{types.ts,serverCloudflare.ts}`、関連テスト3本 + helpers 2本）
- [x] ステップ3 アプリケーション: 配送機構の型と運用値バリデーション — 完了（`application/delivery/{types.ts,tuning.ts}`（新設）、`adapters/cloudflare/queueMessage.ts`（新設）、`application/errors.ts`（SystemErrorCode 3件追加））
- [x] ステップ4 アダプター: DO schema v1 と migration ゲート — 完了（`adapters/cloudflare/schema/{plan,userData,identityDirectory}.ts`、`adapters/cloudflare/{payloadDigest,migrationGate}.ts`、`adapters/cloudflare/stores/jobWriter.ts`（新設）。2 Worker 化の最小配線はステップ12 に寄せ、boot 確認はステップ15 の `pnpm build` / `pnpm preview` で行う）
- [x] ステップ5 アダプター: 同期 UoW プロバイダと副作用登録口 — 完了（`adapters/cloudflare/unitOfWork.ts`、`adapters/cloudflare/stores/{outboxWriter,operationsStore}.ts`（新設））
- [x] ステップ6 アダプター: Alarm スケジュール — 完了（`adapters/cloudflare/alarmSchedule.ts`（新設））
- [x] ステップ7 アダプター: 共有ランナー基盤 — 完了（`adapters/cloudflare/rowRunner.ts`（新設））
- [x] ステップ8 アダプター: ジョブランナー — 完了（`adapters/cloudflare/jobRunner.ts`（新設））
- [x] ステップ9 アダプター: Outbox relay — 完了（`adapters/cloudflare/outboxRelay.ts`（新設））
- [x] ステップ10 アダプター: DO クラス2本と RPC エントリ — 完了（`adapters/cloudflare/{durableObjectBase,userDataDurableObject,identityDirectoryDurableObject,resetMailMaterials}.ts`（新設））
- [x] ステップ11 request Worker: queue ハンドラ・stub 選択・MailSender — 完了（`adapters/cloudflare/{doStubs,rpcErrors}.ts`、`domain/identity/ports/mailSender.ts`、`adapters/console/mailSender.ts`、`apps/web/app/worker/cloudflare/{queueHandlers,state}.ts`、`apps/web/app/server.cloudflare.ts`、`application/di/{serverCloudflare,types}.ts`）
- [x] ステップ12 wrangler / infra / secrets の2 Worker 化 — 完了（`wrangler.toml`、`wrangler.state.toml`、`wrangler.{staging,production}.toml.tpl`、`wrangler.state.{staging,production}.toml.tpl`、`vite.config.cloudflare.ts`、`package.json` 2本、`.dev.vars.example`、`scripts/render-wrangler.ts`、`.gitignore`、pulumi `resources/index.ts`）
- [x] ステップ13 テスト — 完了（`vitest.config.{integration,d1,do}.ts` を projects 分割、DO 統合テスト6本 + queue ハンドラ統合テスト、unit テスト5本（tuning / jobs.kind roster / payloadDigest / wrangler 名と consumer 設定の突き合わせ / queue コンテナ生成））
- [x] ステップ14 D1 era パイプラインの削除 — 完了（旧 Worker entry 4本 + handlers、旧ポート3本、`application/workers` / `application/events` / `eventDecoders` / `di/env.ts`、D1 outbox/idempotency 実装とテスト、`0001_drop_d1_outbox.sql` 追加、setup/テスト更新）
- [x] ステップ15 検証ゲート — 完了（`pnpm typecheck` / `pnpm lint:fix` / `pnpm format` / `pnpm lint` / `pnpm test`（unit 873 + integration 141）/ `pnpm build` / `pnpm preview` の boot 2点確認 / AC-1 の grep 2本。`pnpm start` は ADR-022 のとおり未達で原因は既存事象）
- [x] ステップ16 Issue 記帳 — 完了（本ファイル下部「Phase 5 で記帳する内容」に (a)〜(m) を書き出し。Issue へのコメント投稿・起票は未実施）

## Phase 5 で記帳する内容（ステップ16。Issue へのコメント投稿・起票は未実施）

> 本実行では GitHub への投稿を行っていない。以下はそのまま Issue コメントに転記できる形で書き出したものである。

### (a) `send` 分岐が #12 依存で閉じない TC 行

`send` 分岐は宛先と生トークンを解決する材料源（`reset_request_windows` の窓行 / `password_reset_tokens` のトークン行）を要求する。#51 の `ResetMailMaterialSource` は本番実装が「材料が無い」= 常に `nothing-to-send` なので、次の行は #51 単独では `send` に到達できない。

- TC-outboxDelivery-008（DO reset 後の再 claim・再 publish）の **新しいメッセージ側が `send` を返すこと**
- TC-outboxDelivery-009（同一 `event.id` の2回配送で `providerIdempotencyKey` が同値）
- TC-outboxDelivery-010（順序逆転で新しい方が `send`）
- TC-outboxDelivery-023（`published` 行に対して `status` を照合せず `send` を返す）

**ガードの3条件そのものは #51 で検証済み**（`durableObject.integration.test.ts` の「send-materials call guard」）。`published` 行がガードを通過して材料源で止まることまで測ってあるので、#12 は材料源を差し替えるだけで上の4行が閉じる。

TC-001(b) / 002(b) は理由が別で、**送る側の業務行（窓行・トークン行）が #12 の台帳行である**ためである。#51 は Identity Directory DO の原子性を「イベント行 + ジョブ行」の2点で測っている。

### (b) P-005 の #12 への引き継ぎ

- 消費点を POST へ / リセット画面からの Referer 送出の抑止 / リダイレクト時にトークンを引き継がない / base URL は設定値のみ。
- `spec/inventory/adapter.md` の `ADP-identity-016` は「リセット画面からの Referer 送出の抑止と、リダイレクト時にトークンを引き継がないことは presentation 側の要件であり、**#51 が担う**」と書いているが、リセット画面の台帳行（`PAGE-password-reset-*`）は #12 にあり #51 では画面を持てない。**`ADP-migration-progress-001` と同じ #47 の方式で #12 へ付け替える対象**として確定させる（同文が `spec/domains/identity.md` L690 にもあるので2箇所）。
- コメント1の非交渉点5〜7（4ケース一様 / 窓消費済みはトークンを発行しない / `sweep-reset-tokens` の投入は窓行作成も含む＝4ケースすべてで起きる）の正本は `spec/async/index.md` 全数表の `identity.passwordResetRequested` 行と `sweep-reset-tokens` 行。`ResetMailMaterialSource` の契約（TTL 内・未消費・supersede 済みでないときだけ材料を返す）はこの3点を前提にしている。
- **`identity.passwordResetRequested` の `type` 文字列・payload 型・`MailKind` は `packages/core/src/domain/identity/passwordResetRequested.ts`（ドメイン層）が単一定義点であり、#12 は同じファイルへ draft ファクトリ本体を足す。** application 層には置いていない — 置くと `spec/domains/identity.md` L727-745 のファクトリがドメイン成果物である以上 domain → application の import になり依存方向が壊れる（ADR-014）。

### (c) レガシー UoW（D1）の削除は #64 のスコープ

`packages/core/src/application/execution/legacyUnitOfWork.ts` の `LegacyUnitOfWorkProvider` / `LegacyUnitOfWorkContext` と `adapters/d1/unitOfWork.ts` は、identity ユースケース（`registerWithPassword` / `loginWithPassword` / `logout` / `getCurrentUser`）が D1 の `users` に載っているあいだだけ存在する。**#64 が DO 化と同時に削除する。** 限界は JSDoc に明記済み — この契約の上で走るユースケースは「トランザクション中に `await` を挟まない」保証を得ておらず、D1 の deferred-batch による近似を得ている。

### (d) 運用値の暫定値一覧（#38 引き継ぎ）

正本は `packages/core/src/application/delivery/tuning.ts`。**すべて暫定値である。**

| 値 | 暫定値 | 備考 |
|---|---|---|
| `relayMaxRowsPerPass` | 25 | relay パスの件数上限（jobs と独立） |
| `relayLeaseMs` | 60,000 | |
| `relayBackoffBaseMs` / `relayBackoffMaxDelayMs` | 1,000 / 300,000 | |
| `relayMaxAttempts` | 5 | 超過で `quarantined` |
| `jobsMaxJobsPerPass` | 10 | 3階層の上限 (1) |
| `jobsMaxChunkIterations` | 20 | 3階層の上限 (2)。ADP-jobs-001 の「反復上限で `pending` へ戻す」の閾値そのもの |
| `jobsMaxRowsPerChunk` | 100 | 3階層の上限 (3) |
| `jobsLeaseMs` / backoff / `jobsMaxAttempts` | 60,000 / 1,000・300,000 / 5 | |
| `failClosedRearmIntervalMs` | 300,000 | **バックオフを掛けない固定間隔** |
| `publishedRetentionMs` / `doneRetentionMs` | 86,400,000 | |
| `pruneMaxRowsPerPass` | 50 | |
| `eventsMaxRetries` / `dlqMaxRetries` | 3 / 1 | request Worker の wrangler config と一致（unit テストで突き合わせ） |
| `dlqRetentionMs` | 600,000 | **wrangler のキーではない**（下記） |
| `queueMaxRetryPeriodMs` | 300,000 | |
| `resetTokenTtlMs` | 3,600,000 | |
| `listQuarantinedEventsLimit` | 50 | |

- **制約2本は構築時バリデーションで表現済み**（`createDeliveryTuning`）。`queueMaxRetryPeriodMs + dlqRetentionMs < resetTokenTtlMs` かつ `≤ publishedRetentionMs`。暫定値は 900,000 < 3,600,000 / ≤ 86,400,000 で両方を満たす。
- **`list-quarantined-events` の続きの引き方は暫定でカーソル `(completed_at, id)` を採った。** 上限の実値と形式（カーソルかオフセットか）は #38 が定めるので変更しうる。
- **spec との差**: `spec/database/index.md` L480（同形 L785）は「3階層の上限の値は **#51 が spike で出して** #38 が運用値として確定する」としているが、**#51 は handler 登録が0件で実測材料（実際に走るジョブ）を1つも作れないため spike が成立せず、暫定値に留めた。** #38 は「#51 が spike 済み」の前提で受け取らないこと。
- **Queues の値域の裏取りは #51 が済ませてある**（`tuning.ts` の JSDoc）: `message_retention_period` は 60〜1,209,600 秒、`delivery_delay` は 0〜86,400 秒。制約2本を同時に満たす値域はリセットトークン TTL が分オーダーでない限り実在する。#38 は同じ確認を繰り返さなくてよい。
- **`DLQ 保持期間` は wrangler config のキーではない。** Queue リソース側の設定で `wrangler queues update <name> --message-retention-period-secs` でしか設定できず、`@pulumi/cloudflare` 5.49.1 の `QueueArgs` は `accountId` / `name` しか取らない。**したがって `deliveryTuning` が持つのは宣言値だけで、実設定は帯域外の運用操作として #38 に残る。** `.tpl` の「Before first deploy」手順に該当コマンドを書いてある。
- **その帯域外の操作は任意ではなく必須である。** wrangler 4.114.0 の `queues create` / `queues update` は `--message-retention-period-secs` が無ければリクエストボディから `settings.message_retention_period` を落とすので（`cli.js` で確認）、誰も設定しなければキューは Cloudflare 既定の4日（345,600,000 ms）を保持期間に持つ。その値では `queueMaxRetryPeriodMs + dlqRetentionMs` が `resetTokenTtlMs`（3,600,000）も `publishedRetentionMs`（86,400,000）も上回り、**制約2本が両方とも破れる**。`createDeliveryTuning` の検査が成立しているのは宣言値の世界だけで、キューの実設定はこのリポジトリのどこからも観測できない。
- **Queue の実測上限3つ**（1バッチ100件 / 1バッチ288,000 B / 1メッセージ128,000 B）も宣言値として持っている。行ごとの `send()` を採っているので直接効くのは 128,000 B だけだが、将来 `sendBatch` へ寄せる変更が上限を見落とせない形にするために3つ揃えてある。

### (e) #10 依存で閉じない TC 行

- **TC-outboxDelivery-003 の全体**（メモ／ドキュメントを書いた直後の検索が Outbox の配送を待たずにヒットすること）— FTS5 が #10。
- **TC-001(a) / 002(a) の FTS5 projection 観測部分**。

**#51 で測れるのは DO クラス別の2点までである。**

- **User Data DO**: 業務書き込みを `operations` 行で代替し、**`operations` 行 + `enqueueJob` のジョブ行**の2点で原子性と rollback を測った（1行では原子性が測れないので2要素目を `jobs` 行に固定した）。
- **Identity Directory DO**: v1 スキーマに業務行が1つも無いので、**`enqueueEvent` のイベント行 + `enqueueJob` のジョブ行**の2点で測った。
- **User Data DO の `outbox_events` にはテストでも1行も書いていない** — `spec/async/index.md` L45 の「User Data DO のイベント型: 0件」という全数宣言を壊さないため。AC-1 の grep 検証とも衝突する。

したがって Issue 受け入れ条件「業務データ・FTS5 projection・Outbox 行が同じトランザクションで確定」は **#51 では DO クラス別の2点のレベルで満たされる**。3点同時を測れる DO クラスが今日ひとつも無いことは `spec/testcases/async/outboxDelivery.md` L5 が明示している。引き継ぎ先は **#10**。

### (f) Outbox backlog の観測手段は #51 では実装しない（→ #38）

根拠2点（どちらも spec を実地確認済み）:

1. `spec/database/index.md`「operator 専用 maintenance 経路」が maintenance エントリを**全数で列挙**しており（`purge-user-mappings` / `read-schema-version` / `list-bucket-user-ids` / `rotate-encryption` の起動 / ローテーション4エントリ / `list-quarantined-events` / `requeue-quarantined-event` / `list-poisoned-jobs` / `requeue-poisoned-job`）、**backlog 観測エントリはそこに存在しない。** 読みのみのエントリの列挙にも無い。
2. `spec/manual-tests/account.md` の「配送機構の観測手段（TC-44〜46）」は6つの手段を挙げたうえで「どれも実体は #38（運用ドキュメント）が定める」「手段が用意できない環境では該当手順を対象外とし、実行記録の備考に記録する」と明記している。

TC-44 の確認ポイントにある「backlog の観測手段は DO へ入る RPC なので migration ゲートの対象」は、**#38 が置く手段の性質の予告**であって #51 への実装指示ではない。

### (g) #50 で改訂した manual test と実装の同期（TC-44〜47）

| 手段 | #51 の実装で満たせるか | 引き継ぎ |
|---|---|---|
| backlog の観測 | ✗ | #38（ADR-008） |
| quarantine の一覧 | ✓ `list-quarantined-events`（AC-13） | — |
| quarantine の再駆動 | ✓ `requeue-quarantined-event`（AC-13） | — |
| DLQ の確認と再駆動 | ✗ | #38 |
| 配送を失敗させる手段 | ✗ | #38 |
| backoff と retry の早送り | ✗ | #38 |
| 窓を明けさせる手段 | ✗ | #38（窓行は #12） |

TC-47（saga の終端と回収）の3手段は**すべて #51 スコープ外**（`list-poisoned-jobs` / `requeue-poisoned-job` / 後始末の段。plan.md スコープ節）。

### (h) 台帳3行の宛先

- **`ADP-meta-001`**: #51 が実装した（`_meta` 表・`self_locator` の書き込みと照合・`read-schema-version`）。#47 の対応表では #37 宛だったが、#37 の実装を #51 が継承し、#10 が「#37 の基盤側」として参照する。
- **`ADP-migration-progress-001`**: **#51 では未実装。** `reindex` / `migrate-bulk` が対象外なので書き手が存在しない。台帳行の宛先を #47 の方式で別 Issue（#10、または migration を最初に必要とするスライス）へ付け替える。
- **`ADP-identity-016`**: 同じ扱いに揃え、**#12 への付け替え対象**として確定させる（(b) 参照。`spec/domains/identity.md` L690 と `spec/inventory/adapter.md` L56 の2箇所）。

### (i) `spec/` 全体の `#51` 名指しの掃き出しと帰属確定

`grep -rn "#51" spec/` は **32行 / 7ファイル**（本実行でも再確認済み）。steps.md L241-261 の表がその全数の帰属を定めており、**本実装はその表のとおりに決着させた**。実装として増えたものは無く、記帳と付け替え対象の確定だけで閉じる。特記:

- **`finalize-withdrawal` の投入点**: **「#51 では投入点を置かない」を #51 の決定として記帳する。** 退会ユースケースが #51 に無く投入点を置けないため。投入点の設計は退会 saga を実装する Issue へ付け替える。**受け皿 Issue は実在しない = 起票対象。**
- **`operations.kind` の `credential-change` / `withdrawal`**: **値域5トークンを全数のまま schema に持ち、書き手は #51 では置かない。** どちらの段も #51 の範囲外の saga に属する（前者は Identity Directory 所有、後者は退会 saga）。CHECK 制約として5トークンを宣言済み。
- **saga のジョブ本体（前進と後始末）の層帰属の見直し**: **据え置きを決着とする**（アダプター側の台帳のまま）。#51 は段セレクタの差し込み点だけを持ち段を持たないので、帰属を動かす材料が実装から1つも出ない。
- **Outbox 分類の差し戻し（P-001）**: **差し戻さないを決着とする。** RPC 往復のコストの実測材料は #38（負荷実測）なので、#51 には判断材料が無い。
- **`_meta` の単一行制約の掛け方**: 実装裁量として**構造で守る**方式を採った（ADR-019）。
- **`operations.target_locators`**: schema に持つ（前方互換点3本のうち #51 が担う1件）。残る2件（`account.caller_token` / `credential_mappings` の予約行）は **#64 へ付け替え**。
- **bm25 の重みとページサイズの再検証 / 検索カーソルの物理形**: **#10 / 検索スライス Issue へ付け替え**（#51 に検索は無い）。
- **予約系の操作の実装形**: **#64 へ付け替え**（`credential_mappings` 系）。
- **`ADP-account-001` の `'deleted'` 遷移 / `spec/recovery/index.md` L245 の退会側への要求3点**: **退会 saga Issue へ付け替え（起票対象）。**
- **発信元単位のレート制限**: **#38**（transport 境界の責務で、spec 自身が範囲外と書いている）。
- **エクスポート上限値**: **エクスポート担当 Issue → #38 へ付け替え。**

#### (i-2) `spec/recovery/index.md` L449 の項目群の受け皿確認

**現時点のオープン Issue に退会 saga を扱うものが無い**ので、次は**起票が要る対象として確定**（起票は Phase 5）:

- `abandon-account` の3分岐応答
- `cancel-reservation` の応答とリセットトークン同時削除
- 終端モードの各契機で書く列（表の全行）
- kind 別の段（S1〜S4 / L1〜L3 / C1）
- operator エントリ2本（`list-poisoned-jobs` / `requeue-poisoned-job`）
- 「退会側への要求（3点）」

**#64 のチェックリストに受け皿があるかを確認する対象**: `initialize-account` の業務書き込みと migration ゲート初期化分岐の同一トランザクション化 / 新規登録 saga の `operations` 行のライフサイクル（phase 2 で作成 / phase 4 で `phase='done'`）。

**`poison` を prune しないことだけは #51 が実装した**（`rowRunner.pruneCompleted` は正常終端側のみを削除し、`jobRunner.integration.test.ts` が `poison` / `quarantined` の残存を測る）。

### (j) 写像鍵の帰属の分界（→ #67）

`.dev.vars.example` の帰属表には **#51 が写像鍵（`DIRECTORY_ROUTING_SECRET`、request Worker 帰属）1件の帰属宣言までを置いた。** keyring 形（`{generation, key, bucketCount}` の active + previous）とローテーション用の鍵コミットメント・メール暗号鍵の宣言は **#67 が足す。** 表の但し書きに「この表は秘密の全数ではない」ことと、リセットトークンの導出鍵の帰属を宣言するのは **#12** であることを書いてある。

### (k) schema v1 の拡張規則（→ #64 / #10）

**「未配備のあいだは後続 Issue も v2 を新設せず v1 を拡張する。`schema_version` を上げるのは最初の本番配備以降である。」を #51 の決定とする。**

- #51 の v1 は **User Data 4表**（`jobs` / `outbox_events` / `operations` / `_meta`）/ **Identity Directory 3表**（`jobs` / `outbox_events` / `_meta`）。`account` / `user_settings` / memo 系 / FTS5 / `migration_progress` は入らない。
- 書かないと片方が v2 を足し片方が v1 を拡張して、**fail-closed ゲートの期待最大バージョンがズレる。**
- **migration plan の step 型は「ジョブを投入できる step」を表現できる形にしてある**（`MigrationStep.seedJobs`）。TC-028(c) 用の v2 plan を注入できることはテストで実証済み。
- 規則は `schema/plan.ts` の `MigrationPlan` の JSDoc に1文で固定してある。

### (l) `runUnitOfWork` シームの引き継ぎ（→ #12 / #64）

**#12 / #64 のユースケース RPC は DO 共通基底の `runUnitOfWork` シームを通すこと**（自前で `provider.run` を呼んで rearm を書かない）。#51 ではこのシームの**本番呼び出し元が0件**なので、書かないと後続スライスが別経路を作り、「実行可能な行を増やした主体が直後に必ず張り直す」規約が経路ごとに割れる。

### (m) 追加で起票が要る対象（本実装で判明）

- **`wrangler dev` がソース entry を解決できない**（`#tanstack-start-entry` / `#tanstack-router-entry` / `tanstack-start-manifest:v`）。**#51 以前からの事象**で、単一 config でも同じ形で再現する。state Worker 単独は起動する。TanStack Start 側の alias 設定が要る（ADR-022）。

### (n) `docs/backend_implementation_example.md` は #51 内で同期済み（→ #38 への引き継ぎは無い）

本文を現行実装（同期 UoW 契約と `enqueueJob` / `enqueueEvent`、ドメイン層のイベント型定義点、DO の RPC エンベロープと `alarm()` の固定順、relay / job runner、request Worker の queue consumer / DLQ ハンドラ、OCC の実装形）へ書き替え、**陳腐化バナーは撤去した**。したがって**このファイルについて #38 が受け取るものは無い**。#38 のドキュメント側スコープは `docs/runtime_cloudflare.md` と README に限られる。

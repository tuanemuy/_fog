### Adapter / 永続化

#### Blockers

なし。

schema・claim・終端・prune・Alarm 再武装・migration ゲート・relay 3相・衛生規則を spec の物理形と1つずつ突き合わせた結果、`spec/database/index.md` / `spec/async/index.md` の条項に反する実装は見つからなかった。特に以下は実地で一致を確認した。

- `jobs` 11列 / `outbox_events` 13列 / `operations` 7列 / `_meta` 2列、索引は表ごとに3本・DO クラスあたり6本（`schema/plan.ts` / `schema/userData.ts` / `schema/identityDirectory.ts`、`schema.integration.test.ts` が `sqlite_master` と `pragma_table_info` で実測）。Identity Directory に `operations` が無く、User Data に4表ある差も正しい
- claim は `UPDATE ... LIMIT` を使わず SELECT + 行ごと CAS、第2選言に leased status を含み、述語に `next_run_at <= now` が掛かり、順序は索引順ではなく `next_run_at` 昇順のソート（`rowRunner.ts:claimRows`）。bind は SELECT 3 / CAS 6 / prune 3 で 100 の内側
- 終端で `NULL` にする列の差（jobs 3列 / outbox 2列、`owner_token` を残す）が `RowTableDescriptor.clearsOwnerTokenOnTerminal` の1点に閉じている
- 4本の min の合成が別々の文で、leased 行を `lease_until` で算入し、実行可能集合を `status` だけで定義、両集合が空のときだけ `deleteAlarm()`（`alarmSchedule.ts`）
- fail-closed が `alarm()` の (2) で戻り、固定間隔（バックオフ無し）で張り直して `deleteAlarm()` しない。relay パスに到達せず行が滞留する（`durableObjectBase.ts:alarm`）
- relay が相1（claim・トランザクション内）→ 相2（`queue.send()` を行ごと、トランザクション外）→ 相3（finalize）で、`sendBatch` を使わず、行ごとの backoff と上限超過の `quarantined` + `terminal_reason` が独立している
- `alarm()` から throw しない（relay / jobs / prune / rearm を各々 catch、bookkeeping の失敗も catch）
- relay と jobs の件数上限が独立（`relayMaxRowsPerPass` / `jobsMaxJobsPerPass`）で、両方向のテストがある
- `enqueueEvent` の INSERT が9列明示で `next_run_at = now`、draft ごとに1文
- 収束規則3つ、(2)(3) の `completed_at` NULL 復帰、`running` 行の `next_run_at` 不変、digest の射程が実行可能集合（`stores/jobWriter.ts`）
- prune が `done` / `published` だけを上限件数まで消し、`poison` / `quarantined` を残す
- `terminal_reason` とログに載るのは `CodedError.code` / コンストラクタ名だけで、throw された `message` は決して載らない（`rowRunner.ts:failureLabel`）。Queue メッセージは5項目で `aggregate_id` を含まない
- RPC 境界は値エンベロープ（`envelope()` / `rebuildRpcError`）で custom class を throw しない。`instanceof` は `Error` に対してのみ
- migration ゲートが同期関数で `await` を1つも挟まず、`allowInitialize:false` の User Data DO が未初期化なら1行も書かずに `SystemError("NOT_INITIALIZED")`、診断 `read-schema-version` はゲートを通らず1行も書かない
- アプリ層の OCC リトライデコレーターは追加されていない

#### Warnings

- **[W-001]** 条件付き `UPDATE` の「0 行かどうか」を `cursor.rowsWritten` で読んでいる
  - 場所: `packages/core/src/adapters/cloudflare/rowRunner.ts:186`（claim CAS）、`packages/core/src/adapters/cloudflare/durableObjectBase.ts:296`（`requeueQuarantinedEvent`）、`packages/core/src/adapters/cloudflare/stores/operationsStore.ts:83`（`writeUpdatedOperation`）
  - 理由: `spec/database/index.md`「共通方針 / version（OCC）」は「0 行かどうかは `UPDATE ... RETURNING 1` が返した行の有無で読む（`changes()` は第二候補、**課金単位である書き込み行数カウンタは使わない**）」と名指しで禁じている。コメントは「zero ⟺ nothing matched だけに依存する」と限定しているが、`rowsWritten` は索引書き込みを含む課金カウンタで、意味論がその文の中で閉じていないという spec の論拠はそのまま残る。3箇所とも「他が持っている / 行が無い」という分岐の唯一の材料なので、将来 `rowsWritten` の定義が変わると分岐が静かに反転する
  - 提案: `UPDATE ... WHERE ... RETURNING 1` の返り行の有無に置き換える。`sql.exec` は結果行を返せるので、3箇所とも1文のまま形を揃えられる
- **[W-002]** `payload_digest` に「digest」ではなく正規化済み payload の全文を格納している
  - 場所: `packages/core/src/adapters/cloudflare/payloadDigest.ts:26`（`canonicalPayloadDigest` が `JSON.stringify(canonicalize(value))` をそのまま返す）
  - 理由: `spec/database/index.md` の `operations` は**列が7つで `payload` 列を持たない** — payload そのものを持たないことが表の設計であり、`payload_digest` はその代わりに置かれた列である。全文を入れると、spec が意図的に外した「payload の永続化」が `operations` に復活する（`jobs` 側では payload が二重に載り、1文の bind サイズが倍になって 100 KB/文の天井が実質半分になることも JSDoc が認めている）。JSDoc の論拠は「`crypto.subtle.digest` が非同期だから同期で閉じない」だが、同期で閉じる非暗号学的ハッシュ（FNV-1a / djb2 等）は選択肢として検討されていない。spec は暗号学的強度を要求していないので、この選択肢を落とす理由が JSDoc からは読めない
  - 提案: 同期の固定長ハッシュへ置き換えるか、少なくとも「同期ハッシュを採らなかった理由（衝突時に `ConflictError` を取りこぼす）」を JSDoc に明記して、`operations` に payload 全文が載ることを設計上の帰結として宣言する
- **[W-003]** `owner_token` を条件にした CAS の結果を1つも読み戻していない
  - 場所: `packages/core/src/adapters/cloudflare/rowRunner.ts:212`（`releaseWithBackoff`）、`:236`（`releaseForNextWakeUp`）、`:259`（`finalizeRow`）
  - 理由: `spec/database/index.md`「claim と完了は CAS で行う」は「完了も `WHERE operation_key=? AND owner_token=?` の CAS」とし、0 行更新を「他が持っている」とみなすと定めている。claim 側（`claimRows`）はそれを読んでいるが、完了・backoff・yield の3つは `sql.exec` の結果を捨てているので、lease 満了後に別の起床が再 claim した行へ古い owner_token で書き込みが飛んだ場合、**何も起きなかったことが観測されないまま成功として扱われる**。単一 DO の Alarm は同時実行されないので現時点で踏むことはないが、規約の担保が実装に無い
  - 提案: `RETURNING 1`（W-001 と同じ形）で読み戻し、0 行なら `logger.warn` に落とすか、少なくとも「CAS の敗北が起きない根拠（DO の Alarm は再入されない）」を JSDoc に一文で書く
- **[W-004]** `listQuarantinedEvents` の JSDoc が言う「ソート不要」が実際のクエリと一致しない
  - 場所: `packages/core/src/adapters/cloudflare/durableObjectBase.ts:220`（JSDoc「`completed_at` ascending is the one order `outbox_completed_idx` resolves without a sort」）と `:238` / `:252`（`ORDER BY completed_at ASC, id ASC`）
  - 理由: 索引は `(status, completed_at)` なので、第2キーの `id ASC` は `completed_at` が同値のグループ内で temp b-tree を要する。カーソルの安定性のために `id` を足した判断自体は妥当だが、JSDoc は索引だけで解けると読める
  - 提案: JSDoc を「`completed_at` の順序は索引で解け、同値グループ内の `id` の順序だけがソートになる」と実態に合わせる
- **[W-005]** `getResetMailMaterials` が payload の `JSON.parse` を無防備に呼んでいる
  - 場所: `packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts:181`（`readTokenId` 内の `JSON.parse(payload)`）
  - 理由: parse に失敗すると `nothing-to-send` ではなく `SystemError` になり、consumer 側は retry を焼き切って DLQ へ落とす。`enqueueEvent` が唯一の書き込み口なので正規経路では起きないが、`outboxRelay.ts` の JSDoc は同じ「正規経路からは生まれない」条件（メッセージ上限）について「万一触れても backoff が受ける」と退路を書いている。ここだけ退路が無く、しかも1行の `try` で閉じる
  - 提案: parse 失敗を `null` に落として `nothing-to-send` に合流させる（応答の種別が payload の形に依存しなくなるので、列挙オラクル回避の観点とも揃う）
- **[W-006]** 使われていない公開面が2つ残っている
  - 場所: `packages/core/src/adapters/cloudflare/doStubs.ts:70`（`userDataStub` に本番の呼び出し元が無い。テストは `__tests__/helpers.ts` に同名の別実装を持つ）、`packages/core/src/application/di/serverCloudflare.ts:126`（`QueueContainer.tuning` を `queueHandlers.ts` の2ハンドラとも読まない）
  - 理由: どちらも「#12 / #64 が使う」ための先出しだが、`identityDirectoryStub` が実際に使われているのと違って呼び出し元が0で、AC-17 が求める「バリデーションを DI factory で走らせる」目的は `createDeliveryTuning()` の呼び出しだけで達成されている。読み手には「consumer が tuning を読む場面がある」という誤った期待が残る
  - 提案: `QueueContainer.tuning` は「宣言値の検証を factory で発火させるために構築し、ハンドラは読まない」ことを JSDoc に一文で書く。`userDataStub` は #64 まで落とすか、テスト側の重複実装を doStubs のものへ寄せる
- **[W-007]** `migrationPlan` を可変にした理由が JSDoc の主張と一致しない
  - 場所: `packages/core/src/adapters/cloudflare/durableObjectBase.ts:82`（「Mutable so a test can drive a later-version plan through `runInDurableObject` without the RPC surface growing a test-only entry.」）
  - 理由: 実際にこれを差し替えているテスト（`durableObject.integration.test.ts` の「the migration gate's own job seeding」）は `instance as unknown as { migrationPlan: MigrationPlan }` のキャスト経由で書いており、`readonly` でも同じことができる。つまり本番コードの可変性はテストの成立条件になっていない。「テストのために本番の宣言を緩めた」という記述だけが残っている
  - 提案: `protected readonly` に戻し、JSDoc からテストを理由にした一文を落とす（テスト側のキャストはそのままで通る）

#### カバレッジ

- 確認: `apps/web/app/server.cloudflare.ts`
- 確認: `apps/web/app/worker/cloudflare/queueHandlers.ts`
- 確認: `apps/web/app/worker/cloudflare/state.ts`
- 確認: `apps/web/app/worker/cloudflare/__tests__/queueHandlers.integration.test.ts`
- 確認: `apps/web/app/worker/cloudflare/consumer.ts`（削除）
- 確認: `apps/web/app/worker/cloudflare/dlq.ts`（削除）
- 確認: `apps/web/app/worker/cloudflare/handlers.ts`（削除）
- 確認: `apps/web/app/worker/cloudflare/pruner.ts`（削除）
- 確認: `apps/web/app/worker/cloudflare/relay.ts`（削除）
- 確認: `apps/web/app/worker/cloudflare/__tests__/handlers.integration.test.ts`（削除）
- 確認: `packages/core/src/adapters/cloudflare/alarmSchedule.ts`
- 確認: `packages/core/src/adapters/cloudflare/doStubs.ts`
- 確認: `packages/core/src/adapters/cloudflare/durableObjectBase.ts`
- 確認: `packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts`
- 確認: `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`
- 確認: `packages/core/src/adapters/cloudflare/jobRunner.ts`
- 確認: `packages/core/src/adapters/cloudflare/outboxRelay.ts`
- 確認: `packages/core/src/adapters/cloudflare/rowRunner.ts`
- 確認: `packages/core/src/adapters/cloudflare/migrationGate.ts`
- 確認: `packages/core/src/adapters/cloudflare/payloadDigest.ts`
- 確認: `packages/core/src/adapters/cloudflare/queueMessage.ts`
- 確認: `packages/core/src/adapters/cloudflare/resetMailMaterials.ts`
- 確認: `packages/core/src/adapters/cloudflare/rpcErrors.ts`
- 確認: `packages/core/src/adapters/cloudflare/unitOfWork.ts`
- 確認: `packages/core/src/adapters/cloudflare/schema/plan.ts`
- 確認: `packages/core/src/adapters/cloudflare/schema/userData.ts`
- 確認: `packages/core/src/adapters/cloudflare/schema/identityDirectory.ts`
- 確認: `packages/core/src/adapters/cloudflare/stores/jobWriter.ts`
- 確認: `packages/core/src/adapters/cloudflare/stores/operationsStore.ts`
- 確認: `packages/core/src/adapters/cloudflare/stores/outboxWriter.ts`
- 確認: `packages/core/src/adapters/cloudflare/workers-runtime.d.ts`
- 確認: `packages/core/src/adapters/cloudflare/serviceBindingRelayTrigger.ts`（削除）
- 確認: `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`
- 確認: `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts`
- 確認: `packages/core/src/adapters/cloudflare/__tests__/jobRunner.integration.test.ts`
- 確認: `packages/core/src/adapters/cloudflare/__tests__/outboxRelay.integration.test.ts`
- 確認: `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts`
- 確認: `packages/core/src/adapters/cloudflare/__tests__/unitOfWork.integration.test.ts`
- 確認: `packages/core/src/adapters/cloudflare/__tests__/payloadDigest.test.ts`
- 確認: `packages/core/src/adapters/cloudflare/__tests__/helpers.ts`
- 確認: `packages/core/src/adapters/cloudflare/__tests__/testWorker.ts`
- 確認: `packages/core/src/adapters/console/mailSender.ts`
- 確認: `packages/core/src/adapters/d1/unitOfWork.ts`
- 確認: `packages/core/src/adapters/d1/schema.ts`
- 確認: `packages/core/src/adapters/d1/migrations/0001_drop_d1_outbox.sql`
- 確認: `packages/core/src/adapters/d1/migrations/meta/_journal.json`
- 確認: `packages/core/src/adapters/d1/migrations/meta/0001_snapshot.json`
- 確認: `packages/core/src/adapters/d1/repositories/outboxRepository.ts`（削除）
- 確認: `packages/core/src/adapters/d1/repositories/idempotencyStore.ts`（削除）
- 確認: `packages/core/src/adapters/d1/__tests__/helpers.ts`
- 確認: `packages/core/src/adapters/d1/__tests__/setup.ts`
- 確認: `packages/core/src/adapters/d1/__tests__/env.d.ts`
- 確認: `packages/core/src/adapters/d1/__tests__/unitOfWork.integration.test.ts`
- 確認: `packages/core/src/adapters/d1/__tests__/userRepository.integration.test.ts`
- 確認: `packages/core/src/adapters/d1/__tests__/occGuard.integration.test.ts`
- 確認: `packages/core/src/adapters/d1/__tests__/outboxRepository.integration.test.ts`（削除）
- 確認: `packages/core/src/adapters/d1/__tests__/idempotencyStore.integration.test.ts`（削除）
- 確認: `packages/core/src/application/delivery/tuning.ts`
- 確認: `packages/core/src/application/delivery/types.ts`
- 確認: `packages/core/src/application/execution/unitOfWork.ts`
- 確認: `packages/core/src/application/execution/legacyUnitOfWork.ts`
- 確認: `packages/core/src/application/di/serverCloudflare.ts`
- 確認: `packages/core/src/application/errors.ts`
- 確認: `packages/core/src/application/ports/outboxRepository.ts`（削除）
- 確認: `packages/core/src/application/ports/idempotencyStore.ts`（削除）
- 確認: `packages/core/src/application/ports/relayTrigger.ts`（削除）
- 確認: `packages/core/src/application/workers/eventRelayWorker.ts`（削除）
- 確認: `packages/core/src/application/workers/outboxPrune.ts`（削除）
- 確認: `packages/core/src/application/workers/__tests__/eventRelayWorker.integration.test.ts`（削除）
- 確認: `packages/core/src/application/workers/__tests__/outboxPrune.test.ts`（削除）
- 確認: `vitest.config.d1.ts`
- 確認: `vitest.config.do.ts`
- 確認: `vitest.config.integration.ts`
- スキップ: `.thread/51/*`（`adr.md` / `plan.md` / `progress.md` / `steps.md` / `testing.md` / `review/*`）— 計画・レビュー成果物であってコードではない
- スキップ: `README.md`, `docs/backend_implementation_example.md`, `docs/runtime_cloudflare.md`, `apps/web/.dev.vars.example` — ドキュメント（秘密の帰属表は Worker / infra 観点）
- スキップ: `apps/web/wrangler.toml`, `wrangler.state.toml`, `wrangler.{staging,production}.toml.tpl`, `wrangler.state.{staging,production}.toml.tpl`, `apps/web/vite.config.cloudflare.ts`, `apps/web/scripts/render-wrangler.ts`, `apps/web/package.json`, `package.json`, `infra/cloudflare/pulumi/resources/index.ts`, `.gitignore` — Worker 構成・デプロイ配線（Worker / infra 観点）
- スキップ: `apps/web/app/worker/cloudflare/__tests__/wranglerConfig.test.ts`, `apps/web/app/worker/cloudflare/__tests__/env.d.ts` — 同上（config の突き合わせテスト）
- スキップ: `packages/core/src/domain/**`（`common/event.ts` / `identity/entity.ts` / `identity/events.ts`(削除) / `identity/passwordResetRequested.ts` / `identity/ports/mailSender.ts` / `identity/__tests__/*`）— ドメイン層観点
- スキップ: `packages/core/src/application/identity/**`, `packages/core/src/application/events/buildDecoder.ts`(削除), `packages/core/src/application/__tests__/helpers.ts` — ユースケース層観点
- スキップ: `packages/core/src/application/di/types.ts`, `packages/core/src/application/di/env.ts`(削除), `packages/core/src/application/di/__tests__/queueContainer.test.ts`, `packages/core/src/application/di/__tests__/serverCloudflare.test.ts`(削除) — アプリケーション DI 観点
- スキップ: `packages/core/src/application/delivery/__tests__/jobKinds.test.ts`, `packages/core/src/application/delivery/__tests__/tuning.test.ts` — roster / 運用値の全数一致（アプリケーション層観点。ただし `tuning.ts` / `types.ts` 本体は確認済み）

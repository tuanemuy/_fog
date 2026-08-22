### General Review（確認ラウンド）

Round 8。直前のラウンドで入った変更（DO 系テストのタイトルへの台帳 ID 付与、44件 / 23行）の妥当性を `spec/testcases/async/outboxDelivery.md` の行と1件ずつ突き合わせ、`plan.md` の AC-1〜23 を再確認し、差分全体の層をまたぐ整合と「今日壊れる経路」を見た。あわせて `pnpm typecheck` / `pnpm lint` / `pnpm format:check` / `pnpm test` を実測した（すべて exit 0、unit 910 / integration 184 いずれも green。Round 7 と同数）。

`git show e6fe0df` の差分は、`.thread/51/review/**` の記録3件と、テスト6ファイルの `it` / `it.each` タイトル文字列 44 対（88行）だけである。ロジック・アサーション・本番コードへの変更は1行も無いことを差分本文で確認した。

#### 台帳 ID の紐づけの検証

**全件が該当 TC 行の要求と一致している。** 誤った紐づけ（そのテストが測っていない TC を主張するもの、TC 番号の取り違え）は0件。

行番号対応（`spec/testcases/async/outboxDelivery.md` L9 = TC-001 … L36 = TC-028）で照合した結果:

- **TC-004**（claim の `next_run_at` 昇順・lease 満了行を飢えさせない）→ `outboxRelay.integration.test.ts:135`（上限打ち切り後に残るのがより後の `next_run_at` の行）/ `:163`（lease 満了行が `pending` より早ければ先に claim される = 索引順実装が落ちる）。TC-004 の期待値2点と一致。
- **TC-005**（publish 成功 → `published` + `completed_at`、`lease_until` / `next_run_at` は `NULL`、`owner_token` は残す）→ `:271`。4列すべてを測っており一致。
- **TC-006**（4本の min の合成・両集合が空のときだけ `deleteAlarm()`）→ `alarmSchedule.integration.test.ts:54` / `:80` / `:95` / `:107`。TC-006 が「PASS / FAIL を判定するのはこの2点だけ」と限定した2点そのもの（張られる時刻の値・`deleteAlarm()` の条件）を測っており、期待値に入れないと明記された「1本の SQL にしないこと」は測っていない。射程どおり。
- **TC-007**（lease 中の行を `lease_until` で算入し空転しない）→ `alarmSchedule:71`（張られる時刻が `lease_until`）。同 TC の前提が作る状態（lease 未満了行は claim されない）を `outboxRelay:187` が測る。TC-004 の本文が「`TC-outboxDelivery-007` が作るのはまさにその状態である」と名指ししている状態と同じであり、2ファイルへの分割は妥当。
- **TC-008**（相2と相3の間で DO reset → lease 満了で再 claim・再 publish・`owner_token` 書き換え）→ `outboxRelay:438`。#12 依存の「新メッセージ側が `send`」は主張していない（そのテストに ID は付いていない）。機構部の射程と一致。
- **TC-011**（行単位 backoff・`pending` へ戻して lease / `owner_token` 解放・`next_run_at <= now` で再 claim されない・他行を止めない）→ `:213`（backoff 未到来の行が claim されない）/ `:298`（1行の失敗が他行を止めず、失敗行は `pending` + `attempt+1` + 2列解放）。TC-011 の4つの要求をこの2件で覆っている。
- **TC-012**（1行の relay が例外で落ちても `alarm()` から throw しない）→ `:298` に併記。TC-012 の前提「1行の relay が例外で失敗する」の下では、失敗を吸収する主体は relay パスの per-row catch ただ1つであり、このテストは `runRelayPass` が reject せず残りの行が publish されることを測っている。`alarm()` 側は `durableObjectBase.ts:335` で各段を個別に catch しているので、この前提から throw が漏れる経路は無い。**「テストが無いのに有るように見える」形にはなっていない**（TC 行の残る記述「(3-b) の jobs パスも実行される」「最後に両表から張り直される」は `durableObject.integration.test.ts:932` が失敗なしの経路で測っている）。
- **TC-013**（上限超過で `quarantined` + `terminal_reason`、他行は止まらない、以後再 claim されない）→ `:333` / `:365`。`terminal_reason` に PII が入らないことまで測っており一致。
- **TC-014**（`quarantined` 行への送信材料 RPC は `nothing-to-send`）→ `durableObject:567`。一致。
- **TC-015**（`list-quarantined-events` の6列・`completed_at` 昇順・上限打ち切り・続きが引ける）→ `durableObject:433` / `:471`。返る列集合の固定と `owner_token` / `payload` / `aggregate_id` の不在まで測っており一致。
- **TC-016**（`requeue-quarantined-event` の4列 + `terminal_reason` 残し + `owner_token` 再採番 + `deleteAlarm()` 済み DO での張り直し）→ `durableObject:504`。前提「終端行しか残らず Alarm が張られていない DO」を `deleteAlarm()` で作ってから測っており一致。
- **TC-017**（prune は `published` / `done` だけを消し `quarantined` / `poison` を残す）→ `jobRunner.integration.test.ts:609`。両表を同時に測っており一致。
- **TC-018**（prune 後の行が存在しない → ガード 1. で `nothing-to-send`）→ `durableObject:559`。prune の実行そのものは TC-017 側が測るので、本行の期待値（存在しない行への RPC の応答）と一致。
- **TC-019**（consumer の失敗 → retry 焼き切り → DLQ）→ `queueHandlers.integration.test.ts:225` / `:251` / `:269`。いずれも `retryMessages` に落ちることを測っており一致（`queue()` から throw しないことも併せて測っている）。
- **TC-020**（fail-closed の `alarm()` は relay に到達せず、張ったまま戻る）→ `durableObject:222`（固定間隔で張り直し・行は `pending` のまま滞留）/ `:255`（その張り直し自体が失敗しても throw しない）。一致。
- **TC-021**（fail-closed の DO への送信材料 RPC が `SystemError` → 焼き切り → DLQ）→ `durableObject:201`（DO 側の `SCHEMA_VERSION_AHEAD`）と `queueHandlers:251`（consumer 側の retry）。2側面への分割は AC-11 の記述どおりで一致。
- **TC-022**（衛生規則: メッセージ5項目のみ・`aggregate_id` を載せない・ログは `event.id` / `type` まで・DLQ を外部転送しない・宛先と生トークンはどこにも永続化されない）→ `outboxRelay:235`（5項目とキー集合、`window-key` の不在）/ `outboxRelay:476`（publish 失敗ログの項目集合）/ `queueHandlers:324`（consumer ログ）/ `queueHandlers:391`（DLQ ログ）/ `queueHandlers:445`（`fetch` も provider 呼び出しもしない）/ `durableObject:676`（応答の3項目が行に永続化されない）。TC-022 の6つの要求に1対1で対応しており、過不足なく一致。
- **TC-023**（`published` 行でもガードが通る = `status` を照合しない）→ `durableObject:632`。#12 依存の「`send` が返る」までは主張せず「ガードを通過して空の材料源で止まる」と書いてあり、射程の宣言が正確。
- **TC-024**（1イベント1行・収束しない）→ `unitOfWork.integration.test.ts:201`。同内容2回発行で2行・ID 相異を測っており一致。
- **TC-025**（1起床で (3-a)(3-b) を必ず1回ずつ通る・件数上限は独立）→ `durableObject:932` / `:958` / `:983`（両方向の打ち切りで他方が走る）と `jobRunner:559`（jobs 側の上限が効くこと）。TC-025 の2要求を覆っており一致。
- **TC-026**（`owner_token` が起床内・起床間で相異、128bit 以上）→ `outboxRelay:511`。TC-026 が「判定するのは測れる3点だけ」と限定した3点と一致（生成源の要件は測っていない = 射程どおり）。
- **TC-027**（行側 `NULL` は常に不一致 / 引数の欠落・空・128bit 未満は照合前に不一致）→ `durableObject:583` / `:603`（`it.each` 3ケース）。一致。
- **TC-028**（(a) `enqueueEvent` / (b) `enqueueJob` / (c) migration ゲートの投入、いずれも直後に張り直す）→ `alarmSchedule:128` / `:149` / `durableObject:814`。3経路とも実在し、(c) はゲートを通る RPC で駆動して「次の起床でその行が処理される」ところまで測っており一致。

未付与の TC-001 / 002 / 003 / 009 / 010 は、`plan.md` AC-21 と テスト方針が #12 / #10 依存として未チェックを宣言している5行と過不足なく一致する（TC-009 の決定性を測る `durableObject:712`、TC-001/002 の代替2点を測る `unitOfWork:97/152` にはいずれも ID が付いておらず、「#51 で閉じた」と誤読させる紐づけは無い）。

#### 受け入れ基準の突き合わせ

- 満たされている: 22 / 未達: 1
  - **AC-15** — config 側は全て揃っているが `pnpm start:cf` が起動しない1点のみ未達。`triage-keys.md` の `apps/web/package.json:14/AC-15 pnpm start` = **defer**（ADR-022。#51 以前からの事象。Phase 5 で起票）として判定済みなので、本ラウンドでも再指摘しない。

AC-1 / AC-18 / AC-20 は本ラウンドで再実測した: 全数表に無い `event.type`（`identity.userRegistered` / `passwordChanged` / `trashRetentionChanged`）と `EventDecoder` / `collectEvents` の残存は0件（ヒットするのは常設の `eventTypeRoster.test.ts` の禁止リストのみ）、`event.type` の定義は `domain/identity/passwordResetRequested.ts` の1箇所のみ、削除済みポート / Worker への参照は0件（残るのは `migrations/0000_initial.sql` と `meta/0000_snapshot.json` の履歴と、それを説明する `d1/schema.ts` のコメント、および `0001_drop_d1_outbox.sql` の `DROP TABLE` 自身）、4ゲートすべて exit 0。他の AC は Round 7 の照合結果から変化していない（本ラウンドの差分がテスト名だけであるため）。

#### Blockers

なし。

#### Warnings

なし。

- 層をまたぐ整合: 本ラウンドの差分はテスト名の文字列のみで、依存方向・エラーの受け渡し・契約の三者一致・削除物の残存参照のいずれにも触れていない。上の grep と `pnpm typecheck` / `pnpm test` で再確認済み。
- 今日壊れる経路: `alarm()` は再武装・ゲート・relay・jobs・prune・末尾再武装の各段を個別に catch しており throw しない（`durableObjectBase.ts:335-`）。`queue()` 側は consumer / DLQ とも catch → `retry()` / ack で rejection を出さない。トランザクション内の外部 I/O は無い（publish は相2 で `transactionSync` の外、`setAlarm()` も同期ゲート / トランザクションの外）。`createDeliveryTuning()` の module scope 呼び出しは `__tests__/` の2ファイルのみで、本番の boot 経路には無い。
- スコープ逸脱: `plan.md`「含まれないもの」を越える変更は無い。本ラウンドの変更はテスト名のみ。

#### カバレッジ

- 確認（本ラウンドで直接読み、台帳 ID を1件ずつ照合）: `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/outboxRelay.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/jobRunner.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/unitOfWork.integration.test.ts`, `apps/web/app/worker/cloudflare/__tests__/queueHandlers.integration.test.ts`, `packages/core/src/adapters/cloudflare/durableObjectBase.ts`
- 確認（Round 7 の全件通読から差分が無いことを `git show e6fe0df` で確認し、本ラウンドは `pnpm typecheck` / `pnpm lint` / `pnpm format:check` / `pnpm test` の4ゲートと的を絞った grep で再検証）: `.gitignore`, `README.md`, `package.json`, `apps/web/.dev.vars.example`, `apps/web/package.json`, `apps/web/tsconfig.json`, `apps/web/tsconfig.state.json`, `apps/web/vite.config.cloudflare.ts`, `apps/web/scripts/render-wrangler.ts`, `apps/web/wrangler.toml`, `apps/web/wrangler.state.toml`, `apps/web/wrangler.staging.toml.tpl`, `apps/web/wrangler.production.toml.tpl`, `apps/web/wrangler.state.staging.toml.tpl`, `apps/web/wrangler.state.production.toml.tpl`, `apps/web/app/server.cloudflare.ts`, `apps/web/app/worker/cloudflare/queueHandlers.ts`, `apps/web/app/worker/cloudflare/state.ts`, `apps/web/app/worker/cloudflare/stateEnv.check.ts`, `apps/web/app/worker/cloudflare/__tests__/wranglerConfig.test.ts`, `apps/web/app/worker/cloudflare/__tests__/env.d.ts`, `apps/web/app/worker/cloudflare/__tests__/handlers.integration.test.ts`（削除）, `apps/web/app/worker/cloudflare/{consumer,dlq,handlers,pruner,relay}.ts`（削除。残存参照0件）, `docs/runtime_cloudflare.md`, `docs/test.md`, `docs/backend_implementation_example.md`, `infra/cloudflare/pulumi/resources/index.ts`, `vitest.config.integration.ts`, `vitest.config.d1.ts`, `vitest.config.do.ts`, `packages/core/src/adapters/cloudflare/{alarmSchedule,doStubs,identityDirectoryDurableObject,jobRunner,migrationGate,outboxRelay,payloadDigest,queueMessage,resetMailMaterials,rowRunner,rpcErrors,unitOfWork,userDataDurableObject,workers-runtime.d}.ts`, `packages/core/src/adapters/cloudflare/schema/{plan,userData,identityDirectory}.ts`, `packages/core/src/adapters/cloudflare/stores/{jobWriter,operationsStore,outboxWriter}.ts`, `packages/core/src/adapters/cloudflare/__tests__/{helpers,testWorker,schema.integration.test,payloadDigest.test}.ts`, `packages/core/src/adapters/cloudflare/serviceBindingRelayTrigger.ts`（削除。残存参照0件）, `packages/core/src/adapters/console/mailSender.ts`, `packages/core/src/adapters/d1/schema.ts`, `packages/core/src/adapters/d1/unitOfWork.ts`, `packages/core/src/adapters/d1/migrations/0001_drop_d1_outbox.sql`, `packages/core/src/adapters/d1/migrations/meta/_journal.json`, `packages/core/src/adapters/d1/migrations/meta/0001_snapshot.json`, `packages/core/src/adapters/d1/__tests__/{env.d,helpers,setup,occGuard.integration.test,unitOfWork.integration.test,userRepository.integration.test}.ts`, `packages/core/src/adapters/d1/__tests__/{idempotencyStore,outboxRepository}.integration.test.ts`（削除）, `packages/core/src/adapters/d1/repositories/{idempotencyStore,outboxRepository}.ts`（削除。残存参照0件）, `packages/core/src/application/delivery/{types,tuning}.ts`, `packages/core/src/application/delivery/__tests__/{jobKinds,tuning}.test.ts`, `packages/core/src/application/di/{serverCloudflare,types,secrets}.ts`, `packages/core/src/application/di/__tests__/queueContainer.test.ts`, `packages/core/src/application/di/env.ts`（削除）, `packages/core/src/application/di/__tests__/serverCloudflare.test.ts`（削除）, `packages/core/src/application/events/buildDecoder.ts`（削除）, `packages/core/src/application/ports/{idempotencyStore,outboxRepository,relayTrigger}.ts`（削除）, `packages/core/src/application/workers/**`（削除）, `packages/core/src/application/identity/eventDecoders.ts` と `__tests__/eventDecoders.test.ts`（削除。残存参照0件）, `packages/core/src/application/errors.ts`, `packages/core/src/application/execution/{unitOfWork,legacyUnitOfWork}.ts`, `packages/core/src/application/__tests__/helpers.ts`, `packages/core/src/application/identity/registerWithPassword.ts`, `packages/core/src/application/identity/__tests__/{identity.integration.test,loginWithPassword.test}.ts`, `packages/core/src/domain/common/event.ts`, `packages/core/src/domain/common/__tests__/event.test.ts`, `packages/core/src/domain/identity/passwordResetRequested.ts`, `packages/core/src/domain/identity/ports/mailSender.ts`, `packages/core/src/domain/identity/entity.ts`, `packages/core/src/domain/identity/__tests__/{entity.test,eventTypeRoster.test}.ts`, `packages/core/src/domain/identity/events.ts`（削除）
- スキップ: `.thread/51/**`（`plan.md` / `steps.md` / `adr.md` / `progress.md` / `testing.md` / `review/**` の全ファイル）— 計画・レビューの成果物であってコードではない。ただし AC 突き合わせと既出判定の材料として `plan.md` / `review/triage-keys.md` / `review/review-007-general.md` は読んでいる
</content>
</invoke>

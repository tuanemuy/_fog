# Round 2 修正方針

対象: PR #72（Issue #51）Round 2 の指摘 18 件（Blockers 1 / Warnings 17。観点間の重複はサマリー `review-002.md` の統合をそのまま採用。統合の当否は末尾「統合の見直し」に記載）。

判定内訳: fix 17 / wont-fix 1 / defer 1（W-015 を「`.tpl` の手順文」と「`wrangler deploy` 自体の未達」に分割したため行数は 19）/ うち要確認 1 / 台帳からの継承 1。

## 判定

| Key（ファイル:シンボル/カテゴリ） | 元ID | 判定 | 理由（一行） |
|---|---|---|---|
| `docs/test.md:46,50,61/docs-drift` | worker B-001 | fix | 本 PR が `include` / `setupFiles` を子 config へ移した結果、「新しいディレクトリを `include` に足せ」という指示自体が「どこでも走らない」を生む宛先を指している（同 PR は他2ドキュメントには陳腐化バナーを入れており内部で不整合） |
| `adapters/cloudflare/rowRunner.ts:claimRows/spec-conformance（`rowsWritten` 0行判定）` | adapter W-001 | fix | `spec/database/index.md` L28 が「0 行かどうかは `UPDATE ... RETURNING 1` の返り行で読む。`changes()` は第二候補、**課金単位である書き込み行数カウンタは使わない**」と名指しで禁じており、3箇所ともその唯一の材料になっている（実測: `SqlStorage.exec` は `SqlStorageCursor` を返し `toArray()` で結果行が読める。置換は1文のまま可能） |
| `adapters/cloudflare/rowRunner.ts:finalizeRow ほか/CAS 読み戻し` | adapter W-003 | fix | 完了・backoff・yield の3つが `owner_token` CAS の結果を捨てており、spec L470「完了も `WHERE key=? AND owner_token=?` の CAS で 0 行を『他が持っている』とみなす」の担保が実装に無い（W-001 と同じ `RETURNING 1` の形で閉じるので追加コストが実質ゼロ） |
| `adapters/cloudflare/payloadDigest.ts:canonicalPayloadDigest/schema-intent` | adapter W-002 | wont-fix | ADR-013 が既決。指摘の論点（`operations` に payload の正規形が行の生存期間ずっと残る／同期の非暗号学的ハッシュという選択肢）は ADR-013 が Consequences と選択肢 (2) で**逐語的に**weigh 済みで、覆すべき新事実が出ていない（JSDoc も storage の代償・2表の非対称・射程の差を既に書いている） |
| `application/execution/unitOfWork.ts:enqueueEvent/payload型拘束` | domain W-002 | fix | R1 で fix した `enqueueEvent/型安全` の**残り半分**。`DomainEventBase` の第2型引数が既定の `Record<string, unknown>` のままで、DOM-identity-046（payload に PII と秘密を載せない）を守る型もテストも0件（実測で任意 payload が通ることを確認済み）。型引数をイベント型そのものに変えるだけで行数は増えない |
| `domain/identity/ports/mailSender.ts:sendPasswordResetMail/spec逸脱` | domain W-001 | fix（要確認: 手段） | `spec/domains/identity.md` L667-676 が `to: Email`、ADR-004 が「**spec の signature どおり**定義し」と書いているのに実装は `to: string` で、逸脱の記帳が1文も無い。CLAUDE.md「文書化した規則にコードが追いついていないギャップは、閉じるか issue で追跡する — docs に記録しない」に対し今は何もしていない |
| `apps/web/app/worker/cloudflare/queueHandlers.ts:routingKey検証` | application W-001 | fix | `doStubs.ts` の JSDoc が `selectDurableObjectStub` の存在理由を「consumer が routing key の shape から名前空間を選ぶ」に置いているのに、実 consumer は `identityDirectoryStub` を直に呼び shape 検査が1つも走らない。Identity Directory は `allowInitialize: true` なので、bucket locator でない routing key が1件届くとその名前の bucket が v1 スキーマごと新規生成される（今日は到達経路が無いが、#38 の DLQ 再駆動と User Data イベント追加が同じ1行を通る） |
| `adapters/cloudflare/schema/plan.ts:MigrationJobSeed/kind roster` | application W-002 | fix | 実地確認: `spec/async/index.md` L35-36 は `reindex` / `migrate-bulk` の owner DO クラスを User Data と定めるが、`MigrationJobSeed.kind` は `Extract<JobKind, …>` 止まりで DO クラスに束縛されず、round 2 の新規テストが `IdentityDirectoryDurableObject` に `migrate-bulk` を差す**全数表に無い組み合わせ**を本番相当の期待値として固定している。`enqueueJob` 側だけ閉じて seed 側が開いている非対称（AC-22） |
| `adapters/cloudflare/rpcErrors.ts:rebuildRpcError/フォールバック` | application W-003 | fix | 実読で確認: `default` 分岐と `asSystemErrorCode` の既定値がどちらも `SystemErrorCode.DatabaseError` で、これは `callDurableObject` が「DO へ到達できなかった」に使うコードと同一。同じ PR が足した `UnclassifiedError` の説明（「分類できなかったものを `DatabaseError` に入れると調査がストレージ層へ向かう」）と `serializeRpcError` の JSDoc の断言（「ログだけで DO が落ちたか届かなかったかが分かる」）の両方に反する |
| `application/delivery/tuning.ts:dlqRetentionMs/運用値` | application W-004 | fix | `message_retention_period` の Cloudflare 既定は4日（345,600,000 ms）で、帯域外設定を誰も実行しなければ制約2本が**両方**破れる。JSDoc は「#38 の担当」までしか書いておらず、AC-17 の「暫定値が制約を満たす」が成立するのは宣言の世界だけであるという限界が1文も無い（CLAUDE.md「保証にはテストか型か、限界の併記」） |
| `adapters/cloudflare/durableObjectBase.ts:listQuarantinedEvents/jsdoc-accuracy` | adapter W-004 | fix | 索引は `(status, completed_at)` なので `ORDER BY completed_at ASC, id ASC` の第2キーは同値グループ内で temp b-tree を要する。`id` を足した判断は妥当だが、JSDoc は索引だけで解けると読める（R1 の `alarmSchedule.ts:JSDocの断定` と同種の是正） |
| `adapters/cloudflare/identityDirectoryDurableObject.ts:readTokenId/robustness` | adapter W-005 | fix | parse 失敗が `nothing-to-send` ではなく `SystemError` になり Queue retry を焼き切って DLQ へ落ちる。`outboxRelay.ts` は同じ「正規経路からは生まれない」条件に退路（backoff が受ける）を書いており、ここだけ退路が無い。応答種別が payload の形に依存しなくなるので列挙オラクル回避（R1 で fix 済み）とも揃う |
| `adapters/cloudflare/doStubs.ts:userDataStub ほか/dead-surface` | adapter W-006 | fix | 実測: `userDataStub` の本番呼び出し元は0件（テストは `__tests__/helpers.ts` に同名の別実装を持つ）、`QueueContainer.tuning` は `queueHandlers.ts` の2ハンドラとも読まない。AC-17 が求めるバリデーション発火は `createDeliveryTuning()` の呼び出しだけで達成されており、読み手に誤った期待が残る |
| `adapters/cloudflare/durableObjectBase.ts:migrationPlan/test-driven-production-code` | adapter W-007 | fix | 実読で確認: 差し替えるテストは `instance as unknown as { migrationPlan: … }` のキャスト経由なので `readonly` でも同じことができる。「テストのために本番の宣言を緩めた」という理由だけが残っている |
| `adapters/cloudflare/__tests__/unitOfWork.integration.test.ts:User Data の enqueueEvent/保証の未固定` | domain W-003 | fix | 「`TEventType` の既定 `never` が空配列だけを通す」が `spec/async/index.md` L45（User Data DO のイベント型0件が全数）を型で表現する唯一の主体なのに、既定を `string` に広げても何も赤くならない。同ファイルの `run` の型拒否テストが `@ts-expect-error` を持つのと非対称で、1行で閉じる |
| `apps/web/wrangler.{staging,production}.toml.tpl:17-19/deploy 手順文` | worker W-001（前半） | fix | 本 PR が新設した手順文が「完走する手順」に読める。**この手順文の新設は #51 の変更なので #51 の責任**。ADR-022 の Consequences に `wrangler deploy` への波及を1行足し、`.tpl` ヘッダに「request 側は現状 `wrangler deploy` が通らない（追跡: #NN。番号は Phase 5 で追記）」の但し書きを添える |
| `apps/web/package.json:14/AC-15 `wrangler` をソース entry に直接走らせる形（dev / deploy 双方）` | worker W-001（後半） | defer（**継承 +1**） | 台帳の `apps/web/package.json:14/AC-15 pnpm start` と**同一の根**であることを実測で確認（未解決モジュール3件が完全一致、state Worker 側は成功も一致）。ADR-022 の決着（TanStack Start の仮想モジュール・#51 以前からの事象）がそのまま及ぶ。Phase 5 の起票対象を `pnpm start` から「dev / deploy 双方」へ広げる |
| `README.md:55,81,126/docs-drift` | worker W-002 | fix | 本 PR 後、実際の配備手順は `.tpl` ヘッダと `.dev.vars.example` にしか無いのに、README の導線3箇所は当の PR が「ここのコマンドは存在しない」と宣言したドキュメントだけを指す。README 同期そのものは #38 だが、リンク先が「使えない」と書かれた以上、代替の導線を示すのは本 PR の責任（R1 の `README.md:79,107/docs-drift` と同じ論拠） |
| `vitest.config.do.ts:5-8 / testWorker.ts:15/comment-drift` | worker W-003 | fix | 実測: `testWorker.ts` は DO 2クラスの re-export と 404 の `fetch` しか持たず `queue()` ハンドラを持たない。`TestQueueContainer` はリポジトリ全体で参照0件（`testWorker.ts:15` の宣言のみ） |

### 台帳への再指摘の記録

| 台帳の Key | 再指摘 | 備考 |
|---|---|---|
| `apps/web/package.json:14/AC-15 pnpm start` | +1 → 1 | R2 worker W-001 後半。射程を `wrangler dev` から `wrangler deploy` へ広げる（判定は defer のまま継承） |
| `application/execution/unitOfWork.ts:enqueueEvent/型安全` | +1 → 1 | R2 domain W-002。R1 の fix で type 側だけが入り payload 側が残ったため、別 Key（`payload型拘束`）で新規審議した |
| `adapters/cloudflare/rowRunner.ts:275/正確性` | 0 | R2 adapter W-001 は**別の側面**。R1 は `pruneCompleted` が `rowsWritten` を**件数として返す**こと、R2 は `claimRows` / `requeueQuarantinedEvent` / `writeUpdatedOperation` が**0行判定の唯一の材料**にしていること。同じ根の家系だが Key が一致しないので新規として審議した |

### wont-fix / defer の根拠（詳細）

- **adapter W-002（`payload_digest`）**: ADR-013 は選択肢を (1) 正規化 JSON 文字列そのもの / (2) 同期実装の非暗号学的ハッシュ / (3) 同期 SHA-256 の3つで列挙し、(2) を「衝突時に `ConflictError` を取りこぼす（テストで捕まえにくい破れ）」を理由に却下している。指摘が「検討されていない」と書く選択肢は却下済みであり、指摘が挙げるコスト（`operations` に payload の正規形が残る）は ADR-013 の Consequences が「**正規形が行の生存期間ずっと storage に残る**。この非対称を JSDoc の限界に含める」と明示して受けたトレードオフそのもの。JSDoc（`payloadDigest.ts:1-25`）にもその3点（storage の代償 / `jobs` 側の 100 KB/文 の非対称 / 射程の差）が実際に書かれている。**新事実なし → 覆さない。**
  - ただし ADR-013 が weigh していない角度が1つある: 「payload に PII と再利用可能な秘密が無い」の論拠は `spec/async/index.md` の**`jobs.kind` 全数表の payload 欄**であって、`operations` の payload には対応する全数表が無い。#51 には `recordOperation` の本番呼び出し元が1つも無い（saga は #12 / #64）ので今日は無効な論点だが、**#12 / #64 への引き継ぎとして Phase 5 の Issue コメントに1文残す**。
- **worker W-001 後半（`wrangler deploy`）**: 実測で ADR-022 と同一原因であることを確認済み（下の「検証記録」）。恒久解（request Worker の deploy を `dist/server/wrangler.json` 経由へ切り替える）は #51 のスコープ外で、しかも実測ではその生成物の `configPath` がローカル `wrangler.toml` 固定なのでステージ別の名前と vars にならず、追加の手当てが要る。**起票は Phase 5、コード修正は #51 では行わない。**

### 検証記録（方針フェーズで実地確認したもの）

- **adapter W-001 / W-003**: `spec/database/index.md` L28（共通方針）が「課金単位である書き込み行数カウンタは使わない」と名指しで禁じ、L470 が claim / 完了の CAS 形と 0 行の意味を定める。正しい読み戻し手段は `sql.exec("UPDATE … RETURNING 1", …).toArray().length`（`@cloudflare/workers-types@4.20260702.1` の `SqlStorage.exec` が `SqlStorageCursor<T>` を返し、`toArray()` / `one()` / `[Symbol.iterator]` で結果行を読めることを型定義で裏取り済み）。**現在のコードが CAS 敗北を実際に見逃すか: No** — 単一 DO の Alarm は再入されず、`rowsWritten` の「0 ⟺ 一致行なし」も今日は成立する。是正の論拠は「今壊れている」ではなく「spec が名指しで禁じた材料に分岐が乗っており、規約の担保が実装に無い」ことである。
- **worker W-001**: `apps/web` で `wrangler deploy --config wrangler.toml --dry-run` を実行して**再現**（`#tanstack-router-entry` / `#tanstack-start-entry` / `tanstack-start-manifest:v` の3件が `Could not resolve`）。`wrangler.state.toml` 側は成功（54.70 KiB、`EVENTS_QUEUE` 認識）。ステージ `.tpl` をダミー値でレンダリングしても同じ3件で落ちる（`main` が同一）。`deploy:*` は `vite build` の後に**成果物を無視して**ソース entry を wrangler に再バンドルさせる形。ADR-022 の記録と未解決モジュール3件・state 側成功が完全一致するので**同じ根**。

## 要確認（メインの裁定を仰ぐ）

- **`MailSender.sendPasswordResetMail` の第1引数（domain W-001）** — (a) `to: Email` へ戻し、consumer（`queueHandlers.ts`）で `Email.create(materials.to)` を1回通す: spec L667-676 と ADR-004 の文面どおりになり、CLAUDE.md「branded types は structured clone を越えないので値オブジェクトは境界で再構築する」とも整合する。代償は挙動変更で、復号済みの保存アドレスが不正だった場合に `Email.create` が throw → Queue retry 焼き切り → DLQ になる（今は provider へそのまま渡って provider が弾く）。(b) `to: string` を維持し、**spec と異なる形を選んだ理由をポートの JSDoc に1文**残したうえで ADR-004 の Decision の文面を実態へ直す: 挙動は変わらないが、ADR と実装の食い違いを ADR 側を動かして閉じることになる。**推奨: (a)。** ドメインポートが宛先の形を1つも保証しない状態のまま #12 が唯一の主体（URL 組み立てとメール送信）になるコストを #12 側で払わせる形になり、ADR-004 が「spec の signature どおり」と書いた意図とも逆になる。(b) を採る場合でも ADR-004 の追記は必須。

## 実行計画

依存:

- **単位5 は単位3 の後**（裁定が (a) なら `queueHandlers.ts` の consumer 本体に触れるため。同じファイルを2単位が同時に持たない）
- **単位8 は単位7 と独立**だが、どちらも「追跡 Issue 番号は Phase 5 で追記」という同じ穴を残すので、文言を揃える（`.tpl` ヘッダ / README とも `#NN` のまま置く）
- 残る 単位1 / 2 / 3 / 4 / 6 / 7 / 8 は並列で走らせてよい

### 単位1: DO 内部機構の CAS 読み戻し・kind 束縛・宣言の是正
- 指摘: adapter W-001、adapter W-003、application W-002、adapter W-004、adapter W-005、adapter W-007（6件）
- ファイル: `packages/core/src/adapters/cloudflare/rowRunner.ts`, `.../stores/operationsStore.ts`, `.../stores/jobWriter.ts`, `.../durableObjectBase.ts`, `.../identityDirectoryDurableObject.ts`, `.../schema/plan.ts`, `.../schema/userData.ts`, `.../schema/identityDirectory.ts`, `.../__tests__/durableObject.integration.test.ts`（9件）
- 要点: 0 行判定を `UPDATE … RETURNING 1` の返り行の有無へ揃え（`claimRows` / `requeueQuarantinedEvent` / `writeUpdatedOperation`）、`releaseWithBackoff` / `releaseForNextWakeUp` / `finalizeRow` も同じ形で読み戻して 0 行を `logger.warn` に落とす。`MigrationStep` / `MigrationPlan` / `MigrationJobSeed` を owner の kind union で型引数化し、`IDENTITY_DIRECTORY_MIGRATION_PLAN` が seed を持てなくする（該当テストは `initialiseUserData` を使って User Data DO へ移す）。`migrationPlan` を `protected readonly` へ戻して JSDoc からテストを理由にした一文を落とす。`listQuarantinedEvents` の JSDoc を「`completed_at` は索引で解け、同値グループ内の `id` だけがソート」へ。`readTokenId` の `JSON.parse` 失敗を `null` に落として `nothing-to-send` に合流させる。

### 単位2: イベント payload の型拘束と負のコントロール
- 指摘: domain W-002、domain W-003（2件）
- ファイル: `packages/core/src/application/execution/unitOfWork.ts`, `packages/core/src/adapters/cloudflare/unitOfWork.ts`, `packages/core/src/adapters/cloudflare/__tests__/unitOfWork.integration.test.ts`（3件）
- 要点: `CommonUnitOfWorkContext<TKind, TEvent extends DomainEvent = never>` + `enqueueEvent(drafts: readonly EventDraft<TEvent>[])` へ型引数をイベント型そのものに変える（`never` は distributive conditional で潰れるので User Data 側の「空配列だけ」は保たれ、Identity Directory 側は `PasswordResetRequestedEvent` で payload の2項目が型で閉じる）。User Data のコンテキストに対する `// @ts-expect-error` 付き `ctx.enqueueEvent([draft("x")])` を1行足す（`run` の型拒否テストと同じ形）。

### 単位3: consumer の routing key 検証・RPC エラー分類・不要な公開面
- 指摘: application W-001、application W-003、adapter W-006（3件）
- ファイル: `apps/web/app/worker/cloudflare/queueHandlers.ts`, `apps/web/app/worker/cloudflare/__tests__/queueHandlers.integration.test.ts`, `packages/core/src/adapters/cloudflare/doStubs.ts`, `packages/core/src/adapters/cloudflare/rpcErrors.ts`, `packages/core/src/application/di/serverCloudflare.ts`（5件）
- 要点: consumer で routing key の shape を検査してから RPC を打つ（`DIRECTORY_LOCATOR` を通すか `selectDurableObjectStub` を使う。外れは未知 type と同じ `retry()` 処分）。`rebuildRpcError` の `default` と `asSystemErrorCode` の既定値を `SystemErrorCode.UnclassifiedError` へ倒す（`callDurableObject` の到達不能側は `DatabaseError` のまま）。`userDataStub` は #64 まで落とす（テスト側は `__tests__/helpers.ts` の実装をそのまま使う）、`QueueContainer.tuning` は「宣言値の検証を factory で発火させるために構築し、ハンドラは読まない」を JSDoc に1文。

### 単位4: 運用値の限界の明記
- 指摘: application W-004（1件）
- ファイル: `packages/core/src/application/delivery/tuning.ts`, `.thread/51/progress.md`（2件）
- 要点: `dlqRetentionMs`（または `createDeliveryTuning`）の JSDoc に「プラットフォーム既定は4日で、その値では下の2本の制約はどちらも成立しない。`wrangler queues create/update --message-retention-period-secs` の実行は任意ではなく必須」を1文。同じ文を `.thread/51/progress.md` の #38 引き継ぎ一覧にも残す。

### 単位5: `MailSender` の signature（裁定後・単位3 の後）
- 指摘: domain W-001（1件）
- ファイル: `packages/core/src/domain/identity/ports/mailSender.ts`, `packages/core/src/adapters/console/mailSender.ts`, `apps/web/app/worker/cloudflare/queueHandlers.ts`（裁定 (a) のときのみ）, `.thread/51/adr.md`（裁定 (b) のときのみ）（2〜3件）
- 要点: 裁定 (a) なら `to: Email` に戻し consumer で `Email.create(materials.to)` を通す（dev アダプターの引数型も追随）。裁定 (b) なら `string` を選んだ理由をポートの JSDoc に1文残し、ADR-004 の Decision の文面を実態へ直す。**どちらでも「無言の逸脱」は残さない。**

### 単位6: テスト実行構成のコメントと名残
- 指摘: worker W-003（1件）
- ファイル: `vitest.config.do.ts`, `packages/core/src/adapters/cloudflare/__tests__/testWorker.ts`（2件）
- 要点: コメントから "and hosts the queue handlers" を落とし、`main` が要る現に成立している理由（`runInDurableObject` が同一 isolate のインスタンスを返す）だけを残す。参照0件の `TestQueueContainer` を削除する。

### 単位7: docs 同期
- 指摘: worker B-001、worker W-002（2件）
- ファイル: `docs/test.md`, `README.md`（2件）
- 要点: `docs/test.md` の L46 / L50 / L61 を新構成へ（`include` は `vitest.config.d1.ts` / `vitest.config.do.ts` の各プロジェクトが持ち、新しいディレクトリは**どちらのプロジェクトか**を選んで追加する / `setupFiles` は d1 プロジェクトのみ / タイムアウトは該当プロジェクトの config）。L11 / L13 / L21 / L63 / L79 の削除済みモジュール名を現存物（`payloadDigest.test.ts` / `outboxRelay.integration.test.ts` / `jobRunner.integration.test.ts` など）へ差し替える。README の L55 / L81 / L126 に「現行の手順は `apps/web/wrangler.<stage>.toml.tpl` のヘッダと `apps/web/.dev.vars.example` を見る。`docs/runtime_cloudflare.md` は #38 で書き替わるまで D1 期の記述」を添える。

### 単位8: deploy 手順の但し書きと ADR-022 の射程
- 指摘: worker W-001（前半）（1件）
- ファイル: `apps/web/wrangler.staging.toml.tpl`, `apps/web/wrangler.production.toml.tpl`, `.thread/51/adr.md`（3件）
- 要点: ADR-022 の Consequences に「同じ未解決は `wrangler deploy` にも及ぶ（request 側のみ。state 側は dry-run 成功）」を1行追記し、Phase 5 の起票対象を「`wrangler` をソース entry に直接走らせる形（dev / deploy 双方）」へ広げる。両 `.tpl` の手順文に「request 側は現状 `wrangler deploy` が通らない（追跡: #NN）」の但し書きを添える（番号は Phase 5 で追記）。

## 統合の見直し（サマリーの重複統合について）

- サマリーの統合はすべて妥当。Round 2 は観点間の重複が少なく、1指摘 = 1観点で、分割が要ったのは W-015 だけ。
- **W-015 は判定が割れるので実行時に2つに分ける**: 「本 PR が新設した `.tpl` の手順文」は #51 が作った状態なので fix、「`wrangler deploy` がソース entry で通らないこと」は ADR-022 が決着済みの既知事象なので defer。同じ ID のまま1つの判定に畳むと、片方だけ直したことが台帳から読めなくなる。
- **W-001 と W-002（`rowsWritten` / CAS 読み戻し）は原因が同じ**「条件付き `UPDATE` の一致行数を読む手段」なので、単位1 では1つの読み戻しヘルパーで両方を直すのが自然（3箇所 + 3箇所が同じ形に揃う）。
- **W-007 と W-013 は `durableObjectBase.ts` の同じ宣言行**（`protected migrationPlan: MigrationPlan`）に当たるので、必ず同じ単位で扱う。

# 実装計画 — Issue #38: [docs] Durable Objects 構成のドキュメントとセキュリティ・運用手順を更新する

**Issue:** #38
**作成日:** 2026-08-24（レビュー1周目を反映して改訂）
**規模:** 通常
**実装方針:** steps.md

---

## 目的

`docs/runtime_cloudflare.md` を 13 行のスタブから現構成（request / state の2 Worker + DO ローカル Outbox + Alarm relay + request Worker の Queue consumer / DLQ）の運用 runbook へ書き切り、`spec/` が「実体は運用設計が定める」として本 Issue へ委ねている箇所を**全数で閉じる**。

**「全数」は検証可能な形で持つ。** `spec/` に literal `#38` は0件で、委任は「実体は運用設計が定める」という脱番号化された形なので、機械的なゲートでは追えない。したがって**委任元（ファイル:行）→ 対応 AC の対応表を `research.md` に置き**（ステップ1(7)）、**全行が埋まっていることをステップ10 で確認する**（AC-41）。件数を宣言だけで書かない。

**本 Issue は `[docs]` であり、委任の大半は「定める / 確定させる / 記録する」を求めている。したがって成果物の中心は runbook であり、コード変更は「記録だけでは受け入れ条件が満たせないもの」に限る。** 線引きの規則と、その規則が operator 到達経路に当たったときの結論は ADR-001 / ADR-015。

## 前提の訂正（Issue 本文・コメントより現物が優先する）

計画の出発点として次を確定させる。詳細と根拠は research.md。

- **`.adr/002` / `.adr/013` は存在しない**（`b928d1c` で台帳ごと削除）。runbook の根拠は `spec/async/index.md` / `spec/database/index.md` / `spec/rotation/index.md` / `spec/recovery/index.md` の4本
- **`[exports.*]` は現行ツリーに存在しない。** state config は `[[migrations]] tag = "v1"` + `new_sqlite_classes` で、`wranglerConfig.test.ts` がその形をピン留めしている。Issue コメント1 の「訂正」は現物と食い違うので**採らない**
- **`main` に「経路分け」は無い。** ローカル2ファイルも `.tpl` 4ファイルも**すべてソースエントリを指す**（`wrangler.staging.toml.tpl:37` / `wrangler.state.staging.toml.tpl:10` ほか）。request 側がソースエントリを指していることは **#73 でデプロイが落ちる原因そのもの**であり、`.tpl` のヘッダ自身がそう書いている。Issue コメント1 の「`main` は経路で分ける」は採らない
- **`pnpm dev:state` は存在しない**（state Worker は `auxiliaryWorkers` か `start:cf` の2つ目の `-c` でのみ起動）
- **`pnpm start` は今日も起動せず、request Worker はデプロイもできない**（TanStack Start の仮想モジュールを `wrangler` が解決できない。追跡 #73）。`deploy:<stage>:state` は通る
- **3階層の上限の spike は本 Issue でも成立しない**（`jobs.kind` の handler 登録が今も0件）。ADR-008 の導出で確定させる
- **ドキュメント側スコープは `docs/runtime_cloudflare.md` と `README.md` の2本**（`docs/backend_implementation_example.md` は #51 が改訂済み）
- **D1 の残骸の撤去は #79 が持っている。** 本 Issue は runbook で「D1 は復活しない / binding は残るが読み手は無い / 撤去は #79」と書くまで（ADR-018）

## スコープ

### 含まれるもの

runbook（`docs/runtime_cloudflare.md` の全面書き下ろし）と `README.md` の同期に加えて、次の3群が runbook 以外への**判断を要する**変更である。

**3群のほかに、事実誤りの JSDoc 訂正がある。これはどの群にも属さず、見つけた時点で直す**（`apps/web/app/worker/cloudflare/state.ts` の `fetch` ハンドラの記述がこれに当たる）。**条件は「export も挙動も型も動かさず、現物と1対1で照合できる事実の訂正であること」**で、これを満たすものは群を1つ起こすほどの判断を要さない。満たさないものは3群のどれかに入れるか、スコープ外である（ADR-035）。

| # | 変更 | ADR-001 の条件の当たり方 |
|---|---|---|
| C1 | Alarm 再武装の4本を索引の seek にする（`schema/plan.ts` の索引定義2行 + `alarmSchedule.ts` の runnable 側2本への冗長述語 + `schema.integration.test.ts:51-53` のコメント訂正 + EQP テスト。**`INDEXED BY` は使わない**。ADR-020） | #51 が本 Issue へ明示的に渡した判断。runbook の Alarm 章と運用値章が、この判断が済むまで書けない。**同じ断定が `schema.integration.test.ts` のコメントにもあり、片方だけ直すと残る**（3周目 arch S-003） |
| C2 | 運用値を確定形にする（`delivery/tuning.ts` / `identity/tuning.ts` / `delivery/types.ts` の JSDoc、統合テストのコメント2件）。**値は1つも動かさない**（ADR-019 で `dlqRetentionMs` の値上げを撤回したので `.tpl` 2本は対象外） | 受け入れ条件4 の「確定している」は、コードが自ら「provisional」「実体は #38」と書いている状態と両立しない |
| C3 | spec の最小訂正4点（lease 側の索引定義セル2つ / 断定2箇所に runnable 側だけの条件を並記 / spike の記述 / 索引形の検証手段の注記と判定点の数）。**これは着手時点の契約であり、最終範囲ではない** — レビュー中に ADR-029 が5点目（`spec/database/index.md:1027` / `:1030` / `:471`）、ADR-030 が6点目（`spec/usecases/identity.md:11`）を足して**6点・5ファイル**になった。**最終範囲の正本は ADR-030 の Consequences（宣言形は ADR-034 が改めた）であり、この行は据え置く** | C1 で実測と断定が入れ替わるため。**セルと文の書き替えだけで、行を1つも足さない。全数列挙・全数表・制約2本のいずれも伸ばさない** |

### 含まれないもの

- **operator HTTP 到達経路（`/__operator/*` + bearer + 監査ログ）の実装** — 設計を runbook に書き切り、実装は Phase 5 で起票する新 Issue（ADR-015）
- **maintenance RPC 2本（`read-delivery-backlog` / `delete-quarantined-event`）の実装** — 名前と契約を runbook で確定させるところまで。実装は上と同じ Issue（ADR-016）
- **`spec/database/index.md` の operator 専用 maintenance 経路の全数列挙を伸ばすこと** — 新設エントリを実装しない以上、伸ばす理由が無い（#51 が意図的に避けた変更を本 Issue でも行わない）
- **#21 のデプロイワークフロー整備 / #22 の可観測性 / #23 の DLQ 滞留の能動通知 / #24 の CI 事前検知** — Issue のスコープ外節どおり
- **#15 のデータエクスポート機能そのものの実装、および1回のエクスポートの総バイト数上限の数値確定** — 本 Issue は上限の**導出規則**の確定まで（ADR-013）
- **発信元単位のレート制限の実装**（#18）— 何を置くかの記録まで（ADR-012）
- **#58 の P-001 差し戻し条件の改訂** — バケット共有 DO の占有時間の計測と記録だけ行い、判断は行わない（ADR-014）
- **#73 の修正**（request Worker の bundling / `pnpm start`）— 限界として runbook に記録するだけ
- **D1 の撤去、Pulumi の D1 コメント是正、per-stage の D1 スクリプト名の是正** — すべて **#79** の持ち分（ADR-018）
- **`list-poisoned-jobs` / `requeue-poisoned-job` / `delete-poisoned-job` の実装** — #74。本 Issue は件数上限・カーソル形式・`delete-poisoned-job` の名前と契約を runbook で確定させるまで（ADR-005 / ADR-006。**確定させるところまでは本 Issue のスコープ内であり、AC-38 が担保する**）
- **DLQ ハンドラの設計変更（retain 側へ変える / pull consumer にする）と `spec/async/index.md` の「DLQ の再駆動」の保証の改訂** — 本 Issue は乖離を実測で検出し、`dlqRetentionMs` の値上げを撤回し、追跡 Issue を起票するまで（ADR-019）。**runbook には乖離そのものを書かず、実体3値と Issue 番号だけを書く**
- **`purge-user-mappings` / `list-bucket-user-ids` / ローテーション4エントリ / `rotate-encryption` 起動の実装** — それぞれ #67 / #74
- **PITR 必須ステップを実行する手段の実装** — 対象の表（`session_epoch` / `ai_client_connections` / `password_reset_tokens`）が未実装。手順を書き、実体は `なし（#NNN）` として記録する
- **`docs/backend_implementation_example.md` / `docs/test.md` の改訂** — #51 が改訂済みで受け取るものが無い
- **`CLAUDE.md` の broad `try / catch` の許可箇所リストの整理** — #76 の持ち分（arch S-004）
- **`spec/rotation/index.md` が委ねる運用実体** — 移送の実行前承認・実行監査の様式・チャンクサイズ（`:52`）/ 両ローテーションのデプロイ順序の手順化（`:157`）/ 両鍵の同時漏えい時の順序の選択と手順（`:159`）/ ローテーション直後に旧 bucket 宛のリンクが死ぬことの告知（`:16`）/ ローテーション maintenance 経路の到達制御・実行前承認・監査（`:198`）は、**すべて #67 が受け取る。** 本 Issue は maintenance 経路の全数表にローテーション4エントリを載せるところまで（ADR-023）。**`spec/rotation/index.md:205`（PITR で復元した bucket の checkpoint は無効として扱い、移送を再駆動してから退役を判定する）だけは本 Issue に残す** — PITR 手順の一部であり、落とすと漏えい鍵の退役判定が安全側に倒れない。非対称の理由は ADR-023
- **`rowRunner.ts` の claim クエリの索引選択を直すこと** — `spec/database/index.md:457` / `:1026` の「claim は `jobs_runnable_idx` で絞り込む」が現状偽である（実測。ADR-021）。閉じるには `rowRunner.ts` の変更が要り ADR-001 の線の外なので、**別 Issue で追跡する**（progress.md 起票候補6番）。本 Issue は実測形を運用値の材料として runbook に書くまで（AC-40）

## 受け入れ基準

「対応ステップ」欄は steps.md の現行番号を指す。**steps.md の番号を動かしたらこの表も動かす。**

| # | 基準（検証可能な形で） | 由来 | 対応ステップ |
|---|---|---|---|
| AC-1 | `docs/runtime_cloudflare.md` が request / state の2 Worker + DO ローカル Outbox + Alarm relay + request Worker の Queue consumer / DLQ の構成で書かれ、**独立した relay / consumer / pruner / dlq Worker は存在しない**と明記されている | 受け入れ条件1 / 対応項目1 | 7 |
| AC-2 | `docs/` 配下**全4ファイル**に D1 era の記述が正本として無いことを、**英語の実在形の検出語**（`processed_events` / `relay worker` / `pruner` / `dlq worker`）で確認し、**現存する D1 アダプターについての正当な記述**（`docs/test.md` の D1 テストプロジェクトの記述と `docs/backend_implementation_example.md` の D1 アダプターの言及）を**具体名つきのホワイトリストとして根拠つきで runbook に記録**している | 受け入れ条件1 / 対応項目8 / 2周目 coverage S-002 | 7, 10 |
| AC-3 | 同ファイル冒頭の「#38 が runbook を書く」という警告文と索引表が外れている | コメント4 | 7 |
| AC-4 | 設定ファイル6本（ローカル2 + `.tpl` 4）が列挙され、**4本の `.tpl` はいずれもソースエントリを指す**（`main` に経路分けは無い）こと、`[[migrations]] tag = "v1"` + `new_sqlite_classes` の運用、**`[exports.*]` を採らない理由**（`[[migrations]]` と排他で一方通行、`wranglerConfig.test.ts` がピン留め）が書かれている | 対応項目1 / コメント1 / S-009 | 7 |
| AC-5 | Queue の provisioning が書かれている — Queue 1本 + DLQ 1本、**producer binding は state Worker 側**、**consumer / DLQ binding は request Worker 側**、Pulumi が provision するもの（Zone / D1 / Queue 2本）と**しないもの**（DO namespace）が区別されている | 対応項目1（P-003） | 7 |
| AC-6 | deploy 手順が書かれている — Before first deploy の6手順、**state → request の順**、`deploy:<stage>:all` の連鎖、**#73 により request Worker は今日デプロイできない**、スキーマを進めるリリースは**ロールバック不可**。**「デプロイ前手順（今日実行できる）」と「デプロイ後にしか意味を持たない手順」が節見出しで分かれている**。さらに**デプロイの帰結が、機構ごとに書き分けられて2句ある** — (a) **ロールバック（および state Worker 自身の版の伝播窓）**では DO の `schema_version` が**その DO 自身のコードの** `targetVersion` を超えるため migration ゲートが `SystemError` を返し、送信材料 RPC を叩けなくなった publish 済みメッセージが retry を焼き切って DLQ へ落ちる、(b) **前進デプロイの state → request のスキュー**では、先に上がった emitter がこのビルドの知らない `event.type` を publish しうるため、古い consumer が routing できず `retry()` → DLQ になる。**どちらも復旧手段は無く、利用者の再依頼が唯一の出口である**（実体を書くだけで、spec との乖離は書かない。ADR-024 → **機構は ADR-031 が差し替え**） | 対応項目1（P-003）/ 対応項目2 / 受け入れ条件7 / 2周目 arch S-003 / 3周目 coverage P-001 | 7 |
| AC-7 | **end-to-end の配送は1箇所で観測できない**ことが明示され、operator 導線が DO 側と Queue 側の2つに分けて書かれ、**発行元 DO へ ack を書き戻さない**ことが理由として書かれている | 受け入れ条件2 / `spec/async/index.md:170` | 7 |
| AC-8 | `quarantined` の一覧・再駆動・**明示削除**が手順として書かれ、明示削除の口が **`delete-quarantined-event` という名前・1 RPC = 1 行・`WHERE id = ? AND status = 'quarantined'`・`{ deleted: boolean }`・`rearm()` しない**という契約で確定し、**未実装であること・実装を受け取る Issue 番号・現状の代替手段が無いこと**が並記されている。あわせて**一覧側の確定内容**が書かれている — `list-quarantined-events` の**件数上限 50**・**カーソル形式**（`(completed_at, id)` の keyset。オフセットを採らない理由は一斉隔離中に行が減ると残りを飛ばすこと）・**一斉隔離時のページングの回し方**（AC-38 の `poison` 側と同型） | 受け入れ条件2 / 対応項目2 / ADR-006 / ADR-016 / 3周目 coverage S-001 | 6, 7 |
| AC-9 | Outbox backlog（`status IN ('pending','publishing')` の件数と最古 `created_at`）の観測が **`read-delivery-backlog` という名前・読みのみ・返す3値・`quarantined` を数えない**という契約で確定し、**migration ゲートの対象である（fail-closed の DO ではこの RPC 自体が `SystemError` を返す）**と一義に書かれ、**未実装であること・実装を受け取る Issue 番号・現状の代替手段が無いこと**が並記されている | 対応項目2 / #51 引き継ぎ6 / ADR-016 / 2周目 arch S-002 | 6, 7 |
| AC-10 | DLQ の章の実体が **`なし`** として書かれ、**DLQ ハンドラが全メッセージを無条件に ack すること**（`queueHandlers.ts` の `handleDlqBatch`）を根拠に、**「DLQ にメッセージが滞在する」も「DLQ を再駆動する」も実体として存在しない**と明記されている。得られるのが**ログ1行（`event.id` と `type` だけ）**であること、**落ちる典型的な契機（スキーマを進めるデプロイのスキュー期間）**、**DLQ に落ちた時点で何が失われ何が残るか**、**`published` になっているので DO 側からも回収できない**ことが書かれ、**追跡 Issue 番号**が添えられている。**再駆動があるかのような手順が1つも書かれていない**。契機の記述は**章4（デプロイ）と1箇所で共有し、他方から相互参照する**（同じ事実を2箇所で育てない。ADR-024） | 受け入れ条件2 / 対応項目2 / ADR-019 / ADR-024 / 2周目 arch P-001 / 3周目 coverage P-001 | 1, 6, 7 |
| AC-11 | **DLQ への到達制御**が定められ、`(event.id, owner_token)` が宛先と生リセットトークンを引ける持参人証であることが理由として書かれている。**メッセージ自体は即 ack で消えるがログ行は残る**ので、到達制御の対象にログの読み手が含まれることが書かれている | 受け入れ条件3 / 対応項目2 / ADR-019 | 7 |
| AC-12 | **operator 到達経路の設計**が runbook にあり、(a) 経路の名前と形、(b) 到達制御の方式（**Cloudflare Access / 専用ホスト名 + routes 分離 / bearer 秘密の3案を評価した結果**）、(c) 監査ログの要件（載せる4項目と載せないもの）、(d) 公開するエントリの範囲、(e) **未実装であること・実装を受け取る Issue 番号・現状の代替手段が「存在しない」こと** — の5つが揃っている | 対応項目2 / `spec/database/index.md:924` / ADR-015 / arch P-010 | 6, 7 |
| AC-13 | **監視項目**として、`quarantined` と `poison` が prune 対象外で自動では減らずストレージが増え続けること、**Identity Directory DO はバケット共有なので逼迫が同 bucket の全ユーザーに及ぶ**ことが書かれている | 対応項目2（P-003） | 7 |
| AC-14 | **配送の運用値の制約2本**を満たす実値が確定し、`createDeliveryTuning` の検証を通る。「制約は2本で全数」「スロットル窓はその外側の別の1本」という spec の全数宣言を壊していない | 受け入れ条件4 / `spec/async/index.md:121,130` | 5, 7 |
| AC-15 | **`DELIVERY_TUNING_DEFAULTS` と `IdentityTuning` の全フィールド**が確定根拠つきで runbook の全数表にある。**読み手がまだコードに無い値**（スロットル窓 / エクスポート上限 / レート制限）は置き場所（モジュール・型・フィールド名）と受け取る Issue が明記されている。**観測できない帯域外設定3つ**（DLQ の `message_retention_period` / `queueMaxRetryPeriodMs` の実挙動 / WAF）が1箇所に集められ、**`message_retention_period` が縛るのは未配送分であって DLQ 滞在時間ではない**という限界が並記されている | 受け入れ条件4 / 対応項目3 / S-008 / arch S-006 / ADR-019 | 1, 5, 7 |
| AC-16 | スロットル窓について、**長さと窓行の `expires_at` の猶予**の両方が確定値で書かれ、**単一の設定値を2層が読む（2箇所に別々の定数を置かない）**という規則と置き場所が書かれている | 対応項目3（P-003）/ ADR-013 | 7 |
| AC-17 | エクスポート上限は、**数値ではなく導出規則が確定**しており、**数値の確定が #15 に帰属する**ことが runbook に書かれている | 受け入れ条件4 / ADR-013 / P-005 | 7 |
| AC-18 | 1クエリの結果セット合計サイズ上限が、**「実測不能・出典は公式ドキュメント・この値に依存する設計は現時点で無い」**として運用値の全数表に1行ある | コメント1 §3 / S-001 | 7 |
| AC-19 | `delivery/tuning.ts` / `identity/tuning.ts` / `delivery/types.ts` から「provisional」の自称と literal `#38` が消え、**導出であって実測ではない**という限界と再測定の条件が代わりに書かれている。**値は1つも動いていない**（`dlqRetentionMs` は 600,000 のまま。`.tpl` 2本は無変更で `wranglerConfig.test.ts` が緑のまま） | ADR-008 / ADR-019 / 受け入れ条件4 | 5 |
| AC-20 | Alarm 再武装の4本が `EXPLAIN QUERY PLAN` で**それぞれ目的の索引名**（`jobs_runnable_idx` / `jobs_lease_idx` / `outbox_runnable_idx` / `outbox_lease_idx`）**を選ぶ**ことをテストが確認する。テストは**ステップ4 より前に追加され、4本とも落ちることを確認してある**。テストは `schema/plan.ts` が張る現物の DDL に対して回るので、**索引の削除・改名・部分述語の変更・冗長述語の削除のいずれでも落ちる**（(b') では索引欠落時に例外が上がらないので、これが唯一の検知手段である）。`alarmSchedule.ts` の "Limit: none of the four is a seek" が削除され、**`INDEXED BY` が1つも入っていない** | #51 引き継ぎ3 / ADR-020 / arch P-002・P-003 | 1, 3, 4 |
| AC-21 | `spec/database/index.md:458` / `:565` の lease 側の索引定義セルが `(status, lease_until)` へ更新され、**索引一覧の行数は変わっていない**。索引の断定3箇所（`spec/database/index.md:517` / `:1032` の索引利用表の再武装行 / `spec/inventory/adapter.md:167` の `ADP-outbox-relay-001`）が、**runnable 側2本にだけ条件を並記した形**（部分索引の述語を構文的に満たす形で書く必要がある）になっており、**lease 側2本には条件が書かれていない** | ADR-020 / ADR-017 / arch P-002・P-003 | 2 |
| AC-22 | `spec/database/index.md:480` の3階層の上限の「値は実装が spike で出して運用設計が確定する」が、**spike の成立条件（`jobs.kind` の handler が1つ以上）と、それまでの値がプラットフォーム上限からの導出であること**を書いた形へ訂正されている | ADR-008 / arch P-005 | 2 |
| AC-23 | `SESSION_SECRET` / メール provider の秘密を含む**秘密の帰属表**があり、生成・設定コマンド・**配布範囲（どの Worker に属するか）**・ローテーション方針が揃っている。**DO の中から出ない鍵と request Worker 側の写像鍵が区別**され、**この表が全数ではないこと**（3本目の導出鍵は #12、previous keyring と鍵コミットメントは #67、`worker-configuration.d.ts` が宣言する帰属未定義の2本）が並記されている | 受け入れ条件5 / 対応項目4 / S-007 / arch S-005 | 7 |
| AC-24 | **Queue メッセージをログへ出さない**（載せてよいのは `event.id` と `type` まで）/ **DLQ を外部の監視基盤・ログ集約先へ転送しない** の2条が運用ルールとして書かれ、`owner_token` の明示的例外の代償であることが書かれている。**2条が守られていることの確認方法**（レビュー観点と、**実行できる grep のコマンド**）が並記されている | 受け入れ条件6 / 対応項目5 / 2周目 coverage P-004 | 7 |
| AC-25 | **保証範囲は「載らない・永続化されない」であって「DO の境界を出ない」ではない**ことが書かれ、consumer 側のログ方針を緩める根拠に使わせないと明示されている | 対応項目5 / `spec/async/index.md:61` | 7 |
| AC-26 | **DO の ID / routing key に生メールアドレス・SSO subject を使わない**という規則と、**それが守られていることの確認方法**（レビュー観点と、実行できる grep のコマンド）が書かれている | 対応項目5（P-003） | 7 |
| AC-27 | DO の schema lazy migration・失敗時の再実行・ロールバック不可の宣言、**未配備のあいだは v2 を新設せず初回バージョンを拡張する規則**、**ローカル DO 状態の破棄手順**（`rm -rf apps/web/.wrangler/state`。**索引定義を変えたときはこれが必須である**こと）が書かれている | 受け入れ条件7 / コメント6 / ADR-020 | 4, 7 |
| AC-28 | **DO 内データの確認方法**が書かれている — ローカルは `apps/web/.wrangler/state/v3/do/<script>-<ClassName>/<hash>.sqlite` を直接読む。**各ファイルは miniflare が張る `__miniflare_do_name (id, name)` を持ち、`idFromName` に渡した locator をそのまま保持する**（実測: `dir:g1:b14` / userId そのもの）ので、**ディレクトリを全走査すれば hash → locator の逆引き表が作れる**。runbook にはそのコマンドを載せる。**限界は本番側にある** — ファイルに触れる手段が無く、得られるのは `read-schema-version` が返す1値だけである。さらに**ファイルが `__miniflare_do_name` しか持たない状態がありうる**こと（DO が作られただけで migration ゲートを通っていない）と、業務表・索引を確認するには**ゲートを通す操作まで踏む必要がある**ことが並記されている（ADR-022） | 対応項目1（P-004）/ 3周目 arch P-002 | 1, 7 |
| AC-29 | Alarm の挙動（1 DO 1本が relay パスと jobs パスを多重化し、各パスが独立した件数上限を持つ）、**期限処理が遅延・重複したときの確認方法**（何を見れば遅延と判別できるか / 重複は at-least-once の帰結であって異常ではないこと / ローカルで観測する手順と本番で観測できないこと）、**fail-closed で止まっている DO の検知とその限界**（横断発見の手段が無い）、**`sweep-reset-tokens` を無条件投入する設計の帰結**（リセット依頼を捌いた bucket は drain まで Alarm を張ったまま）が書かれている | 受け入れ条件7 / 対応項目1 / S-002 / 2周目 coverage P-004 | 7 |
| AC-30 | **PITR の保持期間と手順、必須ステップ4つ**（`session_epoch` の前進 / `ai_client_connections` の全件 `revoked` / `password_reset_tokens` の全行削除 / `failed_attempts` の 0 化と `next_attempt_allowed_at` のクリア）が書かれ、**PITR が配送と `owner_token` も巻き戻すこと**と必須ステップ・再配送の実行順序が書かれている。加えて `spec/` が委ねている次の3点が揃っている — (a) **PITR 実行そのものの承認・監査の実体**（`spec/database/index.md:898`。退会済みアカウントへの実行が承認手続きの対象であること（`:902`）とは別項として書く）、(b) **`reset_request_windows` も巻き戻ること**（`:901`。**順序に依存せず効く副作用**であり、`claimWindow` が同じ窓で `true` を返して未使用トークンの全置換と2通目の発行を招く）、(c) **PITR で復元した bucket の checkpoint は無効として扱い、移送を再駆動してから退役を判定する**（`spec/rotation/index.md:205`。退役デプロイの直前に checkpoint を再読することも同じ手順に含める）。**(c) だけを rotation の委任から本 Issue に残す非対称の理由は ADR-023** | 受け入れ条件7 / 対応項目6 / S-008 / 3周目 coverage P-002 | 7 |
| AC-31 | ユーザー単位エクスポート・退会・完全削除・部分失敗の復旧、および maintenance 経路の全体（`purge-user-mappings` / `cancel-reservation` の位置づけ / 診断2本 / `rotate-encryption` の起動 / ローテーション4エントリ / **`poison` 側3本**）が、**実装状態と到達制御の設計**とともに書かれ、**名前と契約だけ確定したエントリが「3本」として明示列挙**されている（`read-delivery-backlog` / `delete-quarantined-event` / `delete-poisoned-job`） | 受け入れ条件7 / 対応項目6 / 2周目 coverage P-001 | 6, 7 |
| AC-32 | `spec/manual-tests/` が前提条件として挙げる手段が**全数**列挙され、それぞれ実体が `あり` / `ローカルのみ` / `なし（#NNN）` のいずれかで記録されている。**3値の判定規則**（何をもって `ローカルのみ` と `なし` を分けるか）が書き方の規約として1箇所にある。**出典が `spec/manual-tests/` の全ファイル**（account / settings / timeline / trash ほか）であり、**ファイル横断で重複を畳んだうえで全数を出した**ことが書かれている | 受け入れ条件8 / 対応項目7 / S-010 / 2周目 coverage S-004 | 6, 7 |
| AC-33 | 発信元単位のレート制限について「運用として何を置くか」（WAF ルールの対象パス・キー・窓の制約）が記録され、**実装が #18 であること**と、**デプロイ前チェックリストの必須手順には置かない**理由が書かれている | 対応項目5 / ADR-012 / S-006 | 7 |
| AC-34 | Pulumi の `{ protect: true }` について、**残す理由**と**解除手順**（`pulumi state unprotect` 系のコマンドと、それを使う場面 = #79 の D1 撤去）の両方が書かれている | コメント1 §3 / P-006 | 7 |
| AC-35 | `README.md` が実態と一致する（D1 の残存状況と #79 への参照・`pnpm start` と request Worker デプロイの不可を #73 として1箇所に・runbook への通常の参照・`pnpm preview` と `APP_URL` の注記）。`#38` への「未執筆」参照が0件 | 受け入れ条件9 / 対応項目8 / S-003 | 8 |
| AC-36 | `CLAUDE.md` の**「Reference runtime」のエントリポイント2項目・「Key concepts」5項目（Unit of Work / Retry strategy / Input validation / Storage limits / Outbox delivery）・「Asynchronous execution contract」7項目の計14項目**について、**コードとの突き合わせ結果が項目単位で `.thread/38/progress.md` の突き合わせ表に「一致」または「是正（差分の内容）」として記録されている**（差分ゼロでも表は残る）。乖離があれば是正されている。**broad `try / catch` の許可箇所リストには手を入れない**（#76 の持ち分） | 受け入れ条件9 / 対応項目8 / arch S-004 / 2周目 coverage P-003 | 9 |
| AC-37 | `pnpm typecheck && pnpm lint:fix && pnpm format && pnpm test` が通り、`git grep -n "#38"` が追跡対象ファイルで0件になる | プロジェクト規約 | 10 |
| AC-38 | `jobs` の `poison` に対する operator 導線が runbook にあり、(a) `list-poisoned-jobs` の**件数上限 50 とカーソル形式**（`(completed_at, operation_key)` の keyset。`list-quarantined-events` と揃った確定形）、(b) `delete-poisoned-job` の**名前と契約**（1 RPC = 1 行 / `WHERE operation_key = ? AND status = 'poison'` / `{ deleted: boolean }` / `rearm()` しない / `cleanup-material-lost:*` の行の扱い）、(c) **fail-closed / `poison` の operator エスカレーション経路**（8.2 の到達経路に相乗りすること）、(d) **3本とも実装が #74 であることと現状の代替手段が無いこと** — が揃っている | コメント1 §3 / コメント5 §5 / `spec/recovery/index.md:284` / `spec/inventory/adapter.md:198` / ADR-005 / ADR-006 / 2周目 coverage P-001 | 7 |
| AC-39 | バケット共有 Identity Directory DO の占有時間が実測され、**値・計測条件（miniflare / ローカル / 何の1呼び出しか）・計測日**が runbook の運用値章に記録されている。**判断（#58 の差し戻し条件）は行わない**ことが明記されている。**計測が成立しなかった場合は、成立しなかった理由と、実測の代わりに何を材料として残したかを同じ節に書く**（`なし` として省略しない） | Issue 本文「スコープ外」節 / ADR-014 / 2周目 coverage P-002 | 1, 7 |
| AC-40 | 運用値の確定根拠に **claim 側の `SELECT` の走査とソート**が1行として入っており、**走査量が「実行可能集合」そのものに比例すること**（現物は `WHERE status IN ('pending', ?)` とバインドパラメータなので `next_run_at` は索引制約にならず残余述語に落ちる。実測 — ADR-021）、**ソート対象が `LIMIT` ではなく「実行可能集合 ∧ `next_run_at <= now`」の件数であること**、**どちらも件数上限では有界にならないこと**、**再武装を seek にしても1起床のコストは backlog サイズから独立しないこと**が書かれている。**索引名は書かない** — 現状の索引選択は `spec/database/index.md:457` / `:1026` の断定と食い違っており、その扱いは追跡 Issue の持ち分だからである（ADR-021。runbook が確定形として誤った索引名を刻まないことがこの AC の判定点に含まれる） | `spec/database/index.md:471` / コメント5 §3 / ADR-008 / ADR-021 / 2周目 arch P-004 / 3周目 arch P-001 | 1, 7 |
| AC-41 | `spec/` が本 Issue へ委ねている箇所の**委任元（ファイル:行）→ 対応 AC** の対応表が `research.md` にあり、**全行に AC 番号か「本 Issue の委任ではない」理由のどちらかが入っている** | plan.md「目的」/ 2周目 coverage S-001 | 1, 10 |

## リスクと注意点

- **runbook の相当部分が「実体の無い手順」になる。** operator 到達経路も maintenance RPC 2本も実装しない以上、配送の operator 導線は「契約は確定・実行手段は無い」という形で書かれる。**この形を誤魔化さないことが本 Issue の品質の中心**であり、手順を実体があるかのように書いたら失敗である（ADR-010 / ADR-015）
- **スコープを削った範囲を別の形で復活させない。** 「呼べないなら診断エントリに相乗りさせる」「テスト用の口を1本だけ開ける」はいずれも ADR-015 の判断を迂回する。到達手段は次の Issue が一括で作る
- **spec の全数宣言を1つも伸ばさない。** maintenance 経路の全数列挙・3類型の全数表・配送の運用値の制約2本の3つはいずれも据え置く。C3 の spec 訂正は**既存の断定を実測に合わせる**だけで、行を足さない
- **「配送の運用値の制約は2本で全数」を壊しやすい。** スロットル窓の制約はその外側の別の1本（`spec/async/index.md:130`）。runbook で「3本」と書くと spec の全数宣言が壊れる
- **DLQ に「滞在」も「再駆動」も無い。** `handleDlqBatch` は全メッセージを無条件に ack する（実測）。したがって保持期間の値は運用手順を1つも買わず、`spec/async/index.md:177` の「復旧は DLQ の再駆動である」は実装で満たせない。**この事実に反する手順を runbook に1行でも書いたら失敗である**（ADR-019）。乖離は runbook ではなく Issue で追跡する
- **Alarm 再武装のクエリ是正はプランナ依存である。** ADR-020 が採る形は **lease 側の索引定義の変更 + runnable 側の冗長述語**であり、**`INDEXED BY` は使わない**。冗長述語を消すと例外は上がらず、黙って `*_completed_idx` へ落ちて遅くなる — 守りは EQP テストだけである。**この弱さを承知で (d)（`INDEXED BY`）を採らないのは、索引欠落時に `rearm` が throw し、`alarm()` の catch に握られて Alarm が張られないまま静止する経路を作らないためである**（arch P-003）
- **索引定義を変えるとローカル DO の作り直しが要る。ただしそれが要るのは `pnpm dev` の手動確認だけである**（3周目 arch S-001）。`CREATE INDEX IF NOT EXISTS` は既存の索引を再定義しないので、初期化済みの `.wrangler/state` は旧定義を持ち続け、`rm -rf apps/web/.wrangler/state` が要る。**一方 EQP テストは `.wrangler/state` を1バイトも読まない** — `vitest.config.do.ts` は `miniflare.persist` を設定しておらず、DO プールはメモリ上に DO を作る。**「テストが赤い」の原因を state のせいにして探し続けないよう、2つを書き分ける**
- **本番側に DO インスタンスが存在しないことが (b') の前提である**（3周目 arch S-005）。判定基準は #73（request Worker がデプロイできない）**ではない** — DO クラスを持つのは state Worker であり `deploy:<stage>:state` は通る。本当の条件は「DO を叩く経路が無いのでインスタンスが作られていない」ことである。**万一リモートに v1 の DO が存在すると、`CREATE INDEX IF NOT EXISTS` は再定義しないので新定義が永久に張られず、EQP テストは新規 DO しか見ないため何も検出しない**（そのときは v2 を起こす形になり C1 の形そのものが変わる）
- **AC-20 は「修正前に落ちる」ことの確認が要る。** 現行4本の EQP は `SEARCH ... USING INDEX *_completed_idx` であり `SCAN` を含まないので、「`SCAN` を含まない」という assertion は修正前でも通ってしまう（arch P-002）。索引名を assert し、**テストをステップ3 として実装（ステップ4）より前に置く**
- **再武装を seek にしても1起床のコストは backlog サイズから独立しない。** claim の `SELECT` は `SEARCH ... USING INDEX *_completed_idx (status=?)` + `USE TEMP B-TREE FOR ORDER BY` であり（実測。現物は `status IN ('pending', ?)` とバインドパラメータなので `*_runnable_idx` に落ちない — ADR-021）、**走査は実行可能集合ぶん・ソートは due で絞った集合ぶん**で、どちらも件数上限では有界にならない。ADR-007 の「backlog サイズから独立する」を無条件に引き写すと `spec/database/index.md:471` の委任だけが閉じずに残る（arch P-004）
- **claim 側の索引選択は spec の断定と食い違ったまま残る。** `spec/database/index.md:457` / `:1026` は「claim は `jobs_runnable_idx` で絞り込む」と書いているが、現物のプランはそうならない。**本 Issue はこれを閉じない**（閉じるには `rowRunner.ts` の変更が要り ADR-001 の線の外）。**乖離を spec にも runbook にも書かず、追跡 Issue に載せる**（ADR-021。`CLAUDE.md`「実装が規則に追いついていない箇所は閉じるか Issue で追跡し、docs に記録しない」）
- **キューの実設定と WAF ルールはリポジトリから観測できない。** `dlqRetentionMs` / `queueMaxRetryPeriodMs` の実挙動 / 発信元レート制限の3つは帯域外で、宣言値との一致を機械が確かめられない。runbook で1箇所に集める
- **ステータス欄（`あり` / `ローカルのみ` / `なし`）は古びる。** 実装 Issue が閉じるたびに doc を触る必要がある。緩和として、根拠を「この Issue が閉じたら `あり`」という判定可能な形で書く
- **PITR は失効を巻き戻し、配送も `owner_token` も巻き戻す。** 必須ステップと再配送の実行順序を書かないと「同じリセットリンクが再送される」窓が残る
- **本 Issue は #64 のブランチから派生しない。** 作業ディレクトリは `main` と同期済みの状態から始める

## テスト方針

- **Alarm 再武装**（`packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`。**`durableObject.integration.test.ts` ではない** — 対象の4本は `alarmSchedule.ts` の文であり、同モジュールの振る舞いテスト（`nextAlarmTime` / `rearm`）が既にそこにある。索引欠落の唯一の検知手段である以上、**次に索引を触る人が最初に開くファイルに置く**。3周目 arch S-002）— 4本それぞれについて `EXPLAIN QUERY PLAN` を実行し、**目的の索引名を選ぶこと**を assert する。`SCAN` の有無は補助条件に留める。**テストは実装（ステップ4）より前のステップ3 として追加し、その時点で4本とも落ちることを確認する**（arch P-002 / P-006）。**このテストは索引欠落の唯一の検知手段でもある** — ADR-020 では索引が落ちても例外が上がらず黙って遅くなるだけなので、索引の削除・改名・部分述語の変更・冗長述語の削除のいずれでも落ちる形にする（arch P-003）
- **足すテストは、上の EQP アサーションと、床 90,000 ms を両側から固定する2本**（`delivery/__tests__/tuning.test.ts`）**だけである。** 後者は `delivery/tuning.ts` の JSDoc が床の**数**を書き下ろしたことに対する担保で、`CLAUDE.md`「a guarantee needs either a test or a type that fails when it breaks」が要求する形である（ADR-033）。**それ以外は1本も足さない** — `dlqRetentionMs` を据え置いた（ADR-019）ので、`tuning.test.ts` の制約検証も `wranglerConfig.test.ts` の `dlqRetentionMs / 1000` との突き合わせも**現行値のまま緑**であり、値の側に足すべき新しいケースは無い
- **性能アサーションは1つも足さない。** ADR-014 の所要時間計測は一過性であり、値と計測条件は runbook にのみ残す（arch S-002）
- **ドキュメントの静的確認**（grep）— `docs/` 配下4ファイルに `processed_events` / `relay worker` / `pruner` / `dlq worker` が現れないこと（**英語の実在形で見る。「D1 の outbox」のような日本語の検出語は定義上0件になる**）。`D1` 単独は判定に使えないので、既知の正当ヒット2ファイルはホワイトリストとして runbook に記録する。`git grep -n "#38"` が追跡対象で0件（ビルド成果物を拾わないよう `git grep` を使う。S-004 / arch S-003 / 2周目 coverage S-002）
- **マニュアルテストは回さない。** TC-45 は operator 経路を前提にしており、その経路は本 Issue のスコープ外なので**実行できない**。runbook にはその旨を実体3値で書く

### 動作検証（Phase 4）の線引き

**本 Issue の成果物は手順書そのものであり、その正しさは静的ゲートでは1つも担保されない。** 一方で #73（request Worker がデプロイも `pnpm start` もできない）と未実装によって実機確認できる範囲は狭い。**どこまで確認したら終わりかを先に固定する。**

**実機で確認する（`pnpm dev` とローカル DO の範囲で成立する）:**

| 対象 | 確認内容 | 関連 AC |
|---|---|---|
| 2 Worker の起動 | `pnpm dev` で request / state の2つが立ち、DO binding が解決する | AC-1 / AC-4 |
| ローカル DO 状態の破棄と再初期化 | `rm -rf apps/web/.wrangler/state` のあと、**migration ゲートを通す操作（ログイン等）まで踏んでから**新しい索引定義が張られていることを見る。**空のファイルを見て判定しない** — DO は作られただけの状態がありうる（実測。ADR-022） | AC-27 / AC-20 |
| DO 内データの直読み | `.wrangler/state/v3/do/<script>-<ClassName>/<hash>.sqlite` が `sqlite3` で読め、**`__miniflare_do_name` から locator を引ける**（実測: `dir:g1:b14` / userId）。**全走査で hash → locator の逆引き表も作れる**。逆引きできないのは本番側である | AC-28 |
| EQP | 4本が目的の索引名を選ぶ（テストとして常設） | AC-20 |
| ビルドと preview | `pnpm build:cf` → `pnpm preview` が起動し、`APP_URL` の 3000 固定でポートがずれる | AC-35 |
| DLQ ハンドラの挙動 | `handleDlqBatch` が ack することを既存の queue ハンドラのテストで確認する（**メッセージが残らない**） | AC-10 |

**実機で確認できない（`testing.md` には「#73 と未実装により実機確認不可」として全数で列挙し、根拠（Issue 番号 / 未実装の対象）を並記する）:**

| 対象 | 不可の根拠 | 関連 AC |
|---|---|---|
| deploy 手順一式 | #73 | AC-6 |
| `wrangler secret put` の実行結果 | #73（デプロイ先が無い） | AC-23 |
| `wrangler queues update` / `queues info` | Pulumi のどのスタックも `up` されていない（`Pulumi.{staging,production}.yaml` が `REPLACE_WITH_CF_ACCOUNT_ID` のまま） | AC-15 |
| operator 経路 | 未実装（ADR-015） | AC-12 / AC-38 |
| DLQ の再駆動 | **存在しない**（ADR-019） | AC-10 |
| PITR 必須ステップ | 対象の表が未実装 | AC-30 |
| バケット共有 DO の本番負荷 | 計測は miniflare 上のローカル値のみ | AC-39 |

**`testing.md` は runbook 章14（既知の限界と追跡 Issue）を参照する形にし、同じ列挙を2箇所で育てない。**

## 未解決事項（実装フェーズへ引き継ぐ）

**レビューループは3周で上限に到達し、ここで終了した。** 3周目の指摘は全数 `fix` で反映済み（`plan-review/triage.md`）。反映しきれずに実装フェーズへ渡るものは次の3件で、**いずれも「本 Issue では閉じない」ことが ADR で決着済みであり、宙に浮いた判断ではない。**

| # | 内容 | 決着 | 実装フェーズが行うこと |
|---|---|---|---|
| 1 | **`spec/database/index.md:457` / `:1026` の「claim は `*_runnable_idx` で絞り込む」が現状偽である**（実測。現物は `status IN ('pending', ?)` とバインドパラメータなので `*_completed_idx` に落ち、`next_run_at` は残余述語になる） | **ADR-021** — spec も `rowRunner.ts` も動かさず、**別 Issue で追跡する**。runbook には索引名を書かず性質だけを書く | ステップ6 で起票する（`progress.md` 起票候補6番。**修正形と実測の EQP は本文に用意済み**）。ステップ7 の運用値章で**索引名を書かないこと**を守る |
| 2 | **リモートに DO インスタンスが存在しないことを今日は確認できない** | **ADR-020（3周目改訂）** — 「未配備」として記録し、その記録を (b') の根拠として明示する | ステップ1(8) で記録する。**確認手段が生まれた時点で真っ先に確かめる** — 存在した場合は C1 の形が v2 の migration step へ変わり、ステップ2〜4 をやり直す |
| 3 | **`getResetMailMaterials` の所要時間計測（ADR-014）が成立しない可能性が残る** | **AC-39** — 成立しなかった場合は理由と代わりの材料を同じ節に書く（`なし` として省略しない） | ステップ1(4) で実測する。成立可否は実行してみるまで確定しない |

**判断が残っているものは無い。** 上の3件はいずれも「何をするか」が確定しており、残っているのは実行だけである。

**ユーザー判断により本 Issue のスコープ外としたもの**（operator 到達経路と maintenance RPC 2本の実装 / DLQ 再駆動の不在という spec との乖離 / `dlqRetentionMs` の据え置き）は未解決事項ではなく、**決着済みの前提**である（ADR-015 / ADR-016 / ADR-019）。

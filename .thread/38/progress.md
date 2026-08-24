# 進捗と残存課題 — Issue #38

## 起票結果（ステップ6 で実施済み）

| 下書き | 起票した Issue | runbook で `#NNN` を埋めた箇所 |
|---|---|---|
| 1. operator 到達経路 + maintenance RPC 2本 | **#80** | 章 8.2 / 8.3 / 8.4 / 章10 / 章13 / 章14 |
| 2. PITR 必須ステップの実行手段 | **#81** | 章 11.3 / 章14 |
| 3. マニュアルテストの前提手段 | **#82** | 章13 の1〜6行目 / 章14 |
| 4. 3階層の上限の spike の再測定 | **新規 Issue を切らず #12 へコメントで紐づけた**（steps.md が明示的に認めた選択肢） | 章12 の前文 |
| 5. DLQ の再駆動の不在 | **#83** | 章 8.6 / 章13 の16・17行目 / 章14 |
| 6. claim の `SELECT` の索引選択 | **#84** | 章 12.5 / 章14 |

## ステップ3 の「赤の確認」の記録

EQP アサーション（`packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`）をステップ4 の修正より**先に**追加し、その時点で実行した結果:

```
× resolves the 'jobs, runnable minimum' from 'jobs_runnable_idx'
× resolves the 'jobs, leased minimum' from 'jobs_lease_idx'
× resolves the 'outbox_events, runnable minimum' from 'outbox_runnable_idx'
× resolves the 'outbox_events, leased minimum' from 'outbox_lease_idx'
Tests  4 failed | 8 passed (12)
```

**4本とも落ちた。** ステップ4（索引定義2本 + runnable 側の冗長述語）を入れたあと 12/12 緑。

## Phase 5 で起票する Issue の下書き

ユーザー判断により operator 到達経路と maintenance RPC 2本の**実装**を本 Issue のスコープから外した（ADR-001 / ADR-015 / ADR-016）。本 Issue は設計を `docs/runtime_cloudflare.md` へ書き切るところまでを行い、実装は次の Issue が受け取る。**起票は steps.md ステップ6 で行い、runbook 側の `なし（#NNN）` の `NNN` をこの Issue 番号で埋める**（ステップ7 は runbook の執筆であり、番号を消費する側である）。**このファイルのステップ参照は `steps.md` の番号追随の対象である**（3周目 arch S-006 / coverage P-004）。

### 1.（必須）operator 到達経路と maintenance RPC 2本を実装する

**タイトル案:** `[実装] operator 到達経路（到達制御 + 監査ログ）と maintenance RPC 2本を実装する`

**本文の骨子:**

```markdown
## 背景

#38 が `docs/runtime_cloudflare.md` に operator 経路の設計を書き切ったが、**実装は #38 のスコープ外**とした（#38 の ADR-001 / ADR-015 / ADR-016）。その結果、runbook の配送の operator 導線は「契約は確定・実行手段は無い」という状態にある。

- maintenance RPC は3本実装済みだが、**どれにも到達手段が無い** — wrangler に DO の RPC を直接呼ぶ口は無く、state Worker の `fetch` は 404 を無条件に返すだけで何もルーティングしない。テストから DO stub を直接呼ぶ以外に経路が無い
- `read-delivery-backlog` / `delete-quarantined-event` は**名前と契約だけが確定**していて実装が無い
- `spec/manual-tests/account.md` TC-44〜46 の前提手段が揃わないため、これらのマニュアルテストは実行できない

**設計の正本は `docs/runtime_cloudflare.md` の「配送の operator 導線 → 到達経路」章である。** 本 Issue はそこに書かれた契約を実装する。契約を変える場合は runbook を先に改訂する。

## 対応項目

### 1. 到達制御を選ぶ

runbook が3案を評価済みで、**第一候補は Cloudflare Access（Zero Trust）**である。

- (i) Cloudflare Access — 認証を Cloudflare 側で終端。レート制限・operator の個人特定・監査を追加コード無しで得る。代償は Pulumi の routes スタックへの波及と帯域外設定が1つ増えること
- (ii) 専用ホスト名 + routes 分離 — 面そのものを絞る。(i) と併用可
- (iii) `OPERATOR_TOKEN` 秘密 + 定数時間比較の bearer — アプリ側で完結。**単独では採らない**（レート制限を持たず、総当たり耐性が秘密の長さそのもの。operator を個人特定できない）。(i) が使えない環境の退避路

`/__diagnostics` の var ゲート（`DIAGNOSTICS_ENABLED`）を流用しない。staging / production の `.tpl` に意図的に不在で `wranglerConfig.test.ts` がピン留めしている封じ込めを崩すため。

**Pulumi の routes スタックへの波及を実地で確認したうえで最終決定する。**

### 2. 到達経路を実装する

- `POST /__operator/<entry>` を request Worker の `fetch` の先頭、`handleDiagnostic` の隣に置く
- 置き場所は **`apps/web/app/worker/cloudflare/`**（`apps/web/app/presentation/` ではない）— TanStack Start を1行も通らない素の Worker ハンドラであり、同型の先例が `queueHandlers.ts`。加えて `vitest.config.do.ts` の include に `apps/web/app/worker/cloudflare/` が入っており、実 DO stub を使った統合テストが書ける（`apps/web/app/presentation/` は include の外）
- 入力は transport 境界で検証する。body は Zod。**`locator` の検証は entry ごとに許可する形を宣言する**
  - `read-schema-version` は bucket 形と userId 形の両方、`read-delivery-backlog` と quarantine 系3本は bucket 形、と表で決める
  - **bucket 形は正規表現だけでは足りない。** `DIRECTORY_LOCATOR = /^dir:g\d+:b\d+$/` は世代番号もバケット番号も無制限に許し、`IdentityDirectoryDurableObject` は `allowInitialize: true` なので、実在しない `dir:g9:b999` を打つと **新しい空の Identity Directory DO が恒久的に作られる**（`spec/recovery/index.md` が「発見の口が構造的に無いので回収できない」としている状態を operator 面から任意個作れる）。keyring が宣言する世代と bucket 数の範囲内であることを検証する
  - userId 形にも形式検証を入れる
- DO stub は既存の `doStubs.ts` の口から引く（`idFromName` 以外を使わない）
- RPC のエンベロープは既存の `callDurableObject` で解体し、`SerializedError` を HTTP へ写す

### 3. 監査ログを実装する

- 載せるのは **`entry` / `locator` / `outcome` / `eventId`（該当エントリのみ）の4つ**。**「載せてよいものの列挙」で書く**（除外の列挙で書くと列が増えたときに黙って漏れる）
- **応答本文を写さない。** `payload` / `owner_token` / `terminal_reason` / 宛先 / 生トークンは載せない
- 置き場所は呼び出し元を知っている側（request Worker）。DO 側のログは「何が起きたか」しか書けず監査にならない
- 衛生規則の禁止則2条（`spec/async/index.md`）の射程内である

### 4. maintenance RPC を2本足す

`packages/core/src/adapters/cloudflare/durableObjectBase.ts` の基底に置く（両 DO クラスに効く）。

| エントリ | 契約 |
|---|---|
| `read-delivery-backlog` | 読みのみ・1行も書かない・`rearm()` しない。**migration ゲートの対象である**（`enterRpc()` を経由する）— **fail-closed の DO ではこの RPC 自体が `SystemError` を返す**のであって、通過して 0 件を返すのではない。TC-44 の fail-closed 切り分けはこの性質に依存する。返すのは `pendingCount` / `publishingCount` / `oldestCreatedAt`（`status IN ('pending','publishing')` の最小 `created_at`、無ければ `null`）の3値。**`quarantined` を数えない。** `payload` / `owner_token` / `aggregate_id` / `event.id` を返さない |
| `delete-quarantined-event` | 1 RPC = 1 行。`WHERE id = ? AND status = 'quarantined'` の等値2条件。matched row を読み返して `{ deleted: boolean }` を返す。`rearm()` しない。監査ログの対象 |

DTO は `packages/core/src/application/delivery/types.ts` に置く。

### 5. spec の全数列挙を伸ばす

**#38 は意図的に伸ばさなかった**（実装が無いエントリを全数列挙に加えると spec 側に乖離を作るため）。実装と同時にここで伸ばす。

- `spec/database/index.md` の operator 専用 maintenance 経路の全数列挙に `read-delivery-backlog`（読みしかしないエントリの列挙にも）と `delete-quarantined-event` を加える
- `spec/database/index.md` の「`quarantined` の明示削除の口は名前まで確定させない」に確定した名前を書く
- `spec/inventory/adapter.md` の `ADP-saga-operator-001` 近傍に新設2本の行を足す
- テストケースを `spec/testcases/async/outboxDelivery.md` に足し、`spec/inventory/test.md` の台帳を同数だけ伸ばす（#68 が追跡している総数の乖離を増やさない）

## 受け入れ条件

- `OPERATOR_TOKEN` 相当のゲートが無効なステージでは**ルートそのものが存在しない**（404）ことがテストで確認できる
- 認証失敗が 401、未知の entry が 404、locator の形式違反・**範囲外の bucket 番号 / 未知の userId** が 400 になり、**400 のケースでは DO stub を1回も引かない**ことがテストで確認できる（空 DO を作らせない negative control）
- 成功・失敗とも監査ログが1行出て、**フィールドが4つだけ**であることがテストで確認できる
- **`payload` / `owner_token` / 応答本文がログに現れない**ことが negative control で確認できる
- `read-delivery-backlog` が `quarantined` と `published` を数えず、空のとき `oldestCreatedAt` に `null` を返し、**migration ゲートの対象である**（`schema_version` を先へ進めた DO で `SystemError`）ことがテストで確認できる
- `delete-quarantined-event` が `quarantined` 行だけを消し、非 `quarantined` 行と存在しない id で `{ deleted: false }` を返し行を残し、**Alarm 時刻を動かさない**ことがテストで確認できる
- `docs/runtime_cloudflare.md` の該当章の実体3値が `なし（#NNN）` から更新されている
- `spec/manual-tests/account.md` TC-44〜46 が実行できる

## 依存 / 関連

- **#73** — request Worker がデプロイできないため、**本 Issue が閉じても本番の到達性は #73 に従属する**
- **#38** — 設計の正本（`docs/runtime_cloudflare.md`）
- **#74** — `list-poisoned-jobs` / `requeue-poisoned-job` / `delete-poisoned-job` が同じ経路に乗る。エントリの追加口を揃える
```

### 2. PITR 必須ステップを実行する手段が無い

**タイトル案:** `[実装] PITR 必須ステップを実行する手段を用意する（対象の表が未実装）`

**骨子:** `spec/database/index.md` が定める PITR 必須ステップ4つ（`session_epoch` の前進 / `ai_client_connections` の全件 `revoked` / `password_reset_tokens` の全行削除 / `failed_attempts` の 0 化と `next_attempt_allowed_at` のクリア）は、**触る対象の表の大半が未実装**（`session_epoch` / `ai_client_connections` / `password_reset_tokens`）。手順は runbook にあるが実行手段が無く、PITR を実行すると失効済みのセッション・接続・リセットトークンが復活する。表の実装（#12 / AI スライス）と、それを操作する経路の両方が要る。**表の実装 Issue が閉じたあとに再評価する形で1本にまとめる。**

### 3. マニュアルテストの前提手段（シード投入 / Alarm 強制発火 / backoff 早送り）が無い

**タイトル案:** `[実装] マニュアルテストの前提手段を用意する（DO 単位のシード投入 / Alarm 強制発火 / backoff 早送り）`

**骨子:** `spec/manual-tests/` が前提条件として挙げる手段のうち、DO 単位のシード投入・Alarm の強制発火・backoff と retry の早送りに実体が無い。`docs/test.md` が「RPC を足すと『書き込み経路の無い表はアダプター所有』が壊れる」と明記しているので、開発用 RPC で解くのか別の形で解くのかの判断が要る。**Queue 側の retry は DO 側の早送りでは進まない**ので、`max_retries` を小さくした専用キュー等が別に要る。**起票前に既存 Issue の有無を確認する。**

### 4. 3階層の上限の spike を再測定する

**タイトル案:** `[調査] Alarm ジョブの3階層の上限を実走行で再測定する`

**骨子:** #38 の ADR-008 は、`jobs.kind` の handler 登録が0件で spike が成立しないため、プラットフォーム上限からの**導出**で値を確定させた（実測ではない）。`spec/database/index.md` の該当箇所も「spike は handler が1つでも実装された時点で実施する」という形へ訂正済み。**handler が入った時点（#12 / #74 など）で再測定する。** 新規 Issue を切らず #12 か #74 へコメントで紐づける選択肢もある。

### 5. `spec/async/index.md` の「DLQ の再駆動」の保証と実装が乖離している

**タイトル案:** `[調査/設計] DLQ ハンドラが全件即 ack するため「DLQ の再駆動」が実在しない`

**骨子:** `apps/web/app/worker/cloudflare/queueHandlers.ts` の `handleDlqBatch` は、例外の有無に関わらず全メッセージを `ack()` する（`runQueueBatch` も DLQ バッチについては `ackAll()`）。DLQ には実際に consumer が紐付いている（`wrangler.toml:76-80` / 両 `.tpl`）ので、**メッセージは配送から数十秒で消える。** したがって:

- `spec/async/index.md:177`「デプロイのスキュー期間に publish 済みのメッセージは … **復旧は DLQ の再駆動である**」は実装で満たせない
- 同 `:123` の制約1（`Queue の最大 retry 期間 + DLQ の保持期間 < リセットトークンの TTL`）は**機能要件として宣言されているが、その帰結（「DLQ 滞在の末期に再駆動しても有効なリンクが届く」）が成立しない**。制約そのものは残るが、何を担保するのかが空になる。`:200` も同じ根を持つ
- **DO 側でも回収できない** — その行は `published` なので `requeue-quarantined-event` の対象ではない

**判断が要る点:** (a) DLQ ハンドラを retain 側へ変える（ただし consumer を付けたまま「留める」手段は無く、`retry()` は `max_retries=1` で1回の再配信のあと恒久破棄になる）/ (b) DLQ に push consumer を付けず pull consumer で読む形にする / (c) その保証を spec から落とし、制約1 の根拠を書き直す。**(a) は #51 が決めた設計（記録して停止する）の変更にあたるので、それ自体がレビュー対象である。**

**#38 で行ったこと:** 乖離を実測で検出し、根拠の消えた `dlqRetentionMs` の値上げ（ADR-009）を撤回し、runbook の DLQ 章を実体 `なし` として書いた（#38 の ADR-019）。**spec の訂正は行っていない。**

**#23 とは別物である** — あちらは「DLQ 滞留の能動通知」であり、こちらは「再駆動という操作が存在しない」ことである。

### 6. claim の `SELECT` が `jobs_runnable_idx` / `outbox_runnable_idx` を選ばない

**タイトル案:** `[修正] claim の SELECT が実行可能集合の索引を選ばず、spec の断定が現状偽になっている`

**骨子:** `packages/core/src/adapters/cloudflare/rowRunner.ts:174-181` の claim の `SELECT` は `WHERE status IN ('pending', ?)` で、**leased 側の status がバインドパラメータ**である。プランナは部分索引の述語 `status IN ('pending','running')` をバインド値が満たすことを証明できないので `*_runnable_idx` を採れない。

**実測**（SQLite 3.51.0、`schema/plan.ts` と同一の DDL。`jobs` / `outbox_events` の両方で同型・同結果）:

| 文 | EQP |
|---|---|
| 現物（バインド） | `SEARCH jobs USING INDEX jobs_completed_idx (status=?)` + `USE TEMP B-TREE FOR ORDER BY` |
| `?` を `'running'` のリテラルにしたもの | `SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>? AND next_run_at<?)` + `USE TEMP B-TREE FOR ORDER BY` |

**帰結:**

- `spec/database/index.md:457`（`jobs_runnable_idx` の用途セル「claim（実行可能集合の絞り込み）」）と `:1026`（索引利用表「ジョブの claim → `jobs_runnable_idx`」）が**現状偽である**。`outbox_runnable_idx` の同型行も同じ
- **`next_run_at <= ?` が索引制約として効かず残余述語に落ちる。** 走査量は「実行可能集合 ∧ due」ではなく**実行可能集合そのもの**に比例し、due で絞られるのはソート対象だけである。1起床のコストが backlog サイズに比例する範囲が、想定より広い

**提案する修正形:** `IN ('pending', ?)` を `descriptor.leasedStatus` のリテラル埋め込みへ変える。**テーブル名・列名は既に同じ閉じた `RowTableDescriptor` から埋め込んでいるので、方法として新しくない。** 実測でプランが `*_runnable_idx (status=? AND next_run_at>? AND next_run_at<?)` へ切り替わることを確認済み。閉じたうえで `spec` 側は1文字も動かさなくてよい（断定がそのまま真になる）。

**#38 で行ったこと:** 実測で検出し、ADR-008 の導出表を実測形へ訂正し、runbook の運用値章には**索引名を書かず**性質だけを書く形にした（#38 の ADR-021 / AC-40）。**`spec` の訂正も `rowRunner.ts` の変更も行っていない** — 前者は乖離を docs に記録することになり、後者は #38 の ADR-001 の線の外だからである。

**#68 とは別物である** — あちらは `spec/inventory` の台帳総数の乖離である。

---

## `CLAUDE.md` 突き合わせ表（ステップ9 で埋める）

**差分ゼロでもこの表は残す** — 記録が無いと「突き合わせた結果一致」と「突き合わせていない」が区別できない（AC-36）。

| # | 区分 | 項目 | 結果 | 突き合わせた現物と根拠 |
|---|---|---|---|---|
| 1 | Reference runtime | request Worker のエントリ（`server.cloudflare.ts` の fetch + `queue()`） | **一致** | `apps/web/app/server.cloudflare.ts` に `fetch`（診断ルート → TanStack Start）と `queue()`（`runQueueBatch(batch, () => createQueueContainer(env), ConsoleLogger)`）の両方がある。`createQueueContainer` は `packages/core/src/application/di/serverCloudflare.ts` |
| 2 | Reference runtime | Outbox relay は entry point を持たず各 DO の `alarm()` の中で回る | **一致** | `durableObjectBase.ts` の `alarm()` が (1) 再武装+永続化確認 → (2) migration ゲート → (3-a) relay パス → (3-b) jobs パス → (4) 再計算して張り直し の順。relay を呼ぶ他のエントリは存在しない。producer binding は `wrangler.state.*.toml` 側にあり、これが「state Worker で回る」ことの config 側の裏づけ |
| 3 | Key concepts | Unit of Work | **一致** | `packages/core/src/application/execution/unitOfWork.ts:35` が `run<T>(fn: (ctx: TCtx) => T extends Promise<unknown> ? never : T): T`。scope 引数は無い。`enqueueJob` / `enqueueEvent` は同ファイル :127-128 で全 DO クラス共通の位置にあり、非同期ポート（`MailSender` / `PasswordHasher`）はコンテキストに乗っていない |
| 4 | Key concepts | Retry strategy | **一致** | OCC は `updateMatchedRow`（`rowRunner.ts:126`）が `RETURNING 1 AS matched` で matched row を読み返す形。単一行表の `user_settings` は `WHERE version = ?` のみ（`id` を持たない）で、`CLAUDE.md` の「単一行表は `version` だけで条件づける」と一致。不一致は `ConflictError("OPTIMISTIC_LOCK_FAILURE")` になる。`packages/core/src/application` に OCC リトライデコレーターは無い |
| 5 | Key concepts | Input validation | **一致** | DO facade の signature はプリミティブのみ（`getResetMailMaterials(eventId: string, ownerToken: string)` ほか）。値オブジェクトの再構築は DO の中。`serverAction` の `inputValidator` と `validateSearch` が transport 境界 |
| 6 | Key concepts | Storage limits | **一致** | `jobsMaxRowsPerChunk: 100` が 100 bind の天井。prune は `published` / `done` だけを消し `quarantined` / `poison` を残す（`durableObjectBase.ts` の末尾処理と `spec/database/index.md`）。**この項の JSDoc に「1行あたり1 bind を超える文は分母で割る」を追記した**（ステップ5） |
| 7 | Key concepts | Outbox delivery | **一致** | `enqueueEvent` が業務書き込みと同じ `transactionSync` で `outbox_events` に行を書く。relay は claim（トランザクション内）→ publish（外）→ finalize（別トランザクション）。`providerIdempotencyKey` は `event.id` から DO 側で導出して送信材料 RPC の応答に載せる。`handleDlqBatch` が載せるのは `eventId` と `type` だけで、外部への転送は無い。**ADR-019 の乖離は `CLAUDE.md` には現れない** — `CLAUDE.md` は「DLQ の再駆動」を1度も約束していない（約束しているのは `spec/async/index.md:177`）ので、是正先は spec と実装であり、追跡は #83 |
| 8 | 非同期実行契約 | 1. 3つの判定規則 | **一致** | 現存する効果は FTS5 射影（規則1・同一トランザクション）、`identity.passwordResetRequested`（規則2・Outbox）、`jobs` の11種（規則3）。規則の順序に反する分類は無い。consumer が request Worker に同居することは規則2 の判定を変えていない（`server.cloudflare.ts` のコメントが同じ理由を書いている） |
| 9 | 非同期実行契約 | 2. 全数の所在（`spec/async/index.md`） | **一致** | `event.type` / `jobs.kind` の全数表は `spec/async/index.md` にのみある。本 Issue は1行も足していない。`packages/core/src/application/delivery/types.ts` の JobKind / EventType は同表の写像であって別の全数表ではない |
| 10 | 非同期実行契約 | 3. at-least-once と Alarm の多重化・再武装 | **是正（`CLAUDE.md` ではなくコード側）** | 「**exact form of that re-arm, decomposed so every term is resolvable by a declared index**」が**着手時点では偽だった** — 4本とも `*_completed_idx` に落ちていた（実測）。**`CLAUDE.md` は正しく、コードが追いついていなかった。** ステップ4（索引定義2本 + runnable 側の冗長述語）で真にし、ステップ3 の EQP アサーションで固定した。**`CLAUDE.md` の文言は1文字も変えていない。** 多重化・パスごとの独立した件数上限・leased 行を `lease_until` で数えることはいずれも着手時点から一致 |
| 11 | 非同期実行契約 | 4. 順序保証が無いこと | **一致** | claim は `ORDER BY next_run_at ASC` だが、これは飢餓回避のための選択順であって配送順の保証ではない。backoff が失敗行を後ろへ押し出し、DO 間で時計もキューも共有しない。順序に依存する設計はコードに無い |
| 12 | 非同期実行契約 | 5. retry は job runner と relay が持つ | **一致（射程内に該当行がまだ無い項を含む）** | `alarm()` から throw しない per-job / per-row の catch があり、上限超過で `poison` / `quarantined` + `terminalReason`。**rollback 段（`poison` の手前で終端モードに入る形）は該当する `jobs.kind` がまだ1つも実装されていないので、射程内に行が存在しない。** 規則そのものと矛盾する実装は無く、正本は `spec/recovery/index.md`、実装は #74 |
| 13 | 非同期実行契約 | 6. OCC は retry しない | **一致** | 4 と同じ現物。`ConflictError` を握り潰す経路が無く、transport 境界まで届く |
| 14 | 非同期実行契約 | 7. 冪等キーはクライアント由来にしない | **一致** | `owner_token` は claim ごとにサーバ側で採番、`providerIdempotencyKey` は `event.id` から DO 側で導出、`windowKey` は stub 選択アダプターが導出。いずれもクライアントから受け取る経路が無い |

**結論: 14 項目のうち 13 項目が一致、1 項目（#10）は `CLAUDE.md` が正しくコードが追いついていなかったのでコード側を是正した。`CLAUDE.md` 本体への変更は0件である。**

**broad `try / catch` の許可箇所リストには手を入れない**（#76 の持ち分）。

---

## 起票しないもの（既存 Issue がカバーしている）

| 内容 | 既存 Issue |
|---|---|
| D1 の残骸の撤去、Pulumi の陳腐化したコメント、per-stage の D1 スクリプト名の食い違い | **#79** |
| `pnpm start` の非起動と request Worker のデプロイ不可 | **#73** |
| `list-poisoned-jobs` / `requeue-poisoned-job` / `delete-poisoned-job` の実装 | **#74** |
| 鍵ローテーション（`rotate-encryption` 起動 / ローテーション4エントリ） | **#67** |
| DLQ 滞留の能動通知（**「再駆動が存在しない」件は別物であり、上の5番で起票する**） | **#23** |
| 発信元単位のレート制限の実装 | **#18** |
| エクスポート上限の数値確定とエクスポート機能 | **#15** |
| `CLAUDE.md` の broad `try / catch` 許可箇所リストの二重化解消 | **#76** |
| spec/inventory の台帳総数の乖離 | **#68** |
| `spec/rotation/index.md` が委ねる運用実体（承認・監査の様式 / チャンクサイズ `:52` / 両ローテーションのデプロイ順序 `:157` / 同時漏えい時の順序 `:159` / 旧 bucket 宛リンク失効の告知 `:16` / ローテーション maintenance 経路の到達制御・承認・監査 `:198`）。**`:205`（PITR 復元 bucket の checkpoint 無効化）だけは #38 の AC-30 (c) が持つ**（ADR-023） | **#67** |

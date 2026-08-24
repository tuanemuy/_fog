# 実装手順 — Issue #38

> **ステップ番号を動かしたら `plan.md` の受け入れ基準表の「対応ステップ」欄と `progress.md` のステップ参照も動かすこと。**（3周目 arch S-006 — 追随対象が `plan.md` の表だけだったために `progress.md` の番号が古びた）

## 設計

runbook 以外への**判断を要する**変更は ADR-001 の線引きで3群（C1 / C2 / C3）に限る。レイヤーの内側から外側へ並べると次のとおり。**事実誤りの JSDoc 訂正だけはこの3群の外にあり、見つけた時点で直す**（ADR-035）。

### ドメインモデルへの影響

**無い。** 運用値のうちドメインが決める性質（ロックアウトの上限の存在・decay の存在）は既に `IdentityTuning` の JSDoc に書かれており、本 Issue が動かすのは**値の確定形の宣言**だけである。`spec/async/index.md` の3類型の全数表（`event.type` / `jobs.kind`）は**1行も動かない**。

### ユースケース / アプリケーションロジック

- **`packages/core/src/application/delivery/tuning.ts`** — **値は1つも動かさない**（ADR-019 で `dlqRetentionMs` の値上げを撤回した）。モジュール JSDoc の「Values here are provisional — declarations, not measurements」と literal `#38`（7 / 23 / 31 / 143 行目）を、**ADR-008 の導出根拠と限界**（プラットフォーム上限と1件の過去実測からの導出であり実走行の測定ではない / claim 側のソートは件数上限では有界にならない / `jobs.kind` の handler が入った時点で再測定する）へ書き替える。`listQuarantinedEventsLimit` の「provisional」も外す。
  - **`dlqRetentionMs` の JSDoc には ADR-019 の限界を書く** — この値が縛るのは **consumer が引く前の未配送分**であって「DLQ にメッセージが留まる時間」ではない。DLQ ハンドラは全件を即 ack するので、滞在時間は consumer のバッチ到着間隔で決まる。
- **`packages/core/src/application/identity/tuning.ts`** — 同様に「Values here are provisional」を導出の記述へ置き換える。**値は動かさない**。`resetRequestWindowMs` を**足さない**（ADR-013 — 読み手が無い）。
- **`packages/core/src/application/delivery/types.ts`** — `QuarantinedEventCursor` の JSDoc（146 行目）から「provisional / #38」を外し、**確定形であることと `completed_at` が NULL の行の限界**（ADR-006）へ書き替える。
- **DTO もユースケースも1つも増えない。** `DeliveryBacklog` / `DeleteQuarantinedEventResult` は**足さない**（対応する RPC を実装しないので読み手が無い。ADR-016）。

### アダプター / 永続化 / 外部連携

- **`packages/core/src/adapters/cloudflare/schema/plan.ts`** — ADR-020 の決定に従い、**lease 側2本の索引定義に先頭列 `status` を足す。部分述語は保つ。**

  ```sql
  CREATE INDEX IF NOT EXISTS jobs_lease_idx   ON jobs          (status, lease_until) WHERE status = 'running'
  CREATE INDEX IF NOT EXISTS outbox_lease_idx ON outbox_events (status, lease_until) WHERE status = 'publishing'
  ```

  **`schema_version` は動かさず、migration step も足さない**（`spec/database/index.md:866`「未配備のあいだは初回バージョンの DDL を拡張する」）。**既に初期化済みのローカル DO は作り直しが要る**（`CREATE INDEX IF NOT EXISTS` は既存の索引を再定義しない）— 手順は AC-27 の `rm -rf apps/web/.wrangler/state` と同じもの。
- **`packages/core/src/adapters/cloudflare/alarmSchedule.ts`** — **runnable 側2本にだけ冗長述語を足す。lease 側2本は1文字も変えない。`INDEXED BY` は使わない**（ADR-020）。

  ```sql
  SELECT min(next_run_at) AS v FROM jobs
    WHERE status IN ('pending','running') AND status = 'pending'
  SELECT min(lease_until)  AS v FROM jobs
    WHERE status = 'running'
  SELECT min(next_run_at) AS v FROM outbox_events
    WHERE status IN ('pending','publishing') AND status = 'pending'
  SELECT min(lease_until)  AS v FROM outbox_events
    WHERE status = 'publishing'
  ```

  `"Limit: none of the four is a seek to the minimum."` の段落は**削除**する。代わりに JSDoc へ残すのは次の2つ。

  1. **冗長述語が要るのは runnable 側2本だけであり、その理由**（プランナは `status = 'pending'` が部分索引の述語 `status IN ('pending','running')` を含意すると推論しないので、構文的に満たしてやる必要がある）。**lease 側にそれが無いのは、索引定義の先頭列がその役を果たすからである**
  2. **保護の射程**（冗長述語を消しても例外は上がらず、黙って `*_completed_idx` へ落ちて遅くなるだけである。守りはステップ3 の EQP アサーションである）
- **`durableObjectBase.ts`** — **maintenance RPC は1本も足さない。** 事実誤りの JSDoc 訂正だけは ADR-035 / ADR-036 に従って行う（`listQuarantinedEvents` の `?? 0` の射程と `requeueQuarantinedEvent` の列数）。**export も挙動も型も動かさない。**
- **`rowRunner.ts`** — **触らない。** claim の `SELECT` の走査とソート（ADR-008 の改訂で導出表に加えた項）は**本 Issue では減らさない**。順序が飢餓の回避に効くという `spec/database/index.md:471` の判断は動かさず、コストを運用値の材料として記録するだけにする。
  - **`WHERE status IN ('pending', ?)` のバインドをリテラル埋め込みへ変える案は採らない**（ADR-021）。実測では変えると `*_runnable_idx (status=? AND next_run_at>? AND next_run_at<?)` に切り替わり `spec/database/index.md:457` / `:1026` の断定が真になるが、**これは ADR-001 の線の外（記録だけでは受け入れ条件が自己矛盾する変更ではない）である。** 乖離は**別 Issue で追跡する**（ステップ6 の6番）。**spec も runbook も乖離そのものを書かない。**

### UI / プレゼンテーション

**変更なし。** 画面も HTTP ルートも増えない。`apps/web/app/presentation/operatorRoute.ts` は**作らない**（ADR-015）。**デザインゲートの対象は無い。**

### 設定 / インフラ

- **`apps/web/wrangler.{staging,production}.toml.tpl`** — **触らない**（ADR-019 で `dlqRetentionMs` の値上げを撤回したので、`--message-retention-period-secs 600` は据え置き。`OPERATOR_TOKEN` の `secret put` 行も WAF の手順も置かない。ADR-012 / ADR-015）。
- **`apps/web/.dev.vars.example`** — **触らない**（新しい秘密が無い）。
- **`infra/cloudflare/pulumi/`** — **触らない**（#79 の持ち分。ADR-018）。

---

## 実装ステップ

### 1. 前提の実測と、委任元の全数の洗い出し（コードを書く前に済ませる）

- **対象:** 計測と調査のみ。成果は ADR-008 / ADR-014 / ADR-020 の裏取りと、ステップ7 で runbook に載せる数値・手順
- **やること:**
  1. **索引の EQP を取り直す**（ADR-020 の再確認）— `schema/plan.ts` と同一の DDL に対して、lease 側は**再定義後の索引で `INDEXED BY` 無し・冗長述語無しのまま** `*_lease_idx` を選ぶこと、runnable 側は**冗長述語を足したときだけ** `*_runnable_idx` を選ぶことを確認する。あわせて**現状の4本が `SCAN` を含まないこと**も確認する（AC-20 の assertion を索引名にしなければならない理由）
  2. **claim 側の EQP を取る**（ADR-008 / ADR-021）— **結論を先取りせず、`rowRunner.ts:174-181` の現物の文をそのままの形（`WHERE status IN ('pending', ?)`。第2項はバインドパラメータ）で測る。** 期待は `SEARCH ... USING INDEX *_completed_idx (status=?)` + `USE TEMP B-TREE FOR ORDER BY` であり、**`next_run_at` は索引制約ではなく残余述語に落ちる**（`jobs` / `outbox_events` の両方。3周目 arch P-001 を実測で裏取り済み）。記録するのは2つ — **走査量は「実行可能集合」そのものに比例する**こと、**ソート対象は「実行可能集合 ∧ `next_run_at <= now`」の件数**であること。**どちらも `LIMIT` では有界にならない。** 参考として `status` をリテラルで埋めた場合に `*_runnable_idx (status=? AND next_run_at>? AND next_run_at<?)` へ切り替わることも測るが、**これは採らない案の裏取りであって本 Issue の変更対象ではない**（ADR-021）
  3. **DLQ の実体を確認する**（ADR-019 の再確認）— `queueHandlers.ts` の `handleDlqBatch` と `runQueueBatch` に `retry()` が無く全件 ack であること、`wrangler.toml` と両 `.tpl` が DLQ に consumer を紐付けていることを確認する。**「DLQ の滞在」「DLQ の再駆動」が実在しない**という結論を runbook の DLQ 章（見出し `The queue side: the DLQ`。現行の番号は 8.6）の入力にする
  4. `getResetMailMaterials` の1呼び出しの所要時間を既存の DO 統合スイートで計測する（ADR-014）。**一過性の計測であり、テストには残さない。** 計測条件（miniflare / ローカル / 何の1呼び出しか / 計測日）を必ず記録する。**成立しない場合の扱いは AC-39 に従う**
  5. `wrangler queues info` で DLQ の `message_retention_period` を確認する手順が成立するかを確かめる（成立しなければ runbook の確認手順を「確認手段なし」と書く）
  6. **DO 内データの確認方法を実測する**（AC-28 / ADR-022）— `apps/web/.wrangler/state/v3/do/<script>-<ClassName>/<hash>.sqlite` を `sqlite3` で開き、**どのテーブルが在るかと、hash から locator を逆引きする手段があるかを測る。結論を先取りしない。** 3周目 arch P-002 を実測で裏取りした結果は次のとおりで、runbook にはこの形で書く。
     - 各ファイルは miniflare が張る **`__miniflare_do_name (id INTEGER PRIMARY KEY, name TEXT)`** を持ち、**`idFromName` に渡した locator をそのまま保持している**（現物: `dir:g1:b0`〜`dir:g1:b15` の16 バケットと、`UserDataDurableObject` 側の userId そのもの）。したがって **`for f in …/*.sqlite; do sqlite3 "$f" "SELECT name FROM __miniflare_do_name"; done` で hash → locator の逆引き表が作れる**。**runbook に「逆引きできない」と書かない**
     - **現物のローカル DO ファイルは `__miniflare_do_name` しか持たず、`_meta` も業務表も無い** — DO が作られただけで migration ゲートを通っていない状態がありうる。**業務表・索引を見るにはゲートを通す操作（ログイン等）まで踏む必要がある**ことを、Phase 4 の再初期化確認と runbook 章立て6 の両方に書く
     - **本番側は逆引き以前にファイルへ触れる手段が無い**（得られるのは `read-schema-version` が返す1値だけ）。限界はここに置く
  7. **`spec/` の委任元を全数で洗い出す**（coverage S-001）— `spec/` に literal `#38` は0件で「実体は運用設計が定める」という脱番号化された形なので、機械的なゲートでは追えない。`git grep -n "運用設計" -- spec` を起点に**委任元（ファイル:行）→ 対応 AC** の対応表を `research.md` へ置く。**対応 AC が無い行は、AC を足すか「本 Issue の委任ではない」理由を書くかのどちらかにする**（ステップ10 で全行が埋まっていることを確認する）
  8. **リモートに DO インスタンスが存在しないことを確認する**（3周目 arch S-005 / ADR-020）— (b') が `schema_version` を動かさずに済む本当の条件は「DO を叩く経路が無いのでインスタンスが作られていない」ことであり、**#73（request Worker のデプロイ不可）ではない**（`deploy:<stage>:state` は通るので、判定を #73 に預けると state だけ先にデプロイされた瞬間に根拠が切れる）。**今日は確認手段が無いので「未配備」として記録し、その記録が根拠であることを ADR-020 と runbook の schema migration 章に明記する。** 万一リモートに v1 の DO が存在した場合は `CREATE INDEX IF NOT EXISTS` が新定義を張らず、EQP テストは新規 DO しか見ないので何も検出しない — そのときは C1 の形が v2 の migration step へ変わるので、**ステップ4 の前に判明させる必要がある**
- **理由:** ステップ3・4・7 の入力。実測なしに索引と値を決めると、#51 が残した食い違いを繰り返す。(7) が無いと「委任を全数で閉じた」が検証できない。(8) が無いと C1 の形そのものが後から変わりうる

### 2. spec の最小訂正

- **対象ファイル:** `spec/database/index.md` / `spec/inventory/adapter.md` / `spec/testcases/async/outboxDelivery.md` / `spec/inventory/test.md`
- **変更内容:** ADR-017 の4点だけ。**行を足さない。全数列挙・全数表・制約2本のいずれも伸ばさない。**（**着手時点の契約であり、最終範囲ではない** — レビュー中に ADR-029 が5点目、ADR-030 が6点目を足し、対象ファイルに `spec/usecases/identity.md` が加わって**6点・5ファイル**になった。**最終範囲の正本は ADR-030 の Consequences**、その宣言形は ADR-034。この手順書は据え置く）
  1. **索引定義のセルと用途セルを直す** — `spec/database/index.md:458` の `jobs_lease_idx` を `(status, lease_until) WHERE status = 'running'` へ、`:565` の `outbox_lease_idx` を `(status, lease_until) WHERE status = 'publishing'` へ。**同じ行の用途セルも「DO がリセットされた行の回収」から「Alarm の張り直し」へ揃える**（3周目 arch S-004）— `:471` が「回収用の `*_lease_idx` は Alarm の張り直しの材料であって、claim の入口ではない」と明示しており、回収そのものは claim の `SELECT` が行うので、用途セルだけが `:471` と食い違ったまま残る。**定義セルを触るのと同じ行の中の話であり、行は増えない**（C3 の規則の内側）。**セルの書き替えであって行の追加ではない**
  2. **断定に runnable 側だけの条件を並記する** — `spec/database/index.md:517`「4本はいずれも宣言済みの索引の先頭列等値 + 次の列の最小で引ける」と `spec/inventory/adapter.md:167` の `ADP-outbox-relay-001` にある同じ断定に、**runnable 側2本は部分索引の述語（`status IN (…)`）を構文的に満たす形で書く必要があること**を並記する（素朴に `WHERE status = 'pending'` とだけ書くとプランナは `*_completed_idx` を選ぶ）。**lease 側2本には条件を書かない** — (1) の再定義で無条件に真になるため
  3. **spike の記述を訂正する** — `spec/database/index.md:480` の「値は実装が spike で出して運用設計が確定する」を、「**spike は `jobs.kind` の handler が1つでも実装された時点で実施する。それまでの値はプラットフォーム上限からの導出である**」という形へ改める（ADR-008）
  4. **索引形の検証手段の注記を直す** — `spec/testcases/async/outboxDelivery.md:14` の「索引で解ける形への分解は…**実装レビューの確認項目とする**」を `EXPLAIN QUERY PLAN` のアサーションで機械的に確認する旨へ直し、**同じ文の前段にある「本ケースが PASS / FAIL を判定するのは**この2点だけである**」を3点へ整合させる**。`spec/inventory/test.md:874` の要約行も**同じ文を持つので両方直す**。**行数（台帳の総数）は変えない**（#68 が追跡している乖離を増やさないため）
- **理由:** C1 で実測と断定が入れ替わる。断定は spec の持ち分なので、実装より先に条件を書く

### 3. EQP アサーションを追加し、**赤を確認する**

- **対象ファイル:** `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`（**`durableObject.integration.test.ts` ではない。** 3周目 arch S-002 — 対象の4本は `alarmSchedule.ts` の文であり、同モジュールの振る舞いテスト（`nextAlarmTime` / `rearm`）が既にこのファイルにある。`durableObject.integration.test.ts` は RPC エントリのスイートで 1,000 行超。**このテストは索引欠落の唯一の検知手段**なので、次に索引を触る人が最初に開くファイルに置く）
- **変更内容:**
  1. Alarm 再武装の4本について `EXPLAIN QUERY PLAN` を実行し、**それぞれが目的の索引名を選ぶ**ことを assert する（`jobs_runnable_idx` / `jobs_lease_idx` / `outbox_runnable_idx` / `outbox_lease_idx`）。**`SCAN` の有無だけを見る形にしない** — 現行4本は `SEARCH ... USING INDEX *_completed_idx` で `SCAN` を含まないので、その assertion は修正前でも通ってしまう
  2. **この時点で実行し、4本とも落ちることを確認する。** ステップ4 はまだ入れない
  3. アサーションは `schema/plan.ts` が張る現物の DDL に対して回す。**これが索引欠落の唯一の検知手段である**（ADR-020 — (b') では索引が落ちても例外は上がらず、黙って遅くなるだけ）。索引の削除・改名・部分述語の変更・冗長述語の削除のいずれでも落ちる形にする
  4. **テストは `apps/web/.wrangler/state` を1バイトも読まない**（3周目 arch S-001）。`vitest.config.do.ts` は `miniflare.persist` を設定しておらず、DO プールはメモリ上に DO を作る。**赤/緑の原因をローカル state に帰さない** — `rm -rf` が要るのはステップ4 の `pnpm dev` 側の手動確認だけである
  5. **workerd の `SqlStorage.exec` は `EXPLAIN QUERY PLAN` でもバインド数の一致を要求する**（再武装の4本は無引数なので影響しない）。結果行の列名は `detail`
- **理由:** AC-20。**テストを実装より先に置くのは、「修正前に落ちる」ことを番号順のまま確認できるようにするため**（ステップ4 を入れてから revert して赤を見る、という手順を実装者に発明させない）

### 4. 索引定義と Alarm 再武装クエリを直す（ステップ3 を緑にする）

- **対象ファイル:** `packages/core/src/adapters/cloudflare/schema/plan.ts` / `packages/core/src/adapters/cloudflare/alarmSchedule.ts` / `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts`（コメント `:51-53`）
- **変更内容:** 設計節のとおり。DDL 2行（lease 側の索引定義に先頭列 `status` を足す。部分述語は保つ）と、runnable 側2本への冗長述語。**`INDEXED BY` は使わない。`schema_version` も migration step も動かさない。** `"Limit: none of the four is a seek to the minimum."` の段落を削除し、設計節の2点（冗長述語が要る理由の射程 / 保護の射程）を JSDoc に残す
- **`schema.integration.test.ts:51-53` のコメントも直す**（3周目 arch S-003）— 「The three indexes per asynchronous-work table are also the premise of the Alarm's four-way minimum: **each of its four statements is a seek only because they exist.**」は**現状偽**であり、**C1 後もそのままでは正確にならない**（runnable 側は冗長述語があって初めて seek になる）。`alarmSchedule.ts` の JSDoc だけを直すと同じ断定がテスト側に残る。射程つきの形（lease 側は索引定義が、runnable 側は冗長述語が seek を成立させる）へ書き替える
- **ローカル DO の作り直しが要るのは `pnpm dev` 側だけである**（3周目 arch S-001）— 初期化済みの `.wrangler/state` は旧定義の索引を持ち、`CREATE INDEX IF NOT EXISTS` では再定義されないので、手動確認の前に `rm -rf apps/web/.wrangler/state` を実行する（AC-27 に書く手順そのもの）。**ステップ3 の EQP テストはこの state を読まないので、テストの赤/緑には無関係である**
- **理由:** ADR-020。再武装のコストを backlog サイズから独立させる。**claim 側のソートは残る**（ADR-008 の改訂 / 章立て12）

### 5. 運用値を確定形にする

- **対象ファイル:** `packages/core/src/application/delivery/tuning.ts` / `packages/core/src/application/identity/tuning.ts` / `packages/core/src/application/delivery/types.ts` / `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts`（478 / 901 行目のコメント）
- **変更内容:** 設計節のとおり JSDoc を書き替える。**値は1つも動かさない**（ADR-019）。`jobsMaxRowsPerChunk` の JSDoc に「1行あたり1 bind を超える文はこの値を分母で割って使う」を追記する。`dlqRetentionMs` の JSDoc に ADR-019 の限界（縛るのは未配送分であって DLQ 滞在時間ではない）を書く。統合テストの `#38` コメント2件は「確定値だが、テストは宣言値に依存せず縮めて回す」という理由の記述へ書き替える（**テストの構造自体は変えない**）
- **既存テストは値を動かさないのでそのまま通る** — `tuning.test.ts` の制約検証も `wranglerConfig.test.ts` の `dlqRetentionMs / 1000` との突き合わせも、現行値（600,000 / `600` 秒）で緑のままである
- **足すテストは `delivery/__tests__/tuning.test.ts` の2本だけである**（`QUEUE_RETRY_FLOOR_MS = 90_000` を宣言値の側と1 ms 下の拒否の側から留める）。**JSDoc が床の数を書き下ろすなら、その数を落とすテストが要る**（ADR-033）。**3本目（床がちょうど通る側）は足さない。値は1つも動かさない**
- **理由:** AC-19。「provisional」が残っていると受け入れ条件4 の「確定している」を満たせない

### 6. 追跡 Issue を起票する

- **対象:** GitHub Issue（下書きは `.thread/38/progress.md`）
- **変更内容:** runbook が `なし（#NNN）` と書く先が存在しないものを起票する。**既存 Issue でカバーされているものは切らない**（D1 の残骸は #79、退会 saga と `poison` 経路は #74、鍵ローテーションは #67、`pnpm start` / request デプロイは #73、DLQ 滞留の能動通知は #23）。起票候補:
  1. **operator 到達経路と maintenance RPC 2本の実装**（本 Issue が設計を書き切ったもの。ADR-015 / ADR-016）
  2. **PITR 必須ステップを実行する手段が無い件**（対象の表が未実装であることも含めて1本にまとめる）
  3. **DO 単位のシード投入・Alarm 強制発火・backoff 早送りの手段が無い件**（マニュアルテストの前提。既存 Issue の有無を先に確認する）
  4. **3階層の上限の spike の再測定**（`jobs.kind` の handler が入った時点。#12 / #74 のどちらかへコメントで紐づけるのでも可）
  5. **`spec/async/index.md` の「DLQ の再駆動」の保証と実装の乖離**（ADR-019 (3)。DLQ ハンドラを retain 側へ変えるか、pull consumer にするか、保証を落とすかの設計判断が要る。**#23 とは別物である** — あちらは滞留の能動通知であり、こちらは再駆動の不在）
  6. **claim の `SELECT` が `*_runnable_idx` を選ばない件**（ADR-021。`spec/database/index.md:457` / `:1026` の断定が現状偽。`rowRunner.ts` の `WHERE status IN ('pending', ?)` を `descriptor.leasedStatus` のリテラル埋め込みへ変えれば断定が真になることまで実測済みで、提案形として Issue 本文に載せる。**#68 とは別物である** — あちらは台帳の総数の乖離）
- **理由:** `CLAUDE.md`「実装が規則に追いついていない箇所は、閉じるか Issue で追跡する。docs に記録しない」

### 7. `docs/runtime_cloudflare.md` を書く

- **対象ファイル:** `docs/runtime_cloudflare.md`（全面置き換え）
- **章立て:**
  1. **トポロジ** — request / state の2 Worker、User Data DO と Identity Directory DO、Queue 1本 + DLQ 1本、**relay は各 DO の `alarm()` の中で回り固有の Worker を持たない**、consumer と DLQ ハンドラは request Worker の `queue()`。**独立した relay / consumer / pruner / dlq Worker は存在しない**。**D1 は復活しない**（binding は残るが読み手はゼロ。撤去は #79）
  2. **設定ファイルとレンダリング** — 6ファイル（ローカル2 + `.tpl` 4）、**4本の `.tpl` はいずれもソースエントリを指す**（`main` に経路分けは無い。request 側がソースエントリであることが #73 の原因そのもの）、`[[migrations]] tag = "v1"` + `new_sqlite_classes`、**`[exports.*]` を採らない理由**（`[[migrations]]` と排他・一方通行・`wranglerConfig.test.ts` がピン留め）、`script_name` の一致がプラグインで**黙って無視される**こと、Queue の provisioning（**producer binding は state 側 / consumer・DLQ binding は request 側**）、Pulumi が provision するもの（Zone / D1 / Queue 2本）と**しないもの**（DO namespace）、**`{ protect: true }` を残す理由と解除手順**（`pulumi state unprotect`。使う場面は #79）
  3. **秘密の帰属と設定手順** — 帰属表（`SESSION_SECRET` / `MAIL_PROVIDER_API_KEY` / `DIRECTORY_ROUTING_SECRET` = request、`IDENTITY_MAIL_ENCRYPTION_KEY` / `PROVIDER_IDEMPOTENCY_KEY` = state）、生成、`wrangler secret put` を**役割別 config に対して**行うこと、ローテーション方針、**ローカルでは分離が成立しない**こと、**DO の中から出ない鍵と request Worker 側の写像鍵の区別**（無限定に「HMAC 導出鍵は DO の中から出ない」と書かない）、**この表は全数ではない**こと（3本目の導出鍵は #12、previous keyring と鍵コミットメントは #67、`worker-configuration.d.ts` が宣言する帰属未定義の2本）
  4. **デプロイ** — Before first deploy の6手順、**state → request の順**、`deploy:<stage>:all` の連鎖、**#73 により request Worker は今日デプロイできない**、スキーマを進めるリリースは**ロールバック不可**、`pnpm preview` の前提（`pnpm build:cf` 済み・`.wrangler/deploy/config.json` 経由・`APP_URL` が 3000 固定なのでポートがずれる）。**「デプロイ前手順（今日実行できる）」と「デプロイ後にしか意味を持たない手順（#73 で不可）」を節見出しで分ける**（ADR-010）。**スキュー期間の運用上の帰結をここに置く**（ADR-024。3周目 coverage P-001）— **スキーマを進めるリリースは、その時点で publish 済みのメッセージを送信材料 RPC の migration ゲートで焼き切って DLQ へ落とす。復旧手段は無く、利用者の再依頼が唯一の出口である。** これが**本文を持つ側**であり、8.6 からはここを参照する（同じ事実を2箇所で育てない）。**実体だけを書き、spec との乖離は書かない**（乖離の追跡は 8.6 が持つ Issue 番号と同じもの）
  5. **観測できない帯域外設定** — DLQ の `message_retention_period`（**600 秒のまま。この値が縛るのは consumer が引く前の未配送分であって DLQ 滞在時間ではない** — ADR-019）/ **`queueMaxRetryPeriodMs` の実挙動**（wrangler のキーが無く宣言値は保証ではない）/ WAF のレート制限。**3つともリポジトリから設定有無を観測できない**。章4 と同じく**デプロイ前 / デプロイ後**で分けて注記する
  6. **schema migration とローカル状態** — lazy migration の流れ、fail-closed（コード期待より `schema_version` が大きいと `SystemError`、`alarm()` にも掛かる、`poison` にしない、バックオフを掛けない固定間隔で張り直す、**Alarm を消さない**）、失敗時の再実行、**未配備のあいだは v2 を新設せず初回バージョンの DDL を拡張する**、**ローカル DO 状態の破棄** `rm -rf apps/web/.wrangler/state`（専用 script は無い。**索引定義を変えたときはこれが必須である** — `CREATE INDEX IF NOT EXISTS` は既存の索引を再定義しない）、**DO 内データの確認方法**（ADR-022）— ローカルは `.wrangler/state/v3/do/<script>-<ClassName>/<hash>.sqlite` を直接読む。**各ファイルの `__miniflare_do_name` が `idFromName` に渡した locator をそのまま持つので、hash → locator の逆引き表は全走査で作れる**（コマンドを載せる）。**ファイルが `__miniflare_do_name` しか持たない状態がありうる**こと（DO が作られただけで migration ゲートを通っていない）と、**業務表・索引を見るにはゲートを通す操作まで踏む必要がある**ことを並記する。**限界は本番側にある** — ファイルへ触れる手段が無く、得られるのは `read-schema-version` が返す1値だけ
  7. **Alarm** — 1 DO 1本が relay パスと jobs パスを多重化、**各パスが独立した件数上限**、再武装の4本の最小の合成と**索引で解ける形**（**runnable 側だけが冗長述語を要する理由**と、**索引が落ちても例外は上がらず黙って遅くなるだけである**こと。守りは EQP テスト）、leased 行を `lease_until` で数える理由、**期限処理が遅延・重複したときの確認方法**（何を見れば遅延と判別できるか / 重複は at-least-once の帰結であり異常ではないこと / ローカルで観測する手順と本番で観測できないこと）、**fail-closed の DO は relay もしないので滞留は失われた配送ではない**、fail-closed の DO の検知手段と**その限界**（横断発見の手段が無い）、**`sweep-reset-tokens` の無条件投入の帰結**（リセット依頼を捌いた bucket は drain まで Alarm を張ったまま。課金・可観測性の材料）
  8. **配送の operator 導線**（中心章）
     - 8.1 **end-to-end は1箇所で観測できない** — 責務分界は「Queue に入る前か後か」の1本。**発行元 DO へ ack を書き戻さない**
     - 8.2 **到達経路（設計であって手順ではない）** — **この章の手順はいずれも今日は実行できない。** 経路の名前と形、到達制御の3案の評価（**Cloudflare Access / 専用ホスト名 + routes 分離 / bearer 秘密**。採る案と理由は ADR-015）、監査ログの要件（載せる4項目 `entry` / `locator` / `outcome` / `eventId` と、載せないもの）、公開するエントリの範囲、**実装を受け取る Issue 番号**、**現状の代替手段は存在しない**こと（wrangler に DO の RPC を叩く口は無く、state Worker の `fetch` は 404 を無条件に返すだけで何もルーティングしない）
     - 8.3 backlog の観測 — `read-delivery-backlog` の**名前と契約**（読みのみ・**migration ゲートの対象である**（fail-closed の DO ではこの RPC 自体が `SystemError` を返す。「ゲートを通す」という両義的な書き方をしない）・`pendingCount` / `publishingCount` / `oldestCreatedAt` の3値・`quarantined` を数えない）、**fail-closed の徴候は「増える」ではなく「読めない」**、`read-schema-version` での切り分け、**未実装（#NNN）**
     - 8.4 DO 側（`outbox_events` の `quarantined`） — `list-quarantined-events`（6列・上限50・keyset カーソル `(completed_at, id)`・`completed_at` 昇順。**RPC はあるが到達手段が無い**）/ `requeue-quarantined-event`（`owner_token` 再採番が露出窓を閉じる唯一の手段。同上）/ `delete-quarantined-event`（**名前と契約は確定・未実装**。**再駆動を先に試す**。**TTL 切れは再駆動で片付く**ので明示削除の適用範囲は「再駆動しても `pending` から動かない場合」に絞る）。**一斉隔離**時のページングの回し方
     - 8.5 **DO 側（`jobs` の `poison`）** — `list-poisoned-jobs` の**件数上限 50 とカーソル形式** `(completed_at, operation_key)` の keyset（`list-quarantined-events` と揃える。tie-break が `id` でないのは `jobs` の主キーが `operation_key` で返す5列に `id` が無いため。ADR-006）/ `requeue-poisoned-job`（`terminal_reason` を残す。`cleanup-material-lost:*` の行は再投入の対象ではない）/ `delete-poisoned-job`（**名前と契約は確定・未実装**。1 RPC = 1 行 / `WHERE operation_key = ? AND status = 'poison'` の等値2条件 / `{ deleted: boolean }` / `rearm()` しない / `cleanup-material-lost:*` の行はここで消す。ADR-005）。**`poison` は prune の対象外で自動では減らない**こと、**fail-closed / `poison` の operator エスカレーション経路は 8.2 の到達経路に相乗りする**こと、**3本とも実装は #74** であり**現状の代替手段が無い**こと
     - 8.6 Queue 側（DLQ） — **`なし`。** 節の先頭に **「DLQ ハンドラは記録して破棄する（`queueHandlers.ts` の `handleDlqBatch` は全メッセージを無条件に ack する）。したがって『DLQ にメッセージが滞在する』も『DLQ を再駆動する』も実体として存在しない」**を置く（ADR-019）。**得られるのはハンドラが落とすログ1行（`event.id` と `type` だけ）である。** `spec/async/index.md:170` が言う operator 導線2つのうち、Queue 側は**現状ログの読み取りに縮んでいる**。**DLQ に落ちた時点で何が失われ何が残るか**を書く — 失われるのはそのメッセージ（配送の1回分）、残るのは発行元 DO の `published` 行とログ1行。**`published` になっているので `requeue-quarantined-event` の対象ではなく、DO 側からも回収できない**。**落ちる典型的な契機は、スキーマを進めるデプロイのスキュー期間である**（本文は章4 が持つ。ここからは参照する。ADR-024）。**手順を再駆動があるかのように書かない。** 乖離の追跡は #NNN（ステップ6 の5番）
     - 8.7 **DLQ への到達制御** — `(event.id, owner_token)` が宛先と生リセットトークンを引ける**持参人証**であること、読める者を絞る運用、**メッセージの写しを残さない**。**メッセージ自体は即 ack で消えるが、ログ行は残る**ので、到達制御の対象はログの読み手でもある
     - 8.8 一斉隔離とストレージ逼迫（**監視項目**） — `quarantined` と `poison` は prune の対象外で自動では減らない。**Identity Directory DO はバケット共有**なので逼迫は同 bucket の全ユーザーに及ぶ
  9. **個人情報と秘密の取り扱い** — DO の ID / routing key に生メールアドレス・SSO subject を使わない、**衛生規則の禁止則2条**（Queue メッセージ全体をログへ出さない・載せてよいのは `event.id` と `type` まで / DLQ を外部の監視基盤・ログ集約先へ転送しない）、`owner_token` の明示的例外と代償、**保証範囲は「載らない・永続化されない」であって「DO の境界を出ない」ではない**（consumer 側のログ方針を緩める根拠に使わせない）、**2条が守られていることの確認方法**（レビュー観点と、**実行できる grep のコマンド** — ログ呼び出しに `message.body` / `payload` / `ownerToken` / `to` が渡っていないことを見る形）、**DO の ID / routing key の規則の確認方法**（同じくレビュー観点と grep）、**発信元単位のレート制限として何を置くか**（WAF ルールの対象パス・キー・窓の制約。実装は #18。**デプロイ前チェックリストの必須手順には置かない**理由も書く）、**dev のエラーオーバーレイは redaction 境界の外**なので秘密の非露出を `pnpm dev` の画面で判定しない
  10. **maintenance 経路の全体** — 全数表（実装済み3本 + 未実装分を Issue 付きで + **名前と契約だけ確定した3本**（`read-delivery-backlog` / `delete-quarantined-event` / `delete-poisoned-job`）を明示列挙する。「2本」と書かない）、**到達制御は 8.2 の設計を参照**、`cancel-reservation` は operator 経路ではないこと。**ローテーション4エントリは表に載せるだけにする**（ADR-023。3周目 coverage P-003）— **`spec/rotation/index.md` が運用設計へ委ねている実体**（移送の実行前承認・実行監査の様式・チャンクサイズ `:52` / 両ローテーションのデプロイ順序の手順化 `:157` / 両鍵の同時漏えい時の順序の選択と手順 `:159` / 旧 bucket 宛リンクの失効の告知 `:16` / ローテーション maintenance 経路の到達制御・実行前承認・監査 `:198`）は**本 Issue では書かず、#67 が受け取る**ことを表の脚注に1行で書く。**PITR 側の `:205` だけは章11 (c) が持つ**
  11. **データライフサイクル** — ユーザー単位エクスポート（DO 単位でデータが閉じていること・**上限の導出規則**と数値の確定が #15 であること）、退会・完全削除（Identity Directory DO と User Data DO の扱い・部分失敗の復旧・`purge-user-mappings` は最後の砦）、**PITR**（**保持期間**・復旧単位は DO 1個・**対象を発見する手段ではない**・**必須ステップ4つ**・**配送と `owner_token` も巻き戻る**・必須ステップと再配送の実行順序・退会済みアカウントへの実行は禁止し承認手続きの対象）。**加えて次の3点を並べる**（3周目 coverage P-002。委任元は順に `spec/database/index.md:898` / `:901` / `spec/rotation/index.md:205`）
     - (a) **PITR 実行そのものの承認・監査の実体** — 誰が承認し、何を監査記録に残すか。**退会済みアカウントへの実行が承認手続きの対象であること（`:902`）とは別項として書く**（あちらは禁止の例外扱い、こちらは通常の PITR の手続き）。監査に載せる項目は 8.2 の監査ログの規約（載せてよいものの列挙で書く / 応答本文を写さない）に揃える
     - (b) **`reset_request_windows` も巻き戻る** — **順序に依存せず効く副作用**であり（必須ステップ4つの前後どちらでも効く）、`claimWindow` が同じ窓で `true` を返して**未使用トークンの全置換（利用者の手元のリンクが死ぬ）と2通目の発行**を招く。**表そのものが未実装（#12）なので実体は `なし`** である
     - (c) **PITR で復元した bucket の checkpoint は無効として扱い、移送を再駆動してから退役を判定する**（`spec/rotation/index.md:205`。**退役デプロイの直前に checkpoint を再読することも同じ手順に含める**）。**rotation の運用実体のうちこれだけを本 Issue に残す非対称の理由は ADR-023** — 落とすと漏えい鍵の退役判定が安全側に倒れない
  12. **運用値** — `DELIVERY_TUNING_DEFAULTS` と `IdentityTuning` の**全フィールド**の表と確定根拠。**配送の制約は2本で全数、スロットル窓はその外側の別の1本**。**導出であって実測ではない**という限界と再測定の条件。**claim 側の走査とソートは件数上限では有界にならない**という限界（ADR-008 の改訂 / ADR-021。`spec/database/index.md:471` の委任がここで閉じる。**走査は実行可能集合ぶん**（現物は `status` がバインドなので `next_run_at` が残余述語に落ちる）、**ソートは due で絞った集合ぶん**。**再武装を seek にしても1起床のコストは backlog サイズから独立しない**。**索引名は書かない** — 現状の索引選択は `spec/database/index.md:457` / `:1026` の断定と食い違っており、扱いは追跡 Issue の持ち分なので、確定形として誤った索引名を刻まない）。**スロットル窓の長さと `expires_at` の猶予**（単一の設定値を2層が読む規則と置き場所）。読み手がまだ無い値（スロットル窓 / エクスポート上限 / レート制限）は置き場所と受け取る Issue を明記。**1クエリの結果セット合計サイズ上限は「実測不能・出典は公式ドキュメント・依存する設計は無い」として1行置く**。**バケット共有 DO の占有時間の実測値・計測条件・計測日**（ADR-014。**判断は行わない**ことを明記）
  13. **マニュアルテストの前提手段** — 全数 + 実体3値（`あり` / `ローカルのみ` / `なし（#NNN）`）。**出典は `spec/manual-tests/` の全ファイル**（account / settings / timeline / trash ほか）であり、**ファイル横断で重複を畳んだうえで全数を出す**（配送・account 側に寄せない。`settings.md` の過去日付メモのシード投入・`timeline.md` の複数日データの準備・`trash.md` の `purge_after` が過去の状態を作る手段と `purge-trash` の強制発火も含める）。**全ユーザー共通のデータベースに SQL を流す手段は存在しない**こと、**Queue 側の retry は DO 側の早送りでは進まない**こと、**配送は非同期かつ at-least-once なので待ち時間があり同じメールが複数届きうる**こと
  14. **既知の限界と追跡 Issue** — #73 / D1 の残存（#79）/ operator 到達経路の不在（#NNN）/ **DLQ の再駆動の不在（#NNN）**/ PITR 手段の不在 / シード投入の不在 / 複数 operator の識別不可
- **書き方の規約:**
  - 手順を持つ節すべてに実体3値を並記する（ADR-010）。**実体が `なし` の手順を省略しない**
  - **3値の判定は「本番で今日実行できるか」で行う** — コードの存在では判定しない。`あり` = 本番で実行できる / `ローカルのみ` = `pnpm dev` では実行できるが本番では手段が無い / `なし（#NNN）` = どちらでも実行できない（ADR-010）
  - **3値を増やさずに「デプロイ前 / デプロイ後」を節見出しで分ける**（ADR-010）。`wrangler secret put` / `wrangler queues update` / Pulumi の `up` は**今日実行できるので `あり`** であり、その先が #73 で止まることは章4・5 の見出しの側で示す
  - **実体が `なし` の節は、手順を実体があるかのように書かない。** 「経路は未実装（実装は #NNN）」「現状の代替手段は ○○（あるいは存在しない）」を節の先頭に置いてから契約を書く
  - **乖離そのものを書かない。** 「spec はこう言っているが実装はこうである」は `CLAUDE.md` が禁じる書き方であり、書くのは**実体3値と Issue 番号への参照**だけにする（ADR-019 (3)）
  - `docs/` 配下に現存する D1 アダプターについての記述が残っていることと、それが旧ランタイム前提ではない正当な記述であることを、**具体名つき**で1箇所に記録する（`docs/test.md` の D1 テストプロジェクトの記述と `docs/backend_implementation_example.md` の D1 アダプターの言及。AC-2）
- **理由:** 本 Issue の中心。AC の大半がここに落ちる

### 8. `README.md` を同期する

- **対象ファイル:** `README.md`
- **変更内容:**
  - `:51` の「D1 carries the legacy `users` path only」を実態（binding は残るが**ランタイムの読み手はゼロ**。撤去は **#79**）へ
  - `:55` / `:81` / `:126` の「#38 が書くまで」という暫定参照を、`docs/runtime_cloudflare.md` への通常の参照へ置き換える
  - Quick Start の `pnpm db:migrate` の位置づけを実態に合わせる（D1 は起動に必要か否かを実測して書く）
  - Database migrations 節を DO の lazy migration + 残存 D1 の2本立てにし、**per-stage の D1 スクリプトは Pulumi が作らない名前を指しており動かない**ことを **#79** 付きで書く
  - `pnpm start` の非起動と request Worker のデプロイ不可を **#73 として1箇所にまとめる**（現在は起動の話だけが書かれ、デプロイ不可が書かれていない）
  - `pnpm preview` / `pnpm start` の `APP_URL` 注記（3000 固定なのでポートがずれ、`og:url` / canonical が食い違う）
- **理由:** AC-35。ドキュメント側スコープの残り半分

### 9. `CLAUDE.md` を突き合わせる

- **対象ファイル:** `CLAUDE.md`（差分が出た場合のみ）と `.thread/38/progress.md`（突き合わせ結果の記録）
- **変更内容:** 次の**14 項目を1つずつ**コードと突き合わせ、**項目単位で「一致」か「是正（差分の内容）」かを `progress.md` の突き合わせ表に記録する**（AC-36）。**差分ゼロでも表は残る** — 記録が無いと「突き合わせた結果一致」と「突き合わせていない」が区別できない
  - 「Reference runtime」のエントリポイント2項目（request Worker の fetch + `queue()` / **Outbox relay は entry point を持たず各 DO の `alarm()` の中**）
  - 「Key concepts」5項目（Unit of Work / Retry strategy / Input validation / Storage limits / Outbox delivery）
  - 「Asynchronous execution contract」7項目
  - **broad `try / catch` の許可箇所リストには手を入れない**（#76 が二重化の解消を宣言しており、ここで足すと減らそうとしている重複を1つ増やす）
- **理由:** AC-36。`CLAUDE.md` は Issue 本文が言う「警告の但し書き」を持っていない（コメント4 で読み替え済み）ので、ここでの作業は突き合わせと**その記録**である

### 10. 静的ゲートと最終確認

- **対象:** リポジトリ全体
- **変更内容:**
  1. `pnpm typecheck && pnpm lint:fix && pnpm format && pnpm test`
  2. `git grep -n "#38" -- spec docs packages apps infra README.md CLAUDE.md lint` が**0件**（`git grep` を使う。`grep -rn` はビルド成果物 `apps/web/dist` / `apps/web/.wrangler` を拾って恒常的に非0になる）
  3. `docs/` 配下**4ファイル**に D1 era の記述が正本として現れないことを grep で確認する。**検出語は英語の実在形に揃える** — `processed_events` / `relay worker` / `pruner` / `dlq worker`（現状いずれも0件なのでゲートとして機能する）。**`D1` 単独は判定に使えない**（`docs/test.md` に9行、`docs/backend_implementation_example.md` に2行の正当なヒットがある）ので、**この2ファイルの既知の正当ヒットはホワイトリストとして runbook に根拠つきで記録済みであること**を確認する（AC-2）
  4. `spec/` の全数宣言を壊していないことを確認 — 「配送の運用値の制約は2本」「3類型の全数表」「maintenance 経路の全数列挙」「索引一覧の行数」「`spec/inventory/test.md` の台帳総数」を読み直し、**いずれも行数が変わっていない**ことを確かめる
  5. **ステップ1(7) の委任対応表の全行に AC 番号（または「本 Issue の委任ではない」理由）が入っている**ことを確認する
  6. `plan.md` の受け入れ基準表の「対応ステップ」欄が、このファイルの最終的な番号と一致していることを確認する
- **理由:** AC-2 / AC-37。とくに (2)・(4)・(5) は「委任を全数で閉じ、かつ全数宣言を伸ばしていない」ことの機械的な確認になる

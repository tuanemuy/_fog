# 修正の実行計画 — R1

台帳: `.thread/38/review/triage.md`（全33件 / fix 20 / fix-editorial 13）

## 全単位で共有する確定事実（各担当へそのまま渡す）

事実確認済み。**この5点は再調査しないこと。**

1. **maintenance RPC の実装は3本**（`durableObjectBase.ts:236,263,329` = `readSchemaVersion` / `listQuarantinedEvents` / `requeueQuarantinedEvent`）。うち**呼び出し元があるのは `readSchemaVersion` の1本だけ**（`apps/web/app/server.cloudflare.ts:96` の `handleDiagnostic`）。呼び出し元が無いのは**2本**。
2. **8.3–8.5 が説明するエントリは7本**（`read-delivery-backlog` / `list-quarantined-events` / `requeue-quarantined-event` / `delete-quarantined-event` / `list-poisoned-jobs` / `requeue-poisoned-job` / `delete-poisoned-job`）。**このうち実装済みは2本**。「名前と契約だけ確定した3本」（`:668`）とは別の「3」である。
3. **backoff の実値**: `backoffDelayMs(attempt, base, max) = min(base × 2^attempt, max)`（`delivery/tuning.ts:300-307`）、`outboxRelay.ts:169-183` / `jobRunner.ts:286-302` はともに `nextAttempt = attempt + 1` を渡し `nextAttempt < maxAttempts(=5)` の間だけ backoff する。**実際に掛かる待ちは 2 s / 4 s / 8 s / 16 s の4回 = 30 秒**。ADR-008 が言う 31 秒は `1+2+4+8+16` の数え方。**`relayBackoffMaxDelayMs = 300,000` は attempt ≥ 9 でしか到達せず、現行では一度も効かない。**
4. **Pulumi はどのスタックも未設定**: `resources/Pulumi.{staging,production}.yaml` は `accountId: REPLACE_WITH_CF_ACCOUNT_ID` / `zoneName: example.com` / `appHostname` / `appUrl` がプレースホルダ、`routes/Pulumi.<stage>.yaml` は `accountId` が同じ。`pulumi login` / プロバイダトークン / `wrangler login` は runbook のどこにも書かれていない。
5. **#84 の射程は `spec/database/index.md:457` / `:1026` だけ**である。本文は修正形（`rowRunner.ts` のリテラル埋め込み）について「閉じたうえで `spec` 側は1文字も動かさなくてよい」と明言しており、**`:1027` / `:1030` は #84 を閉じても偽のまま残る**。#58 は **CLOSED**。

## 委譲単位

**5単位。ファイルの重なりは無い。単位間に順序依存は無く、並行実行してよい。**

### 単位A — runbook（最大単位）

- **担当する指摘ID:** runbook B-001 / B-002 / B-003 / B-004 / B-005 / W-001 / W-002 / W-003 / W-004 / W-005 / W-006 / W-007 / W-008、application B-001（runbook B-003 と同一）/ W-001（runbook 側の半分）/ W-002 / W-005 / W-006
- **触るファイル:** `docs/runtime_cloudflare.md` **のみ**
- **方針の要点:**
  - `:17` を「実装済み2本は呼び出し元が無く **None**。`read-schema-version` は実装済みかつ呼び出し元があるが診断ルート限定なので **Local only**」の形へ。`:915` も「two implemented maintenance RPCs have no caller」へ。**「3」が出る `:17` / `:445` / `:668` / `:915` を1つずつ射程確認する**（`:668` の3は正しい）
  - `:445` を「including the **two** that are implemented」へ
  - `:765` を「cap。現行 `*MaxAttempts = 5` では到達しない（到達には attempt ≥ 9 が要る）。曲線が伸びたときの歯止め」へ、`:766` を「2+4+8+16 = 30 秒（総経過の数え方では 31 秒）で隔離。`createIdentityTuning` の予約 TTL 下限 62,000 ms はこの2周ぶん」へ。`:772` / `:773` の `same` が訂正後を指すことを確認
  - **11.3 に (d) を新設** — 退会済みアカウントへの PITR 禁止と、例外の承認手続き（(a) の一般手続きとの差分: 何を追加で承認するか / 誰が承認できるか / PITR 保持期間の経過で退会が不可逆になること）。`:705` の「(11.3)」と `:746` の "below" を新設項へ向ける
  - **4.1 の先頭に「手順0: 前提」** — `Pulumi.<stage>.yaml` の5値と `routes/Pulumi.<stage>.yaml` の2値、`pulumi login` とプロバイダトークン、`wrangler` の認証。プレースホルダの実物 `REPLACE_WITH_CF_ACCOUNT_ID` を名指しして5章と繋ぐ。あわせて**各コードブロックの直前に cwd を1行**（`# from apps/web` / `# from the repo root`）、6章に `sqlite3` が要ることを1句
  - `:67` に4語の literal と実行できる `git grep` を 9.2 と同じ体裁で
  - `:173` から「three」を外す（`DIRECTORY_ROUTING_SECRET` は写像鍵で設計上 request Worker に居る、と書く）。`:177` の数え方は据え置き
  - `:299` を「two of the three are settable; the retry period is not a setting at all」へ
  - トポロジ図の consumer エッジを **`events queue` から request Worker へ**戻す
  - `:84` に `--show-secrets` を含める
  - `:856` を過去形へ（#58 は CLOSED。判断の受け皿が今どこにあるかを1句）
  - `:767` / `:768` の「What fixes it」に **ADR-008 の導出**（20 × 100 = 2,000 行/ジョブ ≒7 ms、10 × 2,000 = 20,000 行/起床 ≒70 ms、#37 の実測 3.4 ms/1,000 行、Workers の CPU 予算に対する余裕）を移す
  - `:762` を ADR-008 の根拠（1行1 `send()` の**ネットワーク**上限であり CPU ではない。jobs と独立に持つ）へ差し替え。`max_batch_size` との一致に因果があるかのように書かない
  - 12.4 の「Settled values」直後に、制約 `window < resetTokenTtlMs`（正本 `spec/database/index.md:786`）と現行値での成立（900,000 < 3,600,000）、**読み手が入るまで何もこれを検査しない**（#12 の時点で `createIdentityTuning` に第3の検査として足す）を1文
  - `:754` に「正本は `tuning.ts` / `identity/tuning.ts` の宣言であり、この表はその写しである。値を動かしたらこの表も動かす（機械的な突き合わせは無い）」を1文
  - `:307` / `:331` の "this issue" を規則だけに縮める
- **禁止:** 12.5 に索引名を書かない（AC-40）。DLQ 再駆動があるかのような手順を書かない（ADR-019）。値は1つも動かさない。

### 単位B — アダプター / テスト

- **担当する指摘ID:** adapter W-001 / W-002 / W-003（コード側の写しのみ）/ W-004 / W-005、spec W-003
- **触るファイル:** `packages/core/src/adapters/cloudflare/alarmSchedule.ts` / `schema/plan.ts` / `__tests__/alarmSchedule.integration.test.ts` / `__tests__/schema.integration.test.ts`
- **方針の要点:**
  - `alarmSchedule.ts` の JSDoc ブロックを2つに割る。定数側に「4本を1本にまとめない理由 / 冗長述語 / 保護の射程」、`nextAlarmTime` 側へ「次の起床時刻 / `null` の意味 / leased 行の算入 / 実行可能集合の定義」を戻す
  - EQP テストの既存 `it` の本体に `expect(ALARM_MINIMUM_QUERIES).toHaveLength(expected.length)` を1行足す（**新規テストケースは足さない** — plan「テストは1本も足さない」）
  - `describe("the Alarm's four minima are index seeks")` または各 `it` 名に **`(TC-outboxDelivery-006)`** を付ける。構造・アサーションは変えない
  - テストコメントの「before this issue's fix」を時点非依存へ（「`SCAN` の不在は `*_completed_idx` からの `SEARCH` でも成立するので、拒否したいプランを拒否できない」）。`not.toContain("SCAN")` が補助条件であることを半行で添える
  - `schema/plan.ts` の `MigrationPlan`（または `applyAsyncWorkTables`）に**限界を1文**: 「この規則が覆うのは新しいオブジェクトの追加だけである。既存の索引・表の定義変更は `IF NOT EXISTS` では既存 DO に届かないので、DO インスタンスが1つでも存在したら v2 ステップが要る」。**参照で代替しない**
  - 写しの縮約は `schema/plan.ts:75-84` と2つのテストコメントに限る。**runbook `:393-395` と `spec/database/index.md:517` / `spec/inventory/adapter.md:167` は触らない**（AC-20 / AC-21 が要求）
- **禁止:** 索引定義・冗長述語・アサーション内容を変えない。`INDEXED BY` を入れない。

### 単位C — application 層の JSDoc

- **担当する指摘ID:** application W-001（`tuning.ts:9-10` 側の半分）/ W-003 / W-004 / W-007
- **触るファイル:** `packages/core/src/application/delivery/tuning.ts` / `delivery/types.ts` / `identity/tuning.ts` / `delivery/__tests__/tuning.test.ts`
- **方針の要点:**
  - `delivery/tuning.ts:9-10` の "one past reading" を、どの測定かを特定できる形（**#37 の実測 3.4 ms / 1,000 行**）へ
  - `delivery/tuning.ts:245-247` の制約1の理由を実体非依存へ（「配送が budget を使い切って届いたときに、リンクがまだ TTL の内側であること」= runbook `:806` の形）。制約2 の "DLQ re-drive" の言い回しも同様に。`__tests__/tuning.test.ts:25-26` のコメントも揃える。**乖離そのものは書かない**（ADR-019）
  - `identity/tuning.ts:18-21` の「so it moves whenever that curve does」を「the floor moves with that curve, and a value at or below it is rejected at construction」へ
  - `delivery/types.ts:149-153` の Limit に **`durableObjectBase.ts:299` の `?? 0`** を含める（境界行が NULL ならカーソルが 0 へ潰れ、次ページが先頭へ巻き戻る）。**`?? 0` そのものは変更しない**
- **禁止:** 値・型・検証ロジックを1つも変えない（AC-19「値は1つも動いていない」）。`durableObjectBase.ts` を触らない。

### 単位D — spec

- **担当する指摘ID:** spec B-001（**要確認の裁定待ち**）/ W-001 / W-002、application B-002（**要確認の裁定待ち**）
- **触るファイル:** `spec/database/index.md` / `spec/usecases/identity.md`
- **方針の要点:**
  - `:506-515` のコードブロックの runnable 側2行を現物と揃える（`WHERE status IN ('pending','running') AND status = 'pending'` / `WHERE status IN ('pending','publishing') AND status = 'pending'`）。**ブロック内2行の書き替えで行は増えない**
  - `:480` の `****` を1組ずつ閉じる形へ（`ではない。** **relay パス`）。判定内容は変えない
  - **（裁定後）** `:1027` / `:1030` の**用途セル**を `:458` / `:565` と同じ「Alarm の張り直し（leased 行の `min(lease_until)`）」へ寄せる。`:1032` と重複するなら回収側の主体を claim の `SELECT` として書き直す。**セルの書き替えで行は増やさない・減らさない**。裁定が (b) になった場合は spec を触らず **#84 にコメントで `:1027` / `:1030` を射程へ追加**する
  - **（裁定後）** `spec/usecases/identity.md:11` 末尾の「いずれも暫定値であって測定値ではない」を `:480` へ加えた訂正と同型へ（「(ii) は構築時の下限不等式からの導出、(iii) はドメインの3規則が要求する形からの選択であって、いずれも実走行の測定ではない。測定の材料（実ログイン traffic の field data）は存在しない」）。**文の書き替えだけで行を足さない**
- **禁止:** maintenance 経路の全数列挙・3類型の全数表・制約2本・索引一覧の行数・`spec/inventory/test.md` の台帳総数を1行も動かさない。`:457` / `:1026`（#84 の射程）を触らない。

### 単位E — `.thread/38/` の作業記録

- **担当する指摘ID:** spec W-004 / W-005
- **触るファイル:** `.thread/38/testing.md` / `.thread/38/adr.md` / `.thread/38/steps.md`
- **方針の要点:**
  - `testing.md:548` の「45 箇所」を **57**（`research.md:151-157` の集計と同じ数）へ。あわせて「和集合の行数は本 PR の `:480` 訂正により着手時 62 → 現在 61 になる」を1句。`research.md` は着手時点の記録として正しいので触らない
  - `adr.md:588`（ADR-019 (2)）と `steps.md:72`（ステップ1(3)）の「章 8.5」を **8.6** へ。ADR-024 は既に 8.6 と書いているのでそちらへ揃う
- **注:** 単位D の裁定結果が spec B-001 について ADR-028 を覆す場合、**ADR-028 に「前提（#84 の射程）が偽と判明したため改訂」を追記する**のもこの単位が行う。

## 要確認（メイン / ユーザーが裁定）

| # | 指摘 | 争点 | 推奨 |
|---|---|---|---|
| 1 | `spec/database/index.md:1027,1030` | **ADR-028 の前提が偽**である（#84 の射程は `:457` / `:1026` のみで、#84 を閉じても `:1027` / `:1030` は偽のまま残る）。ADR を覆して本 PR で直すか、#84 の本文を広げて ADR の前提を事実にするか | **(a) 用途セルを書き替える。** `:458` / `:565` に採ったのとまったく同じ形の変更で行は増えず、C3 の「行を足さない」の内側。放置すると `CLAUDE.md`「閉じるか Issue で追跡する」のどちらにも落ちない |
| 2 | `spec/usecases/identity.md:11` | 差分外のファイルであり、plan.md の C3 は「spec の訂正は4点に限る」と明示している。**5点目を認めるか** | **fix（認める）。** 矛盾を作ったのは本 PR の `identity/tuning.ts`「settled」化であり、`:480` を訂正したのと同じ理由が同じ強さで掛かる。文の書き替えのみで全数列挙は伸びない |

**この2件が裁定されるまで単位D は着手できない**（W-001 / W-002 の2件だけ先行してよい）。他の4単位は裁定を待たずに進めてよい。

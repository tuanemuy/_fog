# 修正方針 — PR #72 / Issue #51 / Round 4

対象: `review-004.md` の Warnings 10件（Blockers 0）。台帳（`triage.md` / `triage-keys.md`）と Key を突き合わせ、既出は判定を継承した。W-008 は「新規（`docs/runtime_cloudflare.md` 本文とバナー）」と「既出（README の但し書き3箇所）」に分かれるので 8a / 8b に割った。**総件数 11**。

## 判定一覧

| ID（R4） | Key | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| W-001 | `apps/web/app/server.cloudflare.ts:queue()/DLQ の処分` | fix | R3 裁定「DLQ の失敗は `ack` + ベストエフォートのログ」を entry 側の batch 全体 catch が破っているリグレッション | 0 |
| W-002 | `apps/web/tsconfig.json:exclude/state 側型検査の消失` | fix | R3 の `exclude` で `worker-configuration.state.d.ts` がどの program からも到達不能になり、AC-15 の生成2本が保証0になったリグレッション | 0 |
| W-003 | `apps/web/app/server.cloudflare.ts:138/ログと disposition の順序` | fix | 同一スライスが2箇所で「disposition が先、記録は後」を守りテストまで持つのに、`queue()` 直下だけ守っていない | 0 |
| W-004 | `adapters/cloudflare/durableObjectBase.ts:363/fail-closed の setAlarm` | fix | JSDoc の「This never throws.」に対する担保がこの1行だけ欠けており、CLAUDE.md「保証にはテストか型、さもなくば限界の併記」に反する | 0 |
| W-005 | `コメント/弁明調の記述` | fix（**継承**） | R1 で fix 済みの Key と完全一致。`tuning.ts:6` / `durableObjectBase.ts:168` / `userDataDurableObject.ts:19` に同種が残存 | 1 |
| W-006 | `adapters/cloudflare/jobRunner.ts+rowRunner.ts/チャンク上限の解放` | fix | `spec/database/index.md` L481 の「同じトランザクション」を契約が構造的に満たせない。**ハンドラ0件の今が変更コスト最小** | 0 |
| W-007 | `adapters/cloudflare/durableObjectBase.ts:runUnitOfWork/migration ゲート` | fix | シームが「後続はここを通す」と宣言しながら fail-closed の権威を通さず、規約が慣習依存になっている（ADR-016 / ADR-017 と両立する形で閉じる） | 0 |
| W-008a | `docs/runtime_cloudflare.md:1-4+本文/docs-drift` | fix | バナーが「何が消えたか」を経緯として列挙しており CLAUDE.md「ギャップは docs に記録しない」に反する。本文は #51 が偽にした記述そのもの | 0 |
| W-008b | `README.md:55,81,126/docs-drift` | wont-fix（**継承**） | R2 で fix 済みの Key と一致。3箇所の但し書きは R2 裁定の産物で、1箇所へ集約すると「無条件の配備手順として指している」という R2 指摘が再発する（文言の追随だけ W-008a の単位で行う） | 1 |
| W-009 | `domain/identity/__tests__/eventTypeRoster.test.ts:74/走査の限界` | fix | 走査が `identity.` 接頭辞に限られる限界だけが限界節に無く、`"memo.created"` が落ちないことを実測で確認済み | 0 |
| W-010 | `domain/common/event.ts:11-15/限界記述の不正確さ` | fix | 「行が DO を出ていない」という理由が送信材料 RPC の `eventId`（Queue を往復する引数）には掛からず、読み手が誤って一般化しうる | 0 |

**集計: fix 9 / wont-fix 1 / defer 0 / 継承 2（うち fix 1・wont-fix 1）/ 総件数 11。**
（fix の内訳: domain 2 / application 1 / adapter 3 / worker-infra 3。W-005 は fix 9 に含む。）

## リグレッション2件を「元の指摘を再発させない形」で閉じる

### W-001 — DLQ batch と events batch で処分を分ける

R3 の裁定は2つある: (i) DLQ ハンドラは失敗しても `ack` + ベストエフォートのログ、(ii) throw を `queue()` から出さない。今の entry は (ii) だけを満たして (i) を破っている。両立する形は**処分を batch の宛先で分けること**で、両方の裁定を entry 側でも成立させる:

- `handleQueueBatch` と同じ判定（`DLQ_QUEUE_SUFFIX`）で fallback を分岐し、**DLQ batch は `ackAll()`、events batch は `retryAll()`**。判定の定数は `queueHandlers.ts` にあるものを使い、entry 側で接尾辞を再宣言しない（R1 の「接尾辞判定は1箇所・テストで固定」の裁定を割らない）。
- **ログは自前の `try / catch` で包み、disposition を必ず後段に置く**（W-003 と同じ是正。他2箇所と順序が揃う）。
- container 構築と fallback を `queueHandlers.ts` 側の関数へ移し、entry はその1本の委譲だけにする。**entry モジュールは TanStack Start の仮想モジュールを引くのでテストから import できない**ため、テスト可能な位置に置くこと自体が「同じ穴を entry に再び開けない」担保になる。`createQueueContainer` が決定的に throw する条件で events / DLQ の2 batch を駆動し、`retryAll` / `ackAll` を観測するテストを2本足す。

### W-002 — 衝突を成立させないまま state 側の型検査を効かせる

R3 の裁定（`exclude` で衝突を成立させない・生成コマンド2本は AC-15 の要求として残す）はどちらも維持する。足りないのは「生成物を読む program が1つも無い」ことなので、**別 program を1本足して、その中でだけ生成物を読む**:

- `apps/web/tsconfig.json` の `exclude` はそのまま（`Cloudflare.GlobalProps.mainModule` / `StringifyValues` の TS2717 / TS2300 は依然として成立しない）。**加えて、下の表明ファイルも main program からは `exclude` する**（`StateEnv` はグローバル宣言なので main では解決できない）。
- `apps/web/tsconfig.state.json` を足し、`include` を **`worker-configuration.state.d.ts` + 表明ファイルの2本**に絞る。生成物の `mainModule: typeof import("./app/worker/cloudflare/state")` が state entry を引き込むので、state 側の実体はこの program で型検査される。
- **生成物を読むだけでは保証にならない**ので、型レベルの表明を1ファイル置く: (a) `Cloudflare.GlobalProps["durableNamespaces"]` が state entry の export 名に含まれること（`new_sqlite_classes` と再 export のズレが赤くなる）、(b) `StateEnv["EVENTS_QUEUE"]` が `StateWorkerEnv["EVENTS_QUEUE"]` に代入可能であること（Queue producer binding の消失が赤くなる）。
- `@repo/web` の `typecheck` を `tsgo && tsgo -p tsconfig.state.json` にして root の `pnpm typecheck` に載せる。
- **限界を1文で併記する**: 生成物の secret 項目は `wrangler types` が**ローカルの `.dev.vars`（gitignore 対象）**から拾うので機械ごとに異なる。したがって表明は `wrangler.state.toml` から決まる項目（Queue producer / DO クラス名）に限り、`PROVIDER_IDEMPOTENCY_KEY` のような secret は表明の対象にしない。
- 現行コメントの「A consumer of `StateEnv` imports it from the file explicitly」は成立しないので削り、「この program だけが読む」に書き替える。ADR-023 の Consequences（「state 側 binding の増減が検出されない」という限界）は本修正で一部が閉じるので、`adr.md` に追補1文を入れる。

## 個別の検証結果

### Adapter W-001（= W-006）チャンク上限の解放が別トランザクション

- **(a) 主張は成立する。** `spec/database/index.md` L481 は「その時点の進捗をコミットするのと同じトランザクションで `status` を `pending` へ戻し、`lease_until` / `owner_token` を解放して次の起床へ回す」と書いている。実装の `JobHandler` は `(context) => Promise<JobHandlerResult>` で、進捗のコミットはハンドラ自身の `transactionSync` に属し、`{kind:"yield"}` の記帳は `runJobsPass` が**別の** `storage.transactionSync(() => applyJobResult(...))` で行う（`jobRunner.ts` の結果記帳ブロック / `rowRunner.ts:releaseForNextWakeUp`）。同一トランザクションは構造的に成立しない。
- **(b) 今日は無害という認識は正しい。** `JobHandlerRegistry` は `AsyncWorkDurableObject` の `config.jobRegistry ?? {}` で、#51 は1件も登録しない（`plan.md` スコープ「11種の `jobs.kind` の実装」は除外、`TerminalStageSelector` の JSDoc も「#51 registers no handlers」と明記）。`yield` を返す主体が存在しないので経路自体が到達不能。加えて仮に分かれても回復は lease 満了の再 claim で、at-least-once とハンドラの冪等性が吸収する。
- **(c) 直すコスト < 契約を固定するリスク。** ハンドラが0件の今なら変更は「`yield` に同期クロージャを1つ足し、記帳側の `transactionSync` の中で呼ぶ」だけで、移行対象の実装が存在しない。#12 / #64 がハンドラを書いた後に同じ変更を入れると、全ハンドラの進捗コミット位置の設計をやり直すことになる。**よって今 fix する。**
  - 形: `{ kind: "yield"; nextRunAt: Date; commit?: (sql: SqlStorage) => void }` とし、`applyJobResult` の `transactionSync` 内で `commit` → `releaseForNextWakeUp` の順に実行する（非同期ポートは載らない。`transactionSync` の中で `fetch` を呼べない規約は保たれる）。
  - 併せて**限界を1文**: `jobsMaxChunkIterations` / `jobsMaxRowsPerChunk` はランナーからは強制できず（反復はハンドラの内側で起きる）、`JobHandlerContext.tuning` を読むハンドラ側の責務である旨を `JobHandler` の JSDoc に書く。これは「保証の限界の併記」であって、spec との差の記録ではない。

### Adapter W-002（= W-007）`runUnitOfWork` がゲートを走らせない

- **spec / ADR の責務分担**: ADR-017 が「判定（throw）は RPC エントリと `alarm()` の先頭に置く」と決め、実装ではその先頭処理が `enterRpc()`（locator 解決 → `runMigrationGate` → tuning 構築 → ゲートが job を撒いたときだけ `rearm`）。ADR-016 は `runUnitOfWork` を「**UoW を走らせて張り直す**唯一の口」と定義しており、**ゲートを走らせるとは書いていない**。つまり現状は ADR どおりで、規約違反ではない。
- 一方 ADR-016 は「**#12 / #64 のユースケース RPC はこのシームを通す**」を引き継ぎ事項にしており、その引き継ぎ先が `enterRpc()` を別途呼ぶことは**どこにも束縛されていない**（ADR-016 自身も「必ずシームを通すは型で強制されない」を限界として認めている）。fail-closed は「書き込みを1行も通さない」ことが要件なので、書き込みの唯一の口であるシームがゲートを通らないのは穴として残る。
- **裁定: `runUnitOfWork` の先頭で `await this.enterRpc()` を呼ぶ。** ゲートは冪等（`sqlite_master` と `_meta` の読み2本、`allowInitialize:false` の DO は1行も書かない）で、RPC エントリ側の `enterRpc()` は**残す**（UoW を走らせない読み取り専用エントリ＝`list-quarantined-events` などもゲートを要するので、シームへ一本化はできない）。ADR-017 の「先頭で判定」とも矛盾しない（シームはエントリ本体の内側なので throw はそのまま値エンベロープに載る）。
- 併せて JSDoc に「シームがゲートを通すので、後続スライスは `envelope(() => this.runUnitOfWork(...))` だけで fail-closed が効く」を1文。テストは fail-closed の DO でシームを呼び、`SystemError(SCHEMA_VERSION_AHEAD)` になり1行も書かれないことを1本足す。

### Worker W-003（= W-008）`docs/runtime_cloudflare.md` と README

- **Key の判定**: README 側（L51 / L79 / L126 の但し書き3回）は台帳の `README.md:55,81,126/docs-drift`（R2 fix 済み）と**一致**。3箇所は R2 裁定が「参照先ごとに局所の但し書きを添える」と決めた産物であり、1箇所へ集約すると各参照が無条件の手順に見える（= R2 の指摘の再発）。→ **wont-fix（継承・再指摘 +1）**。
- **`docs/runtime_cloudflare.md` 側は新規 Key。** R1 の単位でバナー文言を強めた際に本文へは手を入れておらず、Key として立ったことがない。バナーが「何が消えたか」「どのコマンドが存在しないか」を列挙しているのは CLAUDE.md「ギャップは閉じるか Issue で追跡する — docs には記録しない」に照らして**別の問題**として扱える。→ **fix**。
- **#38 との線引き**: `plan.md` スコープの除外は「運用手順書（`docs/runtime_cloudflare.md` / README 同期を含む）」＝**新しい運用手順を書くこと**。#51 が偽にした記述を落とすのは同期ではなく後始末なので、スコープ内と判定する。本文（Worker matrix / Deployment / Cron triggers / Retry budget / Secrets ほか）を削り、**表題 + 現在の権威への転送（`.tpl` ヘッダ / `.dev.vars.example` / `README.md` / `CLAUDE.md`）+ #38 への追跡1行**のスタブにする。README の3箇所は文言だけ「#38 が書くまでスタブ」に追随させる（集約はしない）。

## 実行計画

同一ファイルが2つの単位に現れないように割った。

### 単位 A — Queue entry の処分分岐

- 含む指摘: W-001, W-003
- 触るファイル: `apps/web/app/server.cloudflare.ts`, `apps/web/app/worker/cloudflare/queueHandlers.ts`, `apps/web/app/worker/cloudflare/__tests__/queueHandlers.integration.test.ts`
- 要点: container 構築と batch 全体の fallback を `queueHandlers.ts` のテスト可能な関数へ移し、entry はその委譲1本にする。fallback は DLQ batch を `ackAll()`、events batch を `retryAll()` に分け、ログは自前の `try / catch` で包んで disposition の後段に置く。`createQueueContainer` の決定的 throw を2 batch で駆動するテストを2本。

### 単位 B — state 側生成物の型検査を効かせる

- 含む指摘: W-002
- 触るファイル: `apps/web/tsconfig.json`, `apps/web/tsconfig.state.json`（新規）, `apps/web/app/worker/cloudflare/stateEnv.check.ts`（新規）, `apps/web/package.json`, `.thread/51/adr.md`
- 要点: `exclude` は維持し（衝突は成立させない）、生成物と表明ファイルだけを含む state 専用 program を足して `typecheck` に載せる。表明は config から決まる項目（`durableNamespaces` ↔ state entry の export、`EVENTS_QUEUE` ↔ `StateWorkerEnv`）に限り、`.dev.vars` 由来の secret 項目は対象外とする限界を1文で併記。成立しない退避路の記述を削り、ADR-023 に追補1文。

### 単位 C — `durableObjectBase` の3点

- 含む指摘: W-004, W-007, W-005（`durableObjectBase.ts:168` の該当箇所）
- 触るファイル: `packages/core/src/adapters/cloudflare/durableObjectBase.ts`, `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts`
- 要点: fail-closed 経路の `setAlarm` を `try / catch` で包み、失敗をログして `return`（他4箇所と同形）。`runUnitOfWork` の先頭で `await this.enterRpc()` を呼び、fail-closed の DO でシームが1行も書かないテストを1本。シームの JSDoc は ADR-016 が求める「なぜ本番コードとして置くか」の1文へ畳み、スコープ弁明の節を落とす。

### 単位 D — `yield` の解放を進捗と同じトランザクションへ

- 含む指摘: W-006
- 触るファイル: `packages/core/src/adapters/cloudflare/jobRunner.ts`, `packages/core/src/adapters/cloudflare/rowRunner.ts`, `packages/core/src/adapters/cloudflare/__tests__/jobRunner.integration.test.ts`
- 要点: `JobHandlerResult` の `yield` に同期クロージャ `commit?: (sql: SqlStorage) => void` を足し、記帳側の `transactionSync` の中で `commit` → `releaseForNextWakeUp` を実行する。`commit` が throw したときは解放も落ちて lease 満了に委ねられることをテストで固定。チャンク上限がハンドラ側の責務である限界を `JobHandler` の JSDoc に1文。

### 単位 E — スコープ弁明コメントの整理（残り2ファイル）

- 含む指摘: W-005（`tuning.ts:6` / `userDataDurableObject.ts:19`）
- 触るファイル: `packages/core/src/application/delivery/tuning.ts`, `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`
- 要点: 「暫定値であること（確定は #38）」「初期化分岐の唯一の実行者は `initialize-account`（#64）」といった**現在の射程の宣言**だけを Issue 参照つき1文で残し、「なぜ #51 では測れなかったか」「テスト専用口を足さなかったか」の弁明は落とす。

### 単位 F — ドメインの限界記述

- 含む指摘: W-009, W-010
- 触るファイル: `packages/core/src/domain/identity/__tests__/eventTypeRoster.test.ts`, `packages/core/src/domain/common/event.ts`
- 要点: roster テストの限界節に「走査は `identity.` 接頭辞に限る／イベント型を定義するドメインが identity だけである前提に依存する」を1文（正規表現は広げない — `"foo.bar"` 形の文字列を大量に拾う）。`EventId` の限界節を2文に割り、DO の表から読み戻した id（relay の claim / `list-quarantined-events`）と、Queue を往復して RPC 引数として戻る id（送信材料 RPC）を分け、後者には「非空の不変条件はガードの条件1（行の存在）が包含する」を理由として書く。**コードの挙動は変えない。**

### 単位 G — 運用ドキュメントのスタブ化

- 含む指摘: W-008a（+ W-008b の文言追随）
- 触るファイル: `docs/runtime_cloudflare.md`, `README.md`
- 要点: `runtime_cloudflare.md` の本文を落とし、表題 + 現在の権威（`.tpl` ヘッダ / `.dev.vars.example` / `README.md` / `CLAUDE.md`）への転送 + #38 への追跡1行のスタブにする。経緯の列挙（消えた Worker / 存在しないコマンドの一覧）は残さない。README の3箇所は**集約せず**、文言だけ新しい状態に追随させる。

## 要確認（メインへ上げる論点）

1. **W-002 の手段** — 別 tsconfig（`tsconfig.state.json`）+ 型表明1ファイルを足して `typecheck` を2本走らせる案を推奨。生成物の secret 項目は `.dev.vars` 由来で機械ごとに異なるため、表明は config 由来の項目に限る。
2. **W-006 の契約変更** — `yield` に同期 `commit` クロージャを足す案を推奨（ハンドラ0件の今が最小コスト）。「限界を JSDoc に書いて Issue で追跡」は spec との差の記録になるので採らない。
3. **W-007 のゲート責務** — `runUnitOfWork` の先頭で `enterRpc()` を呼び、RPC エントリ側の呼び出しは残す案を推奨（読み取り専用エントリがあるので一本化はできない）。ADR-016 / ADR-017 とは両立し、覆さない。
4. **W-010 の手段** — 限界節を2文に割る案を推奨。RPC エントリで `EventId.create()` を通す案は、空文字を `nothing-to-send` へ倒す変換が1本増え、理由を漏らさない応答契約に触れるため採らない。
5. **W-008 の線引き** — `docs/runtime_cloudflare.md` の本文削除（スタブ化）は #51 の後始末としてスコープ内、新しい運用手順の執筆は #38、README の但し書き3箇所は集約しない、を推奨。

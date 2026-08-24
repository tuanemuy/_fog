# Runbook / Documentation Review #004

**Date:** 2026-08-24
**Round:** 4回目

## Summary

- **Blockers:** 0
- **Warnings:** 1
- **Verdict:** APPROVED（W-001 は次のラウンドで直せば足りる。実害は文書内の自己矛盾に留まる）

ゼロベースで `docs/runtime_cloudflare.md`（982行）を現物と1つずつ突き合わせ、runbook に書かれた検証コマンドは実際に実行した。**実行したコマンドはすべて記述どおりの出力を返した**（後述の「実行検証」）。コマンド名・binding 名・npm script・シンボル名・索引名・SQL・秘密の帰属・数値の算術・Issue 番号・章内相互参照のいずれにも実在しないものは見つからなかった。

## Blockers

なし。

## Warnings

- **[W-001]** 8.2 の「request Worker からの DO 呼び出しは診断経路だけ」が現物と食い違い、同一文書の 4.3 / 8.6 と矛盾する

  **場所:** `docs/runtime_cloudflare.md:484`（8.2 の Reality ブロック）
  「`wrangler` has no command that calls a Durable Object RPC; the state Worker's `fetch` answers 404 unconditionally and routes nothing; and **the request Worker's only DO call is the local-only schema-version diagnostic**. Outside a test process, no code path invokes them.」

  **理由:** request Worker は診断経路以外にも DO を呼ぶ。
  - `apps/web/app/worker/cloudflare/queueHandlers.ts:135-138` — mail consumer が `identityDirectoryStub(...)` を取り、`stub.getResetMailMaterials(eventId, ownerToken)` を叩く。
  - `packages/core/src/adapters/cloudflare/doStubs.ts:57 / :60 / :76 / :124` — identity ゲートウェイ経由の業務 RPC（ログイン・サインアップ）も request Worker 側から DO stub を取る。

  同じ文書の他章がこれを前提に書かれているので、8.2 の一文だけが孤立して偽になっている:
  - 4.3「The consumer picks one up and **calls that DO's send-materials RPC**」（:287）
  - 8.6「a fail-closed emitting DO (4.3), **whose send-materials RPC answers `SystemError`**」（:589）
  - 2章「the first DO stub call fails」「`GET /__diagnostics/schema-version` makes one **real** round trip」（:130）— 診断経路が「唯一の DO 呼び出し」なら本番トラフィックで stub 呼び出しが落ちる話が成り立たない。

  **意図されているのは「maintenance エントリを叩く経路が無い」であって「DO 呼び出しが無い」ではない**。段落の結論（`Outside a test process, no code path invokes them.`）は正しいので、根拠として並べた3句のうち3句目だけが射程を取り違えている。

  **提案:** 3句目に射程の限定語を入れる。たとえば「and the request Worker's only DO call **that reaches a maintenance entry** is the local-only schema-version diagnostic（業務 RPC と送信材料 RPC は DO を叩くが、maintenance エントリは1つも叩かない）」。**8.2 の Reality 判定そのもの（None / #80）は変えなくてよい。**

## 実行検証（runbook 記載のコマンドを実際に走らせた結果）

| runbook の記載 | 実行結果 |
|---|---|
| 1章の陳腐化チェック `git grep -in "processed_events\|relay worker\|pruner\|dlq worker" -- docs` / 「expected: exactly one hit — the line of this command itself」 | **一致。** ヒットは `docs/runtime_cloudflare.md:76` の1件のみ |
| 6章の DO 逆引きループ（`__miniflare_do_name` の全走査） | **一致。** Identity Directory 16件が `dir:g1:b0`〜`dir:g1:b15`、User Data 1件が userId（`01a02dba-…`）、`metadata.sqlite` 2件は空。記述と完全に同じ |
| 9.2 のログ衛生 grep（1本目、`expected: no output`） | **一致。** 出力なし（exit 1） |
| 9.2 の `git grep -n "message\.body" -- apps/web/app/worker` | **一致。** 4件 = `handleEventsBatch` の分解1件 + `loggableIdentity()` 3件。さらに「`.` を外すと prose "a message body" が5件目として混じる」という注記も実測で再現（`queueHandlers.ts:79`） |
| 9.1 の `git grep -n "idFromName" -- packages/core/src apps/web/app` | 実行可能。全ヒットが bucket locator か `userId` を渡す経路（残りはコメント／テストのモック定義）。runbook 自身が「grep は場所を示すだけで判定はしない」と限界を書いている |
| 5章 / 4.1 の `wrangler queues update <name> --message-retention-period-secs` と `wrangler queues info <name>` | **実在を確認。** `pnpm --filter @repo/web exec wrangler queues --help` に `update` / `info` があり、`queues update --help` に `--message-retention-period-secs`（60–1209600 秒）がある |

## カバレッジ

対象一覧と1対1で対応させる。

| 対象 | 判定 |
|---|---|
| `.thread/38/{adr,plan,progress,research,steps,testing}.md`（A） | **plan.md を契約として通読**（受け入れ基準・スコープ・リスク）。`testing.md` は runbook 章14 への参照の形になっており、既知の限界の列挙を2箇所で育てていないことを確認（`.thread/38/testing.md:10`）。`adr` / `progress` / `research` / `steps` は本観点の判定材料として参照した範囲のみで、指摘なし |
| `.thread/38/review/*`（20ファイル） | **スキップ申告。** レビューの足場で Phase 7 で削除される |
| `README.md`（M） | **確認。** 差分全量を読み、実物と突き合わせた。`pnpm db:migrate` を Quick Start から外した記述、D1 の「binding は残るが読み手なし / #79」、`pnpm start` と request Worker デプロイ不可を #73 として1箇所に、`pnpm preview` と `APP_URL` の注記、runbook への通常参照、`#38` の「未執筆」参照0件 — いずれも現物と一致。検証したもの: `packages/core/src/adapters/d1/client.ts` に adapter group 外の import 元が0件であること、`db:apply:<stage>` が `tanstack-start-template-d1-<stage>` を名指す一方 Pulumi の実名が `${prefix}-d1` = `tanstack-start-template-<stage>-d1` であること（**記述どおり不一致**）、内部アンカー `#database-migrations` / `#development-commands` が実在する見出しに解決すること、`docs/` が4ファイルであること。**指摘なし** |
| `apps/web/app/worker/cloudflare/state.ts`（M） | **確認。** JSDoc の訂正「There is no `fetch` handler」→「The `fetch` handler answers 404 unconditionally and routes nothing」は現物（`export default { fetch(): Response { return new Response("Not found", { status: 404 }); } }`）と一致し、runbook 1章の図（`fetch() always 404s`）および 8.2 の記述とも整合する。export も挙動も型も動いていない。**指摘なし** |
| `docs/runtime_cloudflare.md`（M） | **確認（本 PR の主成果物。982行を全文通読）。** 下の「突き合わせた事実」に詳細。**W-001 のみ** |
| `packages/core/src/adapters/cloudflare/__tests__/{alarmSchedule,durableObject,schema}.integration.test.ts`（M） | **本観点からは runbook の断定の裏付けとしてのみ確認。** 7.2 が「索引名と件数は `schema.integration.test.ts` が全リスト比較で固定し、プランの変化は `alarmSchedule.integration.test.ts` の EQP アサーションだけが捕まえる」と書いているとおり、前者は `sqlite_master` の索引名リストを `toEqual` で比較し、後者は4本それぞれについて目的の索引名（`jobs_runnable_idx` / `jobs_lease_idx` / `outbox_runnable_idx` / `outbox_lease_idx`）を assert している。**runbook の記述と一致。指摘なし**（テスト自体の妥当性は adapter 観点の持ち分） |
| `packages/core/src/adapters/cloudflare/alarmSchedule.ts`（M） | **確認。** 7.2 のコードブロック4本が現物（`alarmSchedule.ts:41-48`）と**文字列レベルで一致**。runbook が削除を宣言した "Limit: none of the four is a seek" は現物に無く、`INDEXED BY` も0件。**指摘なし** |
| `packages/core/src/adapters/cloudflare/durableObjectBase.ts`（M） | **確認。** 7.1 の起床順（(1) 再武装 →(2) ゲート →(3-a) relay →(3-b) jobs →(4) prune + 再計算）が `alarm()`（:385-469）と一致。8.4 の `list-quarantined-events` 6列・page size・`(completed_at, id)` keyset、`requeue-quarantined-event` の5列 + `terminal_reason` 保持 + `rearm()`、6章の「`read-schema-version` はゲートの外」— いずれも現物と一致。**指摘なし** |
| `packages/core/src/adapters/cloudflare/schema/plan.ts`（M） | **確認。** 索引6本の定義（`jobs_lease_idx` / `outbox_lease_idx` が `(status, lease_until)`）が 7.2 の説明と一致し、`spec/database/index.md` の訂正済みセルとも一致。**指摘なし** |
| `packages/core/src/application/delivery/__tests__/tuning.test.ts`（M） | **確認。** 5章と 12.1 が言う「床 90,000 ms を両側から固定する」テストが実在（`QUEUE_RETRY_FLOOR_MS = 90_000`、"puts the declared consumer settings at the quoted floor" / "rejects a retry period one millisecond below that floor"）。**指摘なし** |
| `packages/core/src/application/delivery/tuning.ts`（M） | **確認。** `DELIVERY_TUNING_DEFAULTS` の**全23フィールドの値**を 12.1 の表と1つずつ照合 — 全一致。「provisional」の自称と literal `#38` は0件。JSDoc と runbook の分業（JSDoc は規則、runbook は行ごとの理由）に矛盾なし。**指摘なし** |
| `packages/core/src/application/delivery/types.ts`（M） | **確認。** runbook 側に types.ts 由来の断定は無く、矛盾なし。**指摘なし** |
| `packages/core/src/application/identity/tuning.ts`（M） | **確認。** `IDENTITY_TUNING_DEFAULTS` の全5フィールドが 12.2 の表と一致。床 62,000 ms は `2 × (1000+2000+4000+8000+16000)` で成立し、「58× over」も `3,600,000 / 62,000 = 58.06` で成立。JSDoc が 12.4 のスロットル窓の帰属（#12）と矛盾しない。**指摘なし** |
| `spec/database/index.md`（M） | **本観点からは runbook との整合のみ確認。** 索引定義セル2つ・断定2箇所・spike の記述・EQP の判定点が runbook 7.2 / 12 と同じ形になっており、runbook が spec の全数宣言（配送の運用値の制約2本）を伸ばしていないことも確認（12.3 が「exactly two」、12.4 が「third value, and it is outside this pair」）。**指摘なし** |
| `spec/inventory/adapter.md`（M） | **確認。** `ADP-outbox-relay-001` の4本が runbook 7.2 と同形。**指摘なし**（`ADP-dlq-handler-001` が残す「復旧は DLQ の再駆動」は ADR-019 / #83 の持ち分で、runbook 側には再駆動の手順が1行も無いことを確認済み） |
| `spec/inventory/test.md`（M） | **確認。** `TC-outboxDelivery-006` の PASS 条件が EQP を含む形に更新され、runbook 7.2 の「EQP が唯一の検知手段」と一致。**指摘なし** |
| `spec/testcases/async/outboxDelivery.md`（M） | **確認。** 4本の発行形と「部分述語を狭める変更だけは検知できない」の限界が runbook 7.2 の Limit 文と一致。**指摘なし** |
| `spec/usecases/identity.md`（M） | **確認。** 「いずれも実走行の測定ではない」への書き換えが runbook 12.2 の「chosen against the shape the domain requires, not against measured attacker behaviour」と一致。**指摘なし** |

## 突き合わせた事実（runbook 本体、抜粋）

指摘に至らなかったが、以下はすべて現物と1対1で照合済み。

**構成・コマンド・binding**
- 設定ファイル6本（ローカル2 + `.tpl` 4）の実在と、4本すべての `main` がソースエントリを指すこと
- `pnpm cf:render:<stage>` → `@repo/infra-cloudflare` の `render` → `apps/web/scripts/render-wrangler.ts`、`pulumi ... stack output --json --show-secrets`、置換6プレースホルダ、未知名で abort、1回で2ファイル出力
- `[[migrations]] tag = "v1"` + `new_sqlite_classes`、`vitest.config.do.ts` の `useSQLite: true`、`wranglerConfig.test.ts` の固定項目（script_name 一致 / SQLite backend / consumer 設定 / DLQ 保持秒 / DLQ 名の suffix / `DIAGNOSTICS_ENABLED` が `.tpl` に不在）
- Queue の帰属（producer `EVENTS_QUEUE` は state 側、consumer 2本は request 側）と各値（25 / 30 / 3 / dead_letter_queue、25 / 30 / 1 / DLQ 無し）
- Pulumi: `resources` が Zone / D1 / Queue 2本、`routes` が `WorkersDomain` 1本、DO namespace は provision しない、`{ protect: true }` は D1 だけ、URN のプロジェクト名 `tanstack-start-template-cf-resources` と論理名 `db`、`Pulumi.<stage>.yaml` の5キー / 2キーと `REPLACE_WITH_CF_ACCOUNT_ID`
- `.tpl` ヘッダの「Before first deploy」6手順が 4.1 / 4.2 の手順1〜6と一致、`deploy:<stage>:all` が state → request の順
- `/__diagnostics/schema-version?locator=` のパスと既定 `dir:g1:b0`、bucket 形のみ受理（`DIRECTORY_LOCATOR = /^dir:g\d+:b\d+$/`）
- `[observability]` を宣言する wrangler config が6本中0本（8.6 / 8.7 / 章14 の断定の根拠）

**機密**
- 秘密5本の帰属表が `apps/web/.dev.vars.example` と**完全一致**（`SESSION_SECRET` / `MAIL_PROVIDER_API_KEY` / `DIRECTORY_ROUTING_SECRET` = request、`IDENTITY_MAIL_ENCRYPTION_KEY` / `PROVIDER_IDEMPOTENCY_KEY` = state）
- 「HMAC 導出鍵は DO から出ない」を無限定に書かない条（3章の "So do not write ... without qualification"）が `DIRECTORY_ROUTING_SECRET` を明示的に除外している
- 全数でないことの3件（#12 のリセットトークン鍵 / #67 の previous + 鍵コミットメント / `worker-configuration.d.ts` の `AI_CLIENT_TOKEN_SECRET`・`IDENTITY_RESET_TOKEN_KEY`）— 後者は実ファイルで確認
- 秘密の実値は1つも無い（`openssl rand -base64 48` のみ）
- 衛生規則2条（メッセージ全体をログに出さない / DLQ を外部へ転送しない）が 9.2 に条文 + 確認 grep つきで存在し、9.3 が「載らない・永続化されない」であって「DO を出ない」ではないと書いている

**数値の算術（自分で計算）**
- 制約左辺 `300,000 + 600,000 = 900,000`。対 `resetTokenTtlMs` 3,600,000 = 4× / 対 `publishedRetentionMs` 86,400,000 = 96×
- 床 `3 × (0 + 30,000) = 90,000`
- `relayBackoffMaxDelayMs` 300,000 は `1000 × 2^9 = 512,000` で初めて超える（attempt 9）— 記述どおり 5 では binding しない
- 終端までの curve `1+2+4+8+16 = 31 s`、実際に待つのは `2+4+8+16 ≈ 30 s`
- tier 1: `10 × 2,000 = 20,000 行 × 3.4 ms/1,000 = 68 ms ≈ 70 ms`。tier 2: `20 × 100 = 2,000 行 = 6.8 ms ≈ 7 ms`
- `reservationTtlMs` の床 `2 × 31,000 = 62,000`、`3,600,000 / 62,000 = 58.06` → 「58× over」
- Queue 既定 4 日 = 345,600,000 ms で制約1・制約2 の**両方**が破れる
- 13章 row 23: 単独編集の床 `900,000 + 1 = 900,001`、3値とも下げた場合 `90,000 + 0 + 1 = 90,001`
- 12.7: `342 ms / 500 = 0.684 ms`

**Issue 番号（`gh issue list` で全数実在確認）**
#2 / #12 / #13 / #14 / #15 / #18 / #22 / #23 / #37(closed) / #58(closed) / #67 / #73 / #74 / #79 / **#80 / #81 / #82 / #83 / #84**（新規4本 + 1本はいずれも OPEN で、タイトルが runbook の用途と一致）

**実体3値の判定**
- 8.2 / 8.3 / 8.4 / 8.5 / 9.4 / 11.1 / 11.2 / 11.3 が `None (#N)`、4.5 / 6章 / 7.3 / 7.4 が `Local only`、3章 / 4.1 / 2章 Pulumi が `Available` — いずれも冒頭の判定規則（「コードの有無ではなく本番で今日実行できるか」「後続が塞がっていても下げない」）に照らして整合
- 8.6 だけ `None` に番号が付かないのは「操作が存在しない」の表明であり、AC-10 が要求する形。節内で #83 を参照している
- 13章の3値38行を `spec/manual-tests/` 全8ファイルの TC 番号レンジと照合 — 参照先の TC はすべて実在

**D1 era**
- `docs/` 4ファイルに `processed_events` / `relay worker` / `pruner` / `dlq worker` が0件（自己参照の1行を除く）
- ホワイトリスト2件（`docs/test.md` の d1 Vitest project / `docs/backend_implementation_example.md` の D1 adapter group）はいずれも根拠が現物で成立

**文書としての品質**
- 章間の相互参照（4.4 ↔ 8.6、8.2 ↔ 8.3/8.4/8.5/10、5章 ↔ 12.1、9.4 ↔ 5章、11.3(c) ↔ 10章の脚注1、章14 ↔ 各章）はすべて解決し、同じ事実を2箇所で育てていない（デプロイスキューの契機は 4.4 が正本で 8.6 が参照、既知の限界は章14 が正本で `.thread/38/testing.md` が参照）
- 変更の経緯・弁明・次の編集者への指示は見当たらない。「Section 8.6 refers back to this paragraph rather than restating it.」の類は正本の所在を示す運用上の指示であって経緯ではない

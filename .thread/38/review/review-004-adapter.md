# Adapter / Infrastructure Review #004

**Date:** 2026-08-24
**Round:** 4回目

## Summary

- **Blockers:** 0
- **Warnings:** 1
- **Verdict:** APPROVED（W-001 は正本宣言の衝突1点のみ。挙動・索引・テストの実効性はすべて実測で裏が取れている）

ゼロベースで、索引変更・EQP テストの実効性・JSDoc と現物の一致を**すべて実行して**確認した。索引定義の変更は他のクエリのプランを1つも動かさず、冗長述語は結果集合を変えず、EQP テストは索引欠落・プラン変化・クエリ増減のいずれでも実際に赤くなる。JSDoc が主張する「検知できるもの／できないもの」も現物どおりだった。

---

## Blockers

なし。

---

## Warnings

### W-001 `alarmSchedule.ts:ALARM_MINIMUM_QUERIES` / documentation-authority — 「正本」の宣言が spec と衝突している

`alarmSchedule.ts:10` の JSDoc は

> **This block is the canonical statement of the mechanism below.**

と、この JSDoc ブロック自身を正本と宣言している。一方 `spec/database/index.md:1032` は同じ4本について

> 発行形の正本は「Alarm の多重化」

と書き、`spec/inventory/adapter.md:167` も「（発行形の正本は `spec/database/index.md`「Alarm の多重化」）」と spec 側を指している。**同じ4文について「正本」を名乗る場所が2つある。**

`CLAUDE.md` は spec/ を規則の唯一の権威と定めているので、この衝突は「4本の発行形を変えるとき、どちらを先に直し、どちらがレビューの判定基準になるか」を読み手ごとに分岐させる。JSDoc 自身が直後に「Limit — nothing compares the restatements with this one」と、restatement が機械的に同期されないことを認めているぶん、どちらが根かの一義性は効く。

なお、この JSDoc の段落そのものは残す価値がある（複数箇所に同じ説明があり手作業でしか同期されない、という実在の保守上の制約を伝えている）。**問題は「canonical」という語の宛先だけである。** spec 側を正本と認めたうえで「このブロックはコード側の一次記述であり、正本は `spec/database/index.md`「Alarm の多重化」」の形にすれば衝突は消える。

非 Blocker とした理由: 実装・テスト・spec の**内容**は4箇所すべてで一致しており（下記の照合で確認済み）、今この衝突が誤った実装を生む経路は無い。

---

## 実測による裏取り

### (1) 4本の EXPLAIN QUERY PLAN（SQLite 3.51.0 / ローカル + workerd 双方）

現物の DDL（`schema/plan.ts`）を張り直して測定。4本とも目的の索引を選ぶ。

```
Q1 jobs runnable    → SEARCH jobs USING COVERING INDEX jobs_runnable_idx (status=?)
Q2 jobs lease       → SEARCH jobs USING COVERING INDEX jobs_lease_idx (status=?)
Q3 outbox runnable  → SEARCH outbox_events USING COVERING INDEX outbox_runnable_idx (status=?)
Q4 outbox lease     → SEARCH outbox_events USING COVERING INDEX outbox_lease_idx (status=?)
```

### (2) 反実仮想 — JSDoc が主張する「落ちる／落ちない」の全数

| 変更 | 実測プラン | JSDoc の主張 | 一致 |
|---|---|---|---|
| runnable 側の冗長述語を削除 | `jobs_completed_idx` / `outbox_completed_idx`（**SEARCH。SCAN ではない**） | 「黙って `*_completed_idx` に落ちる」「no-SCAN では守れない」 | ○ |
| `*_lease_idx` を `(lease_until)` に戻す | `*_completed_idx` | 「先頭列が無いと等値でシークできず `*_completed_idx` に落ちる」 | ○ |
| 索引を削除 | `*_completed_idx`（例外は上がらない） | 「削除でも落ちる／何も throw しない」 | ○ |
| 部分述語を**広げる**（`IN ('pending','running','done')`） | `jobs_completed_idx` | 「広げる変更は検知される」 | ○ |
| 部分述語を**狭める**（`status='pending'`） | `jobs_runnable_idx` のまま | 「狭める変更だけは検知できない」 | ○ |
| 列構成の入れ替え（`(next_run_at, status)`） | `jobs_completed_idx` | 「reworked column list は検知される」 | ○ |

### (3) 索引変更が他のクエリのプランを壊していないか

旧定義 `(lease_until)` と新定義 `(status, lease_until)` の2つの DB を作り、`rowRunner.claimRows` の `SELECT`、claim CAS、`pruneCompleted`、`listQuarantinedEvents`（カーソルあり）、`hasRunnableRows` の全プランを突き合わせた。**6本すべて完全一致で、1つも変化しなかった。**

- claim の `SELECT` は新旧とも `SEARCH ... USING INDEX *_completed_idx (status=?)` + `USE TEMP B-TREE FOR ORDER BY`（ADR-021 の実測形どおり。本 Issue は触らない）
- `listQuarantinedEvents` は `SEARCH outbox_events USING INDEX outbox_completed_idx (status=? AND completed_at>?)` + `USE TEMP B-TREE FOR LAST TERM OF ORDER BY` — `durableObjectBase.ts:255-259` の「`completed_at` の順序は索引で解け、ソートを買うのは `id` のタイブレークだけ」という記述と一致

### (4) 冗長述語が結果集合を変えていないか

`status` は `NOT NULL` + `CHECK` 制約付きなので `status IN ('pending','running') AND status='pending'` ≡ `status='pending'`。4状態ぶんの行を入れて実値でも確認した（redundant=10 / plain=10 で一致）。

### (5) EQP テストが実際に赤くなるか（一時改変 → 復旧して確認）

`vitest.config.do.ts` 上で3通り試した。**すべて復旧済み・`git status` はクリーン。**

| 一時改変 | 結果 |
|---|---|
| `jobs_lease_idx` を `(lease_until)` に戻す | `alarmSchedule.integration.test.ts` の "jobs, leased minimum" が RED（`jobs_completed_idx` を受け取った）。**`schema.integration.test.ts` は緑のまま** — JSDoc の「この file は名前だけを pin する / プランは alarmSchedule 側」という書き分けが現物どおり |
| outbox runnable の冗長述語を削除 | "outbox_events, runnable minimum" が RED |
| 5本目のクエリを追加 | `toHaveLength(4)` で4ケースとも RED |

復旧後、`packages/core/src/adapters/cloudflare/__tests__/` の7ファイル 106 テストが全緑。

### (6) 初期化済み DO への非到達（`migrationGate.ts` の版比較）

`migrationGate.ts:144` は `if (step.version <= meta.schema_version) continue;` であり、`schema/plan.ts:57-65` の追記「gate skips every step whose `version` is `<= schema_version`, so the DDL is not issued at all」と1対1で一致する。`CREATE INDEX IF NOT EXISTS` が既存索引を再定義しないという前提も正しい。**したがって「一度でも v1 を走らせた DO には新定義が届かない」という限界の記述は正確**で、`.wrangler/state` の破棄が必要という帰結も成立する。

EQP テストがその影響を受けないことも確認した — `vitest.config.do.ts` に `miniflare.persist` が無く、DO はメモリ上に新規作成される（plan.md のリスク欄の記述どおり）。

### (7) 索引欠落時の障害モードとストレージ上限

- 索引が落ちても例外は上がらず `*_completed_idx` への静かな劣化になる（実測）。`*_completed_idx` まで落とすと索引なしの走査になる。**検知手段は EQP アサーションだけ**という記述は正しい
- `*_lease_idx` に `status` を足したことによる増加は、部分述語が `status='running'` / `'publishing'` なので **lease 中の行だけ**に掛かり、その数は claim の件数上限（10 / 25）で有界。10 GB 上限への影響は無視できる

---

## JSDoc・コメントと現物の照合

| 対象 | 主張 | 照合結果 |
|---|---|---|
| `alarmSchedule.ts:32-38` | 「冗長項を落とすと `*_completed_idx` に静かに落ちる。気づくのは EQP アサーションだけ」 | ○（(2) の実測） |
| `alarmSchedule.ts:28-30` | 「lease 側に冗長項が要らないのは `*_lease_idx` が `status` を先頭に持つから」 | ○（(2) の実測） |
| `alarmSchedule.integration.test.ts:5999-6017` | 「no-SCAN 単独では守れない。fallback も SEARCH だから」 | ○ — fallback は `SEARCH ... USING INDEX *_completed_idx`。テストが `not.toContain("SCAN")` を**補助条件に留めている**のは正しい判断 |
| 同上「狭める変更は検知できない」 | | ○（(2) の実測） |
| `schema.integration.test.ts:51-58` | 「この file は索引の存在と名前だけを pin する」 | ○ — `indexesOf` は `sqlite_master` の名前一覧を `toEqual` で比較しており、定義は見ていない。(5) で緑のままだったことが裏づけ |
| `schema/plan.ts:84-100` | 「部分索引の述語は `WHERE` の項を消化しない」「reworked column list / widened predicate は alarmSchedule 側でしか捕まらない」 | ○（(2)(5) の実測） |
| `schema/plan.ts:57-65` | 「定義変更は初期化済み DO に届かない（step.apply が呼ばれない）」 | ○（(6)） |
| `durableObjectBase.ts:246-259` | 「6列でそれが全数」「`completed_at` 順は索引で解け、ソートは `id` のタイブレークだけ」 | ○ — `SELECT` は6列、EQP も一致 |
| `durableObjectBase.ts:261-269` | `?? 0` の根拠 | ○ — 下記 |
| `durableObjectBase.ts:318-320` | 「1文で5列、それが全数」 | ○ — `UPDATE ... SET status, next_run_at, attempt, completed_at, owner_token`（5列・1文）。`terminal_reason` は書かれず、`lease_until` は隔離時点で既に `NULL` |
| `types.ts:148-158`（カーソル） | 「`quarantined` に入るのは `finalizeRow` だけ」「`completed_at = NULL` を書き戻すのは operator 再駆動だけ」 | ○ — `outbox_events` の全書き込み経路を列挙して確認した。`outboxWriter.ts:38` の INSERT は `status` を `'pending'` 直書き、`releaseWithBackoff` / `releaseForNextWakeUp` は `completed_at` に触らず `status='pending'` を書く、`finalizeRow` は `status` と `completed_at` を同じ代入リストで書く。**第3の文は存在しない** |
| `tuning.ts:jobsMaxRowsPerChunk` | 「100 は SQLite の bind 上限で、1行あたり2 bind の文なら 50 行」 | ○ — `outboxWriter.ts:24-27` の「9列 × 12 draft で超える」と同じ計算。`pruneCompleted` の副問い合わせが行あたり bind を消費しないことも現物どおり |
| `state.ts:16-18` | 「`fetch` ハンドラは無条件に 404 を返し、何もルーティングしない」 | ○ — `state.ts:22-26` が `new Response("Not found", { status: 404 })` を返すだけ |

### `?? 0` の一義性（ADR-036 の決着どおり挙動は触っていない）

2箇所の JSDoc が説明する2つの問いは、それぞれ一義に答えられている。

- **なぜ NULL が起きないか** — `types.ts:150-157` が「列の型ではなく2つの文が保つ」と述べ、その2文（`finalizeRow` / operator 再駆動）を名指ししている。上表のとおり全数として正しい
- **それでも `?? 0` を置く理由** — 「列が nullable なので読みを total にする必要がある」（`QuarantinedRow.completed_at: number | null` → `QuarantinedEventSummary.completedAt: number`）。**回復ではないこと**と、破れた場合の帰結（カーソルが `0` に潰れて次ページが先頭に戻る）も両方に書かれており、`durableObjectBase.ts` 側は `types.ts` を `{@link}` で参照して二重管理を避けている

挙動を変える提案はしない。

---

## 経緯・弁明の混入

変更された adapter 側4ファイルを通読したが、**修正履歴・レビュー番号・「以前はこうだった」の類は1つも残っていない。** `alarmSchedule.ts` 冒頭の「restatement が機械的に同期されない」という段落は経緯ではなく実在の保守制約なので残してよい（正本の宛先だけが W-001）。

---

## スコープ

`plan.md` の C1（索引の seek 化）・C3（spec の最小訂正）の範囲に収まっており、**逸脱は見つからなかった**。

- `INDEXED BY` は1つも入っていない（AC-20 / ADR-020）
- `alarmSchedule.ts` の "Limit: none of the four is a seek" は削除されている（AC-20）
- 索引一覧の**行数**は変わっていない（`spec/database/index.md:458` / `:565` はセルの書き替えのみ。AC-21）
- lease 側2本には条件が並記されていない（AC-21）
- `rowRunner.ts` は無変更（ADR-021 の線を守っている）
- `DELIVERY_TUNING_DEFAULTS` の値は1つも動いていない（`dlqRetentionMs` は 600,000 のまま。AC-19）

---

## カバレッジ

| ファイル | 扱い |
|---|---|
| `.thread/38/{adr,plan,progress,research,steps,testing}.md` | `plan.md` のみ契約確認のため精読。他5本は観点外としてスキップ |
| `.thread/38/review/*`（20ファイル） | スキップ（レビューの足場。`triage-keys.md` のみ既出判定のため確認 — `wont-fix` / `defer` は0件） |
| `README.md` | 観点外（runbook 観点の持ち分）。ただし D1 名の不整合の主張だけ実測で裏取り済み — スクリプトは `tanstack-start-template-d1-<stage>`、Pulumi は `resources/index.ts:20` の `${prefix}-d1` = `tanstack-start-template-<stage>-d1` で、**主張どおり一致しない** |
| `apps/web/app/worker/cloudflare/state.ts` | 確認（JSDoc と `fetch` 実装の一致） |
| `docs/runtime_cloudflare.md` | スキップ（runbook 観点の持ち分）。索引・EQP に関わる記述の裏づけは本レビューの実測が担保する |
| `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts` | 確認 + 一時改変による赤化検証（3通り） |
| `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts` | 確認（コメント2件の訂正。`patchRunner` / page size override の記述が現物と一致） |
| `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts` | 確認 + 一時改変で「名前だけを pin する」ことを実証 |
| `packages/core/src/adapters/cloudflare/alarmSchedule.ts` | 確認（W-001） |
| `packages/core/src/adapters/cloudflare/durableObjectBase.ts` | 確認 |
| `packages/core/src/adapters/cloudflare/schema/plan.ts` | 確認 + EQP 実測 |
| `packages/core/src/application/delivery/__tests__/tuning.test.ts` | 確認（床 90,000 = 3 × (0 + 30,000) が `createDeliveryTuning` の第3チェックと一致。両側固定も成立） |
| `packages/core/src/application/delivery/tuning.ts` | 確認（bind 上限・queue ceiling・`dlqRetentionMs` の限界の記述。値の妥当性判断は application 観点の持ち分） |
| `packages/core/src/application/delivery/types.ts` | 確認（カーソルの不変条件を全書き込み経路と突き合わせ） |
| `packages/core/src/application/identity/tuning.ts` | 確認（adapter 側に届く主張は無し。値は無変更） |
| `spec/database/index.md` | 確認（`:458` / `:565` の索引定義、`:517` の発行形、`:1027` / `:1030` / `:1032` の索引利用表、`:480` の spike。すべて実測と一致） |
| `spec/inventory/adapter.md` | 確認（`ADP-outbox-relay-001` の4本の発行形と冗長項の理由が実装・実測と一致） |
| `spec/inventory/test.md` | 確認（`TC-outboxDelivery-006` の判定に EQP が入った） |
| `spec/testcases/async/outboxDelivery.md` | 確認（判定点が3点になり、検知できる／できない変更の列挙が (2) の実測と全数一致） |
| `spec/usecases/identity.md` | スキップ（application / spec 観点の持ち分。adapter に届く主張は無い） |

**一時ファイルはすべて削除し、`git status` はクリーンに戻っている。**

# Spec / 台帳整合 Review #004

**Date:** 2026-08-24
**Round:** 4回目

## Summary

- **Blockers:** 0
- **Warnings:** 3
- **Verdict:** APPROVED — `spec/` 5ファイルの訂正は実測と一致し、全数宣言・台帳総数・行数のいずれも伸びていない。Warning 3件はすべて `.thread/` 側の記述が出荷内容より1コミット古い件で、出荷される `spec/` / コード / runbook には影響しない。ただし **W-001 は Phase 4 の確認項目2 をそのまま実行すると偽 FAIL を生みうる**ので、動作検証の前に直すのが望ましい。

### ゼロベースで裏を取った主要点

`spec/database/index.md` / `spec/inventory/adapter.md` が新たに断定した索引の性質を、**このレビューで独立に `EXPLAIN QUERY PLAN` を実行して確認した**（SQLite 3.51.0 = 現物の `sqlite3` と同版。一時 DB は削除済み、`git status` はクリーン）。

| 検証した文 | 実測 EQP | 判定 |
|---|---|---|
| lease 側（新定義 `(status, lease_until)` + 部分述語）の `min(lease_until) WHERE status='running'` | `SEARCH jobs USING COVERING INDEX jobs_lease_idx (status=?)` | 一致 |
| runnable 側に冗長述語あり（`status IN (…) AND status='pending'`） | `SEARCH jobs USING COVERING INDEX jobs_runnable_idx (status=?)` | 一致 |
| runnable 側に冗長述語なし（`WHERE status='pending'` のみ） | `SEARCH jobs USING INDEX jobs_completed_idx (status=?)` | 「素朴に書くと `*_completed_idx` に落ちる」と一致 |
| lease 側が旧定義 `(lease_until)` のとき | `SEARCH jobs USING INDEX jobs_completed_idx (status=?)` | 「先頭列が無いとシークできない」と一致 |

`spec/database/index.md:458` / `:565` の定義セル、`:517` の並記、`spec/inventory/adapter.md:167` の並記は**4本とも実測どおり**であり、lease 側に冗長述語の条件を書いていないことも正しい。あわせて `pnpm test:unit`（39 files / 1020 tests）と `pnpm test:integration`（16 files / 230 tests）を実行し、EQP アサーション4本を含めて全緑を確認した。

## Blockers

なし。

## Warnings

### W-001 — `.thread/38/testing.md` 確認項目2 手順3 の期待行番号が1コミット古い（偽 FAIL 要因）

`testing.md:148` の期待結果は

> runnable 側2本が `WHERE status IN (…) AND status = 'pending'` の形になっている（3 件ヒット — `:44` / `:48` の発行文2本と、`:26` の JSDoc）

と書いているが、**現物は `:42` / `:46` / `:24`** である。

```
packages/core/src/adapters/cloudflare/alarmSchedule.ts:24: * to.** The planner does not infer that `status = 'pending'` implies
packages/core/src/adapters/cloudflare/alarmSchedule.ts:42:     WHERE status IN ('pending','running') AND status = 'pending'`,
packages/core/src/adapters/cloudflare/alarmSchedule.ts:46:     WHERE status IN ('pending','publishing') AND status = 'pending'`,
```

`:26` / `:44` / `:48` は **1つ前のコミット（`d2afa05`）時点の行番号**で、R3 の修正（`nextAlarmTime` の JSDoc 復元）で2行ずれた。件数（3件）と形は合っているので判定そのものは通るが、行番号を突き合わせる読み方をすると FAIL になる。**同じ `testing.md` が確認項目15 手順1 では「行番号では判定しない」と明記している**のに、ここだけ行番号が判定材料に見える形で残っている。

**直し方:** 行番号を落とすか `:24` / `:42` / `:46` へ更新する。他の行番号付き期待（確認項目1 のベースライン 11件/5ファイル、確認項目3 の `:471` / `:1027` / `:1030` / `:517` / `:1032` / `adapter.md:167`、確認項目4 の `provisional` 4件、確認項目17 の README `:51` / `:55` / `:81` / `:126`）は**全数を実行して一致を確認済み**で、ずれているのはここ1箇所だけである。

### W-002 — 計画成果物が `durableObjectBase.ts` の JSDoc 訂正を反映していない（宣言と出荷の食い違い）

- `.thread/38/steps.md:48` は設計節で **「`durableObjectBase.ts` — 触らない。」** と宣言しているが、本 PR は同ファイルを変更して出荷している（`+16 / -5`。`listQuarantinedEvents` の `?? 0` の射程と `requeueQuarantinedEvent` の「五列」の JSDoc 訂正。ADR-036 の 2 が指示した修正そのもので、**変更内容自体は正しい**）。
- `.thread/38/testing.md:780` の「既存機能への影響確認」は **「PR の変更ファイルはこの1本ぶん増える（`.thread/` を除いて 17 ファイル）」** と書いているが、実測は **18 ファイル**である（`git diff --name-only $(git merge-base main HEAD) -- . ':(exclude).thread'`）。差の1本が `durableObjectBase.ts`。
- 同種の取りこぼしとして、`.thread/38/progress.md:43`（起票済み #80 の本文骨子）が **「state Worker は `fetch` を持たない（常に 404）」** と書いている。本 PR は `state.ts` の JSDoc を「`fetch` ハンドラは無条件に 404 を返す」へ**まさに訂正した**（現物は `export default { fetch(): Response { return new Response("Not found", { status: 404 }) } }`）ので、旧断定が計画成果物側に残っている。runbook 側（`docs/runtime_cloudflare.md:37` / `:484`）は正しく「`fetch()` always 404s」と書けている。

**実害:** ADR-035 の但し書き（JSDoc の事実訂正は3群の外）が `plan.md` では `state.ts` だけを例示しているため、`durableObjectBase.ts` が「触らない」と宣言されたファイルのまま出荷された形になっている。ADR-036 で決着済みなので判断の欠落ではないが、**steps.md / testing.md / plan.md のどれを読んでも出荷ファイルの全数に辿り着けない**。steps.md:48 を「maintenance RPC は1本も足さない。JSDoc の事実訂正は ADR-035 / ADR-036 に従う」の形へ、testing.md の 17 → 18 へ直せば閉じる。

### W-003 — `triage-keys.md` が R2 / R3 の `wont-fix` 5件を反映しておらず、既出判定のビューとして機能していない

配布された `.thread/38/review/triage-keys.md` は表が空で、本文が **「R1 時点: `wont-fix` / `defer` はゼロ件」** のままである。一方 `triage.md` には

- R2: `wont-fix` 3件（`spec/usecases/identity.md`（ADR-030 で決着）/ `alarmSchedule.ts:10-16` の正本宣言段落 / `delivery/types.ts` の `completed_at` nullability）
- R3: `wont-fix` 2件 + 継承1件（`alarmSchedule.ts` 冒頭段落 / `delivery/__tests__/tuning.test.ts` の床の片側固定）

が記録され、**ADR-036 が「以後のラウンドで再提出されたら本 ADR を理由に `wont-fix` とする」4件を明示している**。R4 のレビュアーは `triage-keys.md` だけを渡されるので、この5件（＋ADR-036 の4件）を新規指摘として再提出しうる。レビューの往復が空転するという ADR-036 自身が指摘した問題が、配布ビュー側で再現している。

**直し方:** `triage-keys.md` に R2 / R3 の `wont-fix` 行と ADR-036 の4件を転記する。

## カバレッジ

| 対象 | 見たこと |
|---|---|
| `.thread/38/adr.md` | 全 ADR の見出しと Status を通読。`却下` / `改訂` / `撤回` / `覆された` / `差し替え` の様式が揃っており、ADR-007→020 / ADR-024→031 / ADR-028→029 / ADR-009 撤回の差し替え関係が双方向に書かれている。ADR-030 / 032 / 033 / 034 / 035 / 036 が `plan.md` の据え置き宣言（C3 の正本、テスト追加、JSDoc 訂正）と矛盾していない。**Blocker / Warning なし** |
| `.thread/38/plan.md` | 受け入れ基準41本のうち本観点に関わる AC-19 / 20 / 21 / 22 / 37 / 41 を出荷物と突合。C3 の最終範囲（6点・5ファイル、正本は ADR-030 Consequences / 宣言形 ADR-034）が出荷の5ファイル・行数不変と一致。「全数宣言を伸ばさない」も守られている。ADR-035 の例示が `state.ts` に留まる点は **W-002** |
| `.thread/38/progress.md` | 起票結果6件を `gh` で実在確認（#80〜#84 がすべて OPEN、タイトルが下書きと一致。4番は #12 へのコメントとして 2026-08-23 に実在）。`CLAUDE.md` 突き合わせ表は 14 行あり全行が「一致」/「是正」で埋まっている。ステップ3 の赤の記録も残っている。#80 骨子の `fetch` 記述は **W-002** |
| `.thread/38/research.md` | 委任対応表を機械確認 — 57 行（`git grep -c '^| [0-9]\+ | \`spec/'` = 57）、空欄0、「本 Issue の委任ではない」が7行で AC 側が50行、集計と一致。**Blocker / Warning なし** |
| `.thread/38/steps.md` | plan.md / adr.md との宣言の突合。ステップ番号追随の注記あり。設計節の `durableObjectBase.ts` は **W-002**。`docs/test.md` の D1 正当ヒットを「9行」としているが実測10行（判定に使う手順が無いので指摘に上げない） |
| `.thread/38/testing.md` | **`api` 手段の grep コマンドを全数実行**（確認項目1〜17 と エッジケース1・2・4）。runbook の期待文60本以上を exact match で照合し全数ヒット。`git grep "^\s*[a-zA-Z]*:"` 等の実行可能性、`git diff --numstat … | awk` の判定（`OK: all files insertions == deletions`）、`#38` 0件、`provisional` 0件、`INDEXED BY` 0件、D1 era 検出語が runbook 自身のコマンド行1件のみ、ログ grep が `0件`、章12 の索引名4件の内訳（ch.7 の 417/421 と 8.3/8.5 の 532/560）まで確認。ズレは **W-001** の1箇所のみ |
| `.thread/38/review/*`（20ファイル） | **スキップ申告**（レビューの足場）。ただし `triage-keys.md` は既出判定の入力として読み、**W-003** |
| `README.md` | 本観点からは `#38` 0件・`:51` の D1 記述が実態へ直っていること・#73 / #79 の参照だけを確認（内容の是非は runbook 担当の持ち分）。**指摘なし** |
| `apps/web/app/worker/cloudflare/state.ts` | JSDoc の訂正内容が現物（`export default { fetch(): 404 }`）と一致することを確認。export / 挙動 / 型は不変で ADR-035 の条件を満たす。**指摘なし**（計画成果物側の記述は W-002） |
| `docs/runtime_cloudflare.md` | 本観点の射程に限定 — (a) `spec/` の全数宣言を壊していないこと（`three delivery constraints` 0件 / `There are exactly two, and that is all of them.` 1件 / スロットル窓が「その外側の別の1本」）、(b) claim 側の索引名を書いていないこと（章12 に索引名0。ヒット4件は ch.7 の再武装注記と 8.3 / 8.5 の keyset 根拠のみ）、(c) 乖離の記述が Issue 番号つきに限られること、(d) `spec/database/index.md:938` / `:949` が委ねた明示削除の口の名前を runbook が確定させる形が委任と整合すること。**指摘なし** |
| `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts` | 台帳（`spec/inventory/test.md:874`）が判定点を3点へ広げたことと、`TC-outboxDelivery-006` の ID が `describe` に入っていることを確認。位置対応 + `toHaveLength` で本数の両方向を留めている。**指摘なし** |
| `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts` | `#38` / `provisional` の除去と、テスト構造が不変であることを確認（変更はコメント2件のみ）。**指摘なし** |
| `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts` | `:51-53` のコメントが射程つき（lease 側＝索引定義 / runnable 側＝冗長述語）へ直り、`spec/database/index.md:517` の並記と同じ切り分けになっていることを確認。索引名の全数ピン留めは維持。**指摘なし** |
| `packages/core/src/adapters/cloudflare/alarmSchedule.ts` | 発行4本が `spec/database/index.md:505-513` のコードブロックと1文字単位で対応していることを確認。`"Limit: none of the four is a seek"` は0件、`INDEXED BY` も0件。**指摘なし** |
| `packages/core/src/adapters/cloudflare/durableObjectBase.ts` | JSDoc のみの変更で、`?? 0` の射程が `delivery/types.ts` の記述と一義に噛み合っていることを確認（ADR-036 の 2）。**指摘なし**（宣言側は W-002） |
| `packages/core/src/adapters/cloudflare/schema/plan.ts` | DDL 2本が `spec/database/index.md:458` / `:565` の定義セルと完全一致することを確認。索引本数・テーブル本数・`schema_version` は不変。v1 拡張規則の限界（既存 DO には定義変更が届かない）の追記も現物と一致。**指摘なし** |
| `packages/core/src/application/delivery/__tests__/tuning.test.ts` | 追加2本が ADR-033 の認めた全数であり、床 90,000 ms を宣言値側と1 ms 下の拒否側から留めていることを確認（`pnpm test:unit` 1020 件緑）。**指摘なし** |
| `packages/core/src/application/delivery/tuning.ts` | 「確定根拠4種」の記述が `spec/database/index.md:480` の spike 条件（handler が1つ実装された時点 / それまではプラットフォーム上限 + 1件の過去実測からの導出）と揃っていること、**`spec/` 側には Issue 番号（#37）が持ち込まれていない**こと（ADR-032）を確認。値は不変。**指摘なし** |
| `packages/core/src/application/delivery/types.ts` | `QuarantinedEventCursor` の確定形と `completed_at` NULL の限界が `durableObjectBase.ts` と一貫。keyset の理由が runbook 8.3 と同じ。**指摘なし** |
| `packages/core/src/application/identity/tuning.ts` | `spec/usecases/identity.md:11` の3群の確定根拠と1対1で対応することを確認（(i) 運用設計 / (ii) 構築時の下限不等式 / (iii) ドメイン3規則、いずれも実走行の測定ではない）。`resetRequestWindowMs` を足していないこと（ADR-013）も確認。**指摘なし** |
| `spec/database/index.md` | 12行の書き替えを全数確認 — 定義セル2（`:458` / `:565`）、claim の項の修飾語削除（`:471`）、spike（`:480`）、コードブロック4行（`:508-511`）、`:517`、索引利用表3行（`:1027` / `:1030` / `:1032`）。**行数は 12/12 で増減ゼロ**。索引一覧の行数・maintenance 経路の全数列挙・3類型の全数表はいずれも不変。`:457` / `:1026` の偽の断定を触っていないこと（#84 の持ち分。ADR-021）も確認。`回収用の` は `spec/` 全体で0件。**指摘なし** |
| `spec/inventory/adapter.md` | `ADP-outbox-relay-001`（`:167`）の1行のみ変更。runnable / lease の非対称が `spec/database/index.md:517` と同じ切り分けで書かれ、lease 側に冗長項の条件を書いていない。`ADP-jobs-001`（`:24`）/ `ADP-outbox-events-001`（`:32`）は索引名の列挙だけで定義を写していないため、片側だけ直した矛盾は生じていない。台帳 ID の増減なし。**指摘なし** |
| `spec/inventory/test.md` | `TC-outboxDelivery-006`（`:874`）の1行のみ変更。台帳総数・ID は不変（#68 が追跡する乖離を増やしていない）。要約行が `spec/testcases/async/outboxDelivery.md:14` の本体と同じ判定点3点になっている。**指摘なし** |
| `spec/testcases/async/outboxDelivery.md` | `:14` の1行のみ変更。判定点が「2点だけ」→「3点」へ整合し、3点目が EQP アサーションであること、**部分述語を狭める変更は検知できない**という限界が並記されていること（`alarmSchedule.ts` / `schema/plan.ts` / テストコメントの3箇所の限界記述と同一）を確認。**指摘なし** |
| `spec/usecases/identity.md` | `:11` の1行のみ変更。`identity/tuning.ts` の settled 化と矛盾せず、`spec/` に Issue 番号を持ち込んでいない（`git grep -E "#[0-9]{1,3}" -- spec/` のヒットは配色 hex のみ）。**指摘なし** |

### 実行記録（指摘ではない）

- 本レビューの最初の2回の `pnpm test:integration` が EQP ケースで赤になったが、これは**並行して走っていた別レビュアーが作業ツリーを一時改変していた**ためである（scratchpad の `tuning.ts.bak` のタイムスタンプ 12:05 が当該時刻に一致し、`testing.md` 確認項目2 手順5 が指示する「検知力の確認」がまさにその改変にあたる）。その後、vitest キャッシュを削除した回を含め **13 回連続で 230/230 緑**。テスト自体の不安定さではない。
- 一時 DB（`eqp.db` / `eqp2.db`）は削除済みで、`git status` は本レビューが作ったファイル以外クリーンである。

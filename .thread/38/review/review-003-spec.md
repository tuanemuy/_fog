# Spec / 台帳整合 Review #003

**Date:** 2026-08-24
**Round:** 3回目

## Summary

- **Blockers:** 2
- **Warnings:** 2
- **Verdict:** REQUEST CHANGES

`spec/` 5ファイルの訂正そのものは**実測と一致している**。`sqlite3 3.51.0`（workerd と同世代）に `schema/plan.ts` と同一の DDL を張って `EXPLAIN QUERY PLAN` を自分で回し、4本すべてを裏取りした（下記「実測」）。`pnpm test:integration`（230/230）/ `pnpm test:unit`（39 files / 1020 tests）も緑で、`testing.md` の `api` 手段の grep はすべて実行して期待結果と一致した — **偽の FAIL / 偽の PASS は1件も無い**。

落ちているのは**出荷された変更と、それを宣言している計画成果物のあいだの数の食い違い**である。C3 の最終範囲を宣言する唯一の正本（ADR-030）が実際の diff と1行ずれており、その1行（`spec/database/index.md:1032`）はどの ADR にも列挙されていない。加えて、`plan.md` のテスト方針が「テストは1本も足さない」と明言したまま、`delivery/__tests__/tuning.test.ts` に2本が出荷されている。どちらも修正は1〜2行だが、**「spec の持ち分を暗黙に広げていないこと」を後から検証できるかどうかがこの2つに掛かっている**ので Blocker とする。

### 実測（自分で回した EQP。一時ファイルは削除済み・作業ツリーは無変更）

| 文 | EQP（sqlite3 3.51.0） | spec の記述 |
|---|---|---|
| `min(lease_until) WHERE status='running'`、索引が `(status, lease_until)` | `SEARCH jobs USING COVERING INDEX jobs_lease_idx (status=?)` | `:458` と一致 |
| 同上、索引が `(lease_until)`（着手前の定義） | `SEARCH jobs USING INDEX jobs_completed_idx (status=?)` | `:458` の「先頭列が無いと `jobs_completed_idx` に落ちる」と一致 |
| `min(next_run_at) WHERE status IN ('pending','running') AND status='pending'` | `SEARCH jobs USING COVERING INDEX jobs_runnable_idx (status=?)` | `:517` / `:1032` と一致 |
| 同上、素朴な `WHERE status='pending'` | `SEARCH jobs USING INDEX jobs_completed_idx (status=?)` | `:517` の「素朴に書くと選ばれない」と一致 |
| claim の `SELECT`（現物形 `status IN ('pending', ?)`） | `SEARCH jobs USING INDEX jobs_completed_idx (status=?)` + `USE TEMP B-TREE FOR ORDER BY` | ADR-021 / `:1027` / `:1030` と一致。`:457` / `:1026` は偽のままだが **#84 が追跡している**（本文を確認した — 射程は `:457` / `:1026` で「spec 側は1文字も動かさなくてよい」と書かれており、ADR-029 の前提は正しい） |

`git grep "lease_until" -- packages/core/src apps/web/app` の結果、`*_lease_idx` を `WHERE` の項で読む文は `alarmSchedule.ts` の2本だけであり、claim の CAS は PK（`sqlite_autoindex`）を引く。**`:458` / `:565` / `:471` / `:1027` / `:1030` / `:1032` の6箇所が「`*_lease_idx` は Alarm の張り直しの材料であって claim の入口ではない」で完全に揃っている**（`git grep "リセットされた" -- spec docs packages` は0件で、旧記述の残骸は無い）。**同じ事実の片側だけを直した箇所は spec 内に1つも見つからなかった。**

---

## Blockers

### B-001 — `.thread/38/adr.md` ADR-030 / `.thread/38/testing.md:157`（C3 の範囲宣言）: 最終範囲の正本が実際の diff と1行ずれており、`spec/database/index.md:1032` がどの ADR にも列挙されていない

**現物:**

ADR-030 の Consequences は自ら「**C3 の最終範囲は6点である。これを宣言するのは `.thread/38` でこの1行だけである**」と述べ、続けて

> **5ファイル・15 行**で、`git diff --stat main...HEAD -- spec/` は各ファイル 1:1（`spec/database/index.md` のみ 11:11）である

と、**機械的に検証できる形**で範囲を宣言している。実際に回すとこうなる:

```
$ git diff --stat $(git merge-base main HEAD) -- spec/
 spec/database/index.md                 | 24 ++++++++++++------------
 spec/inventory/adapter.md              |  2 +-
 spec/inventory/test.md                 |  2 +-
 spec/testcases/async/outboxDelivery.md |  2 +-
 spec/usecases/identity.md              |  2 +-
 5 files changed, 16 insertions(+), 16 deletions(-)
```

**16 行 / `spec/database/index.md` は 12:12** であり、宣言（15 行 / 11:11）と1行ずれている。

ずれている1行は **`spec/database/index.md:1032`（索引利用表の「Alarm の張り直し」行）** である。この PR はここを `status='pending'` から `status IN ('pending','running') AND status='pending'` の発行形へ書き替えているが、

- ADR-030 の6点の列挙に無い（(2) は `:517`（+ `:508-511`）と `spec/inventory/adapter.md:167` の2箇所しか挙げていない）
- ADR-029 は逆に **`:1032` を「もともと一致している側」として挙げている** — 「`*_lease_idx` の用途を述べる箇所は `:458` / `:565` / `:471` / `:1032` の4つとも…一致する」
- `plan.md` AC-21 も「索引の断定**2箇所**（`spec/database/index.md:517` / `spec/inventory/adapter.md:167`）」と書いており、実際に出荷された断定の訂正は**3箇所**である

さらに `testing.md` は同じ確認項目の中で**両方の数を持っている** — 目的（`:157`）が「C3 の最終範囲6点（**5ファイル・15 行**）」、手順7 の期待結果（`:204`）が「**5 files / 16 insertions / 16 deletions**（… `spec/database/index.md` のみ **12:12**）」。Phase 4 が目的側を判定基準に採ると偽の FAIL になる。

**なぜ Blocker か:** `:1032` の書き替え**自体は正しい**（同じ発行形を述べる3箇所目であり、ここだけ旧形で残すと `plan.md` が最も警戒している「同じ事実の片方だけを直す」形になる）。問題は、**C3 の唯一の正本がその1行を勘定に入れていないこと**である。本 Issue の品質保証は「spec の全数宣言を1つも伸ばしていない」を後から機械的に確かめられることに乗っており（`testing.md` 確認項目3 手順7 / 確認項目15 手順4）、正本が偽の数を持っていると**その検証が「宣言と一致しない → 何かを伸ばしたのか？」という調査を毎回発生させる**。CLAUDE.md「Any guarantee written in `CLAUDE.md` or `docs/` needs either a test or a type that fails when it breaks」と同じ性質の要求が、ここでは ADR 側に掛かっている。

**あるべき形:**

1. ADR-030 Consequences の「5ファイル・15 行 … `spec/database/index.md` のみ 11:11」を **16 行 / 12:12** へ訂正し、列挙の (2) に `spec/database/index.md:1032`（索引利用表の再武装行）を加える
2. ADR-029 Consequences の「`:458` / `:565` / `:471` / `:1032` の4つとも一致する」を、`:1032` は**本 PR が発行形へ書き替えたうえで**一致する、と読める形にする
3. `testing.md:157` の「5ファイル・15 行」を手順7 の期待結果（16 行 / 12:12）へ揃える
4. `plan.md` AC-21 の「断定2箇所」を、出荷された3箇所（`:517` / `:1032` / `spec/inventory/adapter.md:167`）へ合わせる

---

### B-002 — `.thread/38/plan.md:132`（テスト方針）: 「テストは1本も足さない」と宣言したまま `delivery/__tests__/tuning.test.ts` に2本が出荷されており、決着を記録した ADR が無い

**現物:**

`plan.md` テスト方針:

> **テストは1本も足さない — 上の EQP アサーション以外は。** `dlqRetentionMs` を据え置いた（ADR-019）ので、`tuning.test.ts` の制約検証も `wranglerConfig.test.ts` の `dlqRetentionMs / 1000` との突き合わせも**現行値のまま緑**であり、**足すべき新しいケースが無い**

`steps.md` ステップ5 も同じ立場（「既存テストは値を動かさないのでそのまま通る」）。

出荷された diff:

```ts
const QUEUE_RETRY_FLOOR_MS = 90_000;
...
it("puts the declared consumer settings at the quoted floor", ...)
it("rejects a retry period one millisecond below that floor", ...)
```

`.thread/38/adr.md` を `QUEUE_RETRY_FLOOR` / `90_000` / `床の検査` / `tuning.test` で検索しても、この2本を認める判断は**1件も無い**。記録は `testing.md` 確認項目4 の期待結果（「増えたテストは … の2本だけ … 着手前は 1018」）に**事後の観測として**あるだけである。

**なぜ Blocker か:** 2本のテスト自体は正当である — `delivery/tuning.ts` の JSDoc が新たに「The declared 300,000 ms stands against a floor of 90,000 ms (`3 * (0 + 30,000)`)」という**数を伴う保証**を書き下ろした以上、CLAUDE.md の「a guarantee needs either a test or a type that fails when it breaks」がそれを要求する（実際 `pnpm test:unit` は 1020 で緑、宣言も一致）。問題は、**計画成果物が「足さない」と現在形で言い切ったまま残っていること**である。C3 のスコープ逸脱は ADR-029 / ADR-030 が拾ったのに、テスト方針の逸脱だけが ADR を持たない。この非対称は「どの逸脱が判断を経ていて、どれが黙って入ったのか」を後から区別できなくする。

**あるべき形:** ADR を1本足して（あるいは ADR-008 / ADR-019 の Consequences へ追記して）「JSDoc が床の数値を書き下ろしたので、その数を pin する2本だけを足す」という判断を記録し、`plan.md:132` の「足すべき新しいケースが無い」を出荷形へ訂正する。数を動かしていないこと自体は `testing.md` 確認項目4 手順2 が既に担保している。

---

## Warnings

### W-001 — `apps/web/app/worker/cloudflare/state.ts` が `plan.md` スコープの「3群」の外にあり、記録が `testing.md` にしか無い

`plan.md`「含まれるもの」は「runbook と `README.md` の同期に加えて、**次の3群だけが runbook 以外への変更である**」と閉じた宣言をしており、C1 / C2 / C3 のどれにも `apps/web/app/worker/cloudflare/state.ts` は入っていない。出荷された変更は JSDoc 1文の事実訂正（「`fetch` ハンドラが無い」→「`fetch` ハンドラは無条件に 404 を返し何もルーティングしない」）で、**内容は正しく、export も挙動も動かない**。記録は `testing.md:776`（既存機能への影響確認）にあり、完全に無記録ではない。

ただし「3群だけ」という閉じた宣言と両立しないので、B-001 / B-002 と同じ扱い（スコープ表への1行追加、または「事実誤りの JSDoc 訂正はどの群にも属さず随時行う」という但し書き）で閉じるのが望ましい。**B-001 / B-002 を直すついでに拾えば足りる。**

### W-002 — `spec/inventory/adapter.md:167`（`ADP-outbox-relay-001`）が、**選ばれない発行形**を「こう書く」として先に提示している

訂正後のセルはこう読める:

> 張り直しは **4本の min の合成**（`min(jobs.next_run_at) WHERE status='pending'` / …）**で書き**、…（中略）…**ただし runnable 側の2本は、部分索引の述語（`status IN (…)`）を構文的に満たす形で書かないとその索引が選ばれない**

`AC-21` が求める「runnable 側2本にだけ条件を並記」は満たしている（lease 側に条件は書かれていない）。しかし**「で書き」の直後に列挙されている4本が、まさに `*_completed_idx` に落ちる形**であり、但し書きは2文あとに来る。台帳だけを見て実装する読み手が最初の列挙を写すと、例外は上がらず黙って旧プランに戻る（`alarmSchedule.ts` の JSDoc がそう書いているとおり、これは「答えではなくプランを失う」変更なので、EQP アサーション以外に気づく手段が無い）。

正本側（`spec/database/index.md:508-511`）はコードブロックで**構文的に満たす形そのもの**を示しており、この非対称は台帳側にだけ残っている。台帳の列挙を「意味としての4本（発行形の正本は `spec/database/index.md`「Alarm の多重化」）」と明示するか、列挙自体を発行形へ揃えるのが安全である。**行数は変わらないので C3 の「行を足さない」に抵触しない。**

---

## カバレッジ

| ファイル | 状態 | 確認内容 |
|---|---|---|
| `.thread/38/adr.md` | 確認 | ADR-001〜032 の見出しと却下/改訂の様式（（却下）/（撤回）/（覆された → ADR-0NN が差し替え）/（改訂 → ADR-0NN で差し替え）はいずれも差し替え先ポインタ + 冒頭の blockquote を持ち、様式は揃っている）。ADR-017 / 028 / 029 / 030 / 031 / 032 を全文精読。**B-001**（ADR-030 の 15 行 / 11:11 と ADR-029 の `:1032` の扱い）、**B-002**（床の2本を認める ADR が無い） |
| `.thread/38/plan.md` | 確認 | 受け入れ基準 AC-14 / 19 / 21 / 22 / 37 / 40 / 41 と「含まれるもの / 含まれないもの」「未解決事項3件」を精読。C3 の宣言（4点 → ADR-030 が正本）、テスト方針、スコープ3群。**B-001 / B-002 / W-001** |
| `.thread/38/progress.md` | 確認 | 起票結果表（#80〜#84 + spike は #12 へコメント）を `gh issue view` で実在・OPEN・題名まで照合。`CLAUDE.md` 突き合わせ表が**14 行**（185-198 行）あり全行が「一致」/「是正」で埋まっていること、結論行（13 一致 / #10 のみコード側是正・`CLAUDE.md` 無変更）。「起票しないもの」表と `plan.md`「含まれないもの」の対応 |
| `.thread/38/research.md` | 確認 | §1 の EQP 記録を自分の実測と照合（一致）、§4 の占有時間実測（0.684 ms/回・計測日 2026-08-24・限界の記載あり = AC-39 の「成立しなかった場合」条項を使わずに済んでいる）、§7 の「未配備」記録（未解決事項2 の受け皿）、§8 の委任対応表が **57 行**（`git grep -c` で確認）で集計（AC 受領 50 + 委任でない 7 + 空欄 0）と一致 = **AC-41 充足** |
| `.thread/38/steps.md` | 確認 | ステップ2（spec 訂正4点の列挙と「着手時点の契約」の但し書き）/ ステップ3・4（EQP を実装より前に置く）/ ステップ5（値を動かさない・テストを足さない）/ ステップ6（起票）。ADR-030 との参照関係は張られているが、テスト方針の逸脱だけ受け皿が無い（B-002） |
| `.thread/38/testing.md` | 確認 | **`api` 手段のコマンドを実際に実行**。確認項目1 手順2（`#38` = 0 件）、確認項目2 手順3・4（`INDEXED BY` 0 件 / `none of the four` 0 件 / `status = 'pending'` が `:26` `:44` `:48` の**3件**、索引定義4本）、確認項目3 手順1〜7（全一致。手順5b「回収用の」= 0 件、手順7 = 16/16・12:12）、確認項目15 手順1〜3（D1 検出語のヒットは runbook 自身のコマンド行**1件のみ**、`research.md` の対応表 57 行）、確認項目16 手順1、確認項目17 手順1。さらに `pnpm test:integration` = **230/230**（期待「230 件すべて緑」と一致）、`pnpm test:unit` = **39 files / 1020 tests**（期待と一致）。**偽の FAIL / 偽の PASS は無い。** 唯一 `:157` の「15 行」だけが `:204` の「16 insertions」と矛盾（B-001 に含めた） |
| `.thread/38/review/*`（14ファイル） | **スキップ** | レビューの足場。Phase 7 で削除される |
| `README.md` | 部分確認 | 自分の観点に関わる範囲のみ — `git grep "#38" -- README.md` が 0 件、`#73` / `#79` への参照が生きていること。本文が実態と一致するかは runbook 観点の持ち分 |
| `apps/web/app/worker/cloudflare/state.ts` | 確認 | JSDoc 1文の事実訂正。内容は正しい（`fetch` は 404 を返す）。スコープ宣言との関係で **W-001** |
| `docs/runtime_cloudflare.md` | 部分確認 | spec との整合に必要な範囲のみ — 7.2 の再武装4本が `alarmSchedule.ts` の `ALARM_MINIMUM_QUERIES` と**文字どおり一致**し `spec/database/index.md:508-511` とも一致すること、12.5 が **claim 側の索引名を書かず** #84 へ送っていること（AC-40 / ADR-021）、章14 の追跡表、D1 ホワイトリスト2件（`docs/test.md` / `docs/backend_implementation_example.md`）、`#37` が `docs/` にだけ残っていること。章構成・実体3値の網羅性は runbook 観点の持ち分 |
| `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts` | 確認 | 4本を `ALARM_MINIMUM_QUERIES` に**位置で対応づけ**、長さも pin している（5本目の取りこぼしを塞いでいる）。`toContain(index)` が主・`not.toContain("SCAN")` が補助という順序が `spec/testcases/async/outboxDelivery.md:14` の訂正内容と一致。実行して緑を確認。**索引削除・改名・先頭列削除・冗長述語削除のいずれでも落ちる**ことを sqlite3 側の実測で裏づけた |
| `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts` | 確認 | `#38` コメント2件が「宣言値に依存せず縮めて回す理由」へ書き替わり、テスト構造は不変（`patchRunner` / ページサイズ override の形は同じ） |
| `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts` | 確認 | `:51-53` のコメントが「4本とも索引があるから seek」→「lease 側は索引定義が、runnable 側は文の側が seek を成立させる」の射程つきへ訂正。**実測と一致**。同じ断定を片方だけ直す形になっていない |
| `packages/core/src/adapters/cloudflare/alarmSchedule.ts` | 確認 | 「Limit: none of the four is a seek」が削除され、`INDEXED BY` は0件。4本を export した形が `spec/database/index.md:508-511` / runbook 7.2 と一致。restatement を機械が突き合わせないという限界が JSDoc に明記されている |
| `packages/core/src/adapters/cloudflare/schema/plan.ts` | 確認 | `jobs_lease_idx` / `outbox_lease_idx` に先頭列 `status` を追加、部分述語は保持。**sqlite3 3.51.0 で先頭列あり/なしの両方を実測**し、`spec/database/index.md:458` / `:565` の記述が正しいことを確認。索引の本数・名前は不変（schema テストの7本と整合）。「定義変更は既存 DO へ届かない → v2 が要る」限界の追記も正しい |
| `packages/core/src/application/delivery/__tests__/tuning.test.ts` | 確認 | 追加2本は床 90,000 ms（`3 × (0 + 30,000)`）を両側から pin しており、内容は妥当。**計画側に決着の記録が無い（B-002）** |
| `packages/core/src/application/delivery/tuning.ts` | 確認 | `provisional` と literal `#38` が消え、確定根拠が4形（プラットフォーム上限 / 制約参加 / consumer 設定の写し / #37 の過去実測）で書かれている。spike の成立条件が `spec/database/index.md:480` と同じ形。`dlqRetentionMs` は 600_000 のまま。値の変更は1つも無い |
| `packages/core/src/application/delivery/types.ts` | 確認 | `QuarantinedEventCursor` が keyset 確定形へ。`completed_at` が非 NULL である根拠を「2文だけ」として列挙し、第3の文が現れると壊れるという限界を明記。`spec/database/index.md` の `outbox_completed_idx` の順序記述と矛盾しない |
| `packages/core/src/application/identity/tuning.ts` | 確認 | 「settled but none derived」。**床 62,000 ms を自分で再計算して検証**（`backoffDelayMs` は `min(1000·2^n, 300000)`、n=0..4 の総和 31,000 × 2 = 62,000。宣言 3,600,000 はその上）。スロットル窓を足していないこと（ADR-013 / AC-19 の確認ポイント）も確認 |
| `spec/database/index.md` | 確認 | 12 行の 1:1 訂正すべてを現物と突き合わせ（実測表を参照）。`:458` / `:565` / `:471` / `:1027` / `:1030` / `:1032` / `:508-511` / `:517` / `:480`。**索引一覧の行数・maintenance 経路の全数列挙・3類型の全数表はいずれも不変**。`:457` / `:1026` の偽の断定は据え置きで **#84 が追跡している**（CLAUDE.md「gap は閉じるか Issue で追跡し docs に記録しない」に適合）。**Issue 番号は0件**（`git grep -nE "#[0-9]{1,4}" -- spec/` のヒットはカラーコードのみ）。変更の経緯・弁明の混入は無い |
| `spec/inventory/adapter.md` | 確認 | `ADP-outbox-relay-001` の1行 1:1 訂正。台帳 ID・行数・総数はいずれも不変。**W-002** |
| `spec/inventory/test.md` | 確認 | `TC-outboxDelivery-006` の1行 1:1 訂正。TC の ID・行数・総数は不変（`#68` が追跡中の総数乖離を動かしていない）。判定点が「2点だけ」→「3点」へ、`spec/testcases/async/outboxDelivery.md:14` と揃っている |
| `spec/testcases/async/outboxDelivery.md` | 確認 | `:14` の1行 1:1 訂正。「実装レビューの確認項目とする」→ EQP アサーション。`git grep "実装レビューの確認項目" -- spec/` の残りヒットは無関係の主題のみで、**この事実を述べる箇所は2つとも直っている**。落ちる条件の列挙（削除・改名・部分述語の変更・冗長述語の削除）は実装テストの実力と一致 |
| `spec/usecases/identity.md` | 確認 | `:11` の1行 1:1 訂正。(i) は `spec/database/index.md` の `reset_request_windows` 節（「窓の長さと `expires_at` の猶予は運用値であり、実値の確定は運用設計が持つ」）と整合、(ii) は `createIdentityTuning` の実装と床の再計算で検証、(iii) は `identity/tuning.ts` の JSDoc と同じ主張。「3群である」という全数宣言は伸びていない |

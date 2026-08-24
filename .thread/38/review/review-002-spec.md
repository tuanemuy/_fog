# Spec / 台帳整合 Review #002

**Date:** 2026-08-24
**Round:** 2回目

---

## Summary

- Blockers: 0
- Warnings: 4
- Verdict: **APPROVED WITH COMMENTS**（Blocker なし。Warning 4件はいずれも「同じ事実を述べる箇所の片方だけが直っている」型で、行を足さずに閉じられる）

---

### Spec / 台帳整合

#### 実測による裏取り（先に記録する）

指摘の前提として、`sqlite3 3.51.0`（`/usr/bin/sqlite3`）に `packages/core/src/adapters/cloudflare/schema/plan.ts:93-142` と**同一の DDL** を張り、`EXPLAIN QUERY PLAN` をゼロベースで取り直した。

| 文 | EQP |
|---|---|
| `min(next_run_at) FROM jobs WHERE status IN ('pending','running') AND status = 'pending'`（現物） | `SEARCH jobs USING COVERING INDEX jobs_runnable_idx (status=?)` |
| 同上から冗長述語を外した対照（`WHERE status = 'pending'` だけ） | `SEARCH jobs USING INDEX jobs_completed_idx (status=?)` ← **落ちる** |
| 同上・`jobs_completed_idx` も落とした対照 | `SEARCH jobs`（索引名なし）← **`jobs_runnable_idx` は選ばれない。含意を推論していないことの直接の証拠** |
| `min(lease_until) FROM jobs WHERE status = 'running'`（新定義 `(status, lease_until)`） | `SEARCH jobs USING COVERING INDEX jobs_lease_idx (status=?)` |
| 同上・旧定義 `(lease_until) WHERE status='running'` に戻した対照 | `SEARCH jobs USING INDEX jobs_completed_idx (status=?)` ← **落ちる** |
| claim の `SELECT`（`status IN ('pending', ?)` のバインド形） | `SEARCH jobs USING INDEX jobs_completed_idx (status=?)` + `USE TEMP B-TREE FOR ORDER BY` |

**`spec/database/index.md:458` / `:565` / `:517` / `:508-511` と `spec/inventory/adapter.md:167` の訂正内容は、いずれも実測と一致している。** 「先頭列が無いと等値でシークできず `*_completed_idx` に落ちる」も「runnable 側だけが部分索引の述語を構文的に満たす必要がある」も「lease 側の2本にはこの条件が要らない」も、上のとおり再現した。`spec/database/index.md:480` の spike 条件（`jobs.kind` の handler が0件）も現物と一致する。

実装側のテストも回して確認した — `pnpm vitest run --config vitest.config.do.ts .../alarmSchedule.integration.test.ts` は **12/12 緑**で、EQP を見る4ケースが skip されずに実行されている。

**行数ゲート:** `git diff --stat main...HEAD -- spec/` は `5 files, 15 insertions(+), 15 deletions(-)`（各ファイル 1:1、`spec/database/index.md` のみ 11:11）。**索引一覧の行数・maintenance 経路の全数列挙・3類型の全数表・配送の制約2本・`spec/inventory/test.md` の台帳総数（`TC-` 行 978）・`spec/inventory/adapter.md` の `ADP-` 行 134 のいずれも動いていない。** ID 体系と欠番規約も無傷。**「全数列挙は伸ばさない」方針は守られている。** `git grep "#38" -- spec docs packages apps infra README.md CLAUDE.md lint` は 0 件で、`spec/` に弁明・修正の経緯・レビュー由来の記述は1つも入っていない。

**`.thread/38/testing.md` の `api` 手段は全数を実際に走らせた**（確認項目1手順2 / 2手順3 / 3手順1・3・5 / 4手順1 / 10手順3 / 12手順5 / 14手順1 / 15手順1〜3 / エッジケース2手順2）。**すべて期待結果と一致した** — 特に:

- 確認項目15手順1: `docs` 配下の D1 era 検出語のヒットは **`docs/runtime_cloudflare.md:76` の「この grep コマンドの行」1件だけ**。testing.md の但し書きどおり
- 確認項目15手順3: `research.md` の委任対応表は **57 行**、集計表の `50 + 7` と一致。`awk` で全行を走査して **AC 番号も「本 Issue の委任ではない」も持たない行は 0 件**
- 確認項目12手順5: runbook の索引名ヒットは **4件**、内訳は章7の再武装2本と 8.3 / 8.5 の keyset 根拠2本のみ（章12 に索引名は現れない）
- 確認項目14手順1: 章13 の導入文が列挙するファイル名が `ls spec/manual-tests/` の8ファイルと完全一致
- 起票済み Issue: `#80`〜`#84` はすべて **OPEN で実在**し、`progress.md` の起票結果表と1対1で対応する。4番（spike 再測定）を新規起票せず `#12` へ紐づけた選択も表に明記されている。`gh issue view 84` の本文は ADR-029 が主張するとおり射程が `:457` / `:1026` に限られ、「spec 側は1文字も動かさなくてよい」と書いている（ADR-029 の前提は事実である）

#### Blockers

なし。

#### Warnings

- **[W-001]** 冗長述語を要求する訂正を入れたのに、**同じファイルの索引利用表だけが「素朴形 → 索引名」の対応を旧いまま示している**
  - 場所: `spec/database/index.md:1032`（食い違いの相手は本 PR が直した `:508-511` と `:517`）
  - 理由:
    - `:517` は本 PR で「**runnable 側の2本は、部分索引の述語（`status IN (…)`）を構文的に満たす形で書かないとその索引が選ばれない** — プランナは `status = 'pending'` が述語を含意することを推論しないので、素朴に `WHERE status = 'pending'` とだけ書くと `*_completed_idx` に落ちる」へ改められ、直上のコードブロック `:508-511` も冗長述語つきの形へ書き替わった。
    - ところが同ファイルの索引利用表の再武装行 `:1032` は `jobs_runnable_idx`（**`status='pending'` の `min(next_run_at)`**）/ … `outbox_runnable_idx`（**`status='pending'` の `min(next_run_at)`**）のままで、**`:517` が名指しで否定している形と索引名を対にして示している。**
    - 実測どおり、この形をそのまま書くと `jobs_runnable_idx` は選ばれない（上表2行目）。`:1032` を「集合の記述」と読めば偽ではないが、**同じファイル・同じ4本について `:508-511` が SQL 形で書いている以上、読み手は同じ粒度の記述として読む。** 再武装を書き直す実装者が `:1032` を引くと、静かに `*_completed_idx` へ落ちる形を書くことになる — 本 PR が閉じたはずの穴そのものである。
    - **これは R1 の W-001（`:506-515` のコードブロックが `:517` の否定する形を示していた）と同型・同ファイルの残りである。** ADR-029 は `*_lease_idx` の用途を述べる箇所として `:458` / `:565` / `:471` / `:1032` の4つを**明示的に数えて**整合を確認しているので、`:1032` は視野に入っていた。lease 側だけを見て runnable 側を見落としている。
  - 提案: `:1032` の runnable 側2つの括弧を、`:508-511` と同じ形（`status IN ('pending','running') AND status = 'pending'` の `min(next_run_at)`）へ揃えるか、括弧を落として「(「Alarm の多重化」の4本。発行形はそちらが正本)」へ縮める。**どちらもセル内の文言の書き替えで、行は1つも増えない**（C3 の「行を足さない」の内側）。

- **[W-002]** spike の訂正が置いた**確定根拠が、ADR / runbook / コードの3箇所と食い違っている**
  - 場所: `spec/database/index.md:480`（相手は `.thread/38/adr.md:262` / `docs/runtime_cloudflare.md:809` / `packages/core/src/application/delivery/tuning.ts:9-20`）
  - 理由:
    - 訂正後の `:480` は「**それまでの値はプラットフォーム上限からの導出であって実走行の測定ではない**」と書く。ところが同じ3階層の上限について、
      - `adr.md:262` は「**プラットフォーム上限と1件の過去実測からの導出**であり、実走行の測定ではない」
      - `docs/runtime_cloudflare.md:809` は `jobsMaxChunkIterations = 20` を「20 × 100 = 2,000 行 ≒ 7 ms、**#37 で計測した 3.4 ms / 1,000 行から**」
      - `delivery/tuning.ts:9-14` は「a platform ceiling … or the constraints … **or — for the three-tier job bound — to one past measurement, the 3.4 ms per 1,000 rows recorded on #37**」

      と、いずれも「プラットフォーム上限**と過去実測1件**」で揃っている。**spec だけが後半を落としている。**
    - 落ちているのは3階層のうち tier 2 そのもの（`:480` が名指ししている「チャンク反復回数」）なので、射程外の枝葉ではない。`:480` を読んだ人は「handler が入るまでの値は platform 上限だけで決まっている」と理解し、`#37` の実測が再測定の対象に含まれることを知らないまま spike を設計することになる。
    - 「実走行の測定ではない」という核心はどちらも同じで、**壊れているのは provenance の記述だけ**である（AC-22 の文言が `plan.md:90` の時点で「プラットフォーム上限からの導出」と書かれており、その後 R1 の runbook 指摘（`:767,768`）で #37 の導出が runbook に足された結果、spec だけが取り残された形）。
  - 提案: `:480` の当該句を「それまでの値は**プラットフォーム上限と1件の過去実測（#37）からの導出**であって実走行の測定ではない」へ1語ぶん広げる。文の書き替えのみで行は増えない。

- **[W-003]** 覆された ADR-028 の**見出しに「却下 / 改訂」の印が無く、Decision が live に見える**
  - 場所: `.thread/38/adr.md:873`（ADR-028）と `:892`（ADR-029）
  - 理由:
    - ADR-028 の Decision は「**触らない。** steps.md のステップ2 は訂正4点を明示的に列挙しており、索引利用表はそこに入っていない」であり、**本 PR が実際に行ったこと（`:1027` / `:1030` / `:471` の書き替え）と正反対**である。ADR-029 がそれを覆しているが、**ADR-028 側には何の印も無い。**
    - このファイルは冒頭 `:11` で「**却下・撤回した ADR は削除せず、判断の経緯として残す**」と宣言しており、実際 ADR-002 / 003 / 004（却下）・ADR-007（差し替え）・ADR-009（撤回）は**見出しに `（却下）` `（改訂 → 2周目に ADR-020 で差し替え）` `（撤回）` を持ち、本文冒頭に blockquote で差し替え先を明示している。** ADR-028 だけがどちらも持たない。
    - 結果、見出しだけを走査する読み手（`grep -n "^## " adr.md`）には「ADR-028: 索引利用表は本 Issue では触らない」が**有効な決定として見える**。実装との突き合わせで誤った結論を招く。
  - 提案: 見出しを `## ADR-028（覆された → ADR-029 が差し替え）: …` にし、本文冒頭へ他の却下 ADR と同じ blockquote（`> **覆された**（理由: 前提「#84 が閉じる範囲に入る」が偽だった）。代わりの判断は **ADR-029**。以下は覆した案の記録である。`）を置く。

- **[W-004]** **spec の訂正が実際には6箇所に及んでいるが、`plan.md` / `steps.md` / `testing.md` はいずれも「4点」のままで、追加分を検証する手順がどこにも無い**
  - 場所: `.thread/38/plan.md:41`（C3「spec の最小訂正4点」）/ `.thread/38/steps.md:86`（「ADR-017 の4点だけ」）/ `.thread/38/testing.md:149`（確認項目3「spec の最小訂正4点が入り」）/ `.thread/38/adr.md:942`（ADR-030「C3 の範囲は4点から5点へ広がる」）
  - 理由:
    - 実際に動いた spec の箇所は、列挙された4点（`:458` / `:565` の定義セル、`:517` と `adapter.md:167` の断定、`:480` の spike、`outboxDelivery.md:14` と `inventory/test.md:874` の検証手段）に加えて、**ADR-029 が足した `:1027` / `:1030` / `:471` と、ADR-030 が足した `spec/usecases/identity.md:11`** である。
    - **ADR-030 の「4点から5点へ広がる。広げたのはこの1点だけであり」は、ADR-029 が先に広げている以上、事実ではない。** ADR-029 は自分を「点」として数えていないので、どの成果物にも最終的な範囲が書かれていない状態になっている。
    - より実害のあるほうは `testing.md` 確認項目3 で、**手順・期待結果・確認ポイントのいずれも `:1027` / `:1030` / `:471` と `spec/usecases/identity.md:11` に触れていない**（`grep -n "usecases/identity\|1027\|1030" .thread/38/testing.md` は 0 件）。手順1 の grep は `:1027` / `:1030` の行を出力するが、期待結果は定義セルと用途セルしか判定しない。**出荷された spec 変更のうち4箇所が、AC でも確認手順でも1つも検証されない。**
    - なお `research.md` の委任対応表（57 行）と `git diff --stat` は正しく、**行が増えていないこと自体は担保されている**（上の実測を参照）。壊れているのは「何を直したか」の宣言と検証の対応だけである。
  - 提案: `testing.md` 確認項目3 の見出しを「spec の最小訂正（4点 + ADR-029 / ADR-030 の追加分）」へ改め、手順1 の期待結果に `:1027` / `:1030` / `:471` の期待形を、新しい手順として `git grep -n "実走行の測定ではない" -- spec/usecases/identity.md` を足す。あわせて ADR-030 の Consequences の「4点から5点へ」を、ADR-029 の追加分を含めた数へ直す（`plan.md` / `steps.md` は着手時点の契約なので据え置きでよいが、据え置くなら ADR 側で最終範囲を1行にまとめる）。

#### カバレッジ（レビュー対象一覧との1対1対応）

| ファイル | 判定 | 根拠 |
|---|---|---|
| `.thread/38/adr.md` | **確認（W-003 / W-004）** | ADR-001〜030 を通読。却下・撤回・差し替えの印は ADR-002/003/004/007/009 が持ち、ADR-028 だけが欠く（W-003）。ADR-029 の前提（#84 の射程）は `gh issue view 84` で事実と確認。ADR-030 の点数勘定が ADR-029 と噛み合わない（W-004） |
| `.thread/38/plan.md` | **確認（W-004）** | AC-19 / AC-20 / AC-21 / AC-22 / AC-37 / AC-41 を担当分として検証 — いずれも達成。C3 の「4点」宣言だけが実態と不一致（W-004）。未解決事項3件はすべて ADR で決着済みと明記され、宙に浮いた判断は無い |
| `.thread/38/progress.md` | **確認・問題なし** | 起票結果表の `#80`〜`#84` は全件 OPEN で実在し、タイトルも下書きと一致。4番を `#12` へ紐づけた例外も表に明記。ステップ3 の「赤の確認」記録（4 failed / 8 passed → 12/12）あり。`CLAUDE.md` 突き合わせ表は14行で、13一致 + 1是正（コード側）。差分ゼロの項も表に残っている |
| `.thread/38/research.md` | **確認・問題なし** | 委任対応表は 57 行、`awk` 全走査で未記入 0 件、集計表 `50 + 7` と一致（AC-41 達成）。和集合の件数が再走行で動くことは `testing.md:557` が事前に注記済みで、判定基準に使っていない |
| `.thread/38/steps.md` | **確認（W-004）** | ステップ2 の変更内容が「ADR-017 の4点だけ」のまま。実施内容とのずれは W-004 に含める |
| `.thread/38/testing.md` | **確認（W-004）** | `api` 手段の grep を全数実行し、期待結果との一致を確認（上記「実測による裏取り」）。**実行不能・期待外れのコマンドは1つも無かった。** 確認項目3 が追加訂正4箇所を検証していない点のみ W-004 |
| `.thread/38/review/*.md`（7ファイル） | **スキップ（申告）** | Phase 7 で削除されるレビューの足場。内容のレビュー対象外。ただし `triage.md` / `triage-keys.md` は既出判定の材料として参照した（`wont-fix` / `defer` はゼロ件で、R1 の33件はすべて `fix` / `fix-editorial`） |
| `README.md` | **観点外（runbook 担当）** | `git grep "#38" -- README.md` が 0 件であることのみ確認（AC-37 の一部） |
| `docs/runtime_cloudflare.md` | **観点外（runbook 担当）** | spec 側の断定との突き合わせに必要な範囲だけ参照（`:411-422` の再武装4本 / `:809` の tier 2 導出 / `:845-852` の制約2本 / `:903` の全数列挙 / `:569-583` の DLQ）。spec の全数宣言（制約2本）を runbook が壊していないことは確認済み |
| `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts` | **確認・問題なし** | 台帳が判定点を3点へ広げた `TC-outboxDelivery-006` に対し、新設 `describe` が同 ID を持ち、4本を位置対応 + `toHaveLength` で固定している。実行して 12/12 緑 |
| `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts` | **確認・問題なし** | `#38` コメント2件の書き替えのみ。台帳・spec への影響なし |
| `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts` | **確認・問題なし** | 索引名7本・テーブル7本・列数のピン留めは不変。コメントが「lease 側は索引定義、runnable 側は冗長述語」の射程つきの形へ直っており、`:458` / `:565` / `:517` と一致 |
| `packages/core/src/adapters/cloudflare/alarmSchedule.ts` | **確認・問題なし** | `ALARM_MINIMUM_QUERIES` の4本が `spec/database/index.md:508-511` のコードブロックと**文字どおり一致**。`INDEXED BY` は 0 件、`"none of the four"` も 0 件 |
| `packages/core/src/adapters/cloudflare/schema/plan.ts` | **確認・問題なし** | 索引定義2本が `(status, lease_until)` へ。部分述語は保持。`spec/database/index.md:458` / `:565` のセルと一致。`MigrationPlan` に足した限界（`IF NOT EXISTS` は既存オブジェクトの定義変更に届かない）は `spec/database/index.md:866` の「未配備のあいだは v1 を拡張する」規則と矛盾せず、規則が覆っていない場合を補っている |
| `packages/core/src/application/delivery/__tests__/tuning.test.ts` | **確認・問題なし** | 制約2本のコメントが「DLQ の再駆動」という実在しない操作から実体非依存の言い方へ。`spec/async/index.md` の制約2本の全数宣言は伸びていない |
| `packages/core/src/application/delivery/tuning.ts` | **確認（W-002 の相手側）** | `provisional` / `#38` ともに 0 件。数値リテラルは1つも動いていない。tier 2 の導出根拠が `spec/database/index.md:480` と食い違う（W-002。**コード側が正しい**） |
| `packages/core/src/application/delivery/types.ts` | **確認・問題なし** | `QuarantinedEventCursor` の keyset 確定形と `completed_at` が `NULL` の場合の限界。`spec/database/index.md:930` が委ねていたカーソル形の確定と整合 |
| `packages/core/src/application/identity/tuning.ts` | **確認・問題なし** | settled 化の内容が `spec/usecases/identity.md:11` の新しい文（(i) は正本の制約の内側 / (ii) は下限の不等式からの導出 / (iii) はドメイン3規則からの選択）と一致。スロットル窓をフィールドとして足していないことも確認（読み手が無い。#12） |
| `spec/database/index.md` | **確認（W-001 / W-002）** | 11行の書き替えを全数で実測照合。`:458` / `:565` / `:517` / `:508-511` / `:471` / `:1027` / `:1030` は実測と一致。`:480` は provenance が食い違う（W-002）、`:1032` は素朴形のまま（W-001） |
| `spec/inventory/adapter.md` | **確認・問題なし** | `ADP-outbox-relay-001` の1行のみ書き替え。runnable 側だけに条件を並記し lease 側には書かない形で、`:517` と**同じ切り分け**になっている。`ADP-` 行数 134 は不変。`ADP-jobs-001` / `ADP-outbox-events-001` が挙げる索引3本の名前は変わっていないので追随不要 |
| `spec/inventory/test.md` | **確認・問題なし** | `TC-outboxDelivery-006` の1行のみ。判定点が「2点」→「3点」へ、`spec/testcases/async/outboxDelivery.md:14` と一致。`TC-` 行数 978 は不変で ID の欠番規約も無傷。台帳には実装ファイル欄が無いので、EQP テスト追加に対して新しい行は不要（行を足さない方針と整合） |
| `spec/testcases/async/outboxDelivery.md` | **確認・問題なし** | `:14` の判定点が3点へ。3点目の落とし方（削除・改名・部分述語の変更・runnable 側の冗長述語の削除）は、実装テストが `toContain(索引名)` で assert している以上いずれも赤になる（実測で確認）。他ケース（`:12` の claim 順序、`:15` の leased 算入）との整合も崩れていない |
| `spec/usecases/identity.md` | **確認・問題なし（W-004 の対象）** | `:11` の「暫定値」→ 3群それぞれの確定根拠。`identity/tuning.ts` の settled 化と一致し、行は増えていない。(i) の実値の確定が運用設計側にあるという `spec/database/index.md` の宣言とも衝突しない。ただしこの訂正を検証する手順が `testing.md` に無い（W-004） |

#### 一時ファイル

`EXPLAIN QUERY PLAN` の検証はすべて `sqlite3 :memory:` のヒアドキュメントで行い、**ファイルを1つも作っていない。** `git status` はレビュー開始時と同じ（本ファイルの追加のみ）。

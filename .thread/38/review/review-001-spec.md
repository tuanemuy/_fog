# Spec / 台帳整合 Review #001

**Date:** 2026-08-24
**Round:** 1回目

---

## Summary

- Blockers: 1
- Warnings: 5
- Verdict: **BLOCKED**

---

### Spec / 台帳整合

#### 実測による裏取り（先に記録する）

指摘の前提として、`sqlite3 3.51.0`（`/usr/bin/sqlite3`。workerd と同世代）に `packages/core/src/adapters/cloudflare/schema/plan.ts:87-137` と**同一の DDL** を張って `EXPLAIN QUERY PLAN` を全数で取り直した。

| 文 | EQP |
|---|---|
| `min(next_run_at) FROM jobs WHERE status IN ('pending','running') AND status = 'pending'`（現物） | `SEARCH jobs USING COVERING INDEX jobs_runnable_idx (status=?)` |
| `min(lease_until) FROM jobs WHERE status = 'running'`（現物） | `SEARCH jobs USING COVERING INDEX jobs_lease_idx (status=?)` |
| `outbox_events` 側の同型2本（現物） | `outbox_runnable_idx` / `outbox_lease_idx`（同型・同結果） |
| runnable 側から冗長述語を外した対照 | `SEARCH ... USING INDEX *_completed_idx (status=?)` ← 落ちる |
| lease 索引を旧定義 `(lease_until) WHERE status='running'` に戻した対照 | `SEARCH jobs USING INDEX jobs_completed_idx (status=?)` ← 落ちる |
| 同上で `jobs_completed_idx` も落とした対照 | `SEARCH jobs USING COVERING INDEX jobs_lease_idx` |

**`spec/database/index.md:458` / `:565` / `:517` と `spec/inventory/adapter.md:167` の訂正内容は、いずれも実測と一致している。**「先頭列が無いと等値でシークできず `*_completed_idx` に落ちる」も「runnable 側だけが部分述語を構文的に満たす必要がある」も、上のとおり再現した。**この4点そのものに誤りは無い。**

`spec/` の差分は `4 files, 7 insertions(+), 7 deletions(-)`（`git diff --numstat main...HEAD -- spec/` で各ファイル 1:1 / 4:4）。**索引一覧の行数・maintenance 経路の全数列挙・3類型の全数表・制約2本・`spec/inventory/test.md` の台帳総数（`TC-` 行 978）のいずれも動いていない。** ID 体系（`TC-{slug}-{連番}` と欠番規約）も無傷である。「全数列挙は伸ばさない」方針は守られている。

#### Blockers

- **[B-001]** `*_lease_idx` の**用途セル**だけを直したため、同じファイルの索引利用表と食い違いが生じ、かつその食い違いを受け取るはずの追跡 Issue が実際にはそれを持っていない
  - 場所: `spec/database/index.md:1027` / `spec/database/index.md:1030`（食い違いの相手は本 PR が直した `:458` / `:565`）
  - 理由:
    - 本 PR は `:458` / `:565` の用途セルを「DO がリセットされた行の回収」→「**Alarm の張り直し**（leased 行の `min(lease_until)`）」へ書き替えた。ところが同ファイルの**索引利用表**には `| lease 満了の running 行の回収 | jobs_lease_idx |`（`:1027`）と `| lease 満了の publishing 行の回収 | outbox_lease_idx |`（`:1030`）が残っており、**同じ事実について定義表と利用表が正反対を言う状態**になった。
    - しかも `:1027` / `:1030` は**現物に照らして偽**である。lease 満了行の回収は `packages/core/src/adapters/cloudflare/rowRunner.ts:174-181` の claim `SELECT`（`WHERE status IN ('pending', ?) AND next_run_at IS NOT NULL AND next_run_at <= ?`）と `:191-193` の主キー CAS が行っており、**どちらも `lease_until` を絞り込みに使わない**。`lease_until` を `WHERE` の項として読む文はリポジトリ全体で `alarmSchedule.ts` の `min(lease_until)` 2本しか無い（`grep -rn "lease_until" packages/core/src/adapters/cloudflare`）。`:458` / `:565` の新しい用途セルのほうが正しい。
    - `.thread/38/adr.md` の **ADR-028** はこの食い違いを認識したうえで「触らない。この表の整合は **#84** が閉じる範囲に入る」と決着させている。**しかし #84 は閉じない。** `gh issue view 84` で本文を確認したところ、#84 の射程は `:457` / `:1026`（claim → `*_runnable_idx` の断定）だけで、提案する修正形は `rowRunner.ts` のリテラル埋め込みであり、本文は明示的に「**閉じたうえで `spec` 側は1文字も動かさなくてよい（断定がそのまま真になる）**」と書いている。`:1027` / `:1030` は #84 の対象でも副作用でもなく、#84 を閉じても偽のまま残る。
    - 結果として、**本 PR が可視化した偽の断定が、どの Issue にも載らないまま spec に残る。** `CLAUDE.md`「実装が規則に追いついていない箇所は、閉じるか Issue で追跡する — docs には記録しない」の「どちらでもない」に落ちている。ADR-028 の「本 Issue が作った食い違いではない」という弁明は `:471` との関係については成り立つが、**`:458` と `:1027` が食い違う状態を作ったのは本 PR である**（着手前は両者とも「回収」で一致していた）。
  - 提案: 次のどちらか。
    - (a) `:1027` / `:1030` の**用途セルを書き替える**（例: `Alarm の張り直し（leased 行の min(lease_until)）` へ寄せ、`:1032` と重複するなら回収側の主体を claim の `SELECT` として書き直す）。**これはセルの書き替えであって行の追加ではない**ので、C3 が自ら定めた「行を1つも足さない。全数列挙・全数表・制約2本のいずれも伸ばさない」規則の**内側**であり、ステップ2(1) が `:458` / `:565` の用途セルについて採ったのと**まったく同じ形の変更**である。ADR-028 が挙げる「steps.md の列挙に入っていない」は、その列挙自体が同じ判断（3周目 arch S-004）で後から用途セルを足した経緯を持つので、根拠として弱い。
    - (b) (a) を採らないなら、**#84 の本文に `:1027` / `:1030` を明示的に追加**し、ADR-028 の「#84 が閉じる範囲に入る」を事実にする。現状は事実ではない。

#### Warnings

- **[W-001]** 断定は直したが、その断定が名指しで否定している形が**すぐ上のコードブロックにそのまま残っている**
  - 場所: `spec/database/index.md:508` / `:510`（訂正した断定は `:517`）
  - 理由: `:517` は「素朴に `WHERE status = 'pending'` とだけ書くと `*_completed_idx` に落ちる」と訂正された。ところが直前のコードブロック `:506-515` は
    ```
    min(jobs.next_run_at)          WHERE status = 'pending',      -- jobs_runnable_idx
    min(outbox_events.next_run_at) WHERE status = 'pending',      -- outbox_runnable_idx
    ```
    と、**まさにその素朴な形を、選ばれない索引の名前を注記して**示したままである。しかも `:517` 自身が「（上のコードブロックの注記が対応を示す）」と、このブロックを根拠として参照している。読み手が実装のときに写すのはブロックのほうであり、写した形は実測で `*_completed_idx` へ落ちる（上表）。**同じ事実を述べる2箇所のうち散文だけを直した形**であり、B-001 と同じ失敗様式である。
  - 提案: ブロックの runnable 側2行を現物と揃える（`WHERE status IN ('pending','running') AND status = 'pending'` / `WHERE status IN ('pending','publishing') AND status = 'pending'`）。**ブロック内2行の書き替えであって行の追加ではない。** あるいは `:518` が `max(next_run_at, lease_until)` について採っているのと同じ形で「このブロックは意味の説明であって発行する式ではない」と明記する（ただし `:517` の「4本はいずれも索引で引ける」の根拠として参照している以上、前者のほうが素直である）。

- **[W-002]** 訂正した文の末尾で強調記法が壊れている
  - 場所: `spec/database/index.md:480`
  - 理由: `…実走行の測定ではない。****relay パスは独立した件数上限を持つ**` と `****` が連続している。CommonMark では `。`（U+3002、Unicode punctuation）の直後で英字が続く `****` は**左フランキングにしかならず閉じ側になれない**ので、`**spike は …` を開いた強調が閉じられずに後続へ流れる可能性が高い。着手前は `…確定する。**relay パスは…` と1組ずつ閉じていた形なので、書き替えの際に空白が1つ落ちたものと読める。
  - 提案: `ではない。** **relay パス` のように区切るか、`ではない。**\n  **relay` 相当へ分ける。**判定内容は変わらない、純粋な記法の修正である。**

- **[W-003]** 台帳が PASS 条件に加えた EQP アサーションに、対応する TC ID が実装側に付いていない
  - 場所: `spec/inventory/test.md:874` / `spec/testcases/async/outboxDelivery.md:14` ↔ `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts:3491-3522`（`describe("the Alarm's four minima are index seeks")`）
  - 理由: 本 PR は台帳とテストケースの両方で TC-outboxDelivery-006 の判定点を「2点」→「3点」へ広げ、3点目を「**発行する4本それぞれに `EXPLAIN QUERY PLAN` を掛けて目的の索引名が選ばれることを機械的に確認する**」と定義した。ところが実装された EQP テストの `it` 名は `resolves the $label from $index` で、**TC ID を持たない**。同じファイルの他の `it` は例外なく `(TC-outboxDelivery-006)` / `(TC-outboxDelivery-007)` / `(TC-outboxDelivery-028)` などを名前に埋め込んでおり（`grep -rn "TC-outboxDelivery" packages/core/src/adapters/cloudflare/__tests__/` で 20 件超）、**この PR が新設した判定点だけが台帳から辿れない。** 台帳（`spec/inventory/test.md`）は ID から実装へ降りるための索引であり、その1点だけ穴が空く。
  - 提案: `describe` 名または各 `it` 名に `(TC-outboxDelivery-006)` を付ける。**テストの構造も assertion も変えない、名前だけの修正である。**

- **[W-004]** `testing.md` の全数ゲートが期待する件数が、`research.md` の実物と一致しない
  - 場所: `.thread/38/testing.md:548`（確認項目15 手順3 の期待結果）
  - 理由: testing.md は「行数は着手時の調査（`spec/` の脱番号化された委任 **45 箇所**）と整合する」と書くが、`research.md:91-149` の対応表は **57 行**で、`research.md:151-157` の集計も「AC が受け取った 50 + 本 Issue の委任ではない 7 = 57」である。**45 はどこにも対応しない数**であり、testing.md の手順どおりに突き合わせると必ず不一致になる。加えて research.md が根拠にしている `git grep` の和集合を今日再実行すると **61 行**（研究時の記録は 62）になる — 本 PR が `spec/database/index.md:480` から「運用設計」の語を落としたためで、これ自体は正常な帰結だが、**ゲートを再走行する人が 45 / 57 / 61 / 62 の4つの数を突き合わせることになる。**
  - 提案: testing.md の「45 箇所」を **57**（research.md の集計と同じ数）へ直し、あわせて「和集合の行数は本 PR の `:480` 訂正により着手時 62 → 現在 61 になる」旨を1句添える。research.md 側は着手時点の記録として正しいので触らなくてよい。

- **[W-005]** `.thread/38/` の章番号参照が、書き上がった runbook と1つずれたまま残っている
  - 場所: `.thread/38/adr.md:588`（ADR-019 (2)「章 8.5 の実体は **`なし`** である」）/ `.thread/38/steps.md:72`（ステップ1(3)「runbook 章 8.5 の入力にする」）
  - 理由: どちらも DLQ の章を「8.5」と呼んでいるが、同じ steps.md の章立て（`:147-148`）と実際の `docs/runtime_cloudflare.md` では **8.5 が `jobs` の `poison`、8.6 が DLQ** である。ADR-019 / ADR-024 は runbook の DLQ 章の書き方を縛る根拠文書であり、そこから参照を辿った人が別の章を読む。steps.md 冒頭が「ステップ番号を動かしたら plan.md / progress.md も動かす」と番号追随の規約を持っているのと同じ種類の追随漏れである。
  - 提案: ADR-019 (2) と steps.md ステップ1(3) の「8.5」を **8.6** へ直す。ADR-024 は既に「章 8.6」と正しく書いているので、そちらへ揃える形になる。

#### 観点別の確認結果（指摘に至らなかったもの）

- **spec の訂正 4 点は実測と一致する。** 上の実測表のとおり。索引宣言の訂正（`:458` / `:565`）、断定への条件の並記（`:517` / `spec/inventory/adapter.md:167`）、spike の記述（`:480`）、検証手段の注記と判定点の数（`spec/testcases/async/outboxDelivery.md:14` / `spec/inventory/test.md:874`）のいずれも、内容としては正しい。
- **「全数列挙は伸ばさない」方針は守られている。** `spec/database/index.md:924` の maintenance 経路の全数列挙、`spec/async/index.md` の3類型の全数表、配送の制約2本、索引一覧の行数、`spec/inventory/test.md` の台帳総数（978 行）はいずれも無変更。`git diff --numstat main...HEAD -- spec/` が全ファイル insertions == deletions であることが機械的な裏づけになっている。
- **逆方向（必要な訂正の漏れ）は B-001 / W-001 の2件のみ。** `spec/async/index.md` は物理形を `spec/database/index.md` へ委ねているので索引の断定を二重に持たず（`:183`）、`spec/recovery/index.md` / `spec/rotation/index.md` / `spec/testcases/` にも `*_lease_idx` の定義や用途を述べる箇所は無い（`grep -rn "_idx" spec/`）。波及先の洗い出し自体は正確である。
- **`spec/testcases/async/outboxDelivery.md` の変更と実装テストは整合している。** 台帳が要求する「索引の削除・改名・部分述語の変更・runnable 側の冗長述語の削除のいずれでも落ちる」は、`expect(plan).toContain(index)` という形で全4様式について成立する（上の実測表の対照2行が削除・改名・定義変更側を、3行目が冗長述語削除側を裏づける）。`ALARM_MINIMUM_QUERIES` を export して**本体の文そのもの**を測る形（ADR-025）は、写しのずれという失敗様式を構造的に消していて妥当である。残る穴は W-003 の ID 紐づけだけ。
- **却下・撤回した ADR はすべて明記されている。** ADR-002 / 003 / 004 / 011 が「却下」、ADR-007 が「差し替え（→ ADR-020）」、ADR-009 が「撤回（→ ADR-019）」として、理由と代替の ADR 番号つきで残っている（`adr.md:11`「却下・撤回した ADR は削除せず、判断の経緯として残す」）。宙に浮いた判断は見当たらない。
- **満たせなかった受け入れ基準は記録されている。** AC-17（エクスポート上限の数値）は ADR-013 が「Issue 要件からの意図的な後退」と明示し plan.md の「含まれないもの」に載る。AC-39 は計測が計器分解能の床に当たったことが `research.md:52-62` に限界つきで記録され、runbook 側にも `Limit — the per-call figures are at the instrument's floor.` として落ちている（`なし` として省略していない）。plan.md 未解決事項の3件はいずれも progress.md の起票結果（#80〜#84 / #12 へのコメント）で決着している。
- **`testing.md` の確認手順は実行可能である。** ADR-026 で runbook を英語にした結果として日本語 grep パターンが 0 件になる懸念があったが、testing.md は英語の実在形で書かれている。抜き取りで 20 個のリテラルを `grep -Fc` したところ**全件ヒットした**（`Four things people expect to be Workers of their own are not` / `D1 is not coming back.` / `Marker | Meaning` / `Scanning is proportional to the runnable set itself.` / `A fail-closed DO is found by a user reporting an error, or not at all.` ほか）。AC-37 / AC-2 のゲートも実行して確認 — `git grep -n "#38" -- spec docs packages apps infra README.md CLAUDE.md lint` が 0 件、`git grep -in "processed_events\|relay worker\|pruner\|dlq worker" -- docs` が 0 件、`provisional` が 0 件、`INDEXED BY` が 0 件。数値の不一致は W-004 の1点のみ。
- **`spec/` に弁明・修正の経緯は入っていない。** 追加された文はいずれも「なぜこの形なのか」（部分索引の述語が `WHERE` の項を消化しない / プランナは含意を推論しない / spike の成立条件）であり、Issue 番号もレビュー周回への言及も入っていない。`spec/` の literal `#38` は 0 件のままである。

#### カバレッジ

- 確認: `spec/database/index.md`, `spec/inventory/adapter.md`, `spec/inventory/test.md`, `spec/testcases/async/outboxDelivery.md`, `.thread/38/plan.md`, `.thread/38/adr.md`, `.thread/38/steps.md`, `.thread/38/progress.md`, `.thread/38/research.md`, `.thread/38/testing.md`, `packages/core/src/adapters/cloudflare/schema/plan.ts`, `packages/core/src/adapters/cloudflare/alarmSchedule.ts`, `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts`, `packages/core/src/application/delivery/tuning.ts`, `packages/core/src/application/delivery/types.ts`, `packages/core/src/application/identity/tuning.ts`
  - うち差分外で参照したもの: `packages/core/src/adapters/cloudflare/rowRunner.ts`（B-001 の事実確認）, `spec/async/index.md` / `spec/recovery/index.md` / `spec/rotation/index.md`（同種の断定の有無）, GitHub Issue #84 の本文（ADR-028 の委譲先の射程）
- スキップ: `README.md` — runbook 本体と同期する文書であり、spec / 台帳の整合には関与しない（ドキュメント観点の担当）
- スキップ: `docs/runtime_cloudflare.md` — 同上。ただし `testing.md` の grep パターンが実在する文言を指すかの検証と、AC-2 / AC-37 のゲート再走行のために本文を機械的に参照した（内容そのものは評価していない）

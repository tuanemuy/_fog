# Adapter / Infrastructure Review #002

**Date:** 2026-08-24
**Round:** 2回目

---

## Summary

- Blockers: 0
- Warnings: 4
- Verdict: **APPROVED**

---

### Adapter / Infrastructure

#### 実測で裏を取った項目（先に結論）

ローカル `sqlite3` 3.51.0 の `EXPLAIN QUERY PLAN` / `EXPLAIN` と、`vitest --config vitest.config.do.ts`（workerd 実機）の両方を自分で回した。**この PR の中核の主張は全数で正しい。**

1. **4本とも目的の索引をシークで引く。** 実測プラン: `SEARCH jobs USING COVERING INDEX jobs_runnable_idx (status=?)` / `... jobs_lease_idx (status=?)` / `... outbox_runnable_idx (status=?)` / `... outbox_lease_idx (status=?)`。さらに `EXPLAIN` のバイトコードで min 最適化（`SeekGT` / `SeekGE` → 1行目の `AggStep` 直後に `Goto` で脱出）が効いていることを確認した。「status グループの走査」ではなく本当に**最小への1シーク**である。冗長述語を落とすと `SEARCH jobs USING INDEX jobs_completed_idx (status=?)` に落ちる（= 本 PR の前提どおり）。
2. **部分索引の述語は保たれている。** `jobs_lease_idx` / `outbox_lease_idx` とも `WHERE status = 'running'` / `WHERE status = 'publishing'` は据え置きで、追加されたのは先頭列だけ。索引に載る行集合は不変。索引の本数（表あたり3本 / DO クラスあたり7本・9本）も不変で、`schema.integration.test.ts` の件数アサーションが緑のまま。
3. **冗長述語は結果集合を変えない。** `status IN ('pending','running') AND status = 'pending'` は `status = 'pending'` と論理的に同値（`outbox_events` 側も同型）。バイトコード上も IN 項は定数比較に畳まれており、シーク鍵は `status = 'pending'` 単独。
4. **他のクエリのプランを1つも壊していない。** 旧定義（`(lease_until)`）と新定義（`(status, lease_until)`）の2つのスキーマを作り、本番の全文（`rowRunner.claimRows` の `SELECT` と行単位 CAS / `pruneCompleted` の `DELETE ... IN (SELECT ...)` / `listQuarantinedEvents` の2形 / `hasRunnableRows`）の EQP を突き合わせた結果、**差分ゼロ**。`hasRunnableRows` は両表とも `SEARCH ... USING COVERING INDEX *_runnable_idx (status=?)` で、こちらも劣化していない。
5. **EQP テストは4方向すべてで実際に赤くなる。** 一時的に加えた変更と結果:
   - `jobs_lease_idx` を `(lease_until)` へ戻す → `expected 'SEARCH jobs USING INDEX jobs_complete…' to contain 'jobs_lease_idx'` で赤（1 failed）。
   - `ALARM_MINIMUM_QUERIES[0]` の冗長述語を削除 → 同様に `jobs_completed_idx` を受けて赤。
   - 5本目のクエリを追加 → `toHaveLength` が `expected [ …(5) ] to have a length of 4 but got 5` で赤（4 failed）。減らした場合も同じ行が先に落ちる。
   - 索引の**部分述語だけ**を広げる / 狭める（`IN ('pending','running','done')` / `IN ('pending')`）→ どちらも `jobs_completed_idx` に落ちるので赤（sqlite3 で確認）。
   いずれも復元後は緑（12 passed）。DO 統合スイート全体も緑（14 files / 219 tests）。作業ツリーはクリーンに戻してある。
6. **`.wrangler/state` はテストに関与しない。** `vitest.config.do.ts` に `miniflare.persist` が無いことを確認した。DO プールはメモリ上に DO を作るので、EQP テストがローカル state の旧索引定義を読むことはない。runbook `:359` の書き分けは正しい。
7. **障害モードは増えていない。** `INDEXED BY` は1つも入っておらず、索引が落ちても文は答えを返す（プランが落ちるだけ）。`rearm()` が throw して `alarm()` の catch に握られ Alarm が張られないまま静止する経路は作られていない。
8. **ストレージ上限への影響は無視できる。** 増分は部分索引に載る行（= in-flight な lease 行）1件あたり `'running'` / `'publishing'` のテキスト1個分だけ。行数は1パスの claim 上限と lease 期間で有界で、索引エントリの挿入・削除の回数は不変。10 GB の見積りに効かない。
9. **`ALARM_MINIMUM_QUERIES` の export は本番コードの歪みではない。** 定数は `nextAlarmTime` 自身が `.map` で消費しており、export しなければテストが文の写しを持つ（= 写しずれで守りが空洞化する）。`readMin` は非公開のまま、4本ともパラメータ無しの読み取り専用 `SELECT` で、誤って再利用されても副作用が無い。意図せぬ再利用のリスクは実質的に無いと判断した。
10. **`durableObject.integration.test.ts` のコメント2箇所**は構造・アサーション・シード件数を1つも変えておらず（差分はコメント行のみ）、`#38` 参照が「宣言値ではなく上限で切れることを測っている」という WHY に置き換わっている。弁明・経緯の残渣は無い。

#### Blockers

なし

#### Warnings

- **[W-001]** 「索引の欠落・改名を検知する唯一の手段」という断定が3箇所にあるが、**事実に反する**
  - 場所: `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts:111`（`**This is the only thing that detects a missing index.**`）/ `packages/core/src/adapters/cloudflare/schema/plan.ts:88-90`（`asserted in alarmSchedule.integration.test.ts, and nowhere else can catch it — a lost index changes the plan, not the answer`）/ `docs/runtime_cloudflare.md:424`（`Remove the redundant term, or the leading column, **or rename an index**, ... The only thing that notices is the EXPLAIN QUERY PLAN assertion`）
  - 理由: `schema.integration.test.ts:75-83` と `:146-` は索引名の**配列を完全一致で比較**している（`indexesOf(...)` を `toEqual([...])`）。したがって**索引の削除も改名も、EQP テストとは独立にそこで赤くなる**。EQP テストが**唯一**の検知手段であるのは、名前も本数も変わらない2つの改変 — (a) 索引定義の列・部分述語の変更、(b) runnable 側の冗長述語の削除 — だけである。同じ PR の `schema.integration.test.ts:55-58` が自ら「This file pins that the indexes exist and are named as declared」と書いており、**同一 PR 内の2つのコメントが正面から矛盾している**。実害は、次にこのテストを触る人が「これを消すと索引欠落が誰にも見えなくなる」と読む（実際には見える）一方で、**本当に唯一である (a)(b) の射程を過小に見積もる**こと。
  - 提案: 3箇所とも射程を実体に合わせる。「索引の存在と名前は `schema.integration.test.ts` が固定する。このテストが唯一なのは、**名前も本数も変えずにプランだけを壊す改変**（索引の列構成・部分述語の変更、runnable 側の冗長述語の削除）である」。runbook `:424` の列挙からは `or rename an index` を外す（それは `schema.integration.test.ts` が拾う）。

- **[W-002]** 「定義変更が既存 DO に届かない」理由として挙げられている機構が、**実際に働いている機構ではない**
  - 場所: `packages/core/src/adapters/cloudflare/schema/plan.ts:63-67`（`... does not reach a DO that has already run v1, **because `IF NOT EXISTS` silently does nothing there** rather than re-applying`）
  - 理由: `runMigrationGate`（`migrationGate.ts:143-144`）は `for (const step of input.plan.steps) { if (step.version <= meta.schema_version) continue; ... }` である。`schema_version = 1` の DO に `targetVersion = 1` のプランを当てると **`step.apply` は1度も呼ばれない** — `CREATE INDEX IF NOT EXISTS` の行はそもそも実行されず、`IF NOT EXISTS` が「黙って何もしない」場面は発生しない。届かない本当の理由は**バージョン比較によるスキップ**である。この誤りは実害を持つ: 読み手が「`IF NOT EXISTS` を外せば再適用される」「同じ版を再デプロイすれば DDL が流れ直す」と結論しうるが、どちらも偽であり、正しい対処（v2 ステップ + `targetVersion` の前進）から遠ざかる。なお `IF NOT EXISTS` が実際に効くのは `applyInitialSchema`（`_meta` が空の初回のみ）の側である。
  - 提案: 1文を機構に合わせる。「既に v1 を通した DO には**ステップ自体が実行されない**（`runMigrationGate` は `step.version <= schema_version` を読み飛ばす）。`IF NOT EXISTS` は初回適用の再入可能性のためのものであって、定義変更を既存 DO へ運ぶ手段ではない。**DO インスタンスが1つでも存在したら、定義変更には新しいバージョンのステップと `targetVersion` の前進が要る。**」

- **[W-003]** 本 PR が2箇所で訂正した索引プランの断定が、`spec/database/index.md` の索引全数表に**素朴形のまま1行残っている**
  - 場所: `spec/database/index.md:1032`（`| Alarm の張り直し（4本の min の合成…） | jobs_runnable_idx（status='pending' の min(next_run_at)）/ … / outbox_runnable_idx（status='pending' の min(next_run_at)）… |`）
  - 理由: この PR は同じ主張を `:508-511`（コードブロックを `status IN (…) AND status = 'pending'` の実発行形へ）と `:517`（runnable 側だけ条件が要るという但し書き）で訂正し、`spec/inventory/adapter.md:167` にも同じ但し書きを足した。だが `:1032` は「`status='pending'` の `min(next_run_at)` は `jobs_runnable_idx` で引ける」という、**本 PR が実測で偽と確かめたその命題**をそのまま残している（実測では `jobs_completed_idx` に落ちる）。索引全数表は「どの経路がどの索引を使うか」の正本なので、他3箇所を直してここだけ残すと、実装者が最短でたどり着く表が誤った形を教える。セル内の追記だけで済み、**行は1つも増えない**（plan.md「行を1つも足さない」に抵触しない）。
  - 提案: `:1032` の runnable 側2つを `:508` と同じ形にするか、`:517` を1語で参照する（例: `jobs_runnable_idx`（`status IN ('pending','running') AND status='pending'` の `min(next_run_at)`。素朴形では選ばれない — 「Alarm の多重化」））。

- **[W-004]** 機構の説明が8箇所の写しになっており、追加された「正本宣言」の段落は写しを減らさずに9つ目の記述を足している
  - 場所: `packages/core/src/adapters/cloudflare/alarmSchedule.ts:10-16`（追加された段落）/ 同 `:25-40` / `packages/core/src/adapters/cloudflare/schema/plan.ts:81-90` / `__tests__/alarmSchedule.integration.test.ts:111-123` / `__tests__/schema.integration.test.ts:51-58` / `docs/runtime_cloudflare.md:422-424` / `spec/database/index.md:517` / `spec/inventory/adapter.md:167`
  - 理由: 「プランナは `status = 'pending'` が部分述語を含意すると推論しない → runnable 側はクエリ形で・lease 側は索引形で受ける → 落ちてもプランが落ちるだけで例外は上がらない」という同一命題が8回書かれている。新設の段落（`This block is the canonical statement of the mechanism below.` … `Limit — nothing compares the restatements with this one`）は、その状態を**宣言する**だけで解消しておらず、写しの側を1つも短くしていない。加えてこの段落自身が同期対象になる: 「the two integration tests」は数を持たない指示で、テストが1つ増減した瞬間に古びる。ファイル名（`docs/runtime_cloudflare.md` / `spec/database/index.md`）を本番コードのコメントが名指ししている点も、コード → ドキュメントの向きの依存を1本増やしている。`CLAUDE.md`「Default to no comments. Add one only when the WHY is non-obvious」に照らすと、この段落が運んでいるのは WHY ではなくドキュメントの棚卸しである。
  - 提案: 段落を落とし、正本を `alarmSchedule.ts:25-40`（文を実際に持つ場所）に一本化する。`schema/plan.ts` と2つのテストコメントは「なぜここに書くか」の1文＋正本への参照に縮める。ドキュメント側（runbook / spec）から本番コードへの参照は残してよいが、逆向きの列挙はコード側に置かない。

#### 補足（指摘ではない）

- `spec/database/index.md:458` / `:565` の索引定義セルの更新（`(lease_until)` → `(status, lease_until)`、用途欄を「Alarm の張り直し」へ）は**実測と一致する訂正**であり、行数も変わっていない。回収（claim）の入口が `*_lease_idx` ではないことは EQP でも裏が取れた（claim の `SELECT` は `status IN ('pending', ?)` でバインドパラメータのため部分索引に載らない）。
- `spec/database/index.md:457` / `:1026` に残る「claim は `*_runnable_idx` で絞り込む」が現状偽である点は ADR-021 のとおり本 PR のスコープ外で、runbook 側は索引名を書かない形を守っている。W-003 と混同しないよう分けて扱った（`:1032` は本 PR が訂正した主張の取り残しであり、ADR-021 の対象ではない）。
- `spec/inventory/adapter.md:167` は4本の列挙を素朴形のまま残しつつ直後に但し書きを足す形で、`spec/database/index.md:517` と同じ扱いになっている。これは AC-21 の「runnable 側2本にだけ条件を並記した形」の読みとして一貫しているので指摘にしない。
- `packages/core/src/application/delivery/tuning.ts` の「count limits do not bound the claim scan/sort」の記述は、上の実測4（`*_completed_idx (status=?)` + `USE TEMP B-TREE FOR ORDER BY`）と一致することを確認した。索引名を書いていない点も ADR-021 の要求どおり。

#### カバレッジ

変更ファイル一覧との1対1対応:

| ファイル | 扱い |
|---|---|
| `.thread/38/adr.md` | スキップ（Phase 7 で削除される作業記録。ADR-020 / ADR-021 / ADR-022 のみ判断材料として参照） |
| `.thread/38/plan.md` | 確認（契約として全文。AC-20 / AC-21 / AC-27 / AC-40 とリスク節を判定に使用） |
| `.thread/38/progress.md` | スキップ（作業記録） |
| `.thread/38/research.md` | スキップ（作業記録） |
| `.thread/38/review/plan-001.md` | スキップ（レビューの足場） |
| `.thread/38/review/review-001-adapter.md` | スキップ（レビューの足場。書式の参照のみ） |
| `.thread/38/review/review-001-application.md` | スキップ（レビューの足場） |
| `.thread/38/review/review-001-runbook.md` | スキップ（レビューの足場） |
| `.thread/38/review/review-001-spec.md` | スキップ（レビューの足場） |
| `.thread/38/review/review-001.md` | スキップ（レビューの足場） |
| `.thread/38/review/triage-keys.md` | スキップ（レビューの足場） |
| `.thread/38/review/triage.md` | スキップ（レビューの足場） |
| `.thread/38/steps.md` | スキップ（作業記録） |
| `.thread/38/testing.md` | スキップ（作業記録） |
| `README.md` | スキップ（ドキュメント観点の担当。索引 / DDL / DO ストレージの判断点を含まない） |
| `docs/runtime_cloudflare.md` | 部分確認（`:359` の `.wrangler/state` 非依存、`:405-424` の4本と索引、`:307` 前後の未配備前提、`:522` / `:550` のカーソルと索引。**索引 / DDL / プランに関わる範囲のみ** — W-001 で1件指摘。運用手順・秘密の帰属・PITR・operator 経路の各章は runbook 観点の担当としてスキップ） |
| `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts` | 確認（4方向の変異で実際に赤くなることを検証。W-001 / W-004） |
| `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts` | 確認（コメント2箇所のみの差分であること、記述が実装と一致することを確認。指摘なし） |
| `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts` | 確認（索引名の完全一致アサーションを根拠に W-001 を提出。コメントの非対称の記述自体は正確） |
| `packages/core/src/adapters/cloudflare/alarmSchedule.ts` | 確認（4本の EQP・バイトコード・結果集合の同値性を実測。W-004） |
| `packages/core/src/adapters/cloudflare/schema/plan.ts` | 確認（索引2行の変更、他クエリへの影響ゼロを実測。W-001 / W-002） |
| `packages/core/src/application/delivery/__tests__/tuning.test.ts` | 参照のみ（application 層。コメント改訂で索引 / DDL の判断点を含まない） |
| `packages/core/src/application/delivery/tuning.ts` | 参照のみ（claim の走査とソートに関する記述だけ実測と突き合わせ、一致を確認） |
| `packages/core/src/application/delivery/types.ts` | 参照のみ（`QuarantinedEventCursor` の JSDoc。`outbox_completed_idx` の順序解決についての記述を EQP で確認し一致） |
| `packages/core/src/application/identity/tuning.ts` | 参照のみ（application 層の JSDoc。アダプター/インフラの判断点なし） |
| `spec/database/index.md` | 確認（`:457-458` / `:508-511` / `:517` / `:564-565` / `:1026-1032`。W-003） |
| `spec/inventory/adapter.md` | 確認（`ADP-outbox-relay-001` の索引断定。指摘なし・補足に記載） |
| `spec/inventory/test.md` | 確認（TC-outboxDelivery-006 の1行。EQP アサーションの追加と実装が一致） |
| `spec/testcases/async/outboxDelivery.md` | 確認（TC-outboxDelivery-006 の判定点が2点→3点。実装のアサーションと一致） |
| `spec/usecases/identity.md` | スキップ（運用値の性格づけの1行。application / spec 観点の担当） |

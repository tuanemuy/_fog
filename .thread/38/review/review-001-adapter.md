# Adapter / Infrastructure Review #001

**Date:** 2026-08-24
**Round:** 1回目

---

## Summary

- Blockers: 0
- Warnings: 5
- Verdict: **APPROVED**

---

### Adapter / Infrastructure

#### 実測で裏を取った項目（先に結論）

レビュー中に自分で `EXPLAIN QUERY PLAN`（ローカル sqlite3 3.51.0）と DO 統合テストの両方を回し、次を確認した。**この PR の中核の主張はすべて正しい。**

1. **新しい索引形は目的どおりに効く。** `(status, lease_until)` + 部分述語で `SELECT min(lease_until) ... WHERE status = 'running'` は `SEARCH ... USING COVERING INDEX jobs_lease_idx (status=?)`。旧形 `(lease_until)` では統計が無い状態で `jobs_completed_idx (status=?)` に落ちる（`ANALYZE` 後は `jobs_lease_idx` を選ぶが、DO は `ANALYZE` を回さないので統計非依存の新形のほうが正しい）。`schema/plan.ts` と `spec/database/index.md` の説明は実測と一致する。
2. **部分索引の述語は保たれている。** `WHERE status = 'running'` / `WHERE status = 'publishing'` は両索引とも据え置き。追加されたのは先頭列だけで、索引に載る行集合は変わっていない。
3. **冗長述語は結果集合を変えない。** `status IN ('pending','running') AND status = 'pending'` は `status = 'pending'` と論理的に同値（`outbox_events` 側も同様）。エントリ集合・返る値ともに不変。
4. **他のクエリのプランを壊していない。** `lease_until` を読む本番文は `alarmSchedule.ts` の2本と `rowRunner.ts` の claim（`SELECT * ... WHERE status IN ('pending', ?)` とその行単位 CAS）だけ。claim の `SELECT` はバインドパラメータのため元から部分索引に載らず `*_completed_idx (status=?)` + `USE TEMP B-TREE FOR ORDER BY`（実測）で、索引形の変更前後で同一。CAS は主キー引き。`min(...)` を発行する箇所は他に存在しない（`grep` 済み）。
5. **EQP テストは実効的である。** `schema/plan.ts` の索引2行と `alarmSchedule.ts` の冗長述語2箇所を修正前へ戻して `vitest --config vitest.config.do.ts` を回したところ、**4本すべてが赤**になり、期待値どおり `outbox_completed_idx` を受け取った。戻すと緑（12 passed）。「修正前でも通る」形にはなっていない。索引の**述語を広げた**場合（`IN ('pending','running','paused')`）も `*_completed_idx` に落ちて赤になることを別途確認した。空白・整形の差は SQLite が構造比較するので誤検知しない。
6. **障害モードは増えていない。** 索引が落ちても文は答えを返す（プランが落ちるだけ）ので、`rearm()` が throw して `alarm()` の catch に握られ Alarm が張られないまま静止する経路は作られていない。`INDEXED BY` は1つも入っていない。
7. **ストレージ上限への影響は無視できる。** 増分は「部分索引に載っている行（= in-flight な lease 行）1件あたり `'running'` / `'publishing'` のテキスト1個分」だけで、行数は1パスの claim 上限と lease 期間で有界。書き込み回数（索引へのエントリ挿入・削除のタイミング）は変わらない。
8. **既存 DO への適用**（`CREATE INDEX IF NOT EXISTS` は再定義しない / `schema_version` を上げていない）は、`docs/runtime_cloudflare.md:307` で前提（リモートに DO インスタンスが存在しない・未検証の仮定である・存在した場合は v2 ステップが要る）として、`:331` でローカル `rm -rf apps/web/.wrangler/state` の必須化として、`:333` で EQP テストが `.wrangler/state` を読まないことの書き分けとして、それぞれ明示されている。**帰結の扱いは正しい。** ただし W-005 を参照。

#### Blockers

なし

#### Warnings

- **[W-001]** `nextAlarmTime` の JSDoc が新設の定数へ付け替わり、エクスポート API から説明が消えている
  - 場所: `packages/core/src/adapters/cloudflare/alarmSchedule.ts:7-58`
  - 理由: 差分は `ALARM_MINIMUM_QUERIES` を既存の JSDoc ブロックの**直後**へ挿入したため、`nextAlarmTime` を説明していたブロックがそのまま定数のドキュメントになった。冒頭の1文「The next wake-up this DO should hold, as the composition of four minima — **or `null` when both runnable sets are empty**」は関数の戻り値の説明であり、`readonly string[]` には成立しない。結果として `nextAlarmTime`（エクスポート API）のドキュメントは0行になった。`CLAUDE.md`「Library-level JSDoc on exported APIs is welcome」に照らして後退である。
  - 提案: ブロックを2つに割る。定数側には「4本を1本にまとめない理由 / 冗長述語 / 保護の射程」（現行の2〜4段落）を残し、「次の起床時刻 / `null` の意味 / leased 行の算入 / 実行可能集合の定義」の各段落は `nextAlarmTime` の側へ戻す。

- **[W-002]** EQP テストの対応付けが位置ベースで、**クエリが増えたときだけ**カバレッジが黙って欠ける
  - 場所: `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts:120-129`
  - 理由: `expected` は手書きの4要素で、`ALARM_MINIMUM_QUERIES[position]` が `undefined` なら投げる形なので**減った場合**は検知できる。しかし5本目が追加されても `it.each` は4回しか回らず、新しい文は EQP を1回も掛けられない。このファイル自身が冒頭で「索引欠落を検知する唯一の手段」と宣言している以上、その唯一性が静かに穴を開ける形は避けたい（実行可能集合に status が増える改訂は現実に起こりうる。W-003 で挙げた7箇所の同期作業のうち、テストだけが自動では気づかない側に回る）。
  - 提案: `expect(ALARM_MINIMUM_QUERIES).toHaveLength(expected.length)` を1行足す。これで増減の両方向が赤になる。

- **[W-003]** 同一の機構説明が7箇所に写しとして存在し、ずれても何も落ちない
  - 場所: `packages/core/src/adapters/cloudflare/schema/plan.ts:75-84` / `packages/core/src/adapters/cloudflare/alarmSchedule.ts:18-33` / `__tests__/alarmSchedule.integration.test.ts:111-122` / `__tests__/schema.integration.test.ts:51-58` / `docs/runtime_cloudflare.md:393-395` / `spec/database/index.md:517` / `spec/inventory/adapter.md:167`
  - 理由: 「プランナは `status = 'pending'` が部分述語を含意すると推論しない → runnable 側は構文的に満たす / lease 側は先頭列で受ける → 落としてもプランが落ちるだけで例外は上がらない」という同じ命題が7回書かれている。本 Issue の plan.md 自身が ADR-024 で「同じ事実を2箇所で育てない」を規則として掲げており、その規則に対する例外がレビューなしで7箇所まで広がっている。機構を1つ変えるたびに7箇所の同期が要り、**ずれを検知する仕組みは無い**（EQP テストが見るのはプランであって説明文ではない）。
  - 提案: 正本を1つ選ぶ（`alarmSchedule.ts` が文を持つのでそこが自然）。他の6箇所は「なぜそこに書くか」に固有の1文＋正本への参照に落とす。特に `schema/plan.ts` と2つのテストコメントは、正本を指すだけで役割を果たせる。

- **[W-004]** テストコメントに修正の経緯が入っており、かつコメントと直下のアサーションが食い違って読める
  - 場所: `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts:118-120, 151`
  - 理由: (a)「**before this issue's fix** all four answered from `*_completed_idx`」は本 PR の修正前後という時点参照で、Issue が忘れられた後には指示対象が無くなる。`CLAUDE.md`「Default to no comments. Add one only when the WHY is non-obvious」に照らすと、残すべき WHY は「索引名を assert する理由は `SCAN` の不在では区別できないからである」であって、「今回の修正の前は」ではない。(b) 同じ段落が「Asserting "no `SCAN`" **would not do**」と書いているのに、151行目は `expect(plan).not.toContain("SCAN")` を実際に置いている。plan.md では「`SCAN` の有無は補助条件に留める」となっており意図は分かるが、コメントだけを読むと矛盾する。
  - 提案: (a) を時点非依存に書き換える（「`SCAN` の不在は `*_completed_idx` からの `SEARCH` でも成立するので、拒否したいプランを拒否できない」）。(b) は 151 行目が補助条件であることを半行で添えるか、落とす。

- **[W-005]** 「未配備のあいだは v1 を拡張する」規則の**新しい限界**が、規則の置き場所（コード）に書かれていない
  - 場所: `packages/core/src/adapters/cloudflare/schema/plan.ts:56-61`（規則）/ `:100-137`（今回の索引編集）
  - 理由: `MigrationPlan` の JSDoc は「v1 is the whole schema and stays that way until first deployment. ... later slices extend v1 in place」と規則を宣言し、`MigrationStep` の JSDoc は再実行可能性について `CREATE TABLE IF NOT EXISTS` の例だけを挙げている。だが本 PR が踏んだのは**既存オブジェクトの定義変更**であり、そこでは `IF NOT EXISTS` が「再実行可能」ではなく「黙って何もしない」に変わる — 表を1つ足すのとは別種の操作である。この限界は `docs/runtime_cloudflare.md:307` / `:331` にはきちんと書かれているが、**次に DDL を触る人が最初に開くのは `plan.ts`** であり、そこには何も書かれていない。`CLAUDE.md`「Any guarantee ... needs either a test or a type that fails when it breaks, or its limit stated alongside it in its own sentence」に照らして、限界が規則の隣に無い。
  - 提案: `MigrationPlan`（または `applyAsyncWorkTables`）の JSDoc に1文足す — 「この規則が覆うのは**新しいオブジェクトの追加**だけである。既存の索引・表の**定義変更**は `IF NOT EXISTS` では既存 DO に届かないので、DO インスタンスが1つでも存在したら v2 ステップが要る」。runbook 側の記述と重複するが、W-003 と違ってこちらは**規則の隣に限界を置く**という別要件を満たすための1文なので、参照で代替しない。

#### 補足（指摘ではない）

- `ALARM_MINIMUM_QUERIES` の export は「本番コードをテストのために歪めた」形にはなっていない。定数は `nextAlarmTime` 自身が消費しており、export しなければテストが文の写しを持つことになる — 写しずれの回避という目的に対して最小の手段である。`@repo/core` は `"./*": "./src/*.ts"` の平坦な公開なのでどこからでも import できてしまうが、`readMin` は非公開のままで、定数単体を誤用しても副作用は無い。意図せぬ再利用のリスクは実質的に無いと判断した。
- `spec/database/index.md:458` / `:565` の 用途欄から「DO がリセットされたジョブ／行の回収」が落ちて「Alarm の張り直し」だけになった件は、**実測と一致する訂正**である。回収（claim）の `SELECT` は `status IN ('pending', ?)` なので部分索引に載らず、`*_lease_idx` は元からこの用途に使われていなかった。行数も増えていない。
- `spec/database/index.md:457` / `:1026` に残る「claim は `*_runnable_idx` で絞り込む」が現状偽である点は本 PR のスコープ外で、`#84`（OPEN であることを確認）で追跡され、runbook 側は `:838` で索引名を書かない形を守っている。`CLAUDE.md`「実装が規則に追いついていない箇所は閉じるか Issue で追跡し、docs に記録しない」を満たしている。
- `durableObject.integration.test.ts` の2箇所のコメント変更は、テストの構造・アサーション・シード件数のいずれも変えていない（差分はコメント行のみ）。`#38` への参照を外したうえで「宣言値ではなく上限で切れることを測っている」という WHY に置き換えており、弁明や経緯は残っていない。`schema.integration.test.ts:51-58` も同様に構造は不変で、「lease 側は索引形で・runnable 側はクエリ形で seek になる」という非対称を正しく述べている（W-003 の写し1件としてのみ数えた）。

#### カバレッジ

- 確認: `packages/core/src/adapters/cloudflare/alarmSchedule.ts`, `packages/core/src/adapters/cloudflare/schema/plan.ts`, `packages/core/src/adapters/cloudflare/__tests__/alarmSchedule.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts`, `spec/database/index.md`（索引定義セル2つ・`:517` の断定・`:480` の spike）, `spec/inventory/adapter.md`（`ADP-outbox-relay-001` の断定）, `spec/testcases/async/outboxDelivery.md`（TC-outboxDelivery-006 の判定点）, `spec/inventory/test.md`（同 TC の1行）, `docs/runtime_cloudflare.md`（章7.2 の4本と索引・章6 の migration と `.wrangler/state`・章12.5 の claim コスト。**索引/DDL に関わる範囲のみ**）, `.thread/38/plan.md`（契約として参照）
- 参照のみ（差分は読んだが判断は別観点へ）: `packages/core/src/application/delivery/tuning.ts`, `packages/core/src/application/delivery/types.ts`, `packages/core/src/application/identity/tuning.ts` — application 層の JSDoc 改訂で、アダプター/インフラの判断材料にならない。索引・プランに触れる記述（`tuning.ts` の「count limits do not bound the claim scan/sort」）だけは上の実測4と突き合わせ、実測と一致することを確認した
- スキップ: `README.md` — ドキュメント観点の担当で、アダプター/インフラの判断点を含まない
- スキップ: `docs/runtime_cloudflare.md` の残りの章（1〜5・8〜11・13・14） — 運用手順・秘密の帰属・PITR・operator 経路であり、索引/DDL/DO ストレージの観点から見る点が無い
- スキップ: `.thread/38/adr.md`, `.thread/38/progress.md`, `.thread/38/research.md`, `.thread/38/steps.md`, `.thread/38/testing.md` — 作業記録であり成果物ではない（ADR-020 / ADR-021 / 起票結果は判断材料として本文中の該当箇所だけ参照した）

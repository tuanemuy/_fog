# 実装計画 — Issue #84: claim の SELECT が実行可能集合の索引を選ばず、spec の断定が現状偽になっている

**Issue:** #84
**作成日:** 2026-08-25
**規模:** 通常
**実装方針:** steps.md

---

## 目的

claim の `SELECT` が `descriptor.leasedStatus` をバインドで渡すために `*_runnable_idx` を選べていない状態を、リテラル埋め込みで閉じる。**`spec/database/index.md` の断定（`:457` / `:564` / `:1026` / `:1029`）を spec 側を1文字も動かさずに真へ戻し**、索引が黙って落ちたことを検知する `EXPLAIN QUERY PLAN` のアサーションを同時に置く。

## 受け入れ基準

| # | 基準（検証可能な形で） | 由来 | 対応ステップ |
|---|---|---|---|
| AC-1 | claim の `SELECT` が `status IN ('pending', '<leasedStatus>')` を綴り、`descriptor.leasedStatus` がバインドではなくリテラルとして埋め込まれている。バインドは `now` / `limit` の2つになる | Issue「提案する修正形」 | 3 |
| AC-2 | DO プール上の `EXPLAIN QUERY PLAN` アサーションが、`jobs` の claim について `jobs_runnable_idx` を、`outbox_events` の claim について `outbox_runnable_idx` を選ぶことを機械的に確認する | Issue「併せて EQP のアサーションを置く」 | 2, 3 |
| AC-3 | 同アサーションの副条件として、選ばれたプランが `SCAN` を含まないことと、`next_run_at` が索引制約に入っている（残余述語に落ちていない）ことを確認する。**`next_run_at` の部分一致は、プラン全体を連結した文字列ではなく `SEARCH` の行に限って掛ける**（`SEARCH` 行以外に `next_run_at` が現れるプランでも空振りしない形にする） | Issue「帰結」2点目 | 2, 3 |
| AC-4 | アサーションが測る SQL は**本体が実際に発行する文そのもの**である（テスト側の写しではない）。`claimRows` とテストが同じ export から文を得て、渡すバインドの数も一致している | `.thread/38/adr.md` ADR-025 の先例 | 1, 2, 3 |
| AC-5 | 修正前のコードに対して AC-2 のアサーションが**2ケースとも赤になる**ことを確認した記録が `.thread/84/progress.md` の「ステップ2 の『赤の確認』の記録」節にある（`.thread/38/progress.md` の同名節と同じ形）。記録は (i) 2ケースの失敗出力そのもの、(ii) 失敗理由が「`*_completed_idx` が返っていて期待索引名を含まない」であること、(iii) ステップ3 後に同じ2ケースが緑になったこと、の3点を含む | `CLAUDE.md`「保証は破れたときに落ちるテストを伴う」 | 2, 3 |
| AC-6 | `RowTableDescriptor.leasedStatus` が2値のリテラル union（`running` / `publishing`）のままで、その実体が `JOBS_TABLE` / `OUTBOX_TABLE` のモジュール定数2つのままである。**これは本 Issue が新たに作る性質ではなく、既存の性質が壊れていないことの確認である**（union を `string` へ広げる変更が同時に入っていない） | Issue「テーブル名・列名は既に同じ閉じた descriptor から埋め込んでいる」 / `CLAUDE.md`「型で不可能にする」 | 3 |
| AC-7 | `spec/` 配下のファイルが1つも変更・追加されていない（`git status --porcelain spec/` の出力が空。未追跡ファイルも映る形で確認する） | Issue「spec 側は1文字も動かさなくてよい」 | 7 |
| AC-8 | `docs/runtime_cloudflare.md` 12.5 が次の5点をすべて満たす形へ改訂されている。(i) 節の導入文（`:892`）が「読むのは実行可能集合そのもの」ではなく「**実行可能集合 ∧ due**」と述べている、(ii) 走査は `*_runnable_idx` により `next_run_at` が索引制約として効く形になったと述べている、(iii) ソートは依然として件数上限で有界にならず、`:896` / `:897` の結論（1起床のコストは backlog サイズから独立ではない）がそのまま残っている、(iv) 索引名が書かれ、それを支えるのが `rowRunner.integration.test.ts` の EQP アサーションであることが同じ場所に書かれている、(v) 限界が**2つ**並記されている — SQLite のバージョン依存であること、および**空の DO・`sqlite_stat1` 無しで測っており統計が入った状態のプランは測っていない**こと。あわせて `:901` の保留文が削除され、章14（Known limits）の `#84` の行が削除されている | runbook `:901` / `:984` が明示的に #84 へ委ねている | 6 |
| AC-9 | 「EQP テストは1本だけ」という前提で書かれた4箇所（`schema/plan.ts` JSDoc / `alarmSchedule.integration.test.ts` の describe コメント / runbook `:365` / `:439`）が、2本ある状態に合わせて更新されている。**加えて、「部分述語を狭める変更は検知できない」という索引を限定しない Limit の一文はコード／docs に3箇所ある**（`schema/plan.ts:97-100` / runbook `:439` / `alarmSchedule.integration.test.ts:114-116`）。**3箇所とも是正する**（据え置きは無い）。3箇所とも、索引を限定しない現在の断定が削除され、代わりに**DO プールで実測した狭め方マトリクスと一致する形**になっている。書いてよいのは実測した次の3命題だけである — (i) `*_runnable_idx` の部分述語を**再武装の文が綴るのと同一の `status = 'pending'` の形へ狭めた**場合、再武装アサーションは検知せず `rowRunner.integration.test.ts` の claim アサーションが落とす、(ii) 同じ述語を `status IN ('pending')` の形へ狭めた場合は**再武装アサーションと claim アサーションの両方が落ちる**、(iii) `*_lease_idx` の部分述語に項を足して狭めた場合は `alarmSchedule.integration.test.ts` 自身が落とす。**「狭める変更は検知できない」とも「狭める変更は必ず claim 側が検知する」とも書かない** — 検知するアサーションの顔ぶれは**狭め方の綴りに依存する**というのが実測の内容であり、いずれの綴りでも少なくとも1本が落ちる（＝「狭める変更がどのアサーションからも検知されない」という限界は、**実測した綴りの範囲では**残らない）。**その根拠となる実測出力が `.thread/84/progress.md` の「ステップ5 の『置き換え文の実測』の記録」節にあり、書かれた文言がその出力と一致している**（AC-5 と同じ扱いで、この節を見て判定する）。**`spec/testcases/async/outboxDelivery.md:14` の同型の一文は触らない — 理由はその一文が真だからではなく、`spec/` が本 Issue の射程外だから（AC-7）である。** 是正／除外（5箇所目 `alarmSchedule.ts:34-40`）の判定基準と数え上げは adr.md ADR-006 が持つ | 変更が既存の断定を偽にするため（判定基準は ADR-006） | 5 |
| AC-10 | 既存の claim 系テストが緑のまま通る＝返す行・順序・CAS の挙動が1つも変わっていない。裏取りの本体は `outboxRelay.integration.test.ts` の `TC-outboxDelivery-004`（順序と lease 満了行の優先）と `-011`、および `jobRunner.integration.test.ts` の claim 系ケース（TC ID を持たない）であり、`schema.integration.test.ts` も緑のまま通る | 変更はプランのみに効くという主張の裏取り | 3, 7 |
| AC-11 | `pnpm typecheck && pnpm lint:fix && pnpm format` と `pnpm test` が通る | `CLAUDE.md` | 7 |
| AC-12 | `RowTableDescriptor` の JSDoc の安全性の断定が、テーブル名・列名に加えて **status リテラルの補間まで射程に含む**形へ更新されており、「このリテラル union を `string` へ広げると安全性の根拠が同時に壊れる」という依存が書かれている | `CLAUDE.md`「型で不可能にする」／ ADR-002 | 4 |
| AC-13 | `claimRows` の JSDoc が、leased 側の status を**バインドへ戻すと `*_completed_idx` へ静かに落ち `next_run_at` が残余述語になる**こと、および落ちても例外は上がらないので**検知するのは `rowRunner.integration.test.ts` の EQP アサーションだけ**であることを述べている。**あわせて `claimCandidatesQuery` の JSDoc が、export の理由（テストが本体の文そのものを測れるようにするため。内部関数へ戻すとテストが写しへ退化する）を述べている** | ADR-001 Consequences（再発防止は JSDoc と EQP アサーションの2本柱） / ADR-003 Consequences | 4 |

## スコープ

### 含まれないもの

- **`spec/` の変更。** 修正後は `:457` / `:564` / `:1026` / `:1029` の断定がそのまま真になるので訂正が要らない。**#68（`spec/inventory` の台帳総数の乖離）とは別物であり、台帳にも触らない。**
- **`spec/testcases/` への新規テストケースの追加と `spec/inventory/test.md` の更新。** 本 Issue が置くのは既存の spec の断定を守るアサーションであって新しい契約ではない。TC ID を持たない統合テストは既存にも複数あり、台帳の生成元は testcases である（#68 の領域へ踏み込まない）。
- **claim の CAS / `finalizeRow` / `pruneCompleted` の `status` バインドのリテラル化。** これらは主キー等値、または**部分索引ではない** `*_completed_idx` の先頭列等値なので、バインドのままシークできる。リテラル化が必要なのは「部分索引の述語を構文的に満たす必要がある」claim の `SELECT` 1本だけである。
- **`next_run_at IS NOT NULL` の冗長性の整理。** 現状でも `next_run_at <= ?` が NULL を除くので論理的には冗長だが、落とすと索引制約が片側（`next_run_at<?` のみ）になる。挙動に効かない変更なので本 Issue では触らない。
- **claim の走査量・ソートそのものを減らす設計変更**（索引の再定義、`INDEXED BY` の導入、件数上限の再導出、ソートの回避）。本 Issue が変えるのは「due で絞られるかどうか」までであり、**ソートが毎起床載ること自体は spec が受け入れたコスト判断**（`spec/database/index.md:471`）なので動かさない。
- **Alarm 再武装側**（#38 で完了済み）。
- **運用値（`jobsMaxJobsPerPass` / `relayMaxRowsPerPass` など）の再確定。** 走査項が due で絞られるようになるのは導出の前提が緩む方向なので、**値を下げる理由にはならず、上げる判断は実走行の測定を持つ #12 / #74 の側にある**（`.thread/38/adr.md` ADR-008 の再測定の約束）。

## リスクと注意点

- **workerd の `SqlStorage.exec` は `EXPLAIN QUERY PLAN` でもバインド数を検査する。** 再武装の4本はパラメータレスだったが claim の文はバインドを持つので、テストは**その時点の発行形と同じ数**のダミー値を渡す。**数は時点で異なる — ステップ2（修正前・赤の確認）では3つ（`leasedStatus` / `now` / `limit`）、ステップ3 で `leasedStatus` の1つを外した後は2つ（`now` / `limit`）である。** 数が合わないと**アサーションの失敗ではなく exec の失敗**になり、赤の理由を取り違える。**この検査の存在は workerd 上で確認済みで、数が合わないと `Wrong number of parameter bindings for SQL query.` が上がる**（計画レビュー1周目の arch-risk 視点による実測）。
- **プランの検証は SQLite のバージョンに依存する。判定の権威は DO プール（workerd 同梱の SQLite）で走るテストであり、ローカルの `sqlite3` ではない。** ローカルの実測だけで緑を宣言しない。**この計画の前提となる切り替わり（バインド → `*_completed_idx` / リテラル → `*_runnable_idx`）は、`jobs` / `outbox_events` の両方について DO プール上で再現済みであり、ローカル 3.51.0 の実測と完全に一致した**（計画レビュー1周目の arch-risk 視点による実測。`EXPLAIN QUERY PLAN` にバインドを渡せること自体も同時に確認されている）。したがってステップ2 が赤・ステップ3 で緑という段取りは DO プール上でも期待どおりに動く。
- **測定条件そのものが限界を持つ。** アサーションは**空の DO**（`sqlite_stat1` が無い状態）で測るので、プランが行数に依存しないという性質はそこから来ている。裏返すと**統計が入った状態のプランは測っていない**。このリポジトリで `ANALYZE` を誰も実行しないことが前提を成立させているので、`ANALYZE` を足す変更はこの前提を黙って崩す。
- **プラン文字列の表記に依存しすぎない。** 副条件は `next_run_at>? AND next_run_at<?` の完全一致ではなく `next_run_at` の部分一致で書く。完全一致で書くと、無害な `IS NOT NULL` の削除（下限制約が消えるだけ）で落ちる。**ただし部分一致の対象はプラン全体の連結文字列ではなく `SEARCH` の行に限る** — 連結文字列に掛けると、`SEARCH` 行以外に `next_run_at` が現れるプラン（`ORDER BY` の一時 B-TREE 行が列名を出す形、自動索引の行が増える形）で**索引制約に入っていないのに緑になる**。
- **`SCAN` 不在は単独では何も守らない。** 修正前の誤ったプラン（`*_completed_idx` へのフォールバック）も `SEARCH` であり `SCAN` を含まない。**索引名の一致が primary であり、`SCAN` 不在は secondary である**（`alarmSchedule.integration.test.ts:124-129` と同じ構成）。
- **テストを先に置いて赤を確認しないと、検知力が担保されない。** ステップ2の赤の確認を飛ばすと「置いたが最初から緑だった（＝何も守っていない）」形式の失敗が静かに通る。#38 が同じ失敗様式（`SCAN` 不在だけの assertion）を実測で潰している。
- **テスト側に文を書き写さない。** 写しは本体からずれた瞬間に「かつて本体が発行していた文」を測るようになり、静かに嘘になる（ADR-025）。
- **既存の断定を偽にする副作用**（AC-9 の是正対象）を落とすと、コードが正しくなる代わりにドキュメントが古びる。`CLAUDE.md` の「乖離を docs に記録しない」に対して逆向きになる。
- **DDL は1文字も変えないので `.wrangler/state` の作り直しは不要である。** 逆に「索引定義を変えた」と誤読して runbook 6章の手順を要求しないこと。
- **SQL 文字列補間の面が1つ広がる。** 安全性は実行時検査ではなく `leasedStatus: "running" | "publishing"` のリテラル union で閉じる。将来この union を `string` へ広げる変更は、この安全性の根拠を同時に壊す — JSDoc にその依存を明記して初めて次の読み手に伝わる。

## テスト方針

- **新規 `packages/core/src/adapters/cloudflare/__tests__/rowRunner.integration.test.ts`**（DO プール）:
  - `it.each` で `[JOBS_TABLE, "jobs_runnable_idx"]` / `[OUTBOX_TABLE, "outbox_runnable_idx"]` の2ケース
  - 本体と共有する export から得た文に `EXPLAIN QUERY PLAN` を掛け、(i) 索引名を含む（primary）、(ii) **`SEARCH` の行が** `next_run_at` を含む（残余述語に落ちていない。補助）、(iii) `SCAN` を含まない（secondary）を確認する
  - 空の DO に対して回す（`sqlite_stat1` が無いのでプランは行数に依存しない。`initialiseBucket` は両表を持つ）
  - **測定条件の限界を2つ並記する**（テストのコメントと runbook の両方に）: (i) SQLite のバージョンに依存し、workerd 同梱の SQLite が変われば選択は変わりうる、(ii) 空の DO・`sqlite_stat1` 無しで測っているので**統計が入った状態のプランは測っていない**（`ANALYZE` を足す変更はこの前提を崩す）
- **修正前に2ケースとも赤になることを確認し、その出力を `.thread/84/progress.md` へ残す**（ステップ2 → ステップ3 の順序が守っているもの）。
- **回帰**: `outboxRelay.integration.test.ts` の `TC-outboxDelivery-004`（順序と lease 満了行の優先 — claim の選択と順序を測る本体）と `-011`、`jobRunner.integration.test.ts` の claim 系ケース（TC ID を持たない。backoff 中の行の除外など）、`schema.integration.test.ts` が緑のまま通ること。**プランだけが変わり返す行が変わっていないことの裏取りはここが担う。**（`TC-outboxDelivery-007` は `alarmSchedule.integration.test.ts` の Alarm 再武装のケースであり claim を通らないので、この裏取りには数えない。）
- **性能アサーションは置かない**（`.thread/38/adr.md` ADR-014 と同じ理由 — miniflare 上の時間計測は CI で不安定で、失敗理由を取り違えさせる）。
- 全体: `pnpm typecheck` / `pnpm lint:fix` / `pnpm format` / `pnpm test`。
- **マニュアルテストは不要。** 利用者から観測できる挙動の変化が無い（返す行・順序・CAS のいずれも不変で、変わるのはプランだけ）。
- 単一ファイルの実行は `pnpm test:integration:cf <パス>`（リポジトリルート）。ステップ2 / ステップ3 の赤・緑の観測はこの形で行う。

## 未解決事項

- **[P-001]** `spec/testcases/async/outboxDelivery.md:14` の「部分述語を**狭める**変更だけは検知できない」が、**本 Issue の変更と無関係に現状すでに不正確である**（`TC-outboxDelivery-006` の射程は再武装4本＝2種の部分索引すべてであり、実測では `*_lease_idx` を狭める変更も `*_runnable_idx` を `status IN ('pending')` の綴りへ狭める変更もこのアサーション自身が検知する）。本 Issue はコード／docs 側の同型3箇所を実測形へ是正するので、**是正後は spec 側の一文だけが古い形で残る。**
  - 経緯: 是正するには `spec/` を編集する必要があるが、Issue #84 は「`spec/` は1文字も動かさない」を要件に持ち、AC-7 がそれを基準化している。**射程の衝突であってレビューで詰められる種類の問題ではない**ため、3周目（上限）までに計画内では解けなかった。判定と理由は adr.md ADR-006 の判定表に記録済みで、**「真だから触らない」ではなく「射程外だから触らない」として残してある**（乖離に真の札を貼らないため）。
  - 引き継ぎ: **実装フェーズで `spec/` を触らないこと**（AC-7 が優先する）。そのうえで、`CLAUDE.md`「乖離は閉じるか issue tracker で追跡する — docs に記録しない」に従い、**追跡先の Issue #87 を起票済みである**（「`spec/testcases/async/outboxDelivery.md:14` の Limit の一文を、コード側と同じ実測形（検知するアサーションの顔ぶれは狭め方の綴りに依存する）へ揃える」。#68 の台帳総数の乖離とは別物）。**この乖離は #87 で追跡され、起票先は adr.md の ADR-006 の判定表と ADR-007 から辿れる。**

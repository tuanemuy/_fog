# ADR — Issue #2: タイムライン: メモ投稿・閲覧・絞り込み・日付ジャンプ

## ADR-001: memo ユースケースの実行場所は「DO の RPC 入口が UoW とドメイン遷移を持ち、application 層は射影と往路のオーケストレーションを持つ」

### Context

`spec/usecases/memo.md` の処理フローは「1. `clock.now()` / `idGenerator.next()` を解決 → 2. `Memo.create(...)` → 3. UnitOfWork 内で `insert` / `insertRevision` / projection → 4. `MemoView` へ射影」と、1 本のユースケース関数の内側にすべてを書いた形で書かれている。一方 `packages/core/src/application/di/types.ts` の `RequestContainer` は **unit of work を持たない** — トランザクションのスコープは Durable Object であり、リクエスト側は「呼び込む」だけである、と JSDoc が明言している。したがって spec の処理フローをそのまま 1 関数で書ける場所は存在せず、次の 2 案のどちらかを選ぶ必要がある。

- **(A) ユースケース関数を DO の中で実行する。** DO 側に application 層のコンテナを組み、RPC 入口は `application/memo/postMemo.ts` を呼ぶだけにする。spec の処理フローと 1 対 1 に見える
- **(B) 既存 identity と同じ二分割にする。** VO の再構築・ドメイン遷移・`UnitOfWorkProvider.run` は DO の RPC 入口が持ち、`application/memo/*.ts` はリクエスト側のオーケストレーションと DTO 射影を持つ

### Decision

**(B) を採る。** 既存の identity がすでにこの形で、`UserDataDurableObject.initializeAccount` が `User.registerWithPassword` と `runUnitOfWork` を持ち、`application/identity/registerWithPassword.ts` は往路のオーケストレーションだけを持つ。読み取り側も `application/identity/getCurrentUser.ts` が `identityGateway.readUserSettings` を呼んで射影するだけになっている。本 Issue は spec-slice であって新規設計の場ではないので、既存の形を割らないことを優先する。

(A) は、リクエスト側とワーカー側で 2 種類の application コンテナを維持することになり、`RequestContainer` の「unit of work を持たない」という不変を、DO 側だけ別の型で破る形になる。spec の処理フローと 1 対 1 に見えることの見返りとしては大きすぎる。

### Consequences

- 良い点: identity と memo で「境界を渡るのはプリミティブだけ」「VO の再構築が入力検証の 2 点目」「エラーは値エンベロープで返る」という規則の適用点が同じ場所に揃う。`packages/core/src/adapters/cloudflare/durableObjectBase.ts` の `envelope` / `runUnitOfWork` / `enterRpc`（fail-closed の migration gate を含む）をそのまま再利用できる
- トレードオフ: `spec/usecases/memo.md` の処理フローが 2 ファイルにまたがるため、spec の 1 ユースケース = 実装の 1 関数、という素朴な対応は成り立たない。`clock.now()` / `idGenerator.next()` の解決点も spec の「ユースケース冒頭」ではなく DO の RPC 入口になる（DO 側は `this.config.clock` / `this.config.idGenerator` を持つ）
- トレードオフ: memo 用のゲートウェイポートと、プリミティブのみの境界型（`application/memo/rpc.ts`）という、spec に名前のないモジュールが 2 つ増える。identity 側に同名の先例（`gateway.ts` / `rpc.ts`）があるので、命名と置き場はそれに合わせる

---

## ADR-002: `DOM-memo-007 memo.created イベント` は spec 側を正とし、実装しない

### Context

Issue #2 本文の実装チェックリストに `DOM-memo-007 memo.created イベント — spec/domains/memo.md#ドメインイベント` の行がある。だが参照先を当たると、次の 4 点が一致して「memo はイベントを持たない」と言っている。

- `spec/domains/memo.md` に `## ドメインイベント` という節が**存在しない**。同ファイル「ドメイン境界に関する前提」は「**検索インデックスについては配送しない。memo ドメインはイベントを定義しない** — consumer が無く、業務上の変更履歴は `memo_revisions` が持つからである」と書く
- `spec/usecases/memo.md` の共通事項が「**memo のユースケースはイベントを1つも発行しない**」と書く
- `spec/async/index.md` の全数表は「**User Data DO のイベント型: 0件**」で、`memo.created` という `event.type` はどこにも現れない（`grep` で 0 件）
- `spec/inventory/domain.md` には **`DOM-memo-007` という行自体が無い**。`DOM-memo-006`（TimelineCursor）の次は `DOM-memo-013`（`MemoRepository.insert`）である

選択肢は 2 つあった。**(A) Issue 本文を正として `memo.created` を新設する**（`spec/async/index.md` の全数表・`spec/domains/memo.md`・`spec/usecases/memo.md` の 3 ファイルに追記し、consumer と冪等性キーの保持先を決める）。**(B) spec を正としてこの行を実装しない。**

### Decision

**(B) を採る（コーディネーター裁定1）。** Issue 起票時のラベル誤りとして確定する。チェックは付けず、完了時に Issue #2 へ理由をコメントする（Issue 本文「完了条件」が定める見送り行の手順）。

(A) は spec の 3 ファイルを同時に変えることになり、それは `spec-revise` の領分であって spec-slice の実装 Issue の持ち分ではない。さらに `spec/async/index.md` の不変条件は「**consumer 欄が空のイベントは存在しない**（consumer も明示的な監査要件も無いイベント型を定義しない）」と書いており、`memo.created` には consumer が居ない — つまり (A) を採るには consumer をどこかに発明する必要があり、要件から出てこない。

同じラベル誤りは `TC-postMemo-003` にもある（Issue 本文は「memo.created イベント」だが、`spec/inventory/test.md` の実体は「projection への反映」で、参照先 `spec/testcases/memo/postMemo.md#L9` の中身も FTS5 projection）。**こちらは行名を捨てて参照先を正とし、実装する**（→ ADR-003）。行名の誤りは 2 件とも同じ起票時の取り違えだが、片方は対応する spec 要素が無く、もう片方は在る、という違いが扱いを分ける。

### Consequences

- 良い点: `spec/async/index.md` が「イベント型の全数はここだけが持つ」という不変を保ったまま残る。`enqueueEvent` の呼び出し元が memo 側に 1 つも増えないので、User Data DO のイベント型 0 件という現状の宣言が実装と食い違わない
- トレードオフ: チェックリストの消化率が 97/97 にならない（96 行 + 見送り 1 行）。完了判定を行数で機械的に見る運用だと未完に見えるので、Issue コメントで理由を明示することが完了条件の一部になる
- 影響: `spec/inventory/` 側にこの誤りの再発源（起票スクリプトの取り違え）が残っている可能性があるが、その調査は本 Issue の持ち分ではない

---

## ADR-003: 検索 projection の基盤（`search_entries` / `search_fts` の DDL と `projection.ts`）を #10 から先取りして本スライスで作る

### Context

`spec/inventory/adapter.md` の `ADP-memo-001`（本 Issue のチェックリスト行）は「`ActiveMemo` を `memos` へ初回挿入し、**同じトランザクションで `search_entries` / `search_fts` のエントリを作る**」を要求する。Issue #2 のコメント（#37 からの引き継ぎ）は、その書き込み点を `packages/core/src/adapters/cloudflare/search/projection.ts` に一本化せよと指示している。

ところが調査の結果、**そのファイルも、指示中で参考実装として挙げられている `search/__tests__/projection.integration.test.ts` も、`search_entries` / `search_fts` の DDL も、リポジトリに存在しない**（`find`・`git ls-tree main` とも 0 件）。`packages/core/src/adapters/cloudflare/schema/userData.ts` の JSDoc は「User Data DO, schema v1 — **seven tables and that is all of them**. The memo tables / FTS5 / `migration_progress` are deliberately absent; they belong to the slice that owns them (#10)」と書く。Issue #10 のチェックリストも `ADP-search-entries-001` / `ADP-search-fts-001` を自分の持ち分として数え、「projection を書く呼び出し側（`ADP-memo-001` など）は #2 / #3 / #5 / #6 / #7 / #9 のチェックリストが持つ」と書いている。#37 は CLOSED だが、この基盤を提供しないまま閉じている。

つまり呼び出し側（#2）と呼び出し先（#10）が相互に相手を前提にしており、どちらも単独では完了できない。選択肢は 2 つ。**(A) 本スライスで projection 基盤ごと作る。 (B) projection 呼び出しを #10 まで持ち越し、`TC-postMemo-003` を見送り行にする。**

### Decision

**(A) を採る（コーディネーター裁定2）。** DDL の物理形は `spec/database/index.md#search_entries` / `#search_fts` の定義を正として**転記**し、新規設計はしない。`projection.ts` は `upsertSearchEntry` / `removeSearchEntry` / `rebuildSearchEntry` の 3 本を公開し、`search_entries` / `search_fts` への唯一の書き込み点とする。先取りした `ADP-search-entries-001` / `ADP-search-fts-001` は完了時に Issue #10 へ申し送る。

(B) を退ける決め手は **FTS5 external-content の壊れ方**である。本体行だけ書いて索引を書かない実装も、`DELETE FROM search_fts WHERE rowid = ?` と書いた実装も、**例外を上げない** — 索引だけが黙って壊れる。後から projection を足すとき、呼び忘れを型もテストも捕まえられない（#37 引き継ぎコメントの「AC-7 の統合テストは projection を呼んだ経路しか守れない」がこれを言っている）。呼び出し側と呼び出し先を同じ変更で入れるほうが、その穴が開いている期間をゼロにできる。

### Consequences

- 良い点: `ADP-memo-001` と `TC-postMemo-003` が仕様どおり完了する。以降のスライス（#3 / #5 / #6 / #7 / #9）は projection の呼び出し先が既に在る状態で着手できる
- 良い点: 索引を書かない期間が存在しないので、「後から reindex する」という余計な移行作業が要らない
- トレードオフ: 本 Issue のスコープが Issue 本文のチェックリストより 2 行広くなる。#10 との二重実装を避けるため、完了時の申し送りコメントが実質的な完了条件になる
- トレードオフ: `removeSearchEntry` / `rebuildSearchEntry` は本スライスに呼び出し元を持たない（削除・復元経路は #7 / #8 / #9 の持ち分）。呼び出し元のないコードを置くことになるが、3 本まとめて置かないと「唯一の書き込み点」という性質が成立しない
- 影響: `search_fts` は trigram 索引で書き込みコストが増幅し、容量見積りは本体の数倍になる（`spec/database/index.md#search_fts`）。10 GB の DO 上限に対する消費が本スライスから始まる

---
## ADR-004: `rebuildSearchEntry` は「既にエントリがある対象だけを作り直す」ものとし、`upsertSearchEntry` と役割で分ける

### Context

steps.md ステップ7 は `projection.ts` に3本（`upsertSearchEntry` / `removeSearchEntry` / `rebuildSearchEntry`）を置けと定めるが、`upsertSearchEntry`（作成・更新・復元）と `rebuildSearchEntry`（本体から作り直す）を素直に読むと**同じ処理**になる。同一実装の別名を2本置くのは「既定でコメントを付けない・重複を作らない」という本リポジトリの方針に反する。

`spec/domains/search.md`「インデックスの維持」の11契機を読むと、更新には2種類あることが分かる。**自分の行を書いた対象**（メモの投稿・編集・復元、ドキュメントの作成・編集・復元）と、**自分の行は変わっていない相手側**（ソフトデリートされたメモを出典とするドキュメント、復元されたメモの出典先）である。後者は必ず「既に索引に載っている対象」であり、載っていない相手はゴミ箱の中かハードデリート済みである。

### Decision

2本を**役割で**分ける。`upsertSearchEntry` は主体側の書き込みで、エントリが無ければ作る。`rebuildSearchEntry` は相手側の作り直しで、**エントリが無ければ何もせず `false` を返す**。`removeSearchEntry` は従来どおり冪等な除去。3本とも `search_entries` / `search_fts` への唯一の書き込み点という性質は保たれる。

### Consequences

- 良い点: 「作らない」ことが実際の防御になる。ゴミ箱内の対象は自分の除去経路で既にエントリを落としているので、隣接する対象の更新が引き金でエントリを復活させると `spec/domains/search.md`「ゴミ箱内はヒットしない」が破れる。`rebuildSearchEntry` が作らないことでそれが構造的に起きない
- 良い点: 3本が同一実装の別名にならず、それぞれ観測可能な差を持つ（`projection.integration.test.ts` が `rebuilt === true` / `created === false` で押さえている）
- トレードオフ: `rebuildSearchEntry` の呼び出し元は本スライスに無い（削除・復元経路は #5 / #7 / #9）。戻り値 `boolean` を無視してよいかは呼び出し側の判断になり、本スライスでは決めない
- 影響: `spec/` には「相手側は作らない」という明文が無い。上の推論（載っていない相手＝ゴミ箱内 or 消滅済み）が根拠であり、#5 / #7 / #9 の実装時に反証が出たらこの分け方を見直す必要がある

---

## ADR-005: タイムラインの日付・時刻表示のタイムゾーンを `Asia/Tokyo` に固定する

### Context

タイムラインは日付見出しでグルーピングする。グルーピングは表示上の概念なのでクライアント島（`TimelineBoard`）が行うが、この島は**サーバーでも一度レンダリングされる**（RSC ペイロードの SSR とハイドレーション）。Cloudflare Workers は UTC で動き、閲覧者はそうではない。「システムのタイムゾーン」を使うと、サーバーとクライアントで**同じメモが別の日付見出しに入る** — 文言の差ではなくリスト構造の差になり、ハイドレーション不整合になる。

選択肢は3つ。**(A) 閲覧者のタイムゾーンを使う**（不整合が起きる）。**(B) マウント後にだけ日付部分を描画する**（SSR の価値を捨てる）。**(C) 表示タイムゾーンを固定する。**

### Decision

**(C) を採る。** `apps/web/app/components/timeline/format.ts` に `DISPLAY_TIME_ZONE = "Asia/Tokyo"` を1箇所だけ置き、日付キー・日付見出し・時刻ラベル・日付ジャンプの日境界すべてがそれを通る。UI 文言が全面的に日本語である本プロダクトでは、閲覧者の「今日」とこの「今日」は一致する。

`spec/` にタイムゾーンの規定は無い（`grep` で 0 件）。決めていないのではなく決める場所が無かったため、実装側の判断として記録する。

### Consequences

- 良い点: サーバーとクライアントが同じ文字列・同じグルーピングを出すので、ハイドレーション不整合が構造的に起きない。「今日 / 昨日」の判定も `now` を引数で受けるので同じ理由で安定する（`nowMs` はサーバーが一度だけ読む）
- トレードオフ: 日本国外の閲覧者には日付の切れ目が現地時刻とずれる。多タイムゾーン対応が要件になった時点で、ユーザー設定として `user_settings` に持たせ、サーバー側で解決して島へ渡す形へ移す必要がある（そのときも「サーバーが決めてクライアントは受け取るだけ」という形は変えない）
- 影響: `endOfDay` が `+09:00` を literal で持つ。日本は年間を通じて夏時間を持たないので固定オフセットで正しいが、別のゾーンへ移すときはここも書き換え対象になる

---

## ADR-006: 日付ジャンプのアンカーは「アンカー直前24時間の最新メモ、無ければ前後最近接」の二段規則とし、UI は選択日の終端を送る

### Context

`spec/domains/memo.md` の `findTimelineAround` は `anchor.kind: "date"` を「指定日の先頭位置（その日にメモがなければ**前後で最も近い**メモの位置）」と定める。「指定日」を日単位で解釈するにはタイムゾーンが要り、それはアダプター（Durable Object の中）が持つべきものではない — ドメインポートは `date: Date` という**瞬間**しか受け取らない。

### Decision

リポジトリは日境界を計算しない。`date` を瞬間として扱い、UI は選択された日の**終端**（その日の 23:59:59.999、表示タイムゾーン基準）を送る。そのうえで `resolveAnchor`（`packages/core/src/adapters/cloudflare/stores/memoRepository.ts`）は**二段規則**を採る。

1. **アンカー時刻の直前24時間内**（`at - posted_at < DAY_MS`）に active メモがあれば、その中の**最新**の1件をアンカーにする。UI が日の終端を送っている以上、この24時間はその日そのものであり、降順タイムラインでの最新は**その日のグループの先頭**である。
2. その窓が空のときだけ、**前後で最も近い**メモに落ちる（等距離なら新しい側）。

`endOfDay` を送る側の意図と、規則1の窓幅は同じ「1日」を指すが、両者を結び付ける型もテストも無い（`endOfDay` の JSDoc と `resolveAnchor` のコメントに書いてあるだけ）。

**経緯**: 当初は規則2だけ、つまり「その瞬間に最も近いメモ」1本で決めていた。だが「最も近い」は日をまたぐ — 選択日の最古のメモより、翌日の未明のメモのほうがアンカー時刻に近いことがあり、そのとき着地点が選択日ではなく翌日のグループになる。R1 のレビューでこれが指摘され、日を規則、最近接をそのフォールバックへ格下げする二段構えに変えた。**タイムゾーンをリポジトリが持たない点は変わっていない** — 24時間は `Date` の差分であって暦の日ではなく、それが暦の日と一致するのは呼び出し側が終端を送っているからである。

### Consequences

- 良い点: リポジトリがタイムゾーンを知らずに済み、「指定日にメモが無い」「全メモより過去 / 未来」の3ケースが同じ1つの規則から出る（TC-jumpToDate-003 / 004 / 005 が同じ実装で通る）
- 良い点: 選択日にメモがあるかぎり、着地点は必ずその日の先頭になる。「近いほう」が翌日を選ぶことはもう無い
- 良い点: 表示タイムゾーンの決定（ADR-005）とアンカー規則が1箇所で噛み合う。`endOfDay` を差し替えれば着地位置の意味だけが変わり、リポジトリは無変更
- トレードオフ: 「指定日の先頭位置」という spec の言い回しと実装の言い回しが一対一に対応しない。spec は日単位、実装は「終端からの24時間」で、両者を繋ぐのが `endOfDay` である。この対応は `format.ts` の JSDoc に書いてあるが、型もテストも「UI が終端を送っている」ことは強制しない
- 影響: アンカー＝ページ上端ではない。`findTimelineAround` は予算の半分をアンカーより新しい側に使うので、返るページの上端は選択日より半ページ分新しい。**選択日に着地させるのは表示側の仕事**で、`format.ts` の `dayJumpAnchor` と `TimelineBoard` の `scrollIntoView` がそれを担う — ページ内に選択日の見出しがあればその見出しへ、無ければ「最近接・等距離は新しい側」というリポジトリと同じ規則で選んだメモへスクロールする。同じ「最も近い」を両側が別々に実装しているので、片方だけを変えると着地点が食い違う

---

## ADR-007: 絞り込み・日付ジャンプ・位置指定は URL に載せ、モックのヘッダートグルは常設バーとして実装する

### Context

`spec/design/pages/timeline.html` は、絞り込みバーと日付指定をヘッダーのアイコンボタンで開閉する。だがヘッダーは `AppShell`（`_app.tsx` の `component`）が持つ全画面共通のものであり、画面固有のボタンを差し込むスロット機構は無い。スロットを足すのは本スライスの範囲を超える。

同時に、絞り込み・日付ジャンプ・位置指定は「ページが何を表示しているか」そのものであり、リロードと戻るボタンが再現できる必要がある。

### Decision

3つの状態（`keyword` / `date` / `memoId`）を**URL の検索パラメータ**に載せ、`validateSearch` を transport 境界の検証点にする。ローダーは3つのうちどれが在るかで `showMemoInTimeline` / `jumpToDate` / `getTimeline` を出し分ける（この順で排他）。追加読み込み・楽観投稿はクライアント島の状態のままとする。

モックのヘッダートグルは、シート冒頭の**常設バー2本**（絞り込み・日付指定）として実装する。

### Consequences

- 良い点: 絞り込み結果や日付ジャンプ位置が共有・再訪でき、`serverData` を外部入力に晒さないという規約（`validateSearch` が先に立つ）がそのまま成立する
- 良い点: 位置指定遷移（`?memoId=`）が他画面からのリンク1本で済む
- トレードオフ: 開閉トグルが無いぶん、モックより常時 2 行ぶん縦を消費する。ヘッダーへスロットを設ける改修が入った時点で、この2本をヘッダーのトグル配下へ移すのが本来の姿
- トレードオフ: `memoId` 指定時は `keyword` を無視する。「絞り込み中に指定メモへ飛ばされて、絞り込みのせいで表示されない」が唯一起こしてはならない結果だと判断した。spec に明文は無い

---

## ADR-008: メモ1件の操作メニュー（編集・履歴・削除）と出典導線は本スライスでは描画しない

### Context

`spec/design/pages/timeline.html` のエントリには操作メニュー（…）があり、`spec/pages/index.md#P-04` は編集・履歴・削除と出典導線（→ ドキュメントX）を機能として挙げる。だが plan.md「含まれないもの」により、編集・履歴は #3、削除・ゴミ箱は #7 / #8 / #9、出典導線は #5 の持ち分である。

### Decision

**描画しない。** 操作メニューのボタン自体を置かず、`sourceDocuments` の描画も行わない（`TimelineItemView.sourceDocuments` は射影としては存在し、常に空配列である）。

### Consequences

- 良い点: 押しても何も起きないボタンが画面に出ない。空のメニューを開かせるより、まだ無いことが分かるほうがよい
- トレードオフ: 本スライス完了時点の画面はモックより機能が少ない。#3 / #5 / #7 が入るまで、`MemoEntry` の `entry-head` は時刻ラベルだけを持つ
- 影響: `MemoEntry` の JSDoc にこの判断を書いてあるので、後続スライスがメニューを足す場所は明示されている

---

## ADR-009: 投稿欄は送信ボタンを右に置き、音声入力を実装しない

### Context

`spec/design/pages/timeline.html` の `.composer` は、入力欄の**左**に「メモを追加」（＋アイコン）、**右**に「音声で入力」（マイクアイコン）の2ボタンを持つ。実装（`apps/web/app/components/timeline/TimelineBoard/index.tsx` の固定コンポーザー）は、同じ ＋ アイコンのボタンを**右**へ移して `type="submit"` に転用し、マイクボタンを置いていない。

モックは「メモを追加」が何をするボタンなのかを決めていない（`onclick` も遷移も無い）。`spec/pages/index.md#P-04` の機能一覧に音声入力は無く、`spec/scenario/timeline.md` にも登場しない。つまりモックだけが持っている要素である。

ADR-007（常設バー化）と ADR-008（操作メニュー・出典導線の非描画）はどちらもこの箇所を覆っていない。記録が無いまま残すと、後から「モック通りに直す」修正が入りうる。

### Decision

**UI は現状のままとし、乖離を記録だけする。**

- **送信ボタンは右**。1つのフォームに送信の起点は1つで、それは入力の終点、つまり日本語の読み順で入力欄の**後ろ**に来るべきものである。左の ＋ を submit にすると、押す前に読む場所と押す場所が逆になる。
- **音声入力は実装しない**。仕様上の裏付けが `spec/` のどこにも無く、Web Speech API はブラウザ間で挙動が揃わないので、`spec/pages/index.md#P-04` に項目が立つまでは範囲外とする。
- **アイコンは ＋ のまま**にする（紙飛行機などに替えない）。モックの視覚言語をこれ以上動かさないほうが、後でモック側を実装に合わせるときの差分が小さい。

### Consequences

- 良い点: 送信の位置がフォームの意味と一致し、押せない状態（`draft` が空）・送信中（`Spinner`）が同じ1つのボタンの上で表現できる
- トレードオフ: モックとの見た目の差が2点（左右の入れ替え・マイクの不在）残る。デザインを更新するなら、モック側を実装に合わせるのが本来の方向
- 影響: 音声入力を入れる場合は、`spec/pages/index.md#P-04` の機能一覧に項目を足すところから始まる。投稿欄そのものの構造は変わらない（`<form>` に3つ目の子を足すだけ）

---

## ADR-010: URL の3状態は zod の `.transform` ではなく派生関数 `toTimelineView` で直和へ畳む

### Context

タイムラインの URL は `keyword` / `date` / `memoId` の3つを持ち、この3つは**排他**である（`memoId` > `date` > 素のタイムライン、という優先順で、位置指定はキーワードを一切持たない — ADR-007）。読む側にとって自然な型は直和（`{ mode: "head" | "date" | "memo" }`）で、`validateSearch` に渡す zod スキーマへ `.transform` を足せばその直和を直接得られる。

だがこのスキーマは検証だけの道具ではない。TanStack Router は `validateSearch` の**出力型**から `navigate({ search })` の入力型を導く。`.transform` を足すと、書き手が渡さねばならない形（直和）と URL に載る形（フラットな3フィールド）が食い違い、`goTo({ date })` のような呼び出しが型として書けなくなる。

### Decision

**スキーマは3フィールドのフラットなまま**（`.optional().catch(undefined)`）にし、排他性は**派生関数**として `apps/web/app/components/timeline/schema.ts` に置く。

- `toTimelineView(search): TimelineView` — 直和への畳み込み。優先順の唯一の宣言箇所
- `timelineViewKey(view)` — 「同じ母集団か」の同一性。クライアント側のページ継続はこの文字列の一致で判断する
- `viewKeyword(view)` / `viewDate(view)` — 直和からの射影

`filterKeyword` で空白のみのキーワードを `null` に潰すのもここで行う（リポジトリ側も同じ潰し方をするので、空白の検索が成立することは無い）。

### Consequences

- 良い点: ルーターの `navigate({ search })` が URL の形そのままで型付けされ、`goTo({})`（＝全解除）も `goTo({ date, keyword })` も素直に書ける
- 良い点: 排他の規則が1関数に閉じる。ローダーの出し分け（`showMemoInTimeline` / `jumpToDate` / `getTimeline`）と島の描画が同じ `TimelineView` を見るので、二重に順序を書かずに済む
- トレードオフ: 「フラットな検証結果」と「直和のビュー」の2つの型が並ぶ。派生を通さずに `search.keyword` を直接読めば排他性を破れるが、それを禁じる型は無い
- 影響: 4つ目の状態が増えたら、増やす場所は zod スキーマ・`TimelineView`・`toTimelineView`・`timelineViewKey` の4箇所。特に `timelineViewKey` を忘れると、別の母集団が同じキーになってページが混ざる（ADR-011）

---

## ADR-011: リストは `ListState` へ一本化し、同一ビューキーの再読は新 seed と既読ページをマージする

### Context

`TimelineBoard` は、サーバーから来る seed（1ページ）と、クライアントで読み足したページを合わせた1本のリストを描く。ここには4つの値がある — 表示中の items、より古い側のカーソル、より新しい側のカーソル、そして「どの母集団の話か」。この4つがずれると、カーソルが既に画面にあるメモを読み直すか、逆に飛び越す。

さらに、投稿のたびに `router.invalidate()` が走って seed が**同じビューのまま**新しくなる。単純に「キーが同じなら現状を保持」だと、新しく書いたメモが出ない。単純に「新しい seed で置き換え」だと、10ページ読んだリストが1ページに戻る。そして**両方の中間にも罠がある**: seed は常に同じ枚数（`pageSize`）で返るので、メモが1件増えれば seed の末尾から1件押し出される。「キーが同じなら古いリストを保つ」でも「新しい seed を先頭に足す」でも、その押し出された1件が欠落する。

### Decision

4つを1つの状態 `ListState`（`key` / `seed` / `items` / `olderCursor` / `newerCursor`）に**まとめて**持ち、更新は `rebaseList` 1箇所に閉じる。

- **キーが違う**（あるいは seed が空）→ 新しい seed でまるごと差し替え。母集団が変わればクライアントのページは起点を失っている
- **キーが同じ** → `mergeTimelineItems(seed.items, current.items)` で**マージし、id で重複排除**したうえで、タイムライン順（`postedAt` 降順、同着は id 降順 — カーソルが歩く順と同じ）へ並べ直す
- カーソルは**それが継ぐ items と一緒に動く**。マージ結果の末尾が seed の末尾と同じなら seed の `olderCursor`、違うなら現状のものを保つ。先頭と `newerCursor` も同様

再ベースは `useEffect` ではなく**レンダー中の条件付き `setState`**（`if (list.seed !== seed || list.key !== viewKey)`）で行う。エフェクトに置くと、古いリストが1フレーム描かれてから差し替わる。

### Consequences

- 良い点: 投稿後に「書いたメモが増えるだけ」になる。読んだページも、押し出された1件も消えない
- 良い点: カーソルと items が定義上ずれない。`appendPage` も同じ `ListState` を返すので、読み足しと再ベースが同じ不変条件の下にある
- トレードオフ: マージのたびに全件ソートする。1ページ数十件・数ページの規模では問題にならないが、無制限にスクロールし続けた先ではコストが線形以上に効く
- 影響: 同一性の判定は `timelineViewKey` ただ1つに依存する。キーの作り方を変えると、マージしてよい/いけないの境界がそのまま変わる

---

## ADR-012: 楽観挿入は head ビューのときだけ行い、絞り込み・ジャンプ中の投稿は成功後に最新位置へ戻す

### Context

投稿は `useOptimistic` でリスト先頭へ即座に挿す。だが「先頭」が正しい位置なのは、いま見ているリストが**素のタイムラインの先頭**のときだけである。キーワードで絞り込み中なら、新しいメモがその条件に一致するとは限らない。日付ジャンプ中・位置指定中なら、リストの先頭はそもそも「いま」ではない。そこへ挿すと、あり得ない場所にメモが現れ、次の読み込みで消える。

### Decision

- 楽観挿入は `atHead`（`view.mode === "head"` かつ `keyword === null`）のときだけ行う
- それ以外のビューから投稿されたときは、成功後に `navigate({ to: "/", search: {} })` で**素のタイムラインへ戻してから** `router.invalidate()` する。投稿は「いまのタイムラインに書き足す」行為なので、書いた結果が見える場所へ連れて行くのが期待に合う
- 失敗時は入力内容を `setDraft(body)` で戻す。再送は同じメモだから

### Consequences

- 良い点: 楽観 UI が嘘をつかない。「挿さる位置が正しいと言い切れるとき」と「挿す条件」が同じ式になっている
- トレードオフ: 絞り込み中の投稿は往復ぶんの待ちになる（`isPosting` のスピナーだけが手応え）。加えて、絞り込みが**意図せず解除される**ように見える。ここは「書いたものが見えない」ほうが悪いと判断した
- 影響: 楽観行は `pending:` プレフィックスの id を持ち、`MemoEntry` が `pending` として淡く描く。この id は永続化されず、`router.invalidate()` 後の実 id に置き換わる

---

## ADR-013: 遷移中フィードバックは `useTransition` で持ち、`useRouterState({ isLoading })` は採らない

### Context

絞り込み・日付ジャンプはナビゲーションで、往復のあいだ画面には何も起きない。この route は `pendingComponent: () => null` を持ち（ADR-007 の URL 化と streaming の組み合わせ）、フラグメントの `<Suspense>` は既にマウント済みなので、新しいリストは古いリストの背後でサスペンドする — つまり**放っておくと無反応に見える**。

素直な手は `useRouterState({ select: (s) => s.isLoading })` を読むことだが、これはルーターの読み込み全般で立つ。**投稿後の `router.invalidate()` でも立つ**ので、楽観挿入が効いて既に新しいメモが見えている状態で「タイムラインを読み込み中」が点灯する。

### Decision

`useTransition` を使い、`goTo`（＝ナビゲーションを起こす唯一の関数）の中で `startViewChange(async () => { await navigate(...) })` として囲う。点灯するのは**この島がビューを変えたときだけ**で、`invalidate()` は含まれない。`changingView` はスピナー行、`aria-busy`、リストの `opacity-50` の3つを駆動する。

### Consequences

- 良い点: フィードバックの意味が「ビューが変わりつつある」に限定される。投稿は投稿で `isPosting` を持っており、2つの待ちが混ざらない
- トレードオフ: ルーターが自分で起こす遷移（ブラウザの戻る / 進む、外部リンク）はこのトランジションを通らないので、そのときは無反応のままになる。`goTo` を経由しない遷移を足すなら、そこも囲う必要がある
- 影響: 「ナビゲーションはすべて `goTo` を通る」が前提。型もテストもこれを強制しないので、`navigate` を直接呼ぶコードが増えたら破れる

# ADR — Issue #4: トピック管理（作成・一覧・詳細・編集・完了）

## ADR-001: `DOM-knowledge-015`〜`018`（topic.* イベント）は spec 側を正とし、実装しない

### Context

Issue #4 本文の実装チェックリストが 4 行にわたって topic のドメインイベントを要求している:

- `DOM-knowledge-015 topic.created イベント — spec/domains/knowledge.md#ドメインイベント`
- `DOM-knowledge-016 topic.updated イベント — 同上`
- `DOM-knowledge-017 topic.archived イベント — 同上`
- `DOM-knowledge-018 topic.unarchived イベント — 同上`

しかし転記元の spec を当たると、参照先を含めて実体が無く、4 点が一致して逆のことを言っている:

1. `spec/inventory/domain.md`（台帳の正本）に **`DOM-knowledge-015`〜`018` の行自体が存在しない** — knowledge の ID は `DOM-knowledge-014`（SourceLink エンティティ）の次が `DOM-knowledge-028`（TopicTrashService）へ飛んでおり、015〜027 は欠番である
2. `spec/domains/knowledge.md` に **「ドメインイベント」という見出しが無い**（チェックリストが指すアンカーが解決しない）。同ファイル冒頭は「**検索インデックスについては配送しない。knowledge ドメインはイベントを定義しない** — consumer が無く、業務上の変更履歴は `document_revisions` が持つからである」と明記する
3. `spec/usecases/knowledge.md`「共通事項」が「**knowledge のユースケースはイベントを1つも発行しない** — イベントを発行するユースケースの全数は `async/index.md` が持つ」と明記する
4. `spec/async/index.md`（3類型の全数表の正本）の最終行が「**User Data DO のイベント型: 0件。定義されたイベント型が1つも無い**」と宣言する

これは Issue #2（`DOM-memo-007 memo.created`）・Issue #3（`DOM-memo-008 memo.edited`）で現れたものと**同型**であり、いずれもユーザー裁定により「実装しない」で確定している（`.thread/2/adr.md` ADR-002、`.thread/3/adr.md` ADR-001）。#3 の ADR-001 は末尾で「**欠番帯の他の行にも同じ問題が眠っている可能性が高く、本 ADR はその一般解を与えない**」と書いており、本件がその予告どおりの再発である。

選択肢は #3 のときと同じ 3 つ:

- (a) チェックリスト行を正として `topic.created` 等 4 種を実装し、`spec/async/index.md` の全数表にも 4 行足す
- (b) spec 側を正として実装せず、理由を Issue へコメントする
- (c) 矛盾として報告し、裁定を仰ぐ

### Decision

**(b) — spec 側を正とし、4 行を実装しない。** (c) で裁定を仰ぎ、2026-08-29 にユーザーが (b) を選択して確定した。`plan.md` の AC-1 の分母は 97 行（101 − 4）である。

理由は #3 の ADR-001 とそのまま重なる:

- CLAUDE.md「非同期実行契約」の 3 ルールは**誰が完了を持つか**で機構を決めるが、トピックの作成・更新・アーカイブ切替が生む業務書き込み以外の効果を数えると、rule 2（Outbox）に落ちるものが 1 つも無い。**トピックは検索インデックスのエントリすら持たない**（`spec/domains/knowledge.md#Topic` の「インデックスへの影響」欄が 5 つの振る舞いすべてで「なし」）ので、rule 1（同一 `transactionSync`）に落ちる効果すら無い
- `spec/async/index.md` の「**consumer 欄が空のイベントは存在しない**」は上の帰結を不変条件として書いたものであり、(a) を採るには要件から出てこない consumer を 4 つ発明する必要がある
- (a) には単独の追記で済まないコストがある。`spec/async/index.md` は「**User Data DO のイベントを足すときは、routing key の扱い（`userId` を Queue に載せるか、別の不透明キーへ写すか）を同時に決める**」と先回りして書いている。`userId` は Queue への搭載を禁じられた項目なので、不透明キーへの写像と解決経路を先に設計することになる。加えて outbox 行は DO の 10 GB キャップを食い、**quarantined になった行は永久に pruned されない**

手順は #3 と同じ: **チェックを付けず、完了時に Issue #4 へ理由をコメントする**（Issue 本文「完了条件」が定める見送り行の手順）。

### Consequences

- 良い点: `spec/async/index.md` の全数表が全数であり続ける。イベント型を足さないので routing key の PII 判断を本スライスに持ち込まない
- 良い点: `.thread/2/adr.md` ADR-002 / `.thread/3/adr.md` ADR-001 と裁定が一致し、欠番帯に対する扱いが 3 スライスで揃う
- トレードオフ: 将来トピックの変更を外部へ配送する要件が出たら、そのときに `spec/async/index.md`・`spec/domains/knowledge.md`・`spec/usecases/knowledge.md` の 3 ファイルを spec-revise で同時に直すことになる
- トレードオフ: **同じ問題が knowledge の欠番帯（015〜027）に残っており、#5 以降のドキュメント側スライスでも再発しうる。** 3 度目の同型裁定になるので、本 ADR の確定時に「起票時ラベル誤りの一般則」を `spec/` か Issue テンプレート側へ昇格させるかを併せて検討する余地がある（昇格の要否は issue-implement の片付けフェーズの昇格ゲートで判定する）

---

## ADR-002: Issue 本文「対象シナリオ」の ID ラベル不一致は、`spec/scenario/document.md` を正として読む

### Context

Issue #4 本文の「対象シナリオ」は次の 3 行である:

- `spec/scenario/document.md#トピックを作成・編集する（S-DT-01）`
- `spec/scenario/document.md#完了にする / 解除（S-DT-02）`
- `spec/scenario/document.md#一覧・詳細（S-DT-03）`

一方 `spec/scenario/document.md` の実体は S-DT-01「トピックを作成する」/ S-DT-02「トピック一覧・詳細を閲覧する」/ S-DT-03「トピックを編集・完了にする」であり、**ID と見出しの対応が入れ替わっている**。`spec/usecases/knowledge.md` の「ユースケース一覧と公開面」（createTopic → S-DT-01、listTopics / getTopic → S-DT-02、updateTopic → S-DT-03）も scenario ファイル側と一致しているので、誤っているのは Issue 本文である。

### Decision

**`spec/scenario/document.md` の ID を正として読む。ADR-001 と違い裁定を要さない。**

覆う集合が同一（作成 / 一覧・詳細 / 編集・完了切替 の 3 本）で、**実装範囲が 1 行も変わらない**ためである。ADR-001 が裁定を要するのは「対応する spec 要素が存在しない」からであって、「ラベルがずれている」からではない — 本件は参照先に実体があり、ずれているのは ID と見出しの組み合わせだけである。同じ切り分けは `.thread/3/adr.md` ADR-002（`TC-editMemo-002` の行名を捨てて参照先を正とした）で既に行われている。

`plan.md` の AC-2 / AC-3 / AC-4 は正しい ID（S-DT-01 / S-DT-02 / S-DT-03）で書いてある。

### Consequences

- 良い点: 受け入れ基準とシナリオ本文が 1:1 で照合できる。動作検証（Phase 4）で ID を辿ったときに迷子にならない
- トレードオフ: Issue 本文とは表記が食い違ったままになる。完了コメントで触れておくと、次のスライスの起票時に同じずれが繰り返されにくい

---

## ADR-003: `updateTopic` の冪等指定で `version` を進めるために `Topic.touch` を足す

### Context

`spec/testcases/knowledge/updateTopic.md` の TC-007 / 008 は「現状態と同じ指定のため何もしない（冪等）。状態は変わらず、**`save` により `version` のみ規約どおり進む**」と要求する。一方 `spec/domains/knowledge.md#Topic` の振る舞い表は `create` / `rename` / `changeDescription` / `archive` / `unarchive` / `softDelete` / `restore` の 7 つで、**内容を変えずに `version` だけ進める関数を持たない**。

`archived: false` を `active` なトピックに指定した場合、遷移は 1 つも走らないので、素直に書くとエンティティの `version` は据え置きのままアダプターの `save` に渡り、条件付き `UPDATE` は `version = expectedVersion` を書き戻す。すると TC-007 / 008 が赤くなるうえ、**同じ `expectedVersion` を持つ並行書き込みが後からでも成功できてしまい**、OCC の直列性が 1 ケースだけ抜ける。

選択肢:

- (a) アダプターの `save` が `expectedVersion + 1` を書く。しかし rename + archive のように 1 回の `updateTopic` で 2 遷移走る場合、エンティティは `+2` なのに行は `+1` になり、返り値の `version` と DB が食い違う
- (b) DO のメソッドの中で `{ ...topic, version: Version.next(topic.version) }` を組み立てる。「次の version が何か」というエンティティの決定をアダプターに漏らす
- (c) ドメインに `touch: <T extends LiveTopic>(topic: T, now: Date) => T` を足す

### Decision

**(c) — `Topic.touch` をドメインに足す。**

- 「次の version が何か」は集約の決定であり、(a) / (b) はそれをリポジトリ / アダプターへ移してしまう。2 遷移のケースで (a) が破綻するのはその帰結である
- **`spec` 側に既に 2 人目の呼び出し元がいる**: `spec/usecases/knowledge.md#createDocument` の手順 6 が「作成先トピックを **touch する**（内容不変のまま `version` をインクリメントする `TopicRepository.save`）」と書いており、#5 以降のドキュメント作成スライスが同じ関数を要る。振る舞い表に無いのは表の側の漏れと読むのが自然である
- `<T extends LiveTopic>` で status を保存するのは `rename` / `changeDescription` と同じ形にした（archived なトピックの touch が archived のままである必要がある）

`updateTopic` は「遷移が 1 つも適用されなかったときだけ touch する」形にした。rename が走ったときにさらに touch すると `version` が 2 つ進み、TC-001（`version: 1`）が赤くなる。

### Consequences

- 良い点: TC-007 / 008 が満たされ、冪等指定でも OCC の直列性が保たれる（読んだトークンは使い切られる）
- 良い点: #5 の `createDocument` が要求する touch がそのまま使える
- トレードオフ: `spec/domains/knowledge.md#Topic` の振る舞い表に `touch` の行が無いままになる。spec-sync で表へ 1 行足すのが片付けとして残る
- トレードオフ: 「何も変えない更新でも `updatedAt` が進む」ことになる。ドキュメント一覧の並びは `documents.updated_at` を見るのでトピック側の影響は無いが、将来トピックを更新時刻順に並べるなら意味を持つ

---

## ADR-004: トピック画面の読み取り合成を DO のメソッドから純関数へ切り出す

### Context

`TC-listTopics-008` / `TC-getTopic-008` は「配下ドキュメントは 1 クエリで一括取得される（N+1 にならない）」を要求し、plan.md のテスト方針は「**呼び出し回数（または SQL 発行回数）で固定する** — 件数を増やしても増えないことが検出点」と指定している。

既存の分担では、ドメイン遷移と読み取り合成は Durable Object のメソッドの中（`postMemo` / `editMemo` と同じ形）に書く。しかしそこに書くと、`listActiveByTopics` を `listActiveByTopic` のループへ戻す変異を**どのテストも検出できない**: 返り値は 1 行も変わらないので、結果に対するアサーションは全て緑のまま残る。DO のメソッドはスタブ越しにしか呼べず、`ctx` に渡るリポジトリを差し替える継ぎ目も、`storage.sql.exec` を数える継ぎ目も production コードには無い。

### Decision

**読み取りの合成を `packages/core/src/adapters/cloudflare/knowledgeReads.ts` の純関数（`readTopicList` / `readTopicDetail`）へ切り出し、DO のメソッドはそれを `runUnitOfWork` の中で呼ぶだけにする。**

- 引数は `KnowledgeReadContext = Pick<UserDataUnitOfWorkContext, "topicRepository" | "documentRepository" | "memoRepository">` で、UoW コンテキストの部分型である。**トランザクションの外から呼べる新しい経路を作らない**（コンテキストは `run` の中でしか手に入らない）
- 置き場は `adapters/cloudflare/` のまま。合成はトランザクションの中で同期に走る必要があり、`spec/usecases/knowledge.md` の処理フローが DO 側の持ち分になっているという既存の分担を動かさない
- 検出点は 2 層になった: 合成側は `__tests__/knowledgeReads.test.ts` が偽コンテキストへの**呼び出し回数**を数え、ストア側は `stores/__tests__/documentRepository.integration.test.ts` が `SqlStorage.exec` の**発行回数**を数える

### Consequences

- 良い点: 「一括取得をループに戻す」変異が両層で赤くなることを実測で確認した（変異スポットチェック）
- 良い点: 合成のテストが Durable Object を要らず node pool で走るので速い
- トレードオフ: DO のメソッドと合成が 2 ファイルに分かれる。memo 側（`postMemo` / `editMemo`）はメソッドの中に書いたままなので、同じドメインの中で 2 つの形が並ぶ。memo 側は N+1 の性質を持たないので今は揃える理由が無いが、揃えるならこちらへ寄せる

---

## ADR-005: `TopicName` / `TopicDescription` は trim 後の値を保存する

### Context

`spec/domains/knowledge.md` は両者のバリデーションを「trim 後非空」「100 / 500 文字以内」とだけ書き、**保存する値が trim 後か原文かを述べていない**。同じリポジトリの `MemoBody` は「trim は非空判定にだけ使い、保存するのは原文そのまま」と明示的に逆の規約を採っている（メモは非構造テキストで、前後の空白も本文の一部だという理由）。

`TC-createTopic-003`（`"  読書メモ  "` で作成 → 正常に作成される）は、どちらの解釈でも通る。

### Decision

**trim 後の値を保存し、長さの上限も trim 後の値で測る。**

- トピック名は画面が**並べ替えと一覧の見出しに使うラベル**であり、前後の空白しか違わない 2 件は重複に見えて別の位置にソートされる。`listByUser` が `ORDER BY status, name, id` で並べる以上、この差は見える
- 説明文も同じ理由（一覧の 2 行目に出る）で揃えた。ただし**改行は残す** — 説明文は折り返してよく、名前だけが改行を拒否する
- 上限を trim 後で測るのは、前後の空白で 100 文字の名前が弾かれないようにするため

### Consequences

- 良い点: 一覧の見え方と並びが入力の前後空白に左右されない
- トレードオフ: `MemoBody` と規約が逆になる。両方の値オブジェクトの JSDoc に理由を書いて、片方だけ読んだときに取り違えないようにした
- トレードオフ: spec は依然どちらとも読めるので、spec-sync でどちらかに確定させる余地が残る

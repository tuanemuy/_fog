# ADR — Issue #5: ドキュメント作成・閲覧・出典リンク

## ADR-001: DOM-knowledge-022「document.created イベント」を実装しない

### Context

Issue #5 の実装チェックリストに `DOM-knowledge-022 document.created イベント — spec/domains/knowledge.md#ドメインイベント` の 1 行がある。しかし転記元の spec は、この行と 4 箇所で矛盾する。

- `spec/domains/knowledge.md` 冒頭: 「検索インデックスについては配送しない。**knowledge ドメインはイベントを定義しない** — consumer が無く、業務上の変更履歴は `document_revisions` が持つからである」。同ファイルに「ドメインイベント」という節自体が存在しない
- `spec/inventory/domain.md`: knowledge の台帳 ID は `DOM-knowledge-014` の次が `DOM-knowledge-028` で、015〜027 の行が存在しない
- `spec/async/index.md`: 3 類型の全数表に「User Data DO のイベント型: 0 件」の行があり、「すべての `event.type` と `jobs.kind` が、この表にちょうど 1 回だけ現れる」と宣言している
- `spec/usecases/knowledge.md` 共通事項: 「**knowledge のユースケースはイベントを 1 つも発行しない**」

原因は #37（D1 + Outbox → SQLite-backed Durable Objects + Alarm）にある。検索索引の維持義務が非同期 Outbox consumer から「本体行を書くコード自身」へ移り、knowledge のドメインイベントは消滅した。Issue 起票時の台帳が、その改訂前の ID を拾ったものと考えられる。

選択肢は 3 つあった。(a) チェックリストどおり `document.created` イベントを実装する、(b) 実装せず理由を残す、(c) spec 側を改訂してイベントを復活させる。

### Decision

**(b) 実装せず、理由を Issue コメントに残す。**

(a) は spec の 4 箇所に反する。とくに `spec/async/index.md` の全数表は「`event.type` を足すときに直すのは本ファイルの表 1 つだけ」という単一正本の規約を持つので、そこに無い `event.type` をコードに足すと、規約が守るはずだった「全数がどこで数えられているか」が壊れる。consumer も存在しないため、実装しても配送先の無いイベント行が `outbox_events` に溜まるだけで、ストレージ上限（10 GB）に対する純粋な負債になる。

(c) は本 Issue のスコープ外である。ファストパスの縦スライス Issue は spec からの転記であり、spec の持ち分を変える判断はここで下さない。

Issue の完了条件が「見送る行はチェックせず、理由をこの Issue のコメントに残す」という手順を用意しているので、それに従う。

### Consequences

- 良い点: spec の単一正本規約（`spec/async/index.md` が 3 類型の全数を持つ）が保たれる。存在しない consumer 向けのイベント行を書かずに済む
- トレードオフ: チェックリスト 99 行のうち 1 行が未チェックのまま残る。後続の implement-audit / spec-sync が「未実装」と再検出しうるため、Issue コメントを根拠として辿れる形にしておく必要がある
- 追随: 台帳（`spec/inventory/`）は既に正しい（015〜027 は削除済み）ので、spec 側の追加作業は無い

---
## ADR-002: トピック touch の OCC 衝突は createDocument 側では起こらない

### Context

spec/usecases/knowledge.md#createDocument の手順 6 は「同一 UoW 内で作成先トピックを OCC トークン付きで読み、touch（`TopicRepository.save`）してからドキュメントを insert する」と定める。TC-createDocument-021 / 022 は、その touch が「並行する `trashTopic` / `updateTopic` が先に save 済み」のときに 0 行更新となり `ConflictError("OPTIMISTIC_LOCK_FAILURE")` になることを期待している。

しかし本リポジトリの実装では、トピックの読みと touch は Durable Object の**同一 `transactionSync` の中**にある（UoW コールバックは完全同期で、読みと書きの間に何かが割り込む余地が無い）。したがって touch の `expectedVersion` は必ず直前の読みが返した値と一致し、**createDocument 側で OCC が失敗する経路は存在しない**。

TC の記述は、読みと書きがトランザクションをまたぐ設計（D1 時代の想定）を前提にしたものと考えられる。

### Decision

**touch は仕様どおり実装し、衝突が観測される側を「反対側」として検証する。**

touch が実際に買っているのは次の性質である: createDocument のトランザクションがコミットするとトピックの `version` が進むので、**その前にトピックを読んだ `trashTopic` / `updateTopic` の `save` が 0 行更新になる**。「ソフトデリート済みトピック配下に active ドキュメントが生まれる」レースを消しているのはこれであり、衝突は createDocument ではなく並行する側に出る。

テストは次の 2 本で構成した。

- `TC-createDocument-023`: 作成後、トピックの `version` が 1 進み内容は不変である
- `TC-createDocument-021 / 022`: 作成前に取得した OCC トークンで作成後に `TopicRepository.save` を試み、`ConflictError("OPTIMISTIC_LOCK_FAILURE")` になることを確認する（`trashTopic` / `updateTopic` がまさに握っているトークンの立場を再現する）

touch を消すと両方が red になることは変異スポットチェックで確認済み。

### Consequences

- 良い点: 仕様の意図（レース排除）が、実装可能な形で 2 本のテストに落ちている。TC の字面どおりの「createDocument が ConflictError を返す」ケースは書けないが、その理由がここに残る
- トレードオフ: TC-021 / 022 の期待結果（`createDocument` が `ConflictError` を throw する）とテストの形が一致しない。後続の implement-audit / spec-sync が乖離として再検出しうる
- 追随: `trashTopic` を実装するスライスは、この touch に負ける側のテスト（並行する createDocument の後で `trashTopic` が `ConflictError` になる）を自分の側に書ける

---

## ADR-003: knowledge の `ActorRpcInput` は最初から両バリアントを持つ

### Context

memo ドメインの `ActorRpcInput` は `{ kind: "user" }` の 1 バリアントだけで、「本スライスが持つ roster はこれだけ」と JSDoc で宣言している（`postMemo` / `editMemo` は人間 UI 専用だから）。

一方 `createDocument` は spec 上 **人間 UI と MCP `create_document` の両方に公開**され、入力 DTO の `actor` は `UserActor` ではなく `Actor`（判別可能ユニオン）である。AI 側 presentation は本 Issue のスコープ外だが、`document_revisions` は `actor_type` / `actor_connection_id` / `actor_client_name` を既に持っている。

### Decision

**knowledge の `ActorRpcInput` は `{ kind: "user" } | { kind: "aiClient"; connectionId; clientName }` の両方を持つ。**

memo 側の「1 バリアント」は「この入口は人間しか記録できない」という**型による断言**であって、単に未実装だからではない。`createDocument` に同じ形を当てると、両公開のユースケースが「人間しか記録できない入口」になってしまい、AI 経路を配線するときに RPC 型・DO の `toActor`・テストを作り直すことになる。ドメインの `Document.create` は既に `Actor` を受けるので、狭める理由が無い。

副産物として TC-createDocument-024（AI 経由の作成が人間 UI と同一の振る舞いになる）が、型の話ではなく実際に走るテストとして書けた。

### Consequences

- 良い点: `createDocument` の「両方に公開」がコードの形と一致する。AI 側 presentation を足すスライスは配線だけで済む
- トレードオフ: 現時点で `aiClient` バリアントを送る呼び出し元はテストだけである。到達不能なコードではなく「まだ配線されていない入口」だが、監査では未使用に見えうる

---

## ADR-004: 検索 projection のファンアウトは `insert` ではなく `insertSourceLinks` が持つ

### Context

steps.md ステップ 6 は「`insert` は同じトランザクションで当該ドキュメントのエントリを作り、出典メモのエントリも作り直す」と書いている。しかし `source_links.document_id` は `documents(id)` を参照する外部キーで、Durable Object の SQLite は外部キーを強制する（`ON DELETE CASCADE` が効いていることはテストが依存している）。したがって **リンク行はドキュメント行より後にしか書けない**。`insert(document: ActiveDocument)` が呼ばれる時点で、そのドキュメントのリンクはまだ 1 件も存在しない。

### Decision

**`insert` はドキュメント自身のエントリを `sourceIds: []` で作り、ファンアウトは `insertSourceLinks` が行う。**

`insertSourceLinks` は、リンク行を書いたあとに (1) 各 documentId のエントリを `source_ids` 付きで作り直し、(2) 各 memoId のエントリを `currentSourceIds` に新しい documentId を足して作り直す。どちらも同じ `transactionSync` の中なので、spec/domains/search.md「ドキュメントの作成 → 対象ドキュメントのエントリを作り直し、出典メモのエントリも作り直す」という契機は 1 トランザクションで満たされる。出典 0 件のときは `insertSourceLinks([])` が何もせず、`insert` が書いた `sourceIds: []` のエントリが正しい終状態になる。

### Consequences

- 良い点: 外部キーの順序と projection の義務が両立する。ポート契約（`insert(document)` はドキュメントだけを受ける）を曲げずに済む
- トレードオフ: 「ドキュメント作成の projection」が 2 メソッドに分かれるので、片方だけを呼ぶ実装は索引を中途半端な状態にできる。ただし `insert` 単独でも「ドキュメントは検索でヒットする」状態にはなり、壊れるのは `source_ids` だけである
- 検証: `createDocument.integration.test.ts` の「indexes the document and names it on each source memo's entry」が両方を同時に見る。`projectMemo` の呼び出しを消すと red になることを確認済み

---

## ADR-005: P-08 は所属トピック名のために `getTopic` を 1 本追加で読む

### Context

spec/design/pages/document.html はドキュメント本文の上に**所属トピック名**（「ブランド刷新」）をリンクとして表示する。しかし `getDocument` の出力 DTO（spec/usecases/knowledge.md）は `topicId` しか持たず、トピック名を単体で引くユースケースは存在しない（`getTopic` は配下ドキュメント一覧と関連メモも読む）。

選択肢は 3 つ。(a) `getDocument` の出力にトピック名を足す、(b) `getTopic` を併用する、(c) 名前を出さず「トピックへ」等の汎用ラベルにする。

### Decision

**(b) `getTopic` を併用する。所属トピックがゴミ箱内・ハードデリート済みなら `NotFoundError` を握りつぶして名前なしのリンクにフォールバックする。**

(a) は spec の出力 DTO を変える判断であり、縦スライス Issue のスコープ外（plan.md「spec の持ち分を変えない」）。(c) はデザインモックの完成イメージから外れる。

コストは `DocumentFeed` の JSDoc に「Limit:」として明記した — この画面は描かない一覧（配下ドキュメント・関連メモ）の読み取り代を払っている。

### Consequences

- 良い点: spec を変えずにデザインどおりの表示になる。トピックが消えているドキュメントでも画面が壊れない
- トレードオフ: P-08 の 1 回の表示が「ドキュメント + 出典メモ + トピック詳細」の 3 ユースケース分の読み取りを起こす。トピック配下のドキュメント数に比例した無駄な読みが乗る
- 追随: トピック名だけを解決する軽い読み取り（`TopicRepository.listByIds` を使うユースケース、または `getDocument` 出力への `topicName` 追加）を spec 側で検討する余地がある。実装を先に変えず、spec-sync の題材として残す

---

## ADR-006: トピック touch のレース排除は OCC ではなく単一 `transactionSync` による直列化である

### Context

ADR-002 は「衝突は `createDocument` ではなく並行する `trashTopic` / `updateTopic` の側に出る」と結論したが、この根拠は誤りだった。実装を確かめると次の 3 点が成り立つ。

- `updateTopic`（`packages/core/src/adapters/cloudflare/userDataDurableObject.ts`）は `findById` と `save` を 1 つの同期 UoW コールバックに収めており、呼び出し側に `expectedVersion` を渡す入口を持たない。spec の `trashTopic` の処理フロー（手順 2〜5）も同形である
- したがって、どちらのユースケースもトランザクション境界をまたいで古い OCC トークンを保持できない
- UoW コールバックが単一の `transactionSync` である以上、同一トピックへの `createDocument` と `trashTopic` / `updateTopic` は完全に直列化される

3 点目から、衝突は**どちら側にも出ない**。後から入った側は先行が進めた `version` の上に積まれるだけである。ADR-002 が「反対側に出る」と読んだのは、並行する側が createDocument の開始より前にトークンを取得できると仮定したためで、その仮定が実装と合っていなかった。

### Decision

**「ソフトデリート済みトピック配下に active ドキュメントが生まれる」レースを排除しているのは直列化そのものである、と spec を訂正する。**

排除の中身は順序で尽きる。先に作成が入れば `trashTopic` の `listActiveByTopic` が新ドキュメントを拾い、先に trash が入れば `createDocument` の手順 2 の `findById` が `null` を返して `NotFoundError` になる（TC-createDocument-015）。touch が消費する `version` が効く相手は、トランザクション境界をまたいでトピックの OCC トークンを保持する書き手だけであり、その形を取れるのは `TopicRepository` の直呼びに限られる。

TC は番号を据え置いたまま次のように意味を入れ替えた。

- `TC-createDocument-021`: 境界をまたいでトークンを保持する書き手の `save` が `ConflictError("OPTIMISTIC_LOCK_FAILURE")` になる。「現行ユースケースにこの形は無い」という限界を期待結果に併記する（既存のリポジトリ直呼びテストがそのまま準拠する）
- `TC-createDocument-022`: `createDocument` と `updateTopic` が単一 `transactionSync` で直列化され、トピックの `version` が 2 進みどちらも `ConflictError` にならない（ユースケース経由のテストを、逐次発行と `Promise.all` による同時発行の 2 本追加した）

`Topic.touch` が `version` を進めないようにする変異で追加テストが red になることは確認済み。

### Consequences

- 良い点: testcases / inventory / usecases の 3 ファイルが 1 つの答えを持つ。到達不能なエラーケース（`createDocument` が touch の競合で `ConflictError` を返す）が spec から消えた
- トレードオフ: touch は「レース排除のため」という当初の理由を失い、残る効果は「ドキュメントを得たトピックは更新されたトピックである」という `version` / `updated_at` の前進のみになる。touch 自体を残すべきかは spec-revise の持ち分として本 PR では判断しない
- 追随: `packages/core/src/adapters/cloudflare/userDataDurableObject.ts` の `createDocument` と `packages/core/src/domain/knowledge/entity.ts` の `Topic.touch` の JSDoc に残っていた ADR-002 由来の「衝突は反対側に出る」という記述は、2 ファイルとも本 PR の変更ファイルであるため本 PR で本 ADR の答えへ訂正済み。TC-createDocument-023 のテストコメントも、実際に固定している性質（`version` +1・`updated_at` 前進・内容不変）だけを述べる形に直した。`spec/domains/knowledge.md` の `createDocument` 行、`spec/database/index.md` の「`topic_id` に FK を張らない理由」、`spec/inventory/usecase.md` の UC-knowledge-006 に残っていた「トピック touch による OCC 直列化」も本 ADR の答えへ置換した。`createDocument` を主語とする記述はこれで全数が本 ADR に揃っている。`trashTopic` / `restoreDocument` / MCP `create_document` を主語とする記述には旧説が残っており（`spec/usecases/trash.md`・`spec/testcases/trash/restoreDocument.md`・`spec/testcases/knowledge/trashTopic.md`・`spec/inventory/test.md`・`spec/inventory/usecase.md` の UC-trash-003・`spec/manual-tests/trash.md`・`spec/manual-tests/ai.md`）、機械的な語の差し替えでは閉じず「到達不能になった期待結果を何に置き換えるか」の判断を伴うため、未実装スライスの持ち分として Issue #104 で追跡する（`#Topic` の振る舞い表は Issue #97 の持ち分）

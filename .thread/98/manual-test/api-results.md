# Issue #98 手動確認結果（観測のみ・判定なし）

作業ディレクトリ: `/Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_013v2vKpXfMQZCgjdrdSPoLm`
ブランチ: `issue/98/body-free-projections`（`git branch --show-current` の出力: `issue/98/body-free-projections`）

## 項目1: 静的ゲートと自動テストの通過（AC-5/6/7/8/9/10）

### 手順
```bash
pnpm --filter @repo/web cf:types
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
git status --porcelain packages/core/src/application
```

### 期待結果
4つのゲート（typecheck / lint / format:check / test）がすべて exit 0。最後の `git status` の出力が空。

### 実際の観測

#### `pnpm --filter @repo/web cf:types`
exit code: `0`

出力（末尾）:
```
✨ Types written to worker-configuration.d.ts
...
✨ Types written to worker-configuration.state.d.ts

📣 Remember to rerun 'wrangler types' after you change your wrangler.toml file.

```

#### `pnpm typecheck`
exit code: `0`

出力（全文）:
```
$ tsgo && pnpm -r typecheck
Scope: 3 of 4 workspace projects
infra/cloudflare/pulumi typecheck$ tsc --noEmit
packages/core typecheck$ tsgo
packages/core typecheck: Done
infra/cloudflare/pulumi typecheck: Done
apps/web typecheck$ tsgo && tsgo -p tsconfig.state.json
apps/web typecheck: Done
```

`TS2578` の出現確認: `grep -n "TS2578" <typecheck出力>` の結果は該当なし（grep exit code 1、ヒット行なし）。

#### `pnpm lint`
exit code: `0`

出力（全文）:
```
$ biome lint
Checked 338 files in 193ms. No fixes applied.
```

#### `pnpm format:check`
exit code: `0`

出力（全文）:
```
$ biome format
Checked 357 files in 69ms. No fixes applied.
```

#### `pnpm test`
exit code: `0`

出力（全文）:
```
$ pnpm test:unit && pnpm test:integration
$ vitest run

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_013v2vKpXfMQZCgjdrdSPoLm


 Test Files  63 passed (63)
      Tests  1379 passed (1379)
   Start at  23:32:00
   Duration  3.03s (transform 2.99s, setup 0ms, import 6.84s, tests 1.72s, environment 5ms)

$ pnpm test:integration:cf
$ vitest run --config vitest.config.integration.ts

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_013v2vKpXfMQZCgjdrdSPoLm


 Test Files  37 passed (37)
      Tests  585 passed (585)
   Start at  23:32:05
   Duration  14.17s (transform 5.24s, setup 342ms, import 29.39s, tests 23.90s, environment 3ms)
```

unit: Test Files `63 passed (63)` / Tests `1379 passed (1379)`
integration: Test Files `37 passed (37)` / Tests `585 passed (585)`

#### `git status --porcelain packages/core/src/application`
exit code: `0`

出力: （空、標準出力なし）

---

## 項目2: 発行 SQL に `body` が現れず、プランが索引を選ぶ（AC-5/6/8/9）

### 手順
```bash
pnpm test:integration:cf packages/core/src/adapters/cloudflare/stores/__tests__/documentRepository.integration.test.ts
pnpm test:integration:cf packages/core/src/adapters/cloudflare/stores/__tests__/memoRepository.integration.test.ts
pnpm test:unit knowledgeReads
```
（実行は `--reporter=verbose` を付加）

### 期待結果
3つとも failed 0 / skipped 0。SQL 文の固定・`EXPLAIN QUERY PLAN` の固定・スキーマ CHECK の固定・呼び出し回数（N+1 不在）の4種のテストが出力のテスト名に現れる。

### 実際の観測

#### `documentRepository.integration.test.ts`
exit code: `0`

結果行:
```
 Test Files  1 passed (1)
      Tests  41 passed (41)
   Start at  23:32:28
   Duration  1.07s (transform 223ms, setup 0ms, import 426ms, tests 284ms, environment 0ms)
```
（passed 41 / failed 0 / skipped 0 相当。個々のテストはすべて `✓` で表示）

#### `memoRepository.integration.test.ts`
exit code: `0`

結果行:
```
 Test Files  1 passed (1)
      Tests  32 passed (32)
   Start at  23:32:34
   Duration  889ms (transform 201ms, setup 0ms, import 410ms, tests 169ms, environment 0ms)
```

#### `pnpm test:unit knowledgeReads`
exit code: `0`

結果行:
```
 Test Files  1 passed (1)
      Tests  28 passed (28)
   Start at  23:32:39
   Duration  195ms (transform 68ms, setup 0ms, import 87ms, tests 7ms, environment 0ms)
```

#### 4種のテスト該当箇所（`it(...)` から探索した名前をそのまま転記）

**SQL 文の固定（`body` を名指ししないこと）:**
- `documentRepository.integration.test.ts:250` → `it("never names \`body\` in the statement it issues", ...)`（`listActiveSummariesByTopic` 側）
- `documentRepository.integration.test.ts:871` → `it("never names \`body\` in the statement it issues", ...)`（`listSummariesByIdsIncludingTrashed` 側）
- `memoRepository.integration.test.ts:640` → `it("never names \`body\` in the statement it issues", ...)`（`listRevisionSummaries` 側）

**`EXPLAIN QUERY PLAN` の固定:**
- `documentRepository.integration.test.ts:488` → `it("reads a topic's documents through docs_topic_active_idx", ...)`
- `documentRepository.integration.test.ts:506` → `it("reads a topic's document summaries through the same index", ...)`
- `documentRepository.integration.test.ts:521` → `it("reads the source links forwards along their primary key", ...)`
- 上記は `describe("the bulk reads resolve from their declared index", ...)`（476行目）配下

`docs_topic_active_idx` を名指ししているアサーション（`documentRepository.integration.test.ts`）:
```
498:      expect(plan).toContain("docs_topic_active_idx");
516:      expect(plan).toContain("docs_topic_active_idx");
```
該当テストコード（488〜519行目、抜粋）:
```
  it("reads a topic's documents through docs_topic_active_idx", async () => {
    await withUserData(({ storage, repository, statements }) => {
      insertDocument(storage, { id: "doc-1", topicId: "topic-1" });
      statements.length = 0;

      repository.listActiveByTopic(TopicId.create("topic-1"));
      const statement = statements[0];
      if (statement === undefined) throw new Error("expected a statement");

      const plan = planOf(storage, statement, ["topic-1"]);
      expect(plan).toContain("docs_topic_active_idx");
      expect(plan).toContain("SEARCH");
    });
  });

  it("reads a topic's document summaries through the same index", async () => {
    await withUserData(({ storage, repository, statements }) => {
      insertDocument(storage, { id: "doc-1", topicId: "topic-1" });
      statements.length = 0;

      repository.listActiveSummariesByTopic(TopicId.create("topic-1"));
      const statement = statements[0];
      if (statement === undefined) throw new Error("expected a statement");

      const plan = planOf(storage, statement, ["topic-1"]);
      expect(plan).toContain("docs_topic_active_idx");
      expect(plan).toContain("SEARCH");
    });
  });
```

**スキーマ CHECK の固定:**
- `documentRepository.integration.test.ts:895-896` → `describe("the status literals the projection reads", ...)` > `it("are the ones the schema constrains the column to", ...)`
- `memoRepository.integration.test.ts:597` → `it("reports a revision row the CHECK could not have written as an integrity fault", ...)`
- `memoRepository.integration.test.ts:617` → `it("reads past a body no MemoBody could hold, which findRevision cannot", ...)`

**呼び出し回数（N+1 不在）:**
- `documentRepository.integration.test.ts:266` → `it("reads the documents of many topics in one statement", ...)`
- `documentRepository.integration.test.ts:338` → `it("reads the links of many documents in one statement", ...)`
- `documentRepository.integration.test.ts:855` → `it("reads many ids in one statement and splits past the ceiling", ...)`
- `documentRepository.integration.test.ts:929` → `it("reads a whole page of memos in one statement", ...)`
- `memoRepository.integration.test.ts:306` → `it("reads past the 100-parameter ceiling in one statement per chunk", ...)`
- `memoRepository.integration.test.ts:397` → `it("reads past the 100-parameter ceiling in one statement per chunk", ...)`
- `knowledgeReads.test.ts:307` → `it("reads the documents once however many topics there are", ...)`
- `knowledgeReads.test.ts:431` → `it("reads the links and the memos once however many documents there are", ...)`
- `knowledgeReads.test.ts:487` → `it("reads the memos once however many sources there are", ...)`
- `knowledgeReads.test.ts:597` → `it("reads the documents once however many references there are", ...)`

---

## 項目3: 旧メソッドがポートと spec から消えている（AC-2/3/4/11）

### 手順
```bash
grep -n "listActiveByTopics\|listByIdsIncludingTrashed" packages/core/src/domain/knowledge/ports/documentRepository.ts
grep -n "listRevisions" packages/core/src/domain/memo/ports/memoRepository.ts
grep -n "listActiveByTopic\b" packages/core/src/domain/knowledge/ports/documentRepository.ts
grep -n "findRevision\|listByIdsIncludingTrashed" packages/core/src/domain/memo/ports/memoRepository.ts
for n in listActiveByTopics listRevisions listActiveByTopic listByIdsIncludingTrashed; do echo -n "$n: "; grep -rn "$n" spec/ | grep -v "^spec/domains/index.md:" | wc -l; done
for n in listActiveByTopic listByIdsIncludingTrashed listRevisions listActiveByTopics; do echo -n "$n: "; grep -c "$n" spec/domains/index.md || true; done
```

### 期待結果
- 1つ目・2つ目の grep: どちらも0件
- 3つ目: `listActiveByTopic`（単数形）が存在する。4つ目: `findRevision` と memo 側 `listByIdsIncludingTrashed` が存在する
- 5つ目（spec、規約ファイル外）: `listActiveByTopics` 0 / `listRevisions` 8 / `listActiveByTopic` 9 / `listByIdsIncludingTrashed` 17
- 6つ目（`spec/domains/index.md` 単体）: `listActiveByTopic` 1 / `listByIdsIncludingTrashed` 1 / `listRevisions` 1 / `listActiveByTopics` 0

### 実際の観測

#### 1つ目: `grep -n "listActiveByTopics\|listByIdsIncludingTrashed" packages/core/src/domain/knowledge/ports/documentRepository.ts`
出力: （なし。grep exit code 1）

#### 2つ目: `grep -n "listRevisions" packages/core/src/domain/memo/ports/memoRepository.ts`
出力: （なし。grep exit code 1）

#### 3つ目: `grep -n "listActiveByTopic\b" packages/core/src/domain/knowledge/ports/documentRepository.ts`
出力（grep exit code 0）:
```
58: * DocumentRepository.listActiveByTopic} is the one exception in the other
127:  listActiveByTopic(topicId: TopicId): readonly Versioned<ActiveDocument>[];
135:   * listActiveByTopic}, and dropping the token is what keeps this read from
139:   * listActiveByTopic} declares none, and declaring one belongs to
```

#### 4つ目: `grep -n "findRevision\|listByIdsIncludingTrashed" packages/core/src/domain/memo/ports/memoRepository.ts`
出力（grep exit code 0）:
```
129:  listByIdsIncludingTrashed(ids: readonly MemoId[]): readonly Memo[];
136:   * **Deliberately not {@link listByIdsIncludingTrashed}.** An id that is
191:  findRevision(
```

#### 5つ目: spec 内の件数（`spec/domains/index.md` 除く）

```
listActiveByTopics: 0

listRevisions:
spec/database/index.md:343:| `doc_revs_doc_rev_uq` | UNIQUE (`document_id`, `revision_number`) | 履歴線形性の最終防衛線（`insertRevision` の違反 → `ConflictError`）。`listRevisions`（昇順）・`findRevision` もこのインデックスで引く |
spec/domains/knowledge.md:491:  listRevisions(documentId: DocumentId): readonly DocumentRevision[];
spec/inventory/usecase.md:35:| UC-knowledge-012 | listDocumentRevisions | spec/usecases/knowledge.md#listDocumentRevisions ★ | 人間 UI 専用。findByIdIncludingTrashed で存在確認（ゴミ箱内も閲覧可。null は NotFoundError）→listRevisions を revisionNumber 昇順でメタデータのみ（actor 射影/changeReason/createdAt。全文は含めない）返す |
spec/inventory/domain.md:124:| DOM-knowledge-048 | DocumentRepository.listRevisions | spec/domains/knowledge.md#DocumentRepository | revisionNumber 昇順の履歴一覧。不在は空配列 |
spec/inventory/test.md:395:| TC-listDocumentRevisions-008 | listRevisions DB 例外 | spec/testcases/knowledge/listDocumentRevisions.md#L14 | SystemError(DatabaseError) なら PASS |
spec/inventory/adapter.md:124:| ADP-knowledge-020 | DocumentRepository.listRevisions | spec/domains/knowledge.md#documentrepository | リビジョン履歴を revisionNumber 昇順で返す。不在は空配列 |
spec/usecases/knowledge.md:631:3. `DocumentRepository.listRevisions(documentId)` で全リビジョンを `revisionNumber` 昇順で取得する（ドキュメントが存在すれば必ず 1 件以上）
spec/testcases/knowledge/listDocumentRevisions.md:14:| active ドキュメントが存在する | `DocumentRepository.listRevisions` で DB 例外が発生する | `SystemError(DatabaseError)` | |
count: 8

listActiveByTopic:
spec/database/index.md:314:| `docs_topic_active_idx` | (`topic_id`) WHERE `status = 'active'` | このインデックスを引くのは 3 メソッド: `listActiveSummariesByTopic`（トピック詳細）/ `listActiveSummariesByTopics`（トピック一覧）/ `listActiveByTopic`（セット削除対象の確定。OCC トークン付きの entity を返す） |
spec/domains/knowledge.md:468:  listActiveByTopic(topicId: TopicId): readonly Versioned<ActiveDocument>[];
spec/domains/knowledge.md:540:- 一覧系のうち書き込み（save / delete）に接続するもの（`listActiveByTopic` / `listTrashedByTopic` / `listTrashedByUser`）は `Versioned<...>` で OCC トークンを伴って返す（memo 側の `listTrashed` と同規約。セット削除・セット復元・トピックハードデリートのフローが読み直しなしで書き込める）。対して射影読み（`ActiveDocumentSummary` / `DocumentSummary` を返すもの）は書き込みに接続しないので `Versioned<...>` を持たない（domains/index.md「読み取り射影（サマリ）」4点目）
spec/inventory/domain.md:119:| DOM-knowledge-043 | DocumentRepository.listActiveByTopic | spec/domains/knowledge.md#DocumentRepository | トピック配下の active 一覧（Versioned 付き）。存在しないトピック ID には空配列 |
spec/usecases/trash.md:154:     2. **復元先トピックを touch する（createDocument と同方式のレース排除）**: `TopicRepository.save(topic, expectedVersion)` で内容を変えず `version` をインクリメントする。これにより復元が並行する `trashTopic`（`listActiveByTopic` によるセット削除対象の確定）と OCC で直列化され、どちらかが `ConflictError` になる。「trashed トピック配下に active ドキュメント」が復元経由で生まれるレースを構造的に排除する
spec/inventory/usecase.md:28:| UC-knowledge-005 | trashTopic | spec/usecases/knowledge.md#trashTopic | UoW 内で findById（Live のみ）→listActiveByTopic→`purgeAfter` を算出して TopicTrashService.trashTopicSet でセット削除（各ドキュメント trashedWith=topic.id、トピックと配下で同一の purgeAfter）→save 全件→同じ `transactionSync` で配下ドキュメントのエントリを projection から除去し、その各ドキュメントの出典メモのエントリを作り直す→**同じ `transactionSync` で `findEarliestPurgeAfter()` を読み、現在予定されている起床より早ければ `enqueueJob` で `purge-trash` を投入する（`purge-trash` の5つの投入点の1つ。投入は早める方向にのみ効く）**。個別削除済みはセットに含めない。不在・ゴミ箱内は NotFoundError、OCC は ConflictError。AI `delete` の type:"topic" ディスパッチ先 |
spec/inventory/adapter.md:119:| ADP-knowledge-015 | DocumentRepository.listActiveByTopic | spec/domains/knowledge.md#documentrepository | トピック配下の active ドキュメントを `Versioned` 付きで返す（`docs_topic_active_idx`）。不在トピックは空配列 |
spec/usecases/knowledge.md:266:3. `DocumentRepository.listActiveByTopic(topicId)` で配下 active ドキュメント全件を OCC トークン付きで取得する
spec/usecases/knowledge.md:322:6. **作成先トピックを touch する**: 同一 UoW 内で、手順 2 で読んだトピックを `TopicRepository.save(topic, expectedVersion)` で保存し `version` をインクリメントする（内容は変更しない）。「ソフトデリート済みトピック配下に active ドキュメントが生まれる」レースを排除しているのは、UoW コールバックが単一の `transactionSync` であること — 同一トピックへの `createDocument` と `trashTopic` / `updateTopic` は完全に直列化され、後から入った側は先行が進めた `version` の上に積まれるため、どちらも `ConflictError` にはならない（先に作成が入れば `listActiveByTopic` が新ドキュメントを拾い、先に trash が入れば手順 2 の `findById` が `null` を返す）。touch が消費する `version` が効くのは、トランザクション境界をまたいでトピックの OCC トークンを保持する書き手に対してだけである（現行のユースケースにその形は無く、`TopicRepository` を直接呼ぶ経路だけが取れる）
count: 9

listByIdsIncludingTrashed:
spec/domains/knowledge.md:557:- `getTopic` ★ — トピック詳細（配下ドキュメント一覧 + 関連メモ = 配下ドキュメントの出典リンク集約。出典リンクは配下ドキュメント ID 群から `listSourceLinksByDocuments` で一括逆引きし、N+1 照会にしない。関連メモの本文・削除済み表示は `MemoRepository.listByIdsIncludingTrashed` で取得。AI には `list_topics` のみで、IncludingTrashed 読み取りを含む本ユースケースは AI に配線しない）
spec/domains/knowledge.md:558:- `createDocument` — ドキュメント作成。出典メモ ID 群の実在・非ゴミ箱、作成先トピックの実在・非ゴミ箱を検証してから `Document.create`（UI / MCP `create_document`）。出典メモの検証は `MemoRepository.listActiveByIds`（active のみ返す。AI 経路で使用可）で行い、要求 ID のうち結果に含まれないものが 1 件でもあれば全体を失敗させる（存在しない / ゴミ箱内はいずれも「結果に含まれない」として一律 NotFound で扱い、AI にゴミ箱内の存在事実も漏らさない。S-AI-03 異常系。`listByIdsIncludingTrashed` は人間 UI の表示用のままで、本検証には使わない）。所有権は到達可能性により構造的に保証される（他ユーザーの ID は「実在しない」= NotFound として検出される。ユースケース側での `entity.userId` 照合は不要）。**並行する `trashTopic` / アーカイブ切替とのレース排除（設計判断）**: 同一 UoW 内で作成先トピックを OCC トークン付きで読み、トピックを touch（内容不変のまま `version` をインクリメントする `TopicRepository.save`）してからドキュメントを insert する。「ソフトデリート済みトピック配下に active ドキュメントが生まれる」レースを排除しているのは、UoW コールバックが単一の `transactionSync` であることによる直列化であり、touch が消費する `version` が効くのはトランザクション境界をまたいでトピックの OCC トークンを保持する書き手に対してだけである（usecases/knowledge.md の createDocument 処理フロー手順 6）
spec/domains/memo.md:279:  listByIdsIncludingTrashed(ids: readonly MemoId[]): readonly Memo[];
spec/domains/memo.md:331:| listByIdsIncludingTrashed | 指定 ID 群のメモを trashed 含め一括取得する（出典表示用。ドキュメントの「元になったメモ」の本文抜粋・投稿日時＋削除済みフラグ表示 S-DT-07 が 1 クエリで成立する）。存在しない（ハードデリート済み）ID は結果に含めない。使用範囲は findByIdIncludingTrashed と同じ（AI 向けユースケースでは使用しない）。**本文からスニペットを作るので射影にはしない**（domains/index.md「読み取り射影（サマリ）」の判定基準） | 同上 |
spec/inventory/usecase.md:27:| UC-knowledge-004 | getTopic | spec/usecases/knowledge.md#getTopic ★ | 人間 UI 専用。findById（Live のみ。null は NotFoundError）+配下 active ドキュメント+出典リンク一括逆引き+listByIdsIncludingTrashed で関連メモ（deleted フラグ付き）を返す。ハードデリート済みメモは現れない（ADR-003）。AI に配線しない |
spec/inventory/usecase.md:37:| UC-knowledge-014 | listDocumentSourceMemos | spec/usecases/knowledge.md#listDocumentSourceMemos ★ | 人間 UI 専用。findByIdIncludingTrashed で存在確認→出典リンク→listByIdsIncludingTrashed（1 クエリ）で snippet/postedAt/deleted/linkedAt を返す。ソフトデリート済みは deleted:true で残し、ハードデリート済みは現れない（ADR-003）。不在は NotFoundError |
spec/inventory/test.md:402:| TC-listDocumentSourceMemos-007 | 一括取得（N+1 回避） | spec/testcases/knowledge/listDocumentSourceMemos.md#L13 | listByIdsIncludingTrashed の 1 クエリで取得されれば PASS |
spec/inventory/adapter.md:92:| ADP-memo-007 | MemoRepository.listByIdsIncludingTrashed | spec/domains/memo.md#memorepository | ID 群を trashed 含め一括取得。不在の ID は結果に含めない |
spec/inventory/domain.md:77:| DOM-memo-019 | MemoRepository.listByIdsIncludingTrashed | spec/domains/memo.md#MemoRepository | ID 群を trashed 含め一括取得（出典表示用）。不在の ID は結果に含めない |
spec/usecases/knowledge.md:13:- **NotFound 変換**: `findById` 系の `null` を `NotFoundError` に変換するのはユースケースの責務。AI 向けユースケースは `findById` / `listActiveByIds` 系（active / Live のみ返す）だけを使い、ゴミ箱内は構造的に「存在しない」扱いになる（S-AI-04）。`findByIdIncludingTrashed` / `listByIdsIncludingTrashed`（およびその射影読み `listSummariesByIdsIncludingTrashed`）を使えるのは人間 UI・trash 系ユースケースのみ
spec/usecases/knowledge.md:225:5. リンクの `memoId` を重複除去し、`MemoRepository.listByIdsIncludingTrashed(memoIds)` で本文・投稿日時・削除状態を取得する。ハードデリート済みメモは結果に含まれない = 表示されない（ADR-003）
spec/usecases/knowledge.md:319:3. `sourceMemoIds` を重複除去し、非空なら `MemoRepository.listActiveByIds(memoIds)` で検証する。**要求 ID のうち結果に含まれないものが 1 件でもあれば `NotFoundError` で全体を失敗させる**（存在しない / ゴミ箱内 / 他ユーザー所有はいずれも「結果に含まれない」として一律 NotFound。AI にゴミ箱内の存在事実も漏らさない。`listByIdsIncludingTrashed` は本検証に使わない）
spec/usecases/knowledge.md:732:4. リンクの `memoId` 群を `MemoRepository.listByIdsIncludingTrashed(memoIds)` に渡し、本文・投稿日時・削除状態を 1 クエリで取得する（S-DT-07 の表示が 1 クエリで成立する）。結果に含まれない ID（ハードデリート済み）は一覧に載せない（ADR-003）
spec/testcases/knowledge/listDocumentSourceMemos.md:13:| 出典メモが複数件あるドキュメント | 出典一覧を取得する | メモの本文・削除状態は `listByIdsIncludingTrashed` の 1 クエリで取得される（N+1 にならない） | |
spec/testcases/knowledge/listDocumentSourceMemos.md:18:| ドキュメントが存在する | `MemoRepository.listByIdsIncludingTrashed` で DB 例外が発生する | `SystemError(DatabaseError)` | |
spec/testcases/knowledge/getTopic.md:14:| 配下ドキュメントが複数件（例: 10 件）あり各々に出典リンクがある | トピック詳細を取得する | 出典リンクは `listSourceLinksByDocuments`、メモ本文は `listByIdsIncludingTrashed` の各 1 クエリで一括取得される（N+1 にならない） | |
spec/testcases/knowledge/getTopic.md:20:| トピックが存在する | `MemoRepository.listByIdsIncludingTrashed` で DB 例外が発生する | `SystemError(DatabaseError)` | |
count: 17
```

#### 6つ目: `spec/domains/index.md` 単体の件数
```
listActiveByTopic: 1
listByIdsIncludingTrashed: 1
listRevisions: 1
listActiveByTopics: 0
```

該当行（`grep -n "listActiveByTopic\b\|listByIdsIncludingTrashed\|listRevisions\|listActiveByTopics" spec/domains/index.md`）:
```
42:     - `listActiveByTopic` → `listActiveSummariesByTopic`（左は entity 全体を要る呼び出し元があるので残る。すなわちこれは併存する射影の名前の導き方であって、改名ではない）
43:     - `listByIdsIncludingTrashed` → `listSummariesByIdsIncludingTrashed`
44:     - `listRevisions` → `listRevisionSummaries`
```

---

## 項目4: `apps/web` に差分が無く、`#98` の Limit 記述が残っていない（AC-10/13）

### 手順
```bash
git diff --stat main -- apps/
grep -rn "#98" packages apps spec docs
```

### 期待結果
1つ目の出力が空。2つ目が0件。

### 実際の観測

#### `git diff --stat main -- apps/`
exit code: `0`
出力: （空、標準出力なし）

#### `grep -rn "#98" packages apps spec docs`
exit code: `1`
出力: （なし。ヒット0件）

---

## 項目5: フォローアップの起票が残っている（AC-12/14）

### 手順
```bash
gh issue list --search "getTopic 射影" --state open
gh issue view 98 --comments | tail -60
gh issue view 6 --comments | tail -80
```

### 期待結果
- フォローアップ Issue が1件存在し、本文に P-07 / P-08 / P-09 の併読と `TopicRepository.listByIds` の項が含まれる
- #98 のコメントにその Issue 番号が書かれている
- #6 のコメントに、規約と、直す対象の spec 行7件が列挙されている

### 実際の観測

#### `gh issue list --search "getTopic 射影" --state open`
```
113	OPEN	[改善] 所属トピック名だけのために getTopic を読んでいる（P-08 / P-09）		2026-08-31T14:06:21Z
98	OPEN	[改善] 本文を読まない射影をポートに置く（DocumentRepository のトピック配下一覧 / MemoRepository の履歴一覧）		2026-08-31T14:12:33Z
```

見つかった Issue: **#113**「[改善] 所属トピック名だけのために getTopic を読んでいる（P-08 / P-09）」

`gh issue view 113` 本文中、P-07 / P-08 / P-09 と `TopicRepository.listByIds` に該当する箇所（そのまま転記）:
```
## 対象

- **P-08** `apps/web/app/components/document/DocumentFeed/index.tsx` — 所属トピック名の表示だけのために `getTopic` を読む
- **P-09** `NewDocumentFeed` — 「実在確認 + 名前」だけのために `getTopic` を読む
- **P-07** — `getTopic` 本来の呼び出し元。返り値を変えるならこことの整合も同時に決める

## 解の候補
...
## 併せて直す

**`TopicRepository.listByIds` の返り値が `Versioned<Topic>` で、#98 が `spec/domains/index.md` に置いた「読み取り射影（サマリ）」の規約の4点目（射影は `Versioned<>` を持たない）に反する。** spec 上の宣言のみで未実装なので、実装するときに射影の形で書く。
```

#### `gh issue view 98 --comments | tail -60`
末尾のコメントに Issue 番号が書かれている箇所（そのまま転記）:
```
## フォローアップ Issue を起票した: #113

ADR-004 でスコープ外に切った「所属トピック名だけのために `getTopic` を読んでいる」件を #113 として起票した。対象は P-08（`DocumentFeed`）/ P-09（`NewDocumentFeed`）/ P-07、`TopicRepository.listByIds` の返り値が `Versioned<Topic>` で本 Issue の規約4点目に反する件も含む。`DocumentFeed` の Limit JSDoc への Issue 番号の書き込みも #113 側の作業。

## #6 に規約を引き渡した

#6 が新設する `DocumentRepository.listRevisions` / `listDocumentRevisions` を最初から射影の形で書けるよう、`spec/domains/index.md` に置いた規約を #6 にコメントで引き渡した（issuecomment-5479530780 とその追記）。
```

#### `gh issue view 6 --comments | tail -80`
最後の2件のコメント（規約の引き渡しと、spec 行の列挙）をそのまま転記:

コメント1（規約）:
```
## #98 が「本文を読まない射影」の規約を置いたので、`listRevisions` は最初から射影で書ける

#98（PR #111）で、一覧の読み取りが本文を読まないための規約を `spec/domains/index.md`「読み取り射影（サマリ）」に置いた。**この Issue が新設する `DocumentRepository.listRevisions` / `listDocumentRevisions` は、その規約に従って最初から射影の形で書くこと。**

規約の要点:

1. 射影型はエンティティの `Pick` で定義し、ポートファイルに置く
2. 命名は `<Entity>Summary`
3. メソッド名は射影を返すことが名前から分かる形にする
4. **射影は `Versioned<>` を持たない**（OCC は entity 読みの持ち分）
5. 引数から決まる列は落とす。ただし判定は**射影単位**で行う — その射影を返すすべての読みで引数が全行ぶんの値を決めるときだけ落とし、集合を引数に取る読みが1つでもあれば結合・グルーピングのために残す

5 の適用例として、`listRevisionSummaries(documentId)` は単一のスカラー引数なので `documentId` を落とせる（memo 側の `MemoRevisionSummary` と同じ形）。
...
### 参照

- `spec/domains/index.md`「読み取り射影（サマリ）」
- `spec/domains/memo.md` の `MemoRevisionSummary` / `listRevisionSummaries`（同型の先例）
- `.thread/98/adr.md` ADR-001 / ADR-009
```

コメント2（spec 行の列挙）:
```
## 補足: `spec/domains/knowledge.md` の既存宣言が新規約に非適合

上のコメントの続き。**この Issue が実装する `DocumentRepository.listRevisions` は、spec に宣言済みだが未実装**で、その宣言（`spec/domains/knowledge.md:491`）は #98 が置いた「読み取り射影（サマリ）」の規約に**非適合**（本文を全文返す形になっている）。実装時にここも射影の形へ直すこと。

宣言を直すと連動する台帳・spec は次の6件:

- `spec/inventory/domain.md` — DOM-knowledge-048
- `spec/inventory/adapter.md` — ADP-knowledge-020
- `spec/inventory/usecase.md` — UC-knowledge-012
- `spec/inventory/test.md` — TC-listDocumentRevisions-008
- `spec/testcases/knowledge/listDocumentRevisions.md`
- `spec/database/index.md:343`

#98 はポート契約の変更をスコープにしていたが、この宣言は**未実装の宣言**であり、実装する Issue（＝この Issue）で直すほうが宣言と実装が同時に正しくなるため、#98 では触っていない。
```

spec パスの列挙（コメント本文に文字として現れた spec パスを1つずつ転記。文中で名指しされた `spec/domains/knowledge.md:491` を含めると計7件）:
1. `spec/domains/knowledge.md:491`（「上のコメントの続き」の段落内、非適合の宣言箇所として）
2. `spec/inventory/domain.md`（DOM-knowledge-048）
3. `spec/inventory/adapter.md`（ADP-knowledge-020）
4. `spec/inventory/usecase.md`（UC-knowledge-012）
5. `spec/inventory/test.md`（TC-listDocumentRevisions-008）
6. `spec/testcases/knowledge/listDocumentRevisions.md`
7. `spec/database/index.md:343`

「次の6件」と明記されたリスト（後半の箇条書き）はこのうち2〜7の6件。

---

## 項目6（エッジケース）: 本文が `MemoBody` の制約を満たさない行（AC-8）

### 手順
```bash
pnpm test:integration:cf packages/core/src/adapters/cloudflare/stores/__tests__/memoRepository.integration.test.ts
```

### 期待結果
`body = ''` の行に対する「射影読みは成功する」「`findRevision` は `DataIntegrityError` になる」の2本が実行され、緑。

### 実際の観測

`memoRepository.integration.test.ts` 内で `body = ''` を扱うテスト（`it(...)` の名前をそのまま転記）:

- `memoRepository.integration.test.ts:617` → `it("reads past a body no MemoBody could hold, which findRevision cannot", async () => {...})`

このテスト1本の中で、`storage.sql.exec("UPDATE memo_revisions SET body = '' WHERE memo_id = ? AND revision_number = 1", MEMO_ID)` の後に:
1. `ctx.memoRepository.listRevisionSummaries(MEMO_ID)` を呼び、`revisions.map((revision) => revision.revisionNumber)` が `[1]` になることを検証（射影読みの成功）
2. `ctx.memoRepository.findRevision(MEMO_ID, RevisionNumber.create(1))` を呼び、`code` が `"DATA_INTEGRITY_ERROR"` になることを検証

の2アサーションが1つの `it` の中に含まれる形で実装されていた（独立した2本の `it` ではない）。

該当テストコード（617〜634行目、そのまま転記）:
```
  // AC-8. `memo_revisions.body` carries no CHECK and `MemoBody` refuses a
  // blank one, so this row is the difference between the two reads made
  // observable: the projection never looks at the column, `findRevision`
  // rebuilds the whole revision from it.
  it("reads past a body no MemoBody could hold, which findRevision cannot", async () => {
    await withMemo(async (seam, storage) => {
      storage.sql.exec(
        "UPDATE memo_revisions SET body = '' WHERE memo_id = ? AND revision_number = 1",
        MEMO_ID,
      );

      const revisions = await seam.runUnitOfWork((ctx) =>
        ctx.memoRepository.listRevisionSummaries(MEMO_ID),
      );
      expect(revisions.map((revision) => revision.revisionNumber)).toEqual([1]);

      const code = await codeOf(
        seam.runUnitOfWork((ctx) =>
          ctx.memoRepository.findRevision(MEMO_ID, RevisionNumber.create(1)),
        ),
      );
      expect(code).toBe("DATA_INTEGRITY_ERROR");
    });
  });
```

実行結果の passed / failed 件数（この Issue に対する全体実行、`memoRepository.integration.test.ts` ファイル単位）:
```
 Test Files  1 passed (1)
      Tests  32 passed (32)
```
（このファイル内の全32テストが passed、failed 0）

#### document 側の対称テスト（`title = ''` 系）の grep 結果

```
426:      storage.sql.exec("UPDATE documents SET title = '' WHERE id = 'doc-1'");
443:  // wrapping `DocumentTitle.create`'s `BusinessRuleError` would pass
449:      storage.sql.exec("UPDATE documents SET title = '' WHERE id = 'doc-1'");
```

見つかったテスト名（`it(...)`、そのまま転記）:
- `documentRepository.integration.test.ts:420` 付近 → `it("translates an unrebuildable row into SystemError(DataIntegrityError)", async () => {...})`（`title = ''` を仕込んだ後 `repository.listActiveByTopic(...)` を呼び、`raised.code` が `"DATA_INTEGRITY_ERROR"` になることを検証）
- `documentRepository.integration.test.ts:443` 付近 → `it("translates an unrebuildable row read as a summary into SystemError(DataIntegrityError)", async () => {...})`（同じく `title = ''` を仕込んだ後、今度は射影読みの `repository.listActiveSummariesByTopic(...)` を呼び、`raised.code` が `"DATA_INTEGRITY_ERROR"` になることを検証）

document 側テストコード（412〜461行目、そのまま転記）:
```
describe("DocumentRepository error translation", () => {
  it("translates a driver failure into SystemError(DatabaseError)", async () => {
    await withUserData(({ storage, repository }) => {
      storage.sql.exec("ALTER TABLE documents RENAME TO documents_hidden");
      let raised: unknown = null;
      try {
        repository.listActiveByTopic(TopicId.create("topic-1"));
      } catch (error) {
        raised = error;
      }
      expect(isSystemError(raised)).toBe(true);
      if (!isSystemError(raised)) throw new Error("unreachable");
      expect(raised.code).toBe("DATABASE_ERROR");
    });
  });

  // A stored row that cannot be rebuilt is an integrity fault and not a
  // driver one: the two share `kind: "system"` but route differently.
  it("translates an unrebuildable row into SystemError(DataIntegrityError)", async () => {
    await withUserData(({ storage, repository }) => {
      insertDocument(storage, { id: "doc-1", topicId: "topic-1" });
      storage.sql.exec("UPDATE documents SET title = '' WHERE id = 'doc-1'");

      let raised: unknown = null;
      try {
        repository.listActiveByTopic(TopicId.create("topic-1"));
      } catch (error) {
        raised = error;
      }
      expect(isSystemError(raised)).toBe(true);
      if (!isSystemError(raised)) throw new Error("unreachable");
      expect(raised.code).toBe("DATA_INTEGRITY_ERROR");
    });
  });

  // The same verdict on the projection read, which reaches it by a
  // different route: `toDocumentSummary` rebuilds the columns itself
  // instead of going through `Document.reconstruct`, so without its own
  // wrapping `DocumentTitle.create`'s `BusinessRuleError` would pass
  // `mapDbError`'s `isCodedError` check untouched and the kind would
  // quietly change from an integrity fault to an invariant violation.
  it("translates an unrebuildable row read as a summary into SystemError(DataIntegrityError)", async () => {
    await withUserData(({ storage, repository }) => {
      insertDocument(storage, { id: "doc-1", topicId: "topic-1" });
      storage.sql.exec("UPDATE documents SET title = '' WHERE id = 'doc-1'");

      let raised: unknown = null;
      try {
        repository.listActiveSummariesByTopic(TopicId.create("topic-1"));
      } catch (error) {
        raised = error;
      }
      expect(isSystemError(raised)).toBe(true);
      if (!isSystemError(raised)) throw new Error("unreachable");
      expect(raised.code).toBe("DATA_INTEGRITY_ERROR");
    });
  });
});
```

memo 側との違い（観測事実として記録。判定はしない）: memo 側は `body = ''` に対して射影読み（`listRevisionSummaries`）が成功しエンティティ読み（`findRevision`）だけがエラーになるのに対し、document 側は `title = ''` に対して射影読み（`listActiveSummariesByTopic`）とエンティティ読み（`listActiveByTopic`）の両方が `DATA_INTEGRITY_ERROR` になっている。

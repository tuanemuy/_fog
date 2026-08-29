# api 確認項目の実行結果 — Issue #5

**実行日:** 2026-08-29
**ブランチ:** issue/5/document-create-view-sourcelink
**コミット:** 171a712 fix(knowledge): 保存中の Ctrl+Enter で二重に作成されないようにする

## 手順1: pnpm --filter @repo/web cf:types

- 終了コード: 0
- 出力（末尾10行）:
  ```
  interface StateEnv extends __BaseEnv_StateEnv {}
  type StringifyValues<EnvType extends Record<string, unknown>> = {
  	[Binding in keyof EnvType]: EnvType[Binding] extends string ? EnvType[Binding] : string;
  };
  declare namespace NodeJS {
  	interface ProcessEnv extends StringifyValues<Pick<Cloudflare.Env, "SESSION_SECRET" | "AI_CLIENT_TOKEN_SECRET" | "DIRECTORY_ROUTING_SECRET" | "IDENTITY_MAIL_ENCRYPTION_KEY" | "IDENTITY_RESET_TOKEN_KEY" | "MAIL_PROVIDER_API_KEY" | "PROVIDER_IDEMPOTENCY_KEY">> {}
  }


  ✨ Types written to worker-configuration.state.d.ts

  📣 Remember to rerun 'wrangler types' after you change your wrangler.toml file.
  ```

## 手順2: pnpm typecheck && pnpm lint:fix && pnpm format && pnpm test

（各コマンドを個別に実行し、それぞれの終了コードと出力を記録した）

### pnpm typecheck

- 終了コード: 0
- 出力（全文）:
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

### pnpm lint:fix

- 終了コード: 0
- 出力（全文）:
  ```
  $ biome check --write
  Checked 358 files in 391ms. Fixed 2 files.
  ```
- `lint:fix` 実行直前の `git status --short` はクリーン（差分なし）だった。

### pnpm format

- 終了コード: 0
- 出力（全文）:
  ```
  $ biome format --write
  Formatted 357 files in 86ms. No fixes applied.
  ```

### pnpm test

- 終了コード: 0
- 出力（全文、`pnpm test:unit && pnpm test:integration` 相当）:
  ```
  $ pnpm test:unit && pnpm test:integration
  $ vitest run

   RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog


   Test Files  63 passed (63)
        Tests  1378 passed (1378)
     Start at  23:49:16
     Duration  3.16s (transform 3.21s, setup 0ms, import 7.18s, tests 1.77s, environment 5ms)

  $ pnpm test:integration:cf
  $ vitest run --config vitest.config.integration.ts

   RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog


   Test Files  37 passed (37)
        Tests  573 passed (573)
     Start at  23:49:20
     Duration  11.12s (transform 4.38s, setup 277ms, import 25.50s, tests 17.35s, environment 1ms)
  ```
  - このデフォルトレポーターはファイル単位の内訳を表示しないため（サマリのみ）、対象5スイートの内訳を得るために `npx vitest run --config vitest.config.integration.ts --reporter=verbose` で対象ファイルだけを再実行した（結果は下記）。この再実行はコード変更を一切伴わない、同じテストファイル群への読み取り専用の再実行である。

- 該当スイートの行（`--reporter=verbose` による対象ファイルのみの再実行結果から抜粋。各ファイルの ✓ 件数を集計）:
  ```
  packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts: ✓ 32件（failed 0）
  packages/core/src/application/knowledge/__tests__/getDocument.integration.test.ts: ✓ 8件（failed 0）
  packages/core/src/application/knowledge/__tests__/listDocumentSourceMemos.integration.test.ts: ✓ 8件（failed 0）
  packages/core/src/application/knowledge/__tests__/listDocumentsReferencingMemo.integration.test.ts: ✓ 8件（failed 0）
  packages/core/src/adapters/cloudflare/stores/__tests__/documentRepository.integration.test.ts: ✓ 33件（failed 0）
  ```
  対象7ファイル合算のサマリ行:
  ```
   Test Files  7 passed (7)
        Tests  140 passed (140)
     Start at  23:49:51
     Duration  2.48s (transform 1.99s, setup 0ms, import 4.61s, tests 2.32s, environment 0ms)
  ```

- 全体の集計: unit 1378/1378 passed（failed 0）, integration 573/573 passed（failed 0）

## 手順3: gh issue view 5 --comments

- 終了コード: 0
- DOM-knowledge-022 の見送り理由コメント: あり
- 該当箇所（引用、そのまま転記）:
  ```
  ## 実装チェックリストの見送り: DOM-knowledge-022

  `DOM-knowledge-022 document.created イベント` は**実装しない**。チェックは付けない。

  ### 理由

  spec の4箇所が一致して「knowledge ドメインはイベントを定義しない」と述べており、実装すると spec と矛盾する:

  | 参照先 | 記述 |
  | --- | --- |
  | `spec/domains/knowledge.md` | knowledge ドメインはイベントを定義しない |
  | `spec/async/index.md` の全数表 | User Data DO のイベント型: 0 件 |
  | `spec/usecases/knowledge.md` | イベントを1つも発行しない |
  | `spec/inventory/domain.md` | DOM-knowledge-015〜027 は台帳から削除済み |

  `spec/async/index.md` は「`event.type` と `jobs.kind` の roster が住む唯一の場所」であり、そこに 0 件と書かれている以上、`document.created` を足すことは**その全数表の書き換え**（spec-revise の領分）になる。

  この ID は #37 以前の旧設計のもので、spec-to-issues が起票する際に台帳から削除済みの行を拾ったものと判断した。

  ### 対応

  - 実装しない。判断は PR #99 の `.thread/5/adr.md` ADR-001 に記録
  - 残る **98 行はすべて実装済み**（PR #99）
  - もしイベントが本当に必要なら、`spec/async/index.md` の全数表に1行足す spec 変更が先に要る。その場合は別 Issue で扱う
  ```

## 確認ポイント

### 1. projection 検証の書かれ方

`documentRepository.integration.test.ts` の projection 検証は**検索結果ベース**で書かれている。該当テスト名とアサーションをそのまま転記する。

テスト名: `DocumentRepository.insert > makes the document findable by a word of its body and title`（473-499行付近）
```ts
// AC-7. Written in the same transaction as the row, so a document that
// exists is a document that can be found — the failure mode this guards
// is silent: no exception, just an index that never matches.
it("makes the document findable by a word of its body and title", async () => {
  await withUserData(({ storage, repository }) => {
    repository.insert(newDocument().document);

    expect(hits(storage, "トップは制作の姿勢を見せる")).toEqual(["doc-1"]);
    expect(hits(storage, "サイト構成の方針")).toEqual(["doc-1"]);
    expect(hits(storage, "存在しない語")).toEqual([]);
  });
});
```

テスト名: `DocumentRepository.insertSourceLinks > puts the memo ids on the document's entry and the document id on each memo's`（558-578行付近）
```ts
// AC-7 / TC-createDocument-001: both sides of the link are re-projected
// in the transaction that writes it.
it("puts the memo ids on the document's entry and the document id on each memo's", async () => {
  await withUserData(({ storage, repository }) => {
    seedIndexedMemo(storage, "memo-1");
    seedIndexedMemo(storage, "memo-2");
    const { document, sourceLinks } = newDocument({
      sourceMemoIds: ["memo-1", "memo-2"],
    });
    repository.insert(document);
    repository.insertSourceLinks(sourceLinks);

    expect(sourceIdsOf(storage, "doc-1").sort()).toEqual([
      "memo-1",
      "memo-2",
    ]);
    expect(sourceIdsOf(storage, "memo-1")).toEqual(["doc-1"]);
    expect(sourceIdsOf(storage, "memo-2")).toEqual(["doc-1"]);
  });
});
```

いずれも `hits(storage, term)` （FTS 検索結果のドキュメントID配列）や `sourceIdsOf(storage, id)` （`source_ids` 列の内容）を検証する形であり、**発行 SQL の本数を数えるアサーションではない**。`hits` / `sourceIdsOf` はファイル内 450行・463行付近で定義されているヘルパー関数。

### 2. TC-createDocument-021 / 022 / 023

`createDocument.integration.test.ts` 内でコメントとして次のように紐付けられているテストを確認した（いずれも上記 `--reporter=verbose` 再実行で ✓ = pass）:

- `TC-createDocument-023 / AC-8`（561行付近） → テスト名: `createDocument > advances the topic's version, restamps it, and leaves its content alone` — 結果: ✓ pass
- `TC-createDocument-021 / AC-8`（591行付近） → テスト名: `createDocument > spends the topic's version, so a writer holding the older token loses` — 結果: ✓ pass
- `TC-createDocument-022 / AC-8`（632行および690行付近、2箇所） → テスト名:
  - `createDocument > serialises with updateTopic and stacks the topic's version` — 結果: ✓ pass
  - `createDocument > stacks the topic's version when both are dispatched at once` — 結果: ✓ pass

### 3. memoRepository / topicRepository の統合テスト

対象を含めた `--reporter=verbose` 再実行結果より:
```
 Test Files  7 passed (7)
      Tests  140 passed (140)
```
`memoRepository.integration.test.ts` および `topicRepository.integration.test.ts` に含まれる全テストは ✓（pass）として出力され、failed の出力は無かった。

### 4. lint:fix / format が生んだ差分

`git status --short`（lint:fix 実行後、および format 実行後の両方で同一内容）:
```
 M apps/web/app/components/document/format.ts
 M packages/core/src/application/memo/__tests__/helpers.ts
```

`git diff` の内容（そのまま転記）:
```diff
diff --git a/apps/web/app/components/document/format.ts b/apps/web/app/components/document/format.ts
index 562b05b..bce6940 100644
--- a/apps/web/app/components/document/format.ts
+++ b/apps/web/app/components/document/format.ts
@@ -1,8 +1,8 @@
 import type { SourceMemoView } from "@repo/core/application/knowledge/view";
 import {
   dayLabel,
-  timeLabel,
   type TrailStep,
+  timeLabel,
 } from "@/components/timeline/format";
 
 /**
diff --git a/packages/core/src/application/memo/__tests__/helpers.ts b/packages/core/src/application/memo/__tests__/helpers.ts
index 0e86262..e7ec7e6 100644
--- a/packages/core/src/application/memo/__tests__/helpers.ts
+++ b/packages/core/src/application/memo/__tests__/helpers.ts
@@ -7,13 +7,13 @@ import {
   initialiseUserData,
   seamOf,
 } from "../../../adapters/cloudflare/__tests__/helpers";
-import { createDocument } from "../../knowledge/createDocument";
-import { createTopic } from "../../knowledge/createTopic";
 import {
   createTestContainer,
   inUserDataStorage,
   userDataStub,
 } from "../../identity/__tests__/helpers";
+import { createDocument } from "../../knowledge/createDocument";
+import { createTopic } from "../../knowledge/createTopic";
 
 export {
   capture,
```

`pnpm format` の実行後は同じ2ファイルのままで追加の差分は生じなかった（`Formatted 357 files in 86ms. No fixes applied.`）。この差分はコード修正を行わず、観測のみとして未コミットのまま残してある。

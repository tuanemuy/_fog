# Issue #101 API/コード確認結果

作業ディレクトリ: `/Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_016GHoMZ7FJBB3MJjwaTtAB2`
ブランチ: `issue/101/lower-document-body-limit`

本ファイルは「実行したコマンド」「exit code」「実際の出力」「期待結果（転記）」を並べる記録であり、**PASS/FAIL 判定は行わない**。

---

## 確認項目 4: 統合テストで最悪バイトの本文が実 DO SQLite の3行に入る

### 手順1

コマンド:
```
pnpm test:integration:cf packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts
```

exit code: `0`

実際の出力:
```
$ vitest run --config vitest.config.integration.ts packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_016GHoMZ7FJBB3MJjwaTtAB2


 Test Files  1 passed (1)
      Tests  32 passed (32)
   Start at  23:20:48
   Duration  1.26s (transform 220ms, setup 0ms, import 450ms, tests 377ms, environment 0ms)
```

期待結果: 手順1 が exit 0、failed 0、skipped 0

### 手順2

テスト名一覧を確認するため `--reporter=verbose` を付けて再実行した。

コマンド:
```
pnpm test:integration:cf packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts --reporter=verbose
```

exit code: `0`

実際の出力（テスト名一覧全文）:
```
$ vitest run --config vitest.config.integration.ts packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts --reporter=verbose

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_016GHoMZ7FJBB3MJjwaTtAB2

 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > writes the document, its first revision and its links in one go 25ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > indexes the document and names it on each source memo's entry 12ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > creates a document that cites nothing 6ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > records「作成」when the reason is omitted 6ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > records「作成」when the reason is whitespace only 6ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > records「作成」when the reason is omitted by an AI client 7ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > collapses a memo cited twice into one link 11ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > writes under an archived topic 7ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > accepts a body of exactly 400,000 four-byte code points 87ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > accepts an empty body 7ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > accepts a 200-character title 5ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > accepts a 200-character change reason 6ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > refuses a 400,001-character body and writes nothing 11ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > refuses an empty title and writes nothing 7ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > refuses a whitespace-only title and writes nothing 7ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > refuses a multiline title and writes nothing 7ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > refuses a 201-character title and writes nothing 6ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > refuses a multiline change reason and writes nothing 8ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > refuses a 201-character change reason and writes nothing 7ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > refuses a topic that is not there 6ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > refuses a topic that is in the trash 6ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > refuses a topic that belongs to somebody else 12ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > refuses a citation that is absent and writes nothing 16ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > refuses a citation that is in the trash and writes nothing 11ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > refuses a citation that belongs to somebody else 11ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > refuses a blank memo id as a value violation 5ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > advances the topic's version, restamps it, and leaves its content alone 11ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > spends the topic's version, so a writer holding the older token loses 7ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > serialises with updateTopic and stacks the topic's version 10ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > stacks the topic's version when both are dispatched at once 8ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > records an AI client as the author when one asked 8ms
 ✓ |durable-objects| packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts > createDocument > rolls the whole unit of work back when the links cannot be written 13ms

 Test Files  1 passed (1)
      Tests  32 passed (32)
   Start at  23:21:02
   Duration  1.25s (transform 227ms, setup 0ms, import 444ms, tests 363ms, environment 0ms)
```

期待結果: テスト名に `400,000` と `400,001` が現れる（`1,000,000` / `1,000,001` は現れない）。
観測: `accepts a body of exactly 400,000 four-byte code points` と `refuses a 400,001-character body and writes nothing` が出現。`1,000,000` / `1,000,001` を含むテスト名は無い。

### 手順3

コマンド:
```
git grep -n 'search_entries' -- packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts
```

exit code: `0`

実際の出力:
```
packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts:69:          "SELECT body FROM search_entries WHERE id = ?",
packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts:302:  // the writes into `documents`, `document_revisions` and `search_entries`
packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts:338:    // about `search_entries`: its body is stored normalised, and a code
```

該当箇所の前後の文脈（69行目付近と300〜345行目付近を転記）:
```
/** The body the search projection holds for one entry, normalised. */
async function searchEntryBodyOf(userId: string, id: string): Promise<string> {
  return inUserDataStorage(
    userId,
    (storage) =>
      storage.sql
        .exec<{ body: string }>(
          "SELECT body FROM search_entries WHERE id = ?",
          id,
        )
        .toArray()[0]?.body ?? "",
  );
}
```
```
  // TC-createDocument-008. The character is U+20BB7, four bytes in UTF-8 —
  // the worst case the maximum was worked back from. What this confirms is
  // that the domain accepts a body at the ceiling in that encoding and that
  // the writes into `documents`, `document_revisions` and `search_entries`
  // complete in the one transaction, the ~1.6 MB body reaching SQLite as a
  // single bind value in a single statement. **It is not a net under the
  // byte arithmetic**: the development runtime does not enforce the
  // documented 2 MB per row — `SQLITE_TOOBIG` appears only at ≈2.2 MB — so
  // no assertion here can fail on a row-size overrun. The three rows the
  // one transaction writes are all checked, because the body is copied into
  // every one of them.
  it("accepts a body of exactly 400,000 four-byte code points", async () => {
    const { container, userId, topicId } = await withTopic();
    const body = "𠮷".repeat(400_000);

    const created = await createDocument({
      container,
      input: {
        userId,
        actor: userActor(userId),
        topicId,
        title: "長文",
        body,
        sourceMemoIds: [],
      },
    });

    // `.length` counts UTF-16 code units and would read 800,000 here; the
    // bound is code points.
    expect(
      codePointLength((await documentRowOf(userId, created.id))?.body ?? ""),
    ).toBe(400_000);
    expect(
      codePointLength(
        (await revisionRowsOf(userId, created.id))[0]?.body ?? "",
      ),
    ).toBe(400_000);
    // `𠮷` does not expand under NFKC, so the projection row happens to fit
    // at this length. That is a property of this input, not a guarantee
    // about `search_entries`: its body is stored normalised, and a code
    // point that expands under NFKC puts that row past the row cap while
    // the two above stay inside it (Issue #107).
    expect(codePointLength(await searchEntryBodyOf(userId, created.id))).toBe(
      400_000,
    );
  });
```

期待結果: 1件以上ヒットし、`search_entries` の assertion とその限界コメントの両方が出力に含まれる。
観測: 3件ヒット。`SELECT ... FROM search_entries` の assertion 用ヘルパー、`search_entries` を含む複数コメント（限界コメント "Issue #107" 含む）が確認できる。

---

## 確認項目 5: ドメイン定数だけを動かすと 3 ファイルが red になる

### 手順1（green の確認）

コマンド1: `pnpm test:unit packages/core/src/domain/knowledge/__tests__/valueObject.test.ts`
exit code: `0`
出力末尾:
```
 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_016GHoMZ7FJBB3MJjwaTtAB2


 Test Files  1 passed (1)
      Tests  41 passed (41)
   Start at  23:21:22
   Duration  155ms (transform 32ms, setup 0ms, import 44ms, tests 14ms, environment 0ms)
```

コマンド2: `pnpm test:unit apps/web/app/components/document/__tests__/schema.test.ts`
exit code: `0`
出力末尾:
```
 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_016GHoMZ7FJBB3MJjwaTtAB2


 Test Files  1 passed (1)
      Tests  14 passed (14)
   Start at  23:21:22
   Duration  175ms (transform 39ms, setup 0ms, import 82ms, tests 4ms, environment 0ms)
```

コマンド3: `pnpm test:unit apps/web/app/presentation/__tests__/errorDisplay.test.ts`
exit code: `0`
出力末尾:
```
 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_016GHoMZ7FJBB3MJjwaTtAB2


 Test Files  1 passed (1)
      Tests  43 passed (43)
   Start at  23:21:23
   Duration  186ms (transform 53ms, setup 0ms, import 79ms, tests 11ms, environment 0ms)
```

期待結果: 3コマンドすべて exit 0。
観測: すべて exit 0、failed 0。

### 手順2（書き換え）

Edit ツールで `packages/core/src/domain/knowledge/valueObject.ts` の
```
export const DOCUMENT_BODY_MAX_CODE_POINTS = 400_000;
```
を
```
export const DOCUMENT_BODY_MAX_CODE_POINTS = 400_001;
```
に書き換えて保存した（他のコードは触っていない）。

### 手順3（red の確認）

コマンド1: `pnpm test:unit packages/core/src/domain/knowledge/__tests__/valueObject.test.ts`
exit code: `1`
出力末尾:
```
     23|   throw new Error("expected the factory to reject");
       |         ^
     24| }
     25|
 ❯ packages/core/src/domain/knowledge/__tests__/valueObject.test.ts:211:12

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯


 Test Files  1 failed (1)
      Tests  1 failed | 40 passed (41)
   Start at  23:21:44
   Duration  162ms (transform 30ms, setup 0ms, import 41ms, tests 15ms, environment 0ms)

[ELIFECYCLE] Command failed with exit code 1.
```

コマンド2: `pnpm test:unit apps/web/app/components/document/__tests__/schema.test.ts`
exit code: `1`
出力末尾:
```
     95|   it("holds the body ceiling at four times the domain's bound", () => {
     96|     expect(DOCUMENT_BODY_MAX_LENGTH).toBe(DOCUMENT_BODY_MAX_CODE_POINT…
       |                                      ^
     97|   });
     98|

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯


 Test Files  1 failed (1)
      Tests  1 failed | 13 passed (14)
   Start at  23:21:45
   Duration  183ms (transform 40ms, setup 0ms, import 83ms, tests 7ms, environment 0ms)

[ELIFECYCLE] Command failed with exit code 1.
```

コマンド3: `pnpm test:unit apps/web/app/presentation/__tests__/errorDisplay.test.ts`
exit code: `1`
出力末尾:
```
    507|
    508|       expect(rendered).toBe(expected);
       |                        ^
    509|       expect(rendered).not.toMatch(/[A-Za-z]/);
    510|     },

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[2/2]⎯


 Test Files  1 failed (1)
      Tests  2 failed | 41 passed (43)
   Start at  23:21:46
   Duration  185ms (transform 50ms, setup 0ms, import 75ms, tests 15ms, environment 0ms)

[ELIFECYCLE] Command failed with exit code 1.
```

期待結果: 3コマンドすべてが exit 1（failed ≥ 1）。
観測: コマンド1 exit 1・failed 1、コマンド2 exit 1・failed 1、コマンド3 exit 1・failed 2。

### 手順4（書き戻し）

Edit ツールで `DOCUMENT_BODY_MAX_CODE_POINTS = 400_001;` を `DOCUMENT_BODY_MAX_CODE_POINTS = 400_000;` に書き戻した（`git checkout` は使用していない）。

### 手順5

コマンド:
```
git status --porcelain packages/core/src/domain/knowledge/valueObject.ts
```

exit code: `0`

実際の出力: （空。出力なし）

期待結果: 出力が空。
観測: 一致（出力なし）。

---

## 確認項目 6: 新しい数字が spec とコードに実際に入っている（存在側）

### 手順1

コマンド:
```
git grep -n '400[,_]\?00[01]' -- spec packages apps
```

exit code: `0`

実際の出力（全文）:
```
apps/web/app/components/document/schema.ts:12: * break, at most 200 / 400,000 code points) belong to `DocumentTitle` and
apps/web/app/components/documentEdit/DocumentEditorBoard/action.ts:27: * was just sent — up to 400,000 code points — and the caller navigates by
apps/web/app/components/timeline/__tests__/format.test.ts:100:    const window = 86_400_000;
apps/web/app/components/timeline/format.ts:51:const DAY_MS = 86_400_000;
apps/web/app/presentation/__tests__/errorDisplay.test.ts:257:        message: "Document body exceeds maximum length (400000)",
apps/web/app/presentation/__tests__/errorDisplay.test.ts:484:      () => DocumentBody.create("あ".repeat(400_001)),
apps/web/app/presentation/errorDisplay.ts:63:      return "本文は400,000文字以内で入力してください";
packages/core/src/adapters/cloudflare/stores/__tests__/documentRepository.integration.test.ts:97:    trashed ? NOW.getTime() + 86_400_000 : null,
packages/core/src/adapters/cloudflare/stores/__tests__/memoRepository.integration.test.ts:61:    now + 30 * 86_400_000,
packages/core/src/adapters/cloudflare/stores/__tests__/memoRepository.integration.test.ts:187:    status === "trashed" ? at + 86_400_000 : null,
packages/core/src/adapters/cloudflare/stores/__tests__/memoRepository.integration.test.ts:510:      const purgeAfter = new Date(NOW.getTime() + 30 * 86_400_000);
packages/core/src/adapters/cloudflare/stores/__tests__/topicRepository.integration.test.ts:68:    at + 30 * 86_400_000,
packages/core/src/adapters/cloudflare/stores/documentRepository.ts:113: * re-validates as much as 1.6 MB per row — 400,000 code points at the
packages/core/src/adapters/cloudflare/stores/memoRepository.ts:83:const DAY_MS = 86_400_000;
packages/core/src/application/delivery/tuning.ts:249:  publishedRetentionMs: 86_400_000,
packages/core/src/application/delivery/tuning.ts:250:  doneRetentionMs: 86_400_000,
packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts:310:  it("accepts a body of exactly 400,000 four-byte code points", async () => {
packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts:312:    const body = "𠮷".repeat(400_000);
packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts:330:    ).toBe(400_000);
packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts:335:    ).toBe(400_000);
packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts:342:      400_000,
packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts:377:      "a 400,001-character body",
packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts:378:      { title: "覚書", body: "あ".repeat(400_001) },
packages/core/src/application/knowledge/__tests__/helpers.ts:72:      trashed ? AT.getTime() + 86_400_000 : null,
packages/core/src/application/knowledge/__tests__/helpers.ts:101:      trashed ? postedAt + 86_400_000 : null,
packages/core/src/application/knowledge/__tests__/helpers.ts:157:      now + 30 * 86_400_000,
packages/core/src/application/knowledge/__tests__/helpers.ts:338:      now + 30 * 86_400_000,
packages/core/src/application/memo/__tests__/getTimeline.integration.test.ts:21:const DAY = 86_400_000;
packages/core/src/application/memo/__tests__/helpers.ts:118:      now + 30 * 86_400_000,
packages/core/src/application/memo/__tests__/jumpToDate.integration.test.ts:17:const DAY = 86_400_000;
packages/core/src/application/memo/__tests__/showMemoInTimeline.integration.test.ts:18:const DAY = 86_400_000;
packages/core/src/domain/knowledge/__tests__/entity.test.ts:275:    ["an over-long body", { body: "あ".repeat(400_001) }],
packages/core/src/domain/knowledge/__tests__/valueObject.test.ts:209:  it("accepts exactly 400,000 code points and refuses 400,001", () => {
packages/core/src/domain/knowledge/__tests__/valueObject.test.ts:210:    expect(DocumentBody.create("あ".repeat(400_000))).toHaveLength(400_000);
packages/core/src/domain/knowledge/__tests__/valueObject.test.ts:211:    expect(codeOf(() => DocumentBody.create("あ".repeat(400_001)))).toBe(
packages/core/src/domain/knowledge/valueObject.ts:36:export const DOCUMENT_BODY_MAX_CODE_POINTS = 400_000;
packages/core/src/domain/memo/__tests__/entity.test.ts:146:  const PURGE_AFTER = new Date(NOW.getTime() + 30 * 86_400_000);
spec/database/index.md:287:| `body` | TEXT | NOT NULL。空文字可・**400,000 文字以下**は VO で検証（下の「本文上限のバイト予算」） |
spec/database/index.md:325:`DocumentBody` の 400,000 コードポイントという上限は、1 行の予算（「物理境界」の単位の読み方により 2,000,000 バイト）から逆算した値である。**逆算を拘束するのは本文以外が最も重い `document_revisions` の行**であり、`documents` の行ではない。
spec/database/index.md:339:採用値 400,000 → 最悪 400,000 × 4 + 2,149 = 1,602,149 バイト = 予算の 80.1%
spec/database/index.md:352:**前提**: この値を**下げる**変更は保存済みの行に対して破壊的である（読み取りも削除も `DocumentBody.create` を通る）。400,000 への引き下げは「それを超える行を持つ Durable Object が存在しない」という前提の上に立つ。**その根拠は、上限を超える行を書けた配備の形跡がリポジトリの中に無いことである** — Pulumi のスタック設定はコミットされる運用でありながら 4 本とも `accountId` が `REPLACE_WITH_CF_ACCOUNT_ID` のまま（`zoneName` を持つものは `example.com` のまま）で、どのスタックも実アカウントに構成されていない。ローカル開発の DO データ（`.wrangler/state`）は破棄可能なので残らない。**この根拠は「リポジトリの中に形跡が無い」までしか言えないという限界を持つ** — 描画済みの wrangler config も Pulumi の state もリポジトリの外にあるので（前者はルートの `.gitignore` が無視し、配備済みでも同じく「無い」）、配備の不存在は証明できない。**前提が破れたことの signal と直し方は [ADR-007](../adr/007-rehydration-revalidates-stored-rows.md) が持つ**。
spec/database/index.md:364:| `body` | TEXT | NOT NULL。当時の本文の全文スナップショット。**`documents.body` と同じ 400,000 文字上限が効く**（`### documents`「本文上限のバイト予算」。逆算を拘束するのはこの行である） |
spec/domains/knowledge.md:80:- バリデーション: 空文字を許容（書きかけのドキュメントは正当な状態）、**400,000 文字以内**（コードポイント数で数える）
spec/domains/trash.md:176:    new Date(trashedAt.getTime() + retentionDays * 86_400_000),
spec/inventory/domain.md:97:| DOM-knowledge-008 | DocumentBody 値オブジェクト | spec/domains/knowledge.md#DocumentBody | 空文字許容・400,000文字以内（DocumentBodyTooLong）。構文解釈しない |
spec/inventory/test.md:276:| TC-createDocument-008 | 本文 400,000 文字境界 | spec/testcases/knowledge/createDocument.md#L14 | 上限ちょうどで正常作成されれば PASS |
spec/inventory/test.md:277:| TC-createDocument-009 | 本文 400,001 文字 | spec/testcases/knowledge/createDocument.md#L15 | BusinessRuleError(DocumentBodyTooLong)・非作成なら PASS |
spec/inventory/test.md:331:| TC-editDocument-012 | 本文上限境界 | spec/testcases/knowledge/editDocument.md#L18 | 400,000 文字は正常・400,001 文字は DocumentBodyTooLong なら PASS |
spec/manual-tests/document.md:34:  - 400,000文字ちょうど / 400,001文字のテキストファイル（ドキュメント本文用。例: `python3 -c "print('あ' * 400000, end='')" > body_max.txt` で生成し、コピー＆ペーストで入力する）
spec/manual-tests/document.md:520:## TC-39: 本文の文字数境界（400,000 / 400,001 文字）
spec/manual-tests/document.md:523:**目的**: DocumentBody の上限400,000文字の境界を検証する
spec/manual-tests/document.md:525:前提: 事前準備で生成した 400,000 文字 / 400,001 文字のテキストファイルを使用する。
spec/manual-tests/document.md:529:| 1 | P-08 ドキュメント（`本文なしドキュメント`）で「編集」を選び、本文欄に400,000文字ちょうどのテキストを貼り付けて保存する | 正常に保存される |
spec/manual-tests/document.md:530:| 2 | 再度「編集」を選び、本文欄の全文を400,001文字のテキストに置き換えて保存する | 保存されず、文字数超過のエラーが表示される。入力内容は保持されリトライ可能な状態になる |
spec/testcases/knowledge/createDocument.md:14:| `active` トピックが存在する | `body` をちょうど 400,000 文字で作成する | 正常に作成される（境界値: 最大長ちょうどは許容） | |
spec/testcases/knowledge/createDocument.md:15:| `active` トピックが存在する | `body` を 400,001 文字で作成する | `BusinessRuleError(DocumentBodyTooLong)`。ドキュメントは作成されない | |
spec/testcases/knowledge/editDocument.md:18:| active ドキュメントが存在する | `body` をちょうど 400,000 文字 / 400,001 文字で保存する | 前者は正常、後者は `BusinessRuleError(DocumentBodyTooLong)`（境界値） | |
spec/testcases/knowledge/editDocumentByAi.md:23:| 本文が上限近くの active ドキュメントが存在する | 適用結果が 400,001 文字になるパッチで編集する | 適用結果の `DocumentBody.create` で `BusinessRuleError(DocumentBodyTooLong)`（境界値） | |
spec/testcases/knowledge/editDocumentByAi.md:24:| active ドキュメントが存在する | `mode: "replaceAll"`, `body` を 400,001 文字で編集する | `BusinessRuleError(DocumentBodyTooLong)` | |
spec/usecases/knowledge.md:297:| `body` | `string` | 必須 | `DocumentBody` の規則（空文字可、400,000 文字以内）はドメインで検証 |
spec/usecases/knowledge.md:593:ドキュメントのリビジョン履歴一覧（誰が・いつ・なぜ。S-DT-06）。AI クライアントの編集はクライアント名と変更理由で確認できる。**一覧はメタデータのみで全文スナップショットを含めない**（`DocumentBody` は最大 400,000 文字であり、リビジョン数 × 全文の一覧応答は現実的でない）。全文が要るのは差分表示（`diffDocumentRevisions`）とロールバック確認であり、それぞれのユースケースで取得する。memo 側の `listMemoRevisions` / `diffMemoRevisions` と同じ分割・同じ責務配置。
```

期待結果: 下記の全ファイルが1件以上現れる —
`spec/domains/knowledge.md` / `spec/database/index.md` / `spec/usecases/knowledge.md` / `spec/testcases/knowledge/createDocument.md` / `spec/testcases/knowledge/editDocument.md` / `spec/testcases/knowledge/editDocumentByAi.md` / `spec/inventory/domain.md` / `spec/inventory/test.md` / `spec/manual-tests/document.md` / `packages/core/src/domain/knowledge/valueObject.ts` / `apps/web/app/presentation/errorDisplay.ts` / `apps/web/app/components/documentEdit/DocumentEditorBoard/action.ts`
観測: 上記12ファイルすべてが出力に現れている。

### 手順2

コマンド1:
```
git grep -n 'spec/database/index.md#documents' -- spec/domains/memo.md
```
exit code: `1`
実際の出力: （空。ヒットなし）

コマンド2:
```
git grep -n '40,000\|40_000' -- spec/domains/memo.md
```
exit code: `1`
実際の出力: （空。ヒットなし）

期待結果: 1本目が1件ヒット、2本目はヒットなし。
観測: 1本目・2本目とも exit 1 でヒットなし（1本目も含めてヒットなし）。

参考（同ファイル内の関連記述、git grep 対象文字列と完全一致しないため上記コマンドではヒットしなかったもの）:
```
223:  - **上限長**: **10,000 文字**（Unicode コードポイント数）を超えたら `BusinessRuleError(MemoErrorCode.BodyTooLong)`。メモは「アトム」であり長大な文書はドキュメントの領分、という位置づけを上限で表現する。この値の由来は製品上の位置づけであって行サイズではない。同じ逆算（[database/index.md](../database/index.md)「### documents / 本文上限のバイト予算」）を `memos` / `memo_revisions` に当てると、この上限ちょうどの本文を持つ行は 1 行の予算のごく一部にしか届かず、**行サイズはこの値の制約にならない**
```

#### 再実行（手順書修正後）

`.thread/101/testing.md` のコマンド1を、リンク表記の揺れに強いパターン（ファイル名 + 節名）に修正したうえで再実行した。

コマンド1:
```
git grep -n 'database/index.md.*本文上限のバイト予算' -- spec/domains/memo.md
```
exit code: `0`
実際の出力:
```
spec/domains/memo.md:223:  - **上限長**: **10,000 文字**（Unicode コードポイント数）を超えたら `BusinessRuleError(MemoErrorCode.BodyTooLong)`。メモは「アトム」であり長大な文書はドキュメントの領分、という位置づけを上限で表現する。この値の由来は製品上の位置づけであって行サイズではない。同じ逆算（[database/index.md](../database/index.md)「### documents / 本文上限のバイト予算」）を `memos` / `memo_revisions` に当てると、この上限ちょうどの本文を持つ行は 1 行の予算のごく一部にしか届かず、**行サイズはこの値の制約にならない**
```

コマンド2（変更なし。再実行）:
```
git grep -n '40,000\|40_000' -- spec/domains/memo.md
```
exit code: `1`
実際の出力: （空。ヒットなし）

観測: 1本目が1件（L223）ヒット、2本目はヒットなし。spec 本体を読んだ結果、L223 は逆算への参照を持ちバイト計算を再掲していないため、要件そのものは修正前から満たされていた。ヒットしなかったのは手順書側の grep パターンが旧リテラル `spec/database/index.md#documents` のままだったことによる。

### 手順3

コマンド1:
```
git grep -n '1\.6 MB\|1,602,149' -- packages/core/src/adapters/cloudflare/stores/documentRepository.ts
```
exit code: `0`
実際の出力:
```
packages/core/src/adapters/cloudflare/stores/documentRepository.ts:113: * re-validates as much as 1.6 MB per row — 400,000 code points at the
```

コマンド2:
```
git grep -n 'findByIdIncludingTrashed' -- packages/core/src/adapters/cloudflare/stores/documentRepository.ts
```
exit code: `0`
実際の出力:
```
packages/core/src/adapters/cloudflare/stores/documentRepository.ts:117: * `findByIdIncludingTrashed`, which that same source trail already calls
packages/core/src/adapters/cloudflare/stores/documentRepository.ts:449:    findByIdIncludingTrashed: (id: DocumentId): Versioned<Document> | null =>
```

該当箇所の文脈（105〜125行目）:
```
/**
 * `documents` + `document_revisions` + `source_links`, and the search
 * projection maintained with them.
 *
 * **Limit: every document comes back whole, `body` included.** The port
 * returns `ActiveDocument`, and a document is not a document without its
 * body, so a topic listing that only prints titles still reads and
 * re-validates as much as 1.6 MB per row — 400,000 code points at the
 * worst case of four bytes each. `listByIdsIncludingTrashed` is on the
 * same terms, which puts the cost on every timeline page that draws a
 * source trail out of nothing but titles, and so is
 * `findByIdIncludingTrashed`, which that same source trail already calls
 * to decide the document's existence and which a hard delete out of the
 * trash will call to re-read its target for an OCC token (the path
 * `spec/usecases/trash.md` lays out; those trash usecases are not
 * implemented yet). Narrowing it would mean a projection type of its own
 * and a port contract to carry it; issue #98 tracks that.
```

期待結果: 1本目が1件以上ヒット、2本目のヒット行に「`spec/usecases/trash.md` が定める経路。ユースケースは未実装」の趣旨が含まれる。
観測: 1本目1件ヒット。2本目周辺のコメントに `spec/usecases/trash.md` lays out; those trash usecases are not implemented yet` という趣旨の記述を確認。

spec/inventory/test.md の L276 / L277 / L331（行番号込み）:
```
276:| TC-createDocument-008 | 本文 400,000 文字境界 | spec/testcases/knowledge/createDocument.md#L14 | 上限ちょうどで正常作成されれば PASS |
277:| TC-createDocument-009 | 本文 400,001 文字 | spec/testcases/knowledge/createDocument.md#L15 | BusinessRuleError(DocumentBodyTooLong)・非作成なら PASS |
331:| TC-editDocument-012 | 本文上限境界 | spec/testcases/knowledge/editDocument.md#L18 | 400,000 文字は正常・400,001 文字は DocumentBodyTooLong なら PASS |
```
観測: 3行すべてヒット。

---

## 確認項目 7: バイト予算・単位解釈・保証の限界 4 箇所が spec に入っている

### 手順1

コマンド:
```
git grep -n '2,000,000' -- spec/database/index.md
```
exit code: `0`

実際の出力:
```
spec/database/index.md:23:- **単位の読み方**: 本ファイルを通じて「2 MB/行」は **2,000,000 バイト**、「100 KB/文」は **100,000 バイト**（いずれも decimal）として読む。Cloudflare の公開ドキュメントも CLAUDE.md「Storage limits」も単位を明示しないので、逆算が上限超過の入力を「安全」と宣言しない側へ倒す。**この解釈は本ファイル内の他の 2 MB 記述にも及ぶ**（`outbox_events.payload` / `jobs.payload`）。**実測では、この 2 MB/行は開発ランタイム（Miniflare 上の DO SQLite）では強制されない** — 2,000,000 バイトの行も 2,097,152 バイトの行も書き込めてしまい、実際に落ちるのは SQLite 自身のレコード長上限（`SQLITE_TOOBIG`）で、閾値は行あたり約 2,200,000 バイトである。したがって実測は decimal / binary のどちらも裏づけず、安全側の decimal 解釈を採る。**行サイズの一次的な保証は逆算の側にあり、テストは網ではない**。
spec/database/index.md:325:`DocumentBody` の 400,000 コードポイントという上限は、1 行の予算（「物理境界」の単位の読み方により 2,000,000 バイト）から逆算した値である。**逆算を拘束するのは本文以外が最も重い `document_revisions` の行**であり、`documents` の行ではない。
spec/database/index.md:337:2,000,000 − 2,149 = 1,997,851
```

ヒット行（23行目）の前後5行（18〜28行目）:
```
- **テナント分離の保証は列条件ではなく到達可能性による**（domains/index.md「テナント分離」）。同じ User Data DO の中に他ユーザーの行は原理的に存在せず、他ユーザーの DO stub を得る経路も存在しない。**したがってどのテーブルも `user_id` 列を持たず、複合インデックスの先頭に `user_id` を置くこともしない**（唯一 `credential_mappings.user_id` だけは例外だが、それは分離のための述語ではなくクレデンシャルから `userId` への**写像そのもの**である）
  - **`outbox_events` も `user_id` 列を持たない。ただし配送メッセージは宛先 DO の routing key を運ぶ** — DO の識別子が DO の外へ出る唯一の点である。Queue メッセージが運ぶ routing key は、**発行元 DO 自身の locator** である（Identity Directory では `_meta.self_locator` と同じ `dir:g{世代}:b{番号}` の bucket 名。多数の利用者で共有される粒度なので個人を指さない）。**クレデンシャル単位の内部キー（canonical の全長 HMAC）は載せない** — 窓で切れない仮名になり、`aggregate_id`（窓キー）を外した理由（DLQ 上での宛先相関）をそのまま無効化する（async/index.md「payload と `terminal_reason` の衛生規則」）
- 自分の `userId` は `_meta.self_locator` に1行だけ持つ。用途はエクスポートのヘッダ・移送と検証・DO 名が使えない経路のフォールバックに限り、**行データの絞り込みには使わない**
- 1 DO あたりのストレージ上限は 10 GB で、**本体と FTS5 インデックスの合計**で見る（requirements 5.3）。**`outbox_events` と `reset_request_windows` も同じ 10 GB に算入する**（前者は保持期間ぶんの `published` 行と `quarantined` 行を、後者は掃除されるまでの窓行を抱える）。**ただし「保持期間ぶんの `published` 行」は上限ではない** — prune はジョブランナーの起動末尾でしか走らないので、**終端行しか残っていない DO は定義上 `deleteAlarm()` 済みで起床せず、保持期間を過ぎた `published` 行が次の投入まで残る**（実効的な露出窓の上限は async/index.md「呼び出しガード」が持つ）。**`quarantined` の行は prune の対象外であり、自動では減らない** — 減らす手段は operator 経路の再駆動と明示削除だけである（`outbox_events` の節 / 「operator 専用 maintenance 経路」）。**`jobs` の `poison` 行も同じ扱いで算入する**（prune の対象は `done` だけである。`jobs` の prune の項 / [recovery/index.md](../recovery/index.md)）。逼迫時は書き込みだけが失敗し読みと削除は通るので、導線は「ゴミ箱を空にする / エクスポートして削除する」が生きる。**ただしこれは保存済みの行が現行の不変条件を満たすことを前提にする** — 値オブジェクトの上限を下げた後に残った超過行は読みでも削除でも `SystemError(DataIntegrityError)` になり（削除は消去の直前に対象を取り直すため）、この2つの導線が**両方とも**塞がる（`### documents`「本文上限のバイト予算」／[ADR-007](../adr/007-rehydration-revalidates-stored-rows.md)）
- **単位の読み方**: 本ファイルを通じて「2 MB/行」は **2,000,000 バイト**、「100 KB/文」は **100,000 バイト**（いずれも decimal）として読む。Cloudflare の公開ドキュメントも CLAUDE.md「Storage limits」も単位を明示しないので、逆算が上限超過の入力を「安全」と宣言しない側へ倒す。**この解釈は本ファイル内の他の 2 MB 記述にも及ぶ**（`outbox_events.payload` / `jobs.payload`）。**実測では、この 2 MB/行は開発ランタイム（Miniflare 上の DO SQLite）では強制されない** — 2,000,000 バイトの行も 2,097,152 バイトの行も書き込めてしまい、実際に落ちるのは SQLite 自身のレコード長上限（`SQLITE_TOOBIG`）で、閾値は行あたり約 2,200,000 バイトである。したがって実測は decimal / binary のどちらも裏づけず、安全側の decimal 解釈を採る。**行サイズの一次的な保証は逆算の側にあり、テストは網ではない**。

## 共通方針
```

期待結果: 「物理境界」の節に 2,000,000 の1文があり、その文が `outbox_events.payload` の「2 MB/行」にも同じ解釈が及ぶ旨を含む。
観測: 23行目の「単位の読み方」の文に `outbox_events.payload` / `jobs.payload` にも解釈が及ぶ旨の記述を確認（見出し「## 共通方針」の直前にあり、物理境界の節の一部）。

### 手順2

コマンド:
```
git grep -n '499,462\|2,149' -- spec/database/index.md
```
exit code: `0`

実際の出力:
```
spec/database/index.md:332:| `document_revisions` | 約 2,149 | `title` 800 + `change_reason` 200 文字 × 4 = 800 + `actor_client_name` 100 文字 × 4 = 400 + ID 群 3 本（`id` / `document_id` / `actor_connection_id`）× 36 = 108 + INTEGER 列 2 本（`revision_number` / `created_at`）× 8 = 16 + `actor_type` 最大 9（`'ai_client'`）+ ヘッダ 16 |
spec/database/index.md:337:2,000,000 − 2,149 = 1,997,851
spec/database/index.md:338:1,997,851 ÷ 4（最悪ケース: 1 コードポイント 4 バイト）= 499,462 コードポイント（算術上の天井）
spec/database/index.md:339:採用値 400,000 → 最悪 400,000 × 4 + 2,149 = 1,602,149 バイト = 予算の 80.1%
```

節の確認（見出し行の抜粋）:
```
278:### documents
...
323:#### 本文上限のバイト予算
...
354:### document_revisions
```

期待結果: `### documents` 配下の「本文上限のバイト予算」小節に1件以上ヒット。
観測: 332・337・338・339行目がヒットし、いずれも278行目の `### documents` 〜 323行目の `#### 本文上限のバイト予算` 〜 354行目の `### document_revisions` の間に位置する。

### 手順3

コマンド1:
```
git grep -n 'NFKC' -- spec/database/index.md
```
exit code: `0`
実際の出力:
```
spec/database/index.md:345:2. `search_entries` の NFKC 膨張（下の限界の1文）— **1 と 3 がゼロのときに限り** 約 1.24 倍まで吸収する
spec/database/index.md:348:したがって「予備があるから列を足してよい」と「予備があるから NFKC 膨張は大丈夫」を同時に主張することはできない。
spec/database/index.md:350:**限界**: この上限が行サイズについて保証するのは `documents` と `document_revisions` の行である。`search_entries.body` は NFKC 正規化後の値を持ち、1 コードポイントが最大 18 コードポイントへ展開する入力ではこの逆算が成り立たない。**この行を押さえる手当ては検索 projection 側の切り詰めであり、別途決定する。**
spec/database/index.md:418:| `title` | TEXT | NOT NULL。ドキュメントのタイトル。メモは空文字（タイトルを持たない）。**NFKC 正規化 + trim 済みの値**を入れる |
spec/database/index.md:419:| `body` | TEXT | NOT NULL。本文。**NFKC 正規化 + trim 済みの値**を入れる。**この列は正規化後の値を持つため、`### documents`「本文上限のバイト予算」が与える行サイズの保証の外である** |
spec/database/index.md:871:- **正規化（NFKC）— 自前の処理なので裏付けは不要。** インデックス側とクエリ側の**両方**で NFKC 正規化 + `trim()` を通す。全角・半角、合成済み文字と結合文字列の差が検索に響かなくなる
```
見出しの位置: 345・348・350行目は `### documents`（278）配下の「本文上限のバイト予算」（323）節内。418・419行目は `### search_entries`（406）の `body` 列。

コマンド2:
```
git grep -n 'DataIntegrityError' -- spec/database/index.md
```
exit code: `0`
実際の出力:
```
spec/database/index.md:22:- 1 DO あたりのストレージ上限は 10 GB で、**本体と FTS5 インデックスの合計**で見る（requirements 5.3）。**`outbox_events` と `reset_request_windows` も同じ 10 GB に算入する**（前者は保持期間ぶんの `published` 行と `quarantined` 行を、後者は掃除されるまでの窓行を抱える）。**ただし「保持期間ぶんの `published` 行」は上限ではない** — prune はジョブランナーの起動末尾でしか走らないので、**終端行しか残っていない DO は定義上 `deleteAlarm()` 済みで起床せず、保持期間を過ぎた `published` 行が次の投入まで残る**（実効的な露出窓の上限は async/index.md「呼び出しガード」が持つ）。**`quarantined` の行は prune の対象外であり、自動では減らない** — 減らす手段は operator 経路の再駆動と明示削除だけである（`outbox_events` の節 / 「operator 専用 maintenance 経路」）。**`jobs` の `poison` 行も同じ扱いで算入する**（prune の対象は `done` だけである。`jobs` の prune の項 / [recovery/index.md](../recovery/index.md)）。逼迫時は書き込みだけが失敗し読みと削除は通るので、導線は「ゴミ箱を空にする / エクスポートして削除する」が生きる。**ただしこれは保存済みの行が現行の不変条件を満たすことを前提にする** — 値オブジェクトの上限を下げた後に残った超過行は読みでも削除でも `SystemError(DataIntegrityError)` になり（削除は消去の直前に対象を取り直すため）、この2つの導線が**両方とも**塞がる（`### documents`「本文上限のバイト予算」／[ADR-007](../adr/007-rehydration-revalidates-stored-rows.md)）
```
観測: 「ゴミ箱を空にする / エクスポートして削除する」を含む行（22行目）の中に `SystemError(DataIntegrityError)` が限界の1句として現れている。

コマンド3:
```
git grep -n 'search_entries' -- packages/core/src/domain/knowledge/valueObject.ts
```
exit code: `0`
実際の出力:
```
packages/core/src/domain/knowledge/valueObject.ts:233: * not the search projection.** `search_entries.body` holds the body after
```
該当箇所の文脈（220〜245行目）:
```
/**
 * A document's body — structured text the domain never parses.
 *
 * The empty string is accepted: a document that has been created and not
 * yet written is a legitimate state. The value is stored verbatim, since
 * leading and trailing whitespace can be part of the markup.
 *
 * The maximum counts code points and is worked back from the Durable
 * Object's 2 MB row cap at the worst case of four bytes per code point;
 * `spec/database/index.md#documents`「本文上限のバイト予算」 carries the
 * arithmetic and the reserve it leaves.
 *
 * **Limit: the rows it guarantees are `documents` and `document_revisions`,
 * not the search projection.** `search_entries.body` holds the body after
 * NFKC normalisation, which expands one code point into as many as
 * eighteen, so that row can still reach the platform's limit and surface as
 * `SystemError(DatabaseError)` from the write. Issue #107 tracks bounding
 * it, by truncating the normalised body on the projection side.
 *
 * **Lowering this value is destructive to rows already stored.** The
 * maximum runs on reads too — `Document.reconstruct` rebuilds the body
 * through {@link DocumentBody.create} — and on deletes, since a hard delete
 * re-reads its target for an OCC token first. A row past the new maximum
 * can therefore neither be read nor thrown away.
 *
 * **Signal that this value's premise has broken**: a
```
観測: `DocumentBody` の JSDoc に1件ヒットし、近傍（236行目）に `Issue #107 tracks bounding it` という `#` + 数字の記述がある。

期待結果: 1本目が `### documents` の予算の節と `### search_entries` の `body` 列の両方を含む。2本目が「物理境界」の復旧導線の保証文に限界1句として現れる。3本目が `DocumentBody` の JSDoc に1件以上ヒットし、その行または近傍に `#` + 数字がある。
観測: いずれも上記のとおり確認できた。

---

## 確認項目 8: `DocumentBody` の JSDoc が実態と検知手段を述べている

### 手順1

コマンド:
```
git grep -n '700[,_]\?000\|Issue #101' -- packages/core/src/domain/knowledge/valueObject.ts
```
exit code: `1`
実際の出力: （空。ヒットなし）

期待結果: ヒットなし。
観測: 一致（exit 1、ヒットなし）。

### 手順2

コマンド:
```
git grep -n 'spec/database/index.md#documents\|search_entries\|reconstruct\|DataIntegrityError\|spec/adr/007' -- packages/core/src/domain/knowledge/valueObject.ts
```
exit code: `0`
実際の出力:
```
packages/core/src/domain/knowledge/valueObject.ts:229: * `spec/database/index.md#documents`「本文上限のバイト予算」 carries the
packages/core/src/domain/knowledge/valueObject.ts:233: * not the search projection.** `search_entries.body` holds the body after
packages/core/src/domain/knowledge/valueObject.ts:240: * maximum runs on reads too — `Document.reconstruct` rebuilds the body
packages/core/src/domain/knowledge/valueObject.ts:246: * `SystemError(DataIntegrityError)` attributable to body length, raised
packages/core/src/domain/knowledge/valueObject.ts:250: * `spec/adr/007-rehydration-revalidates-stored-rows.md` is the authority on
```

期待結果: `spec/database/index.md#documents` / `search_entries` / `reconstruct` または削除経路への言及 / `DataIntegrityError` と `spec/adr/007` がすべて1件以上ヒット。
観測: 5パターンすべてが1件以上ヒットしている（229・233・240・246・250行目）。

### 手順3

コマンド:
```
git grep -n 'spec/adr/007' -- spec/database/index.md
```
exit code: `1`
実際の出力: （空。ヒットなし）

期待結果: `### documents` の予算の節に1件ヒット。
観測: 上記コマンドではヒットなし（`spec/database/index.md` 内は `[ADR-007](../adr/007-rehydration-revalidates-stored-rows.md)` というMarkdownリンク表記のため、リテラル文字列 `spec/adr/007` とは一致しない）。参考として、`### documents` の予算節（22行目、`## 共通方針` 直前）に `[ADR-007](../adr/007-rehydration-revalidates-stored-rows.md)` の記述自体はある（確認項目7手順1で転記済み）。

#### 再実行（手順書修正後）

`.thread/101/testing.md` のコマンドを、リンク表記の揺れに強いパターン（ADR 番号）に修正したうえで再実行した。

コマンド:
```
git grep -n 'ADR-007\|adr/007' -- spec/database/index.md
```
exit code: `0`
実際の出力（長行のため各行を要約して転記）:
```
spec/database/index.md:22:- 1 DO あたりのストレージ上限は 10 GB で、…（超過行は読みでも削除でも `SystemError(DataIntegrityError)` になり、この2つの導線が両方とも塞がる（`### documents`「本文上限のバイト予算」／[ADR-007](../adr/007-rehydration-revalidates-stored-rows.md)））
spec/database/index.md:352:**前提**: この値を**下げる**変更は保存済みの行に対して破壊的である…**前提が破れたことの signal と直し方は [ADR-007](../adr/007-rehydration-revalidates-stored-rows.md) が持つ**。
```

観測: 2件ヒット。うち L352 は `### documents` 配下「本文上限のバイト予算」小節の**前提**の文であり、前提が破れたときの signal と直し方の正本として恒久 ADR（`spec/adr/007-rehydration-revalidates-stored-rows.md`）を指している。もう1件の L22 は「物理境界」の 10 GB の文。`.thread/101/adr.md` への参照は無い。要件そのものは修正前から満たされており、ヒットしなかったのは手順書側の grep パターンが旧リテラル `spec/adr/007` のままだったことによる。

---

## 確認項目 9: `spec/adr/007` が存在し、索引から辿れ、`.thread/101` を指す記述がない

### 手順1

コマンド1:
```
git grep -n 'adr/007' -- spec/index.md
```
exit code: `0`
実際の出力:
```
spec/index.md:44:| [007](./adr/007-rehydration-revalidates-stored-rows.md) | 再水和は保存済みの行を再検証する（不変条件を締める変更は破壊的である） |
```

コマンド2:
```
git grep -n '^# ADR-007' -- spec/adr/007-rehydration-revalidates-stored-rows.md
```
exit code: `0`
実際の出力:
```
spec/adr/007-rehydration-revalidates-stored-rows.md:1:# ADR-007 再水和は保存済みの行を再検証する（不変条件を締める変更は破壊的である）
```

期待結果: `spec/index.md` の ADR 表に `[007](./adr/007-rehydration-revalidates-stored-rows.md)` の行が1件、ADR 本体の見出しが1件。
観測: 両方とも1件ずつヒット。

### 手順2

コマンド:
```
git grep -n 'DataIntegrityError' -- spec/adr/007-rehydration-revalidates-stored-rows.md
```
exit code: `0`
実際の出力:
```
spec/adr/007-rehydration-revalidates-stored-rows.md:11:これは意図した設計である。壊れた行が集約として流通するより、読んだ時点で `RehydrationError` になり、アダプターがそれを `SystemError(DataIntegrityError)` に翻訳して止まるほうがよい。
spec/adr/007-rehydration-revalidates-stored-rows.md:31:**前提が破れたことの signal は1つである** — 当該の値オブジェクトの不変条件違反に由来する `SystemError(DataIntegrityError)`（アダプターが `RehydrationError` に付けるメッセージは「保存済みの行が不変条件に違反している」旨を述べる）が、**読み取り経路または削除経路から**出ること。この signal には型もテストも掛けられない。掛けられるのは「再水和が再検証する」という事実の記述と、この見分け方だけである。
spec/adr/007-rehydration-revalidates-stored-rows.md:36:- **締める変更のたびに再水和から検証を外す** — 検証を外した列については `RehydrationError` → `DataIntegrityError` という既存の防御が効かなくなる。外すかどうかは `reconstruct` の契約全体（他の列も同じ扱いにするのか）の判断であり、値を1つ動かす変更に相乗りさせない。不採用
```

期待結果: 1件以上。
観測: 3件ヒット。

### 手順3

コマンド:
```
git grep -n '#[0-9]' -- spec/adr/007-rehydration-revalidates-stored-rows.md
```
exit code: `1`
実際の出力: （空。ヒットなし）

### 手順4

コマンド:
```
git grep -n '\.thread/101' -- spec packages apps
```
exit code: `1`
実際の出力: （空。ヒットなし）

期待結果: 手順3・手順4ともヒットなし。
観測: 両方とも一致（ヒットなし）。

---

## 確認項目 10: spike の測定結果が文字で残っている

### 手順1

コマンド:
```
git grep -n '2,097,152\|強制' -- .thread/101/adr.md
```
exit code: `0`
実際の出力（全文）:
```
.thread/101/adr.md:7:上限の逆算には予算の値が要るが、「2 MB」が decimal（2,000,000）なのか binary（2,097,152）なのかを確定できる記述がどこにもない。`CLAUDE.md`「Storage limits」も `spec/database/index.md`（L546 / L589）も単位を書いておらず、Cloudflare の公開ドキュメントも "Maximum size of a row: 2 MB" としか述べない。実測で確かめる手もあるが、Miniflare の挙動が本番の workerd と一致する保証が別途必要になり、確認のコストに対して得られるものが 97,152 バイト（採用値に直すと 24,288 コードポイント）しかない。
.thread/101/adr.md:13:この方向の誤りは害にならない — 実際が 2,097,152 だった場合、余裕が増えるだけである。逆向き（binary と仮定して decimal だった）を選ぶと、逆算の結果が上限を超える入力を「安全」と宣言してしまう。
.thread/101/adr.md:22:- **2周目の追記**: 「実測のコストが得られるものに見合わない」という上の判断は、spike（ステップ 2）が既に 1.6 MB の行を実 DO SQLite に書くという事実の前では成り立たない — 同じ場所で予算超の行を1本足すだけで測れる。射程と結果の扱いは **ADR-009** が持つ。実測で強制と閾値が確定した場合は本 ADR の Context の「確定できる記述がどこにもない」を実測値で置き換えるが、**採用値 400,000 は動かさない**
.thread/101/adr.md:23:- **3周目の追記**: 実測値をこのファイルにだけ書くと、`.thread/101/` が凍結された時点で唯一の実測点の結果が消える。**強制すると分かった場合は `spec/database/index.md`「物理境界」の単位解釈の1文（ステップ 3）を実測値に差し替え、強制しないと分かった場合は同じ1文にその旨を添える**。実施の痕跡は **AC-16** が受ける（結果が文字で残らないと、破棄前提のコードなので測ったこと自体が検証できない）
.thread/101/adr.md:33:| 3 | 閾値の二分 | **2,000,000 側でも 2,097,152 側でもない。** 強制されているのは **SQLite 自身のレコード長上限（`SQLITE_TOOBIG`）で、行単位・実測 ≈ 2,200,000 バイト**。`title` を 1 B と 100,000 B に変えて二分すると受理される `body` の最大長がちょうど 100,000 B ぶん下がり（2,199,926 → 2,099,920。合計はどちらも 2,199,9xx）、単一値ではなく**行全体**に効いていることが確かめられた。ダメ押しに `body` 2,000,000 B + `title` 1,000,000 B（どの単一値も上限未満、行は 3 MB）も `SQLITE_TOOBIG` で落ちた |
.thread/101/adr.md:35:**結論: Miniflare は文書化された「2 MB/行」を強制しない。** 2,000,000 バイトの行も 2,097,152 バイトの行も素通りし、落ちるのはそれより約 10%（decimal 比）/ 約 4.9%（binary 比）大きい ≈ 2,200,000 バイトである。したがって**この実測は decimal / binary を決着させない** — 本 ADR の安全側の decimal 解釈はそのまま残す。あわせて plan.md のリスク「Miniflare が本番と同じ行サイズ上限を強制するとは限らない」は**「強制しない」で決着**し、**AC-2 の意味は「ドメインが受理し書き込み経路が完走する」ことに確定する**（統合テストは文書化された 2 MB 境界に対する網ではない。一次的な保証は spec 側のバイト予算である）。
.thread/101/adr.md:300:> **改訂（3周目）**: 当初の分岐 (0) は「1 が通らない**／プラットフォームが拒否する**場合」を1つの起動条件にまとめ、行き先も「値の再決定」の一択だった。これには2つの誤りがある — (1) **測定 2 の拒否は逆算を裏づける正の結果**であり（同じ ADR が後段で「強制すると分かった場合も 400,000 は動かさない」と結論している）、それが値の再決定を起動すると読める形になっていた。(2) 測定 1 の拒否には**値を動かしても直らない系統**が混ざる（`search_entries` が先に落ちた／行サイズとは別の制限に当たった）。**分岐 (0) の起動条件を測定 1 の拒否だけに限定し、その手前に原因の切り分けを1手順置いて行き先を3つに分ける**形へ改訂した。測るもの3つと「400,000 は動かさない」という結論は変わらない。
.thread/101/adr.md:308:- **同じ場所で測れるのに測っていないものがあった。** spike は既に 1.6 MB の行を実 DO SQLite に書く。予算超の行（例: 2.2 MB 相当）を1本足すだけで、(a) Miniflare がそもそも行サイズ上限を強制するのか、(b) 強制するなら閾値が 2,000,000 側か 2,097,152 側か、の両方がその場で決まる。ADR-001 は decimal / binary を実測せずに安全側で決めており、plan.md のリスク「Miniflare が本番と同じ行サイズ上限を強制するとは限らない」も未決のまま残っていた
.thread/101/adr.md:318:3. 2 が拒否だった場合、**閾値が 2,000,000 側か 2,097,152 側か**を二分で詰める（拒否されたなら数回の試行で決まる）
.thread/101/adr.md:334:- **強制しないと分かった場合** — ADR-001 の decimal 判断は実測で置き換えられない（Miniflare が網でないので測れない）。plan.md の「テストは二次的な網」という位置づけが実測で裏づけられ、AC-2 は「ドメインが受理し書き込み経路が完走する」ことの確認に留まることが確定する。ADR-001 は安全側のまま残す
.thread/101/adr.md:335:- **強制すると分かった場合** — 閾値が実測で決まるので、ADR-001 の「確定できないので安全側」という前提そのものが解ける。ただし **400,000 は動かさない** — 2,097,152 側だったとしても増えるのは余裕だけであり（ADR-002 の予備の議論がそのまま生きる）、値を動かす理由にはならない。ADR-001 の Context に実測値を追記して「確定できない」を「確定した」に直すに留める
.thread/101/adr.md:337:**この spike のコードは破棄前提である。** 2 / 3 のケースは残さない — 恒常的に持つと、プラットフォームの拒否挙動という本 Issue の管轄外の振る舞いに CI が縛られる。**結果は文字で残し、その置き場は2つある** — (a) 本 ADR 群（ADR-001 の Context）に測定値そのもの、(b) **強制すると分かった場合は `spec/database/index.md`「物理境界」の単位解釈の1文を実測値に差し替える**（強制しないと分かった場合は同じ1文にその旨を添える）。(b) が要るのは `.thread/` が凍結時に消える足場だからで（ADR-010）、実施の痕跡は **AC-16** が受ける。
.thread/101/adr.md:369:同じ理由で、spike の測定 2 / 3 が**強制を検出した場合の実測値**も `.thread/101/adr.md` に閉じず、`spec/database/index.md`「物理境界」の単位解釈の1文に反映する（ADR-001 の3周目の追記 / AC-16）。
.thread/101/adr.md:407:## ADR-012: spike の測定 3 は「decimal か binary か」ではなく「文書化された 2 MB は強制されない」という第3の結果を出した — これを ADR-009 の「強制しない」側として扱う
.thread/101/adr.md:411:ADR-009 は測定 2 / 3 の結果を2つに分けていた — **強制しない**（ADR-001 の安全側判断はそのまま）か、**強制する**（閾値が 2,000,000 側か 2,097,152 側かが確定し、ADR-001 の Context の「確定できない」が解ける）か。実測はどちらでもなかった。
.thread/101/adr.md:413:- 2,000,000 バイトの行も 2,097,152 バイトの行も**通る**
.thread/101/adr.md:421:**ADR-009 の分岐でいう「強制しない」側として扱う。** 理由は、ADR-009 が「強制する」側に期待していた効能が**閾値の確定によって ADR-001 の未決が解けること**だったからで、実測された ≈ 2,200,000 はその未決を解かない（どちらの読み方も棄却しない）。
.thread/101/adr.md:426:- `spec/database/index.md`「物理境界」の単位解釈の1文には、AC-16-(b) の「強制しないと分かった場合」の側を書く。ただし「強制されない」で終わらせず、**実際に強制されている ≈ 2,200,000 バイトの `SQLITE_TOOBIG` も併記する** — 「何も強制されない」と読まれると、この行が無限に伸びると誤解されるため
.thread/101/adr.md:432:- 良い点: plan.md のリスク「Miniflare が本番と同じ行サイズ上限を強制するとは限らない」が実測で決着し、しかも**逆算が一次的な保証である**という plan.md の位置づけがそのまま裏づけられた（テストは網ではないと分かった）
```

期待結果: ADR-001 の節に、強制するかどうかの結論が書かれた行が1件以上ある。強制する場合は閾値も同時に書かれている。
観測: 35行目に「結論: Miniflare は文書化された「2 MB/行」を強制しない。」とあり、実測された閾値（≈2,200,000バイト）も同じ文に併記されている。421行目にも「ADR-009 の分岐でいう「強制しない」側として扱う」とある。

### 手順2

コマンド:
```
git grep -n '2,000,000\|2,097,152\|実測' -- spec/database/index.md
```
exit code: `0`
実際の出力:
```
spec/database/index.md:23:- **単位の読み方**: 本ファイルを通じて「2 MB/行」は **2,000,000 バイト**、「100 KB/文」は **100,000 バイト**（いずれも decimal）として読む。Cloudflare の公開ドキュメントも CLAUDE.md「Storage limits」も単位を明示しないので、逆算が上限超過の入力を「安全」と宣言しない側へ倒す。**この解釈は本ファイル内の他の 2 MB 記述にも及ぶ**（`outbox_events.payload` / `jobs.payload`）。**実測では、この 2 MB/行は開発ランタイム（Miniflare 上の DO SQLite）では強制されない** — 2,000,000 バイトの行も 2,097,152 バイトの行も書き込めてしまい、実際に落ちるのは SQLite 自身のレコード長上限（`SQLITE_TOOBIG`）で、閾値は行あたり約 2,200,000 バイトである。したがって実測は decimal / binary のどちらも裏づけず、安全側の decimal 解釈を採る。**行サイズの一次的な保証は逆算の側にあり、テストは網ではない**。
spec/database/index.md:325:`DocumentBody` の 400,000 コードポイントという上限は、1 行の予算（「物理境界」の単位の読み方により 2,000,000 バイト）から逆算した値である。**逆算を拘束するのは本文以外が最も重い `document_revisions` の行**であり、`documents` の行ではない。
spec/database/index.md:337:2,000,000 − 2,149 = 1,997,851
spec/database/index.md:512:- **1回の起動で触る量は件数だけで有界にする。** 経過時間では測らない（`Date.now()` はコード実行中に進まない）。ジョブ件数・チャンク反復回数・1チャンクの行数の3階層の上限を置く。**spike は `jobs.kind` の handler が1つでも実装された時点で実施する。それまでの値はプラットフォーム上限と1件の過去実測からの導出であって実走行の測定ではない。** **relay パスは独立した件数上限を持つ**（上限を共有すると片方の滞留がもう片方を飢えさせる。後述の「Alarm の多重化」）
spec/database/index.md:867:- **トークナイザ（trigram）— 裏付けは実測。** workerd 上で `tokenize='trigram'` の仮想テーブルが動き、3文字のキーワードで期待どおりヒットすることを確認している。**公式ドキュメントに記載が無く、実測が唯一の根拠である**（workerd のバージョンが上がったら再検証が要る）
spec/database/index.md:868:- **短語フォールバック — 裏付けは実測。** trigram は3文字未満の語を索引できないので、**1〜2文字のクエリは FTS ではなく `instr()` へフォールバックする**。述語は `instr(title, ?) > 0 OR instr(body, ?) > 0` の形である
spec/database/index.md:869:  - **`LIKE` / `GLOB` は採らない。** 実測されているのは `instr()` のほうであり、実測されていない機構を結論に据えない。副次的な利点として、`LIKE` / `GLOB` のパターン長上限が `instr()` には掛からない。**したがって「索引の機構から導いた入力長上限」を置かない** — `SearchQuery.keyword` の 500 文字は transport 境界の DoS 対策であって機構由来の値ではない（domains/search.md）
spec/database/index.md:873:- **順位付けは `bm25` で行い、タイトルを本文より重く見る重み付けを行う。裏付けは実測**（公式ドキュメントに記載は無い）。**重みとページサイズの実値は本ファイルに固定しない** — 実装側が持ち、実環境で再検証した結果を spec へ反映する
```

23行目の前後5行（18〜28行目）は確認項目7手順1で転記済み（同一箇所）。

期待結果: 「物理境界」の単位解釈の1文が、手順1 の結論と整合している。
観測: 23行目「実測では、この 2 MB/行は開発ランタイム（Miniflare 上の DO SQLite）では強制されない」「閾値は行あたり約 2,200,000 バイト」は、`.thread/101/adr.md` 35行目の結論（「Miniflare は文書化された「2 MB/行」を強制しない」「≈2,200,000バイト」）と整合している。

---

## 確認項目 11: 古い数字と古い目安が1件も残っていない（不在側）

### 1本目
コマンド:
```
git grep -n '\(^\|[^0-9bx_]\)1[,_]\?000[,_]\?00[01]' -- spec packages apps docs
```
exit code: `0`
実際の出力（全文）:
```
packages/core/src/application/delivery/__tests__/tuning.test.ts:57:        publishedRetentionMs: 1_000_000,
```
件数: 1件

### 2本目
コマンド:
```
git grep -n '100万' -- spec packages apps docs
```
exit code: `1`
実際の出力: （空）
件数: 0件

### 3本目
コマンド:
```
git grep -n '4[,_]\?000[,_]\?000' -- spec packages apps docs
```
exit code: `1`
実際の出力: （空）
件数: 0件

### 4本目
コマンド:
```
git grep -n '700[,_]\?000' -- spec packages apps docs
```
exit code: `0`
実際の出力（全文）:
```
packages/core/src/application/identity/__tests__/loginWithPassword.test.ts:172:const NOW_MS = 1_700_000_000_000;
```
件数: 1件

### 5本目
コマンド:
```
git grep -n 'megabyte' -- spec packages apps docs
```
exit code: `0`
実際の出力（全文）:
```
apps/web/app/components/auth/__tests__/schema.test.ts:54:  // The one thing this boundary is for: keeping a multi-megabyte body
apps/web/app/components/auth/schema.ts:9: * multi-megabyte body away from the key-derivation function.
apps/web/app/components/document/__tests__/schema.test.ts:71:  // ceiling only keeps a multi-megabyte payload away from the object, and
apps/web/app/components/document/schema.ts:16: * The ceilings below only keep a multi-megabyte payload away from the
apps/web/app/components/timeline/schema.ts:10: * two copies drifted. The ceiling below only keeps a multi-megabyte body
apps/web/app/components/topics/schema.ts:11: * multi-megabyte payload away from the Durable Object.
```
件数: 6件

### 6本目
コマンド:
```
git grep -n 'Issue #101' -- spec packages apps docs
```
exit code: `1`
実際の出力: （空）
件数: 0件

### 7本目
コマンド:
```
git grep -n '#{' -- spec packages apps docs
```
exit code: `1`
実際の出力: （空）
件数: 0件

### 8本目
コマンド:
```
git grep -n 'million' -- spec packages apps docs
```
exit code: `0`
実際の出力（全文）:
```
packages/core/src/adapters/webcrypto/__tests__/pbkdf2PasswordHasher.test.ts:225:// ten million iterations is the very cost the ceiling exists to bound:
```
件数: 1件

期待結果（再掲）:
- 1本目: `packages/core/src/application/delivery/__tests__/tuning.test.ts:57`（`publishedRetentionMs: 1_000_000`）の1行だけ
- 2本目/3本目/6本目/7本目: ヒットなし
- 4本目: `packages/core/src/application/identity/__tests__/loginWithPassword.test.ts:172`（`NOW_MS`）の1行だけ
- 5本目: `multi-megabyte` の定型句 6 行だけ（`apps/web/app/components/{auth,document,timeline,topics}/schema.ts` の4行 + `auth`/`document` のテスト2本）
- 8本目: `packages/core/src/adapters/webcrypto/__tests__/pbkdf2PasswordHasher.test.ts:225`（`ten million iterations`）の1行だけ

観測: 全8本とも上記の実際の出力のとおり。

---

## 確認項目 12: 品質ゲートと自動テスト全体が通る

事前の `git status --porcelain`（手順1実施前）: （空。クリーン）

### 手順1

コマンド: `pnpm typecheck`
exit code: `0`
出力:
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

コマンド: `pnpm lint:fix`
exit code: `0`
出力:
```
$ biome check --write
Checked 358 files in 346ms. No fixes applied.
```

コマンド: `pnpm format`
exit code: `0`
出力:
```
$ biome format --write
Formatted 357 files in 79ms. No fixes applied.
```

`git status --porcelain`（lint:fix / format 実行直後）: （空。書き換えなし）

### 手順2

コマンド: `pnpm lint`
exit code: `0`
出力:
```
$ biome lint
Checked 338 files in 152ms. No fixes applied.
```

コマンド: `pnpm format:check`
exit code: `0`
出力:
```
$ biome format
Checked 357 files in 60ms. No fixes applied.
```

### 手順3

コマンド: `pnpm test`
exit code: `0`
出力（末尾）:
```
$ pnpm test:unit && pnpm test:integration
$ vitest run

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_016GHoMZ7FJBB3MJjwaTtAB2


 Test Files  63 passed (63)
      Tests  1380 passed (1380)
   Start at  23:24:12
   Duration  2.95s (transform 2.84s, setup 0ms, import 6.65s, tests 1.69s, environment 7ms)

$ pnpm test:integration:cf
$ vitest run --config vitest.config.integration.ts

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_016GHoMZ7FJBB3MJjwaTtAB2


 Test Files  37 passed (37)
      Tests  573 passed (573)
   Start at  23:24:16
   Duration  9.92s (transform 4.12s, setup 169ms, import 20.55s, tests 17.93s, environment 6ms)
```

集計:
- unit: 63 test files passed / 1380 tests passed / failed 0 / skipped 0
- integration: 37 test files passed / 573 tests passed / failed 0 / skipped 0

期待結果: すべて exit 0。`pnpm test` の failed 0 / skipped 0。
観測: すべて exit 0。unit・integration とも failed 0 / skipped 0。

---

## 最後に必ず行うこと（全項目実行後）

コマンド:
```
git status --porcelain
```

実際の出力: （空。出力なし）

確認項目5・12でワークツリーを書き換える手順を実行したが、確認項目5の手順4で手動書き戻し、確認項目12の `lint:fix` / `format` は実際にはファイルを書き換えなかった（`No fixes applied` / `Formatted ... No fixes applied`）。全項目実行後のワークツリーはクリーン。

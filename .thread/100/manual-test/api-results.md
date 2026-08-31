# 手順実行結果記録（issue/100/frontend-dom-test-setup）

本ファイルは各手順のコマンドと出力をそのまま転記したものです。合否判定・原因分析は含みません。

## 項目1

### コマンド
```sh
git show $(git merge-base main HEAD):vitest.config.ts > vitest.config.before.ts
pnpm exec vitest list --filesOnly --config vitest.config.before.ts --exclude '**/*.dom.test.{ts,tsx}' | sed -E 's/^\[[^]]+\] //' | sort > /tmp/v-before.txt
rm vitest.config.before.ts; git status --porcelain
wc -l < /tmp/v-before.txt
```

### 出力
`git show` 実行後の `vitest.config.before.ts` 冒頭（先頭5行）:
```
import { defineConfig } from "vitest/config";

// Node-pool config for unit tests (domain logic, fakes, property-based,
// pure usecases). Anything that needs a real D1 binding lives in
// `*.integration.test.ts` and runs through `vitest.config.integration.ts`
```

`vitest list --config vitest.config.before.ts` の出力の一部（末尾30行、rawログの一部）:
```
apps/web/app/worker/cloudflare/__tests__/wranglerConfig.test.ts
packages/core/src/application/di/__tests__/queueContainer.test.ts
packages/core/src/application/di/__tests__/requestContainerConfig.test.ts
packages/core/src/application/di/__tests__/secrets.test.ts
packages/core/src/application/delivery/__tests__/jobKinds.test.ts
packages/core/src/application/delivery/__tests__/tuning.test.ts
packages/core/src/application/knowledge/__tests__/publicSurface.test.ts
packages/core/src/application/memo/__tests__/humanOnlyUsecases.test.ts
packages/core/src/application/identity/__tests__/loginWithPassword.test.ts
packages/core/src/application/identity/__tests__/logout.test.ts
packages/core/src/application/identity/__tests__/tuning.test.ts
packages/core/src/adapters/cloudflare/__tests__/knowledgeReads.test.ts
packages/core/src/adapters/cloudflare/__tests__/payloadDigest.test.ts
packages/core/src/domain/common/__tests__/event.test.ts
packages/core/src/domain/common/__tests__/text.test.ts
packages/core/src/adapters/webcrypto/__tests__/encoding.test.ts
packages/core/src/adapters/webcrypto/__tests__/hmacSessionCodec.test.ts
packages/core/src/adapters/webcrypto/__tests__/pbkdf2PasswordHasher.test.ts
packages/core/src/domain/knowledge/__tests__/entity.test.ts
packages/core/src/domain/knowledge/__tests__/valueObject.test.ts
packages/core/src/domain/identity/__tests__/entity.test.ts
packages/core/src/domain/identity/__tests__/eventTypeRoster.test.ts
packages/core/src/domain/identity/__tests__/valueObject.property.test.ts
packages/core/src/domain/identity/__tests__/valueObject.test.ts
packages/core/src/domain/memo/__tests__/entity.test.ts
packages/core/src/domain/memo/__tests__/valueObject.test.ts
packages/core/src/adapters/cloudflare/crypto/__tests__/canonicalCipher.test.ts
packages/core/src/adapters/cloudflare/crypto/__tests__/keyring.test.ts
packages/core/src/adapters/cloudflare/crypto/__tests__/locatorDerivation.test.ts
packages/core/src/adapters/cloudflare/stores/__tests__/bindChunks.test.ts
```

`git status --porcelain`（rm 後）:
```
(空)
```

`wc -l < /tmp/v-before.txt`:
```
63
```

### コマンド
```sh
pnpm exec vitest list --filesOnly --project unit | sed -E 's/^\[[^]]+\] //' | sort > /tmp/v-unit.txt
diff /tmp/v-before.txt /tmp/v-unit.txt; echo "exit=$?"
```
### 出力
`vitest list --project unit` raw出力の末尾5行:
```
[unit] packages/core/src/domain/memo/__tests__/valueObject.test.ts
[unit] packages/core/src/adapters/cloudflare/crypto/__tests__/canonicalCipher.test.ts
[unit] packages/core/src/adapters/cloudflare/crypto/__tests__/keyring.test.ts
[unit] packages/core/src/adapters/cloudflare/crypto/__tests__/locatorDerivation.test.ts
[unit] packages/core/src/adapters/cloudflare/stores/__tests__/bindChunks.test.ts
```
diff:
```
exit=0
```

### コマンド
```sh
pnpm exec vitest list --filesOnly | sed -E 's/^\[[^]]+\] //' | sort > /tmp/v-all.txt
diff /tmp/v-before.txt /tmp/v-all.txt; echo "exit=$?"
```
### 出力
`vitest list`（全プロジェクト）raw出力の末尾5行:
```
[unit] apps/web/app/components/topics/__tests__/schema.test.ts
[unit] packages/core/src/adapters/cloudflare/crypto/__tests__/canonicalCipher.test.ts
[unit] packages/core/src/adapters/cloudflare/crypto/__tests__/keyring.test.ts
[unit] packages/core/src/adapters/cloudflare/crypto/__tests__/locatorDerivation.test.ts
[unit] packages/core/src/adapters/cloudflare/stores/__tests__/bindChunks.test.ts
```
diff:
```
2a3,5
> apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx
> apps/web/app/components/document/__tests__/documentFeed.dom.test.tsx
> apps/web/app/components/document/__tests__/documentNotFound.dom.test.tsx
13a17
> apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx
exit=1
```

### コマンド
```sh
pnpm test:unit packages/core/src/domain/identity
```
### 出力
```
$ vitest run packages/core/src/domain/identity

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_01EwAEASXbyygHrXuCM6jCJo


 Test Files  4 passed (4)
      Tests  97 passed (97)
   Start at  23:24:20
   Duration  603ms (transform 554ms, setup 0ms, import 931ms, tests 82ms, environment 18ms)
```

### コマンド
```sh
git diff --name-status $(git merge-base main HEAD)..HEAD
```
### 出力
```
A	.thread/100/adr.md
A	.thread/100/plan.md
A	.thread/100/progress.md
A	.thread/100/steps.md
A	.thread/100/testing.md
A	apps/web/app/components/__tests__/renderWithRouter.tsx
A	apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx
A	apps/web/app/components/document/__tests__/documentFeed.dom.test.tsx
A	apps/web/app/components/document/__tests__/documentNotFound.dom.test.tsx
A	apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx
M	apps/web/package.json
M	docs/frontend_implementation_example.md
M	docs/test.md
M	package.json
M	pnpm-lock.yaml
M	vitest.config.d1.ts
A	vitest.config.dom.ts
M	vitest.config.ts
A	vitest.config.unit.ts
```

---

## 項目2

### コマンド
```sh
git grep -n 'environment' -- 'vitest.config*.ts'
```
### 出力
```
vitest.config.dom.ts:36:    environment: "jsdom",
vitest.config.unit.ts:20:    environment: "node",
exit=0
```

### コマンド
```sh
git grep -n 'dom.test' -- 'vitest.config*.ts'
```
### 出力
```
vitest.config.dom.ts:14:// `*.dom.test.{ts,tsx}` outside that root is dropped from the unit project
vitest.config.dom.ts:37:    include: ["apps/web/app/**/__tests__/*.dom.test.{ts,tsx}"],
vitest.config.unit.ts:7:// lives in `*.dom.test.{ts,tsx}` and runs through `vitest.config.dom.ts`.
vitest.config.unit.ts:26:      "**/*.dom.test.{ts,tsx}",
exit=0
```

### コマンド
```sh
pnpm exec vitest list --filesOnly --project dom
```
### 出力
```
[dom] apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx
[dom] apps/web/app/components/document/__tests__/documentFeed.dom.test.tsx
[dom] apps/web/app/components/document/__tests__/documentNotFound.dom.test.tsx
[dom] apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx
```

### コマンド
```sh
pnpm exec vitest list --filesOnly --project unit | grep 'dom.test'; echo "exit=$?"
```
### 出力
```
exit=1
```

### コマンド
```sh
cat vitest.config.ts
```
### 出力
```ts
import { defineConfig } from "vitest/config";

// `pnpm test:unit` is two projects: the node pool that runs the pure
// logic suites (`vitest.config.unit.ts`) and the jsdom pool that renders
// components (`vitest.config.dom.ts`). Same shape as
// `vitest.config.integration.ts` — the root lists the projects and holds
// nothing else, because in projects mode a `test` option here reaches
// neither of them. Put per-project options in the project's own config.
export default defineConfig({
  test: {
    projects: ["vitest.config.unit.ts", "vitest.config.dom.ts"],
  },
});
```

---

## 項目3

### コマンド
```sh
git diff $(git merge-base main HEAD) -- package.json apps/web/package.json
```
### 出力
```diff
diff --git a/apps/web/package.json b/apps/web/package.json
index e8f25f2..8355d55 100644
--- a/apps/web/package.json
+++ b/apps/web/package.json
@@ -52,6 +52,8 @@
     "@cloudflare/workers-types": "^4.20260511.1",
     "@tailwindcss/vite": "^4.3.0",
     "@tanstack/react-router-devtools": "^1.166.13",
+    "@testing-library/dom": "^10.4.1",
+    "@testing-library/react": "^16.3.3",
     "@types/node": "^25.7.0",
     "@types/react": "^19.2.14",
     "@types/react-dom": "^19.2.3",
diff --git a/package.json b/package.json
index e5d5cc4..e02c76b 100644
--- a/package.json
+++ b/package.json
@@ -55,6 +55,7 @@
     "@cloudflare/vitest-pool-workers": "^0.16.4",
     "@types/node": "^25.7.0",
     "@typescript/native-preview": "7.0.0-dev.20260513.1",
+    "jsdom": "^30.0.1",
     "typescript": "^6.0.3",
     "vitest": "^4.1.6"
   }
```

### コマンド
```sh
pnpm list -r --depth 0 | grep -E 'jsdom|@testing-library'
```
### 出力
```
├── jsdom@30.0.1
├── @testing-library/dom@10.4.1
├── @testing-library/react@16.3.3
exit=0
```

### コマンド
```sh
git grep -n 'setupFiles\|plugins' -- vitest.config.ts vitest.config.unit.ts vitest.config.dom.ts; echo "exit=$?"
```
### 出力
```
exit=1
```

### コマンド
```sh
pnpm install --frozen-lockfile
```
### 出力
```
apps/web postinstall: declare namespace NodeJS {
apps/web postinstall: 	interface ProcessEnv extends StringifyValues<Pick<Cloudflare.Env, "APP_URL" | "DIAGNOSTICS_ENABLED" | "SESSION_SECRET" | "AI_CLIENT_TOKEN_SECRET" | "DIRECTORY_ROUTING_SECRET" | "IDENTITY_MAIL_ENCRYPTION_KEY" | "IDENTITY_RESET_TOKEN_KEY" | "MAIL_PROVIDER_API_KEY" | "PROVIDER_IDEMPOTENCY_KEY">> {}
apps/web postinstall: }
apps/web postinstall: Generating runtime types...
apps/web postinstall: Runtime types generated.
apps/web postinstall: ✨ Types written to worker-configuration.d.ts
apps/web postinstall: 📖 Read about runtime types
apps/web postinstall: https://developers.cloudflare.com/workers/languages/typescript/#generate-types
apps/web postinstall: 📣 Remember to rerun 'wrangler types' after you change your wrangler.toml file.
apps/web postinstall:  ⛅️ wrangler 4.114.0 (update available 4.127.1)
apps/web postinstall: ───────────────────────────────────────────────
apps/web postinstall: Generating project types...
apps/web postinstall: interface __BaseEnv_StateEnv {
apps/web postinstall: 	EVENTS_QUEUE: Queue;
apps/web postinstall: 	SESSION_SECRET: string;
apps/web postinstall: 	AI_CLIENT_TOKEN_SECRET: string;
apps/web postinstall: 	DIRECTORY_ROUTING_SECRET: string;
apps/web postinstall: 	IDENTITY_MAIL_ENCRYPTION_KEY: string;
apps/web postinstall: 	IDENTITY_RESET_TOKEN_KEY: string;
apps/web postinstall: 	MAIL_PROVIDER_API_KEY: string;
apps/web postinstall: 	PROVIDER_IDEMPOTENCY_KEY: string;
apps/web postinstall: }
apps/web postinstall: declare namespace Cloudflare {
apps/web postinstall: 	interface GlobalProps {
apps/web postinstall: 		mainModule: typeof import("./app/worker/cloudflare/state");
apps/web postinstall: 		durableNamespaces: "UserDataDurableObject" | "IdentityDirectoryDurableObject";
apps/web postinstall: 	}
apps/web postinstall: 	interface Env extends __BaseEnv_StateEnv {}
apps/web postinstall: }
apps/web postinstall: interface StateEnv extends __BaseEnv_StateEnv {}
apps/web postinstall: type StringifyValues<EnvType extends Record<string, unknown>> = {
apps/web postinstall: 	[Binding in keyof EnvType]: EnvType[Binding] extends string ? EnvType[Binding] : string;
apps/web postinstall: };
apps/web postinstall: declare namespace NodeJS {
apps/web postinstall: 	interface ProcessEnv extends StringifyValues<Pick<Cloudflare.Env, "SESSION_SECRET" | "AI_CLIENT_TOKEN_SECRET" | "DIRECTORY_ROUTING_SECRET" | "IDENTITY_MAIL_ENCRYPTION_KEY" | "IDENTITY_RESET_TOKEN_KEY" | "MAIL_PROVIDER_API_KEY" | "PROVIDER_IDEMPOTENCY_KEY">> {}
apps/web postinstall: }
apps/web postinstall: ✨ Types written to worker-configuration.state.d.ts
apps/web postinstall: 📣 Remember to rerun 'wrangler types' after you change your wrangler.toml file.
apps/web postinstall: Done
Done in 6.4s using pnpm v11.1.2
exit=0
```

---

## 項目4・5（documentBoard）

### コマンド
```sh
pnpm test:unit --project dom --reporter=verbose apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx
```
### 出力
```
$ vitest run --project dom --reporter=verbose apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_01EwAEASXbyygHrXuCM6jCJo

stderr | apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx > DocumentBoard's source memos > draws the live memo as a link into the timeline and the deleted one as plain text
An update to Transitioner inside a test was not wrapped in act(...).

When testing, code that causes React state updates should be wrapped into act(...):

act(() => {
  /* fire events that update state */
});
/* assert on the output */

This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act
An update to Transitioner inside a test was not wrapped in act(...).
(同文言のブロックが繰り返し出力される。Transitioner / MatchImpl / MatchesInner / MatchInnerImpl それぞれについて複数回)

stderr | apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx > DocumentBoard's source memos > keeps the deleted memo's snippet off its row
(同様の act(...) 警告が複数回)

stderr | apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx > DocumentBoard's source memos > omits the 出典 area entirely when there is no source memo, and draws it for one
(同様の act(...) 警告が複数回)

 ✓ |dom| apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx > DocumentBoard's source memos > draws the live memo as a link into the timeline and the deleted one as plain text 36ms
 ✓ |dom| apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx > DocumentBoard's source memos > keeps the deleted memo's snippet off its row 6ms
 ✓ |dom| apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx > DocumentBoard's source memos > omits the 出典 area entirely when there is no source memo, and draws it for one 55ms

 Test Files  1 passed (1)
      Tests  3 passed (3)
   Start at  23:24:50
   Duration  1.03s (transform 57ms, setup 0ms, import 276ms, tests 99ms, environment 562ms)
```

### コマンド
```sh
cat apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx
```
### 出力（全文）
```tsx
import type {
  DocumentView,
  SourceMemoView,
} from "@repo/core/application/knowledge/view";
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithRouter } from "@/components/__tests__/renderWithRouter";
import { DocumentBoard } from "@/components/document/DocumentBoard";

const AT = new Date("2026-07-20T03:30:00.000Z");

// The one string both source memos carry, so that "the deleted row does
// not show a snippet" is asserted about a string the live row proves is
// findable. Giving the two rows different snippets would let a misspelled
// query answer `null` and keep the assertion green.
const SNIPPET = "共有しているスニペット";

function documentView(overrides: Partial<DocumentView> = {}): DocumentView {
  return {
    id: "01890000-0000-7000-8000-0000000000d0",
    topicId: "01890000-0000-7000-8000-0000000000t0",
    title: "ドキュメントのタイトル",
    body: "本文",
    latestRevision: 1,
    version: 1,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

function sourceMemo(overrides: Partial<SourceMemoView> = {}): SourceMemoView {
  return {
    memoId: "01890000-0000-7000-8000-000000000000",
    snippet: SNIPPET,
    postedAt: AT,
    deleted: false,
    linkedAt: AT,
    ...overrides,
  };
}

const LIVE_MEMO_ID = "01890000-0000-7000-8000-00000000live";
const DELETED_MEMO_ID = "01890000-0000-7000-8000-0000000000de";

describe("DocumentBoard's source memos", () => {
  it("draws the live memo as a link into the timeline and the deleted one as plain text", async () => {
    await renderWithRouter(
      <DocumentBoard
        document={documentView()}
        topicName="トピック"
        sourceMemos={[
          sourceMemo({ memoId: LIVE_MEMO_ID }),
          sourceMemo({ memoId: DELETED_MEMO_ID, deleted: true }),
        ]}
      />,
    );

    const href = screen.getByText(SNIPPET).closest("a")?.getAttribute("href");
    expect(href).toMatch(/^\/\?/);
    expect(href).toContain(`memoId=${LIVE_MEMO_ID}`);

    expect(screen.getByText("削除済みのメモ").closest("a")).toBe(null);
  });

  // `sourceMemoStep` swaps the label rather than only dropping the link,
  // so the snippet of a soft-deleted memo is no longer the reader's to
  // see. The scope is that row alone — the live row above carries the
  // same string and proves the query finds it.
  it("keeps the deleted memo's snippet off its row", async () => {
    await renderWithRouter(
      <DocumentBoard
        document={documentView()}
        topicName="トピック"
        sourceMemos={[
          sourceMemo({ memoId: LIVE_MEMO_ID }),
          sourceMemo({ memoId: DELETED_MEMO_ID, deleted: true }),
        ]}
      />,
    );

    const deletedRow = screen.getByText("削除済みのメモ").closest("li");
    if (deletedRow === null) throw new Error("the deleted memo has no row");
    expect(within(deletedRow).queryByText(SNIPPET)).toBe(null);
  });

  // A bare heading would claim the document has a trail it does not, so
  // the whole area is absent rather than empty.
  it("omits the 出典 area entirely when there is no source memo, and draws it for one", async () => {
    const { unmount } = await renderWithRouter(
      <DocumentBoard
        document={documentView()}
        topicName="トピック"
        sourceMemos={[]}
      />,
    );

    expect(screen.queryByRole("region", { name: "元になったメモ" })).toBe(null);
    expect(screen.queryByRole("heading", { name: "出典" })).toBe(null);

    unmount();
    await renderWithRouter(
      <DocumentBoard
        document={documentView()}
        topicName="トピック"
        sourceMemos={[sourceMemo({ memoId: LIVE_MEMO_ID })]}
      />,
    );

    expect(screen.getByRole("region", { name: "元になったメモ" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "出典" })).toBeTruthy();
  });
});
```

---

## 項目6（documentFeed）

### コマンド
```sh
pnpm test:unit --project dom --reporter=verbose apps/web/app/components/document/__tests__/documentFeed.dom.test.tsx
```
### 出力
```
exit=0
$ vitest run --project dom --reporter=verbose apps/web/app/components/document/__tests__/documentFeed.dom.test.tsx

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_01EwAEASXbyygHrXuCM6jCJo

stderr | apps/web/app/components/document/__tests__/documentFeed.dom.test.tsx > DocumentFeed > draws the missing-document state when the read answers NotFound
An update to Transitioner inside a test was not wrapped in act(...).

When testing, code that causes React state updates should be wrapped into act(...):

act(() => {
  /* fire events that update state */
});
/* assert on the output */

This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act
(同文言のブロックが Transitioner / MatchImpl / MatchesInner / MatchInnerImpl について複数回繰り返される)

stderr | apps/web/app/components/document/__tests__/documentFeed.dom.test.tsx > DocumentFeed > draws the document when the reads succeed
(同様の act(...) 警告が複数回)

 ✓ |dom| apps/web/app/components/document/__tests__/documentFeed.dom.test.tsx > DocumentFeed > draws the missing-document state when the read answers NotFound 80ms
 ✓ |dom| apps/web/app/components/document/__tests__/documentFeed.dom.test.tsx > DocumentFeed > draws the document when the reads succeed 11ms
 ✓ |dom| apps/web/app/components/document/__tests__/documentFeed.dom.test.tsx > DocumentFeed > lets a system failure travel out instead of drawing the missing-document state 1ms

 Test Files  1 passed (1)
      Tests  3 passed (3)
   Start at  23:25:01
   Duration  1.12s (transform 98ms, setup 0ms, import 330ms, tests 93ms, environment 583ms)
```
（3つ目のテスト「lets a system failure travel out...」については stderr の act(...) 警告出力は無かった。）

### コマンド
```sh
cat apps/web/app/components/document/__tests__/documentFeed.dom.test.tsx
```
### 出力（全文）
```tsx
import type {
  DocumentView,
  SourceMemoView,
} from "@repo/core/application/knowledge/view";
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithRouter } from "@/components/__tests__/renderWithRouter";
import { DocumentFeed } from "@/components/document/DocumentFeed";
import {
  extractSerializedError,
  isAppServerError,
} from "@/presentation/errorResponse";

/**
 * Only three things are replaced here: the two request-scoped entry points
 * (`getContainer` / `requireUserId`) and the usecase modules the leaf
 * `import()`s. `serverData`, `react.cache`, `Promise.all` and the
 * `isNotFoundError` branch are the real ones — and on the failing path so
 * is `guardStreamedRender`, which translates the throw into an
 * `AppServerError` (redacting `kind: "system"`) and logs it through
 * `getContainer()`. That is why the fake container carries a `logger`.
 *
 * The three cases call the leaf with the same arguments, which only works
 * because `react.cache` is a pass-through outside a render: React's client
 * build has no cache dispatcher, so nothing is memoized between them. If a
 * future React memoizes it, the first case's `NotFoundError` survives into
 * the third and the failure reads as "it did not reject" rather than
 * pointing here.
 */
const mocks = vi.hoisted(() => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  getDocument: vi.fn(),
  listDocumentSourceMemos: vi.fn(),
  getTopic: vi.fn(),
}));

vi.mock("@repo/core/application/di/containerStore", () => ({
  getContainer: async () => ({ logger: mocks.logger }),
}));

vi.mock("@/presentation/currentUser", () => ({
  requireUserId: async () => USER_ID,
}));

vi.mock("@repo/core/application/knowledge/getDocument", () => ({
  getDocument: mocks.getDocument,
}));

vi.mock("@repo/core/application/knowledge/listDocumentSourceMemos", () => ({
  listDocumentSourceMemos: mocks.listDocumentSourceMemos,
}));

vi.mock("@repo/core/application/knowledge/getTopic", () => ({
  getTopic: mocks.getTopic,
}));

const USER_ID = "01890000-0000-7000-8000-0000000000u1";
const DOCUMENT_ID = "01890000-0000-7000-8000-0000000000d1";
const TOPIC_ID = "01890000-0000-7000-8000-0000000000t1";
const AT = new Date("2026-07-20T03:30:00.000Z");
const TITLE = "読めたドキュメント";

function documentView(): DocumentView {
  return {
    id: DOCUMENT_ID,
    topicId: TOPIC_ID,
    title: TITLE,
    body: "本文",
    latestRevision: 1,
    version: 1,
    createdAt: AT,
    updatedAt: AT,
  };
}

function sourceMemos(): { sourceMemos: readonly SourceMemoView[] } {
  return { sourceMemos: [] };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("DocumentFeed", () => {
  it("draws the missing-document state when the read answers NotFound", async () => {
    const { NotFoundError } = await import("@repo/core/application/errors");
    const absent = () =>
      Promise.reject(
        new NotFoundError("DOCUMENT_NOT_FOUND", "document not found"),
      );
    mocks.getDocument.mockImplementation(absent);
    mocks.listDocumentSourceMemos.mockImplementation(absent);

    await renderWithRouter(await DocumentFeed({ documentId: DOCUMENT_ID }));

    expect(screen.getByText("ドキュメントが見つかりませんでした")).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "トピック一覧へ戻る" })
        .getAttribute("href"),
    ).toBe("/topics");
  });

  it("draws the document when the reads succeed", async () => {
    mocks.getDocument.mockResolvedValue(documentView());
    mocks.listDocumentSourceMemos.mockResolvedValue(sourceMemos());
    mocks.getTopic.mockResolvedValue({
      topic: { id: TOPIC_ID, name: "トピック" },
      documents: [],
      relatedMemos: [],
    });

    await renderWithRouter(await DocumentFeed({ documentId: DOCUMENT_ID }));

    expect(screen.getByRole("heading", { name: TITLE })).toBeTruthy();
    expect(screen.queryByText("ドキュメントが見つかりませんでした")).toBe(null);
    // Pins that the module mock actually landed on the subpath the leaf
    // imports (`@repo/core`'s exports are one `"./*"` rule), and that
    // `serverData` handed the arguments through unchanged. Without it a
    // mock that missed would surface as a `TypeError` inside the usecase.
    expect(mocks.getDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        input: { userId: USER_ID, documentId: DOCUMENT_ID },
      }),
    );
  });

  // The invariant `DocumentFeed`'s JSDoc states: a storage failure must
  // not be reported as a missing document.
  it("lets a system failure travel out instead of drawing the missing-document state", async () => {
    const { SystemError, SystemErrorCode } = await import(
      "@repo/core/application/errors"
    );
    mocks.getDocument.mockRejectedValue(
      new SystemError(
        SystemErrorCode.DatabaseError,
        "no such table: documents",
      ),
    );
    mocks.listDocumentSourceMemos.mockResolvedValue(sourceMemos());

    const thrown = await DocumentFeed({ documentId: DOCUMENT_ID }).then(
      () => {
        throw new Error("expected a rejection");
      },
      (error: unknown) => error,
    );

    expect(isAppServerError(thrown)).toBe(true);
    // Only the kind. The redaction contract itself (`code: null`, the
    // replaced message) belongs to
    // `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts`.
    expect(extractSerializedError(thrown).kind).toBe("system");
    // The real `guardStreamedRender` → `toClientError` → `logServerError`
    // path ran, which is what makes the kind above the translated one
    // rather than a same-shaped value that never went through it.
    expect(mocks.logger.error).toHaveBeenCalledTimes(1);
  });
});
```

### コマンド
```sh
git grep -n 'instanceof' -- apps/web/app/components/document/__tests__/documentFeed.dom.test.tsx; echo "exit=$?"
```
### 出力
```
exit=1
```

---

## 項目7（memoEntry）

### コマンド
```sh
pnpm test:unit --project dom --reporter=verbose apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx
```
### 出力
```
exit=0
$ vitest run --project dom --reporter=verbose apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_01EwAEASXbyygHrXuCM6jCJo

stderr | apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx > MemoEntry's source documents > draws the live document as a link to it and the trashed one as plain text
An update to Transitioner inside a test was not wrapped in act(...).

When testing, code that causes React state updates should be wrapped into act(...):

act(() => {
  /* fire events that update state */
});
/* assert on the output */

This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act
(同文言のブロックが Transitioner / MatchImpl / MatchesInner / MatchInnerImpl について複数回繰り返される)

stderr | apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx > MemoEntry's source documents > draws no trail at all when the memo fed no document
(同様の act(...) 警告が複数回)

 ✓ |dom| apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx > MemoEntry's source documents > draws the live document as a link to it and the trashed one as plain text 37ms
 ✓ |dom| apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx > MemoEntry's source documents > draws no trail at all when the memo fed no document 5ms

 Test Files  1 passed (1)
      Tests  2 passed (2)
   Start at  23:25:12
   Duration  994ms (transform 114ms, setup 0ms, import 347ms, tests 44ms, environment 507ms)
```

### コマンド
```sh
cat apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx
```
### 出力（全文）
```tsx
import type {
  SourceDocumentView,
  TimelineItemView,
} from "@repo/core/application/memo/view";
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithRouter } from "@/components/__tests__/renderWithRouter";
import { MemoEntry } from "@/components/timeline/MemoEntry";

const AT = new Date("2026-07-20T03:30:00.000Z");

// One title for both source documents, so that "the trashed one does not
// show its title" is asserted about a string the live one proves is
// findable. Two different titles would let a misspelled query answer
// `null` and keep the assertion green.
const TITLE = "共有しているタイトル";

const BODY = "メモの本文";

const LIVE_DOCUMENT_ID = "01890000-0000-7000-8000-00000000live";
const TRASHED_DOCUMENT_ID = "01890000-0000-7000-8000-0000000000tr";

function sourceDocument(
  overrides: Partial<SourceDocumentView> = {},
): SourceDocumentView {
  return {
    documentId: LIVE_DOCUMENT_ID,
    title: TITLE,
    isTrashed: false,
    ...overrides,
  };
}

function timelineItem(
  documents: readonly SourceDocumentView[],
): TimelineItemView {
  return {
    id: "01890000-0000-7000-8000-0000000000m1",
    body: BODY,
    postedAt: AT,
    updatedAt: AT,
    latestRevisionNumber: 1,
    version: 1,
    sourceDocuments: documents,
  };
}

describe("MemoEntry's source documents", () => {
  it("draws the live document as a link to it and the trashed one as plain text", async () => {
    await renderWithRouter(
      <MemoEntry
        item={timelineItem([
          sourceDocument(),
          sourceDocument({
            documentId: TRASHED_DOCUMENT_ID,
            isTrashed: true,
          }),
        ])}
      />,
    );

    expect(screen.getByText(TITLE).closest("a")?.getAttribute("href")).toBe(
      `/documents/${LIVE_DOCUMENT_ID}`,
    );

    const trashed = screen.getByText("削除済みのドキュメント");
    expect(trashed.closest("a")).toBe(null);
    // `sourceDocumentStep` swaps the label rather than only dropping the
    // link, so the trashed document's own title is gone from its step.
    // The scope is that step alone — the live one above carries the same
    // string and proves the query finds it.
    expect(within(trashed).queryByText(TITLE)).toBe(null);
    expect(screen.getAllByText(TITLE)).toHaveLength(1);
    // The trail is drawn right after the body, which is what makes the
    // empty case below a claim about the trail rather than about nothing
    // in particular.
    expect(
      screen
        .getByText(BODY)
        .closest("p")
        ?.nextElementSibling?.contains(trashed),
    ).toBe(true);
  });

  // A memo nothing points at draws nothing rather than an empty row.
  it("draws no trail at all when the memo fed no document", async () => {
    await renderWithRouter(<MemoEntry item={timelineItem([])} />);

    expect(screen.queryByText(TITLE)).toBe(null);
    expect(screen.queryByText("削除済みのドキュメント")).toBe(null);
    // `SourceDocumentLinks` returns `null` rather than an empty
    // container, so nothing at all follows the body.
    expect(screen.getByText(BODY).closest("p")?.nextElementSibling).toBe(null);
  });
});
```

---

## 項目8（スモーク）

### コマンド
```sh
pnpm test:unit --project dom --reporter=verbose apps/web/app/components/document/__tests__/documentNotFound.dom.test.tsx
```
### 出力
```
$ vitest run --project dom --reporter=verbose apps/web/app/components/document/__tests__/documentNotFound.dom.test.tsx

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_01EwAEASXbyygHrXuCM6jCJo

stderr | apps/web/app/components/document/__tests__/documentNotFound.dom.test.tsx > DocumentNotFound > says the document is not there and offers the topic list as the way back
An update to Transitioner inside a test was not wrapped in act(...).

When testing, code that causes React state updates should be wrapped into act(...):

act(() => {
  /* fire events that update state */
});
/* assert on the output */

This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act
(同文言のブロックが Transitioner / MatchImpl / MatchesInner / MatchInnerImpl について複数回繰り返される)

 ✓ |dom| apps/web/app/components/document/__tests__/documentNotFound.dom.test.tsx > DocumentNotFound > says the document is not there and offers the topic list as the way back 74ms
 ✓ |dom| apps/web/app/components/document/__tests__/documentNotFound.dom.test.tsx > DocumentNotFound > evaluates the DocumentFeed module graph under jsdom 156ms

 Test Files  1 passed (1)
      Tests  2 passed (2)
   Start at  23:25:22
   Duration  941ms (transform 89ms, setup 0ms, import 145ms, tests 231ms, environment 478ms)
```

### コマンド
```sh
pnpm exec vitest list --filesOnly --project dom
```
### 出力
```
[dom] apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx
[dom] apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx
[dom] apps/web/app/components/document/__tests__/documentFeed.dom.test.tsx
[dom] apps/web/app/components/document/__tests__/documentNotFound.dom.test.tsx
```

### コマンド
```sh
pnpm exec vitest list --filesOnly | grep renderWithRouter; echo "exit=$?"
```
### 出力
```
exit=1
```

### コマンド
```sh
cat apps/web/app/components/__tests__/renderWithRouter.tsx
```
### 出力（全文）
```tsx
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  rootRouteId,
  RouterProvider,
} from "@tanstack/react-router";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";

/**
 * Renders a component that needs a router around it.
 *
 * `Link` reads its router from context and resolves its `to` against the
 * registered route tree, so a component carrying one cannot be rendered
 * bare. Mocking `Link` away would render it, but at the cost of the thing
 * most of these tests are about — where a row leads — so the harness
 * builds a real memory-history router instead and draws `ui` from the root
 * route's `component`.
 *
 * **The stub routes have to track the `to` values of whatever is under
 * test.** `Link` itself interpolates `to` / `params` without consulting the
 * route tree, so the tree is made load-bearing here instead: after the
 * render every internal `href` on the page is fed back through
 * `router.matchRoutes`, and an href that lands on nothing but the root
 * route throws. Add a component whose `to` has no stub behind it and the
 * test goes red naming the href.
 *
 * **Limit: what that check verifies is that the href built from `to` /
 * `params` hits a path in this route tree — nothing more.** The stubs
 * reproduce neither the `/` route's `validateSearch`
 * (`timelineSearchSchema.parse`) nor any search serialization production
 * configures, and the check reads only the pathname, so an asserted href's
 * search string is still the one *this harness* built. Change how
 * production serializes search and these tests stay green. Anchors that do
 * not start with `/` (external links, in-page fragments) are not checked
 * at all.
 */
export async function renderWithRouter(ui: ReactNode) {
  const rootRoute = createRootRoute({ component: () => ui });
  const routeTree = rootRoute.addChildren([
    createRoute({ getParentRoute: () => rootRoute, path: "/" }),
    createRoute({ getParentRoute: () => rootRoute, path: "/topics" }),
    createRoute({ getParentRoute: () => rootRoute, path: "/topics/$topicId" }),
    createRoute({
      getParentRoute: () => rootRoute,
      path: "/documents/$documentId",
    }),
    createRoute({
      getParentRoute: () => rootRoute,
      path: "/memos/$memoId/history",
    }),
  ]);
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  // Without this the first commit renders nothing: the router resolves its
  // initial match asynchronously.
  await router.load();
  const result = render(<RouterProvider router={router} />);
  assertHrefsHitTheRouteTree(result.container, router);
  return result;
}

function assertHrefsHitTheRouteTree(
  container: HTMLElement,
  router: { matchRoutes: (pathname: string) => Array<{ routeId: string }> },
) {
  for (const anchor of container.querySelectorAll("a[href]")) {
    const href = anchor.getAttribute("href") ?? "";
    if (!href.startsWith("/")) continue;
    const pathname = new URL(href, "http://harness.invalid").pathname;
    const matched = router.matchRoutes(pathname);
    const last = matched.at(-1);
    if (last === undefined || last.routeId === rootRouteId) {
      throw new Error(
        `renderWithRouter: the href ${href} matches no route in the harness's stub tree. Add the route it needs to renderWithRouter, or fix the \`to\` that built it.`,
      );
    }
  }
}
```

### コマンド
```sh
git grep -n 'conditions\|deps\|biome-ignore\|as any\|as unknown' -- vitest.config.dom.ts apps/web/app/components/__tests__/renderWithRouter.tsx; echo "exit=$?"
```
### 出力
```
exit=1
```

---

## 項目9（docs/test.md の DOM 節）

### コマンド
```sh
git diff $(git merge-base main HEAD) -- docs/test.md
```
### 出力
```diff
diff --git a/docs/test.md b/docs/test.md
index 563e3ef..d8baf21 100644
--- a/docs/test.md
+++ b/docs/test.md
@@ -6,12 +6,24 @@ Tests are classified along two axes: **layer × purpose**. By separating a fast
 
 ### Unit (`pnpm test:unit`)
 
-- **Targets**: domain-layer + application-layer logic (the pure parts).
+- **Targets**: domain-layer + application-layer logic (the pure parts), plus the pure logic behind `apps/web`'s screens — formatters, schemas, list state, and presentation-layer helpers.
 - **Dependencies**: the only fakes kept on hand are the four under `packages/core/src/application/__tests__/fakes/`: `FakeIdGenerator` (a deterministic UUIDv7 stream), `FakeLogger` (a recording Logger), `FakePasswordHasher` (a cheap deterministic digest), and `trippingIdentityGateway` (an `IdentityGateway` whose every entry throws). `Clock` can simply be passed to the usecase as a freestanding `now: Date`, and repository-style fakes are intentionally absent (the judgment being that imitating transaction / OCC with an in-memory fake is no substitute for integration). We don't aim to exhaustively cover application-layer logic with fakes; behavior verification is pushed onto integration tests.
 - **Aim**: invariants of the domain layer (value object / entity / the event-type roster), error-code branching, and the behavior of pure application-layer helpers like the constraint checks in `createDeliveryTuning`.
-- **Speed**: a few to a dozen-or-so milliseconds. `vitest.config.ts` excludes `**/*.integration.test.ts`, so nothing here touches a DB.
+- **Speed**: a few to a dozen-or-so milliseconds. `vitest.config.unit.ts` excludes `**/*.integration.test.ts` and `**/*.dom.test.{ts,tsx}`, so nothing here touches a DB or a DOM.
 - **Naming**: `**/__tests__/<target>.test.ts` (e.g. `entity.test.ts`, `eventTypeRoster.test.ts`, `tuning.test.ts`).
 
+### DOM (`pnpm test:unit`)
+
+- **Targets**: the rendering branches of `apps/web`'s components — which of two shapes a branch draws, and where a link leads. Three kinds are drawn: `"use client"` islands, server components that are pure functions of their props, and `async` data-loading leaves, the last by `await`ing the component and rendering the element it returned. Routes, loaders, `renderServerComponent` (Flight), hydration and CSS are **not** drawn: reaching them takes the Flight boundary and yields no branch these three do not already reach.
+- **Dependencies**: `jsdom`, `@testing-library/react` and its `@testing-library/dom` peer — and nothing else: no `setupFiles`, no vite plugin. A component carrying a `Link` or reading `useRouter` is drawn through the shared harness `apps/web/app/components/__tests__/renderWithRouter.tsx`, which builds a memory-history router with stub routes for the paths under test and, after the render, feeds every internal `href` on the page back through `router.matchRoutes` so that a `to` with no stub behind it goes red instead of silently building a URL nothing serves.
+- **Aim**: "what does this branch draw". Assert **both sides** of a branch — that the dead step is not a link *and* that the live one leads to the expected URL; asserting only the first stays green when every step is drawn dead. An assertion that something is **absent** takes the same string from the present side first (`getByText` finds it there, `queryByText` answers `null` inside the absent row), because a misspelled query answers `null` whether or not the branch works. Queries are accessibility-first (`getByRole` / `getByText`) plus `closest("a")` / `getAttribute("href")`. No snapshots — a diff whose meaning is buried in class names stops claiming that a branch does anything.
+- **Norm**: **when you add or change a rendering branch, add the DOM test with it.**
+- **Naming**: `apps/web/app/**/__tests__/<target>.dom.test.{ts,tsx}`. The unit project drops that suffix and this project's `include` claims it, rooted at `apps/web/app/`. **A file outside that root runs nowhere** — a correctly named test under `packages/core/` or `apps/web/scripts/` is dropped from the unit project by its suffix and claimed by no project here, so it reports nothing rather than failing. When you start putting DOM tests in another directory, add it to `vitest.config.dom.ts`'s `include` in the same change.
+- **Limits**:
+  - Nothing enforces the Norm mechanically; it is a review discipline. The branches actually covered are the ones the four files named here cover — `apps/web/app/components/document/__tests__/{documentNotFound,documentBoard,documentFeed}.dom.test.tsx` and `apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx` — and no more.
+  - What `renderWithRouter`'s href check verifies is that the href built from `to` / `params` hits a path in the harness's stub tree — nothing more. The stubs reproduce neither the `/` route's `validateSearch` nor any search serialization production configures, and the check reads only the pathname, so an asserted href's search string is still the URL the harness built. Change how production serializes search and these tests stay green. Anchors whose href does not start with `/` are not checked at all.
+  - For "the document is not there" the covered path is `DocumentFeed`'s own `isNotFoundError` catch **only**. The other way to that screen — the route refusing an undisplayable id (`isDisplayableDocumentId` → no feed → `DocumentNotFound`) — has a unit test for the predicate, but the connection from that predicate to what is drawn is still manual testing.
+
 ### Integration (`pnpm test:integration`)
 
 - **Targets**: the D1 adapter implementation, adapter × application integration, OCC (optimistic concurrency control) scenarios, and the Durable Object machinery — schema migrations, the job runner, the Outbox relay, and the queue handlers that consume what the relay publishes.
@@ -41,6 +53,7 @@ The `FakePasswordHasher` case is the criterion for adding a fake at all: the por
 
 - Even if you fake repositories / the UoW in-memory, you can't reproduce the essential adapter-derived behaviors like a `transactionSync` rollback or `ConflictError("OPTIMISTIC_LOCK_FAILURE")`. Logic tests for application services are better done at the integration layer (real SQLite), where they cover actual harm.
 - `Clock` is just a `() => Date`, so it's enough to construct a constant like `new Date(0)` within a test and pass it to the usecase / domain. There's no need to fake it as a port object.
+- A DOM test's `vi.mock` of a module is not a fake in this sense and never joins the roster above: it replaces a module the component under test imports (a request-scoped entry point, a usecase module), not an implementation of a port.
 
 ## Real DB test (integration) policy
 
@@ -48,7 +61,7 @@ The `FakePasswordHasher` case is the criterion for adding a fake at all: the por
 - `setupFiles` belongs to the **D1 project only**: `packages/core/src/adapters/d1/__tests__/setup.ts` applies the migrations and runs the `beforeEach` TRUNCATE. The DO project has none — a Durable Object is identified by its name, so its suites get per-test isolation by addressing a fresh locator (`nextUserId()` / `nextBucket()` in `packages/core/src/adapters/cloudflare/__tests__/helpers.ts`).
 - `createTestContainer()` (`packages/core/src/application/identity/__tests__/helpers.ts`) returns a production-equivalent request container wired to the two Durable Object bindings. It belongs to the **DO project**: the identity usecases have no D1 dependency left. The same module holds the seeding helpers those suites need — `inUserDataStorage` / `inDirectoryStorage` reach a Durable Object's SQLite directly, which is how the states no production caller can create yet (`credentialVersion` disagreement, a change in flight, a lockout, two locator generations) are set up. Adding an RPC that writes them instead would break "a table with no write path is adapter-owned".
 - The `afterEach` in that setup file asserts `_occ_guard` is empty after every test of the D1 project, and it is the only automated check that the OCC guard's CHECK leaves no rows behind (the dedicated libSQL-side test was deleted with that runtime in PR #39). Do not add a blanket `DELETE FROM _occ_guard` to the cleanup — it would silently mask exactly the schema regression this assertion exists to catch.
-- File names are `*.integration.test.ts`. The unit `vitest.config.ts` excludes this pattern and runs only unit tests.
+- File names are `*.integration.test.ts`. `vitest.config.unit.ts` excludes this pattern and runs only unit tests.
 - The suffix alone is not enough to get a file run: each project selects its tests through an explicit `include` allow-list of directories. `vitest.config.d1.ts` covers `packages/core/src/adapters/d1/`; `vitest.config.do.ts` covers `packages/core/src/adapters/cloudflare/`, `packages/core/src/application/` and `apps/web/app/worker/cloudflare/`. A new `*.integration.test.ts` outside both allow-lists is excluded from the unit suite by its suffix **and** claimed by neither project — it silently runs nowhere. When you add integration tests under a new directory, decide which project it belongs to — a D1 binding or a Durable Object — and add the directory to that project's `include` in the same change. `vitest.config.integration.ts` has no `include` of its own; adding one there changes nothing.
 - OCC in a Durable Object is a conditional `UPDATE` guarded on `version` whose matched-row count is read back through `updateMatchedRow`: zero matched rows raise `ConflictError("OPTIMISTIC_LOCK_FAILURE")` right there, and nothing above it retries. A test reaches that branch by handing `save` a `version` that is already stale — reading and writing inside one `run` callback cannot produce it, because the callback is fully synchronous and a Durable Object is single-threaded, so two such callers serialize and both succeed. No test races two OCC-guarded writes today; in one that did, which caller loses is not fixed, so keep the assertions loose enough to accept either.
 - Asserting that a projection **did not run** takes a sentinel, not a before/after comparison of the row. `upsertSearchEntry` keeps the rowid and writes back the same title, body and timestamp, so re-running it on unchanged data leaves the row byte-identical — a comparison passes whether or not the projection ran, and `version` and the revision count do not move on a no-op either. Write a value only the projection owns (`search_entries.body`) from the test, run the operation, and assert the value survives: re-running would overwrite it with the entity's own text. `markSearchEntry` / `PROJECTION_MARK` in `packages/core/src/application/memo/__tests__/helpers.ts` are the shipped form.
@@ -61,7 +74,7 @@ The `FakePasswordHasher` case is the criterion for adding a fake at all: the por
 
 ## Timeout / flakiness
 
-- The configs currently use Vitest's default timeouts. Unit tests finish in a few hundred milliseconds; if an integration test needs a longer ceiling, set `testTimeout` in the project config that owns it — `vitest.config.d1.ts` or `vitest.config.do.ts` — rather than slowing the unit suite. A `test` option on `vitest.config.integration.ts` does not reach either project: in projects mode the root config only lists them.
+- The configs currently use Vitest's default timeouts. Unit tests finish in a few hundred milliseconds; if an integration test needs a longer ceiling, set `testTimeout` in the project config that owns it — `vitest.config.d1.ts` or `vitest.config.do.ts` — rather than slowing the unit suite. A `test` option on `vitest.config.integration.ts` does not reach either project: in projects mode the root config only lists them. The same holds for `vitest.config.ts`, which lists `vitest.config.unit.ts` and `vitest.config.dom.ts` and carries no `test` options of its own.
 - The D1 adapter has **no** built-in transient retry, so there is no retry backoff to tune. `SQLITE_BUSY` / `SQLITE_LOCKED` are connection-level conditions the D1 binding handles upstream of the adapter, and whatever still reaches the caller is a signal, not a retry candidate (`packages/core/src/adapters/d1/repositories/helpers.ts`).
 - No suite asserts on elapsed time. A Miniflare timing is a local number, not a production one, so a threshold on it turns ordinary CI variance into a red build whose failure reads as broken behavior. When a decision needs the order of magnitude, take the measurement through an existing suite as a one-off, and record the number **with the conditions it was taken under** wherever that decision lives — the suite keeps asserting behavior only. The limit that comes with it: such a number is a snapshot and nothing re-takes it when the code moves.
 - Two integration tests run work concurrently: `loginWithPassword.integration.test.ts` overlaps two failing logins on one credential and holds both at a fake hasher's barrier until each has read the abuse counters, which makes the interleaving deterministic rather than raced, and `registerWithPassword.integration.test.ts` fires two registrations of one address but asserts only that exactly one wins, because which one is not fixed. Everywhere else the Durable Object suites race nothing: contention over a row is expressed by seeding its lease and `owner_token` state and then running one pass, not by firing two callers. Nothing races two OCC-guarded writes yet — that is the one shape with two possible outcomes (see "Real DB test (integration) policy" above), so a new test of that kind should assert loosely enough to accept both before reaching for per-test `test.extend` / `vi.useFakeTimers`.
@@ -73,6 +86,7 @@ The `FakePasswordHasher` case is the criterion for adding a fake at all: the por
 | All | `pnpm test` |
 | Unit only | `pnpm test:unit` |
 | Integration only (Workers pool: D1 + Durable Objects) | `pnpm test:integration` (alias of `pnpm test:integration:cf`) |
+| DOM only (the jsdom project inside the unit run) | `pnpm test:unit --project dom` |
 | A single file or path pattern | `pnpm test:unit packages/core/src/domain/identity` |
 
 ## Coverage
@@ -81,4 +95,4 @@ Coverage numbers are not enforced. Rules of thumb:
 
 - **Domain**: aim for ~100%. Logic is local and easy to fully cover, and a missing test translates directly into a broken invariant.
 - **Application + Adapter (integration)**: per "representative path". Provide at least one for each route, such as OCC success / OCC failure, same-tx placement of the outbox row, per-row isolation in the Outbox relay (one row that cannot be published backs off without touching the others), and the race of a concurrent delete. For usecase orchestration coverage, prioritize confirming it "ran on a real DB" via integration over exhaustive coverage with fakes.
-- **Frontend**: the bare minimum. The server function's wire-type boundary and UI logic are broadly covered by the behavior of Conform / Zod and `useActionState` / `useOptimistic`.
+- **Frontend**: rendering branches are held by the DOM tests (the DOM section above is the authority on which ones, and where the cover stops); the pure logic behind the screens — formatters, schemas, list state, presentation-layer helpers — is held by unit tests (the Unit section above); what is left, such as form validation as the reader meets it and how the optimistic UI looks, stays manual testing.
```

### コマンド
```sh
git grep -n 'apps/web/app/\*\*/__tests__/' -- docs/test.md
```
### 出力
```
docs/test.md:21:- **Naming**: `apps/web/app/**/__tests__/<target>.dom.test.{ts,tsx}`. The unit project drops that suffix and this project's `include` claims it, rooted at `apps/web/app/`. **A file outside that root runs nowhere** — a correctly named test under `packages/core/` or `apps/web/scripts/` is dropped from the unit project by its suffix and claimed by no project here, so it reports nothing rather than failing. When you start putting DOM tests in another directory, add it to `vitest.config.dom.ts`'s `include` in the same change.
exit=0
```

### コマンド
```sh
git grep -n 'pnpm test:unit --project dom' -- docs/test.md
```
### 出力
```
docs/test.md:89:| DOM only (the jsdom project inside the unit run) | `pnpm test:unit --project dom` |
exit=0
```

### コマンド
```sh
git grep -n 'dom.test' -- docs/test.md
```
### 出力
```
docs/test.md:12:- **Speed**: a few to a dozen-or-so milliseconds. `vitest.config.unit.ts` excludes `**/*.integration.test.ts` and `**/*.dom.test.{ts,tsx}`, so nothing here touches a DB or a DOM.
docs/test.md:21:- **Naming**: `apps/web/app/**/__tests__/<target>.dom.test.{ts,tsx}`. The unit project drops that suffix and this project's `include` claims it, rooted at `apps/web/app/`. **A file outside that root runs nowhere** — a correctly named test under `packages/core/` or `apps/web/scripts/` is dropped from the unit project by its suffix and claimed by no project here, so it reports nothing rather than failing. When you start putting DOM tests in another directory, add it to `vitest.config.dom.ts`'s `include` in the same change.
docs/test.md:23:  - Nothing enforces the Norm mechanically; it is a review discipline. The branches actually covered are the ones the four files named here cover — `apps/web/app/components/document/__tests__/{documentNotFound,documentBoard,documentFeed}.dom.test.tsx` and `apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx` — and no more.
```

### コマンド
```sh
git diff $(git merge-base main HEAD) -- docs/frontend_implementation_example.md
```
### 出力
```diff
diff --git a/docs/frontend_implementation_example.md b/docs/frontend_implementation_example.md
index d937c52..63d983f 100644
--- a/docs/frontend_implementation_example.md
+++ b/docs/frontend_implementation_example.md
@@ -10,6 +10,7 @@ The `todo` domain used throughout is the template's own sample and has been dele
 - **list ownership in a client island** (`useOptimistic` over the loader-seeded list, plus cursor paging held beside it): `apps/web/app/routes/_app/index.tsx` + `apps/web/app/components/timeline/{TimelineFeed,TimelineBoard}`. The composer lives in the same island because it is drawn outside the list and its submit is a membership change
 - **in-item mutation** (an inline rewrite the leaf survives: a leaf-owned `useOptimistic`, the leaf's own server function, and the leaf's own error UI): `apps/web/app/components/timeline/MemoEntry`
 - **create form that navigates away** (`useActionState` over fields a failure leaves untouched, then `router.invalidate()` and a navigate to the page that was just created): `apps/web/app/components/documentEdit/DocumentEditorBoard`. There is no optimistic list here because the form leaves for another route on success; what it attaches before the save is plain state, since nothing is written until the save
+- **DOM tests for rendering branches**: `apps/web/app/**/__tests__/*.dom.test.{ts,tsx}`, drawn through the shared memory-router harness `apps/web/app/components/__tests__/renderWithRouter.tsx`. What they cover, when one is owed, and where the cover stops is the DOM section of `docs/test.md`
 
 Basic design principles:
```

### コマンド
```sh
git grep -n 'frontend_implementation_example' -- CLAUDE.md
```
### 出力
```
CLAUDE.md:60:Which patterns have a shipped reference implementation, and where, is recorded in the preamble of `docs/frontend_implementation_example.md`.
CLAUDE.md:62:Ownership follows the kind of change. **In-item mutations** (a field toggle, an inline rename) don't change list membership and the leaf survives them, so the leaf owns its server function, its item-local `useOptimistic`, and its error UI. **List-membership changes** (add/remove) can't use an item-local `useOptimistic` — they're a parent-state change — so move list ownership to a client island seeded by the loader and have the owner run the server function for them. Delete in particular must run in the owner: the optimistic removal unmounts the leaf before the request settles, so a leaf-owned delete would discard its own error UI. Add is dispatched from the form's action because the form lives outside the list and survives the round trip. Every mutation reconciles with `router.invalidate()`; the optimistic list re-bases onto the refetched data. `docs/frontend_implementation_example.md` carries the worked example of the list-owner half.
CLAUDE.md:121:See `docs/backend_implementation_example.md` / `docs/frontend_implementation_example.md` for concrete implementation patterns.
```

### コマンド
```sh
git status --porcelain CLAUDE.md; echo "exit=$?"
```
### 出力
```
exit=0
```

---

## 項目10（Coverage 節と stale 参照）

### コマンド
```sh
git grep -n 'Conform' -- docs/; echo "exit=$?"
```
### 出力
```
docs/frontend_implementation_example.md:749:- When you want to display `fieldErrors` **on a per-field basis**, just branch on `state.error?.kind === "validation"`. This form suffices without separately introducing Conform + `parseWithZod`. Since validation is consolidated on the server-side Zod, it arrives in the same `ValidationError` envelope no matter which entry point (server function / route loader / test) calls it.
docs/frontend_implementation_example.md:752:## Client validation with Conform
docs/frontend_implementation_example.md:754:An example combining Conform's client validation + `useServerFn`.
exit=0
```

### コマンド
```sh
git grep -n 'vitest.config' -- docs/test.md
```
### 出力
```
docs/test.md:12:- **Speed**: a few to a dozen-or-so milliseconds. `vitest.config.unit.ts` excludes `**/*.integration.test.ts` and `**/*.dom.test.{ts,tsx}`, so nothing here touches a DB or a DOM.
docs/test.md:21:- **Naming**: `apps/web/app/**/__tests__/<target>.dom.test.{ts,tsx}`. The unit project drops that suffix and this project's `include` claims it, rooted at `apps/web/app/`. **A file outside that root runs nowhere** — a correctly named test under `packages/core/` or `apps/web/scripts/` is dropped from the unit project by its suffix and claimed by no project here, so it reports nothing rather than failing. When you start putting DOM tests in another directory, add it to `vitest.config.dom.ts`'s `include` in the same change.
docs/test.md:60:- `pnpm test:integration:cf` runs every integration suite inside a **Workers isolate** via `vitest-pool-workers`. `vitest.config.integration.ts` is a thin delegation: it lists two projects and nothing else. The pool configuration lives in each of them — `vitest.config.d1.ts` (a Miniflare D1 binding) and `vitest.config.do.ts` (SQLite-backed Durable Objects and a test entry for `main`) — because `@cloudflare/vitest-pool-workers` configures `main` and `durableObjects` per pool, that is, per project.
docs/test.md:64:- File names are `*.integration.test.ts`. `vitest.config.unit.ts` excludes this pattern and runs only unit tests.
docs/test.md:65:- The suffix alone is not enough to get a file run: each project selects its tests through an explicit `include` allow-list of directories. `vitest.config.d1.ts` covers `packages/core/src/adapters/d1/`; `vitest.config.do.ts` covers `packages/core/src/adapters/cloudflare/`, `packages/core/src/application/` and `apps/web/app/worker/cloudflare/`. A new `*.integration.test.ts` outside both allow-lists is excluded from the unit suite by its suffix **and** claimed by neither project — it silently runs nowhere. When you add integration tests under a new directory, decide which project it belongs to — a D1 binding or a Durable Object — and add the directory to that project's `include` in the same change. `vitest.config.integration.ts` has no `include` of its own; adding one there changes nothing.
docs/test.md:77:- The configs currently use Vitest's default timeouts. Unit tests finish in a few hundred milliseconds; if an integration test needs a longer ceiling, set `testTimeout` in the project config that owns it — `vitest.config.d1.ts` or `vitest.config.do.ts` — rather than slowing the unit suite. A `test` option on `vitest.config.integration.ts` does not reach either project: in projects mode the root config only lists them. The same holds for `vitest.config.ts`, which lists `vitest.config.unit.ts` and `vitest.config.dom.ts` and carries no `test` options of its own.
```

---

## 項目11（標準ゲート）

### コマンド
```sh
pnpm typecheck; echo "typecheck exit=$?"
```
### 出力
```
$ tsgo && pnpm -r typecheck
Scope: 3 of 4 workspace projects
infra/cloudflare/pulumi typecheck$ tsc --noEmit
packages/core typecheck$ tsgo
packages/core typecheck: Done
infra/cloudflare/pulumi typecheck: Done
apps/web typecheck$ tsgo && tsgo -p tsconfig.state.json
apps/web typecheck: Done
typecheck exit=0
```

### コマンド
```sh
pnpm lint; echo "lint exit=$?"
```
### 出力
```
$ biome lint
Checked 343 files in 169ms. No fixes applied.
lint exit=0
```

### コマンド
```sh
pnpm format:check; echo "format exit=$?"
```
### 出力
```
$ biome format
Checked 364 files in 64ms. No fixes applied.
format exit=0
```

### コマンド
```sh
pnpm test; echo "test exit=$?"
```
### 出力
```
$ pnpm test:unit && pnpm test:integration
$ vitest run

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_01EwAEASXbyygHrXuCM6jCJo


 Test Files  67 passed (67)
      Tests  1388 passed (1388)
   Start at  23:26:08
   Duration  3.41s (transform 2.89s, setup 0ms, import 7.16s, tests 2.38s, environment 3.77s)

$ pnpm test:integration:cf
$ vitest run --config vitest.config.integration.ts

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_01EwAEASXbyygHrXuCM6jCJo


 Test Files  37 passed (37)
      Tests  573 passed (573)
   Start at  23:26:13
   Duration  8.83s (transform 3.13s, setup 174ms, import 17.12s, tests 15.92s, environment 2ms)

test exit=0
```

---

## 項目E1（分岐反転 — production を一時変更、revert 済み）

### 手順1: apps/web/app/components/document/format.ts の `sourceMemoStep` を反転

変更前:
```ts
export function sourceMemoStep(source: SourceMemoView): TrailStep {
  return source.deleted
    ? { kind: "static", label: "削除済みのメモ" }
    : { kind: "link", label: source.snippet };
}
```

変更後:
```ts
export function sourceMemoStep(source: SourceMemoView): TrailStep {
  return !source.deleted
    ? { kind: "static", label: "削除済みのメモ" }
    : { kind: "link", label: source.snippet };
}
```

### 手順2: コマンド
```sh
pnpm test:unit --project dom apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx
```
### 出力
```
exit=1
$ vitest run --project dom apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_01EwAEASXbyygHrXuCM6jCJo

stderr | apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx > DocumentBoard's source memos > draws the live memo as a link into the timeline and the deleted one as plain text
(act(...) 警告が複数回出力)

 ❯ |dom| apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx (3 tests | 1 failed) 103ms
     × draws the live memo as a link into the timeline and the deleted one as plain text 39ms

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  |dom| apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx > DocumentBoard's source memos > draws the live memo as a link into the timeline and the deleted one as plain text
AssertionError: expected '/?memoId=01890000-0000-7000-8000-0000…' to contain 'memoId=01890000-0000-7000-8000-000000…'

Expected: "memoId=01890000-0000-7000-8000-00000000live"
Received: "/?memoId=01890000-0000-7000-8000-0000000000de"

 ❯ apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx:61:18
     59|     const href = screen.getByText(SNIPPET).closest("a")?.getAttribute(…
     60|     expect(href).toMatch(/^\/\?/);
     61|     expect(href).toContain(`memoId=${LIVE_MEMO_ID}`);
       |                  ^
     62|
     63|     expect(screen.getByText("削除済みのメモ").closest("a")).toBe(null);

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯


 Test Files  1 failed (1)
      Tests  1 failed | 2 passed (3)
   Start at  23:26:35
   Duration  977ms (transform 59ms, setup 0ms, import 209ms, tests 103ms, environment 559ms)

[ELIFECYCLE] Command failed with exit code 1.
exit=1
```

### 手順3
```sh
git checkout -- apps/web/app/components/document/format.ts
```
実行済み。

### 手順4: apps/web/app/components/timeline/format.ts の `sourceDocumentStep` を反転

変更前:
```ts
export function sourceDocumentStep(document: SourceDocumentView): TrailStep {
  return document.isTrashed
    ? { kind: "static", label: "削除済みのドキュメント" }
    : { kind: "link", label: document.title };
}
```

変更後:
```ts
export function sourceDocumentStep(document: SourceDocumentView): TrailStep {
  return !document.isTrashed
    ? { kind: "static", label: "削除済みのドキュメント" }
    : { kind: "link", label: document.title };
}
```

### 手順5: コマンド
```sh
pnpm test:unit --project dom apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx
```
### 出力
```
exit=1
$ vitest run --project dom apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_01EwAEASXbyygHrXuCM6jCJo

stderr | apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx > MemoEntry's source documents > draws the live document as a link to it and the trashed one as plain text
(act(...) 警告が複数回出力)

 ❯ |dom| apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx (2 tests | 1 failed) 44ms
     × draws the live document as a link to it and the trashed one as plain text 38ms

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  |dom| apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx > MemoEntry's source documents > draws the live document as a link to it and the trashed one as plain text
AssertionError: expected '/documents/01890000-0000-7000-8000-00…' to be '/documents/01890000-0000-7000-8000-00…' // Object.is equality

Expected: "/documents/01890000-0000-7000-8000-00000000live"
Received: "/documents/01890000-0000-7000-8000-0000000000tr"

 ❯ apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx:62:72
     60|     );
     61|
     62|     expect(screen.getByText(TITLE).closest("a")?.getAttribute("href"))…
       |                                                                        ^
     63|       `/documents/${LIVE_DOCUMENT_ID}`,
     64|     );

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯


 Test Files  1 failed (1)
      Tests  1 failed | 1 passed (2)
   Start at  23:26:49
   Duration  1.03s (transform 117ms, setup 0ms, import 350ms, tests 44ms, environment 531ms)

[ELIFECYCLE] Command failed with exit code 1.
exit=1
```

### 手順6
```sh
git checkout -- apps/web/app/components/timeline/format.ts
```
実行済み。

### 手順7: コマンド
```sh
git status --porcelain apps/web/app/components/document/format.ts apps/web/app/components/timeline/format.ts
```
### 出力
```
(空)
```

---

## 項目E2（allow-list の根の外／内）

### コマンド
```sh
printf 'import { expect, it } from "vitest";\nit("x", () => { expect(1).toBe(1); });\n' > packages/core/src/domain/identity/__tests__/tmp.dom.test.ts
pnpm exec vitest list --filesOnly | grep tmp.dom.test; echo "exit=$?"
```
### 出力
```
exit=1
```

### コマンド
```sh
rm packages/core/src/domain/identity/__tests__/tmp.dom.test.ts
printf 'import { expect, it } from "vitest";\nit("x", () => { expect(document).toBeDefined(); });\n' > apps/web/app/components/__tests__/tmp.dom.test.ts
pnpm exec vitest list --filesOnly | grep tmp.dom.test; echo "exit=$?"
```
### 出力
```
[dom] apps/web/app/components/__tests__/tmp.dom.test.ts
exit=0
```

### コマンド
```sh
rm apps/web/app/components/__tests__/tmp.dom.test.ts
git status --porcelain
```
### 出力
```
(空)
```

---

## 項目E3（プロジェクト絞り込み）

### コマンド
```sh
pnpm test:unit --project dom
```
### 出力
```
$ vitest run --project dom

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_01EwAEASXbyygHrXuCM6jCJo


 Test Files  4 passed (4)
      Tests  10 passed (10)
   Start at  23:27:07
   Duration  1.38s (transform 470ms, setup 0ms, import 1.41s, tests 596ms, environment 2.81s)
```

### コマンド
```sh
pnpm test:unit --project unit
```
### 出力
```
$ vitest run --project unit

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_01EwAEASXbyygHrXuCM6jCJo


 Test Files  63 passed (63)
      Tests  1378 passed (1378)
   Start at  23:27:11
   Duration  2.51s (transform 2.33s, setup 0ms, import 5.81s, tests 1.70s, environment 5ms)
```

---

## 項目E4（jsdom のモジュール解決）

### コマンド
```sh
pnpm test:unit --project dom apps/web/app/components/document/__tests__/documentNotFound.dom.test.tsx
```
### 出力
```
$ vitest run --project dom apps/web/app/components/document/__tests__/documentNotFound.dom.test.tsx

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_01EwAEASXbyygHrXuCM6jCJo


 Test Files  1 passed (1)
      Tests  2 passed (2)
   Start at  23:27:16
   Duration  735ms (transform 86ms, setup 0ms, import 113ms, tests 209ms, environment 326ms)
```
この実行では `"use client"` 関連の警告や `UNRESOLVED_IMPORT` 等のノイズ行は出力に含まれていなかった（ノイズ行なし）。
（注: 項目8・項目7・項目6・項目4で `--reporter=verbose` を付けて実行した際は React の act(...) 警告が stderr に出力されている。本項目のコマンドは `--reporter=verbose` を付けていない。）

---

## 項目I（既存機能への影響）

### コマンド
```sh
git diff --name-only $(git merge-base main HEAD)
```
### 出力
```
.thread/100/adr.md
.thread/100/plan.md
.thread/100/progress.md
.thread/100/steps.md
.thread/100/testing.md
apps/web/app/components/__tests__/renderWithRouter.tsx
apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx
apps/web/app/components/document/__tests__/documentFeed.dom.test.tsx
apps/web/app/components/document/__tests__/documentNotFound.dom.test.tsx
apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx
apps/web/package.json
docs/frontend_implementation_example.md
docs/test.md
package.json
pnpm-lock.yaml
vitest.config.d1.ts
vitest.config.dom.ts
vitest.config.ts
vitest.config.unit.ts
```

### コマンド
```sh
git status --porcelain vitest.config.integration.ts vitest.config.d1.ts vitest.config.do.ts; echo "exit=$?"
```
### 出力
```
exit=0
```

---

## 最後の git status --porcelain

### コマンド
```sh
git status --porcelain
```
### 出力
```
(空)
```

---

## 再実行（手順書修正後）: 既存機能への影響確認

### コマンド
```sh
git diff --name-only $(git merge-base main HEAD)
```
### 出力
```
.thread/100/adr.md
.thread/100/plan.md
.thread/100/progress.md
.thread/100/steps.md
.thread/100/testing.md
apps/web/app/components/__tests__/renderWithRouter.tsx
apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx
apps/web/app/components/document/__tests__/documentFeed.dom.test.tsx
apps/web/app/components/document/__tests__/documentNotFound.dom.test.tsx
apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx
apps/web/package.json
docs/frontend_implementation_example.md
docs/test.md
package.json
pnpm-lock.yaml
vitest.config.d1.ts
vitest.config.dom.ts
vitest.config.ts
vitest.config.unit.ts
```

### コマンド
```sh
git status --porcelain vitest.config.integration.ts vitest.config.d1.ts vitest.config.do.ts; echo "exit=$?"
```
### 出力
```
exit=0
```

### コマンド
```sh
git diff --name-only $(git merge-base main HEAD) -- vitest.config.integration.ts vitest.config.d1.ts vitest.config.do.ts
```
### 出力
```
vitest.config.d1.ts
```

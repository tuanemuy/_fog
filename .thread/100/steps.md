# 実装手順 — Issue #100

## 設計

このIssueはテスト基盤の整備で、production のレイヤー（ドメイン / ユースケース / アダプター）には一切触れない。設計の「内側」に当たるのは**テスト対象の境界** — 何をレンダリングし、何を差し替えるか — で、それを先に決めてから設定・依存・ファイル構成を導出する。境界そのものの根拠とトレードオフは `adr.md`（ADR-001〜004）にある。ここには決まった内容だけを書く。

### ドメインモデルへの影響

なし。

### ユースケース / アプリケーションロジック

なし。`DocumentFeed` のテストで `@repo/core/application/knowledge/{getDocument,listDocumentSourceMemos,getTopic}` をモジュール単位で差し替えるが、これはテストファイル内の `vi.mock` であって、usecase 側の変更ではない。

### アダプター / 永続化 / 外部連携

なし。DOM プロジェクトは Miniflare も DB も使わない。

### テスト対象の境界（この Issue の設計の中心）

DOM プロジェクトが描くもの:

1. **`"use client"` 島** — `MemoEntry` など。TanStack Router のコンテキストが要るので共有ハーネス経由で描く。
2. **props の純関数であるサーバーコンポーネント** — `DocumentBoard` / `DocumentNotFound` など。I/O も server-only import も持たないので、そのまま描ける（`Link` があればハーネス経由）。
3. **`async` なデータ取得 leaf** — `DocumentFeed` など。`await Feed(props)` で要素を取り出し、それを描く。差し替えるのは3種類だけ:
   - `getContainer`（`@repo/core/application/di/containerStore`）
   - `requireUserId`（`@/presentation/currentUser`）
   - leaf が動的 import する usecase モジュール

   `serverData` / `react.cache` / `Promise.all` / `guardStreamedRender` / `isNotFoundError` 分岐は本物のまま走る。**失敗経路では `guardStreamedRender` の翻訳とロギングも本物が走る** — `isRedirect` / `isNotFound` 以外は `toClientError` を通って `AppServerError` になり、`kind: "system" | "unknown"` は `redactForClient` で `code: null` / message 差し替えのうえ `getContainer()` 経由で `logger.error` に渡る。したがって差し替えるコンテナには `logger` が要る。

対象外: ルート・loader・`renderServerComponent`（Flight）・ハイドレーション・CSS。

この境界が成立する理由は実測済み（`research.md`）— `@tanstack/react-start/server-only` は空モジュールで、`createServerFn(...).handler(fn)` は Start コンパイラ無しでも評価できるため、`apps/web` のモジュールグラフは素の vitest でそのまま読み込める。

### vitest プロジェクトの住み分け

```
vitest.config.ts               # projects: ["vitest.config.unit.ts", "vitest.config.dom.ts"] だけ
├── vitest.config.unit.ts      # name: "unit",  environment: "node"  （現行 vitest.config.ts の中身を移設）
└── vitest.config.dom.ts       # name: "dom",   environment: "jsdom"
                               #   include: ["apps/web/app/**/__tests__/*.dom.test.{ts,tsx}"]

vitest.config.integration.ts   # 既存。変更なし
├── vitest.config.d1.ts
└── vitest.config.do.ts
```

- `unit` は `**/*.dom.test.{ts,tsx}` を exclude に加える（`**/*.integration.test.ts` と同じ扱い）。**`.tsx` だけを見ない** — JSX を含まない DOM テスト（ハーネス自身の検証など）を `.dom.test.ts` で書くと unit の exclude をすり抜けて node 環境に誤配され、`document is not defined` という原因を指さない失敗になる。両側を `{ts,tsx}` にすれば規約は「DOM が要るかどうか」だけになる。
- `dom` の `include` は明示 allow-list で、**根は `apps/web/app/` である**。両方から漏れたファイルはどこでも走らない — 既存 integration 側と同じ穴なので、`docs/test.md` には既存 L52（各 integration プロジェクトが覆うディレクトリの列挙）と同じ粒度で、**命名規約と根を同じ行に**書く。
- 両プロジェクトとも `resolve: { tsconfigPaths: true }` と `globals: true` を持つ（`@/` の解決と、`@testing-library/react` の自動 cleanup 登録に要る）。`globals: true` が要るのは後者のためだけなので、その理由を `vitest.config.dom.ts` のコメントに書き、**テスト本体は既存の `apps/web` の慣行どおり `vitest` からの明示 import で書く**（`apps/web/tsconfig.json` の `types` は `["node", "vite/client"]` で `vitest/globals` を含まない）。

### UI / プレゼンテーション

production の UI は変更しない。テスト側に置くのは共有ハーネス1本:

`apps/web/app/components/__tests__/renderWithRouter.tsx`

- メモリ履歴のルーターを組み、root route の `component` が渡された要素を描く。
- 子として被検体が `to` に指定しうるパスのスタブルートを登録する: `/`, `/topics`, `/topics/$topicId`, `/documents/$documentId`, `/memos/$memoId/history`。
- `await router.load()` の後に `render(<RouterProvider router={router} />)` を返す `async` 関数。
- 限界: スタブルートは production の `/` ルートが持つ `validateSearch`（`timelineSearchSchema.parse`）や search のシリアライズを再現しない。href の値を主張するテスト（AC-4）は、production ではなくこのハーネスが組んだ URL を見ている。
- `*.dom.test.{ts,tsx}` に一致しないので、どのプロジェクトの `include` にも拾われない（テストファイルではなくヘルパー）。
- 置き場所は `packages/core/src/application/__tests__/fakes/` が個別 `__tests__/` の上位に共有物を置いているのと同じ形。

### 既存ドキュメントへの影響

- `docs/test.md`
  - 「Test layer classification」に **DOM (`pnpm test:unit`)** の節を追加（対象・依存・狙い・**規範（いつ書くか）**・命名（allow-list の根つき）・限界3つ）。
  - 「Unit」節の記述を、node プロジェクトが `*.dom.test.{ts,tsx}` も落とすように更新。あわせて **Speed の行（L12）の `vitest.config.ts` を `vitest.config.unit.ts` に直す**。
  - 「Real DB test (integration) policy」の **L51「The unit `vitest.config.ts` excludes this pattern」を `vitest.config.unit.ts` に直す**。同節の allow-list の穴の説明が unit 側にも当てはまるようになったので、そのことを DOM 節に同じ形で書く。
  - 「Timeout / flakiness」節の **L64**「A `test` option on `vitest.config.integration.ts` does not reach either project: in projects mode the root config only lists them.」に、分割後は同じことがルート `vitest.config.ts` にも当てはまる旨を1文足す（同じ規律を `docs/test.md` とコードコメントの2種類の権威に分けない）。
  - 「Fake policy」に、DOM テストのモジュール差し替えは `packages/core/src/application/__tests__/fakes/` の roster に入るフェイクではない、という1文を足す。
  - 「Commands」表に `dom` プロジェクトだけを走らせる行を足す（`pnpm test:unit --project dom`）。
  - 「Coverage」の Frontend の**箇条書き1行だけ**を更新（AC-9）。現行の「Conform / Zod と `useActionState` / `useOptimistic` の挙動で広くカバーされる」は、Conform を使っていない点でも、描画分岐を何もカバーしていない点でも実態と合っていない。「Coverage numbers are not enforced」と Domain / Application + Adapter の行には触らない。
- `docs/frontend_implementation_example.md`
  - preamble の「What this repository actually ships」の箇条書きに1行足す: **描画分岐の DOM テスト** — `apps/web/app/components/**/__tests__/*.dom.test.tsx` と共有ハーネス `apps/web/app/components/__tests__/renderWithRouter.tsx`、規律の本文は `docs/test.md` の DOM 節、と参照を張る。規律そのものは複製しない。
  - これが `CLAUDE.md` からの到達経路になる（`CLAUDE.md` の Frontend 節が「Which patterns have a shipped reference implementation, and where, is recorded in the preamble of `docs/frontend_implementation_example.md`」と名指ししているのがこの preamble）。
- `spec/` — 更新なし（`plan.md` のスコープ外を参照）。
- `CLAUDE.md` — **本 Issue では編集しない**。テストの権威は `docs/test.md` のままで、到達経路は上の preamble 経由で閉じる（adr.md ADR-006）。直接のポインタを足すかどうかは `plan.md`「実装後にユーザーへ提案すること」に回す。

---

## 実装ステップ

### 1. 依存を追加する

- **対象ファイル:** `package.json`（ルート）、`apps/web/package.json`、`pnpm-lock.yaml`
- **変更内容:**
  - ルートの `devDependencies` に `jsdom` を追加（vitest 自身が `environment` として解決するので vitest と同じ場所に置く）。
  - `apps/web` の `devDependencies` に `@testing-library/react` を **`^16.1.0` 以上**（実務上は最新の 16.x）で追加し、その peerDependency である `@testing-library/dom` を `^10.0.0`（最新は 10.4.1）で明示的に追加。
  - `pnpm install` を実行してロックファイルを更新する（CI は `--frozen-lockfile` なのでロック更新は必須）。
- **理由:** DOM 環境とレンダリング API。バージョン下限を `^16.1.0` にするのは、`@testing-library/react` が React 19 を peer に受け入れたのが 16.1.0 だから — 16.0.1 の `peerDependencies.react` は `^18.0.0` のみで、このリポジトリの react 19.2 系では peer 不一致になる（`adr.md` ADR-003）。`@testing-library/jest-dom` / `@testing-library/user-event` / `@vitejs/plugin-react` は入れない。

### 2. vitest 設定を unit / dom の2プロジェクトに分ける

- **対象ファイル:** `vitest.config.ts`（書き換え）、`vitest.config.unit.ts`（新規）、`vitest.config.dom.ts`（新規）
- **変更内容:**
  - **先に** projects 化前の `pnpm exec vitest list --filesOnly | sort > /tmp/vitest-files-before.txt` を控えておく（AC-1 の比較対象。計画時点の実測では 63 ファイル）。**控え損ねた場合・作業を中断して再開した場合でも取り直せる** — 分割前のルート設定は git に残っているので、リポジトリルートに `git show $(git merge-base main HEAD):vitest.config.ts > vitest.config.before.ts` して `pnpm exec vitest list --filesOnly --config vitest.config.before.ts --exclude '**/*.dom.test.{ts,tsx}'` で同じ列挙を再取得できる（使い終わったら `rm vitest.config.before.ts`）。`--exclude` は必須 — 旧設定の exclude には `*.dom.test.{ts,tsx}` が無いので、付けないと新設の DOM テストが「分割前」の集合に混入する。取り直しは*現在の*ワーキングツリーを旧設定で選び直すものなので、テストファイルの**削除**は差分に現れない。削除の有無は `git diff --name-status $(git merge-base main HEAD)..HEAD` で別に見る。AC-1 は分割前スナップショットに全面的に依存するので、「控えていなかったので確認を省略」にしない。
  - `vitest.config.unit.ts` — 現行 `vitest.config.ts` の中身をそのまま移し、`test.name: "unit"` を足し、`exclude` に `"**/*.dom.test.{ts,tsx}"` を追加する。先頭の解説コメントは移設先に持っていき、「DOM テストは `vitest.config.dom.ts` へ」を追記する。
  - `vitest.config.dom.ts` — 新規。`resolve: { tsconfigPaths: true }`、`test: { name: "dom", globals: true, environment: "jsdom", include: ["apps/web/app/**/__tests__/*.dom.test.{ts,tsx}"], exclude: ["**/node_modules/**", "**/dist/**", "**/.direnv/**"] }`。ファイル先頭に、対象境界（何を描き何を描かないか）・allow-list の意味・`globals: true` は `@testing-library/react` の自動 cleanup 登録のためだけであること（テスト本体は `vitest` から明示 import する）を書いた解説コメントを置く — 既存の `vitest.config.d1.ts` / `vitest.config.do.ts` と同じ流儀。**`exclude` を書くと vitest の既定 exclude（`**/cypress/**`、`**/.{idea,git,cache,output,temp}/**` など）を丸ごと置き換えることになるので、その意図を1行コメントに残す** — `include` が厳密な allow-list なので既定を捨てても実害は無く、unit 側と同じ形に揃えるためである旨。これが書かれていないと、後から `include` を広げる変更のときに既定の消失に誰も気付かない（allow-list があるので `exclude` 自体を省く形を選んでもよい。どちらを採ったかがコメントで分かればよい）。
  - `vitest.config.ts` — `test: { projects: ["vitest.config.unit.ts", "vitest.config.dom.ts"] }` だけの薄い委譲にし、`vitest.config.integration.ts` と同型であること・projects モードではルートの `test` オプションが各プロジェクトに届かないことをコメントで書く（同じ規律は `docs/test.md` の Timeout 節にも1文で足す — ステップ8）。
- **理由:** jsdom を `packages/core` の純ロジックテストに波及させず、DOM 固有の設定に置き場所を作る（`adr.md` ADR-001）。
- **確認:** projects モードに入ると `vitest list --filesOnly` は各行に `[<project名>] ` を前置する（実測。`--project` で絞っても前置は残り、現行ルート設定が `test.name` を持たないことと無関係に projects 化そのものの副作用として付く）。したがって**前置を落として比較する**:

  ```sh
  pnpm exec vitest list --filesOnly --project unit | sed -E 's/^\[[^]]+\] //' | sort > /tmp/vitest-files-unit-after.txt
  diff /tmp/vitest-files-before.txt /tmp/vitest-files-unit-after.txt   # 空であること
  ```

  この時点では dom プロジェクトはまだ 0 ファイルなので、全プロジェクト列挙（`--project` 無し）に同じ正規化をかけたものも分割前と一致する。あわせて `pnpm test:unit` が既存どおり緑であること、`pnpm test:unit packages/core/src/domain/identity` のようなパス絞り込みが従来どおり効くこと（projects モードでファイル絞り込みが効くことは既存の `vitest.config.integration.ts` で実測済み）を確かめる。`--project dom` 単独の確認はファイルを置くステップ4まで待つ（マッチ 0 本で非 0 終了しうるため）。

### 3. ルーターのテストハーネスを置く

- **対象ファイル:** `apps/web/app/components/__tests__/renderWithRouter.tsx`（新規）
- **変更内容:**
  - `createRootRoute` / `createRoute` / `createRouter` / `createMemoryHistory` / `RouterProvider` を使い、root route の `component` が引数の `ReactNode` を描くルーターを組む `async function renderWithRouter(ui: ReactNode)` を export する。
  - スタブルートは `/`, `/topics`, `/topics/$topicId`, `/documents/$documentId`, `/memos/$memoId/history`。いずれも `component` は空。
  - `await router.load()` の後に `render(<RouterProvider router={router} />)` の戻り値を返す。
  - **まずキャスト無しで書く。** 計画時点の実測では `render(<RouterProvider router={router} />)` がキャスト無しでそのまま `tsgo` を通った（`Register` 済みの production ルーターとの不一致は起きなかった）。**型が噛み合わなかったときに限り**、1箇所の明示キャストに閉じ込め、その理由を JSDoc に書く（テスト用ルーターは `Register` されていないが、被検体の `Link` の型は production の登録済みルーターで既に決まっているため）。型が通るなら**キャストも `biome-ignore` も入れない** — 不要なキャストを先回りで入れると、その理由を書いた JSDoc が最初から事実に合わなくなる。
  - JSDoc に「スタブルートは被検体の `to` に追随させる必要がある。追随しなければ href が期待どおりに組まれずテストが赤くなる」と書く。
  - JSDoc に**限界**も書く: スタブルートは production の `/` ルートの `validateSearch`（`timelineSearchSchema.parse`）や search のシリアライズ設定を再現しない。href を主張するテストが見ているのはこのハーネスが組んだ URL であり、production 側が search の表現を変えてもこのテストは緑のままになる。
- **理由:** 4分岐すべてが `Link` / `useRouter` を含むため。`Link` をモックすると「どこへ行くか」が主張できなくなる（`adr.md` ADR-004）。

### 4. jsdom 環境のスモークを1本置く（AC-6 の描画側）

- **対象ファイル:** `apps/web/app/components/document/__tests__/documentNotFound.dom.test.tsx`（新規）
- **変更内容:**
  - `renderWithRouter(<DocumentNotFound />)` で描き、「ドキュメントが見つかりませんでした」というテキストと、`/topics` を指すアンカーがあることを主張する。
  - **モジュールグラフの評価まで1本で押さえる。** `DocumentNotFound` が引くのは `@/components/ui/TextLink` → `@tanstack/react-router` だけで、jsdom（web transform mode）で解決がいちばん変わりうる `@tanstack/react-start`（`useServerFn` / `createMiddleware`）・`@tanstack/react-start/server`（`setResponseStatus`）・`@repo/core/*` を通らない。それらを初めて評価するのはステップ6 になり、そこで落ちると「基盤か、`DocumentFeed` のモックか」の切り分けに戻る — ADR-005 が (3) で退けたはずの状態が残る。これを避けるため、このファイルに `await import("@/components/document/DocumentFeed")` が解決できることを主張する 1 テストを足す（`vi.mock` は置かない。モジュール評価だけを見る）。依存追加も設定追加も不要で AC-3 を壊さない。
  - `import { describe, expect, it } from "vitest"` の明示 import で書く（グローバルには依存しない）。
- **理由:** `research.md` のプローブはすべて **node プロジェクト**で取ったもので、実際に走るのは `environment: "jsdom"` の新プロジェクト。Vitest は jsdom を web transform mode として扱うので `resolve.conditions` / `mainFields` が client 側に寄る。本テスト3本を書いたあとで基盤側の問題に戻る手戻りを避けるため、ここで最小の1本を緑にしてから先へ進む。落ちた場合の逃げは `vitest.config.dom.ts` に `resolve.conditions` / `test.server.deps.inline` を明示することで、プラグイン追加にはならない（AC-3 を壊さない）。このファイルは使い捨てにせず恒久のテストとして残す（`adr.md` ADR-005）。
- **確認:** `pnpm exec vitest list --filesOnly --project dom` にこのファイルが列挙され、`pnpm test:unit --project dom` が緑になること。ステップ2 の「dom プロジェクトにファイルが 0 本」の状態がここで解消される。

### 5. `DocumentBoard` の描画分岐テスト（AC-4 / AC-5）

- **対象ファイル:** `apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx`（新規）
- **変更内容:**
  - ローカルファクトリ `documentView()` / `sourceMemo()` を置く（既存 `format.test.ts` の `sourceMemo()` と同じ形。`SourceMemoView` は `memoId` / `snippet` / `postedAt` / `deleted` / `linkedAt`、`DocumentView` は `id` / `topicId` / `title` / `body` / `latestRevision` / `version` / `createdAt` / `updatedAt`）。
  - **削除済みの出典** — `deleted: false` の1件と `deleted: true` の1件を渡して描く。
    - 「削除済みのメモ」というテキストが出ること、そのテキストを持つ要素の `closest("a")` が `null` であること。
    - 生きている方はスニペットのテキストで描かれ、その `closest("a")` の `href` が `/` 始まりで `memoId=<id>` を含むこと。
    - 削除済みの行にスニペットが**出ない**こと（`sourceMemoStep` がラベルを差し替えている＝スニペットは読者のものではない、という JSDoc の主張の描画側）。
    - **この「出ない」が空振りしないよう、2件のフィクスチャに同じスニペット文字列を与える** — 生存側で `getByText(<スニペット>)` が1件拾えること（肯定側）を先に主張してから、削除済みの行（「削除済みのメモ」を持つ要素の `closest("li")` など、その行に閉じたスコープ）の中にその文字列が無いことを主張する。同じ文字列を両側で使うことで、クエリの綴り間違いで `null` になる空振りが起きない（`plan.md` テスト方針・AC-4）。
  - **出典0件** — `sourceMemos: []` で描き、`queryByRole("region", { name: "元になったメモ" })` が `null`、「出典」という見出しも `null` であること。同じテストの中で1件渡した場合に両方が出ることを対にして主張する。
  - 本文とタイトルが描かれること自体は既存の `documentText.test.ts` の担当なので繰り返さない。
- **理由:** Issue 分岐1・2。判定（`sourceMemoStep`・`length > 0`）が実際の DOM に効いていることを主張する唯一の場所。

### 6. `DocumentFeed` の不在分岐テスト（AC-6）

- **対象ファイル:** `apps/web/app/components/document/__tests__/documentFeed.dom.test.tsx`（新規）
- **変更内容:**
  - ファイル冒頭に `vi.mock` を3種類だけ置き、コメントで「差し替えているのはリクエストスコープの2つ（`getContainer` / `requireUserId`）と leaf が動的 import する usecase モジュールだけで、`serverData` / `react.cache` / `isNotFoundError` 分岐は本物。**失敗経路では `guardStreamedRender` の翻訳（`AppServerError` 化・`system` の redact）とロギングも本物が走る**」と明記する。**同じ冒頭コメントに `react.cache` についての1文も並べる** — このファイルは `loadDocument("user-1","doc-1")` 相当を同じ引数で3回呼ぶが、`react.cache` は render の外では素通し（メモ化しない）なので3本が独立に走る。これは「React の client build には cache dispatcher が無い」という外部の実装事実に乗った前提なので、将来 React 側が変わってメモ化が効き始めたときに原因へ辿り着けるよう明記する（効くと1本目の `NotFoundError` が3本目まで残り、「reject しなかった」とは別の形で赤くなって切り分けが難しい）。
    - `@repo/core/application/di/containerStore` → `getContainer: async () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } })`。`logger` を持たせるのは、`kind: "system"` の分岐で `guardStreamedRender` → `toClientError` → `logServerError` が `getContainer()` の `logger.error(...)` を叩くため。空オブジェクトのままだと内部 `try/catch` の `console.error("Server function failed (logger unavailable)", ...)` に落ちてテスト出力にノイズが出る（落ちはしない）。このロガーは**無名のテストローカルなオブジェクト**にし、`@repo/core` の `FakeLogger` は引かない — 後者は `docs/test.md` の roster に載った core 側のフェイクで、apps/web の DOM テストがそれを増やしたように見えるのを避ける。
    - `@/presentation/currentUser` → `requireUserId: async () => "<固定の userId>"`
    - `@repo/core/application/knowledge/getDocument` / `listDocumentSourceMemos` / `getTopic` → `vi.fn()` を返す薄いモジュール
  - **不在** — `getDocument` / `listDocumentSourceMemos` が `new NotFoundError("DOCUMENT_NOT_FOUND", ...)`（`@repo/core/application/errors`）で reject する状態にし、`await DocumentFeed({ documentId })` の結果を `renderWithRouter` で描く。「ドキュメントが見つかりませんでした」が出て、`/topics` へのアンカーがあること。
  - **存在** — 3つとも解決する状態にし、`DocumentNotFound` の文言が**出ず**、ドキュメントのタイトルが出ること。これが無いと「常に不在扱いする」バグが緑のままになる。あわせて `expect(getDocument).toHaveBeenCalledWith(expect.objectContaining({ input: { userId, documentId } }))` を1行主張する — `@repo/core` の `exports` は `"./*": "./src/*.ts"` の1ルールで、`vi.mock` がこの subpath 解決に乗り損ねると失敗が「モックが当たっていない」ではなく「usecase が TypeError」として出るため、モックの適用と `serverData` の引数受け渡しをここで固定する。
  - **不在以外の失敗** — `getDocument` を `NotFoundError` 以外（例: `SystemError`）で reject させ、`DocumentFeed(...)` 自体が reject すること（＝`DocumentNotFound` の文言が描かれないこと）を主張する。**投げられる値は元のエラーではない**: `guardStreamedRender` は `isRedirect` / `isNotFound` 以外を `toClientError` に通して `AppServerError` に翻訳し、`kind: "system"` は `redactForClient` で `code: null` / message 差し替えになる。したがって
    - **投げられた値をまず捕まえる。** `rejects.toThrow()` は投げられた値を返さない（vitest 4 の `PromisifyAssertion` はマッチャの戻り `void` を包むだけなので、`await` しても `undefined`。実測で確認済み）。次の形で取る:

      ```ts
      const thrown = await DocumentFeed({ documentId }).then(
        () => { throw new Error("expected a rejection"); },
        (e: unknown) => e,
      );
      ```

      これで reject 自体も押さえられるので `rejects.toThrow()` は要らない。
    - 投げられた値の同一性は `@/presentation/errorResponse` の構造ガード `isAppServerError(thrown)` と `thrown.serialized.kind === "system"` で主張する。**`serialized.code === null` は主張しない** — redaction の契約（`code: null` / message 差し替え）は `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts` の `describe("guardStreamedRender")` の "redacts a system failure and logs it raw" が既に押さえている権威で、DOM 側で再主張すると同じ規律が2箇所に散り、将来 redaction を変えたときに赤くなる場所が2つになる。**「redaction の契約は `errorResponseMiddleware.test.ts` が持つ」と指す1行コメントをこの主張の隣に置く。** DOM テストが固有に主張すべきは「**不在として描かれない**」と「**本物の翻訳経路を通った**」の2点で、それは `kind === "system"` と次の `logger.error` 1回で足りる（adr.md ADR-010）。
    - あわせて**フェイクコンテナの `logger.error` が1回呼ばれたこと**を主張する。この経路では `guardStreamedRender` → `toClientError` → `logServerError` が本物のまま走って `getContainer()` の `logger.error` を叩くので、この1行が「翻訳経路を本物で通った」ことまで固定する（`kind` の主張だけだと、翻訳を経ずに同形の値が来ても通る）。
    - `instanceof` は書けない（`lint/no-instanceof-error.grit` が `SystemError` / `AppServerError` を含む禁止リストを持つ）。`rejects.toBeInstanceOf(SystemError)` や `rejects.toBe(thrown)` を書こうとすると赤くなる。
    - 主張しているのは `DocumentFeed` の JSDoc の不変条件「a storage failure must not be reported as a missing document」であって、エラーの素通しではない。
  - トピック名が読めない場合の `null` フォールバックは Issue のスコープ外なので書かない。
- **理由:** Issue 分岐3。`isNotFoundError` の catch が「不在の描画」に接続していること、そして storage 失敗がそこに紛れ込まないことを主張する。

### 7. `MemoEntry` の削除済みドキュメント表示テスト（AC-7）

- **対象ファイル:** `apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx`（新規）
- **変更内容:**
  - ローカルファクトリ `timelineItem()`（`MemoView` の各フィールド + `sourceDocuments`）を置く。
  - `isTrashed: false` と `isTrashed: true` の `SourceDocumentView` を1件ずつ渡して `renderWithRouter(<MemoEntry item={...} />)` で描く。
    - 生きている方はタイトルのテキストで、`closest("a")` の `href` が `/documents/<documentId>` のアンカーであること。
    - 削除済みは「削除済みのドキュメント」というテキストで、`closest("a")` が `null` であること。タイトルが**出ない**こと。
    - **ステップ5 と同じ理由で、2件の `SourceDocumentView` に同じ `title` 文字列を与える** — 生存側でその文字列が `getByText` で拾えること（肯定側）を主張してから、削除済みの行に閉じたスコープでその文字列が無いことを主張する。空振りで緑になる形を避ける（`plan.md` テスト方針・AC-7）。
  - `sourceDocuments: []` のとき、どちらのテキストも出ないこと（`SourceDocumentLinks` の早期 `return null`）。
  - `SourceDocumentLinks` は export しない。`MemoEntry` ごと描いて検証する。
  - サーバー関数は呼ばないので `./action` のモックは不要（モジュール評価は素の vitest で通ることを実測済み）。
- **理由:** Issue が「同型の穴」と名指しした4つ目の分岐。

### 8. ドキュメントを更新する

- **対象ファイル:** `docs/test.md`、`docs/frontend_implementation_example.md`
- **変更内容（`docs/test.md`）:**
  - 「Test layer classification」に **DOM (`pnpm test:unit`)** の節を追加する。書くこと:
    - **Targets** — `apps/web` のコンポーネントの描画分岐。対象境界（`"use client"` 島 / props の純関数であるサーバーコンポーネント / `await` して要素を取り出したデータ取得 leaf）と、対象外（ルート・loader・Flight・ハイドレーション・CSS）。これが Issue の「RSC / server component をどう扱うか」の決定の着地先（ADR-002）。
    - **Dependencies** — `jsdom` と `@testing-library/react`。`RouterProvider` を要求するコンポーネントは `apps/web/app/components/__tests__/renderWithRouter.tsx` 経由で描く。
    - **Aim** — 「どの分岐でどう表示されるか」。分岐は必ず両側を主張する（非リンクになることと、生きているときにどこへ行くこと）。「出ない」の主張は同じ文字列を肯定側でも一度取ってから書く。スナップショットは使わない。
    - **Norm（いつ書くか）** — **Aim / Limit とは別立ての1項目**として、規範を肯定形で1文置く: **描画分岐を追加・変更したときは DOM テストを添える。** これが Issue の3つ目のやること（以後の frontend レビューで「描画分岐に実効テストが無い」を指摘できる状態にする）でレビュアーが引用する文になる。Limit と混ぜて書かない — 限界だけが残って規範が落ちると、AC-8 の (d) が指す先が無くなる。
    - **Naming** — **allow-list の根と同じ行で書く**: `apps/web/app/**/__tests__/<target>.dom.test.{ts,tsx}`。unit プロジェクトはこの suffix を落とし、dom プロジェクトの `include` が明示的に拾う。**この根の外に置いたファイルはどこでも走らない**（`packages/core` 側や `apps/web/scripts/` に規約どおりの名前で置いても、unit の exclude で落ち dom の include にも入らない）。**別ディレクトリに置くときは同じ変更で `vitest.config.dom.ts` の `include` を足す。** 既存 L52 が integration の各プロジェクトの覆うディレクトリを列挙しているのと同じ粒度に揃える — 根を書かずに `**/__tests__/...` とだけ書くと、読み手は自分のファイルが allow-list の内か外かを判定できない。
    - **Limit（明示する）** — 3つ書く。(1) Norm を機械的に強制するものは無い。これはレビューの規律で、覆われている分岐の一覧はこの節が挙げる4ファイルがすべて。(2) `renderWithRouter` のスタブルートは production の `validateSearch` / search シリアライズを再現しないので、href を主張するテストが見ているのはハーネスが組んだ URL であり、production 側の search 表現の変更ではこのテストは赤くならない。(3) **ドキュメント不在の分岐で覆っているのは `DocumentFeed` の `isNotFoundError` catch だけで、ルート側のもう1本の到達経路（`isDisplayableDocumentId` → `Feed: null` → `DocumentNotFound`）の判定→描画の接続は手動テストのまま。**（これを書かないと「分岐3 はテスト済み」と読まれて空白が固定化する。事実は今 `.thread/100/plan.md` にしか無く、以後のレビュアーが読むのはこの節。）
  - 「Unit」節に、node プロジェクトが `*.integration.test.ts` に加えて `*.dom.test.{ts,tsx}` も落とすことを追記し、**Speed の行（L12）の `vitest.config.ts` を `vitest.config.unit.ts` に直す**（前半は AC-8 (g)、後半は AC-11）。
  - 「Real DB test (integration) policy」の **L51 の `vitest.config.ts` を `vitest.config.unit.ts` に直す**（AC-11）。
  - 「Timeout / flakiness」節（L64）に、分割後はルート `vitest.config.ts` も列挙だけで `test` オプションが各プロジェクトに届かないことを1文足す（AC-11）。
  - 「Fake policy」に、DOM テストのモジュール差し替え（`vi.mock`）はポートの代替実装ではないので `packages/core/src/application/__tests__/fakes/` の roster には入らない、という1文を足す（AC-8 (g)）。
  - 「Commands」表に `dom` プロジェクトのみを走らせる行（`pnpm test:unit --project dom`）を追加する（AC-8 (g)）。**この行が落ちると「dom だけを走らせる方法」が公開の使い方として残らない**ので、上の2件とあわせて受け入れ時に確認する。
  - 「Coverage」の Frontend の**箇条書き1行だけ**を書き換える: 描画分岐は DOM テストで守り（→ DOM 節）、それ以外（フォームの検証・楽観 UI の見え方）は手動テストのまま、という**参照1行**に留める。存在しない Conform への言及は残さない。**覆っている分岐の一覧と限界は DOM 節に一本化し、Coverage 節には複製しない** — 同じ内容を2箇所に置くと次の Issue で片方だけ更新されて食い違う（`CLAUDE.md` の「同じ規律を2つの権威に分けない」）。**他の行（Coverage numbers are not enforced / Domain / Application + Adapter）は触らない**（AC-9）。
- **変更内容（`docs/frontend_implementation_example.md`）:**
  - preamble の「What this repository actually ships」の箇条書きに、描画分岐の DOM テスト（`apps/web/app/components/**/__tests__/*.dom.test.tsx` と共有ハーネス `renderWithRouter.tsx`）の1行を足し、規律の本文として `docs/test.md` の DOM 節を指す。規律そのものは複製しない。
- **理由:** AC-8 / AC-9 / AC-11。Issue の3つ目のやること（レビューで指摘できる状態にする）はドキュメントの規律として着地するが、`docs/test.md` はリポジトリ内から `docs/runtime_cloudflare.md` の突合表1行しか参照しておらず `CLAUDE.md` からは辿れない。`CLAUDE.md` が名指ししている preamble に1行を置くことで到達経路を閉じる（`adr.md` ADR-006）。`CLAUDE.md` の「保証にはテストか型か、限界の明記を添える」に従い、限界を同じ節に書く。

### 9. 全体ゲートを通す

- **対象ファイル:** なし（実行のみ）
- **変更内容:**
  - `pnpm typecheck && pnpm lint:fix && pnpm format`
  - **最後に AC-10 の文面そのままで一度そろえて締める** — `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` を通す。上は書き込み側（`lint:fix` / `format`）で、AC-10 が求めているのは検査側（`lint` / `format:check`）が clean であること。実務上は fix の後なら同じ結果になるが、検査側を1回通しておくと AC-10 の確認手段がこのステップ内で自己完結する。
  - `pnpm test`（unit + integration）が全数 green であること。
  - **実行対象ファイル集合の突合（AC-1）** — projects モードでは各行に `[<project名>] ` が前置されるので、前置を落として比較する。`/tmp/vitest-files-before.txt` を控え損ねていたら、**ここで取り直せる** — リポジトリルートに `git show $(git merge-base main HEAD):vitest.config.ts > vitest.config.before.ts` して `pnpm exec vitest list --filesOnly --config vitest.config.before.ts --exclude '**/*.dom.test.{ts,tsx}' | sed -E 's/^\[[^]]+\] //' | sort > /tmp/vitest-files-before.txt`、そのあと `rm vitest.config.before.ts`。`--exclude` を落とすと新設の DOM テストが「分割前」の集合に混入して下の期待値が反転する。この取り直しはテストファイルの**削除**を差分に出さないので、削除の有無は `git diff --name-status $(git merge-base main HEAD)..HEAD` で別に見る:

    ```sh
    # (i) unit プロジェクトの集合が分割前と完全一致すること（diff は空）
    pnpm exec vitest list --filesOnly --project unit | sed -E 's/^\[[^]]+\] //' | sort > /tmp/vitest-files-unit-after.txt
    diff /tmp/vitest-files-before.txt /tmp/vitest-files-unit-after.txt

    # (ii) 全プロジェクトの集合が「分割前 + 新設4ファイル」であること
    pnpm exec vitest list --filesOnly | sed -E 's/^\[[^]]+\] //' | sort > /tmp/vitest-files-all-after.txt
    diff /tmp/vitest-files-before.txt /tmp/vitest-files-all-after.txt   # 追加4行のみ
    ```

    (i) が主張の本体（既存の実行対象集合が1本も動いていない）で、(ii) が「増えたのは新設分だけ」の裏取り。**素の `diff`（正規化なし）は63行全部を差分として出すので使わない。**
  - `pnpm exec vitest list --filesOnly --project dom` に4ファイルが列挙されることを確認する（allow-list から漏れた状態は件数では見えないため、件数ではなく列挙で確認する）。
  - `pnpm test:unit --project dom` と `pnpm test:unit <path>`（例: `pnpm test:unit packages/core/src/domain/identity`）の両方が期待どおり動くことを確認する — 後者は `docs/test.md` の Commands 表が載せている公開の使い方で、AC-1 の一部。
- **理由:** AC-1 / AC-10。特に「基盤を入れたのにテストが拾われていない」が最も静かに壊れる失敗なので、ファイル一覧の差分で確かめる。

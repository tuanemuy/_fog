# ADR — Issue #100: フロントエンドの DOM テスト基盤

## ADR-001: jsdom はルート `vitest.config.ts` を projects 化した専用プロジェクトに置く

### Context

現状のルート `vitest.config.ts` は単一プロジェクト（node pool）で、`pnpm test:unit` がそれを直接読む。DOM テストは `environment: "jsdom"` を必要とし、`packages/core` の 1300 本超の純ロジックテストはそれを必要としない。置き場所の候補:

- **(a) ファイル先頭の `// @vitest-environment jsdom` docblock** — 設定変更ゼロ。jsdom を要求するのはそのファイルだけ。
- **(b) ルート `vitest.config.ts` を projects の列挙に変え、`vitest.config.unit.ts`（node）と `vitest.config.dom.ts`（jsdom）に分ける** — `vitest.config.integration.ts` が d1 / do を列挙しているのと同じ形。
- **(c) integration 側（`vitest.config.integration.ts`）に足す** — Miniflare のプロジェクト群に並べる。
- **(d) `apps/web` にローカルの vitest 設定を置く** — ルートのオーケストレーションから外れる。

### Decision

**(b)** を採る。`vitest.config.ts` は `test.projects: ["vitest.config.unit.ts", "vitest.config.dom.ts"]` だけの薄い委譲になり、node の設定はそのまま `vitest.config.unit.ts` へ移す。DOM プロジェクトは `include` を `apps/web/app/**/__tests__/*.dom.test.{ts,tsx}` の明示 allow-list とし、node プロジェクトは `**/*.dom.test.{ts,tsx}` を exclude する。

理由:

- (c) は誤り。これらは DB もバインディングも要らない unit テストで、`pnpm test:unit` の速いループに留まるべき。integration は「実 DB / 実 Workers isolate」という別の軸で、そこに混ぜると `docs/test.md` の分類（レイヤー × 目的）が崩れる。
- (d) はルートの vitest オーケストレーション（`pnpm test` がルートで両パッケージを横断する）から外れ、`docs/test.md` のコマンド表が二重化する。
- (a) と (b) の差は、**いま実在する3つの利点**で決まる。(1) unit 側の `exclude` が「DOM テストが node 環境に誤配される」を**設定で**止める — docblock 方式では書き忘れが実行時エラーになるだけで、規約としては強制されない。(2) `pnpm test:unit --project dom` という DOM だけの速いループが手に入る。(3) `vitest.config.integration.ts` と同じ「ルートは列挙だけ、設定は各プロジェクトが持つ」形になり、`docs/test.md` の説明が1つの規律で済む。
- **「将来 DOM 側だけに要る設定（`setupFiles` / `environmentOptions` / `server.deps.inline` / `testTimeout`）の置き場所ができる」は主因に置かない。** ADR-003 が「`setupFiles` ゼロ、プラグインゼロ」を AC-3 として固定している以上、それは現時点では仮定でしかなく、ルート直下の設定ファイル2本増と「どこでも走らない」穴の新設という実コストと釣り合わない。上の3点はいずれも本 Issue の時点で成立している。（`server.deps.inline` / `resolve.conditions` は、jsdom の transform mode で解決が変わった場合の逃げ道として `plan.md` のリスク節に置いてある。逃げ道の存在は利点だが、決定の主因ではない。）

`.dom.test.*` という suffix を新設するのは、`*.integration.test.ts` / `*.property.test.ts` という既存の命名軸と同じ形で「どのプロジェクトのものか」がファイル名で読めるようにするため。拡張子（`.tsx` = DOM）で分けることもできるが、それは「JSX を含む」と「DOM を要る」を同一視することになり、規約として弱い。同じ理由で **include / exclude の両方を `{ts,tsx}` にする** — `.tsx` だけを見ると、JSX を含まない DOM テスト（フックの単体、ハーネス自身の検証）が unit の exclude をすり抜けて node 環境で拾われ、`document is not defined` という原因を指さない失敗になる。

### Consequences

- 良い点: jsdom のコストが `packages/core` に波及しない。DOM 固有の設定に置き場所ができる。integration 側と対称な形になり `docs/test.md` の説明が1つの規律で済む。
- トレードオフ: ルート直下の設定ファイルが2つ増える。`*.dom.test.{ts,tsx}` を allow-list の外に置くと「どこでも走らない」穴が新設される — これは既存の integration 側と同じ穴で、`docs/test.md` に同じ形で明記して打ち消す。**その明記は命名規約と allow-list の根を同じ行に置く形で行う**（`apps/web/app/**/__tests__/<target>.dom.test.{ts,tsx}`）。根を省いて `**/__tests__/...` とだけ書くと、規約が実際の `include` より広くなり、`packages/core` 側や `apps/web/scripts/` に規約どおりの名前で置いたファイルが黙って走らなくなる — 読み手が自分のファイルの内外を判定できる形にしておくのが打ち消しの条件。既存 L52 が integration の各プロジェクトの覆うディレクトリを列挙しているのと同じ粒度。
- 副作用: `docs/test.md` が3箇所で `vitest.config.ts` を「unit の設定ファイル」として名指ししている（Unit 節の Speed、Real DB test policy、Timeout / flakiness 節の projects モードの説明）。分割でこれらが stale になるので同じ変更で直す（`plan.md` AC-11）。
- ルート `tsconfig.json` の `include: ["*.ts", ...]` により、増えた設定ファイルは自動で `pnpm typecheck` に乗る。

---

## ADR-002: DOM テストの対象境界 — 「props の純関数として描くもの」と「async 関数として await できる leaf」まで

### Context

`apps/web` のコンポーネントは3種類ある: (1) `"use client"` 島、(2) props の純関数であるプレゼンテーション用サーバーコンポーネント（`*Board` / `*NotFound` / `*Skeleton`）、(3) DI コンテナとセッションに触る `async` なデータ取得 leaf（`*Feed`）。Issue が名指しする4分岐のうち3つは (1)(2) にあるが、「ドキュメント不在 → `DocumentNotFound`」の判定は (3) の中の `isNotFoundError` catch にある。

候補:

- **(a) クライアント島だけを対象にする** — 一番狭い。`DocumentBoard`（サーバーコンポーネント）も対象外になり、4分岐のうち3つが漏れる。
- **(b) (1) + (2) を対象にし、(3) は対象外** — 「不在 → `DocumentNotFound`」は `DocumentNotFound` 単体の描画テストで代替する。判定と描画の接続は依然として空白。
- **(c) (b) に加えて、(3) を「要素を返す async 関数」として `await` し、返った要素をレンダリングする** — leaf が触るリクエストスコープのポートだけを差し替える。
- **(d) RSC パイプライン（`@vitejs/plugin-rsc` / `renderServerComponent` / Flight ラウンドトリップ）ごとテストに載せる。**

### Decision

**(c)**。DOM プロジェクトの対象境界を次のように定義する:

> レンダリングするのは **props の純関数として描かれるもの**（`"use client"` 島と、I/O を持たないプレゼンテーション用サーバーコンポーネント）。データ取得 leaf（`*Feed`）は **async 関数として `await` して返った要素をレンダリングする**。Flight（`renderServerComponent`）・ルート・loader・ハイドレーション・CSS は対象外。

leaf をテストするとき差し替えるのは3種類だけで、それ以外は本物を走らせる:

1. `getContainer`（`@repo/core/application/di/containerStore`）— リクエストスコープの DI
2. `requireUserId`（`@/presentation/currentUser`）— セッション
3. leaf が動的 import する usecase モジュール（`@repo/core/application/knowledge/*`）

この境界が成立することは実測で確認した（`research.md` の「実測した事実」）: `@tanstack/react-start/server-only` は空モジュール、`createServerFn(...).handler(fn)` は Start コンパイラ無しでも評価できるため、`apps/web` のモジュールグラフは素の vitest でそのまま読み込める。よって `serverData` / `react.cache` / `Promise.all` / `guardStreamedRender` / `isNotFoundError` 分岐はすべて本物のまま走る。

(d) を採らない理由: Flight を通しても新しい分岐は1つも増えない。分岐はすべてシリアライズより前に決着していて、増えるのはテストパイプラインが Start / RSC の vite プラグインに依存することだけ。

(b) を採らない理由: `DocumentNotFound` 単体を描いても「不在のときにそれが出る」ことは証明しない。Issue が「その判定が実際の描画に効いているか」と書いているのはまさにこの接続のこと。

### Consequences

- 良い点: 4分岐すべてが実効テストで覆われる。取得と描画の分離という既存の設計をテスト側からも追認する形になり、テストのために production コードを export したり分割したりする必要がない（`SourceDocumentLinks` は非 export のまま `MemoEntry` ごと描いて検証する）。
- トレードオフ: leaf のテストはモジュールパス指定の `vi.mock` に依存するので、leaf が新しい usecase を呼び始めるとモックが追随しない。ただしその場合はモック漏れのモジュールがフェイクのコンテナに触って落ちる（＝赤くなる）ので、静かに通り続ける形にはならない。
- 限界（明示する）: ルート（loader・`Suspense` の張り方・`pendingComponent`）とストリーミングの実際の見え方はこの基盤の外。そこは `spec/manual-tests/` の担当のまま。
- `docs/test.md` は「フェイクは4つだけ」という方針を持つが、ここで足すのは**フェイク（ポートの代替実装）ではなく、テストごとのモジュール差し替え**なので `packages/core/src/application/__tests__/fakes/` の roster には入らない。この区別を `docs/test.md` に書く。

---

## ADR-003: 依存は `jsdom` と `@testing-library/react` / `@testing-library/dom` の3つに留める

### Context

DOM 環境（`jsdom` か `happy-dom`）と、レンダリング／クエリの API が要る。付随して足したくなる候補が `@testing-library/jest-dom`（`toBeInTheDocument` などのマッチャ）、`@testing-library/user-event`（操作）、`@vitejs/plugin-react`（JSX 変換 / Fast Refresh）。

### Decision

**`jsdom`（ルートの devDependency）** と **`@testing-library/react` + `@testing-library/dom`（`apps/web` の devDependency）** の3つだけを足す。

- `jsdom` vs `happy-dom`: `jsdom` を採る。`happy-dom` の方が速いが、TanStack Router / React 19 の組み合わせでの実績が薄く、この基盤で欲しいのは速度より「アクセシブルネーム計算・`closest`・フォーカスまわりが仕様どおり動くこと」。DOM テストの本数は当面ひと桁で、速度差は問題にならない。
- 置き場所: `jsdom` は vitest 自身が `environment` として解決するのでルート（vitest と同じ場所）。`@testing-library/*` はテストファイルが import するので `apps/web`（react と同じ場所）。pnpm の厳格な `node_modules` ではこの分割が正しい解決経路になる。`@testing-library/react` v16 は `@testing-library/dom` を peerDependency に出しているので明示的に入れる。
- バージョン下限: `@testing-library/react` は **`^16.1.0` 以上**（実務上は最新の 16.x）。「v16 系」とだけ書くと 16.0.x が入りうるが、npm 上の `peerDependencies` を確認したところ 16.0.1 は `react: "^18.0.0"` のみで、React 19 が peer に入ったのは **16.1.0 から**（16.1.0 以降は `^18.0.0 || ^19.0.0`）。このリポジトリは react 19.2 系なので下限を切らないと peer 不一致になる。`@testing-library/dom` は同 peer 宣言に合わせて `^10.0.0`（現行最新 10.4.1）。下限を明示しても AC-3 の「3つに収まっている」は変わらない。
- `@testing-library/jest-dom` は**入れない**。今回の主張は「テキストが出る／出ない」「アンカーかどうか」「href が何か」で、素の `expect` と `queryBy*` で書ける。マッチャのために `setupFiles` を1本増やす価値がない。
- `@testing-library/user-event` は**入れない**。対象4分岐はいずれも操作を伴わない描画分岐。操作を検証したくなった時点で足す。
- `@vitejs/plugin-react` は**入れない**。vite の esbuild が `tsconfig` の `jsx: "react-jsx"` を読んで automatic runtime で変換するので、レンダリングだけなら足りる。Fast Refresh はテストに不要。

### Consequences

- 良い点: 追加依存3つ、設定ファイルにプラグイン記述ゼロ、`setupFiles` ゼロ。`@testing-library/react` は `globals: true` のとき `afterEach` の自動 cleanup を自前で登録するので、cleanup 用の setup も要らない。
- トレードオフ: アサーションが `toBeTruthy()` / `toBeNull()` / `tagName` の比較になり、`jest-dom` を使う場合よりわずかに読みにくい。逆に「何を主張しているか」がマッチャ名に隠れないという利点でもある。
- 保留した判断: 操作を伴う分岐（`MemoEntry` の編集フロー、`useOptimistic` の見え方）をテストしたくなったら `user-event` を足す。それは別 Issue。

---

## ADR-004: `Link` を含むコンポーネントはメモリルーターの共有ハーネスで描く

### Context

対象4分岐のすべてに TanStack Router の `Link` / `TextLink`（`createLink` 製）が絡み、`MemoEntry` はさらに `useRouter` / `useServerFn` を呼ぶ。これらは `RouterProvider` のコンテキストを要求する。候補:

- **(a) `@tanstack/react-router` を `vi.mock` して `Link` を素の `<a>` にする** — 軽いが、href の組み立て（`params` の埋め込み、`search` のシリアライズ）がテストから消える。「削除済みならリンクにならない」の裏返しである「生きているならこの URL に行く」が主張できなくなる。
- **(b) 実際の `routeTree.gen.ts` を読み込んでルーターを作る** — 本物の href が出るが、全ルートモジュール（server function を含む）を引き込む。
- **(c) テスト用の最小ルートツリー + `createMemoryHistory` でルーターを組み、root route の `component` が被検体を描く** — TanStack が公式に案内しているテスト形。

### Decision

**(c)**。`apps/web/app/components/__tests__/renderWithRouter.tsx` に共有ハーネスを1本置く。root route の `component` が渡された要素を描き、子として被検体が `to` に指定しうるパス（`/`, `/topics`, `/topics/$topicId`, `/documents/$documentId`, `/memos/$memoId/history`）のスタブルートを登録する。`createMemoryHistory({ initialEntries: ["/"] })` を使い、`await router.load()` の後に `render` する。

置き場所を `components/__tests__/` にしたのは、`packages/core/src/application/__tests__/fakes/` が個別ドメインの `__tests__/` の上位に共有物を置いているのと同じ形だから。テストファイルではない（`*.dom.test.tsx` に一致しない）ので、どのプロジェクトの `include` にも拾われない。

### Consequences

- 良い点: 「リンクである／ない」だけでなく「どこへ行くか」まで主張できる。ハーネスは1本で、4分岐すべてが同じ入口を通る。
- トレードオフ: スタブルートの一覧が被検体の `to` に追随する必要がある。追随しなければ href が期待どおりに組まれずテストが赤くなるので、静かに壊れる形ではない。
- **この「追随しなければ赤くなる」および直下の限界の記述は実測で偽と判明した（ルート0本でも全テストが緑）。ADR-013 で訂正。**
- 限界（明示する）: スタブルートは production の `/` ルートが持つ `validateSearch`（`timelineSearchSchema.parse`）や search のシリアライズ設定を再現しない。href の値を主張するテスト（AC-4）が見ているのはこのハーネスが組んだ URL であり、今は既定のシリアライズなので値は一致するが、**将来 production 側が search の表現を変えてもこのテストは緑のままになる**。`CLAUDE.md` の「保証には限界を同じ文で述べる」に従い、この1文をハーネスの JSDoc と `docs/test.md` の DOM 節の両方に置く。
- 型: テスト用ルーターは `Register` されていないので `RouterProvider` の型と噛み合わない箇所が出うる。被検体側の `Link` の型は production の登録済みルーターで既に決まっており、ハーネス内の1箇所のキャストで収める（その理由をハーネスの JSDoc に書く）。

---

## ADR-005: jsdom 環境のスモークは使い捨てにせず、恒久のテストとして残す

### Context

`research.md` の実測（`apps/web` のモジュールグラフが素の vitest で読める／`await DocumentFeed(...)` が `DocumentNotFound` を返す）はすべて**既存の node プロジェクト**で取ったものだが、実際に走るのは `environment: "jsdom"` の新プロジェクトで、Vitest はこれを web transform mode として扱う（`resolve.conditions` / `mainFields` が client 側に寄る）。関係する `react` / `@tanstack/react-start` / `@tanstack/react-router` の `exports` に `browser` 条件が無いことは確認済みでリスクは低いが、本テスト3本を書いたあとで設定側の問題に戻る手戻りは高い。レビューでは「使い捨てのテストを1本置いて import が通ることを確かめる」案と「ステップ2 の確認手順が dom プロジェクト 0 ファイルの状態で走るのを解消したい」案の両方が出た。

候補:

- **(a) 使い捨ての `.dom.test.tsx` を1本置き、確認後に削除する**
- **(b) 最小だが意味のあるテストを1本置き、恒久のテストとして残す**

### Decision

**(b)**。`apps/web/app/components/document/__tests__/documentNotFound.dom.test.tsx` を置き、ハーネス経由で `DocumentNotFound` を描いて文言と `/topics` へのリンクを主張する。これがステップ3 とステップ5 以降の間のスモークを兼ねる。

(a) を採らない理由は3つ。(1) 削除すると `pnpm test:unit --project dom` がまた 0 ファイルに戻り、「dom プロジェクトがファイルを拾っている」という確認が実装の最後まで取れない。(2) このテストは捨てるには惜しい主張を1つ持っている — `DocumentNotFound` が「文言 + 戻り道」であることは `spec/pages/index.md#P-08` 由来の性質で、AC-6 が `DocumentFeed` 経由で主張するのと同じ描画の下敷きになる。(3) 失敗したときの切り分けが「基盤か、`DocumentFeed` のモックか」から「基盤か、テストか」に狭まるのは、残しても捨てても同じで、残すほうが以後の回帰でも効く。

### Consequences

- 良い点: `dom` プロジェクトの列挙確認がステップ4 の時点で取れる。基盤側の失敗と被検体側の失敗の切り分けが以後も残る。
- トレードオフ: DOM テストが3ファイルではなく4ファイルになる。`docs/test.md` の DOM 節が挙げる「覆われている分岐の一覧」も4ファイルで書く。
- `DocumentFeed` 経由の不在描画（AC-6）とこのテストは主張が重なるが、重なっているのは「文言が出る」だけで、AC-6 が主張するのは「usecase の `NotFoundError` がその描画に**接続している**」こと。片方は他方を包含しない。

---

## ADR-006: レビュー規律への到達経路は `docs/frontend_implementation_example.md` の preamble に置き、`CLAUDE.md` は本 Issue では触らない

### Context

Issue の3つ目のやること（以後の frontend レビューで「描画分岐に実効テストが無い」を指摘できる状態にする）は `docs/test.md` の DOM 節に着地する。ところが `docs/test.md` はリポジトリ内から実質参照されていない — `CLAUDE.md` が名指しする docs は `docs/frontend_implementation_example.md` / `docs/backend_implementation_example.md` / `docs/runtime_cloudflare.md` の3つだけで、`docs/test.md` を指しているのは `docs/runtime_cloudflare.md` の突合表1行のみ。frontend のレビューは `CLAUDE.md` の Frontend 節を入口にするので、新設した規律は読まれない場所に置かれることになる。

候補:

- **(a) `CLAUDE.md` の Frontend 節（または Development Commands 節）に DOM テスト節への1行を足す**
- **(b) `docs/frontend_implementation_example.md` の preamble（`CLAUDE.md` が「shipped reference implementation の一覧」として名指ししている箇所）に1行足し、そこから `docs/test.md` の DOM 節を指す**

### Decision

**(b)**。`CLAUDE.md` は本 Issue の実装ステップでは編集しない。

理由: `CLAUDE.md` はリポジトリ全体の規約の権威で、その改訂はテスト基盤1件の副産物として黙って混ぜるべきものではない（ユーザーの明示の判断に属する）。一方 (b) の preamble は `CLAUDE.md` 自身が「どのパターンに shipped reference implementation があり、それがどこかはここに記録されている」と名指ししている場所なので、`CLAUDE.md` → preamble → `docs/test.md` の DOM 節という到達経路がそれだけで閉じる。規律の本文は `docs/test.md` に置いたままで、preamble に置くのは1行の参照だけ（同じ規律を2つの権威に分けない）。

(a) を捨てたわけではない。1ホップ挟むぶん、`CLAUDE.md` だけを入口にする読み手には遠いままなので、**実装完了後にユーザーへ提案する項目**として `plan.md` の「実装後にユーザーへ提案すること」に残す。

### Consequences

- 良い点: `CLAUDE.md` を書き換えずに Issue の3つ目のやることが実効的に満たされる。規律の本文は1箇所（`docs/test.md`）のまま。
- トレードオフ: 到達に1ホップ増える。`CLAUDE.md` の Frontend 節を読んだだけでは DOM テストの存在に気づかない可能性が残る — その限界を承知のうえで、`CLAUDE.md` の改訂をユーザー判断に委ねる側を採った。
- 検証: AC-8 (f) が「preamble から `docs/test.md` の DOM 節に到達できる」を基準として持つので、経路の有無は基準の側で閉じている。

---

## ADR-007: AC-1 の「実行対象集合が変わらない」は、プロジェクト名の前置を落として `--project unit` と分割前の集合を突き合わせて示す

### Context

AC-1 は当初「`vitest list --filesOnly` の出力を projects 化の前後で比較し、差分が新設ファイルだけ」と書いていた。ところが実測すると、**projects モードでは `vitest list --filesOnly` が各行に `[<project名>] ` を前置する**:

- 現行（単一プロジェクト）: `lint/banList.test.ts` …（前置なし、63行）
- `--config vitest.config.integration.ts`（projects モード）: `[d1] packages/core/src/adapters/d1/__tests__/helpers.integration.test.ts` / `[durable-objects] …`
- `--project d1` で1プロジェクトに絞っても前置は残る

現行のルート `vitest.config.ts` は `test.name` を持たないので、これは `name: "unit"` を付けたことの副作用ではなく **projects 化そのものの副作用**であり、名前を付けない選択でも回避できない。素の `diff` は「63行削除・67行追加」を出すので、旧文言の AC は文字どおりには絶対に成立せず、実装時に判断保留になるか、「差分だらけだが問題ない」と目視で流されて AC が担保するはずだった検証そのものが失われる。

候補:

- **(a) 正規化つきの前後 diff だけを AC に据える** — `sed -E 's/^\[[^]]+\] //' | sort` してから比較し、差分が新設4ファイルだけであることを見る。
- **(b) `--project unit` の集合が分割前と完全一致（diff が空）することを AC の本体に据え、新設4ファイルが `--project dom` にだけ現れることを後半に持つ。**

### Decision

**(b)** を主、(a) を裏取りとして併記する。AC-1 は次の2段で書く。

1. 分割後の `pnpm exec vitest list --filesOnly --project unit` を前置除去して sort したものが、分割前に控えた `pnpm exec vitest list --filesOnly` の sort 出力と **diff 空**であること。
2. 同じ正規化をかけた全プロジェクト列挙が「分割前 + 新設4ファイル」と一致し、その4本は `--project dom` 側にだけ現れること。

(b) を主に置くのは、AC-1 が守りたい命題が「**既存テストの実行対象集合が1本も動いていない**」だからで、「差分が新設分だけ」よりも「既存側は差分ゼロ」のほうが同じことを強く言える（新設分が誤って unit 側に混ざった場合、(a) の見た目の差分は同じでも (b) は赤くなる）。

前置の除去に `sed -E 's/^\[[^]]+\] //'` が実際に効くこと、および **projects モードでもパス絞り込み（`vitest run <path>` / `vitest list <path>`）が効くこと**は、既存の `vitest.config.integration.ts` に対して計画時点で実測して確認した（8ファイル中1ファイルだけが走った）。後者は `pnpm test:unit <path>` が projects 化後も生きることの根拠だが、AC-1 は依然として実装時の確認項目として持つ。

### Consequences

- 良い点: 検証手順がそのまま走る形になり、実装時に「差分だらけをどう読むか」の判断が発生しない。
- トレードオフ: 手順が `sed` を含むぶん長くなる。前置の形式（`[name] `）は vitest の出力仕様に依存するので、vitest の更新で変わりうる — その場合は正規化を直す。
- `plan.md` のリスク節にこの出力形式の変化そのものを1項目として残し、手順だけでなく事実の側でも記録した。

---

## ADR-008: 規範（いつ書くか）は DOM 節に肯定形で置き、Coverage 節は DOM 節への参照1行に留める

### Context

Issue の3つ目のやること（以後の frontend レビューで「描画分岐に実効テストが無い」を指摘できる状態にする）を満たすには、レビュアーが引用できる**期待の文**が要る。ところが AC-8 が列挙していたのは (a) 対象境界 / (b) 命名 / (c) allow-list の穴 / (d)「この規律を機械的に強制するものは無い」/ (e) 到達経路で、(d) の「この規律」が指す先が (a)-(c) のどこにも無かった — (a)-(c) は「どう書くか・どこに置くか」であって「いつ書くべきか」ではない。実効的な規範は Coverage 節の1行と `steps.md` の Limit の言い回しに散っているだけで、契約の側では宙に浮いていた。実装が限界だけを書いて肯定形を落としても AC-8 は満たされてしまう。

一方で、その規範と「覆っている分岐の一覧」を DOM 節と Coverage 節の両方に書くと、次の Issue で片方だけ更新されて食い違う。`CLAUDE.md` の「同じ規律を2つの権威に分けない」がここにも当たる。

### Decision

- **規範を肯定形で1文、DOM 節に置く**: 「描画分岐を追加・変更したときは DOM テストを添える」。`docs/test.md` の節構成では **Aim / Limit とは別立ての項目（Norm）**にする — Aim は「何を主張するテストか」、Limit は「何が担保されないか」で、どちらも「いつ書くか」を言わないため、混ぜると実装時に落ちる。
- **限界は同じ節に併記する**（`CLAUDE.md` の「保証には限界を同じ文で述べる」）。限界は3つ: 規範を機械的に強制するものが無いこと、ハーネスが `validateSearch` / search シリアライズを再現しないこと、そして**不在分岐で覆っているのは `DocumentFeed` の catch 経路だけで、ルート loader 側の `isDisplayableDocumentId` → 描画の接続は手動テストのまま**であること。
- **Coverage 節の Frontend 行は DOM 節への参照1行に留める**。覆っている分岐の一覧と限界は DOM 節に一本化し、Coverage 側に複製しない。
- AC-8 を (a)-(f) に組み直し、(d) を規範、(e) を限界（上の3つ）、(f) を到達経路に割り当てて、契約の側で規範が落ちないようにした。

3つ目の限界を書くのは、`DocumentNotFound` に到達経路が2本ある（`DocumentFeed` の `isNotFoundError` catch と、ルートの `isDisplayableDocumentId` → `Feed: null`）のに、後者を除外した事実が `.thread/100/plan.md` にしか無いため。以後のレビュアーが読むのは `docs/test.md` の DOM 節なので、そこに置かないと「分岐3 はテスト済み」と読まれて空白が固定化する。除外の判断そのもの（後者は `Route.useLoaderData()` と Flight を要し、ハーネスの境界の外）は ADR-002 のまま変えない。

### Consequences

- 良い点: レビュアーが引用する文が1箇所にあり、その限界も同じ節にある。Coverage 節と DOM 節が同じ内容を二重に持たない。
- トレードオフ: Coverage 節の Frontend 行だけを読んだ人は、覆われている分岐の具体を知るのに DOM 節へ1ホップ要る。一覧の更新漏れによる食い違いより、このホップを取った。
- `CLAUDE.md` 本体には触らない（ADR-006 のまま）。規範の権威は `docs/test.md` の DOM 節1箇所。

---

## ADR-009: jsdom スモークは1本のまま、モジュールグラフの評価まで押さえる（ステップの並べ替えは採らない）

### Context

ステップ4 のスモークの被検体 `DocumentNotFound` が引くのは `@/components/ui/TextLink` → `@tanstack/react-router` だけで、`@tanstack/react-start`（`useServerFn` / `createMiddleware`）も `@tanstack/react-start/server`（`setResponseStatus`）も `@repo/core/*` も通らない。ADR-005 がスモークを置いた理由は「`research.md` のプローブが node プロジェクトで取られたことへの手当て」だが、そのプローブが確かめた「`apps/web` のモジュールグラフが素の vitest で読める」という命題のうち、jsdom で再確認されるのは router 部分だけになる。Start / `@repo/core` を含むグラフの評価が jsdom で初めて走るのはステップ6 で、そこで落ちれば「基盤か、`DocumentFeed` のモックか」の切り分けに戻る — ADR-005 が (3) で退けたはずの状態がそのまま残る。

候補:

- **(a) ステップ4 のファイルに `await import("@/components/document/DocumentFeed")` の1アサーションを足す**
- **(b) ステップの順序を「4 → 6 → 5 → 7」にして、最もリスクの高いテストを先に置く**

### Decision

**(a)**。ステップ4 のファイルに、`DocumentFeed` モジュールが jsdom で評価できることを主張する1テストを足す（`vi.mock` は置かず、モジュール評価だけを見る）。依存追加も設定追加も不要で AC-3 を壊さない。

(b) を採らない理由: ステップ6 は `vi.mock` を3種類・フェイクコンテナ・翻訳経路の主張を含む本 Issue で最も重いテストで、それを基盤の成立確認の位置に置くと、失敗時の切り分け対象が「基盤 / モック / 被検体」の3つに広がる — スモークを独立させた ADR-005 の狙いを打ち消す。(a) はスモークを1本に保ったまま、切り分けたかった「基盤側の失敗」の範囲だけを Start / `@repo/core` まで広げる。

### Consequences

- 良い点: jsdom（web transform mode）での解決が変わりうるモジュール群が、本テストを書く前に1本で確かめられる。失敗の切り分けは「基盤か、テストか」の2択のまま。
- トレードオフ: スモークファイルが `DocumentNotFound` の描画テストと「`DocumentFeed` が import できる」という毛色の違う主張を1ファイルに持つ。後者は基盤の主張なので、そのことをテスト名とファイル冒頭のコメントで明示する。
- 落ちた場合の逃げは変わらず `vitest.config.dom.ts` の `resolve.conditions` / `test.server.deps.inline` の明示で、プラグイン追加にはならない。

---

## ADR-010: `system` 失敗の主張は「翻訳経路を通ったこと」に留め、redaction の契約は既存の presentation テストに残す

### Context

AC-6 の「不在以外の失敗」は、`DocumentFeed` が reject する値が `guardStreamedRender` の翻訳を経た `AppServerError` であることを主張する。その値は `kind: "system"` で、`redactForClient` によって `code: null` / message 差し替えになっている。当初の計画は `serialized.kind === "system"` と `serialized.code === null` の両方を DOM 側で主張する形だった。

しかし redaction の契約は既に権威を持っている — `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts` の `describe("guardStreamedRender")` に "redacts a system failure and logs it raw" があり、`{kind:"system", code:null, message:"System error", retryable:false}` と `logger` に渡る中身まで押さえている。DOM 側で同じ事実を再度主張すると、redaction の仕様が2箇所に散り、将来 redaction を変えたときに赤くなる場所が2つになる（`CLAUDE.md` の「同じ規律を2つの権威に分けない」）。

候補:

- **(a) `code === null` を落とし、redaction の権威が `errorResponseMiddleware.test.ts` にあることを指す1行コメントを添える**
- **(b) 両方主張したまま残す（DOM 側でも redaction の形を固定する）**

### Decision

**(a)**。DOM テストが固有に主張すべきは「**不在として描かれない**」と「**本物の翻訳経路を通った**」の2点で、それは `isAppServerError(thrown)` + `serialized.kind === "system"` と、フェイクコンテナの `logger.error` が1回呼ばれたことで足りる。`serialized.code === null` は落とし、代わりに「redaction の契約は `errorResponseMiddleware.test.ts` が持つ」と指す1行コメントを主張の隣に置く。

(b) を採らない理由: `code === null` は redaction の**中身**であって `DocumentFeed` の分岐の性質ではない。DOM テストが守りたい不変条件（`DocumentFeed` の JSDoc が言う "a storage failure must not be reported as a missing document"）は `kind` と `logger.error` で閉じており、`code` を足しても分岐の主張は強くならない一方で、redaction 側の変更に対して無関係なテストが赤くなる。

### Consequences

- 良い点: redaction の仕様を変えたときに赤くなるのは `errorResponseMiddleware.test.ts` の1箇所だけ。DOM テストは描画分岐と翻訳経路の通過だけを見る。
- トレードオフ: DOM テストだけを読んだ人は、投げられた `AppServerError` の中身がどう redact されているかをその場では知れない。1行コメントの参照で埋める。
- `logger.error` が1回呼ばれたことの主張は**残す** — これは redaction の中身ではなく「翻訳経路を本物で通った」ことの固定で、DOM 側でしか押さえられない（`kind` だけだと、翻訳を経ずに同形の値が来ても通る）。

---

## ADR-011: `kind` の読み出しは `extractSerializedError` を経由し、`thrown.serialized` を直接読まない

### Context

ADR-010 と `steps.md` ステップ6は、`system` 失敗の主張を `isAppServerError(thrown)` と `thrown.serialized.kind === "system"` で書くと定めていた。ところが `isAppServerError` の JSDoc は「Limit: the payload is validated but **not rebuilt** ... Never read `.serialized` off a narrowed value directly — go through `extractSerializedError` or `asSerializedError`」と明示している。既存の `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts` も `serializedOf()` ヘルパーで `isAppServerError` → `extractSerializedError` の順に読んでいる。

### Decision

構造ガードは `isAppServerError(thrown)` のままとし、`kind` の読み出しだけ `extractSerializedError(thrown).kind === "system"` にする。

### Consequences

- 良い点: `errorResponse.ts` が自ら課した読み取り規約と、既存の presentation テストの書き方の両方に揃う。
- 主張の内容は変わらない（ADR-010 が定めた「`kind` と `logger.error` の2点だけ」の範囲内）。
- トレードオフ: `steps.md` の字面（`thrown.serialized.kind`）とは一字違う。

## ADR-012: 「出典が0件なら何も描かない」の主張は、本文ブロックの次要素が無いことで書く

### Context

`MemoEntry` の `SourceDocumentLinks` は `documents.length === 0` で早期に `null` を返す。ステップ7はこの分岐を「どちらのテキストも出ないこと」で覆えとしていたが、実装時の変異スポットチェックで、早期 `return null` を削除しても（＝子の無い `<div>` を描いても）テキストの不在だけを見る主張は緑のままだと分かった。空の `<div>` は文字列を持たないので、テキストベースのクエリでは早期リターンの有無を区別できない。

### Decision

空リストのケースに「本文段落の次に要素が無い」という構造の主張を1行足す（`screen.getByText(BODY).closest("p")?.nextElementSibling` が `null`）。対になる肯定側として、1件以上あるケースで「本文段落の次要素が削除済みのステップを含む」ことを主張する。

### Consequences

- 良い点: 早期 `return null` の削除で赤くなる（変異で確認済み）。「trail は本文の直後に描かれる」という肯定側とペアになっているので、否定側が空振りしない。
- トレードオフ: `docs/test.md` の DOM 節が掲げる「アクセシビリティ由来のクエリ」から一歩外れた構造依存の主張になる。`SourceDocumentLinks` のコンテナには role も可視テキストも無く、role で名指せる取っ手が production 側に無いため。production に role を足すのは本 Issue のスコープ外（`plan.md`「production コードの変更」）。
- 限界: 本文と trail の位置関係が変われば、分岐が壊れていなくてもこの主張は赤くなる。

---

## ADR-013: `renderWithRouter` のスタブルートを load-bearing にする（ADR-004 の Consequences の訂正）

### Context

ADR-004 は「スタブルートの一覧が被検体の `to` に追随しなければ href が期待どおりに組まれずテストが赤くなる」と書き、その保証をハーネスの JSDoc に太字で置いた。レビュー（review-001 B-001）の実測でこれが偽と判明した:

- `/documents/$documentId` を `/nowhere/$documentId` に差し替えても DOM テストは全部緑。
- `rootRoute.addChildren([...])` を丸ごと外して**子ルート0本**にしても DOM テスト10本が無警告で緑。

`Link` は `to` と `params` を素で補間し `search` を既定シリアライザで並べるだけで、href の組み立てにルートツリーを参照しない。つまり5本のスタブルートは死にコードでありながら、JSDoc は読者に「対象の `to` に追随させる」維持義務を課していた。`CLAUDE.md` の「保証にはそれが壊れたとき赤くなるテストか型を付けるか、限界を同じ文で述べる」に反する。

選択肢は2つ:

- **(1) スタブルートを実際に load-bearing にする** — 描画後に href をルートツリーに突き合わせ、当たらなければ throw する。JSDoc の一文が真になり、5本のルートに存在理由が戻る。
- **(2) スタブルートに関する保証を落とす** — JSDoc から太字の一文を消し、限界を「ルーティングについては何も再現していない」に書き換える。

### Decision

**(1) と、限界の書き直しの両方を採る。**

`renderWithRouter` は `render` の後に `container.querySelectorAll("a[href]")` を走査し、`/` で始まる href のパス名を `router.matchRoutes(pathname)` に通す。最後のマッチが `rootRouteId` のまま（＝どのスタブルートにも当たらない）なら、その href を名指しして throw する。`/` で始まらない href（外部リンク・フラグメント）は対象外。

同時に JSDoc と `docs/test.md` の Limits を実測どおりに書き直す。検証されるのは「`to` / `params` から組まれた href がこのルートツリーの**パスに当たること**」までで、production の `validateSearch`（`timelineSearchSchema.parse`）と search シリアライズは依然として再現していない — チェックが読むのは pathname だけなので、主張された href の search 部分は相変わらずハーネスが組んだものである。

### Consequences

- 良い点: 5本のスタブルートが load-bearing に戻り、JSDoc の太字の一文が真になる。負の統制を2通り取って確認した — `/documents/$documentId` → `/nowhere/$documentId` の差し替えで `memoEntry` 1本が赤、スタブルート0本で 10本中7本が赤（残り3本はアンカーを描かないテスト）。
- 良い点: 新しい `to` を持つコンポーネントを足した人は、ルートを足し忘れると href を名指しするエラーで赤くなる。「足しても足さなくても緑」という以前の状態ではなくなる。
- トレードオフ: チェックはハーネスを通る全テストに一律にかかる。外部リンクを描くコンポーネントが将来来たときのために `/` 始まり以外を除外してあるが、この除外自体はテストで守られていない（現状そういうコンポーネントが無いため）。
- 限界（明示する）: 突き合わせるのはパスだけで、`validateSearch` と search シリアライズは再現しない。production 側が search の表現を変えてもこれらのテストは緑のままになる。この1文をハーネスの JSDoc と `docs/test.md` の DOM 節の両方に置く。
- ADR-004 は書き換えない。Consequences に本 ADR への参照を1行足すに留め、記録は上書きせず後続 ADR で訂正する。

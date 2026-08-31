# 実装計画 — Issue #100: [整備] フロントエンドに DOM テスト基盤を入れ、分岐の描画結果を検証できるようにする

**Issue:** #100
**作成日:** 2026-08-30
**規模:** 通常
**実装方針:** steps.md

---

## 目的

`apps/web` のコンポーネントの**描画結果**を検証できるテスト基盤を既存の vitest 構成に載せ、PR #99 のレビューで `frontend W-009` として指摘された4つの描画分岐に実効テストを置く。あわせて「描画分岐に実効テストが無い」を以後のレビューで指摘できるよう、対象境界と書き方を `docs/test.md` に定める。

## 受け入れ基準

| # | 基準（検証可能な形で） | 由来 | 対応ステップ |
|---|---|---|---|
| AC-1 | `pnpm test:unit` が node プロジェクトと DOM プロジェクトの2つを走らせ、既存の unit テストは1本も落ちない。**既存の `*.test.ts` の実行対象ファイル集合が変わらない**ことを、次の形で確かめる — projects モードでは `vitest list --filesOnly` が各行に `[<project名>] ` を前置する（実測済み）ので、素の diff は成立しない。(i) 分割**後**の `pnpm exec vitest list --filesOnly --project unit` の出力から前置を除いて sort したものが、分割**前**に控えた `pnpm exec vitest list --filesOnly` の sort 出力と**完全一致**（diff が空）すること。(ii) 同じ正規化をかけた全プロジェクトの列挙が、分割前の集合に本 Issue で新設した `*.dom.test.tsx` 4本を足したものと一致し、その4本が `--project dom` 側にだけ現れること。あわせて **`pnpm test:unit <path>` のパス絞り込みが projects 化後も従来どおり効く**こと（projects モードでのパス絞り込みは実測で成立を確認済み） | Issue「既存の vitest 構成に載せる形」 | 2, 9 |
| AC-2 | `environment: "jsdom"` を持つプロジェクトが1つだけ存在し、その `include` が `apps/web/app/**/__tests__/*.dom.test.{ts,tsx}` の明示 allow-list になっている。node プロジェクトは同じ suffix を exclude する（`.tsx` だけを見ると JSX を含まない DOM テストが node 環境へ誤配される） | Issue「ルートの設定との住み分けを決める」 | 2 |
| AC-3 | 追加依存が `jsdom` / `@testing-library/react`（React 19 を peer に持つ `^16.1.0` 以上）/ `@testing-library/dom`（`^10.0.0`）の3つに収まっている（`setupFiles` 追加なし、vite プラグイン追加なし） | 本 Issue の判断（adr.md ADR-003）。Issue 本文が挙げるのは「testing-library + jsdom 等」までで、「最小限」は本 Issue が自ら課した制約 | 1 |
| AC-4 | `DocumentBoard` に出典メモを渡したとき、`deleted: true` のメモは「削除済みのメモ」というテキストで描かれ、そのテキストを含む要素の祖先にアンカーが無く、**その行にスニペットは描かれない**。同時に描いた `deleted: false` のメモは `href` が `/?...memoId=<id>...` のアンカーになっている。**「描かれない」の主張が空振りしないよう、削除済みフィクスチャに与えたスニペット文字列と同じ文字列が、同じテストファイル内で `deleted: false` 側で一度は肯定形で主張されている**（同じクエリが実在する文字列を確かに拾えることを示す） | Issue 分岐1 | 3, 5 |
| AC-5 | `DocumentBoard` に `sourceMemos: []` を渡すと `aria-label="元になったメモ"` の region も「出典」見出しも描かれず、1件渡すと両方描かれる | Issue 分岐2 | 3, 5 |
| AC-6 | `getDocument` が `NotFoundError` を投げる状況で `DocumentFeed` を実行して描くと「ドキュメントが見つかりませんでした」と `/topics` へのリンクが出る。正常に読めたときは `DocumentNotFound` ではなくドキュメントのタイトルが出る。`NotFoundError` 以外（例: `SystemError`）で reject する状況では `DocumentFeed(...)` 自体が reject し、`DocumentNotFound` の文言は描かれない — ただし投げられるのは `guardStreamedRender` が翻訳した `AppServerError`（`kind: "system"` は `redactForClient` で `code: null` / message 差し替え）であって元のエラーではないので、主張は構造ガード（`isAppServerError` + `serialized.kind`）で書き、`instanceof` は使わない（`lint/no-instanceof-error.grit` が `SystemError` / `AppServerError` を禁止している）。**投げられた値は `rejects.toThrow()` からは取れない**（vitest の `PromisifyAssertion` はマッチャの戻り `void` を包むだけで、await しても `undefined`。実測済み）ので、reject ハンドラで値を捕まえてから構造ガードにかける。**この経路では `guardStreamedRender` のロギングも本物が走るので、フェイクコンテナの `logger.error` が1回呼ばれたことも主張する**（本物の翻訳経路を通ったことの固定）。**ただし redaction の中身（`code: null` / message 差し替え）自体は DOM 側で主張しない** — その契約は `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts` の `describe("guardStreamedRender")` が既に押さえている権威なので、DOM 側は `kind === "system"` と `logger.error` 1回に留め、redaction の権威が2箇所に散らないようにする（adr.md ADR-010）。**覆うのは `DocumentFeed` の catch 経路だけで、ルート loader の `isDisplayableDocumentId` 経路は対象外** | Issue 分岐3 + `DocumentFeed` の JSDoc が主張する不変条件 | 3, 4, 6 |
| AC-7 | `MemoEntry` に `isTrashed: true` の `sourceDocuments` を渡すと「削除済みのドキュメント」がアンカーでない要素として描かれ、**その行にドキュメントのタイトルは描かれない**。`isTrashed: false` のものは `href="/documents/<id>"` のアンカーとしてタイトルで描かれる。`sourceDocuments: []` のときはどちらも描かれない。**AC-4 と同じ理由で、削除済みフィクスチャに与えたタイトル文字列は同じテストファイル内で `isTrashed: false` 側でも一度は肯定形で主張されている** | Issue 分岐4 | 3, 7 |
| AC-8 | `docs/test.md` に DOM テスト層の節があり、次が書かれている。(a) 対象境界（RSC / server component をどう扱うか＝ADR-002 の決定）。(b) ファイル命名を **allow-list の根と同じ行で**示す — `apps/web/app/**/__tests__/<target>.dom.test.{ts,tsx}`（根を省いた `**/__tests__/...` 形では書かない）。(c) この根の外に置いたファイルはどのプロジェクトにも拾われずどこでも走らないこと、および別ディレクトリに置くときは同じ変更で `vitest.config.dom.ts` の `include` を足すこと（既存 L52 の integration 側の言い回しと同じ粒度）。(d) **規範が肯定形で1文ある** — 「描画分岐を追加・変更したときは DOM テストを添える」。(e) その限界が同じ節に併記されている — (d) を機械的に強制するものは無くレビューの規律であること、覆われている分岐は本節が挙げる4ファイルが挙げるものがすべてであること、`renderWithRouter` が production の `validateSearch` / search シリアライズを再現しないこと、**そして不在分岐で覆っているのは `DocumentFeed` の catch 経路だけで、ルート loader の `isDisplayableDocumentId` 判定→描画の接続は手動テストのままであること**。さらに (f) `docs/frontend_implementation_example.md` の preamble（`CLAUDE.md` が「shipped reference implementation の一覧」として名指しする箇所）に DOM テストの1行が加わり、**`CLAUDE.md` → preamble → `docs/test.md` の DOM 節**という到達経路が閉じている。(g) 設定分割に伴う残り3箇所も反映されている — Unit 節に node プロジェクトが `*.dom.test.{ts,tsx}` も落とすことが書かれ、Fake policy に「DOM テストの `vi.mock` はポートの代替実装ではないので `packages/core/src/application/__tests__/fakes/` の roster には入らない」の1文があり、Commands 表に `pnpm test:unit --project dom` の行がある（**dom だけを走らせる方法が公開の使い方として残る**） | Issue「RSC / server component をどう扱うかを決める」／Issue「以後の frontend レビューで指摘できる状態にする」 | 8 |
| AC-9 | `docs/test.md` の Coverage 節の **Frontend の箇条書き1行のみ**が実態に更新され、その1行は **DOM 節への参照に留まっている**（「描画分岐は DOM テストで守る（→ DOM 節）／それ以外は手動テスト」。覆われている分岐の一覧と限界は DOM 節に一本化し、Coverage 側には複製しない）。使っていない Conform への言及は残さない。「Coverage numbers are not enforced」および Domain / Application + Adapter の行は据え置き | 既存ドキュメントとの整合（同じ規律を2つの権威に分けない） | 8 |
| AC-10 | `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` がすべて clean | リポジトリの標準ゲート | 9 |
| AC-11 | 設定分割で stale になる `docs/test.md` 内の `vitest.config.ts` 参照が新構成と一致している — Unit 節の Speed（L12）、Real DB test policy の「The unit `vitest.config.ts` excludes this pattern」（L51）、Timeout / flakiness 節の「projects モードではルートは列挙だけ」（L64、分割後はルート `vitest.config.ts` にも当てはまる）の3箇所 | 設定分割の副作用（既存ドキュメントとの整合） | 8 |

## スコープ

### 含まれないもの

- **ルート（`apps/web/app/routes/**`）のテスト** — loader、`Suspense` の張り方、`pendingComponent`、ストリーミングの見え方。`renderServerComponent` / Flight を通す必要があり、得られる分岐が増えないため（adr.md ADR-002）。ルート loader 側の「表示できない id → `DocumentNotFound`」経路は `isDisplayableDocumentId` の既存単体テストと手動テストのまま。
- **操作を伴う分岐のテスト** — `MemoEntry` の編集フロー、`useOptimistic` / `useActionState` の見え方、メニューのキーボード操作。`@testing-library/user-event` の追加が要るため別 Issue。
- **他コンポーネントへの横展開** — `TimelineBoard` / `TopicDetailBoard` / `HistoryBoard` などにも同型の描画分岐はあるが、本 Issue は Issue 本文が名指しした4分岐に限る。基盤ができれば以後の Issue / レビューで足せる。
- **production コードの変更** — テストのための export 追加・分割・リファクタリングは行わない。4分岐はいずれも現状のまま外から描いて検証できる。
- **カバレッジ計測の導入**（`docs/test.md` の「Coverage numbers are not enforced」は据え置き）。
- **`spec/` の更新** — フロントのテスト基盤は `spec/` の持ち分（用語・ドメイン境界・ビジネスルール・ポート契約・画面構成）に当たらない。決定は `docs/test.md` と `.thread/100/adr.md` に置く。
- **`CLAUDE.md` の編集** — 本 Issue では触らない。レビュー規律への到達経路は `CLAUDE.md` が既に名指ししている `docs/frontend_implementation_example.md` の preamble を経由して閉じる（AC-8 (f)、adr.md ADR-006）。`CLAUDE.md` 本体への1行追記が要るかどうかは下の「実装後にユーザーへ提案すること」で扱う。

## 実装後にユーザーへ提案すること

実装ステップには含めない。完了報告のときに提案として出すだけの項目。

- **`CLAUDE.md` の Frontend 節（または Development Commands 節）に、DOM テスト層への1行のポインタを足すか。** AC-8 (f) の経路（`CLAUDE.md` → `docs/frontend_implementation_example.md` の preamble → `docs/test.md` の DOM 節）は1ホップ挟むので、frontend レビューの入口を `CLAUDE.md` だけに置いている読み手には遠い。直接のポインタを足すかどうかはユーザーの判断に委ねる。
- **本 Issue で覆えなかった描画分岐を Issue として起票するか。** AC-8 (d) で「描画分岐を追加・変更したときは DOM テストを添える」という規範を新設する以上、既存の未カバー分岐（ルート loader の `isDisplayableDocumentId` 判定→描画の接続、`TimelineBoard` / `TopicDetailBoard` / `HistoryBoard` などの同型の描画分岐、`@testing-library/user-event` が要る操作系の分岐）はその規範に対する gap になる。`CLAUDE.md` は gap を「閉じるか issue tracker で追跡するか、`docs/` には記録しない」と定めているので、AC-8 (e) の限界の明記に加えて起票を提案する。**本 Issue の実装ステップでは起票しない** — 完了報告のときに提案として出すだけ。

## リスクと注意点

- **`pnpm test:unit <path>` のパス絞り込み** — `docs/test.md` の Commands 表が載せている公開の使い方で、projects 化で壊れうる代表格。既存の projects モード設定（`vitest.config.integration.ts`）で `vitest run <path>` / `vitest list <path>` のどちらもファイル絞り込みが効くことを計画時点で実測済みなので壊れる見込みは低いが、**AC-1 の一部として実装時に必ず確認する**（リスク欄だけに置いて確認を落とさない）。
- **`vitest list --filesOnly` の出力形式が projects 化で変わる** — projects モードに入ると各行に `[<project名>] ` が前置される（実測: `vitest.config.integration.ts` で `[d1] packages/...` / `[durable-objects] ...`。`--project <name>` で絞っても前置は残る）。現行のルート `vitest.config.ts` は `test.name` を持たないので、これは名前を付けたことの副作用ではなく **projects 化そのものの副作用**であり、名前を付けない選択でも回避できない。よって前後比較は必ず `sed -E 's/^\[[^]]+\] //'` などで前置を落としてから行う（AC-1）。
- **JSX 変換** — vite の esbuild が `apps/web/tsconfig.json` の `jsx: "react-jsx"` を拾えなければ `.tsx` テストが変換で落ちる。落ちた場合の逃げは `vitest.config.dom.ts` に `esbuild: { jsx: "automatic", jsxImportSource: "react" }` を足すこと（プラグイン追加ではない）。
- **`"use client"` ディレクティブの警告** — esbuild がモジュール先頭のディレクティブについて警告を出す可能性がある。ビルドは通るが、ノイズが出るなら `vitest.config.dom.ts` 側で握りつぶす。
- **`RouterProvider` の非同期性** — ルーターは `render` 前に `await router.load()` しないと最初のコミットで何も描かない。ハーネスを `async` にして吸収する（adr.md ADR-004）。
- **テスト用ルーターの型** — `Register` されていないルーターを `RouterProvider` に渡す箇所で型が噛み合わない可能性がある。**計画時点の実測では `render(<RouterProvider router={router} />)` はキャスト無しで `tsgo` を通ったので、まずキャスト無しで書く。** 型が噛み合わなかったときに限り、ハーネス内の1箇所に閉じ込め、理由を JSDoc に書く。その場合も `@ts-expect-error` ではなく明示のキャストにする（前者は将来型が直ったときに逆に赤くなる）。**不要なキャストを先回りで入れない** — 理由を書いた JSDoc が最初から嘘になる。
- **`vi.mock` の追随性** — `DocumentFeed` が新しい usecase を呼び始めるとモックが漏れる。漏れた場合はフェイクのコンテナに触って落ちるので静かには壊れないが、失敗メッセージが「モックが当たっていない」ではなく「usecase が TypeError」として出る。テストファイルの冒頭コメントで「モックしているのはこの3種類だけ」と明記し、正常系で `getDocument` の呼び出し引数を1行主張してモックの適用自体を固定する。
- **`guardStreamedRender` が本物のまま走ること** — ADR-002 が「差し替えるのは3種類だけ」と決めた帰結として、`DocumentFeed` の失敗経路では `guardStreamedRender` の翻訳（`toClientError` → `AppServerError`、`system` / `unknown` は `redactForClient` で `code: null` / message 差し替え）とロギング（`getContainer()` → `logger.error`）も本物が走る。よって「元のエラーがそのまま外へ出る」ことは無い（AC-6）。フェイクのコンテナには `logger` を持たせ、`console.error` フォールバックのノイズを出さない。
- **新設 suffix の穴** — `*.dom.test.{ts,tsx}` を allow-list の外に置くとどのプロジェクトにも拾われず、走らないまま緑になる。既存の `*.integration.test.ts` と同じ穴なので、`docs/test.md` に同じ形で明記して打ち消す（AC-8）。
- **jsdom プロジェクトは node プロジェクトと transform mode が違う** — `research.md` の実測（モジュールグラフが素の vitest で読める／`await DocumentFeed(...)` が `DocumentNotFound` を返す）はすべて既存の node プロジェクトで取ったもので、実際に走るのは `environment: "jsdom"` の新プロジェクト。`react` / `@tanstack/react-start` / `@tanstack/react-router` の `exports` に `browser` 条件が無いことは確認済みでリスクは低いが、本テスト3本を書く前にスモーク1本（ステップ4）で環境の成立を確かめ、失敗したときに原因が基盤側かテスト側かを切り分けられるようにする。落ちた場合の逃げは `vitest.config.dom.ts` の `resolve.conditions` / `test.server.deps.inline` の明示で、プラグイン追加にはならない（AC-3 を壊さない）。
- **ハーネスの限界** — スタブルートは production の `/` ルートが持つ `validateSearch`（`timelineSearchSchema.parse`）や search のシリアライズ設定を再現しない。今は既定のシリアライズなので AC-4 が主張する `href` の値は一致するが、将来 production 側が search の表現を変えてもテストは緑のままになる。`CLAUDE.md` の「保証には限界を同じ文で述べる」に従い、ハーネスの JSDoc と `docs/test.md` の DOM 節の両方にこの限界を書く。
- **`pnpm-workspace.yaml` の `publicHoistPattern: ["@types/*"]`** — `@testing-library/*` は自前の型を同梱するので追加設定は不要。ただし `apps/web` の `tsgo` が型を解決できるかは実装時に確認する。
- **影響を受ける既存機能** — production コードは変更しないので実行時の挙動への影響は無い。影響は CI とローカルのテスト実行時間（jsdom 起動分、DOM テスト数本ぶん）に限られる。

## テスト方針

- 本 Issue の成果物はテストそのもの。追加するテストは以下の4ファイル、いずれも DOM プロジェクトで走る:
  - `apps/web/app/components/document/__tests__/documentNotFound.dom.test.tsx` — 基盤のスモークを兼ねる。ハーネス経由で `DocumentNotFound` を描き、文言と `/topics` へのリンクを主張する（AC-6 の描画側の下敷き。adr.md ADR-005）。あわせて `@/components/document/DocumentFeed` が jsdom で import できることを1テストで押さえ、Start / `@repo/core` を含むモジュールグラフの評価までスモークの範囲に入れる（adr.md ADR-009）
  - `apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx` — AC-4 / AC-5
  - `apps/web/app/components/document/__tests__/documentFeed.dom.test.tsx` — AC-6
  - `apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx` — AC-7
- テストファイルは既存の `apps/web` の慣行どおり `import { describe, expect, it, vi } from "vitest"` の明示 import で書く。`globals: true` が要るのは `@testing-library/react` が `afterEach` の自動 cleanup を登録するためだけで、テスト本体はグローバルに依存しない（`apps/web/tsconfig.json` の `types` に `vitest/globals` が無い）。
- アサーションはアクセシビリティ由来のクエリ（`getByRole` / `queryByRole` / `getByText`）と `closest("a")` / `getAttribute("href")` で書く。スナップショットは使わない — 差分の意味がクラス名の変更に埋もれ、「分岐が効いている」を主張しなくなるため。
- 各分岐は**両側**を主張する。「削除済みならリンクにならない」だけでなく「生きているならこの URL に行く」まで書かないと、常に非リンクで描くバグが緑のままになる。
- **「出ない」の主張は、同じ文字列を肯定側でも一度取ってから書く。** `queryByText(...) === null` はクエリの綴りが間違っていても通るので、それだけでは分岐が壊れても赤くならない。AC-5 は「0件で出ない／1件で出る」を同じ文字列で対にしているので空振りしないが、AC-4 の「削除済みの行にスニペットが出ない」と AC-7 の「削除済みの行にタイトルが出ない」は、削除済みフィクスチャに与えた文字列が肯定側で一度も主張されないと空振りしうる。**削除済みフィクスチャに与えたその文字列を、同じテストファイル内の生存側フィクスチャにも与えて一度肯定形で主張する**（`getByText` で拾えることを示してから、削除済みの行の中では `null` であることを主張する）。実装時に分岐を1回反転させて赤くなることを確かめるのは、これに加える確認であって代替ではない。
- **`documentFeed.dom.test.tsx` が同じ引数で `DocumentFeed` を3回呼べるのは、`react.cache` が render の外では素通し（メモ化しない）だから。** これは「React の client build には cache dispatcher が無い」という外部の実装事実に乗っている前提なので、テストファイル冒頭のコメントに1文で書く。将来 React 側が変わってメモ化が効くと、1本目の `NotFoundError` が3本目まで効いて「reject しなかった」とは別の形で赤くなり、原因の切り分けが難しくなる（計画時点の実測ではメモ化されず3本とも独立に通った）。
- フィクスチャは各テストファイル内のローカルファクトリ（既存の `document/__tests__/format.test.ts` の `sourceMemo()` と同じ形）。共有フィクスチャモジュールは作らない。
- 基盤そのものの検証: 新設プロジェクトが実際にテストを拾っていることを `pnpm exec vitest list --filesOnly --project dom` の出力で確認する（allow-list から漏れて「どこでも走らない」状態は 0 passed としては見えないため、件数ではなく列挙で確認する）。projects 化の前後比較は AC-1 の形（`[<project名>] ` の前置を落として sort し、`--project unit` の集合が分割前と完全一致することを見る）で行う — 素の diff では全行が差分になるので成立しない。
- 回帰確認: `pnpm test`（unit + integration）が全数 green。

## 未解決事項

なし。3周のレビューで挙がった問題点（P-）はすべて反映済みで、改善提案（S-）も見送りゼロ。3周目は両視点とも問題点ゼロだった。実装フェーズへ引き継ぐ未解決の問題は無い。

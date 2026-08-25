# レビュー R3 — Frontend

## Frontend

### Blockers

なし

### Warnings

- **[W-001]** `MemoEntry` の要素 id が `memoElementId()` を通さず自前のテンプレート文字列で書かれている
  - 場所: `apps/web/app/components/timeline/MemoEntry/index.tsx:38` / `apps/web/app/components/timeline/format.ts:145`
  - 理由: 位置指定到着のスクロールは `memoElementId(seed.targetMemoId)` で `document.getElementById` を引く。生成側（`MemoEntry`）は `` id={`memo-${item.id}`} `` と同じ規則を**独立に**書いており、片方だけ変えても型でも lint でも落ちない。壊れたときの症状は「例外なしにスクロールだけが起きない」で、`scrolledFor` の early return（`element === null` で `return`）が握り潰すため気付きにくい。日付見出し側は `dayElementId(group.key)` を正しく通しているので、規則の一貫性としても片肺になっている
  - 提案: `MemoEntry` で `memoElementId(item.id)` を import して使う。1行の変更で「id の作り方は1箇所」という性質が回復する

- **[W-002]** 伸縮するようになった投稿欄に対して、リスト末尾のスペーサーが `h-[130px]` 固定のまま
  - 場所: `apps/web/app/components/timeline/TimelineBoard/index.tsx:677`（スペーサー）/ `:714`（`max-h-[30vh]`）
  - 理由: コンポーザーは `fixed` で流し込みの外にあり、その高さぶんをこのスペーサーが肩代わりしている。R2 で入力欄が `<textarea>` ＋自動リサイズ（上限 `max-h-[30vh]`）になり、コンポーザーの高さは静止時の約 52px から**ビューポート高の 30% 超**まで伸びるようになったが、スペーサーは静止時の値のまま固定されている。長いメモを書いている最中は最下部までスクロールしても最後のメモがコンポーザーの下に隠れ、**スクロールで出す手段が無い**（スペーサーがページ末尾なので、それ以上スクロールできない）。ADR-009 / ADR-015 が記録しているのは「単一行→複数行」「キー割り当て」「ボタン配置」であって、この余白の追従は決着済みの乖離に含まれていない
  - 提案: スペーサーの高さをコンポーザーの実測高に追従させる（既に `draftRef` があるので、同じ `useEffect` で `padding-bottom` 用の CSS 変数へ書き出すのが最小）。あるいはコンポーザーを `ResizeObserver` で測って `style` 変数に流す

- **[W-003]** 絞り込み欄が `key={keyword}` で毎回リマウントし、絞り込み確定直後にフォーカスが `<body>` へ落ちる
  - 場所: `apps/web/app/components/timeline/TimelineBoard/index.tsx:518-530`
  - 理由: 同じファイルの `DateField`（`:746-784`）は「`key` を付けると再マウントになり、次の日付を選ぼうとしていた読者のフォーカスを奪う」という理由で**あえて controlled ＋ URL 変化で再シード**にしている。絞り込み欄は同じ問題に対して逆の手（uncontrolled ＋ `key`）を取っており、Enter で絞り込みを確定した瞬間に入力欄が作り直されてフォーカスが外れる。キーボードだけで「絞り込む → 語を足して絞り直す」ができない。同一ファイル内で同じ判断が2通りあるのは、後から読む側にとってもどちらが意図なのか分からない
  - 提案: `DateField` と同じ形（`useState` ＋ URL 値が変わったときだけ再シードする render 中の調整）に揃える。`key` は落とす

- **[W-004]** 島の状態遷移の中核（`rebaseList` / `appendPage`）がモジュール内に閉じたままで、実効的なテストが1本も無い
  - 場所: `apps/web/app/components/timeline/TimelineBoard/index.tsx:119-141`（`rebaseList`）/ `:161-180`（`appendPage`）
  - 理由: この PR は「リストに穴も重複も作らない」ことを AC-3 / AC-4 の中心に置いており、`mergeTimelineItems` / `selectTimelineBody` / `dayJumpAnchor` は純関数として `format.ts` へ出して `listShape.test.ts` が守っている。ところが**どちらのカーソルが生き残るか**を決める `rebaseList`（`idAt(items, last) === idAt(seed.items, last)` の2本の判別）と、追加ページの重複除去を決める `appendPage` は島の中の非 export 関数のままで、テストが無い。ここは誤ると「次ページの読み出しが1ページぶん飛ぶ／同じページを読み直す」という、まさに穴と重複が生まれる場所である。これらは DOM も React も要らない純関数なので、テストできない理由は無い（このリポジトリに DOM 環境が無いことは制約にならない）。加えて `.thread/2/` には実機観測の記録が無く（`.thread/84/manual-test/` はあるが本 Issue のものではない）、testing.md 確認項目2・4・6 が見るはずの「重複・欠落なし」は現時点でどこにも担保されていない
  - 提案: `rebaseList` / `appendPage` / `idAt` を `format.ts`（または `listState.ts`）へ移して export し、`listShape.test.ts` に (a) 同キー再ベースで `olderCursor` が current 側に残ること、(b) seed が現リストの末尾まで届いたときだけ seed 側を採ること、(c) `appendPage` が既知 id を落とし方向どおりに連結すること、を足す

- **[W-005]** `staleTime` のコメントが「MANDATORY」と断じたうえで DEV では逆の値を取っており、その差分に一言も無い
  - 場所: `apps/web/app/routes/_app/index.tsx:31-35`
  - 理由: コメントは「ローダーが未解決の promise を保持するので `staleTime: 0` だと再訪でリストがスケルトンへ戻る」と壊れ方まで書いておきながら、実際の値は `import.meta.env.DEV ? 0 : Number.POSITIVE_INFINITY` で、開発時はその壊れ方を選んでいる。理由が書かれていないので、後から読む側は「MANDATORY と書いてあるのに違反している」としか読めず、直すべきか残すべきか判断できない。実務上も、`.thread/2/testing.md` の browser 確認は全て `pnpm dev` で行う手順になっているため、**観測されるのは本番と違う側の挙動**である（プリロード・再訪でローダーが毎回走る）。CLAUDE.md の「保証を書くなら、それを破ったときに落ちるテストか型を付けるか、限界を同じ文で述べる」に照らして、限界が述べられていない
  - 提案: DEV 分岐の理由（HMR 中に新しいデータを拾いたい等）を1文で足すか、分岐をやめて常に `Number.POSITIVE_INFINITY` にする。前者を採るなら testing.md 側にも「dev では再訪でスケルトンが出るのが正しい」旨を書き添えないと、確認項目3 手順4 の期待結果と食い違って見える

- **[W-006]** 下書きの state がリスト所有者に同居しており、1打鍵ごとにタイムライン全体の再レンダーと同期レイアウトが走る
  - 場所: `apps/web/app/components/timeline/TimelineBoard/index.tsx:294`（`draft`）/ `:371-376`（自動リサイズ）
  - 理由: `draft` が `TimelineBoard` の state なので、キー入力のたびに数百件ぶんの `groups.map` → `MemoEntry` の要素生成とプロップ比較が走る。`MemoEntry` の `memo()` と `groups` の `useMemo` が本体の再描画は防ぐが、要素生成と比較は O(リスト長) のまま残る。さらに自動リサイズの effect が同じ打鍵ごとに `style.height = "auto"` → `scrollHeight` 読み出しを行い、**大きな DOM に対する同期レイアウトを強制**する。60件で確認する手順（testing.md 確認項目4）では顕在化しないが、無限スクロールで数百件まで伸ばしたあとの入力は、この画面で唯一 O(n) が打鍵に乗る操作になる。`MemoEntry` の JSDoc が「コンポーザーの draft が島にあるので毎打鍵で全体が再レンダーされる」と自認しているとおり、既知の構造である
  - 提案: 下書きの保持と `<textarea>` を子コンポーネント（例: `Composer`）へ切り出し、`useActionState` もそこへ移して、親からは楽観挿入のコールバック（`setPosted` / `addPending`）だけを渡す。所有権の規則（membership 変更は島が持つ）はそのまま守られ、打鍵時の再レンダーがコンポーザー内に閉じる

### 検証したが問題なしと判断した点

- **IME 変換中の Enter を送信に取らない** — 送信条件が `event.key === "Enter" && (event.metaKey || event.ctrlKey)` に限定されており、IME の確定 Enter は修飾キーを伴わないので送信経路に入らない。`preventDefault` も chord のときだけ
- **`dangerouslySetInnerHTML` は不使用** — `memoText.tsx` は React ノードのみを返す。リンクは `https?://` のみ（`javascript:` / `data:` はテストで text に落ちることを確認済み）、`rel="noreferrer noopener"` 付き
- **フェンス内はリンク化も太字化もされない／未閉フェンスは本文末まで／空フェンスは落ちる** — `splitFences` が先に区切るので構造的に成立しており、3件ともテストがある。フェンスの分割で本文が失われる経路も見当たらない
- **`loadError` の `{direction, message}` 化** — newer の失敗は `olderFailed` を立てないのでセンチネルは武装したまま、older の失敗だけが武装解除する。成功時のクリアも方向一致のときだけ。リトライは `loadError.direction` を読んで同じ側を読み直す
- **`scrolledTo` の seed 参照比較** — 別ビューへ移って戻る経路では島が再マウントされて `ref` が初期化されるか、`router.invalidate()` 済みでローダーが再実行され seed が別オブジェクトになるかのどちらかで、いずれもアンカーへ再着地する。加えて `router.tsx` の `scrollRestoration: true` が戻る操作のスクロール位置を復元する
- **`mergeTimelineItems` の交差判定** — 交差ゼロで seed のみに落とすのは、head 投稿で1ページぶん以上が押し出されたときだけ到達する。`rebaseList` のカーソル選択もその分岐と整合している（ただしテストは無い → W-004）
- **`selectTimelineBody` の統合** — `memo` モードの 0 件は必ず fallback 後なので `empty`、`date` は絞り込みが無ければ `empty`。9通りの組み合わせがテーブル駆動テストで押さえられている
- **`DAY_LABEL` の年** — `format.test.ts` が `2026年7月22日` を実測で固定
- **`jumpTo` の不正日付ガード・`max` 属性** — `endOfDay` が `null` を返す入力では遷移しない。フィールドとビューの食い違いは progress.md 5 に限界として記録済み
- **投稿エラーの位置とフォーカス移動** — `FormMessage`（`role="alert"` ＋ `tabIndex={-1}`）へ `formState` 変化で `focus()` する形は `LoginForm` と同一
- **3層目の存在** — `useActionState`（投稿）/ `useOptimistic`（楽観行）/ `useTransition`（ビュー変更）が揃っている。投稿は `router.invalidate()` で reconcile する
- **ローディングの2種類** — ルートは `renderServerComponent(...)` を await せず転送し、`pendingComponent: () => null` でフラグメントのスケルトンを唯一のフォールバックにしている
- **transport 境界** — URL は `validateSearch: timelineSearchSchema.parse`、クライアント投稿は `inputValidator(validateInput(...))`。`serverData` には URL 由来の値が `toTimelineView` で畳まれた後の内部値だけが渡る
- **P-04 の機能7項目・状態6項目** — 本スライスの持ち分はすべて画面で分岐している（操作メニュー・出典導線は ADR-008、編集は #3）

### カバレッジ

- 確認: `apps/web/app/components/timeline/TimelineBoard/index.tsx`, `apps/web/app/components/timeline/TimelineBoard/action.ts`, `apps/web/app/components/timeline/TimelineFeed/index.tsx`, `apps/web/app/components/timeline/MemoEntry/index.tsx`, `apps/web/app/components/timeline/TimelineSkeleton/index.tsx`, `apps/web/app/components/timeline/format.ts`, `apps/web/app/components/timeline/memoText.tsx`, `apps/web/app/components/timeline/schema.ts`, `apps/web/app/components/timeline/types.ts`, `apps/web/app/components/timeline/__tests__/format.test.ts`, `apps/web/app/components/timeline/__tests__/listShape.test.ts`, `apps/web/app/components/timeline/__tests__/memoText.test.ts`, `apps/web/app/components/timeline/__tests__/schema.test.ts`, `apps/web/app/routes/_app/index.tsx`, `apps/web/app/presentation/errorDisplay.ts`, `apps/web/app/presentation/__tests__/errorDisplay.test.ts`, `apps/web/app/presentation/__tests__/currentUser.test.ts`, `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts`, `apps/web/app/presentation/__tests__/session.test.ts`, `docs/frontend_implementation_example.md`
- 参照（差分外・判断のため）: `apps/web/app/components/auth/LoginForm/index.tsx`, `apps/web/app/components/ui/FormMessage/index.tsx`, `apps/web/app/components/ui/Deferred/index.tsx`, `apps/web/app/router.tsx`, `apps/web/app/styles/tokens.css`, `apps/web/app/styles/theme.css`, `spec/pages/index.md`, `spec/design/pages/timeline.html`, `.thread/2/adr.md`, `.thread/2/progress.md`, `.thread/2/testing.md`
- スキップ: `packages/core/**` — domain / application / adapters 層で、Frontend 観点の担当外（他観点のレビューが持つ）
- スキップ: `.thread/2/**` — 計画成果物とレビュー成果物で、担当外（判断の根拠として読むのみ）

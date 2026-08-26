# レビュー R7 — Frontend

## Frontend

### Blockers

なし

### Warnings

なし

### R6 修正の検証結果

#### 1. `epoch` が進む条件 — 正しい

`ListState.epoch` を進める点は `rebaseList`（`apps/web/app/components/timeline/listState.ts:79-104`）の 1 箇所だけで、判定は次の 3 つの和になっている。

- `current.key !== key`（ビュー変更）
- `seed.items.length === 0`（空の seed）
- 同一キーで `held === false`、すなわち `mergeTimelineItems` が保持分を 1 件も運ばなかった場合（`listState.ts:87-89`）

**進めるべきなのに進んでいない経路は無い。** `held` は「保持していた項目を捨てたか」の判別式そのものになっている。`mergeTimelineItems`（`format.ts:216-230`）が `current.items` を落とすのは `kept.length === previous.length`（交わらないので seed だけを返す）のときに限られ、そこでのみ `held` が `false` になる。部分的な脱落は起こり得ない — 交わりが 1 件でもあれば `[...seedItems, ...kept]` は `previous` を全件含むので `held` は必ず `true` になる。`current.items` が空のときの `every` は真だが、そのとき捨てるものが無く、空ページの `nextCursor` は `null`（`stores/memoRepository.ts:512,527`）なので飛行中の読み出しも存在しない。

**進めるべきでないのに進んでいる経路も無い。** 投稿後の `router.invalidate()` はキーを変えず、seed が先頭 1 ページを返す限り交わりは必ずあるので `epoch` は据え置かれ、飛行中のページは採用される（`listState.test.ts:303-323` が固定）。ビュー変更・空 seed・交わらない再ベースはいずれも保持分を実際に捨てているので、進めるのが正しい。

`epoch` は `seedList` の 0 から `current.epoch + 1` でしか動かず、単調増加であることが型ではなく実装 1 箇所で閉じている（値へ戻る経路が無いので ABA は構造的に起きない）。`listState.test.ts:242-272` が A→B→A の着地を、`:278-298` が同一キーの交わらない再ベースを固定している。

#### 2. 「新しい seed が保持分の真の上位集合のときは `epoch` を進めない」判断 — 成り立つ（穴は空かない）

コードを追って確認した。この経路で採用される飛行中ページが**リストに穴を作ることはない**。

- `epoch` 据え置き（`held === true`）＝ `current.items` が全件 `items` に残っている。`appendPage` の `known` はその `items` から作られるので、飛行中ページのうち既知の範囲は必ず落ちる（`listState.ts:134-135`）。
- 飛行中ページは「発行時の `olderCursor` の直後から古い側へ連続」で、リストは（マージ後も）先頭から末尾まで連続なので、ページと既知範囲の交わりは**ページの接頭辞**にしかならない。つまり `fresh` は必ずページの接尾辞で、リスト末尾と連続する。中抜けは作れない。
- `olderCursor` が 1 ページ分「新しい側へ戻る」のは `idAt(items, last) === idAt(seed.items, last)`（seed がリスト末尾まで届いた）ケースに限られ、そのとき次の読み出しは既知範囲を再読して `fresh` が空になるだけで、`nextCursor` は必ず古い側へ進む（末尾要素から導出されるため）。終端では `nextCursor === null` になるので無限ループにもならない。**余分な往復が 1〜数回増えるだけで、欠落もセンチネルの固着も起きない。**
- 逆側（`newerCursor`）で同じ競合が起きる経路は実質存在しない。同一キーの再ベースは head での `router.invalidate()` だけで、head の `newerCursor` は常に `null`（`TimelineFeed/index.tsx` の head 分岐）。投稿がフィルタ／ジャンプ中に起きた場合は先に `navigate({to:"/"})` が入ってキーが変わる（`TimelineBoard/index.tsx:274`）。

**「正当な応答を捨てない」という側も確認した。** 投稿直後の再ベースで `epoch` を進めない判断が無ければ、10 ページ読んだ状態での投稿ごとに飛行中の追加読み込みが落ち、センチネルが再発火するまでリストが止まる。安全側に倒したという主張はそのとおりで、代償は上記の余分な往復だけである。

#### 3. `loadMore` の依存配列 — 正しい（取りこぼし無し）

`useCallback` の依存は `[epoch, keyword, loadTimeline, loading, newerCursor, olderCursor, pageSize]`（`TimelineBoard/index.tsx:370`）。本体が読む外部値は `olderCursor` / `newerCursor` / `loading` / `epoch` / `keyword` / `pageSize` / `loadTimeline` の 7 つで全て入っている（`setList` / `setLoading` / `setLoadError` は安定、`direction` は引数）。

`viewKey` を落としたことによる取りこぼしも無い。**キーが変われば `rebaseList` は必ず `epoch` を進める**ので、`epoch` は `viewKey` の変化を完全に含む（逆は含まないが、それが R6 の狙い）。`keyword` はリクエストに載るため独立に依存へ残っており、`date` は継続読み出しがカーソル駆動なので `loadMore` は参照しない。再ベースはレンダー中に走る（`:230-235`）ので、センチネルの effect（`:385-398`）が張り直されるときには新しい `epoch` が確定している。

`setLoading(null)` が `finally` のままである点も問題無い。入口の `loading !== null`（`:343`）で二重発火が止まり、`finally` が必ず戻すので `loading` が埋まったままになる経路は無い。IntersectionObserver は `loadMore` の同一性が変わるたびに張り直され、`loading` が `null` へ戻った時点で自動再開する。理屈上残るのは「同一レンダーのクロージャから 2 本発火」だが、両者は同じカーソルを使うので同じページが返り、`appendPage` の id 重複排除が吸収する（欠落にならない）。

### P-04 の機能・状態の成立確認

機能（`spec/pages/index.md#P-04` の 9 項目。うち 2 項目は他スライスの持ち分で本スライスの母集団は 7）:

| # | 項目 | 判定 |
|---|---|---|
| 1 | メモ投稿欄（常設）・空文字は投稿不可 | 成立 |
| 2 | 新しい順・日付見出しグルーピング・Markdown軽装飾 | 成立 |
| 3 | 無限スクロールで過去分を読み込み | 成立 |
| 4 | キーワード絞り込み・解除 | 成立 |
| 5 | 日付指定ジャンプ（該当日なしは前後最近接） | 成立 |
| 6 | 各メモの操作メニュー（編集・履歴・削除） | 母集団外（Issue #3 / #7、plan.md「含まれないもの」） |
| 7 | メモ編集 | 母集団外（Issue #3、同上） |
| 8 | 出典導線 | 成立（本スライスの範囲は `sourceDocuments: []`。0 件で導線が出ないことは仕様どおり。実体は Issue #5） |
| 9 | 指定メモ位置の表示（スクロール＋ハイライト） | 成立 |

**機能 7/7 成立**（母集団は 6・7 を除く 7 項目）。

状態:

| # | 項目 | 判定 |
|---|---|---|
| 1 | 読み込み中: スケルトン | 成立 |
| 2 | 空: 最初のメモを促す案内 | 成立 |
| 3 | 絞り込み結果0件: 「見つからなかった」＋解除導線 | 成立 |
| 4 | 投稿失敗: 入力保持＋エラー＋リトライ | 成立 |
| 5 | 追加読み込み中: 末尾にローディング | 成立 |
| 6 | 指定メモ不在: 通知＋通常タイムラインへフォールバック | 成立 |

**状態 6/6 成立。**

### 受け入れ基準（Frontend が関わる範囲）

- **AC-2** 成立。`atHead` のときのみ楽観行を先頭へ挿し、失敗時は `setDraft(body)` で入力を戻し `posted` から取り消す（`TimelineBoard/index.tsx:258-287`）。空文字は送信ボタンの `disabled` と本体の `trim()` ガードの二重で止まる。
- **AC-3** 成立。`groupByDay` は同一日がページ境界をまたいでも見出しを分けない（`listShape.test.ts:31`）。
- **AC-4** 成立。`jumpTo` は `endOfDay(value) === null` を弾くので `<input type="date">` の中間状態・存在しない日で URL が壊れない。`最新へ戻る` が date/memo モードで出る。
- **AC-5** 成立。`targetState` の 3 値がそれぞれ「ハイライト＋スクロール」「通知＋head フォールバック」「通知＋head フォールバック」に分岐する（`TimelineFeed/index.tsx` の `fallbackToHead` と `format.ts:267-278`）。
- **AC-7** `pnpm test:unit` を実行して 46 files / 1145 tests 全通過を確認。

### その他の確認（指摘に至らなかったもの）

- **3層目**: `useActionState`（投稿）・`useOptimistic`（`base` への先頭挿入）・`useTransition`（絞り込み／ジャンプ）がすべて存在。membership 変更はクライアント島 `TimelineBoard` が所有し、投稿は `router.invalidate()` で reconcile される。
- **ローディングの2種類**: フラグメントの `<Suspense fallback={<TimelineSkeleton/>}>` ＋ `pendingComponent: () => null`。`staleTime` は prod で `Infinity`、DEV で `0` という CLAUDE.md どおりのトレードで、その理由が JSDoc に書かれている。
- **transport 境界**: URL は `validateSearch: timelineSearchSchema.parse`、クライアント投稿は `postMemoSchema` / `loadTimelineSchema` を `inputValidator` で通す。`serverData` は `TimelineFeed` 内でセッション由来の `userId` と検証済み search からのみ呼ばれる。`KEYWORD_MAX_LENGTH` が `.catch(undefined)` の「静かに全件へ戻る」経路を入力側で塞いでいることが JSDoc に明記され、両者が同じ定数を共有している。
- **XSS**: `memoText.tsx` に `dangerouslySetInnerHTML` は無く、`href` は `https?://` のみ（`INLINE` 正規表現）。`rel="noreferrer noopener"` 付き。
- **effect のクリーンアップ**: `ResizeObserver`・`IntersectionObserver` とも `disconnect()` を返す。
- **状態のモデル化**: 非 null アサーション・`as any`・`TODO` / `FIXME` は timeline 配下と `routes/_app/index.tsx` に 0 件（grep 済み）。`TimelineView` は直和、`ListState` の 6 値は 1 つの状態、`LoadError` は `epoch` + `direction` + `message` を必ず同時に持つ。
- **残す必要のない記述**: レビュー経緯・弁明・修正履歴の類はコード内に無い。コメントはいずれも WHY か library-level JSDoc。
- **微小なエッジ（指摘に至らず）**: 「新しい側」の読み込み失敗中に「古い側」の読み込みが飛行していると、リトライ押下で `loadError` だけがクリアされ `loadMore` は `loading !== null` で即 return する。ただし直後に「新しいメモを読み込む」ボタンが同じ位置へ戻るので導線は失われず、退行シナリオにならない。

### カバレッジ

- 確認: `apps/web/app/components/timeline/listState.ts`, `apps/web/app/components/timeline/format.ts`, `apps/web/app/components/timeline/schema.ts`, `apps/web/app/components/timeline/types.ts`, `apps/web/app/components/timeline/memoText.tsx`, `apps/web/app/components/timeline/TimelineBoard/index.tsx`, `apps/web/app/components/timeline/TimelineBoard/action.ts`, `apps/web/app/components/timeline/TimelineFeed/index.tsx`, `apps/web/app/components/timeline/TimelineSkeleton/index.tsx`, `apps/web/app/components/timeline/MemoEntry/index.tsx`, `apps/web/app/components/timeline/__tests__/listState.test.ts`, `apps/web/app/components/timeline/__tests__/listShape.test.ts`, `apps/web/app/components/timeline/__tests__/format.test.ts`, `apps/web/app/components/timeline/__tests__/memoText.test.ts`, `apps/web/app/components/timeline/__tests__/schema.test.ts`, `apps/web/app/routes/_app/index.tsx`, `apps/web/app/presentation/errorDisplay.ts`, `apps/web/app/presentation/__tests__/errorDisplay.test.ts`, `docs/frontend_implementation_example.md`
- 判断材料として差分外を参照: `packages/core/src/application/memo/getTimeline.ts`, `packages/core/src/adapters/cloudflare/stores/memoRepository.ts`（`nextCursor` の導出）, `spec/pages/index.md#P-04`, `.thread/2/plan.md`, `.thread/2/review/triage-keys.md`
- スキップ: `.thread/2/**`（`adr.md` / `plan.md` / `progress.md` / `steps.md` / `testing.md` / `review/**`） — 計画・レビュー成果物であり指示により担当外
- スキップ: `apps/web/app/presentation/__tests__/{currentUser,errorResponseMiddleware,session}.test.ts` — `memoGateway` 追加に伴うコンテナ更新のみで画面の振る舞いに触れない
- スキップ: `packages/core/**`（domain / application / adapters とその `__tests__`） — Domain / Use Case / Infrastructure 観点の担当
- スキップ: `docs/runtime_cloudflare.md` — DO のローカル状態と運用の記述で Frontend 観点に関わらない

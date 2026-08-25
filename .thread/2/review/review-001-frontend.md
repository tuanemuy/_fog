# レビュー 001 — Frontend

対象 PR: #88 / ベース: main / 契約: `.thread/2/plan.md`

3層（server component → `"use client"` 島 → React 19 プリミティブ）・リスト所有・per-fragment streaming・`validateSearch` による transport 境界・XSS 非導入は、いずれも規約どおりに実装されている。ADR-007 / ADR-008 で決着済みの2点（常設バー化・操作メニュー/出典導線の非描画）は指摘対象から外した。以下は残る問題。

## Frontend

### Blockers

- **[B-001]** 読み込み失敗後に IntersectionObserver が再武装し、同じ失敗する読み込みを無限に繰り返す
  - 場所: `apps/web/app/components/timeline/TimelineBoard/index.tsx:202-245`
  - 理由: `loadMore` の `catch` は `setLoadError(...)` するだけで `olderCursor` を進めず、`finally` で `loading` を `null` に戻す。`loading` は `loadMore` の `useCallback` 依存に入っており、`loadMore` はセンチネルの `useEffect` の依存に入っている。したがって失敗のたびに effect が再実行され、`observer.observe(node)` が現在の交差状態でコールバックを初回発火させる。センチネルは「末尾まで読んだから読み込みが走った」ときに必ず可視域（`rootMargin: 300px`）にあるので、`isIntersecting === true` → `loadMore("older")` → 失敗 → 再武装、が閉じたループになる。DO への GET が可視域にいる限り無停止で飛び続け、エラー表示の下に置かれた「もう一度読み込む」という手動リトライ導線とも矛盾する（手動で押す隙がない）。ネットワーク断・セッション切れ（`requireUserId` の redirect は `useServerFn` が拾うので別）・`SystemError` のいずれでも成立する。
  - 提案: effect のガードに失敗状態を含める（`if (node === null || olderCursor === null || loadError !== null) return;`）。「もう一度読み込む」ボタン側で `setLoadError(null)` してから `loadMore("older")` を呼び、自動読み込みの再開点を明示的に人間の操作に限る。連続失敗にバックオフを持たせるならそれも所有はこの島側。

### Warnings

- **[W-001]** `requireUserId()` が `guardStreamedRender` の外にあり、認証読み出しの失敗が redaction とログを迂回する
  - 場所: `apps/web/app/components/timeline/TimelineFeed/index.tsx:72-76`
  - 理由: 既存の踏襲先 `apps/web/app/components/settings/CurrentUserPanel/index.tsx:68-70` は `guardStreamedRender(async () => loadCurrentUser(await requireUserId()))` と、`requireUserId()` を**中に**入れている。`errorResponseMiddleware.ts` の JSDoc は「streaming する leaf は自分の読み込みをこれで包む」ことを redaction 唯一点（`redactForClient`）とログ分岐の成立条件として書いている。`requireUserId` → `getCurrentUserId` → `readAccountState` は `NotInitialized` 以外の `SystemError` を素通しするので、その経路の失敗だけが `code` と生の `message` を redaction されないまま RSC ストリームへ出て、`logger.error` にも載らない。`redirect` / `notFound` は `guardStreamedRender` が再 throw するので、中に入れて失うものはない。
  - 提案: `CurrentUserPanel` と同じ形にする。`const seed = await guardStreamedRender(async () => { const userId = await requireUserId(); ... })`。

- **[W-002]** 投稿欄の `draft` をリスト所有者が持っているため、1打鍵ごとに読み込み済みメモ全件が再レンダー＋本文再パースされる
  - 場所: `apps/web/app/components/timeline/TimelineBoard/index.tsx:147`, `456-463`, `505-514`
  - 理由: `draft` は `TimelineBoard` の `useState` で、入力は controlled。`groups` は `useMemo` されているが、`MemoEntry` は `memo` 化されていないので `groups.map(...)` が毎レンダー新しい要素を作り、各 `MemoEntry` → `MemoBodyText` → `parseMemoBody` が走る。`parseMemoBody` は本文を `split` して正規表現を全文に流す処理で、無限スクロールで数百件積んだ状態では打鍵ごとにその全件分が実行される。フォームがリストの外に生きること自体は規約どおりだが、その状態までリスト所有者に置く必要はない。
  - 提案: (a) `MemoEntry` を `memo()` で包む（`item` は `seed`/`loaded` 由来で参照が安定、`highlighted` / `pending` はプリミティブなので効く）、(b) `MemoBodyText` 内で `useMemo(() => parseMemoBody(body), [body])`、または `parseMemoBody` の結果を `MemoEntry` の外で1度だけ作る、(c) さらに投稿欄を `"use client"` の子コンポーネントへ切り出し、`draft` をそこに閉じて `addPending` / `postMemo` の起動だけを props で受ける。(c) まで行けば打鍵は完全にリストから切り離される。

- **[W-003]** `renderTimeline` の `inputValidator` が `validateInput(...)` を経由しておらず、不正ペイロードが `validation`(422) ではなく `unknown`(500) になる
  - 場所: `apps/web/app/routes/_app/index.tsx:15`
  - 理由: リポジトリ内の他の全ての server function は `.inputValidator(validateInput(schema))`（`LoginForm/action.ts:9`, `SignupForm/action.ts:9`, `TimelineBoard/action.ts:21,45`）で、`InputValidationError` → `AppServerError` に畳んでから境界へ渡している。ここだけ生の `timelineSearchSchema.parse` なので、各フィールドの `.catch(undefined)` を通り抜ける入力（オブジェクトでない body、たとえば `null` や配列）が ZodError のまま middleware に到達し、`extractSerializedError` が `unknown` に落として 500 を返し、`logServerError` のノイズにもなる。server function は `/_serverFn/...` として外部から直接叩けるので到達可能。
  - 提案: `.inputValidator(validateInput(timelineSearchSchema))` に揃える。`validateSearch` 側（28行目）はルーターの契約上 `parse` のままでよい。

- **[W-004]** URL の3状態が独立した optional として型付けられており、サーバ側の排他規則がクライアント島に伝わっていない
  - 場所: `apps/web/app/components/timeline/schema.ts:29-37`, `apps/web/app/components/timeline/TimelineFeed/index.tsx:71-114`, `TimelineBoard/index.tsx:141`
  - 理由: `TimelineFeed` は `memoId > date > head` の排他で読みを選び、ADR-007 は「`memoId` 指定時は `keyword` を無視する」と決めている。にもかかわらず `TimelineBoard` には `keyword` と `date` が独立に渡り、島はそれを無条件に信じる。`/?memoId=X&keyword=Y` では、seed は**絞り込みなし**の X 周辺なのに、島は `filtering === true` として「絞り込みを解除」導線を出し、`loadMore` は `keyword` 付きで続きを取りに行く（`TimelineBoard/index.tsx:209`）。つまり無絞り込みの seed の下に絞り込み済みのページが連結される。今は手打ち URL でしか作れない組み合わせだが、`?memoId=` は他画面からのリンクで入る前提の入口であり、「不正な組み合わせを型で排除する」という原則からは表現できてしまうこと自体が問題。
  - 提案: 境界（`timelineSearchSchema` の `.transform`）で直和型に畳む。`type TimelineView = { mode: "head"; keyword: string | null } | { mode: "date"; date: string; keyword: string | null } | { mode: "memo"; memoId: string }`。`TimelineFeed` は `switch (view.mode)` で読みを選び、`TimelineBoard` はこの1値だけを受け取る。そうすれば「`memo` モードには `keyword` が無い」ことがコンパイル時に決まり、`loadMore` も `filtering` も seed と食い違えなくなる。

- **[W-005]** 日付ジャンプが `keyword` を落とすため、絞り込み中のジャンプで絞り込みが黙って解除される
  - 場所: `apps/web/app/components/timeline/TimelineBoard/index.tsx:281-286`
  - 理由: `jumpTo` は `search: { date: value }` で検索パラメータを丸ごと置き換えるので `keyword` が消える。一方 `JumpToDateInput.keyword` には「Carried so a jump made while filtering stays inside the filter」と書かれ、`TimelineFeed:88` も `loadAroundDate(userId, jumpTo, keyword)` と渡すようになっている。UI がその引数を非 null にする経路を持たないので、application 層に書かれた意図が実行されず（=呼び出し元のない機能になっており）、利用者側からは「絞り込んだ状態で日付を選んだら絞り込みが外れた」という無言の状態遷移に見える。
  - 提案: `jumpTo` を `search: { ...(keyword === null ? {} : { keyword }), ...(value.length === 0 ? {} : { date: value }) }` にして絞り込みを保つ。W-004 の直和型を入れるなら `mode: "date"` が `keyword` を持つ形に自然に収まる。

- **[W-006]** 日付入力が `onChange` ごとに遷移するため、入力途中の空値で先頭へ戻される／`key` による再マウントで焦点が飛ぶ
  - 場所: `apps/web/app/components/timeline/TimelineBoard/index.tsx:362-369`
  - 理由: `<input type="date">` は全セグメントが埋まるまで `value` が `""` で、ブラウザによっては編集途中でも `input` イベント（React の `onChange`）が飛ぶ。`jumpTo("")` は `search: {}` への遷移＝「最新へ戻る」と同じ操作なので、日付を打ち替えている最中に現在のジャンプ位置が解除され、ローダーが再実行される。加えて `key={date ?? ""}` により遷移確定後に入力自体が再マウントされ、続けて日付を触ろうとした利用者の焦点が失われる。
  - 提案: 空値では遷移しない（`if (value.length === 0) return;` とし、解除は「最新へ戻る」ボタンに一本化する）。もしくは `onBlur` / 確定ボタンで遷移させる。再マウントは `key` をやめて controlled にするか、`defaultValue` のままにするなら `key` を「解除された時だけ変わる値」に限る。

- **[W-007]** 楽観的 prepend が無条件で、絞り込み中・日付ジャンプ中に投稿すると属さないリストの先頭に出てから消える
  - 場所: `apps/web/app/components/timeline/TimelineBoard/index.tsx:184-200`, `173-179`
  - 理由: 投稿欄は常設で、`filtering` / `positioned` のいずれでも押せる。`addPending` はビューの種類を見ずに先頭へ挿す。キーワードに一致しない本文を絞り込み中に投稿すると、一致しないメモが絞り込み結果の先頭に現れ、`router.invalidate()` 後に黙って消える。過去日へジャンプ中に投稿すれば、その日付グループの上に今日のメモが挟まってから消える。AC-2 の「タイムライン最新位置へ表示され」も、この2状態では満たされない。
  - 提案: 投稿の成功後に `navigate({ to: "/", search: {} })` して最新位置へ戻す（＝「投稿は常に最新位置の操作である」と決める）。あるいは `filtering || positioned` のときは楽観挿入をやめ、代わりに「投稿しました（最新へ移動）」の導線を出す。どちらでも、消える表示だけは残さない。

- **[W-008]** seed の同一性が変わるたびに読み込み済みページを捨てるため、深くスクロールしてから投稿するとリストが1ページ目まで縮む
  - 場所: `apps/web/app/components/timeline/TimelineBoard/index.tsx:159-167`
  - 理由: 再ベース条件が `snapshot !== seed` の一点なので、「URL が変わって別のリストになった」場合と「同じリストを `router.invalidate()` で読み直した」場合が区別されない。後者では先頭に1件増えるだけで、既に読んだ古いページとの連続性は保たれている。それでも `setLoaded(NO_PAGES)` が走るので、10ページ読み進めた利用者が1件投稿すると表示が50件まで縮み、スクロール位置が崩れる。コメントに書かれた「開始点を失ったページを積み直さないため」という理由は前者にしか当てはまらない。
  - 提案: 再ベースの判定を「このビューが何であるか」で行う。W-004 の直和型（`keyword` / `date` / `memoId` の組）をキーにして、キーが変わったときだけ `loaded` を捨て、同一キーの seed 差し替えでは `older`/`newer` を保つ。カーソルは `seed` 由来のものだけ更新すればよい。

- **[W-009]** 絞り込み・日付ジャンプの遷移中に読み込みのフィードバックが一切出ない
  - 場所: `apps/web/app/routes/_app/index.tsx:42`, `apps/web/app/components/timeline/TimelineBoard/index.tsx:291-337`
  - 理由: ルートは `pendingComponent: () => null` でルートレベル pending を明示的に捨てている（streaming との二重表示を避ける判断自体は妥当）。一方で `<Suspense>` 境界は既にマウント済みで、ルーターの遷移は transition の中で走るため、新しい `Feed` promise がサスペンドしても既存の内容が保持され `TimelineSkeleton` は出ない。結果として、キーワードを確定してから新しいリストが届くまで画面が完全に無反応になる。初回ロードのスケルトンと追加読み込みのスピナーは用意されているのに、この遷移だけ抜けている。
  - 提案: `useRouterState({ select: (s) => s.isLoading })`（または `navigate` を `useTransition` で包んで `isPending`）を島で読み、絞り込みバーに `aria-busy` とスピナー、リストに淡い `opacity` を当てる。既存の「読み込み中…」表記（新しいメモ読み込みボタン）と同じ語彙で揃えられる。

- **[W-010]** リスト描画のロジックと画面の状態分岐に、振る舞いを検証するテストが1件もない
  - 場所: `apps/web/app/components/timeline/TimelineBoard/index.tsx:77-94`, `apps/web/app/components/timeline/__tests__/`
  - 理由: テストがあるのは `format.ts` と `memoText.tsx` の純関数だけ。`groupByDay` は JSDoc で「ページ境界が1日の途中に落ちても1日が2つの見出しに割れてはならない」という保証を明言しているが、`TimelineBoard`（`"use client"`）の中の非公開関数なので呼べず、その保証を破っても赤くなるものがない。CLAUDE.md の「`docs/` や JSDoc に書いた保証はテストか型で守るか、限界を併記する」に照らして守られていない。加えて P-04 の状態6項目のうち、空状態・絞り込み0件・`targetState` の3値分岐・追加読み込み中は、すべて `TimelineBoard` の JSX 内の三項演算子でしか表現されておらず、いずれも検証されていない（手動テストのみ）。
  - 提案: `groupByDay` を `format.ts` か `timeline/grouping.ts` へ純関数として切り出し、(1) 同一日をまたぐ2ページ分の連結が1見出しになる、(2) 日付が変わる境界で見出しが割れる、(3) 楽観挿入された未確定メモが先頭グループに入る、をユニットで押さえる。状態分岐は `seed` を差し替えるだけで決まるので、`notice` と空状態の文言選択も同様に純関数（`seed → { kind: "empty" | "filteredEmpty" | "list", notice }`）へ落とせば、島を描画せずに検証できる。

- **[W-011]** メモのビジネスエラーが日本語化されておらず、本文超過が英語のまま利用者に出る
  - 場所: `apps/web/app/presentation/errorDisplay.ts:25-34`, `apps/web/app/components/timeline/schema.ts:13`, `TimelineBoard/index.tsx:512`
  - 理由: `renderBusinessMessage` は identity の2コードしか訳を持たず、既定は `error.message` を素通しする。`MemoBody.create` は 10,000 コードポイント超で `Memo body exceeds maximum length (10000)`（`packages/core/src/domain/memo/valueObject.ts:47-52`）を投げる。投稿欄の `maxLength` は transport 上限の 20,000 なので、10,001〜20,000 の本文は入力でき・transport を通り・ドメインで倒れる。全面日本語の画面に英語の内部文言が出る唯一の到達経路になっている。
  - 提案: `renderBusinessMessage` に `MemoErrorCode.BodyTooLong` / `EmptyBody` の訳を足す。あわせて、10,000 という業務上限を利用者が超える前に知れるよう、投稿欄に残量表示か 10,000 到達時の注意表示を置く（`maxLength` を 10,000 に下げるのは、transport 上限とドメイン上限を再び二重化することになるので避ける）。

- **[W-012]** 投稿欄のアイコン配置がレビュー済みモックから乖離しており、ADR に記録がない
  - 場所: `apps/web/app/components/timeline/TimelineBoard/index.tsx:501-535` / `spec/design/pages/timeline.html:1283-1317`
  - 理由: モックの `.composer` は左に「メモを追加」、右に「音声で入力」の2ボタンを持つ。実装は追加ボタン（同じ ＋ アイコン）を右へ移して submit に転用し、音声入力を落としている。音声入力を落とす判断自体は `spec/pages/index.md#P-04` の機能一覧に無いので妥当だが、ADR-007（常設バー化）・ADR-008（操作メニュー・出典導線）のどちらもこの乖離を覆っていない。決着済みの2点以外の乖離は、記録が無ければ後から「モック通りに直す」修正が入りうる。
  - 提案: `.thread/2/adr.md` に1件足すか、`MemoEntry` の JSDoc と同じ要領で `TimelineBoard` の投稿欄付近に「送信ボタンは右・音声入力は範囲外」と理由付きで残す。UI そのものは変えなくてよい。

### 確認できた点（指摘ではない）

- XSS: `memoText.tsx` は `dangerouslySetInnerHTML` を使わず React ノードを組み立てるだけで、リンクは `https?:` に限定し `rel="noreferrer noopener"` を付けている。`javascript:` / `data:` がテキストのまま残ることはテストで押さえられている（`__tests__/memoText.test.ts`）。「Markdown 軽装飾は表示上の解釈」は `spec/domains/memo.md:20,22` および `spec/scenario/timeline.md:22` と一致し、`spec/testcases/memo/postMemo.md:11` の「保存時は解釈しない」とも矛盾しない。
- transport 境界: URL は `validateSearch: timelineSearchSchema.parse`、クライアント投稿は `validateInput(postMemoSchema)` / `validateInput(loadTimelineSchema)`。`serverData` には検証済みの型しか渡っていない。`userId` はペイロードではなくセッション由来（`TimelineBoard/action.ts:26,49`）。
- 3層とリスト所有: server component（`TimelineFeed`）→ `"use client"` 島（`TimelineBoard`）→ `useActionState` + `useOptimistic` が揃い、リスト membership を変える操作（投稿・追加読み込み・絞り込み・ジャンプ）はすべて島が所有している。投稿はフォームの `action` から dispatch され、成功時に `router.invalidate()` で reconcile している。
- streaming: ローダーは `renderServerComponent` を await せずに転送し、`staleTime` は `Infinity`（DEV は 0）、`pendingComponent: () => null`。`TimelineSkeleton` は絞り込みバー2本 + 日付見出し + エントリ列と実 DOM の骨格に合っている。
- `docs/frontend_implementation_example.md` の更新はコードと一致している（リスト所有の参照実装が timeline を指し、in-item だけが未実装として残る）。

### カバレッジ

- 確認:
  - `apps/web/app/components/timeline/TimelineBoard/index.tsx`
  - `apps/web/app/components/timeline/TimelineBoard/action.ts`
  - `apps/web/app/components/timeline/TimelineFeed/index.tsx`
  - `apps/web/app/components/timeline/MemoEntry/index.tsx`
  - `apps/web/app/components/timeline/TimelineSkeleton/index.tsx`
  - `apps/web/app/components/timeline/memoText.tsx`
  - `apps/web/app/components/timeline/format.ts`
  - `apps/web/app/components/timeline/schema.ts`
  - `apps/web/app/components/timeline/types.ts`
  - `apps/web/app/components/timeline/__tests__/format.test.ts`
  - `apps/web/app/components/timeline/__tests__/memoText.test.ts`
  - `apps/web/app/routes/_app/index.tsx`
  - `apps/web/app/presentation/__tests__/currentUser.test.ts`
  - `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts`
  - `apps/web/app/presentation/__tests__/session.test.ts`
  - `docs/frontend_implementation_example.md`
- スキップ:
  - `.thread/2/{adr,plan,progress,steps,testing}.md` — 計画成果物。担当外（他レビュアーの持ち分）。adr.md と plan.md は判定基準として読んだが、レビュー対象としては見ていない
  - `packages/core/src/**`（36 件: adapters/cloudflare/*, application/{di,execution,identity,memo}/*, domain/memo/*, application/__tests__/fakes*） — ドメイン / ユースケース / アダプター層。Frontend 観点の対象外。`application/memo/{view,getTimeline,jumpToDate,showMemoInTimeline}.ts` と `domain/memo/{valueObject,errorCode}.ts` は画面契約の確認のため参照のみ（W-005 / W-011 の根拠）

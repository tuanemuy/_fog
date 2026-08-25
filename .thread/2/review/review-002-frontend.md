# レビュー 002 — Frontend（ラウンド2 / ゼロベース）

対象: PR #88 / Issue #2 / ベース `origin/main`

## Frontend

### Blockers

- **[B-001]** 投稿欄が単一行 `<input type="text">` で、改行を含むメモを作成する手段が画面に存在しない
  - 場所: `apps/web/app/components/timeline/TimelineBoard/index.tsx:603-612`
  - 理由: `spec/scenario/timeline.md#S-TL-02` のエッジケース「箇条書きやコードブロックを含むメモは、Markdown軽装飾として読みやすく表示される」と `spec/manual-tests/timeline.md#TC-05` 手順1（`- 項目1` / `- 項目2` の2行＋バッククォート3つのコードブロックを**投稿欄に入力して投稿する**）は、投稿欄が複数行を受け付けることを前提にしている。`<input type="text">` は改行を入力できず、貼り付けた改行もブラウザが除去する。結果として、`memoText.tsx` が持つブロック解析（`body.split(/\n{2,}/)` による段落分割、`LIST_ITEM` による箇条書き、`whitespace-pre-wrap` による改行保存）は**UI からは一度も到達できない死んだ経路**になる。`spec/design/pages/timeline.html:1295` のモックも `<input type="text">` だが、同じモックが `:1195` で `<ul class="memo-list">` の2行箇条書きメモを描いており、モック自体が「複数行のメモが存在する」前提で組まれている。ADR-009 は「送信ボタンの左右」と「音声入力の不在」の2点だけを扱っており、複数行入力については何も決めていないので、既決の意図的乖離ではない。AC-3（S-TL-02 が end-to-end で動く）と AC-1（部分実装は不可）に届いていない
  - 提案: 投稿欄を `<textarea rows={1}>` + 入力に応じた自動リサイズにし、`Enter` を改行、`Cmd/Ctrl+Enter`（あるいは送信ボタン）を送信に割り当てる。`.composer` の丸みと高さはモックの `border-radius` を保ったまま伸びる形にできる。合わせて `.thread/2/testing.md` エッジケース1手順3「改行だけを入力して投稿しようとする」も実行可能になる。仮に単一行のまま出す判断を採るなら、`memoText.tsx` のブロック解析が到達不能である旨と、TC-05 / S-TL-02 エッジケースを満たせない旨を ADR として記録し、Issue で追跡すること（CLAUDE.md「A gap where the code has not caught up with a documented rule is closed, or tracked on the issue tracker」）

- **[B-002]** コードブロック（``` 囲み・インラインコード）が整形されず、記号が生テキストのまま出る
  - 場所: `apps/web/app/components/timeline/memoText.tsx:88`（`parseMemoBody`）
  - 理由: `parseMemoBody` が扱うのは段落・ダッシュ箇条書き・`**bold**`・リンクの4つだけで、フェンスドコードブロックもインラインコードも解釈しない。```` ``` ```` で囲んだ本文は「```」という文字ごと段落テキストとして描画される。`spec/manual-tests/timeline.md#TC-05` 手順2 の期待結果は「箇条書きはリストとして、**コードブロックは等幅・ブロック表示として整形されている（記号がそのまま生テキストで見えない）**」であり、`spec/inventory/frontend.md` の `PAGE-timeline-001` も「Markdown軽装飾整形」を挙げている。`.thread/2/testing.md` 確認項目3 の期待結果も同じ文言を持つ。モック `spec/design/pages/timeline.html` にコードブロックのスタイルが無いことは「デザイン側が描いていない」ことを示すだけで、spec 側の要求を消していない（ADR-007〜009 のいずれもこの箇所を覆っていない）
  - 提案: `parseMemoBody` に `kind: "code"` ブロックを足す。チャンク分割の前にフェンス（`^```` ```(.*)$ ````）で走査してコード領域を切り出し、その中身は `parseInline` を通さずそのまま `<pre><code className="…font-mono…">` へ渡す（`dangerouslySetInnerHTML` は今どおり使わない）。インラインの `` `code` `` も `INLINE` の交替に1本足せば済む。`__tests__/memoText.test.ts` に「フェンス内はリンク化・太字化されない」ケースを追加すると、インライン解析の漏れ込みを型でなくテストで押さえられる

### Warnings

- **[W-001]** 着地スクロールの `scrolledTo` 参照がビュー変更で初期化されず、同じアンカーへ再訪すると二度とスクロールしない
  - 場所: `apps/web/app/components/timeline/TimelineBoard/index.tsx:373-380`
  - 理由: `scrolledTo` は `useRef` で島の寿命いっぱい持続するが、リセットされるのは「別の `elementId` へスクロールしたとき」だけである。`/?memoId=X` で着地 → 投稿して `/` へ戻る（ADR-012 の遷移）→ ブラウザの戻るで `/?memoId=X` へ復帰、という経路では `anchor.elementId` が再び `memo-X` になり `scrolledTo.current` と一致するため、`element.scrollIntoView` が呼ばれない。ハイライトだけ付いて対象メモは画面外、という状態になる（AC-5 の「該当メモへスクロール＋ハイライト」が半分だけ成立する）。日付ジャンプでも「D へジャンプ → 解除 → 戻るで D へ復帰」で同じことが起きる
  - 提案: `list.key !== viewKey` の再ベース時に `scrolledTo.current = null` を落とすか、`scrolledTo` を「どの seed に対して既にスクロールしたか」（`useRef<TimelineSeed | null>` の同一性比較）に変える。後者なら「同じ seed には一度だけ」という本来の意図がそのまま型に出る

- **[W-002]** 「新しいメモを読み込む」が失敗したとき、リトライボタンは古い側を読みに行く
  - 場所: `apps/web/app/components/timeline/TimelineBoard/index.tsx:311-329`（`loadMore`）/ `:356-359`（`retryLoad`）
  - 理由: `loadError` は older / newer 双方で共有される単一の `string | null` だが、`retryLoad` は無条件に `loadMore("older")` を呼ぶ。日付ジャンプ後に「新しいメモを読み込む」を押して失敗すると、出るのは「もう一度読み込む」ボタンで、押すと**古い側**が読まれる。ユーザーが求めた方向は復旧されないまま、エラー表示だけが消える。加えて newer の失敗が older 用センチネルまで武装解除する（`:343` の `loadError !== null`）ので、片方の失敗がもう片方の無限スクロールを止める
  - 提案: `loadError` を `{ direction: "older" | "newer"; message: string } | null` にして、リトライは失敗した方向を再実行する。センチネルの武装解除条件も `loadError?.direction === "older"` に絞る。この形なら「どちらが失敗したか」が状態に載り、ボタンのラベル（「もう一度読み込む」/「新しいメモをもう一度読み込む」）も状態から決まる

- **[W-003]** 投稿失敗のエラーがリスト上部に描画される一方、投稿欄はビューポート下端に `fixed` されているため、スクロール中に投稿して失敗するとエラーが画面外にある
  - 場所: `apps/web/app/components/timeline/TimelineBoard/index.tsx:506-510`（`formState.error` の描画）/ `:597-638`（fixed コンポーザー）
  - 理由: `spec/pages/index.md#P-04` の状態「投稿失敗: 入力内容を保持したままエラー＋リトライ」に対し、入力内容の保持（`setDraft(body)`）と再送手段（有効に戻る送信ボタン）は下端に見えるが、失敗した旨の表示だけは絞り込みバーの直下、つまりリストの最上部に置かれている。60件スクロールした位置から投稿して失敗すると、ユーザーには「押したのに何も起きない」ようにしか見えない。`FormMessage` は `role="alert"` なのでスクリーンリーダーには届くが、視覚的には届かない。既存の踏襲先 `apps/web/app/components/auth/LoginForm/index.tsx:53-60` はこの問題を「失敗時に `FormMessage` へフォーカスを移す」ことで解いており、その作法が持ち込まれていない
  - 提案: 投稿エラーはコンポーザーと同じ fixed コンテナの中（入力欄の直上）に描画するか、`useEffect` で `formMessageRef.current?.focus()` を行って `scrollIntoView` を伴わせる。前者のほうがこの画面の構造に合う（エラーは「いま操作しているフォーム」に属している）

- **[W-004]** 日付ジャンプ中にメモが1件も無いと、「メモが1件も無い」状態が「絞り込み結果0件」として表示される
  - 場所: `apps/web/app/components/timeline/format.ts:223-238`（`selectTimelineBody`）
  - 理由: `view.mode === "date"` は `keyword` の有無にかかわらず `"noMatch"` を返す。キーワード無しの日付ジャンプが0件になるのは「タイムライン全体が空」のときだけ（`findTimelineAround` はアンカーが解決すれば必ず何か返す）なので、メモを1件も書いていないユーザーが日付を指定すると「条件に一致するメモは見つかりませんでした」＋「絞り込みを解除する」が出る。`.thread/2/testing.md` エッジケース4 の確認ポイント「メモ0件の空状態とは**別の表示**であること」を、逆向きに破っている。`spec/pages/index.md#P-04` は「空」と「絞り込み結果0件」を別々の状態として列挙している
  - 提案: `case "date": return view.keyword === null ? "empty" : "noMatch";` とし、`head` と同じ判別式に揃える。`__tests__/listShape.test.ts:185` の期待値（`["a day with nothing around it", 0, jumped, null, "noMatch"]`）はキーワード付きの `jumped` に差し替え、キーワード無しの日付ジャンプが `"empty"` になるケースを足す

- **[W-005]** `mergeTimelineItems` に連続性の検査が無く、seed と既読リストが重ならない再読ではリストに恒久的な穴が空く
  - 場所: `apps/web/app/components/timeline/format.ts:205-213` / `apps/web/app/components/timeline/TimelineBoard/index.tsx:115-137`（`rebaseList`）
  - 理由: `rebaseList` は「キーが同じなら必ずマージする」。マージは id の重複排除と並べ替えだけを行い、seed の末尾と既読リストの先頭が**繋がっているか**を見ない。新しい seed が既読リストと1件も重ならない場合（= 前回の読み以降に `pageSize` 件以上が追加された場合）、seed の末尾と既読先頭のあいだのメモは merged に入らないまま、`olderCursor` は「既読リストの末尾を継ぐ現状の値」が保たれる（`idAt(items, last) !== idAt(seed.items, last)` なので `current.olderCursor` 側が採られる）。つまり穴は以後どの読み足しでも埋まらず、ユーザーには気づく手掛かりが無い。今日の単独タブでは自分の1投稿しか再読契機が無いので到達しないが、同じアカウントを2タブで開いて片方が大量投稿した場合や、AI クライアント経由の `post_memo`（後続スライス）が入ると成立する
  - 提案: マージ前に「seed の末尾が既読リストのどこかに存在する（= 重なっている）」ことを確かめ、重なりが無ければ `seedList` で置き換える（ページを捨てるほうが、穴を隠したまま続けるより正直である）。判定は `seedItems` の id 集合と `previous` の id 集合の交差が空かどうかで足りる。`__tests__/listShape.test.ts` に「重ならない seed は既読を捨てる」ケースを追加すれば、この不変条件がテストで守られる

- **[W-006]** 楽観挿入の寿命が「アクションの終了」に紐づいており、本物の seed が届くタイミングと同期していない
  - 場所: `apps/web/app/components/timeline/TimelineBoard/index.tsx:275-306`
  - 理由: `renderTimeline` は `renderServerComponent(...)` を**未解決のまま**返し、ローダーはそれを await せずに転送する（`apps/web/app/routes/_app/index.tsx:14-39`。docs/frontend_implementation_example.md が明記している設計）。したがってクライアント遷移では `await router.invalidate()` は「`/_serverFn/...` の初回レスポンスが返った時点」で解決し、`TimelineFeed` の Flight ペイロード（= 新しい `seed`）はその後に流れてくる。アクションはそこで終わるので、`useOptimistic` の pending 行が消える瞬間と、`rebaseList` が新しいメモを含む `seed` を受け取る瞬間のあいだに1RTT ぶんの隙がある。この隙で pending 行が消えると、投稿したメモが一度消えてから再び現れる。React 19 の非同期トランジションが `router.invalidate()` 由来の更新まで巻き取れば表に出ないが、**それを保証しているものはコードにも型にもテストにも無い**。`.thread/2/testing.md` 確認項目2 の確認ポイント（「画面全体のローディングが挟まらない」「楽観リストが再取得データへ正しく再ベースされている」）が見ようとしているのはまさにこの箇所で、実機観測の記録はまだ残っていない
  - 提案: 楽観行を `useOptimistic` に任せきりにせず、`pending` を通常の `useState` にも持って `rebaseList` が新しい `seed` を受け取った時点（レンダー中の条件付き更新の中）で落とす。そうすれば「本物が来たら消える」が状態遷移として明示され、非同期トランジションの巻き取り範囲に依存しなくなる。少なくとも実機で観測し、結果を記録に残すこと

- **[W-007]** ジャンプ後の「新しい側」への継続がボタン操作のみで、上方向スクロールでは読み込まれない
  - 場所: `apps/web/app/components/timeline/TimelineBoard/index.tsx:512-523`
  - 理由: 古い側には `IntersectionObserver` のセンチネルがあるが、新しい側は「新しいメモを読み込む」ボタンだけである。`spec/manual-tests/timeline.md#TC-07` 手順2 は「ジャンプ後に**上下へスクロールする**」→「ジャンプ位置から新しい方向・古い方向の**両方へ**、メモが連続して読み込まれる」を期待しており、片方向だけがスクロール駆動という非対称は spec に根拠が無い（ADR-007〜013 のいずれもこの点を扱っていない）。上方向のスクロール駆動はスクロール位置の維持が難しいという実装上の理由があるので、判断そのものは妥当でありうる
  - 提案: 上端にもセンチネルを置き、読み込み後に `scrollTop` の差分補正でスクロール位置を維持する。実装コストを避けてボタンのままにするなら、ADR に「上方向はスクロール駆動にしない」判断と理由を記録し、`spec/manual-tests/timeline.md#TC-07` との乖離を明示すること

- **[W-008]** 日付見出しに年が無く、過去の年のメモの見出しが一意にならない
  - 場所: `apps/web/app/components/timeline/format.ts:33-37`（`DAY_LABEL`）
  - 理由: `month: "long", day: "numeric"` なので見出しは「7月22日」になる。`spec/design/pages/timeline.html:1101` のモックも同じだが、モックが描いているのは「今日」「昨日」の2日だけである。`spec/pages/index.md#P-04`（「日付見出し（例:「2026年7月20日」）」）と `spec/scenario/timeline.md#S-TL-02` は年を含む例を挙げており、日付ジャンプで過去年へ飛んだときに「7月22日」が今年なのか去年なのか読み取れない。同じ理由で `dayElementId` は `day-2026-07-22` と年を持つので、見出しの表示だけが情報を落としている
  - 提案: 当年は「7月22日」、他年は「2026年7月22日」と出し分ける（`groupByDay` は `now` を既に受け取っているので、`relativeDayLabel` と同じ引数で判定できる）。純粋関数のままなので `__tests__/format.test.ts` にケースを1本足せば守れる

- **[W-009]** `<input type="date">` が返す範囲外の日付がそのまま URL に載り、フィールドの表示と実際のビューが食い違う
  - 場所: `apps/web/app/components/timeline/TimelineBoard/index.tsx:406-412`（`jumpTo`）/ `:651-677`（`DateField`）
  - 理由: `type="date"` は6桁年（`275760-09-13` など）を返しうるし、キーボード入力でも到達できる。`jumpTo` は長さ0だけを弾いて `goTo({ date: value })` するので `?date=275760-09-13` が URL に載る。`timelineSearchSchema.date` の正規表現 `^\d{4}-\d{2}-\d{2}$` に落ちて `.catch(undefined)` が効き、ビューは head に戻るが、`DateField` の `fromUrl` は `null` のままなので `field` はその値を表示し続ける。ユーザーには「日付を入れたのにタイムラインが動かず、フィールドだけその日付を指している」と見える。`min` / `max` 属性も無い
  - 提案: `jumpTo` で `/^\d{4}-\d{2}-\d{2}$/` を確かめてから `goTo` する（`schema.ts` に境界の正規表現が既にあるので、そこから定数として切り出して両方が同じ1本を見るのが素直）。合わせて `<input type="date">` に `max={toDateInputValue(now)}` を付けると、未来日への無意味なジャンプも減る

### 確認済みで問題なしと判断した点

- **XSS**: `memoText.tsx` は `dangerouslySetInnerHTML` を使わず React ノードだけを生成する。リンクは `https?://` に限定され（`INLINE:33`）、`javascript:` / `data:` はテキストのまま残ることが `__tests__/memoText.test.ts:64-70` で守られている。`rel="noreferrer noopener"` も付いている
- **transport 境界**: URL は `validateSearch: timelineSearchSchema.parse`（`routes/_app/index.tsx:29`）、クライアント投稿は `validateInput(postMemoSchema)` / `validateInput(loadTimelineSchema)`（`TimelineBoard/action.ts:21,44`）。`serverData` は `TimelineFeed` の内部呼び出しにだけ使われ、渡す値はすべて `renderTimeline` の `inputValidator` を通った後のもの。`userId` はどの経路も `requireUserId()` 由来でペイロードから来ない
- **3層目**: `useActionState`（投稿）・`useOptimistic`（head ビューの楽観挿入）・`useTransition`（絞り込み・ジャンプの遷移中フィードバック）がすべて存在する。CLAUDE.md の所有権ルールどおり、リスト membership を変える操作はすべて島が持ち、投稿はリスト外の fixed フォームの `action` から dispatch され、`router.invalidate()` で reconcile される
- **ローディングの2種類**: ローダーは `renderServerComponent` の promise を await せず転送し（`routes/_app/index.tsx:21,37`）、`pendingComponent: () => null` でルートレベル pending を明示的に無効化している。`TimelineSkeleton` は実 DOM（バー2本 → 日付見出し → 時刻ラベル＋本文2行のエントリ）に形を合わせている
- **`toTimelineView` / `timelineViewKey`**: URL のフラットな3フィールドと直和 `TimelineView` の対応が `__tests__/schema.test.ts` で網羅されており、排他順（memo > date > head）・空白キーワードの潰し・キー同一性の変化点が実効的に検証されている。ADR-010 が「派生を通さず `search.keyword` を直接読めば排他性を破れる」という型の限界を明記しているのも良い
- **`dayJumpAnchor`**: seed だけで計算して問題ない。`useMemo` の依存が `[seed, view]` なので読み足しで再計算されず、初回ページ（アンカー中心）に対してだけ効く。等距離のときに新しい側を採る規則がリポジトリの `resolveAnchor` と一致しており、`__tests__/listShape.test.ts:111-118` がそれを固定している
- **センチネルの失敗ガード**: `loadError !== null` を依存に含めて再武装しないこと、`retryLoad` が `setLoadError(null)` と `loadMore` を同時に走らせても `loading !== null` ガードで二重発火しないことを追った。方向の取り違え（W-002）を除けば設計どおり動く
- **再レンダー**: `MemoEntry` の `memo()` は `item` がページ由来の安定参照・他2つが boolean なので効く。`groups` の `useMemo` 依存 `[items, now]` も、`useOptimistic` が pending 無しでベース参照をそのまま返すので下書き入力のたびには変わらない
- **`aria-busy` / `role="status"`**: 遷移中（`changingView`）・追加読み込み中（`loading === "older"`）・投稿中（`isPosting`）が別々のフラグで、ADR-013 のとおり混ざっていない

### カバレッジ

- 確認: `apps/web/app/components/timeline/schema.ts`, `apps/web/app/components/timeline/types.ts`, `apps/web/app/components/timeline/format.ts`, `apps/web/app/components/timeline/memoText.tsx`, `apps/web/app/components/timeline/MemoEntry/index.tsx`, `apps/web/app/components/timeline/TimelineBoard/index.tsx`, `apps/web/app/components/timeline/TimelineBoard/action.ts`, `apps/web/app/components/timeline/TimelineFeed/index.tsx`, `apps/web/app/components/timeline/TimelineSkeleton/index.tsx`, `apps/web/app/components/timeline/__tests__/format.test.ts`, `apps/web/app/components/timeline/__tests__/listShape.test.ts`, `apps/web/app/components/timeline/__tests__/memoText.test.ts`, `apps/web/app/components/timeline/__tests__/schema.test.ts`, `apps/web/app/routes/_app/index.tsx`, `apps/web/app/presentation/errorDisplay.ts`, `apps/web/app/presentation/__tests__/errorDisplay.test.ts`, `apps/web/app/presentation/__tests__/currentUser.test.ts`, `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts`, `apps/web/app/presentation/__tests__/session.test.ts`, `docs/frontend_implementation_example.md`, `packages/core/src/application/memo/view.ts`
- 判断材料として差分外を参照: `apps/web/app/presentation/errorResponseMiddleware.ts`, `apps/web/app/components/ui/FormMessage/index.tsx`, `apps/web/app/components/auth/LoginForm/index.tsx`, `apps/web/app/routes/_app.tsx`, `apps/web/app/router.tsx`, `packages/core/src/adapters/cloudflare/stores/memoRepository.ts`, `packages/core/src/application/memo/{getTimeline,jumpToDate,showMemoInTimeline}.ts`, `spec/design/pages/timeline.html`, `spec/pages/index.md`, `spec/scenario/timeline.md`, `spec/manual-tests/timeline.md`
- スキップ: `.thread/2/**` — 計画・レビュー成果物であり本レビューの担当外（指示による）
- スキップ: `packages/core/src/domain/memo/**`, `packages/core/src/application/memo/{gateway,rpc,getTimeline,jumpToDate,postMemo,showMemoInTimeline}.ts` とその `__tests__/**`, `packages/core/src/application/{di,execution,identity,__tests__}/**` — ドメイン / ユースケース観点の担当（`view.ts` のみ画面が消費する DTO として確認）
- スキップ: `packages/core/src/adapters/cloudflare/**`（`memoGateway.ts`, `schema/userData.ts`, `search/**`, `stores/**`, `unitOfWork.ts`, `userDataDurableObject.ts` とその `__tests__/**`）— インフラ観点の担当（`memoRepository.ts` はカーソル順・keyword 潰しが画面側の前提と一致するかの確認にだけ参照）

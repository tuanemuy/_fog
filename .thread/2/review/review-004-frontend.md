# レビュー R4 — Frontend

## Frontend

### Blockers

なし

### Warnings

- **[W-001]** `dayJumpAnchor` の「等距離」テストが、`+1` 補正後の実装では等距離になっておらずタイブレークを検証していない
  - 場所: `apps/web/app/components/timeline/__tests__/listShape.test.ts:3720-3727`（`takes the newer of two equidistant memos`）/ `apps/web/app/components/timeline/format.ts:4483`（`dayOpens = dayEnds - DAY_MS + 1`）
  - 理由: 対象日 `2026-07-22` の窓は `dayOpens = 2026-07-21T15:00:00.000Z` / `dayEnds = 2026-07-22T14:59:59.999Z`。テストの `after`（`2026-07-23T14:59:59.999Z`）は `at - dayEnds = 86,400,000`、`before`（`2026-07-20T14:59:59.999Z`）は `dayOpens - at = 86,400,001` で、**1ms ずれており等距離ではない**。この2件は `<` を `<=` に書き換えても（＝「等距離なら古い側」に反転させても）緑のままで、テスト名が約束している性質を1つも守っていない。付随するコメント（「each memo below sits a day beyond one of those edges」）も `before` については事実と違う。この形は `+1` 補正が入る前の実装（`dayOpens = dayEnds - DAY_MS`）でちょうど等距離になる値であり、R3 の補正に追随せず残ったものと読める。真の等距離を見ているのは隣の `takes the newer memo when each is a millisecond outside the day`（両側とも 1ms）だけで、そちらは `+1` を外すと赤になる実効的なテストである
  - 提案: 名前とコメントを実態（「窓の両端からの距離で測る」＝ `before` を `dayEnds` から測る誤実装を落とすケース）に合わせるか、`after` を `2026-07-23T15:00:00.000Z` にして真の等距離へ直す。前者なら隣のテストと役割が分かれ、後者なら重複するので隣と統合してよい

- **[W-002]** キーワード欄の長さ上限 `200` が、`timelineSearchSchema` の `.max(200)` と独立したリテラルで二重に書かれている
  - 場所: `apps/web/app/components/timeline/TimelineBoard/index.tsx:3246`（`maxLength={200}`）/ `apps/web/app/components/timeline/schema.ts:4993`（`const keywordField = z.string().max(200)`）
  - 理由: 同じファイルの本文上限は `MEMO_BODY_MAX_LENGTH` として `schema.ts` から export され `maxLength` に渡っており、キーワードだけが素のリテラルになっている（`keywordField` は非 export）。ここが食い違うと壊れ方が静かで、`timelineSearchSchema.keyword` は `.catch(undefined)` なので **201 文字のキーワードは検証で弾かれるのではなく「絞り込みなし」に化ける** — 読者から見れば「絞り込んだのに全件が出た」になり、例外もエラー表示も出ない。つまり入力欄の `maxLength` がその静かな脱落を防いでいる唯一の砦であり、その値が境界スキーマと別に書かれている。R1 で `PAGE_SIZE` の重複（初期ページと追加読み込みが別リテラルで偶然一致）が同じ理由で fix になった先例と同型
  - 提案: `schema.ts` で `export const KEYWORD_MAX_LENGTH = 200;` を切って `keywordField` と `maxLength` の両方をそこから引く（`MEMO_BODY_MAX_LENGTH` と同じ作法）

### 検証したが問題なしと判断した点

R3 差分（島の再分割）について:

- **`listState.ts` への切り出しで挙動は変わっていない** — `seedList` / `rebaseList` / `appendPage` は R3 の島内実装と同一のロジック（`mergeTimelineItems` 経由の結合、`idAt` 両端一致によるカーソル選択、既知 id の除去と方向別カーソル更新）。呼び出し側 `TimelineBoard` のレンダー中再ベース分岐（`list.seed !== seed || list.key !== viewKey`）も同じ
- **`listState.test.ts` の9件は穴・重複・カーソル取り違えを実際に捕まえる** — 検算した:
  - 「list runs past the seed」: current `[m4,m3,m2,m1]`（older `c:m1`）に seed `[m5,m4]`（older `c:m4`）が来ると merged `[m5..m1]`、末尾 `m1 ≠ m4` なので older は `c:m1` のまま／先頭 `m5 = m5` なので newer は seed 側。**seed 側の older を採る誤実装なら1ページ分の再読み込みが起き、このテストが赤になる**
  - 「list starts above the seed」: 上の鏡像で newer 側を固定。両方向のカーソル取り違えが別々に押さえられている
  - 「seed reaches the tail」: seed が末尾まで届くケースで seed 側を採ることを固定（上の2件と反転条件）
  - 「merge dropped what was read」: 交差ゼロで seed に落ちたときカーソルも seed に従うこと（＝穴の恒久化を防ぐ分岐）
  - 「seed came back empty」: 空 seed で items もカーソルも空へ倒れること
  - `appendPage` 3件: 重複 id の除去、方向ごとに片側のカーソルだけ動くこと、`nextCursor: null` の書き抜き（センチネルの無限ループ防止）
  - 残る隙間は `idAt` を単体で呼ぶテストが無い点だけだが、`rebaseList` の4件が両端一致の判別を通しているので実効カバレッジはある
- **`KeywordField` はフォーカスを落とさず URL と食い違わない** — `key` による再マウントが消え、`DateField` と同形の「`useState` ＋ URL 値が変わったときだけレンダー中に再シード」になった。確定 → `navigate` → `value` 変化 → 再シードの経路で入力欄の DOM ノードは同一のまま、フォーカスが残る。戻る／進むで URL のキーワードが変わったときも同じ経路で追従する。`applyKeyword` が `trim()` するため URL には正規化後が載り、再シードもその値なので食い違いは残らない（空白のみ入力 → URL 不変 → 再シードされず空白が残るが、絞り込み自体は掛かっておらず表示と一致する）
- **スペーサーの `ResizeObserver` 追従** — `clearance = composer.height + (innerHeight - composer.bottom) * 2` は「コンポーザーが占める帯 ＋ その上に同じ幅の余白」で、最下部までスクロールしたとき最後のメモがコンポーザー上端から下端インセット分だけ離れる。`--composer-clearance` はスペーサー自身に `style.setProperty` されるので同一要素の `h-[var(--composer-clearance,130px)]` から解決できる。`observer.disconnect()` はクリーンアップにあり、`composerRef` / `spacerRef` はいずれも条件分岐の外に常設なので `[]` 依存で取り逃さない。SSR / 初回ペイントの 130px は静止時の実寸（本文1行 ≒ 24px ＋ `py-3.5` 28px ＝ 約 52px、`--space-safe-b-xl` の下端インセットを2回で 64px 前後 → 116px 程度）より大きい側に振れており、初回に最後のメモが隠れることはない。投稿失敗バナーもコンポーザー内に描かれるので、その出現も RO が拾う
- **要素 id の規則が1箇所に集約された** — `MemoEntry` は `memoElementId(item.id)`、日付見出しは `dayElementId(group.key)`、到着スクロールの `anchor` と `dayJumpAnchor` の戻り値も同じ2関数を通る。生成側と参照側が同じ関数を共有したので、R3 W-001 の「片方だけ変えても型でも lint でも落ちない」経路が消えた。`group.key`（`dayKey` = 表示ゾーンの `YYYY-MM-DD`）と `dayJumpAnchor` に渡る URL の `date` は同じ書式で、突き合わせも成立している
- **`dangerouslySetInnerHTML` は不使用** — `memoText.tsx` は React ノードのみを返す。リンクは `https?://` に限定され（`javascript:` / `data:` / ラベル付き非 http はテストで text へ落ちることを確認）、`rel="noreferrer noopener"` 付き。フェンス内はインライン装飾を通らない
- **3層目が揃っている** — `useActionState`（投稿）/ `useOptimistic`（楽観行）/ `useTransition`（ビュー変更）。投稿は `router.invalidate()` で reconcile し、`posted` はレンダー中再ベースで新 seed 到着と同時に落ちるので二重表示にならない。楽観挿入は `atHead` のときだけ（属さないリストに出さない）
- **ローディングの2種類** — ルートは `renderServerComponent(...)` を await せずローダーへ転送し、`pendingComponent: () => null` でフラグメントの `TimelineSkeleton` を唯一のフォールバックにしている。`TimelineSkeleton` は絞り込みバー2本＋日付見出し＋エントリ4件と実 DOM に形を合わせている
- **transport 境界** — URL は `validateSearch: timelineSearchSchema.parse`、クライアント投稿は `inputValidator(validateInput(postMemoSchema))` / `validateInput(loadTimelineSchema)`。`serverData` には `toTimelineView` で畳んだ後の内部値だけが渡る。`MEMO_BODY_MAX_LENGTH` は UTF-16 単位の上限を code point 上限の2倍超に置き、10,001 code point の本文が `MemoBody` まで届いて `BusinessRuleError` になることをテストが固定している
- **P-04 の機能7項目・状態6項目** — 本スライスの持ち分はすべて画面で分岐する。操作メニュー・出典導線は ADR-008、上方向スクロール駆動は ADR-014、コンポーザーの姿は ADR-009 / ADR-015、等幅書体は ADR-016 で決着済み。日付見出しの「年」は mock に無いが `spec/pages/index.md#P-04` / S-TL-02 の例が正（R2 で fix 済み）なので乖離ではない
- **`postMemo` の `try` が `navigate` / `router.invalidate()` まで覆う点** — `router-core` の `invalidate` は `this.load()` を返し、ローダーの失敗は match の状態に落ちて reject しない。加えて `LoginForm` が同じ形（`await login(); await router.invalidate(); await router.navigate();` を1つの try に入れる）で、家の作法と一致している。実到達性が無いため指摘しない
- **IME 変換中の Enter を送信に取らない** — 送信条件が `Enter` ＋ `metaKey || ctrlKey` に限定されており、確定 Enter は修飾キーを伴わない
- **コード内に弁明・経緯のコメントは残っていない** — `apps/web/app/components/timeline/` と `routes/_app/index.tsx` に `TODO` / `FIXME` / 「以前は」「レビュー」「指摘」の類は0件。JSDoc・行内コメントはいずれも WHY（不変条件・隠れた制約）を述べており、修正履歴の記述は無い

### カバレッジ

- 確認: `apps/web/app/components/timeline/TimelineBoard/index.tsx`, `apps/web/app/components/timeline/TimelineBoard/action.ts`, `apps/web/app/components/timeline/TimelineFeed/index.tsx`, `apps/web/app/components/timeline/MemoEntry/index.tsx`, `apps/web/app/components/timeline/TimelineSkeleton/index.tsx`, `apps/web/app/components/timeline/format.ts`, `apps/web/app/components/timeline/listState.ts`, `apps/web/app/components/timeline/memoText.tsx`, `apps/web/app/components/timeline/schema.ts`, `apps/web/app/components/timeline/types.ts`, `apps/web/app/components/timeline/__tests__/format.test.ts`, `apps/web/app/components/timeline/__tests__/listShape.test.ts`, `apps/web/app/components/timeline/__tests__/listState.test.ts`, `apps/web/app/components/timeline/__tests__/memoText.test.ts`, `apps/web/app/components/timeline/__tests__/schema.test.ts`, `apps/web/app/routes/_app/index.tsx`, `apps/web/app/presentation/errorDisplay.ts`, `apps/web/app/presentation/__tests__/errorDisplay.test.ts`, `apps/web/app/presentation/__tests__/currentUser.test.ts`, `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts`, `apps/web/app/presentation/__tests__/session.test.ts`, `docs/frontend_implementation_example.md`
- 参照（差分外・判断のため）: `apps/web/app/components/auth/LoginForm/index.tsx`, `apps/web/app/components/ui/FormMessage/index.tsx`, `apps/web/app/components/ui/Deferred/index.tsx`, `apps/web/app/styles/tokens.css`, `apps/web/app/styles/theme.css`, `vitest.config*.ts`, `spec/pages/index.md`, `spec/design/pages/timeline.html`, `spec/design/tokens.md`, `.thread/2/adr.md`, `.thread/2/plan.md`
- スキップ: `packages/core/**` — domain / application / adapters 層で Frontend 観点の担当外（他観点のレビューが持つ）
- スキップ: `docs/runtime_cloudflare.md` — ローカル DO 状態と `EXPLAIN QUERY PLAN` テストの運用記述で、Infrastructure 観点の担当
- スキップ: `.thread/2/**`（`adr.md` / `plan.md` / `progress.md` / `steps.md` / `testing.md` / `review/**`）— 計画・レビュー成果物で担当外（判断の根拠として読むのみ）

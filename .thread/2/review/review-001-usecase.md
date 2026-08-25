# レビュー 001 — Use Case 観点

## Use Case

### Blockers

- **[B-001]** `targetState: "trashed" / "notFound"` のとき、通知は出るが**通常のタイムラインへフォールバックしない**（空リストのまま）。AC-5 未達
  - 場所: `apps/web/app/components/timeline/TimelineFeed/index.tsx:77-86`、`apps/web/app/components/timeline/TimelineBoard/index.tsx:262-267,423-443`
  - 理由:
    - `showMemoInTimeline` は仕様どおり `items: []`・両カーソル `null` を返す（ユースケース側は正しい）。だが `TimelineFeed` は `search.memoId !== undefined` の分岐でその空結果をそのまま `seed` にして返し、代替の `getTimeline` を引かない。結果として `TimelineBoard` は `items.length === 0` の空状態分岐に落ち、**「まだメモがありません」**（`filtering === false` のため）を表示する。
    - 同時に出る通知文は「指定されたメモは見つかりませんでした。**通常のタイムラインを表示しています。**」であり、画面の実態と矛盾する。メモを持っているユーザーに「まだメモがありません」と言う画面になる。
    - `olderCursor` / `newerCursor` がともに `null` なので、無限スクロールも「新しいメモを読み込む」も死んでおり、`.thread/2/testing.md` 確認項目6の確認ポイント「フォールバック後のタイムラインが通常どおり操作できる（投稿・スクロール・絞り込みが効く）こと」を満たさない。
    - 要求元は3つとも一致している: `plan.md` AC-5「対象が不在・trashed なら**通知して通常タイムラインへフォールバックする**」/ `spec/pages/index.md#P-04` 状態「指定メモ不在…: 「見つからない」旨を通知し**通常のタイムライン表示にフォールバックする**」/ `spec/usecases/memo.md#showMemoInTimeline`「`targetState` が "trashed" / "notFound" のときの案内表示（…と、**通常タイムラインへのフォールバック**）は presentation の責務」。責務が presentation にあると spec が名指ししている以上、ユースケースが空を返すことは免責にならない。
    - この経路を守るテストが1件も無い。統合テスト（TC-showMemoInTimeline-007 / 008 / 009）はユースケースの戻り値までしか見ておらず、画面側のコンポーネントテストは存在しない（`apps/web/app/components/timeline/__tests__/` は `format` / `memoText` のみ）。`testing.md` 確認項目6 はブラウザ検証として残っているが、期待結果と実装が食い違ったまま。
  - 提案: `TimelineFeed` で `result.targetState !== "found"` のとき通常ページを引き直して `seed` に載せる（`targetState` / `targetMemoId` は通知用に保持したまま `items` / `olderCursor` を `getTimeline` の結果で埋める）。`keyword` を落とす現在の判断（同ファイル JSDoc・ADR-007）と整合させるなら `loadPage(userId, null)` でよい。あわせて `TimelineBoard` の空状態分岐が「フォールバック済みで本当に0件」と「フォールバックしていない」を取り違えないよう、3値分岐を1つのテストで固定すること。

### Warnings

- **[W-001]** 位置指定遷移（`?memoId=`）は初期ページで `keyword` を捨てるのに、追加読み込みでは `keyword` を効かせている
  - 場所: `apps/web/app/components/timeline/TimelineFeed/index.tsx:78,109-114` と `apps/web/app/components/timeline/TimelineBoard/index.tsx:202-226`
  - 理由: `showMemoInTimeline` は `keyword: null` 固定で引かれる（`application/memo/showMemoInTimeline.ts` に `keyword` が無く、DO 側も `{ limit, keyword: null }` を渡す）。一方 `TimelineFeed` は `keyword={keyword}` を島へ渡し続けるため、`?memoId=X&keyword=Y` で開くと**種は絞り込みなし・継続読み込みは絞り込みあり**という、同じリストの中で母集団が変わる状態になる。カーソルは絞り込みなしの位置で作られているので、継続側の重複・欠落の保証（TC-showMemoInTimeline-005 が守っている性質）も成立しない。ADR-007 は「`memoId` 指定時は `keyword` を無視する」と決めているのに、無視されているのは初期ページだけ。
  - 提案: `TimelineFeed` で `search.memoId !== undefined` のとき `keyword` を `null` にして島へ渡す（絞り込みバーの表示も同時に解除される）。URL 側で `memoId` と `keyword` の同時指定を落とすのでもよい。

- **[W-002]** TC-jumpToDate-003 / 004 / 005 のアサーションが `items.length > 0` だけで、「最も近い」という規則を検証していない
  - 場所: `packages/core/src/application/memo/__tests__/jumpToDate.integration.test.ts:74-88`
  - 理由: 3ケースとも「前後で最も近いメモの位置」「最古付近」「最新付近」が期待結果（`spec/testcases/memo/jumpToDate.md`）だが、テストは非空しか見ない。`resolveAnchor` が常に最新を返す実装に退行しても3ケースとも緑のままになる。ADR-006 は「spec の『指定日の先頭位置』と実装の『最も近い瞬間』を繋ぐのは `endOfDay` であり、型もテストも強制しない」と自ら書いており、この規則を押さえるのは統合テストしか残っていない。
  - 提案: 返った `items` に期待するアンカー ID が含まれること（003: 指定日の前後どちらか最近接、004: 最古のメモ、005: 最新のメモ）まで固定する。等距離時に新しい側を採るという `resolveAnchor` の分岐（`atOrAfter - at <= at - before`）も1ケース足すと、規則そのものが観測可能になる。

- **[W-003]** `seedTimeline` の JSDoc が実装と食い違っている
  - 場所: `packages/core/src/application/memo/__tests__/helpers.ts:85-89`
  - 理由: 「Writes several memos **one millisecond apart**」と書いてあるが、実際は引数の `postedAt` をそのまま使うだけで間隔は呼び出し側が決める。TC-getTimeline-006（同一 `postedAt` の安定ソート）はまさに全件同時刻で呼んでおり、記述と用途が真逆。テストヘルパの前提を誤読させる。
  - 提案: 「与えられた `postedAt` で1件ずつ書き、ID をタイムライン順（新しい順）で返す」に直す。

- **[W-004]** 既定ページサイズが 3 箇所に別々のリテラルとして存在する
  - 場所: `packages/core/src/application/memo/getTimeline.ts:5`（`DEFAULT_TIMELINE_LIMIT = 50`）、`apps/web/app/components/timeline/TimelineBoard/index.tsx:31`（`PAGE_SIZE = 50`）、`apps/web/app/components/timeline/schema.ts:16`（`min(1).max(100)`）
  - 理由: 初期ページ（ユースケース既定 50）と追加読み込み（島の 50）が別の定数で偶然一致している状態。片方だけ動かすと、種と継続でページ長が食い違い、`nextCursor` の意味は壊れないもののスクロール挙動が不揃いになる。範囲（1〜100）は `assertTimelineLimit` と zod の2箇所に重複して書かれており、こちらは transport 境界の重複として許容範囲だが、既定値の重複には理由が無い。
  - 提案: 島は `DEFAULT_TIMELINE_LIMIT` を import して使う（`@repo/core/application/memo/getTimeline` は既に境界越しに import 可能）。

## 仕様との突き合わせ（合致を確認した点）

- **処理フロー**: `postMemo` / `getTimeline` / `jumpToDate` / `showMemoInTimeline` の4本とも `spec/usecases/memo.md` のフローと一致。`sourceDocuments` の逆引き（getTimeline 手順2〜4）は plan.md スコープどおり常に `[]`（`application/memo/view.ts:58` に限界を JSDoc で明示）。`DOM-memo-007`（memo.created）は未実装で正しい（ADR-002 / `spec/async/index.md` の全数表と一致、`enqueueEvent` の呼び出し元は memo 側に 0 件）。
- **ADR-001 の二分割**: VO 再構築・ドメイン遷移・`runUnitOfWork` は DO の RPC 入口（`userDataDurableObject.ts:263-371`）、application 側は往路と射影のみ。`RequestContainer` に unit of work が載っていないという既存不変を割っていない。`clock.now()` の解決点が spec の「ユースケース冒頭」から DO へ移った点も ADR に記録済み。
- **UoW の同期性**: `runUnitOfWork` の callback は4箇所とも同期（`postMemo` / `readTimelinePage` / `readTimelineAroundDate` / `readTimelineAroundMemo`）。`run` の入れ子なし。`UserDataUnitOfWorkContext` に載ったのは `memoRepository` だけで、非同期ポート（`MailSender` / `PasswordHasher` / DO stub factory）は無い。search projection をコンテキストに載せず `MemoRepository.insert` の内側に閉じた判断（`application/execution/unitOfWork.ts:132-142`）は「同一 `transactionSync` 以外から書けない」を構造で担保しており妥当。
- **OCC**: 本スライスに OCC 保存経路は無い（`save` は #3 の持ち分）。リトライで握り潰す実装も、`ConflictError` を飲む catch も無い。`memoRepository.ts` の `mapDbError` は unique 制約違反を `ConflictError` にせず `DatabaseError` に落とすが、その理由（新規採番 ID と直前に計算した revision number しか到達しない＝欠陥であってレースではない）が JSDoc に書かれており、`spec/usecases/memo.md` の OCC 定義（0 行更新のみが `OPTIMISTIC_LOCK_FAILURE`）と矛盾しない。
- **入力検証の2点**: transport 境界は `validateSearch`（`routes/_app/index.tsx:28`）と `inputValidator`（`TimelineBoard/action.ts:21,45`）。値オブジェクト構築は DO 内（`MemoBody.create` / `MemoId.create` / `TimelineCursor.create`）。ユースケースは中間で本文長・非空を再検証していない（`postMemo.ts` の JSDoc がその理由を明記）。`serverData` に渡っているのは `validateSearch` を通過した値のみ。`jumpToDate` の `Number.isNaN(date.getTime())` は RPC 境界（`dateMs: number`）へ渡す前の唯一の関門で、3点目の再検証にはあたらない。
- **エラーの越境**: ドメインエラーはユースケース境界で再翻訳されていない（`BusinessRuleError(MEMO_INVALID_CURSOR)` と `ValidationError(INVALID_TIMELINE_CURSOR)` が別種のまま届くことを TC-getTimeline-022 / 024 が分けて検証している）。RPC は `envelope` の値エンベロープ、request 側は `callDurableObject` で復元（`adapters/cloudflare/memoGateway.ts`）。`MemoGateway` はプリミティブのみを運ぶ（`application/memo/rpc.ts`）。
- **テナント分離**: `MemoGateway` の全メソッドが `userId` を DO 選択にのみ使い、DO 内の SQL にテナント述語が1つも無い。TC-getTimeline-016 / TC-jumpToDate-011 / TC-showMemoInTimeline-009 が実測で押さえている。
- **N+1 / 不要な計算**: 出典逆引きが未実装のためページごとのループ問い合わせは存在しない。`keyword` は FTS5 ではなく索引範囲内の `LIKE` スキャン（plan.md リスクの指示どおり）で、ワイルドカードはエスケープ済み（`keywordPattern`）。追加のテストも1件ある。
- **`limit` の検証点**: `assertTimelineLimit` が `findTimelinePage` / `findTimelineAround` の冒頭にあり、さらに `readTimelineAroundMemo` は**対象不在の判定より前**に呼ぶ（`userDataDurableObject.ts:340`）。TC-showMemoInTimeline-011「対象が不在でも範囲外は `ValidationError`」がこの順序を実際に固定している。
- **既存 identity 側**: `di/types.ts` / `serverCloudflare.ts` / `identity/__tests__/helpers.ts` への `memoGateway` 追加は加算のみ。`logout` / `loginWithPassword` のテストは `trippingMemoGateway` で「memo 経路に触れない」を全メソッド分の網羅で主張しており、ポートにメソッドが増えたときに落ちる形になっている。`execution/unitOfWork.ts` の変更も `memoRepository` の追加と JSDoc 更新のみ。

## テストケース網羅（`spec/testcases/memo/`）

- **getTimeline（25件）**: 001〜010 / 015〜025 は `getTimeline.integration.test.ts` に1対1で存在し、期待結果と実装が一致。011〜014（出典導線）は plan.md のスコープどおり `sourceDocuments: []` までを 001 のアサーションで検証。境界値（limit 0 / 101 / 1.5、cursor デコード不能 / 空文字、newer で cursor なし、同時刻の安定ソート、trashed 除外、テナント分離、DB 例外）はすべて実効的。
- **jumpToDate（16件）**: 全16件に対応するケースあり。003 / 004 / 005 のみアサーションが弱い（→ W-002）。
- **postMemo（13件）**: 001 / 002 / 003 / 004+005 / 008〜010 / 012 / 013 は統合テスト、006 / 007 / 011 は `domain/memo/__tests__/valueObject.test.ts`（plan.md テスト方針どおりの振り分け）。013 は `memo_revisions` を消して**メモ行と索引エントリの両方**が巻き戻ることを見ており、`memos` を消す形（1文目で落ちて何も証明しない）を避けている点が正しい。003 は「発行された SQL」ではなく「検索が何を見つけるか」を見ており、plan.md リスクの指示に沿う。
- **showMemoInTimeline（13件）**: 全13件に対応するケースあり。ただし 007 / 008 は**ユースケースの戻り値までしか検証していない**ため、画面側のフォールバック（B-001）は無防備。
- 記述の残骸: ユースケース層・ドメイン層のコメントに、指摘への弁明や修正経緯にあたる記述は見当たらない。`.thread/2/progress.md` / `adr.md` は経緯を残す場所として妥当。

## カバレッジ

- 確認: `.thread/2/adr.md`, `.thread/2/plan.md`, `.thread/2/progress.md`, `.thread/2/steps.md`, `.thread/2/testing.md`, `apps/web/app/components/timeline/TimelineBoard/action.ts`, `apps/web/app/components/timeline/TimelineBoard/index.tsx`, `apps/web/app/components/timeline/TimelineFeed/index.tsx`, `apps/web/app/components/timeline/__tests__/format.test.ts`, `apps/web/app/components/timeline/format.ts`, `apps/web/app/components/timeline/schema.ts`, `apps/web/app/components/timeline/types.ts`, `apps/web/app/routes/_app/index.tsx`, `packages/core/src/adapters/cloudflare/memoGateway.ts`, `packages/core/src/adapters/cloudflare/search/projection.ts`, `packages/core/src/adapters/cloudflare/search/text.ts`, `packages/core/src/adapters/cloudflare/stores/memoRepository.ts`, `packages/core/src/adapters/cloudflare/unitOfWork.ts`, `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`, `packages/core/src/application/__tests__/fakes.ts`, `packages/core/src/application/__tests__/fakes/fakeMemoGateway.ts`, `packages/core/src/application/di/serverCloudflare.ts`, `packages/core/src/application/di/types.ts`, `packages/core/src/application/execution/unitOfWork.ts`, `packages/core/src/application/identity/__tests__/helpers.ts`, `packages/core/src/application/identity/__tests__/loginWithPassword.test.ts`, `packages/core/src/application/identity/__tests__/logout.test.ts`, `packages/core/src/application/memo/__tests__/getTimeline.integration.test.ts`, `packages/core/src/application/memo/__tests__/helpers.ts`, `packages/core/src/application/memo/__tests__/jumpToDate.integration.test.ts`, `packages/core/src/application/memo/__tests__/postMemo.integration.test.ts`, `packages/core/src/application/memo/__tests__/showMemoInTimeline.integration.test.ts`, `packages/core/src/application/memo/gateway.ts`, `packages/core/src/application/memo/getTimeline.ts`, `packages/core/src/application/memo/jumpToDate.ts`, `packages/core/src/application/memo/postMemo.ts`, `packages/core/src/application/memo/rpc.ts`, `packages/core/src/application/memo/showMemoInTimeline.ts`, `packages/core/src/application/memo/view.ts`, `packages/core/src/domain/memo/__tests__/entity.test.ts`, `packages/core/src/domain/memo/__tests__/valueObject.test.ts`, `packages/core/src/domain/memo/entity.ts`, `packages/core/src/domain/memo/errorCode.ts`, `packages/core/src/domain/memo/ports/memoRepository.ts`, `packages/core/src/domain/memo/valueObject.ts`
- スキップ: `apps/web/app/components/timeline/MemoEntry/index.tsx`, `apps/web/app/components/timeline/TimelineSkeleton/index.tsx`, `apps/web/app/components/timeline/memoText.tsx`, `apps/web/app/components/timeline/__tests__/memoText.test.ts` — 単一メモの描画・Markdown 軽装飾・スケルトンのみで、ユースケースの入出力契約に触れない
- スキップ: `apps/web/app/presentation/__tests__/currentUser.test.ts`, `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts`, `apps/web/app/presentation/__tests__/session.test.ts` — presentation 層のテストフィクスチャ更新（`memoGateway` 追加への追随）で、memo ユースケースの振る舞いを検証していない
- スキップ: `docs/frontend_implementation_example.md` — ドキュメント更新
- スキップ: `packages/core/src/adapters/cloudflare/schema/userData.ts`, `packages/core/src/adapters/cloudflare/__tests__/migrationGate.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts`, `packages/core/src/adapters/cloudflare/search/__tests__/projection.integration.test.ts` — DDL / マイグレーションゲート / FTS5 external-content の物理形はアダプター・データ層の観点（`projection.ts` 本体だけは `postMemo` の同一トランザクション性の確認のため読んだ）

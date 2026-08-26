### General Review

ラウンド8（収束確認）。前ラウンドの結論を前提にせず、`plan.md` の AC-1〜AC-7・`spec/`・`CLAUDE.md` の規約を出発点に、差分 97 ファイルを横断で読み直した。加えて `pnpm typecheck` / `pnpm lint` / `pnpm format:check` / `pnpm test` を実測した。

#### Blockers

なし

#### Warnings

なし

#### シナリオの縦方向の成立確認

**S-TL-01（メモを投稿する）— 成立**

`TimelineBoard` の固定コンポーザー（`<form action={submit}>` + `useActionState`）→ `postMemoFn`（`createServerFn` + `errorResponseMiddleware` + `validateInput(postMemoSchema)`）→ `application/memo/postMemo`（`idGenerator.next()` で `memoId` を採番、`UserActor` を型で強制）→ `MemoGateway.postMemo` → `createMemoGateway` が `userDataStub(bindings, input.userId)` で DO を選択 → `UserDataDurableObject.postMemo` が `UserId.create` / `Memo.create`（= 入力検証の2点目）→ `runUnitOfWork((ctx) => { insert; insertRevision })`（同期コールバック）→ `createMemoRepository` が `memos` INSERT と `upsertSearchEntry` を同一 `transactionSync` で発行 → SQLite。復路は `MemoRowView`（プリミティブのみ）→ `toMemoView` で `Date` へ射影。

- 楽観挿入は `atHead` のときだけ、`posted` state + `useOptimistic` の二段で保持し、`list.seed !== seed` の再ベースで解放される（ADR-012）。失敗時は `setDraft(body)` で入力復帰し `posted` から id で除去。
- 空文字は送信ボタンの `disabled` とアクション冒頭の `body.trim().length === 0` で往復に出さず、値オブジェクト側でも `MemoBody.create` が `BusinessRuleError(MEMO_EMPTY_BODY)` を返す二重防御。
- エラー伝播: DO の `envelope` が `toSerialized()` を値エンベロープで返し、`callDurableObject` が再構築 → `errorResponseMiddleware` → `extractSerializedError` → `displayError`。`MemoErrorCode.EmptyBody` / `BodyTooLong` は `errorDisplay.ts` で日本語化済み（`errorDisplay.test.ts` が固定）。`instanceof` によるエラー判定はプロダクションコードに 1 件も無い（既存の負の対照テスト2件のみ）。

**S-TL-02（タイムラインを閲覧する）— 成立**

`/_app/index.tsx` の `validateSearch` → ローダーが `renderTimeline` の未解決 promise を転送 → `<Suspense fallback={<TimelineSkeleton/>}>` → `TimelineFeed`（RSC、`guardStreamedRender` 配下）→ `getTimeline` → `readTimelinePage` → `findTimelinePage`（`(posted_at, id)` 行値比較、`status = 'active'` リテラルで `memos_timeline_idx` に載る。`memoRepository.integration.test.ts` が `EXPLAIN QUERY PLAN` で固定）。クライアント島は `groupByDay` で日付見出しを組み、`IntersectionObserver` センチネル → `loadTimelineFn` → `getTimeline` で過去分を継ぎ足す。`appendPage` が `epoch` 不一致の遅延応答を捨てるので、絞り込み・ジャンプ中に返ってきたページが混ざらない。0件は `selectTimelineBody` が `empty`、追加読み込み中は末尾に `role="status"` のローディング行。

**S-TL-03（絞り込み・日付ジャンプ）— 成立**

`keyword` / `date` / `memoId` は URL 検索パラメータ（transport 境界 = `validateSearch`、`serverData` は経由しない）→ `toTimelineView` が排他の直和へ畳む → `TimelineFeed` が `showMemoInTimeline` / `jumpToDate` / `getTimeline` を出し分け → 各ゲートウェイ → DO → `findTimelineAround` / `findTimelinePage`。`keyword` は索引範囲内の `LIKE ... ESCAPE '\'`（FTS5 には寄せていない）。日付は UI が `endOfDay`（`Asia/Tokyo` の 23:59:59.999）を送り、`resolveAnchor` が「窓 `(at-DAY, at]` の最新 → 無ければ前後最近接（各側を窓の縁から測る／等距離は新しい側）」で解決する。UI 側の `dayJumpAnchor` は同じ距離式（`dayOpens = dayEnds - DAY_MS + 1`、strict `<` で新しい側優先）を使っており、両者の答えが一致することを確認した。0件は `noMatch` 表示＋解除導線。

#### 受け入れ基準の充足確認

| AC | 判定 |
|---|---|
| AC-1 | 充足（DOM-memo-007 は ADR-002 のとおり見送り） |
| AC-2 | 充足 |
| AC-3 | 充足 |
| AC-4 | 充足 |
| AC-5 | 充足 |
| AC-6 | 充足 |
| AC-7 | 充足 |

補足（判定の根拠のうち、実測したもの）:

- **AC-5**: `targetState` の3値がすべて画面で分岐する。`found` → `MemoEntry` の `aria-current` ハイライト＋`scrollIntoView({block:"center"})`、`trashed` / `notFound` → `fallbackToHead` が素のタイムラインを再読し `timelineNotice` が日本語で通知（`targetMemoId` は落とし、`targetState` だけ残す）。3値はエラーではなく状態として `ShowMemoInTimelineRpcView` に載っており、DO 側も例外を投げない。
- **AC-6**: `search_entries` / `search_fts` に SQL を発行しているのは `adapters/cloudflare/search/projection.ts` と DDL（`schema/userData.ts`）だけで、他はすべてテストの検証クエリである（全リポジトリ grep 済み）。`MemoRepository.insert` が同一 `transactionSync` で `upsertSearchEntry` を呼ぶ。削除は特殊コマンド構文 `INSERT INTO search_fts(search_fts, rowid, title, body) VALUES('delete', ?, ?, ?)` で旧値を渡す形。`postMemo.integration.test.ts` が (a) 投稿直後の `search_fts MATCH` ヒット、(b) `memo_revisions` を消して倒したときに `memos` / `search_entries` / `search_fts`（`indexedRowids` で索引単独に問う）の3点すべてが空、を固定している。DDL は `spec/database/index.md#search_entries` / `#search_fts` の物理形（`rowid INTEGER PRIMARY KEY`、`id` の一意性は名前つき索引、3索引、external-content + trigram）と一致。
- **AC-7**: 実測。`pnpm typecheck` 通過、`pnpm lint` 0 fixes、`pnpm format:check` 0 fixes、`pnpm test` は unit 46 files / 1145 tests、integration 23 files / 328 tests がすべて green。

#### CLAUDE.md 規約の確認（横断）

- **UoW の同期性**: `postMemo` / `readTimelinePage` / `readTimelineAroundDate` / `readTimelineAroundMemo` の `runUnitOfWork` コールバックはいずれも同期。`run(async …)` は型で拒否され、リポジトリ全体で `\.run\(async` / `runUnitOfWork\(async` は 1 件（既存の型エラー確認テスト）のみ。`run` の入れ子なし。
- **ドメインポートの同期契約**: `MemoRepository` の6メソッドはすべて値を返す（`Promise` なし）。`memoGateway` は application 層のポートであり、JSDoc が「ドメインポートではない」と明示。
- **入力検証の2点**: transport（`validateSearch` / `postMemoSchema` / `loadTimelineSchema`）と VO 構築（`MemoId` / `MemoBody` / `TimelineCursor` / `UserId` の DO 内再構築）。RPC 境界は3点目になっておらず、`rpc.ts` はプリミティブのみ。transport 側の `MEMO_BODY_MAX_LENGTH = 40_000` はドメイン上限を再掲せず DoS 天井として置かれ、その従属関係の限界が `schema.ts` の JSDoc と `progress.md` §8 に併記されている。
- **OCC**: 本スライスに OCC 条件付き更新は無く（`insert` は version 0 の初回書き込み）、握り潰しも無い。
- **広い try/catch**: `mapDbError`（アダプター→アプリケーションの翻訳）、DO の `envelope`、`Memo.reconstruct` の `RehydrationError` ラップ、サーバー関数境界、`guardStreamedRender` のみ。許された境界の内側。
- **コード内の弁明・経緯**: `TODO` / `FIXME` / レビュー経緯・「以前は」類の記述は memo / search / timeline のいずれのファイルにも残っていない（grep 0 件）。経緯は `.thread/2/adr.md` に閉じている。
- **`plan.md` のスコープ**: 越えた変更は見当たらない。`removeSearchEntry` / `rebuildSearchEntry` は呼び出し元を持たないが ADR-003 / 004 の宣言どおり。`docs/` の 2 ファイルの変更は本 PR が追加した参照実装・テストへの追随で、どちらも検証可能な主張（`vitest.config.do.ts` の `include` が `packages/core/src/adapters/cloudflare/**/*.integration.test.ts` を含み `miniflare.persist` を持たないこと、`EXPLAIN QUERY PLAN` を持つ adapters 配下のテストが 3 本であること）に書き換わっている — 両方とも現物を突き合わせて一致を確認した。
- **`.thread/2/*` と実装の整合**: `plan.md` / `steps.md` / `testing.md` / `adr.md` / `progress.md` に実装と矛盾する記述は見当たらない。ADR-006 が「規則1 は分岐としては働かない」と書いている点も、`resolveAnchor` の式（窓内なら古い側の距離が 0 以下、新しい側は必ず正）から実際に同値であることを確認した。

#### カバレッジ

確認:

- `.thread/2/adr.md`
- `.thread/2/plan.md`
- `.thread/2/progress.md`
- `.thread/2/steps.md`
- `.thread/2/testing.md`
- `.thread/2/review/triage-keys.md`（既出判定の参照のためのみ）
- `apps/web/app/components/timeline/MemoEntry/index.tsx`
- `apps/web/app/components/timeline/TimelineBoard/action.ts`
- `apps/web/app/components/timeline/TimelineBoard/index.tsx`
- `apps/web/app/components/timeline/TimelineFeed/index.tsx`
- `apps/web/app/components/timeline/TimelineSkeleton/index.tsx`
- `apps/web/app/components/timeline/format.ts`
- `apps/web/app/components/timeline/listState.ts`
- `apps/web/app/components/timeline/memoText.tsx`
- `apps/web/app/components/timeline/schema.ts`
- `apps/web/app/components/timeline/types.ts`
- `apps/web/app/components/timeline/__tests__/format.test.ts`
- `apps/web/app/components/timeline/__tests__/listShape.test.ts`
- `apps/web/app/components/timeline/__tests__/listState.test.ts`
- `apps/web/app/components/timeline/__tests__/memoText.test.ts`
- `apps/web/app/components/timeline/__tests__/schema.test.ts`
- `apps/web/app/presentation/errorDisplay.ts`
- `apps/web/app/presentation/__tests__/currentUser.test.ts`
- `apps/web/app/presentation/__tests__/errorDisplay.test.ts`
- `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts`
- `apps/web/app/presentation/__tests__/session.test.ts`
- `apps/web/app/routes/_app/index.tsx`
- `docs/frontend_implementation_example.md`
- `docs/runtime_cloudflare.md`
- `packages/core/src/adapters/cloudflare/memoGateway.ts`
- `packages/core/src/adapters/cloudflare/schema/userData.ts`
- `packages/core/src/adapters/cloudflare/unitOfWork.ts`
- `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`
- `packages/core/src/adapters/cloudflare/search/projection.ts`
- `packages/core/src/adapters/cloudflare/search/text.ts`
- `packages/core/src/adapters/cloudflare/search/__tests__/projection.integration.test.ts`
- `packages/core/src/adapters/cloudflare/stores/memoRepository.ts`
- `packages/core/src/adapters/cloudflare/stores/__tests__/memoRepository.integration.test.ts`
- `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts`
- `packages/core/src/adapters/cloudflare/__tests__/migrationGate.integration.test.ts`
- `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts`
- `packages/core/src/application/__tests__/fakes.ts`
- `packages/core/src/application/__tests__/fakes/fakeMemoGateway.ts`
- `packages/core/src/application/di/serverCloudflare.ts`
- `packages/core/src/application/di/types.ts`
- `packages/core/src/application/execution/unitOfWork.ts`
- `packages/core/src/application/identity/__tests__/helpers.ts`
- `packages/core/src/application/identity/__tests__/loginWithPassword.test.ts`
- `packages/core/src/application/identity/__tests__/logout.test.ts`
- `packages/core/src/application/memo/gateway.ts`
- `packages/core/src/application/memo/getTimeline.ts`
- `packages/core/src/application/memo/jumpToDate.ts`
- `packages/core/src/application/memo/postMemo.ts`
- `packages/core/src/application/memo/rpc.ts`
- `packages/core/src/application/memo/showMemoInTimeline.ts`
- `packages/core/src/application/memo/view.ts`
- `packages/core/src/application/memo/__tests__/helpers.ts`
- `packages/core/src/application/memo/__tests__/getTimeline.integration.test.ts`
- `packages/core/src/application/memo/__tests__/jumpToDate.integration.test.ts`
- `packages/core/src/application/memo/__tests__/postMemo.integration.test.ts`
- `packages/core/src/application/memo/__tests__/showMemoInTimeline.integration.test.ts`
- `packages/core/src/domain/memo/entity.ts`
- `packages/core/src/domain/memo/errorCode.ts`
- `packages/core/src/domain/memo/valueObject.ts`
- `packages/core/src/domain/memo/ports/memoRepository.ts`
- `packages/core/src/domain/memo/__tests__/entity.test.ts`
- `packages/core/src/domain/memo/__tests__/valueObject.test.ts`

スキップ:

- `.thread/2/review/`（`triage-keys.md` を除く 31 ファイル） — 指示によりレビュー対象外

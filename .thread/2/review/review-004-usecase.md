# レビュー R4 — Use Case 観点

## Use Case

### Blockers

なし

### Warnings

- **[W-001]** `jumpToDate` / `showMemoInTimeline` の `limit` 上限テストが、ページより短い fixture（3件）でしか検証していない。R3 で `getTimeline` にだけ「101件を seed して `limit: 100` が実際に 100 件返ること」を固定するケース（`getTimeline.integration.test.ts:248`「fills the page the caller asked for, and 50 when it asked for none」）が入り、そのコメント自身が理由を「fixture がページより小さいと、独自の上限で頭打ちにする実装でも緑になる」と書いている。同じ論理が `TC-jumpToDate-013`（`limit: 100` で最大 100 件）と `TC-showMemoInTimeline-010`（`limit: 100` で正常に返る）にもそのまま当てはまるが、この2件は3件 fixture のまま `Math.min(limit, 3)` を見ているだけで、`findTimelineAround` 側に 20 件程度の頭打ちを入れても全ケースが緑のままになる。`findTimelineAround` は `findTimelinePage` と `readSide` / `assertTimelineLimit` を共有しているので現状の実装は正しいが、退行を捕まえるのは共有部分ではなく `newerLimit = Math.floor((limit - 1) / 2)` / `olderLimit = limit - 1 - newerLimit` の予算配分であり、そこを大きい `limit` で押さえているテストは1件もない（`showMemoInTimeline.integration.test.ts:75` の「comes back short」は `limit: 5` で分割比を固定するが、3件を超える頭打ちは検出しない）。
  - 場所: `packages/core/src/application/memo/__tests__/jumpToDate.integration.test.ts:345-361` / `packages/core/src/application/memo/__tests__/showMemoInTimeline.integration.test.ts:202-220`
  - 理由: `spec/testcases/memo/jumpToDate.md` の `limit: 100 → 最大 100 件返る` という期待結果が、実効的なテストで守られていない。`getTimeline` 側だけがこの穴を塞いでいて非対称
  - 提案: どちらか一方でよいので、101件（または `limit` を確実に超える件数）を seed した上でアンカー中央から `limit: 100` を要求し、`items` の長さが 100 になることを固定する。`jumpToDate` 側に1ケース足せば `findTimelineAround` の予算配分は両ユースケース分まとめて押さえられる

### 備考（指摘ではない）

- `jumpToDate.ts:48-51` の `Number.isNaN(dateMs)` 検査は、DO 側 `toInstant`（`userDataDurableObject.ts:412`）と同じ条件を二重に持つ。CLAUDE.md「入力バリデーションは transport 境界と VO 構築の2点」に照らすとユースケース側は増えた点に見えるが、(a) `Date` は Invalid Date を型で表現できず静的型を信頼できない唯一の入力である、(b) 両者とも `ValidationError` を投げ越境の種類は変わらない、(c) JSDoc に理由が明記されている、の3点から現状維持で問題ないと判断した。修正を要さない
- `sourceDocuments` が常に `[]` であること、`DOM-memo-007` の不実装は plan / ADR-002 の裁定どおりで、指摘対象外として扱った
- `application/memo/postMemo.ts` + `userDataDurableObject.ts` の spec 処理フローとの2分割（`clock.now()` / `idGenerator.next()` の解決点、`PostMemoInput` に `userId` フィールドが無いこと）は Issue #89 で追跡中のため蒸し返していない

## 確認した内容

### 4ユースケースと `spec/usecases/memo.md` の突き合わせ

- `postMemo` — DTO・出力 `MemoView`・エラーケース（EmptyBody / BodyTooLong / DatabaseError）が一致。`actor: UserActor` に狭められており `AiClientActor` は型エラー。本体行・初版リビジョン・`search_entries` / `search_fts` が同一 `transactionSync`（`memoRepository.ts:403-427` の `insert` が `upsertSearchEntry` を内側で呼ぶ）
- `getTimeline` — `cursor` 既定 null / `direction` 既定 "older" / `limit` 既定 50 / `keyword` 既定 null、0件は `items: []`、`nextCursor` は同方向の続き。keyword は `LIKE ... ESCAPE '\'` の部分一致で FTS5 に寄せていない
- `jumpToDate` — `findTimelineAround({kind:"date"})` + 両方向カーソル、0件は両カーソル null。日付不正は `ValidationError`
- `showMemoInTimeline` — `findByIdIncludingTrashed` で3状態を判定し、trashed / notFound はエラーにせず空結果。`targetMemoId` は指定 ID をそのまま返す

### `spec/testcases/memo/` 全67件の突き合わせ

- **getTimeline 25件** — 001〜010 / 015〜025 を統合テストで直接被覆。011〜014（出典導線）は plan のスコープどおり「出典0件で `sourceDocuments: []`」まで（`getTimeline.integration.test.ts:48`）
- **jumpToDate 16件** — 001〜008 / 010〜016 を被覆。009 は出典導線で同上（同ファイル `:69`）
- **postMemo 13件** — 001 / 002 / 003 / 004+005 / 012 / 013 を統合、006 / 007 / 008 / 009 / 010 / 011 を `domain/memo/__tests__/valueObject.test.ts` のユニットで被覆（コードポイント10,000ちょうど・サロゲートペア10,000・10,001拒否まで含む）
- **showMemoInTimeline 13件** — 001〜005 / 007〜013 を被覆。006 は出典導線で同上（`showMemoInTimeline.integration.test.ts:52`）

### R3 追加・変更テストの実効性検証

- **TC-jumpToDate-014（seed なし）** — `findTimelineAround`（`memoRepository.ts:551-556`）は `assertTimelineLimit` が第一文で、アンカー解決の早期 return より前にある。空タイムラインでこのテストが `ValidationError` を要求する形は、検査順が入れ替われば赤になる。**実効的**
- **`showMemoInTimeline` の「端アンカーでページが埋まらない」件数固定** — `limit: 5` / 最新アンカーで `newerLimit = 2`・`olderLimit = 2`、実測3件（`[target, ids[1], ids[2]]`）。余りを他方へ回す実装変更が入れば赤になる。**実効的**（ただし W-001 のとおり、大きい `limit` での上限は押さえていない）
- **`postMemo` ロールバック検証の索引単独 probe** — `helpers.ts:161` の `indexedRowids` は join を通さず `SELECT rowid FROM search_fts WHERE search_fts MATCH ?` で引く。**空振り（常に `[]`）でないことを実測で確認した**: 同じ helper・同じ term（"巻き戻る"）で正常投稿後に問い合わせる一時テストを走らせ、`toHaveLength(1)` が通ることを確認した上で削除済み。したがって `postMemo.integration.test.ts:199` の `toEqual([])` は孤児索引項を実際に検出できる。**実効的**
- **transport 上限 40,000（`schema.ts:18`）** — `postMemoSchema` は UTF-16 コード単位で数えるため、非 BMP の 10,001 コードポイント（20,002 単位）を通し `MemoBody.create` の `BusinessRuleError(BodyTooLong)` に到達させる。`schema.test.ts:64-71` がこの通過を固定。ユースケース側の前提（本文検査はドメインの1点だけ）は壊れていない

### 規約チェック

- **UoW の同期性 / 入れ子** — memo の RPC 入口はすべて `durableObjectBase.ts:186` の `runUnitOfWork` 経由。渡すコールバックはすべて同期（`run<T>(fn: (ctx) => T extends Promise<unknown> ? never : T)` が `async` を型で拒否）。`run` の中から `run` を呼ぶ経路なし。`showMemoInTimeline` は1つの `run` の中で `findByIdIncludingTrashed` → `findTimelineAround` を連続実行しており、2回 `run` していない
- **OCC** — memo 経路に OCC 更新はまだ無く（`save` は #3）、リトライ・デコレーターも無い。`memoRepository.ts:52-67` の `mapDbError` は一意制約違反も `DatabaseError` に落とし、`ConflictError` を握り潰す経路が無い。UI 側の `retryLoad` / 投稿リトライはユーザー操作起点で自動リトライではない
- **入力バリデーション2点** — transport は route の `validateSearch(timelineSearchSchema)`・`renderTimeline` / `postMemoFn` / `loadTimelineFn` の `inputValidator`。2点目は DO 内の `UserId.create` / `MemoId.create` / `TimelineCursor.create` / `MemoBody.create` と `assertTimelineLimit` / `toInstant`。`serverData` 経路（`TimelineFeed`）に流れるのは検証済み URL 値とセッション由来 `userId` のみで、未検証の外部入力は通っていない
- **エラーの越境** — ドメインエラーはユースケース境界で再翻訳されていない（`mapDbError` は `isCodedError` を素通しする）。RPC は `envelope()` で `{ok:true|false}` の値エンベロープ。統合テストが実 DO 越しに `BusinessRuleError(MEMO_INVALID_CURSOR)` / `MEMO_INVALID_ID` / `ValidationError(INVALID_TIMELINE_LIMIT)` / `SystemError(DATABASE_ERROR)` を受け取っており、越境時の種別保存が実測で押さえられている
- **認可・テナント分離** — `userId` はセッション（`requireUserId()`）のみ由来。ペイロードから受けない。DO 名 = `userId` による構造的分離で、テナント越境は `TC-getTimeline-016` / `TC-jumpToDate-011` / `TC-showMemoInTimeline-009` が実 DO 2つで検証
- **機密情報** — memo 経路はイベントを発行せず、ログ出力もない。エラーメッセージに本文・ID 以外の秘匿値は載らない
- **パフォーマンス** — `limit` は transport と repository の両方で 1〜100、`keyword` 200文字、`cursor` 512文字で上限あり。`readSide` は `limit + 1` 件だけ読む。keyword 絞り込みが索引で解決されない点は plan が明示的に受容したトレードオフ
- **弁明・経緯コメントの残存** — memo 関連の実装・テスト全ファイルを `レビュー|指摘|R1|R2|R3|previously|used to|TODO|FIXME|XXX|HACK` で走査して0件

### 実行結果

- `pnpm test:integration` — 24 files / 330 tests passed（一時 probe を含む実行。probe 削除後の 23 files / 329 tests も passed、`git status` clean）

## カバレッジ

- 確認: `packages/core/src/application/memo/getTimeline.ts`, `packages/core/src/application/memo/jumpToDate.ts`, `packages/core/src/application/memo/postMemo.ts`, `packages/core/src/application/memo/showMemoInTimeline.ts`, `packages/core/src/application/memo/view.ts`, `packages/core/src/application/memo/gateway.ts`, `packages/core/src/application/memo/rpc.ts`, `packages/core/src/application/memo/__tests__/getTimeline.integration.test.ts`, `packages/core/src/application/memo/__tests__/jumpToDate.integration.test.ts`, `packages/core/src/application/memo/__tests__/postMemo.integration.test.ts`, `packages/core/src/application/memo/__tests__/showMemoInTimeline.integration.test.ts`, `packages/core/src/application/memo/__tests__/helpers.ts`, `packages/core/src/application/execution/unitOfWork.ts`, `packages/core/src/application/di/types.ts`, `packages/core/src/application/di/serverCloudflare.ts`, `packages/core/src/application/__tests__/fakes.ts`, `packages/core/src/application/__tests__/fakes/fakeMemoGateway.ts`, `packages/core/src/application/identity/__tests__/helpers.ts`, `packages/core/src/application/identity/__tests__/loginWithPassword.test.ts`, `packages/core/src/application/identity/__tests__/logout.test.ts`, `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`, `packages/core/src/adapters/cloudflare/memoGateway.ts`, `packages/core/src/adapters/cloudflare/stores/memoRepository.ts`, `packages/core/src/adapters/cloudflare/unitOfWork.ts`, `packages/core/src/adapters/cloudflare/search/projection.ts`, `packages/core/src/adapters/cloudflare/search/__tests__/projection.integration.test.ts`, `packages/core/src/adapters/cloudflare/schema/userData.ts`, `packages/core/src/domain/memo/__tests__/valueObject.test.ts`, `packages/core/src/domain/memo/__tests__/entity.test.ts`, `apps/web/app/components/timeline/schema.ts`, `apps/web/app/components/timeline/__tests__/schema.test.ts`, `apps/web/app/components/timeline/TimelineBoard/action.ts`, `apps/web/app/components/timeline/TimelineBoard/index.tsx`, `apps/web/app/components/timeline/TimelineFeed/index.tsx`, `apps/web/app/components/timeline/format.ts`, `apps/web/app/routes/_app/index.tsx`, `apps/web/app/presentation/errorDisplay.ts`, `.thread/2/plan.md`, `.thread/2/adr.md`
- スキップ: `.thread/2/review/**` — レビュー対象外（既出判定の照合にのみ使用）
- スキップ: `.thread/2/progress.md`, `.thread/2/steps.md`, `.thread/2/testing.md`, `docs/frontend_implementation_example.md`, `docs/runtime_cloudflare.md` — プロセス／ドキュメント成果物で Use Case 観点の判断材料にならない
- スキップ: `apps/web/app/components/timeline/MemoEntry/index.tsx`, `apps/web/app/components/timeline/TimelineSkeleton/index.tsx`, `apps/web/app/components/timeline/memoText.tsx`, `apps/web/app/components/timeline/listState.ts`, `apps/web/app/components/timeline/types.ts`, `apps/web/app/components/timeline/__tests__/format.test.ts`, `apps/web/app/components/timeline/__tests__/listShape.test.ts`, `apps/web/app/components/timeline/__tests__/listState.test.ts`, `apps/web/app/components/timeline/__tests__/memoText.test.ts` — 表示・リスト状態の描画関心で Frontend 観点の担当
- スキップ: `apps/web/app/presentation/__tests__/currentUser.test.ts`, `apps/web/app/presentation/__tests__/errorDisplay.test.ts`, `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts`, `apps/web/app/presentation/__tests__/session.test.ts` — presentation 層のテストで Frontend 観点の担当
- スキップ: `packages/core/src/adapters/cloudflare/search/text.ts`, `packages/core/src/adapters/cloudflare/stores/__tests__/memoRepository.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/migrationGate.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts` — スキーマ・索引・クエリプランの実装詳細で Infrastructure 観点の担当
- スキップ: `packages/core/src/domain/memo/entity.ts`, `packages/core/src/domain/memo/errorCode.ts`, `packages/core/src/domain/memo/valueObject.ts`, `packages/core/src/domain/memo/ports/memoRepository.ts` — ドメイン不変条件の設計で Domain 観点の担当（TC 突き合わせに必要な範囲だけ参照した）

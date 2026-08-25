# レビュー 002 — Use Case 観点

対象: PR #88 / ベース `main` / ラウンド2（ゼロベース）

## Use Case

### Blockers

なし。

4ユースケース（`postMemo` / `getTimeline` / `jumpToDate` / `showMemoInTimeline`）を `spec/usecases/memo.md` の処理フロー・入出力DTO・エラーケースと1件ずつ突き合わせ、`spec/testcases/memo/` の該当4ファイル（postMemo 13件 / getTimeline 25件 / jumpToDate 16件 / showMemoInTimeline 13件）の期待結果を実装とテストの両方に照合した。以下は検証済みで問題なし。

- **UoW の同期性**: memo 系の書き込み・読み取りはすべて `AsyncWorkDurableObject.runUnitOfWork` 経由で、コールバックに `async` / `await` は一つもない（`runUnitOfWork` の `T extends Promise<unknown> ? never : T` が型で拒否する）。`run` の入れ子もなし。`UserDataUnitOfWorkContext` に載ったのは同期の `MemoRepository` だけで、非同期ポートは載っていない。projection をコンテキストに置かず `MemoRepository.insert` の内側に閉じた判断（`application/execution/unitOfWork.ts` の JSDoc）も規約どおり
- **OCC**: 本スライスに `save` 経路がなく、リトライで握り潰している箇所はない
- **入力検証の2点**: transport は `timelineSearchSchema`（`validateSearch` と `renderTimeline` の `inputValidator` の両方に効いている）/ `postMemoSchema` / `loadTimelineSchema`。VO 構築は DO の RPC 入口（`MemoId.create` / `TimelineCursor.create` / `MemoBody.create` / `UserId.create`）。`serverData` に渡る `view` は `timelineSearchSchema` を通過済みの値だけで、未検証の外部入力は流れていない
- **エラーの越境**: ドメインエラーはユースケース境界で再翻訳されず素通りする（`MEMO_INVALID_CURSOR` / `MEMO_EMPTY_BODY` が統合テストで実際に届いている）。RPC は `envelope` の値エンベロープ。`mapDbError` の分岐順（`isCodedError` → `isRehydrationError` → `DatabaseError`）も、`ValidationError` を `DatabaseError` に潰さない形で正しい。`projection.ts` の `SystemError(DataIntegrityError)` も素の `Error` ではなくなっている
- **認可**: `userId` は `requireUserId()`（セッション）由来のみ。ペイロード・URL 由来の `userId` を受ける経路はない。テナント分離は DO 名の選択だけで成立しており、TC-getTimeline-016 / TC-jumpToDate-011 / TC-showMemoInTimeline-009 が実際に別 DO を立てて検証している
- **`resolveAnchor` の二段規則**: アンカー時刻の直前24時間（`at - posted_at < DAY_MS`）に active メモがあればその最新、無ければ前後最近接・等距離は新しい側。UI が JST の日の終端（23:59:59.999+09:00）を送るので窓は暦日と厳密に一致する（`at - DAY_MS < posted_at ≤ at` ⇔ その日）。TC-jumpToDate-001〜005 / 007 / 008 / 010 / 011 の期待結果を1件ずつ手で追い、強化後のテストが assert している着地メモ ID がすべて実装の返す ID と一致することを確認した（`limit: 1` に落として「常に最新を返す実装」を排除している点も含めて実効的）
- **`sourceDocuments: []`** と **DOM-memo-007 の見送り** は指摘対象外として扱った
- **スコープ逸脱**: `MemoRepository` は本スライス分（`insert` / `insertRevision` / `findById` / `findByIdIncludingTrashed` / `findTimelinePage` / `findTimelineAround`）に限定され、`save` / `listRevisions` / trash 系は入っていない。`removeSearchEntry` / `rebuildSearchEntry` は呼び出し元を持たない状態で置かれており、plan.md のスコープどおり

### Warnings

- **[W-001]** `limit` の上限（100）と既定値（50）が実効的に検証されていない
  - 場所: `packages/core/src/application/memo/__tests__/getTimeline.integration.test.ts:229-242`、`.../jumpToDate.integration.test.ts:237-253`、`.../showMemoInTimeline.integration.test.ts:184-202`
  - 理由: 上限のケースはいずれもフィクスチャが3件しかなく、期待値が `Math.min(limit, 3)` になっている。`limit: 100` を渡しても「100 が拒否されない」ことしか確かめておらず、TC-getTimeline-018 / TC-jumpToDate-013 / TC-showMemoInTimeline-010 の期待結果である「**最大 100 件返る**」は守られていない。内部で 50 に丸める実装でも全ケース緑のままになる。既定値も同様で、TC-getTimeline-001 の「`limit` 件（**既定 50**）」を固定するテストがなく、`DEFAULT_TIMELINE_LIMIT`（`getTimeline.ts:5`）を書き換えても全スイートが通る。この定数は `TimelineFeed` がシード読み取りと追加読み込みの両方に使う値なので、ズレると初期表示と継続読みのページサイズが食い違う
  - 提案: 101 件（または 51 件）のフィクスチャを1ケースだけ用意し、`limit: 100` で 100 件返ること・`limit` 未指定で 50 件返ることを直接 assert する。3ユースケース全部に足す必要はなく、`getTimeline` に1件ずつあれば `assertTimelineLimit` と `DEFAULT_TIMELINE_LIMIT` の双方が固定される

- **[W-002]** 「選択日に着地する」保証が2つのモジュールの合成に乗っているのに、合成を動かすテストがない
  - 場所: `apps/web/app/components/timeline/format.ts:92-99`（`endOfDay`）と `packages/core/src/adapters/cloudflare/stores/memoRepository.ts:341-380`（`resolveAnchor`）、合成点は `apps/web/app/components/timeline/TimelineFeed/index.tsx:96-107`
  - 理由: AC-4 の「日付指定でその位置へジャンプできる」は、UI が**日の終端**を送ることと、リポジトリの窓が**直前24時間**であることが噛み合って初めて成立する。ところが `format.test.ts` は `endOfDay` 単体を、`jumpToDate.integration.test.ts` は自前で作った終端インスタント（テストファイル内の `endOfDay(index)`、しかも UTC 基準の `BASE`）を使ってリポジトリ単体を、それぞれ別々に固定しているだけで、`TimelineFeed` を通る合成経路にはテストがない。片方だけを「日の始端を送る」に変えても両スイートは緑のまま、着地日だけが1日ずれる。ADR-006 自身が「両者を結び付ける型もテストも無い」と限界を明記しているので規約違反ではないが、本スライスの中心的な受け入れ基準がこの1本の未検証の継ぎ目に乗っている
  - 提案: `endOfDay("2026-07-22")` を実際に `jumpToDate` へ渡し、その日のメモに着地することを1ケースだけ統合テストで押さえる（`jumpToDate.integration.test.ts` からアプリ側の `endOfDay` を import できないなら、`TimelineFeed` の `readSeed` を切り出して直接叩く形でもよい）。難しければ最低限、テスト内の自前 `endOfDay` に「これは `format.ts#endOfDay` と同じ規則である」ことを型か定数で結ぶ

- **[W-003]** `spec/usecases/memo.md` と実装のズレが spec にも issue にも残っていない
  - 場所: `packages/core/src/application/memo/postMemo.ts:5-18`、`packages/core/src/adapters/cloudflare/userDataDurableObject.ts:263-281`
  - 理由: (1) 共通事項の「now / id: **ユースケース冒頭で** `container.clock.now()` / `container.idGenerator.next()` により解決する」に対し、実装は `id` だけをユースケースで解決し、`now` は DO 側の `this.config.clock` で解決している。(2) postMemo の入力DTO表は `userId` と `actor` を別フィールドとして持つが、実装の `PostMemoInput` は `body` と `actor` だけで、`userId` は `actor.userId` に畳まれている（他の3ユースケースは `userId: string` を持つので、memo 内でも形が揃っていない）。どちらも設計判断として妥当で JSDoc / ADR-001 に理由が書かれているが、`.thread/2/adr.md` は本 Issue 限りの作業記録であって spec でも issue でもない。CLAUDE.md は「ドキュメントに書かれた規則にコードが追いついていない箇所は、閉じるか issue で追跡する。docs に記録してはならない」と定めており、いま spec 側は実装と違うことを言い続けている
  - 提案: 完了時に `spec/usecases/memo.md` の共通事項（`now` の解決点）と postMemo の入力DTO表を実装へ揃えるか、`spec-sync` 相当の追随を issue として起票して plan.md / Issue #2 のコメントから参照する

### カバレッジ

- 確認: `.thread/2/plan.md`, `.thread/2/adr.md`
- 確認: `packages/core/src/application/memo/postMemo.ts`, `packages/core/src/application/memo/getTimeline.ts`, `packages/core/src/application/memo/jumpToDate.ts`, `packages/core/src/application/memo/showMemoInTimeline.ts`, `packages/core/src/application/memo/gateway.ts`, `packages/core/src/application/memo/rpc.ts`, `packages/core/src/application/memo/view.ts`
- 確認: `packages/core/src/application/memo/__tests__/helpers.ts`, `packages/core/src/application/memo/__tests__/postMemo.integration.test.ts`, `packages/core/src/application/memo/__tests__/getTimeline.integration.test.ts`, `packages/core/src/application/memo/__tests__/jumpToDate.integration.test.ts`, `packages/core/src/application/memo/__tests__/showMemoInTimeline.integration.test.ts`
- 確認: `packages/core/src/application/di/types.ts`, `packages/core/src/application/di/serverCloudflare.ts`, `packages/core/src/application/execution/unitOfWork.ts`, `packages/core/src/application/__tests__/fakes.ts`, `packages/core/src/application/__tests__/fakes/fakeMemoGateway.ts`, `packages/core/src/application/identity/__tests__/helpers.ts`
- 確認: `packages/core/src/adapters/cloudflare/memoGateway.ts`, `packages/core/src/adapters/cloudflare/stores/memoRepository.ts`, `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`, `packages/core/src/adapters/cloudflare/unitOfWork.ts`, `packages/core/src/adapters/cloudflare/search/projection.ts`
- 確認: `packages/core/src/domain/memo/ports/memoRepository.ts`, `packages/core/src/domain/memo/valueObject.ts`
- 確認: `packages/core/src/adapters/cloudflare/stores/__tests__/memoRepository.integration.test.ts`, `packages/core/src/adapters/cloudflare/search/__tests__/projection.integration.test.ts`, `packages/core/src/domain/memo/__tests__/valueObject.test.ts`, `packages/core/src/domain/memo/__tests__/entity.test.ts`（TC 対応の確認のためテスト名と該当箇所のみ）
- 確認: `apps/web/app/routes/_app/index.tsx`, `apps/web/app/components/timeline/schema.ts`, `apps/web/app/components/timeline/TimelineBoard/action.ts`, `apps/web/app/components/timeline/TimelineFeed/index.tsx`, `apps/web/app/components/timeline/TimelineBoard/index.tsx`, `apps/web/app/components/timeline/format.ts`, `apps/web/app/components/timeline/memoText.tsx`, `apps/web/app/presentation/errorDisplay.ts`
- 確認: `apps/web/app/components/timeline/__tests__/format.test.ts`, `apps/web/app/components/timeline/__tests__/listShape.test.ts`（日付ジャンプの着地規則に関わる部分のみ）
- 確認: `packages/core/src/application/identity/__tests__/loginWithPassword.test.ts`, `packages/core/src/application/identity/__tests__/logout.test.ts`, `apps/web/app/presentation/__tests__/currentUser.test.ts`, `apps/web/app/presentation/__tests__/session.test.ts`, `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts`（`trippingMemoGateway` の配線確認のみ）
- スキップ: `.thread/2/review/` 配下（review-001-*.md / review-001.md / triage.md / triage-keys.md） — レビューの中間成果物で対象外
- スキップ: `.thread/2/progress.md`, `.thread/2/steps.md`, `.thread/2/testing.md` — 進行管理・手動テストの記録で Use Case 観点の判断材料にならない
- スキップ: `packages/core/src/domain/memo/entity.ts`, `packages/core/src/domain/memo/errorCode.ts` — Domain 観点の担当（ポート契約と VO のみ本観点で確認）
- スキップ: `packages/core/src/adapters/cloudflare/schema/userData.ts`, `packages/core/src/adapters/cloudflare/search/text.ts`, `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/migrationGate.integration.test.ts` — DDL・マイグレーション・正規化で Infrastructure 観点の担当
- スキップ: `apps/web/app/components/timeline/MemoEntry/index.tsx`, `apps/web/app/components/timeline/TimelineSkeleton/index.tsx`, `apps/web/app/components/timeline/types.ts`, `apps/web/app/components/timeline/__tests__/memoText.test.ts`, `apps/web/app/components/timeline/__tests__/schema.test.ts` — 表示・UI 状態で Frontend 観点の担当
- スキップ: `apps/web/app/presentation/__tests__/errorDisplay.test.ts` — 文言テストで Frontend 観点の担当
- スキップ: `docs/frontend_implementation_example.md` — ドキュメント観点の担当

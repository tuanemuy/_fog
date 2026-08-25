# レビュー #005 — Use Case 観点

**PR:** #88 / **ベース:** main / **ラウンド:** 5（ゼロベース）

## Use Case

### Blockers

なし。

### Warnings

なし。

### 検証したこと（要点）

- **spec/usecases/memo.md の処理フローとの一致** — 4ユースケースとも一致する。spec が 1 関数で書いている処理フローは ADR-001 のとおり「DO の RPC 入口（VO 再構築・ドメイン遷移・UoW）＋ application 層（往路のオーケストレーションと DTO 射影）」の 2 ファイルに分かれているが、**手順そのものは欠けていない**。
  - postMemo: `clock.now()`（DO 側） / `idGenerator.next()`（application 側、`postMemo.ts:43`）→ `Memo.create` → 1 つの `runUnitOfWork` で `insert` / `insertRevision`（`insert` の中で projection）→ `toMemoView`。spec の 1〜4 と 1 対 1。
  - getTimeline / jumpToDate / showMemoInTimeline: spec 手順 2〜3（knowledge 側の逆引き）は plan.md のスコープどおり未配線で、`toTimelineItemView` が `sourceDocuments: []` を返す。**これは裁定済みなので指摘しない。**
  - showMemoInTimeline は spec 手順 1（`findByIdIncludingTrashed` で 3 状態を判定）→ 手順 2（`findTimelineAround({kind:"memo"}, {keyword: null})`）の順序どおり（`userDataDurableObject.ts:342-355`）。
- **UnitOfWork の同期性** — memo 経路の `runUnitOfWork` 呼び出しは 4 箇所（`userDataDurableObject.ts:276, 291, 312, 342`）と fixture の `helpers.ts:77`。**すべてコールバックが同期**で、`run` の中から `run` を呼ぶ経路は無い。`readTimelineAroundMemo` は 1 つの `run` の中で `findByIdIncludingTrashed` → `findTimelineAround` を続けており、2 回に割っていない。
- **OCC** — memo スライスに `UPDATE` は 1 本も無く（`insert` / `insertRevision` のみ）、リトライデコレーターも存在しない。握り潰しは無い。
- **入力検証の 2 点** — transport は `validateSearch: timelineSearchSchema.parse`（`routes/_app/index.tsx:29`）と `inputValidator(validateInput(...))`（`renderTimeline` / `postMemoFn` / `loadTimelineFn`）。VO 構築は DO の RPC 入口（`UserId.create` / `MemoId.create` / `TimelineCursor.create` / `MemoBody.create`）。`serverData` 経由（`TimelineFeed`）に流れるのは `timelineSearchSchema` を通過後 `toTimelineView` で畳んだ内部値だけで、未検証の外部入力は通っていない。`userId` はどの経路も `requireUserId()` 由来。
- **`limit` の検証点** — `assertTimelineLimit` が唯一の判定で、`findTimelinePage` / `findTimelineAround` の先頭と、`readTimelineAroundMemo` の「アンカー解決より前」に置かれている。**不在ターゲット・空タイムラインでも範囲外 limit が通らない**ことをテストが両方で固定（TC-showMemoInTimeline-011 / TC-jumpToDate-014）。
- **エラーの越境** — ドメインエラーはユースケース境界で再翻訳されていない。`mapDbError` は `isCodedError` を素通しし、`RehydrationError` だけを `SystemError(DataIntegrityError)` へ変換する（アダプター→アプリケーションの正規の翻訳）。RPC は `envelope()` の値エンベロープで返り、`callDurableObject` が復元する。デコード不能カーソル＝アダプター境界の `ValidationError`、空カーソル＝VO の `BusinessRuleError(InvalidCursor)` という層の分離は TC-022 / 024 が別ケースで固定。
- **コード内の弁明・経緯** — memo スライスの変更ファイル内に「レビュー指摘への弁明」「修正前はこうだった」の類は残っていない。JSDoc はいずれも WHY / 不変条件 / 明示された Limit で、`.thread/2/adr.md` への参照は既存コード（`.thread/1/adr.md` / `.thread/51/adr.md`）と同じ作法。
- **テスト実行** — `pnpm test:unit` 1140 passed / 46 files、`pnpm test:integration` 328 passed / 23 files。いずれも緑（実行して確認）。

## TC カバレッジ照合

**67 / 67 が実効的なテストで守られている。**

`it` 名や直近コメントに TC 番号が書かれているものに加え、`it.each` のタイトルで `TC-xxx-009 / 010` のようにまとめて名乗っているケースも 1 件ずつ突き合わせた。

### getTimeline（25 / 25）

| TC | 状態 | 守っているテスト |
|---|---|---|
| 001 | 守られている | `getTimeline.integration.test.ts` "reads the newest page…" ＋ "fills the page the caller asked for…"（既定 50 を 101 件フィクスチャで実測） |
| 002 | 守られている | "continues into the past…"（重複・欠落なしを連結で比較） |
| 003 | 守られている | "reads back towards the present…"（`ids.slice(2,5)` と非 null カーソル） |
| 004 | 守られている | "reports the far end of the past…" |
| 005 | 守られている | "reports the far end of the present…" |
| 006 | 守られている | "orders memos posted in the same instant stably…"（同一 `postedAt` 6 件をページ跨ぎで連結比較） |
| 007 | 守られている | "filters by a substring of the body" |
| 008 | 守られている | "treats a blank keyword as no filter at all" |
| 009 | 守られている | `it.each` "answers with an empty page rather than an error for %s" の第1行 |
| 010 | 守られている | 同 `it.each` の第2行（空タイムライン） |
| 011 | 守られている | "reads the newest page…" の `sourceDocuments` が `[]`（plan.md のスコープ＝出典 0 件） |
| 012 | 守られている | 同上（出典 0 件では 011 と区別不能。plan.md のスコープどおり） |
| 013 | 守られている | 同上 |
| 014 | 守られている | 同上 |
| 015 | 守られている | "leaves trashed memos out of the timeline" |
| 016 | 守られている | "cannot see another account's memos"（別 DO を実際に 2 つ立てている） |
| 017 | 守られている | `it.each` "accepts %s of the page size" 第1行 |
| 018 | 守られている | 同 `it.each` 第2行 ＋ 101 件フィクスチャで `limit:100` が実際に 100 件埋まることを確認 |
| 019 | 守られている | `it.each` "refuses a page size %s" 第1行（`INVALID_TIMELINE_LIMIT`） |
| 020 | 守られている | 同 `it.each` 第2行 |
| 021 | 守られている | 同 `it.each` 第3行（`1.5`） |
| 022 | 守られている | "refuses a cursor it cannot decode"（`ValidationError`） |
| 023 | 守られている | "refuses to read towards the present without a position" |
| 024 | 守られている | "refuses an empty cursor as a broken invariant"（`BusinessRuleError(MEMO_INVALID_CURSOR)`）＋ `valueObject.test.ts` の VO 側 |
| 025 | 守られている | "surfaces a storage failure as a system error"（`memos` を実際に RENAME） |

### jumpToDate（16 / 16）

| TC | 状態 | 守っているテスト |
|---|---|---|
| 001 | 守られている | "lands on the day and hands back a cursor for each direction"（アンカーがページ中央） |
| 002 | 守られている | "continues in both directions from where it landed"（`getTimeline` へ実際に接続） |
| 003 | 守られている | 5 件（"prefers the chosen day…" / "falls back to the nearest memo…" / "measures the fallback from the day…" / "takes the newer memo when each is a millisecond outside the day" / "draws the day's edge…" / "lands on the display-zone day the screen picked"）。`limit:1` に落として「常に最新を返す実装」を排除している |
| 004 | 守られている | "lands on the oldest memo for a date before every one" |
| 005 | 守られている | "lands on the newest memo for a date after every one" |
| 006 | 守られている | "answers an empty timeline with nothing rather than an error" |
| 007 | 守られている | "stays inside the filter when jumping while filtered" |
| 008 | 守られている | "answers nothing when the filter matches nothing" |
| 009 | 守られている | 001 の `sourceDocuments` が `[]`（plan.md のスコープ） |
| 010 | 守られている | "leaves trashed memos out of the page it lands on" |
| 011 | 守られている | "lands on the caller's own nearest memo, never another account's" |
| 012 | 守られている | "accepts the lower bound of the page size" |
| 013 | 守られている | "accepts the upper bound of the page size and fills it"（101 件フィクスチャで 100 件・アンカー位置 49 を実測） |
| 014 | 守られている | `it.each` "refuses a page size %s"（空タイムラインで投げることでアンカー解決前の検査を固定） |
| 015 | 守られている | "refuses an invalid date"（`INVALID_DATE`） |
| 016 | 守られている | "surfaces a storage failure as a system error" |

### postMemo（13 / 13）

| TC | 状態 | 守っているテスト |
|---|---|---|
| 001 | 守られている | "returns the posted memo at version 0…"（`latestRevisionNumber:1` / `version:0` / `postedAt == updatedAt` / `clock.now()` 以降） |
| 002 | 守られている | "records the first revision in the same unit of work"（`memo_revisions` の全列を照合）＋ `entity.test.ts` |
| 003 | 守られている | "makes the memo findable through the index immediately after posting"（**発行された文ではなく検索が引けることを検証**。`search_entries` の各列も照合） |
| 004 | 守られている | "stores the body as typed, padding included" ＋ `valueObject.test.ts` "keeps surrounding whitespace…" |
| 005 | 守られている | 同上（改行・Markdown 記法込み）＋ `valueObject.test.ts` "stores newlines and Markdown notation verbatim" |
| 006 | 守られている | `valueObject.test.ts` "accepts a single character" |
| 007 | 守られている | `valueObject.test.ts` "accepts exactly 10,000 code points" |
| 008 | 守られている | `valueObject.test.ts` "refuses 10,001 code points" ＋ 統合の `it.each` 第3行（`MEMO_BODY_TOO_LONG` かつ `memos` / `search_entries` が 0 行） |
| 009 | 守られている | 統合 `it.each` 第1行（空文字）＋ `valueObject.test.ts` `it.each` |
| 010 | 守られている | 統合 `it.each` 第2行（空白のみ）＋ `valueObject.test.ts` の "spaces" / "newlines" |
| 011 | 守られている | `valueObject.test.ts` "counts a surrogate pair as one character"（10,000 CP = 20,000 UTF-16 単位）＋ `schema.test.ts` が transport 天井 40,000 で 10,001 CP の絵文字本文を通すことを固定 |
| 012 | 守られている | "keeps two identical bodies as two memos"（2 行・索引も 2 件） |
| 013 | 守られている | "rolls the memo, the revision and the index entry back together"（`memo_revisions` を落として 2 文目で倒し、`memos` / `search_entries` / `search_fts` の 3 点が空。索引は `indexedRowids` で**単独問い合わせ**しており、孤児タームを見逃さない） |

### showMemoInTimeline（13 / 13）

| TC | 状態 | 守っているテスト |
|---|---|---|
| 001 | 守られている | "returns the target in the middle of its page" |
| 002 | 守られている | "reports the newest end with no cursor towards the present" ＋ "comes back short when the target is at the newest end" |
| 003 | 守られている | "reports the oldest end with no cursor towards the past" |
| 004 | 守られている | "returns the only memo alone, with neither cursor" |
| 005 | 守られている | "continues in both directions from the target" |
| 006 | 守られている | 001 の `sourceDocuments` が `[]`（plan.md のスコープ） |
| 007 | 守られている | "reports a trashed target without raising"（戻り値全体を `toEqual` で固定） |
| 008 | 守られている | "reports a target that is not there without raising" |
| 009 | 守られている | "reports another account's memo as absent"（実在する他ユーザーのメモ ID） |
| 010 | 守られている | "accepts the lower bound…" ＋ "accepts the upper bound of the page size and fills it"（101 件フィクスチャ） |
| 011 | 守られている | `it.each` "refuses a page size %s even for an absent target" |
| 012 | 守られている | "refuses an empty memo id"（`MEMO_INVALID_ID`） |
| 013 | 守られている | "surfaces a storage failure as a system error" |

## 受け入れ基準

| AC | 判定 | 根拠 |
|---|---|---|
| AC-1 | 満たす（DOM-memo-007 は裁定どおり見送り） | memo 側のユースケース・ポート・アダプター・DO 入口がすべて実装済み。スタブ・仮実装は見当たらない |
| AC-2 | 満たす | `postMemoFn` → `postMemo` → DO。`useActionState` + `useOptimistic` + `router.invalidate()` の三層。失敗時は `setDraft(body)` で入力復帰し、楽観行を取り消してエラーを出す。空文字はクライアントで短絡し、直接 POST でも `postMemoSchema` / `MemoBody` の二重で拒否される |
| AC-3 | 満たす | `getTimeline` の両方向ページング、`groupByDay`、`TimelineSkeleton`、0 件・追加読み込み中の分岐 |
| AC-4 | 満たす | `keyword` は索引範囲内の `LIKE`（FTS5 に寄せていない）。日付ジャンプは 24 時間窓＋前後最近接の二段規則で、`limit:1` に落としたテストが規則を固定 |
| AC-5 | 満たす | `targetState` 3 値が `readSeed` で分岐し、`trashed` / `notFound` は `fallbackToHead` で通常タイムラインへ落ちる。状態は保持して案内を出す |
| AC-6 | 満たす | `MemoRepository.insert` が本体行と同じ `transactionSync` で `upsertSearchEntry` を呼ぶ唯一の書き込み点。TC-postMemo-003 / 013 が「検索で引ける」「3 点とも残らない」を実測 |
| AC-7 | 満たす（テスト部分を実行確認） | `pnpm test:unit` 1140 passed / `pnpm test:integration` 328 passed |

## カバレッジ

- 確認: `packages/core/src/application/memo/getTimeline.ts`, `packages/core/src/application/memo/jumpToDate.ts`, `packages/core/src/application/memo/postMemo.ts`, `packages/core/src/application/memo/showMemoInTimeline.ts`, `packages/core/src/application/memo/gateway.ts`, `packages/core/src/application/memo/rpc.ts`, `packages/core/src/application/memo/view.ts`, `packages/core/src/application/memo/__tests__/getTimeline.integration.test.ts`, `packages/core/src/application/memo/__tests__/jumpToDate.integration.test.ts`, `packages/core/src/application/memo/__tests__/postMemo.integration.test.ts`, `packages/core/src/application/memo/__tests__/showMemoInTimeline.integration.test.ts`, `packages/core/src/application/memo/__tests__/helpers.ts`, `packages/core/src/application/di/types.ts`, `packages/core/src/application/di/serverCloudflare.ts`, `packages/core/src/application/execution/unitOfWork.ts`, `packages/core/src/application/__tests__/fakes/fakeMemoGateway.ts`, `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`, `packages/core/src/adapters/cloudflare/memoGateway.ts`, `packages/core/src/adapters/cloudflare/stores/memoRepository.ts`, `packages/core/src/adapters/cloudflare/search/projection.ts`, `packages/core/src/domain/memo/ports/memoRepository.ts`, `packages/core/src/domain/memo/__tests__/valueObject.test.ts`, `packages/core/src/domain/memo/__tests__/entity.test.ts`, `apps/web/app/routes/_app/index.tsx`, `apps/web/app/components/timeline/TimelineBoard/action.ts`, `apps/web/app/components/timeline/TimelineBoard/index.tsx`, `apps/web/app/components/timeline/TimelineFeed/index.tsx`, `apps/web/app/components/timeline/schema.ts`, `apps/web/app/components/timeline/listState.ts`, `apps/web/app/components/timeline/__tests__/schema.test.ts`
- スキップ: `.thread/2/review/` 配下 — レビュー成果物（対象外の指示）
- スキップ: `.thread/2/adr.md`, `.thread/2/plan.md`, `.thread/2/progress.md`, `.thread/2/steps.md`, `.thread/2/testing.md` — 契約・裁定の参照元として読んだが、レビュー対象の実装ではない
- スキップ: `docs/frontend_implementation_example.md`, `docs/runtime_cloudflare.md` — ドキュメント。Frontend / Infrastructure 観点の持ち分
- スキップ: `packages/core/src/domain/memo/entity.ts`, `valueObject.ts`, `errorCode.ts` — Domain 観点の持ち分（ユースケースから見た契約面は `ports/memoRepository.ts` と VO テストで確認済み）
- スキップ: `packages/core/src/adapters/cloudflare/schema/userData.ts`, `search/text.ts`, `unitOfWork.ts`, `__tests__/durableObject.integration.test.ts`, `__tests__/migrationGate.integration.test.ts`, `__tests__/schema.integration.test.ts`, `search/__tests__/projection.integration.test.ts`, `stores/__tests__/memoRepository.integration.test.ts` — Infrastructure 観点の持ち分（TC-postMemo-003 / 013 に関わる部分だけ確認済み）
- スキップ: `apps/web/app/components/timeline/MemoEntry/index.tsx`, `TimelineSkeleton/index.tsx`, `format.ts`, `memoText.tsx`, `types.ts`, `__tests__/format.test.ts`, `__tests__/listShape.test.ts`, `__tests__/listState.test.ts`, `__tests__/memoText.test.ts` — 描画・整形。Frontend 観点の持ち分
- スキップ: `apps/web/app/presentation/errorDisplay.ts`, `__tests__/errorDisplay.test.ts`, `__tests__/errorResponseMiddleware.test.ts`, `__tests__/session.test.ts`, `__tests__/currentUser.test.ts` — 表示・横断関心。`MEMO_EMPTY_BODY` の文言対応だけ確認
- スキップ: `packages/core/src/application/__tests__/fakes.ts`, `packages/core/src/application/identity/__tests__/helpers.ts`, `loginWithPassword.test.ts`, `logout.test.ts` — `trippingMemoGateway` への差し替えのみで、memo ユースケースの契約に影響しない

### 補足（指摘ではない）

`apps/web/app/components/timeline/schema.ts` の JSDoc は「本文の意味のある規則（非空・10,000 コードポイント）は `MemoBody` の持ち分で、ここで再掲しない」と書く一方、`postMemoSchema` は `.min(1)` を持つ。ただし (1) クライアントが `body.trim().length === 0` で短絡するためこの分岐は自前 UI からは到達不能、(2) 直接 POST された場合も `errorDisplay.ts` の `MEMO_EMPTY_BODY` 対応文言と `.min(1)` のメッセージが同一（「メモを入力してください」）で、ユーザーから見た答えは分岐しない、(3) JSDoc が実際に守らせている保証（10,001 コードポイントの本文が `MemoBody` まで届くこと）は `schema.test.ts` が固定している。再現する誤動作も AC・spec との食い違いも無いため Warning には挙げない。

# レビュー 003 — Use Case 観点

対象: PR #88 / ベース `main` / 契約 `.thread/2/plan.md`
差分: `2-round-003.diff`（ラウンド3・ゼロベース）

## Use Case

### Blockers

なし。

4ユースケース（postMemo / getTimeline / jumpToDate / showMemoInTimeline）は `spec/usecases/memo.md` の処理フローと一致している。ADR-001 による「DO の RPC 入口が UoW とドメイン遷移を持つ」分割は既出（Issue #89 で追跡中）につき扱わない。以下は確認できた不変条件。

- `UnitOfWorkProvider.run` のコールバックは 4 箇所（`postMemo` / `readTimelinePage` / `readTimelineAroundDate` / `readTimelineAroundMemo`）とも完全同期。`run` の入れ子なし。`UserDataUnitOfWorkContext` に載ったのは同期ポートの `MemoRepository` のみで、projection は意図的にコンテキストへ載せていない（`execution/unitOfWork.ts` の JSDoc が理由を明記）
- OCC 競合のリトライは 1 箇所も無い。`insert` は version 0 の初回挿入で OCC トークンを取らない
- 入力バリデーションは transport（`validateSearch` / `inputValidator`）と VO 構築の 2 点。`serverData` 経由の `loadPage` / `loadAroundDate` / `loadAroundMemo` に渡る `keyword` / `date` / `memoId` はすべて `timelineSearchSchema` を通過済みの値で、未検証の外部入力は通していない
- DO 入口の `dateMs` 検証（`ValidationError("INVALID_RPC_INPUT")`）は「RPC ホップは3点目ではない」と矛盾しない。`dateMs` は VO を持たない唯一の memo RPC 入力で、不正値が `NULL` にバインドされて**空ページとして黙って成功する**（例外が上がらない）。VO 再構築で拾えない以上、境界での防御は妥当。かつ `Date` 由来の不正値は必ず `getTime() === NaN` になるため、Web 経路からは `jumpToDate` の `INVALID_DATE`（TC-jumpToDate-015 が要求）が先に立ち、コード衝突は起きない
- ドメインエラーはユースケース境界で再翻訳されていない（`MemoBody` の `BusinessRuleError` がそのまま transport まで届き、`errorDisplay.ts` が `kind: "business"` + code で文言化）。RPC 境界は `envelope()` の値エンベロープ、request 側は `callDurableObject` で復元
- テナント分離は `userDataStub(bindings, userId)` によるスタブ選択のみ。`memoRepository.ts` に `user_id` 述語は 1 つも無く、忘れられる述語が存在しない
- `sourceDocuments: []` は `toTimelineItemView` の唯一の姿として固定され、3 ユースケースの統合テストが各 1 件ずつ観測している（`view.ts` の Limit 記述つき）

`spec/testcases/memo/` の 67 件は、実効的なテストに落ちていることを 1 件ずつ突き合わせて確認した（下記「テストケース突き合わせ」）。

### Warnings

- **[W-001]** `findTimelineAround` はアンカーが両端にあるとき片側の予算を再配分せず、ページが半分しか埋まらない。境界値の TC がその件数を 1 つも固定していない
  - 場所: `packages/core/src/adapters/cloudflare/stores/memoRepository.ts:547-551`
  - 理由: `newerLimit = floor((limit-1)/2)` / `olderLimit = limit-1-newerLimit` は固定配分で、片側が枯れても残りが他方へ回らない。既定 `limit: 50` で最新メモへ `showMemoInTimeline` すると 26 件、最古なら 25 件しか返らない。日付ジャンプも同じで、「今日へジャンプ」は実質的に半ページで着地する。仕様は「最大 N 件」としか書いていないので契約違反ではないが、**TC-showMemoInTimeline-002 / 003（先頭・末尾）と TC-jumpToDate-004 / 005（範囲外の過去・未来）はまさにこの配置を突く境界値ケースなのに、対応するテストはカーソルの `null` と先頭/末尾の ID しか見ていない**（`showMemoInTimeline.integration.test.ts:1367-1396`、`jumpToDate.integration.test.ts` の 004 / 005 は `limit: 1`）。配分ロジックが壊れても、あるいは意図的に再配分へ変えても、テストは緑のまま
  - 提案: 挙動を変えないなら「アンカーが端にあるときはページが埋まらない」を `findTimelineAround` の JSDoc に Limit として 1 文で明記し、`limit: 5`・メモ 10 件・アンカー最新 で `items.length === 3` を固定するテストを 1 件足す（意図を固定すれば再配分への変更もレビュー対象になる）。埋めるべきだと判断するなら、片側の不足分を他方へ回してから件数を固定する

- **[W-002]** `jumpToDate` の `limit` 検査が「アンカー解決より前」であることを固定するテストが無い。同じ懸念を `showMemoInTimeline` 側は明示的に固定している
  - 場所: `packages/core/src/application/memo/__tests__/jumpToDate.integration.test.ts:344`（`refuses a page size %s (TC-jumpToDate-014)`）
  - 理由: このケースは `seedTimeline(userId, series(2))` でメモを 2 件置いてから `limit: 0 / 101` を投げているため、`assertTimelineLimit` が `resolveAnchor` の後（`anchorRow === null` の早期 return より後）へ移動しても緑のままになる。その状態では「空のタイムライン」「keyword が 1 件も一致しない」で `limit: 0` を投げると `ValidationError` ではなく空ページが返り、TC-jumpToDate-014 が守ろうとしたものが抜ける。`showMemoInTimeline` 側は同じ穴を `refuses a page size %s even for an absent target (TC-showMemoInTimeline-011)` で明示的に塞いでおり（`memoId: "memo-does-not-exist"` で投げている）、`getTimeline` 側も `withAccount()` 直後の空タイムラインで投げている。jumpToDate だけが対称性を欠く
  - 提案: `refuses a page size` のフィクスチャからシードを外す（空タイムラインで投げる）か、`keyword: "一致しない語"` を添えた 1 ケースを足す

- **[W-003]** ソース中の `(ADR-006)` 参照が、リポジトリに実在する `spec/adr/006-memo-fulltext-update.md`（メモの更新は全文置換のみ）と番号衝突している
  - 場所: `packages/core/src/application/memo/jumpToDate.ts:14`、`packages/core/src/application/memo/rpc.ts:65`
  - 理由: 意図している参照先は `.thread/2/adr.md#ADR-006`（日付ジャンプのアンカー規則）だが、`spec/adr/` には別主題の ADR-006 が既にある。`grep ADR-006` で辿った読者は「全文置換」の ADR に着地し、24 時間窓の根拠を見つけられない。しかも `.thread/2/` は Issue ローカルの作業材料であり、`packages/core` の恒久的な JSDoc から番号だけで指すには弱い参照先
  - 提案: 参照を `.thread/2/adr.md#ADR-006` とフルパスで書くか、番号を外して規則そのものを 1 文で言い切る（本文は既に規則を書いているので、括弧の参照は落としても意味が減らない）

## テストケース突き合わせ

`spec/testcases/memo/` の全行と実効テストの対応（○ = 振る舞いを検証、△ = 契約上の限定つき）。

**getTimeline 25/25**
001 ○ + 既定 50 は `fills the page the caller asked for, and 50 when it asked for none`（101 件フィクスチャ）／002 ○（重複・欠落を `ids.slice(0,6)` 完全一致で）／003 ○（`ids.slice(2,5)` — 逆読みでも降順であることを含む）／004 ○／005 ○／006 ○（同時刻 6 件をページ跨ぎで完全一致。id レグを落とすと落ちる）／007 ○（+ `%` のエスケープを追加ケースで固定）／008 ○／009 ○／010 ○／011〜014 △（プラン合意どおり `sourceDocuments: []` まで）／015 ○／016 ○／017・018 ○（下限は 3 件フィクスチャ、上限 100 は 101 件フィクスチャで実件数 100 を確認）／019・020・021 ○（`INVALID_TIMELINE_LIMIT` まで）／022 ○（`INVALID_TIMELINE_CURSOR`）／023 ○／024 ○（`MEMO_INVALID_CURSOR` — 022 と層が違うことを分けて固定）／025 ○（`ALTER TABLE ... RENAME` で `DATABASE_ERROR`）

**jumpToDate 16/16**
001 ○（アンカーが中央に来ることまで）／002 ○（両方向の継続を ID 完全一致で）／003 ○（5 ケースに分解: 日優先・最近接フォールバック・窓端からの距離計測・同距離は新しい側・日境界のミリ秒）／004 ○／005 ○／006 ○／007 ○／008 ○／009 △（`sourceDocuments: []`）／010 ○／011 ○／012・013 ○／014 ○（→ W-002）／015 ○（`INVALID_DATE`）／016 ○

`endOfDay` × `resolveAnchor` の合成経路は両側から挟まれている。`format.test.ts` の `closes a window of exactly the day it names` が「`endOfDay` の返す瞬間から遡る 24 時間がちょうどその日」を UTC 実値（`2026-07-22T14:59:59.999Z`）で固定し、`jumpToDate.integration.test.ts` の `lands on the display-zone day the screen picked` が「UTC で読むと前日に落ちる 2 件」を使って窓の側を固定する。表示ゾーンを動かせば前者が、窓の向きを動かせば後者が赤くなる。core 側が `+09:00` を再掲している（`endOfDisplayDay`）のは `@repo/core` が app を import できない以上やむを得ず、その旨がコメントで明示されている。

**postMemo 13/13**
001 ○／002 ○（`memo_revisions` の行を全カラム完全一致で。`actor_*` の NULL まで）／003 ○（`searchIndexHits` で「投稿直後に検索がヒットする」を検証。発行された文ではなく検索結果を見ている＝プランの要求どおり）／004・005 ○（保存本文を DB から読み戻し）／006・007・011 ○（VO ユニット。コードポイント数であることを `body.length === 20_000` と併記して固定）／008・009・010 ○（VO ユニット + 統合で「行が 1 件も残らない」）／012 ○（2 件別 ID + 索引に 2 件）／013 ○（`memo_revisions` を退避して**メモ行と索引エントリが書かれた後で**倒し、3 点すべてが 0 件に戻ることを確認。倒す表の選択理由もコメントにある）

**showMemoInTimeline 13/13**
001 ○／002 ○（`newerCursor: null`）／003 ○（`olderCursor: null`）／004 ○（単独メモ・両カーソル null）／005 ○（両方向継続を ID 完全一致で）／006 △（`sourceDocuments: []`）／007 ○（`toEqual` で戻り値全体を固定。エラーにしないことを含む）／008 ○／009 ○（他ユーザーの実在 ID が `notFound` になる）／010 ○／011 ○（**不在ターゲットでも** limit を拒む、という順序まで固定）／012 ○（`MEMO_INVALID_ID`）／013 ○

**`seedTimeline` の 1 トランザクション化について**
意味の変化は無いと判断した。各メモの `postedAt` はフィクスチャが渡す値で、DO のクロックにも投入順にも依存しない。同時刻ケース（TC-getTimeline-006）が依存するのは ID の単調増加（`memo-%06d`）と `(posted_at DESC, id DESC)` であって、トランザクション境界ではない。索引 projection は `insert` の中で呼ばれるので、一括化しても `search_entries` は各メモ分作られる（`postMemo` 系の索引テストは実ユースケース経由なので影響を受けない）。削除された `seedMemo` に依存していた前提（1 メモ = 1 トランザクション）を要求するケースは 4 ファイルのいずれにも無い。

## カバレッジ

- 確認: `packages/core/src/application/memo/postMemo.ts`, `packages/core/src/application/memo/getTimeline.ts`, `packages/core/src/application/memo/jumpToDate.ts`, `packages/core/src/application/memo/showMemoInTimeline.ts`, `packages/core/src/application/memo/gateway.ts`, `packages/core/src/application/memo/rpc.ts`, `packages/core/src/application/memo/view.ts`, `packages/core/src/application/memo/__tests__/helpers.ts`, `packages/core/src/application/memo/__tests__/getTimeline.integration.test.ts`, `packages/core/src/application/memo/__tests__/jumpToDate.integration.test.ts`, `packages/core/src/application/memo/__tests__/postMemo.integration.test.ts`, `packages/core/src/application/memo/__tests__/showMemoInTimeline.integration.test.ts`, `packages/core/src/application/__tests__/fakes.ts`, `packages/core/src/application/__tests__/fakes/fakeMemoGateway.ts`, `packages/core/src/application/di/types.ts`, `packages/core/src/application/di/serverCloudflare.ts`, `packages/core/src/application/execution/unitOfWork.ts`, `packages/core/src/application/identity/__tests__/helpers.ts`, `packages/core/src/application/identity/__tests__/loginWithPassword.test.ts`, `packages/core/src/application/identity/__tests__/logout.test.ts`, `packages/core/src/adapters/cloudflare/memoGateway.ts`, `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`, `packages/core/src/adapters/cloudflare/unitOfWork.ts`, `packages/core/src/adapters/cloudflare/stores/memoRepository.ts`, `packages/core/src/adapters/cloudflare/stores/__tests__/memoRepository.integration.test.ts`, `packages/core/src/adapters/cloudflare/search/projection.ts`, `packages/core/src/adapters/cloudflare/search/text.ts`, `packages/core/src/adapters/cloudflare/search/__tests__/projection.integration.test.ts`, `packages/core/src/adapters/cloudflare/schema/userData.ts`, `packages/core/src/adapters/cloudflare/__tests__/durableObject.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/migrationGate.integration.test.ts`, `packages/core/src/domain/memo/entity.ts`, `packages/core/src/domain/memo/valueObject.ts`, `packages/core/src/domain/memo/errorCode.ts`, `packages/core/src/domain/memo/ports/memoRepository.ts`, `packages/core/src/domain/memo/__tests__/entity.test.ts`, `packages/core/src/domain/memo/__tests__/valueObject.test.ts`, `apps/web/app/components/timeline/schema.ts`, `apps/web/app/components/timeline/__tests__/schema.test.ts`, `apps/web/app/components/timeline/types.ts`, `apps/web/app/components/timeline/format.ts`, `apps/web/app/components/timeline/__tests__/format.test.ts`, `apps/web/app/components/timeline/TimelineFeed/index.tsx`, `apps/web/app/components/timeline/TimelineBoard/action.ts`, `apps/web/app/components/timeline/TimelineSkeleton/index.tsx`, `apps/web/app/routes/_app/index.tsx`, `apps/web/app/presentation/errorDisplay.ts`, `apps/web/app/presentation/__tests__/errorDisplay.test.ts`, `apps/web/app/presentation/__tests__/currentUser.test.ts`, `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts`, `apps/web/app/presentation/__tests__/session.test.ts`
- スキップ: `apps/web/app/components/timeline/TimelineBoard/index.tsx`, `apps/web/app/components/timeline/MemoEntry/index.tsx`, `apps/web/app/components/timeline/memoText.tsx`, `apps/web/app/components/timeline/__tests__/memoText.test.ts`, `apps/web/app/components/timeline/__tests__/listShape.test.ts` — クライアント島の描画・楽観更新・Markdown 描画で、ユースケース契約に触れない（Frontend 観点の担当）
- スキップ: `docs/frontend_implementation_example.md` — 実装例ドキュメントの追記のみ
- スキップ: `.thread/2/` 配下（`adr.md` / `plan.md` / `progress.md` / `steps.md` / `testing.md` / `review/*`） — レビュー対象外。ただし `plan.md` / `adr.md` / `review/triage-keys.md` は判断材料として読んだ

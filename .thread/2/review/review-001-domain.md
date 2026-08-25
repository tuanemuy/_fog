# レビュー 001 — Domain

対象 PR: #88 / ベースブランチ: main / 契約: `.thread/2/plan.md`

## Domain

### Blockers

- **[B-001]** 日付ジャンプの着地位置が「指定日の位置」にならない。`findTimelineAround` はアンカーをページ中央に置く仕様なのに、日付ジャンプ経路だけスクロールが無く、既定 limit 50 では**指定日より新しいメモ 24 件が画面上端に来る**
  - 場所: `apps/web/app/components/timeline/format.ts:70-77`（`endOfDay` の JSDoc）、`packages/core/src/adapters/cloudflare/stores/memoRepository.ts:3765-3774` 相当（`findTimelineAround` の予算分割）、`apps/web/app/components/timeline/TimelineBoard/index.tsx:247-258`（スクロールは `seed.targetMemoId !== null` のときだけ）
  - 理由: `spec/usecases/memo.md#jumpToDate` は「日付指定で**その日のメモ位置へジャンプする**」、`spec/domains/memo.md#MemoRepository` の `findTimelineAround` は `anchor.kind: "date"` を「**指定日の先頭位置**」と定める。実装は ADR-006 に従い UI が「その日の終端（23:59:59.999+09:00）」を送り、リポジトリが最近接メモをアンカーにする。ここまでは筋が通るが、`findTimelineAround` は `newerLimit = Math.floor((limit-1)/2)` で**アンカーより新しい側にも半ページ割り当てる**（既定 limit 50 → 24 件）。`jumpToDate` 経路では `targetMemoId` が `null` なので `TimelineBoard` のスクロール effect は発火せず、ユーザーはページ先頭＝指定日より 24 件新しい位置を見る。指定日のメモに到達するには手でスクロールする必要があり、「ジャンプ」として観測できない。
    さらに `format.ts` の `endOfDay` JSDoc は「landing on the last moment of the chosen day puts the top of that day's group at the top of the page」と明言し、ADR-006 も同じ主張をしている。これは `findTimelineAround` の「アンカーを中央に置く」設計と正面から矛盾しており、CLAUDE.md「Any guarantee written in `CLAUDE.md` or `docs/` needs either a test or a type that fails when it breaks」に対して、テストも型も持たないうえに**内容自体が誤っている**。
    `.thread/2/testing.md` の確認項目6 は「今日」へのジャンプのみ、エッジケース5 は全メモの外側の日付のみを見るため、この失敗形はどちらにも掛からない（過去日付のメモを投入する手段が無いという制約と重なって、実機でも露見しない）。統合テストも `jumpToDate.integration.test.ts` が `items` の中身しか見ず、着地位置の可視性は検証対象になっていない。AC-4「日付指定でその位置へジャンプでき」は満たされていない。
  - 提案: どちらか（または両方）を取る。(a) `TimelineAround` に**アンカーの識別子**を返し（`anchorMemoId: string | null` 等）、`jumpToDate` / `TimelineSeed` を通して `TimelineBoard` の既存スクロール effect に渡す。位置指定遷移（`memoId`）と同じ機構に乗るので追加のコードは少なく、`spec/pages/index.md#P-04` の「アンカー位置を含む」表示が実際に観測できるようになる。(b) 日付ジャンプに限り新しい側の予算を 0 にして、指定日の位置をページ先頭に置く（この場合 `newerCursor` は必ず非 null になる）。あわせて `format.ts` の `endOfDay` JSDoc と ADR-006 の「その日のグループの先頭がページ上端に来る」という記述を、実際に成立する形へ直すこと。

### Warnings

- **[W-001]** 日付アンカーの「前後で最も近い」規則に「その日にメモが無ければ」という条件が無く、指定日にメモがあっても別の日のメモがアンカーになり得る
  - 場所: `packages/core/src/adapters/cloudflare/stores/memoRepository.ts:3589-3601` 相当（`resolveAnchor` の `date` 分岐）
  - 理由: `spec/domains/memo.md#MemoRepository` は「`anchor.kind: "date"` は指定日の先頭位置（**その日にメモがなければ**前後で最も近いメモの位置）」と、最近接規則を**条件付きの代替**として定めている。実装は無条件に最近接（等距離なら新しい側）を採る。UI が `endOfDay`（その日の 23:59:59.999 JST）を送るため、指定日 D に 08:00 のメモが 1 件、翌日 D+1 に 00:30 のメモがある状況では `atOrAfter`（30 分後）が `before`（15時間59分前）より近く、**D にメモがあるのに D+1 のメモがアンカーになる**。`items` の古い側 25 件に D のメモは入るので致命ではないが、spec の条件分岐が実装から落ちている。
    テストもこれを固定していない: `TC-jumpToDate-003`（`packages/core/src/application/memo/__tests__/jumpToDate.integration.test.ts:4807-4817` 相当）は `offset 0.5` で `items.length > 0` しか主張せず、**どのメモに着地したかを一切検証していない**。最近接規則そのものが実効的なテストで守られていない。
  - 提案: `TimelineAnchor` の `date` を瞬間 1 点ではなく日の範囲（`{ kind: "date"; from: Date; to: Date }` 等）にし、「範囲内に active メモがあればその最新、無ければ範囲の外側で最も近いもの」という spec どおりの二段規則にする。タイムゾーンの解釈は引き続き表示側（`format.ts`）が持てるので ADR-006 の主旨は保たれる。あわせて TC-jumpToDate-003 を「どのメモに着地したか」を assert する形に変え、「指定日にメモがある場合」のケースを 1 本足すこと。

- **[W-002]** `MemoRepository.findById` は呼び出し元もテストも 1 つも無く、「active のみ返す」という契約が未検証のまま
  - 場所: `packages/core/src/domain/memo/ports/memoRepository.ts:6594` 相当（`/** Active memos only — a trashed one answers null ... */`）、実装は `packages/core/src/adapters/cloudflare/stores/memoRepository.ts:3655-3668` 相当
  - 理由: チェックリスト行 `DOM-memo-017` / `ADP-memo-005` として実装されているが、`grep` の結果、本スライスの production 経路にも `__tests__` にも `findById` の呼び出しが 1 件も無い。この「trashed は `null`」は `spec/domains/memo.md` が S-AI-04（AI からゴミ箱が「存在しない」世界）の土台と位置づけている契約であり、後続スライス（AI API 経路）が前提にする。JSDoc に書かれた保証が型でもテストでも守られていない状態で、後から `status = 'active'` の述語が落ちても誰も気づかない。CLAUDE.md「Any guarantee ... needs either a test or a type that fails when it breaks」に反する。
  - 提案: `packages/core/src/application/memo/__tests__/` のいずれか（あるいはリポジトリ単体の統合テスト）に、`trashMemo` 済みの ID に対して `findById` が `null`、`findByIdIncludingTrashed` が trashed を返す、という 1 ケースを足す。既存の `helpers.ts` の `trashMemo` / `seamOf(...).runUnitOfWork` でそのまま書ける。

- **[W-003]** `MemoRevision.reconstruct` は呼び出し元もテストも無い
  - 場所: `packages/core/src/domain/memo/entity.ts:6474-6491` 相当
  - 理由: 本スライスにリビジョン読み取り（`listRevisions` / `findRevision`）は無く（#3 の持ち分）、`grep` でも参照 0 件。`entity.test.ts` の `Memo.reconstruct` の describe にも対応するケースが無い。`Memo` 本体の遷移メソッド（`edit` / `rollback` / `softDelete` / `restore`）は steps.md ステップ2 が「本スライスが呼ぶのは `create` だけだが、型・不変条件・状態遷移は仕様どおり一式を置く」と明示し、かつユニットテストで押さえられているので判断が付くが、`MemoRevision.reconstruct` は根拠の記述もテストも無い純粋な未使用コードになっている。
  - 提案: 呼び出し元が来る #3 まで落とすか、`Memo.reconstruct` と同じ形で `RehydrationError` に包むことを検証するケース（`revisionNumber: 0` / `body: ""` 等）を `entity.test.ts` に足す。

- **[W-004]** `PostMemoInput` が `userId` と `actor.userId` という「誰が」の二重表現を持ち、両者が一致することを何も保証していない
  - 場所: `packages/core/src/application/memo/postMemo.ts:5608-5618` 相当、`packages/core/src/adapters/cloudflare/userDataDurableObject.ts:3877-3896` 相当（`toActor(input.actor, userId)`）
  - 理由: `UserActor` は `{ kind: "user"; userId: UserId }` で userId を持つのに、RPC を渡るのは `{ kind: "user" }` だけで、DO 側は `input.userId` から `Actor.user(UserId.create(input.userId))` を組み直す。つまり `actor.userId` は**黙って捨てられる**。現状は `TimelineBoard/action.ts` が同じ `requireUserId()` の値から両方を作るので齟齬は起きないが、「同じ事実の2つの綴り」が型の上で不一致を許す形になっており、CLAUDE.md「Make illegal states unrepresentable at the type level」に対して素直ではない。`actor` を `UserActor` に絞る目的（AI クライアントを型エラーで排除する）は `userId` を落としても保たれる。
  - 提案: `PostMemoInput` から `userId` を外し、`input.actor.userId`（ブランド型は `string` へ無償で widen する）を DO 選択にも使う。これで不一致という状態が表現不能になる。

- **[W-005]** `MemoBody.maxLength` が公開されているのに未使用で、transport 境界の上限が独立した定数として二重管理になっている
  - 場所: `packages/core/src/domain/memo/valueObject.ts:6685` 相当、`apps/web/app/components/timeline/schema.ts:2193` 相当（`MEMO_BODY_MAX_LENGTH = 20_000`）
  - 理由: `grep` で `MemoBody.maxLength` の参照 0 件。一方 transport 側は `20_000` をリテラルで持つ。schema.ts の JSDoc は「ドメインの規則を再掲しない」という正しい理由を書いており、UTF-16 コード単位で 20,000 という天井が「コードポイント 10,000 以下の本文を決して弾かない」ことも数学的に正しい（コードポイント数 N の文字列のコード単位数は高々 2N）。ただし `MemoBody.maxLength` が 10,000 から動いたとき、この「決して弾かない」性質が黙って崩れる。
  - 提案: `MEMO_BODY_MAX_LENGTH` を `MemoBody.maxLength * 2` として導出するか、`MemoBody.maxLength` を落として上限を `valueObject.ts` の内部定数に留める。どちらかにして、公開されているのに誰も使わない API を残さない。

- **[W-006]** テストヘルパーの JSDoc が実装と食い違っている
  - 場所: `packages/core/src/application/memo/__tests__/helpers.ts:4646-4650` 相当（`seedTimeline`）
  - 理由: 「Writes several memos **one millisecond apart**, oldest first」と書いてあるが、実装は各エントリの `postedAt` をそのまま `seedMemo` に渡すだけで、間隔はすべて呼び出し側が決める（`jumpToDate` の suite は 1 日刻み）。同時刻の安定ソートを見る `TC-getTimeline-006` の意図と混線しやすい記述になっている。
  - 提案: 「呼び出し側が指定した各 `postedAt` に 1 件ずつ書き、ID をタイムライン順（新しい順）で返す」という実際の振る舞いに合わせる。

### 所見（指摘ではない）

- `MemoBody` の上限判定は `domain/common/text.ts` の `codePointLength`（`for...of` によるコードポイント走査）を通しており、UTF-16 コード単位ではない。`valueObject.test.ts` が `"🙂".repeat(10_000)`（`length === 20_000`）の許容と `10_001` の拒否の両方を押さえていて、要求どおり。trim は空判定にのみ使い、保存値は入力そのままである点も `MemoBody.create` とユニット／統合テスト（`TC-postMemo-004 / 005`）の両方で担保されている。
- ライフサイクルは `ActiveMemo | TrashedMemo` の直和で、`edit` / `rollback` / `softDelete` が `ActiveMemo` のみを受けるため、trashed への適用は型エラーになる（不変条件4）。`trashedAt` / `purgeAfter` が trashed 変種にしか無い形も spec どおりで、`restore` は両フィールドを持たない新しいオブジェクトを組み立てている。
- `MemoRepository` は全メソッドが同期契約で `Promise` を返さず、`userId` を引数に取るメソッドは 1 つも無い。ポートの JSDoc が「本スライスの持ち分は 6 メソッドで、残りは所有するスライスと共に来る」と限界を明示しており、`spec/domains/memo.md#MemoRepository` との差は plan.md「含まれないもの」と一致している。
- 新しいエラークラスは増えておらず（`MemoErrorCode` はコード定数のみ、送出は既存の `BusinessRuleError` / `RehydrationError`）、`lint/banList.test.ts` の更新は不要。memo 関連の全ファイルで `instanceof` によるエラー判定は 0 件で、構造的ガード（`isBusinessRuleError` / `isRehydrationError` / `isCodedError`）を使っている。
- ドメイン層に I/O・フレームワーク・ambient な `new Date()` / ID 生成は入っていない（`now` と `id` はすべて引数）。`enqueueEvent` の呼び出しも memo 経路に 0 件で、ADR-002（DOM-memo-007 見送り）と実装が一致している。
- `.thread/2/*` の5ファイルは plan.md の受け入れ基準と矛盾しない。ただし B-001 のとおり ADR-006 と `format.ts` の記述が実装の挙動と食い違っており、progress.md の「1〜24 は完了」という記述はその点で楽観的である。steps.md ステップ21 が TC-postMemo-013 を「4点すべて」、plan.md が「3点」と書いている差は、`memo_revisions` をリネームして倒す手法上 4 点目が確認不能なだけで実害は無い。

### カバレッジ

- 確認: `.thread/2/adr.md`, `.thread/2/plan.md`, `.thread/2/progress.md`, `.thread/2/steps.md`, `.thread/2/testing.md`, `apps/web/app/components/timeline/TimelineBoard/action.ts`, `apps/web/app/components/timeline/TimelineBoard/index.tsx`, `apps/web/app/components/timeline/TimelineFeed/index.tsx`, `apps/web/app/components/timeline/format.ts`, `apps/web/app/components/timeline/schema.ts`, `packages/core/src/adapters/cloudflare/search/projection.ts`, `packages/core/src/adapters/cloudflare/search/text.ts`, `packages/core/src/adapters/cloudflare/stores/memoRepository.ts`, `packages/core/src/adapters/cloudflare/unitOfWork.ts`, `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`, `packages/core/src/application/di/types.ts`, `packages/core/src/application/execution/unitOfWork.ts`, `packages/core/src/application/memo/__tests__/getTimeline.integration.test.ts`, `packages/core/src/application/memo/__tests__/helpers.ts`, `packages/core/src/application/memo/__tests__/jumpToDate.integration.test.ts`, `packages/core/src/application/memo/__tests__/postMemo.integration.test.ts`, `packages/core/src/application/memo/__tests__/showMemoInTimeline.integration.test.ts`, `packages/core/src/application/memo/gateway.ts`, `packages/core/src/application/memo/getTimeline.ts`, `packages/core/src/application/memo/jumpToDate.ts`, `packages/core/src/application/memo/postMemo.ts`, `packages/core/src/application/memo/rpc.ts`, `packages/core/src/application/memo/showMemoInTimeline.ts`, `packages/core/src/application/memo/view.ts`, `packages/core/src/domain/memo/__tests__/entity.test.ts`, `packages/core/src/domain/memo/__tests__/valueObject.test.ts`, `packages/core/src/domain/memo/entity.ts`, `packages/core/src/domain/memo/errorCode.ts`, `packages/core/src/domain/memo/ports/memoRepository.ts`, `packages/core/src/domain/memo/valueObject.ts`
- スキップ: `apps/web/app/components/timeline/MemoEntry/index.tsx`, `apps/web/app/components/timeline/TimelineSkeleton/index.tsx`, `apps/web/app/components/timeline/memoText.tsx`, `apps/web/app/components/timeline/types.ts`, `apps/web/app/components/timeline/__tests__/format.test.ts`, `apps/web/app/components/timeline/__tests__/memoText.test.ts`, `apps/web/app/routes/_app/index.tsx` — 表示・整形の実装とその単体テストで、ドメイン規則の実現点を含まない（Frontend 観点）
- スキップ: `apps/web/app/presentation/__tests__/currentUser.test.ts`, `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts`, `apps/web/app/presentation/__tests__/session.test.ts`, `packages/core/src/application/identity/__tests__/helpers.ts`, `packages/core/src/application/identity/__tests__/loginWithPassword.test.ts`, `packages/core/src/application/identity/__tests__/logout.test.ts`, `packages/core/src/application/__tests__/fakes.ts`, `packages/core/src/application/__tests__/fakes/fakeMemoGateway.ts` — 既存 identity / presentation テストのコンテナ追従とフェイク追加で、memo ドメインの契約に触れない
- スキップ: `packages/core/src/adapters/cloudflare/memoGateway.ts`, `packages/core/src/adapters/cloudflare/schema/userData.ts`, `packages/core/src/adapters/cloudflare/__tests__/migrationGate.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/schema.integration.test.ts`, `packages/core/src/adapters/cloudflare/search/__tests__/projection.integration.test.ts`, `packages/core/src/application/di/serverCloudflare.ts` — DDL・マイグレーション・DI 配線と FTS5 projection の物理形の検証で、`spec/database/index.md` を正とする Adapter 観点
- スキップ: `docs/frontend_implementation_example.md` — フロントの worked example の更新で、ドメイン規約に触れない

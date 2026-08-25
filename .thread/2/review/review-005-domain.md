# レビュー R5 — Domain

## Domain

#### Blockers

なし

#### Warnings

なし

### 確認した論点と結論

ゼロベースで以下を追い直した。いずれも `spec/domains/memo.md` / `plan.md` の AC と一致しており、指摘に足るものは無かった。

1. **`MemoBody` の上限判定がコードポイント数か** — `packages/core/src/domain/memo/valueObject.ts` は `codePointLength(raw) > 10_000`（`domain/common/text.ts`）で判定し、`String.prototype.length` を使っていない。空判定は `raw.trim().length === 0` を先に置き、保存値は入力そのまま。`__tests__/valueObject.test.ts` が 10,000 ちょうど / 10,001 / サロゲートペア 10,000（UTF-16 で 20,000）/ 10,001 の4境界と、前後空白の保存・改行/Markdown の逐語保存を押さえている（TC-postMemo-004〜011 に対応）。

2. **transport 上限とドメイン上限の分担** — `apps/web/app/components/timeline/schema.ts` の `MEMO_BODY_MAX_LENGTH = 40_000` は `z.string().max()` が UTF-16 コード単位で数えることを踏まえた天井で、20,002 単位（10,001 コードポイントの非 BMP 本文）が transport を通過して `MemoBody` で `BusinessRuleError(BodyTooLong)` になる。`postMemo.integration.test.ts` が空 / 空白のみ / 10,001 文字の3ケースで `MEMO_EMPTY_BODY` / `MEMO_BODY_TOO_LONG` と「`memos` / `search_entries` に1行も残らない」ことを確認している。ドメイン上限を将来変えたときの 40,000 の追随を検知する型もテストも無い点は `progress.md` の既知の制限8に記録済みで、`schema.ts` の module JSDoc に導出根拠も併記されている。

3. **日付ジャンプのアンカー規則の一致** — サーバ側 `resolveAnchor`（`adapters/cloudflare/stores/memoRepository.ts`）とフロント側 `dayJumpAnchor`（`components/timeline/format.ts`）を式レベルで突き合わせた。
   - 窓は半開区間 `(at - DAY_MS, at]`。規則1は `posted_at > windowStart`（下端を含まない）。
   - 古い側の距離基準は両者とも `at - DAY_MS + 1`（`resolveAnchor`: `windowStart + 1 - atOrBefore.posted_at`／`dayJumpAnchor`: `dayOpens = dayEnds - DAY_MS + 1`）。
   - 等距離は新しい側（`resolveAnchor` は `<=` で `after` を採り、`dayJumpAnchor` は items が新しい順・比較が strict `<` なので新しい側が残る）。
   両者は同じ規則で、`format.test.ts` の「closes a window of exactly the day it names」が `endOfDay` 側の縫い目を、`jumpToDate.integration.test.ts` の `endOfDisplayDay` を使うケースがリポジトリ側の縫い目を押さえている。

4. **R4 のテスト統合後もタイブレーク分岐が実効的か** — `jumpToDate.integration.test.ts` の "takes the newer memo when each is a millisecond outside the day" を手で追った。`at = endOfDay(2)`、古い側 `at - DAY`（= `windowStart`、窓の外）、新しい側 `at + 1`。規則1は発火せず、規則2で `after - at = 1 <= (windowStart + 1) - atOrBefore = 1` → 新しい側。`seedTimeline` は id を新しい順に反転して返す（`helpers.ts` の JSDoc と TC-jumpToDate-001 の期待値で確認）ので `ids[0]` は新しい側であり、**テスト名と検証内容は一致している**。基準を `windowStart` に戻すと古い側の距離が 0 になりこのケースが赤になる — 分岐は守られている。あわせて "measures the fallback from the day, not from the instant sent"（古い側が 60,001 ms、新しい側が 23 h → 古い側）が対称化そのものを押さえており、統合で失われた分岐は無い。フロント側も `listShape.test.ts` の「takes the newer of two equidistant memos」「measures each side from the day rather than from its last instant」の2本で同じ2分岐を持つ。

5. **illegal states unrepresentable / ポートの同期契約** — `Memo` は `ActiveMemo | TrashedMemo` の直和で `trashedAt` / `purgeAfter` は trashed 側にのみ存在し、`edit` / `rollback` / `softDelete` は `ActiveMemo` のみを受ける。`restore` は両フィールドを落とした新オブジェクトを組み立てており（スプレッドで残す形になっていない）、`entity.test.ts` が `not.toHaveProperty` で確認している。`MemoRepository` は全6メソッドが値を返し `Promise` を返さない。`userId` を引数に取るメソッドは無く、`findById` は `status = 'active'` 条件付きで trashed を返さない。`findByIdIncludingTrashed` は `showMemoInTimeline` の3状態判定にだけ使われている。

6. **ドメイン層の純粋性 / エラー判定** — `domain/memo/*` の import は `domain/common/version`・`domain/error`・`domain/identity/valueObject`・`domain/common/text` のみで、I/O・フレームワーク・`new Date()`・ID 生成は無い。`now` / `id` はすべて引数。`instanceof` によるエラー判定は新規コードに1件も無く、`isBusinessRuleError` / `isRehydrationError` / `isCodedError` / `isSystemError` / `isValidationError` の構造ガードで統一されている。`reconstruct` は VO の `BusinessRuleError` を `RehydrationError` に包み替え、アダプターが `SystemError(DataIntegrityError)` へ翻訳する経路も `mapDbError` に閉じている。

7. **イベント非発行（ADR-002 / AC-1 の見送り行）** — `enqueueEvent` の呼び出しは memo 側に1件も無く、`userDataDurableObject.postMemo` の JSDoc が「No event is emitted, and none exists to emit」と理由付きで記している。`spec/domains/memo.md`「ドメイン境界に関する前提」と一致する。

8. **コード内の残すべきでない記述** — 差分の追加行を `R1`/`R2`/`R3`/`R4`/`レビュー`/`指摘`/`当初は`/`previously` 等で走査したが、`.thread/2/` 配下（設計判断の記録として妥当な場所）以外に経緯の記述は残っていない。ドメイン層・アダプター・フロントの JSDoc はいずれも規則そのものと限界の宣言で、修正の経緯を語っていない。

### カバレッジ

- 確認: `packages/core/src/domain/memo/valueObject.ts`, `packages/core/src/domain/memo/entity.ts`, `packages/core/src/domain/memo/errorCode.ts`, `packages/core/src/domain/memo/ports/memoRepository.ts`, `packages/core/src/domain/memo/__tests__/entity.test.ts`, `packages/core/src/domain/memo/__tests__/valueObject.test.ts`
- 確認: `packages/core/src/application/memo/gateway.ts`, `packages/core/src/application/memo/rpc.ts`, `packages/core/src/application/memo/view.ts`, `packages/core/src/application/memo/postMemo.ts`, `packages/core/src/application/memo/getTimeline.ts`, `packages/core/src/application/memo/jumpToDate.ts`, `packages/core/src/application/memo/showMemoInTimeline.ts`
- 確認: `packages/core/src/application/memo/__tests__/helpers.ts`, `packages/core/src/application/memo/__tests__/postMemo.integration.test.ts`, `packages/core/src/application/memo/__tests__/jumpToDate.integration.test.ts`, `packages/core/src/application/memo/__tests__/showMemoInTimeline.integration.test.ts`
- 確認: `packages/core/src/application/execution/unitOfWork.ts`, `packages/core/src/application/di/types.ts`, `packages/core/src/application/di/serverCloudflare.ts`
- 確認: `packages/core/src/adapters/cloudflare/stores/memoRepository.ts`, `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`, `packages/core/src/adapters/cloudflare/unitOfWork.ts`, `packages/core/src/adapters/cloudflare/memoGateway.ts`
- 確認: `apps/web/app/components/timeline/format.ts`, `apps/web/app/components/timeline/schema.ts`, `apps/web/app/components/timeline/types.ts`, `apps/web/app/components/timeline/__tests__/format.test.ts`, `apps/web/app/components/timeline/__tests__/listShape.test.ts`
- 確認: `.thread/2/plan.md`, `.thread/2/adr.md`, `.thread/2/steps.md`（ドメイン該当ステップ）, `.thread/2/progress.md`（既知の制限8・9）
- スキップ: `.thread/2/review/` 配下（`review-00*.md`, `triage.md`, `triage-keys.md`） — 指示によりレビュー対象外
- スキップ: `.thread/2/testing.md` — 手動テスト手順で、ドメイン不変条件の判断材料を含まない
- スキップ: `packages/core/src/application/memo/__tests__/getTimeline.integration.test.ts` — カーソル・順序契約はユースケース観点の持ち分。ドメイン側の要求（`postedAt` 降順・同時刻は id で安定化・双方向カーソル）は `memoRepository.ts` の実装（`ORDER BY posted_at DESC, id DESC` / 行値比較）で直接確認した
- スキップ: `packages/core/src/adapters/cloudflare/schema/userData.ts`, `packages/core/src/adapters/cloudflare/search/` 配下, `packages/core/src/adapters/cloudflare/stores/__tests__/memoRepository.integration.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/` 配下 — DDL・FTS5 projection・マイグレーションはインフラ観点
- スキップ: `packages/core/src/application/__tests__/fakes.ts`, `packages/core/src/application/__tests__/fakes/fakeMemoGateway.ts`, `packages/core/src/application/identity/__tests__/` 配下 — テスト補助の配線で、ドメイン契約に影響しない
- スキップ: `apps/web/app/components/timeline/` の UI 部分（`MemoEntry/`, `TimelineBoard/`, `TimelineFeed/`, `TimelineSkeleton/`, `listState.ts`, `memoText.tsx`, `__tests__/listState.test.ts`, `__tests__/memoText.test.ts`, `__tests__/schema.test.ts`） — フロントエンド観点
- スキップ: `apps/web/app/presentation/` 配下, `apps/web/app/routes/_app/index.tsx` — presentation 観点
- スキップ: `docs/frontend_implementation_example.md`, `docs/runtime_cloudflare.md` — ドメイン規則の記述を含まない

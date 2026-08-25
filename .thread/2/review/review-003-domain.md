# レビュー R3 — Domain 観点

### Domain

指示された重点項目の検証結果（先に結論）:

- **`MemoBody` の上限判定は Unicode コードポイント数**（`codePointLength`）。trim は空判定にのみ使い、保存本文は入力そのまま。両方ともユニットテストが振る舞いで押さえている（`valueObject.test.ts`「keeps surrounding whitespace…」「counts a surrogate pair as one character」）。**適合。**
- **ドメインポートは全メソッド同期契約**（`Promise` を返さない）。`findById` は `userId` を取らず `status = 'active'` 限定で trashed は `null`。`spec/domains/memo.md#MemoRepository` のシグネチャと一致。本スライスが持たないメソッドは「Limit:」の一文で範囲を明示しており、CLAUDE.md の「限界を自分の文で併記する」に沿う。**適合。**
- **ADR-006 の「第1段の窓判定は第2段と常に同じ結果になる」は成立する。** 反例は無い。第1段が発火する条件は `atOrBefore.posted_at > windowStart` であり、このとき第2段の古い側距離 `windowStart - atOrBefore.posted_at` は必ず負、新しい側距離 `after.posted_at - at` は `posted_at > ?` の狭義比較により必ず 1 以上なので、`newer <= older` は常に false になり `atOrBefore` が返る。`after` が無い分岐も `atOrBefore` を返す。**Blocker なし。**
- **`resolveAnchor` の二段規則は `spec/domains/memo.md#findTimelineAround` を満たす。** UI が `endOfDay`（表示 TZ の 23:59:59.999）を送るので窓 `(at - 24h, at]` は暦日そのものと一致し（`format.test.ts`「closes a window of exactly the day it names」が両端を固定）、その中の `atOrBefore` は降順タイムラインでのその日の先頭。フォールバックも「日（区間）の両端からの距離」で測っており「前後で最も近い」を満たす。ポート JSDoc・実装・spec は同じことを言っている。ただし縁の取り方に 1 ms の非対称が残る（W-001）。
- ドメイン層に I/O・フレームワーク・ambient な時刻/ID 生成の漏れなし（`grep` で `new Date()` / `Date.now()` / `crypto.*` / `Math.random` とも 0 件）。`instanceof` によるエラー判定も対象範囲に 0 件（判定はすべて `isBusinessRuleError` / `isRehydrationError` / `isCodedError` などの構造ガード）。
- 指摘への弁明・修正経緯の類はコード内に残っていない（`R1` / `R2` / 「レビュー」「当初は」「訂正」等の `grep` で本文ヒット 0 件。経緯は `.thread/2/adr.md` 側にのみ在り、これは ADR の正当な用途）。

#### Blockers

なし。

#### Warnings

- **[W-001]** フォールバックの距離測定が 1 ms だけ非対称で、文書化された「等距離なら新しい側」が真の等距離では成り立たない
  - 場所: `packages/core/src/adapters/cloudflare/stores/memoRepository.ts:372-383`（および同じ規則の写しである `apps/web/app/components/timeline/format.ts:168-183`、主張元は `.thread/2/adr.md:140` と `memoRepository.ts:362-371` のコメント「Equidistant still goes to the newer one」）
  - 理由: 窓は `(windowStart, at]` で、**下端 `windowStart` は窓の外・上端 `at` は窓の中**である。にもかかわらず古い側は `windowStart - posted_at`、新しい側は `posted_at - at` で測っているので、古い側の距離だけが真の値より 1 ms 小さく出る。結果、選択日から**本当に等距離**の2件では古い側が勝つ。反例（表示 TZ で 2026-07-22 を選択 → `at = 2026-07-22T14:59:59.999Z`, `windowStart = 2026-07-21T14:59:59.999Z`）: メモ A が `2026-07-21T14:59:59.999Z`（選択日が始まる 1 ms 前）、メモ B が `2026-07-22T15:00:00.000Z`（選択日が終わった 1 ms 後）。どちらも選択日から 1 ms 離れているのに、`olderDist = 0` / `newerDist = 1` となり `1 <= 0` が false で **A（古い側）**が返る。裏返すと、コードが「新しい側」へ倒しているタイは実際には新しい側が 1 ms 近いケースであり、宣言した規則が発動する経路は存在しない。既存テスト（`jumpToDate.integration.test.ts:152`「takes the newer memo when both sides are equally far」、`listShape.test.ts:116`「takes the newer of two equidistant memos」）はどちらも**実装自身の距離定義で等距離**な組を置いているため、この差を検出できない — つまり CLAUDE.md の「保証には、壊れたら赤くなるテストか型が要る」を満たしていない保証が1つ残っている。
  - 提案: 古い側を窓の**中**の縁から測る、すなわち `resolveAnchor` の比較を `after.posted_at - at <= windowStart + 1 - atOrBefore.posted_at` に、`format.ts` を `const dayOpens = dayEnds - DAY_MS + 1;` に揃える（片方だけ直すと ADR-006 が警告するとおり着地点が食い違う）。この修正で既存の関連テスト5件はいずれも期待値を変えずに通る（`jumpToDate` の「equally far」は `gap <= gap + 1` で引き続き新しい側、「measures the fallback from the day」は 60,001 対 82,800,000 で引き続き古い側、`listShape` の2件も順序不変）。**規則1 は挙動を決めていない**（上の検証のとおり）ので、直す先は規則2 の距離式のみでよい。修正しない選択を採るなら、ADR-006 と2箇所のコメントから「等距離は新しい側」を落とし、「各側は自分が越えている窓の縁から測る。下端は窓の外にあるので、真に等距離なら古い側が勝つ」と限界を明記すること。

- **[W-002]** transport 境界の本文上限が UTF-16 コード単位で、ドメインのコードポイント上限とすれ違う
  - 場所: `apps/web/app/components/timeline/schema.ts:13`（`MEMO_BODY_MAX_LENGTH = 20_000`、使用箇所は同ファイル `postMemoSchema`）
  - 理由: 同じファイルの JSDoc が「本文の意味のある規則は `MemoBody` の持ち分で `BusinessRuleError` として出さねばならない。ここの天井は多メガバイトの本文を DO へ入れないためだけのもの」と宣言している。だが `z.string().max()` が数えるのは `String.prototype.length`（UTF-16 コード単位）であり、ドメインは `codePointLength`（コードポイント）で数える。したがって非 BMP 文字だけの本文は 10,001 コードポイント = 20,002 コード単位となり、**ドメインへ届く前に transport 側で「メモが長すぎます」に化ける** — 宣言した役割分担が BMP 文字でしか成立していない。`codePointLength` がそもそもサロゲートペアの二重計数を避けるために置かれていること（`domain/common/text.ts` の JSDoc）を思えば、同じ罠を境界側で踏んでいる。なお `postMemoSchema` には `schema.test.ts` に対応するテストが1件も無い。
  - 提案: 天井を DoS 用に十分大きく、かつコードポイント上限を確実に包む値（例: `40_000`）へ引き上げるか、境界側も `codePointLength` で数える。あわせて `schema.test.ts` に「10,000 コードポイントの絵文字本文は境界を通り、10,001 コードポイントは `MemoBody` が `MEMO_BODY_TOO_LONG` で弾く」1件を足せば、この分担がテストで固定される。

#### カバレッジ

- 確認: `packages/core/src/domain/memo/valueObject.ts`, `packages/core/src/domain/memo/entity.ts`, `packages/core/src/domain/memo/errorCode.ts`, `packages/core/src/domain/memo/ports/memoRepository.ts`, `packages/core/src/domain/memo/__tests__/valueObject.test.ts`, `packages/core/src/domain/memo/__tests__/entity.test.ts`, `packages/core/src/adapters/cloudflare/stores/memoRepository.ts`, `packages/core/src/adapters/cloudflare/stores/__tests__/memoRepository.integration.test.ts`, `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`, `packages/core/src/adapters/cloudflare/schema/userData.ts`, `packages/core/src/application/memo/gateway.ts`, `packages/core/src/application/memo/rpc.ts`, `packages/core/src/application/memo/view.ts`, `packages/core/src/application/memo/postMemo.ts`, `packages/core/src/application/memo/getTimeline.ts`, `packages/core/src/application/memo/jumpToDate.ts`, `packages/core/src/application/memo/showMemoInTimeline.ts`, `packages/core/src/application/memo/__tests__/helpers.ts`, `packages/core/src/application/memo/__tests__/postMemo.integration.test.ts`, `packages/core/src/application/memo/__tests__/getTimeline.integration.test.ts`, `packages/core/src/application/memo/__tests__/jumpToDate.integration.test.ts`, `packages/core/src/application/memo/__tests__/showMemoInTimeline.integration.test.ts`, `apps/web/app/components/timeline/format.ts`, `apps/web/app/components/timeline/schema.ts`, `apps/web/app/components/timeline/TimelineBoard/action.ts`, `apps/web/app/components/timeline/__tests__/format.test.ts`, `apps/web/app/components/timeline/__tests__/listShape.test.ts`, `apps/web/app/components/timeline/__tests__/schema.test.ts`, `.thread/2/plan.md`, `.thread/2/adr.md`, `.thread/2/progress.md`, `.thread/2/steps.md`, `.thread/2/testing.md`
  - 差分外で判断材料として読んだもの: `spec/domains/memo.md`, `packages/core/src/domain/common/text.ts`
- スキップ: `.thread/2/review/` 配下 12 ファイル — 指示によりレビュー対象外
- スキップ: `apps/web/app/components/timeline/MemoEntry/index.tsx`, `.../TimelineBoard/index.tsx`, `.../TimelineFeed/index.tsx`, `.../TimelineSkeleton/index.tsx`, `.../memoText.tsx`, `.../types.ts`, `.../__tests__/memoText.test.ts` — 描画・軽装飾パースであり Frontend 観点の持ち分（`format.ts` / `schema.ts` はドメイン規則の写しを含むため確認側に入れた）
- スキップ: `apps/web/app/presentation/errorDisplay.ts`, `apps/web/app/presentation/__tests__/` 4 ファイル, `apps/web/app/routes/_app/index.tsx` — presentation 層の配線・表示で Frontend 観点の持ち分
- スキップ: `packages/core/src/adapters/cloudflare/memoGateway.ts`, `.../unitOfWork.ts`, `.../search/projection.ts`, `.../search/text.ts`, `.../search/__tests__/projection.integration.test.ts`, `.../__tests__/durableObject.integration.test.ts`, `.../__tests__/migrationGate.integration.test.ts`, `.../__tests__/schema.integration.test.ts` — FTS5 projection・スキーマ移行・RPC 配送で Infrastructure 観点の持ち分（`schema/userData.ts` はドメイン不変条件の CHECK を確認する目的でのみ読んだ）
- スキップ: `packages/core/src/application/di/serverCloudflare.ts`, `.../di/types.ts`, `.../execution/unitOfWork.ts`, `.../__tests__/fakes.ts`, `.../__tests__/fakes/fakeMemoGateway.ts` — DI 配線とテストダブルで Usecase / Infrastructure 観点の持ち分
- スキップ: `packages/core/src/application/identity/__tests__/helpers.ts`, `.../loginWithPassword.test.ts`, `.../logout.test.ts` — identity 側のテストヘルパー移動で memo ドメインの不変条件に関係しない
- スキップ: `docs/frontend_implementation_example.md` — フロント実装例のドキュメントで Frontend 観点の持ち分

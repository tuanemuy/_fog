# レビュー 002 — Domain

ゼロベースで再レビューした。`packages/core/src/domain/memo/` の VO・エンティティ・ポートは
`spec/domains/memo.md` の不変条件・シグネチャとよく一致しており、ラウンド1で問題になった
4点（`MemoBody` の上限単位、`MemoBody.maxLength` の公開、`MemoRevision.reconstruct` の未検証、
`PostMemoInput` の識別子二重表現）はいずれも閉じている。以下は残る問題。

- `MemoBody`: 上限は `codePointLength` によるコードポイント数（`valueObject.ts:47`）。
  `🙂` を 10,000 / 10,001 個並べた2本のテストが単位そのものを固定している。
  trim は空判定にのみ使い、保存値は `raw` をそのまま返す（`valueObject.ts:41-53`）
- ポートは全メソッドが同期（`Promise` を返さない）。`findById(id: MemoId): Versioned<ActiveMemo> | null`
  は `userId` を取らず trashed を返さない。統合テストで active / trashed / 不在の3分岐が検証済み
- `PostMemoInput` は `actor: UserActor` の1本のみで、DO 側も `toActor(input.actor, userId)` と
  RPC の `userId`（＝スタブ選択に使った値）から `Actor` を組み直すため、両者が食い違う状態を作れない
- ドメイン層の import は `domain/*` のみ。`new Date()` / ID 生成 / I/O の混入なし。
  `instanceof` によるエラー判定の新規導入なし（構造的ガード `isBusinessRuleError` / `isRehydrationError` を使用）

## Blockers

なし

## Warnings

- **[W-001]** 日付ジャンプのフォールバック（第2段）の「最も近い」が日単位で測られておらず、古い側が常に約24時間分不利になる
  - 場所: `packages/core/src/adapters/cloudflare/stores/memoRepository.ts:369-380`（`resolveAnchor`）、
    宣言側は `packages/core/src/domain/memo/ports/memoRepository.ts:91-96`
  - 理由: 第1段は「アンカー時刻の直前24時間 ＝ 選択日」で正しく日単位になっているが、
    第2段は `after.posted_at - at` と `at - atOrBefore.posted_at` の比較で、**両側とも選択日の終端からの距離**で測っている。
    古い側の距離には常に選択日の 24 時間分が上乗せされるため、選択日 D が空で、前後の隣接日にメモがある限り
    （古い側のギャップ `g1 < 24h`、新しい側のギャップ `g2 < 24h`）、`g1 + 24h > g2` が必ず成り立ち、
    **実装は例外なく新しい側を選ぶ**。具体例: D にメモが無く、`D-1 23:59` と `D+1 23:00` にメモがあるとき、
    実装は D の1分前にあるメモを捨てて、D の終端から23時間離れたメモへ着地する。
    これは spec/domains/memo.md の `findTimelineAround`「その日にメモがなければ**前後で最も近い**メモの位置」、
    ポート JSDoc の "the nearest memo on either side"、ADR-006 の「前後で最も近いメモに落ちる（等距離なら新しい側）」
    のいずれの記述とも一致しない。「等距離なら新しい側」は**タイブレーク規則**として書かれているが、
    実装では等距離に限らず新しい側が勝つ。既存の jumpToDate テストは、たまたま新しい側が真に近い配置
    （2日 vs 1日）と真の等距離しか置いていないため、この差では倒れない。
  - 提案: どちらかに寄せる。(a) 古い側の距離を窓の先頭から測る（`at - DAY_MS` を基準にする）ようにして
    記述どおりの対称な最近接にする。**その場合 `apps/web/app/components/timeline/format.ts:160-179` の
    `dayJumpAnchor` も同じ基準へ揃える必要がある**（現状は `Math.abs(item.postedAt - endOfDay(day))` で
    リポジトリと同じ非対称規則を持っており、片方だけ直すと着地点が食い違う — ADR-006 が影響として明記している）。
    (b) 挙動を変えないなら、spec 側の言い回しに合わせて直すのではなく、ポート JSDoc・ADR-006 の
    Consequences に「フォールバックの最近接はアンカー時刻からの距離であり、古い側には選択日の24時間が
    上乗せされる（＝隣接日が両側にあるときは必ず新しい側へ落ちる）」と限界を1文で明記する。

- **[W-002]** 二段規則の判別式 `at - posted_at < DAY_MS` の境界を固定するテストが無い
  - 場所: `packages/core/src/adapters/cloudflare/stores/memoRepository.ts:371`、
    テスト側は `packages/core/src/application/memo/__tests__/jumpToDate.integration.test.ts:83-131`
  - 理由: この比較演算子が「選択日の 00:00:00.000 ちょうどのメモは窓に入り、前日の 23:59:59.999 は入らない」
    という日境界そのものを決めている（呼び出し側が `endOfDay` を送る前提と噛み合って初めて暦の日と一致する）。
    現状のテストは同日の 08:00 と翌日 00:30 という中間的な配置しか置いておらず、`<` を `<=` に取り違えても、
    あるいは `DAY_MS` を `DAY_MS - 1` にしても全テストが緑のまま通る。
    CLAUDE.md の「文書に書いた保証には、壊れたときに落ちるテストか型を伴わせる」に照らして、
    ポート JSDoc の "the day is the 24 hours up to and including it" を守るものが現状ない。
    ADR-006 は「`endOfDay` を送る側と窓幅を結び付ける型もテストも無い」と限界を認めているが、
    ここで言っているのは**窓幅そのものの境界**であり、そちらはリポジトリ単体で固定できる。
    `.thread/2/testing.md` のエッジケース5 も「全メモより過去 / 未来」の2手順だけで、
    隣接日に挟まれた空の日は手動でも確認対象になっていない（複数日データの投入手段が無いため。#82）。
  - 提案: `postedAt` を「選択日 00:00:00.000」と「前日 23:59:59.999」に置いた2件のメモを用意し、
    `endOfDay(選択日)` でジャンプしたとき前者がアンカーになり後者はならないケースを1本足す。

- **[W-003]** 「日の終端を渡す」という呼び出し規約が、application 層の公開入口に書かれていない
  - 場所: `packages/core/src/application/memo/jumpToDate.ts:6-33`（`JumpToDateInput.date`）、
    `packages/core/src/application/memo/rpc.ts:59-64`（`JumpToDateRpcInput.dateMs`）
  - 理由: この規約は `format.ts#endOfDay` の JSDoc・ポート JSDoc・ADR-006 の3か所にあるが、
    その間に挟まる `jumpToDate` の JSDoc と `dateMs` の JSDoc には一言もない。
    `JumpToDateInput.date` は `Date` を取るだけに見えるので、日の**先頭**（00:00:00.000）を渡した
    呼び出し元は、第1段の窓が「前日」になり黙って前日のグループへ着地する。
    型でも防げず（`Date` は瞬間しか表さない）、現状の唯一の呼び出し元 `TimelineFeed` が
    `endOfDay` を通しているだけで成り立っている。今後 AI API 経路や別画面が呼ぶときに踏み外す。
  - 提案: `JumpToDateInput.date` に「選択された日の終端の瞬間を渡す。日の先頭を渡すと前日を見ることになる」
    旨を1文足す（`dateMs` にも同様に）。挙動の変更は不要。

- **[W-004]** テストのコメントが実際の間隔と食い違っている
  - 場所: `packages/core/src/application/memo/__tests__/jumpToDate.integration.test.ts:101-103`
  - 理由: `endOfDay(2)` は `BASE + 3*DAY - 1` なので、`dayOf(1)` のメモとの差は「2日**より1ミリ秒短い**」だが、
    コメントは "two days and a millisecond behind" と書いている（新しい側の "a day and a millisecond ahead" は正しい）。
    このテストは W-001 の規則を読む足がかりになる箇所なので、数値の向きが逆なのは紛らわしい。
  - 提案: 文言を実測に合わせる。

## カバレッジ

- 確認: `packages/core/src/domain/memo/valueObject.ts`, `packages/core/src/domain/memo/entity.ts`,
  `packages/core/src/domain/memo/errorCode.ts`, `packages/core/src/domain/memo/ports/memoRepository.ts`,
  `packages/core/src/domain/memo/__tests__/valueObject.test.ts`,
  `packages/core/src/domain/memo/__tests__/entity.test.ts`,
  `.thread/2/plan.md`, `.thread/2/steps.md`, `.thread/2/adr.md`, `.thread/2/progress.md`, `.thread/2/testing.md`
- 判断のために差分外・担当外も参照（指摘の根拠として）:
  `packages/core/src/adapters/cloudflare/stores/memoRepository.ts`（`resolveAnchor` / カーソル / 上限）、
  `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`（memo RPC 入口の VO 再構築）、
  `packages/core/src/application/memo/{postMemo,getTimeline,jumpToDate,showMemoInTimeline,view,rpc,gateway}.ts`、
  `packages/core/src/application/memo/__tests__/*`、
  `apps/web/app/components/timeline/{schema.ts,format.ts,types.ts}`、
  `apps/web/app/components/timeline/TimelineBoard/action.ts`、
  `apps/web/app/components/timeline/TimelineFeed/index.tsx`、
  `packages/core/src/domain/common/{text,version,transactionalRepository}.ts`（差分外）
- スキップ: `packages/core/src/adapters/cloudflare/`（`schema/userData.ts`, `search/*`, `memoGateway.ts`,
  `unitOfWork.ts`, `stores/__tests__/*`, `__tests__/*`）— 永続化・projection・DDL は infrastructure 観点の担当
- スキップ: `packages/core/src/application/`（`di/*`, `execution/unitOfWork.ts`, `identity/__tests__/*`,
  `__tests__/fakes*`）— DI 配線とユースケース層は usecase 観点の担当
- スキップ: `apps/web/app/components/timeline/`（`MemoEntry/`, `TimelineBoard/index.tsx`,
  `TimelineSkeleton/`, `memoText.tsx`, `__tests__/*`）, `apps/web/app/routes/_app/index.tsx`,
  `apps/web/app/presentation/*`, `docs/frontend_implementation_example.md` — frontend 観点の担当
- スキップ: `.thread/2/review/`（`review-001-*.md`, `triage.md`, `triage-keys.md`）— レビューの中間成果物

## 受け入れ基準の確認（Domain に関わる範囲）

- AC-2 の「空文字は投稿不可」: `MemoBody.create` が非空を担保し、
  `postMemo.integration.test.ts` が空 / 空白のみ / 上限超過の3ケースで
  `BusinessRuleError` と「memos・search_entries のいずれも 0 行」を同時に検証している ✓
- AC-4 の「該当日にメモがなければ前後で最も近い位置」: 第1段（選択日）は満たす。
  第2段のフォールバックは W-001 のとおり記述と一致しない
- AC-5 の `targetState` 3値: `showMemoInTimeline` はエラーを投げず3値を返し、
  DO 側は `findByIdIncludingTrashed` で trashed と不在を区別している ✓
- スコープ逸脱: `MemoRepository` は6メソッドに絞られ、`save` / `hardDelete` / リビジョン読み取り /
  ゴミ箱読み取り / 一括 ID 読み取りは宣言されていない。ポート JSDoc に限界が明記されている ✓
  （ただし `recalculatePurgeAfter` はその限界の列挙から漏れている — 指摘には至らない程度）
- `memo` ドメインにイベント型は無く、`enqueueEvent` の呼び出しも無い（ADR-002 / 裁定1 のとおり）✓
- コード内に指摘への弁明・修正経緯の記述は残っていない。経緯は `.thread/2/adr.md` の
  ADR-006「経緯」節と `.thread/2/progress.md` に置かれており、置き場所として妥当 ✓

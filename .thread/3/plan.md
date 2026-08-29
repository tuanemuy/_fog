# 実装計画 — Issue #3: メモ編集・履歴・差分・ロールバック

**Issue:** #3
**作成日:** 2026-08-28
**規模:** 通常
**実装方針:** steps.md

---

本 Issue は spec-slice（`spec-to-issues` が起票した縦スライス）である。**要件の正本は Issue #3 本文の実装チェックリスト 75 行と、その各行が指す `spec/`** であり、本ファイルはそれを検証可能な単位へ束ねたものである（再導出ではない）。

## 目的

タイムライン（P-04）上のインライン編集と、メモ履歴（P-05）でのリビジョン一覧・二点差分・ロールバックを動かす。

## 受け入れ基準

| # | 基準（検証可能な形で） | 由来 | 対応ステップ |
|---|---|---|---|
| AC-1 | **実装チェックリスト 74 行の実装**（Issue #3 本文参照。スタブ・仮実装・部分実装は不可）。全 75 行のうち `DOM-memo-008` は見送りが確定しており（下の「スコープ / 見送り」）分母から外れる | Issue 本文「完了条件」 | 1〜14 |
| AC-2 | **S-TL-04（メモを編集する）** が end-to-end で動く: P-04 の各メモの操作メニューから「編集」を選ぶとインライン編集状態になり、書き換えて保存すると新リビジョンが積まれてタイムラインに最新本文が出る。**メモの位置（`postedAt`）は変わらない**。変更せず保存した場合は新リビジョンが積まれない。空文字への書き換えは保存できない。編集開始後に他者（AI クライアント／別セッション）の編集があった場合は警告（誰が・いつ）が出て、「そのまま保存」で自分の内容が新リビジョンとして積まれ、割り込んだ編集も履歴に残る | spec/scenario/timeline.md#S-TL-04、spec/pages/index.md#P-04 タイムライン、spec/usecases/memo.md#editMemo | 1〜6, 9, 10, 12 |
| AC-3 | **S-TL-05（履歴を見る・ロールバックする）** が end-to-end で動く: P-04 の操作メニュー「履歴」から `/memos/:id/history`（P-05）へ遷移でき、リビジョン一覧（誰が・いつ。AI クライアントはクライアント名で区別）が表示される。任意の二点を選ぶと差分が表示され、選び直すと切り替わる。過去リビジョンの「この内容に戻す」（確認あり）で同内容の新リビジョンが積まれ、**履歴は消えない**。リビジョンが 1 件のみのときは差分・ロールバック操作が出ない。対象メモ不在なら「見つからない」表示＋タイムラインへの導線が出る | spec/scenario/timeline.md#S-TL-05、spec/pages/index.md#P-05 メモ履歴、spec/usecases/memo.md#listMemoRevisions / #diffMemoRevisions / #rollbackMemo | 1〜4, 7, 8, 11, 12 |
| AC-4 | **編集・ロールバックが本体行と同一 `transactionSync` で検索索引を更新する。** `MemoRepository.save` は `packages/core/src/adapters/cloudflare/search/projection.ts` を通じてのみ `search_entries` / `search_fts` を書き、**更新後に旧本文で検索してヒットしない**。no-op（`unchanged`）では索引エントリが作り直されない。DB 例外時は本文・リビジョン・索引のいずれも残らない | Issue #3 コメント（#37 からの引き継ぎ）、spec/inventory/adapter.md `ADP-memo-003`、TC-editMemo-002 / 019、TC-rollbackMemo-002 / 016 | 3, 13 |
| AC-5 | **OCC の契約が透けて出る**: `MemoRepository.save` の 0 行更新は `ConflictError("OPTIMISTIC_LOCK_FAILURE")` として usecase → transport 境界まで届き、アプリ層でリトライされない。`editMemo` の version 不一致は**エラーではなく** `result: "conflict"` の正常応答として返る（2つは別物） | CLAUDE.md「Retry strategy」、spec/usecases/memo.md#editMemo エラーケース、TC-editMemo-006 / 018 | 1, 3, 5, 13 |
| AC-6 | `pnpm typecheck && pnpm lint:fix && pnpm format && pnpm test` が通り、TC 行 59 件（editMemo 19 / listMemoRevisions 10 / diffMemoRevisions 14 / rollbackMemo 16）に対応するテストが実際に走って緑である | CLAUDE.md「Development Commands」、Issue 本文 TC 行 | 13, 14 |

## スコープ

### 見送り — spec と Issue 本文の矛盾（**裁定済み: 実装しない**）

**`DOM-memo-008 memo.edited イベント — spec/domains/memo.md#ドメインイベント`** は、参照先を含め spec 側に実体がない。転記元が4点とも「memo はイベントを定義しない」で一致している:

- `spec/inventory/domain.md` に **`DOM-memo-008` の行自体が存在しない**（`DOM-memo-006` の次が `DOM-memo-013`）
- `spec/domains/memo.md` に **「ドメインイベント」という見出しが無く**、「ドメイン境界に関する前提」が「**memo ドメインはイベントを定義しない**」と明記する
- `spec/usecases/memo.md`「共通事項」が「**memo のユースケースはイベントを1つも発行しない**」と明記する
- `spec/async/index.md` の全数表の最終行が「**User Data DO のイベント型: 0件**」と宣言する（全数表の正本）

**裁定（2026-08-29）: 実装しない。** 起票時のラベル誤りとして確定する。チェックは付けず、完了時に Issue #3 へ理由をコメントする（Issue 本文「完了条件」の手順）。**AC-1 の分母は 74 行。**

前例（`.thread/2/adr.md` ADR-002 の `DOM-memo-007 memo.created`）との一貫性に加え、設計上も rule 2（Outbox）に落ちる効果が1つも無い — 判断の全文は adr.md ADR-001。**将来 consumer が現れたら足す**という順序であって、恒久的な否定ではない。

なお同じ「イベント」由来のラベル誤りが `TC-editMemo-002` / `TC-rollbackMemo-002` にもあるが、こちらは**参照先に実体がある**（台帳の実体は「新リビジョンと projection 更新」）ので行名を捨てて実装する（adr.md ADR-002）。期待結果は AC-4 が引き受ける。

### 含まれないもの

- **メモの削除・ゴミ箱（S-TL-06、`PAGE-timeline-008`、`softDeleteMemo`、`MemoRepository.hardDelete` / `listTrashed` / `recalculatePurgeAfter`）** — Issue #7 / #8 / #9 の担当。P-04 の操作メニューに置くのは **「編集」と「履歴」の2項目だけ**で、「削除」は追加しない（`spec/design/pages/timeline.html` のモックには3項目あるが、3つ目は別スライスの持ち分）
- **`MemoRepository.save` の trashed 経路の呼び出し元** — `ADP-memo-003` は「active はエントリを作り直し、trashed は除去する」を要求するが、trashed へ遷移させる呼び出し元（`softDeleteMemo`）は #7 の持ち分。**`save` 自体は spec どおり両状態を扱えるよう実装するが、trashed 経路の実機確認は本スライスでは行わない**（統合テストで押さえる）
- **AI クライアントによる編集（`update_memo`）** — AI API 用ユースケースはチェックリスト外。`actor: { kind: "aiClient" }` のリビジョンは**読み取り側（履歴一覧・差分・競合警告）だけを実装**し、それを**作る**経路は本スライスに無い。したがって TC-listMemoRevisions-002 / TC-diffMemoRevisions-003 / TC-editMemo-006 の AI actor は、リビジョン行を直接組み立てる統合テストで検証する（実機では別セッションの人間編集で代替 → testing.md）
- **出典導線（`sourceDocuments`）** — #5 の持ち分のまま。本スライスは出典 0 件の状態で検証する（#2 と同じ）
- **検索の読み出し側（`SearchIndexPort.query`・検索ページ P-11）** — #10 の持ち分。本スライスが FTS5 に触れるのは**書き込み側の projection だけ**
- **スキーマ変更** — `memos` / `memo_revisions` / `search_entries` / `search_fts` は #2 が v1 に置き済み。**本 Issue は DDL を1行も足さず、`targetVersion` も動かさない**

## リスクと注意点

- **FTS5 external-content は踏み外しても例外が上がらず、索引だけが黙って壊れる。** 編集は「本文の**更新**」なので、#2 の `insert`（新規エントリ作成）より踏みやすい。削除は特殊コマンド構文（`INSERT INTO search_fts(search_fts, rowid, title, body) VALUES('delete', …)`）で**旧値を渡して**書く必要があり、旧値の読み出しは同じトランザクションの中で行う。**テストは「delete → insert の2文が発行されたこと」ではなく「更新後に旧本文で検索してヒットしないこと」を検証する**（Issue #3 コメント／#37 引き継ぎ）
- **`MemoRepository.save` は `projection.ts` を唯一の書き込み点とする。** 他所から `search_fts` へ直接 SQL を発行しない。呼び忘れは型でもテストでも捕まらない
- **`insertRevision` は書き込みしか実装されていない。** `listRevisions` / `findRevision` は**読み戻し（`Actor` の再構築）を新たに書く**ことになる。`memo_revisions` は `actor_type` / `actor_connection_id` / `actor_client_name` を持つが `Actor.userId` に当たる列を持たないので、`kind: "user"` の再構築材料は DO 自身の locator から補う（`memoRepository.ts` の `ownerId()`）。不整合な行は `SystemError(DataIntegrityError)` へマップする
- **`result: "conflict"` と `ConflictError` は別物で、混ぜると S-TL-04 の警告 UI が成立しない。** version 不一致は**何も書かずに**正常応答で返し、判定通過後の save 競合だけが `ConflictError("OPTIMISTIC_LOCK_FAILURE")` になる（TC-editMemo-006 と TC-editMemo-018 がこの差を分けて要求している）。アプリ層に OCC リトライを置かない（CLAUDE.md「Retry strategy」）
- **`rollbackMemo` は `expectedVersion` を受けない。** editMemo と対称に書きたくなるが、spec は明示的に受けないと決めている（`spec/usecases/memo.md#rollbackMemo`）。UoW 内の読み直しに対する OCC 保存だけで整合を守る
- **ドメイン遷移は usecase ではなく Durable Object のメソッドの中で走る**（`packages/core/src/adapters/cloudflare/userDataDurableObject.ts` の `postMemo` の JSDoc が明記する既存の分担）。`editMemo` / `rollbackMemo` も同じ形に揃える。**リクエスト側コンテナは UoW を持たない**ので、usecase から `UnitOfWorkProvider.run` を呼ぶ形にはならない
- **RPC 境界は primitive のみ。** ブランド型は structured clone を越えないので、`Date` は epoch ms で渡し、VO はDO の中で再構築する（それが2番目の入力検証点）。`toMemoRowView` は現在 `ActiveMemo` 限定なので、履歴閲覧が trashed メモを返す経路（`listMemoRevisions` / `diffMemoRevisions` は trashed でも正常応答）で不足しないか確認が要る
- **不在の判定の仕方が4本で揃っていない。** `listMemoRevisions` は `findByIdIncludingTrashed` で存在確認する（trashed メモの履歴も読める）。`diffMemoRevisions` は存在確認を持たず、`findRevision` が返す null に一本化する（メモ不在・他ユーザー所有・不在番号がすべて同じ `NotFoundError` になる — `spec/usecases/memo.md#diffMemoRevisions` のエラーケース表どおり）。`editMemo` / `rollbackMemo` は `findById`（active のみ）で、trashed を一律 `NotFoundError` にする。`findById` と `findByIdIncludingTrashed` を取り違えると、片方は情報漏れ、もう片方は正当な操作の拒否になる
- **フロントの所有権はミューテーションの種類で分かれる**（CLAUDE.md「Frontend」）。**インライン編集はリスト membership を変えない in-item mutation** なので、リーフ（`MemoEntry`）がサーバー関数・item-local な `useOptimistic`・エラー UI を持つ。`MemoEntry` は現在 `React.memo` 済みのサーバーコンポーネントなので、`"use client"` の島を切り出す構造変更になる。**ロールバックは P-05 という別ページの操作**で、成功後は P-04 へ戻る（TC-11）ため、タイムライン側の楽観更新とは別経路
- **P-05 は新規ルートで、グローバルナビに属さない。** `navTitle(path: NavPath)` は `NAV_ITEMS` の `to` にしか型が通らないため、`head` は `routeHead`（`apps/web/app/presentation/head.ts`）を直接呼ぶ
- **`memoId` は URL パラメータとして外部入力になる。** transport 境界での検証（route の `params` / `validateSearch`、またはサーバー関数の `inputValidator`）が要る。`serverData` は internal-only であり外部入力を通さない（CLAUDE.md「Input validation」）
- **`spec/manual-tests/timeline.md` の TC-08 は「過去日付のメモ」を前提とする**が、過去日付のメモを投入する手段はリポジトリに無い（#82 オープン。`.thread/2/testing.md`「要確認」）。`postedAt` 不変の確認は当日メモで代替せざるを得ず、確認は弱くなる

## テスト方針

チェックリストの TC 行 59 件が要求する期待結果を、性質に応じて振り分ける。置き場・書き方は既存に倣う（`packages/core/src/domain/memo/__tests__/`、`packages/core/src/adapters/cloudflare/stores/__tests__/*.integration.test.ts`、`packages/core/src/application/memo/__tests__/*.integration.test.ts` と `helpers.ts` の `withAccount()`）。

- **ユニット（`pnpm test:unit` / node pool）** — ドメイン側の境界。`Memo.edit` / `Memo.rollback` は既に実装・テスト済みなので、本スライスで足すのは**未カバーの境界だけ**である: `MemoBody` の完全一致等価（TC-editMemo-005）、本文 10,000 / 10,001（TC-editMemo-009 / 010）、空・空白のみ（TC-editMemo-011 / 012）、`RevisionNumber` の 0・負数・非整数（TC-diffMemoRevisions-010 / 011、TC-rollbackMemo-008）、`RevisionMismatch` の防衛線（TC-rollbackMemo-012）。**既存テストが既に押さえている行は重複させず、実装フェーズが既存の `entity.test.ts` / `valueObject.test.ts` を読んで差分だけ足す**
- **統合（`pnpm test:integration` の `durable-objects` プロジェクト）** — リポジトリ実装と usecase の大半。
  - editMemo: 正常系・新リビジョン・`postedAt` 不変・no-op・conflict（AI actor / 別セッション）・「そのまま保存」・NotFound（不在 / trashed / 他ユーザー）・`memoId` 空文字・`expectedVersion` 不正・save 直前の割り込み競合・DB 例外（TC-editMemo-001〜004、006〜008、013〜019）
  - listMemoRevisions: 昇順全件・actor 区別・初版のみ・trashed メモ・ロールバック後の線形履歴・NotFound・空文字・DB 例外（TC-listMemoRevisions-001〜008、010）
  - diffMemoRevisions: 二点取得・逆順・AI actor・最小の二点・trashed・同一番号の `ValidationError`・存在しない番号・メモ不在・他ユーザー・空文字・DB 例外（TC-diffMemoRevisions-001〜009、012、014）
  - rollbackMemo: 正常系・新リビジョンと索引・no-op・AI 編集直後・最新指定・初版への戻し・存在しない番号・NotFound（メモ不在 / trashed / 他ユーザー）・空文字・割り込み競合・DB 例外（TC-rollbackMemo-001〜007、009〜011、013、014、016）
- **索引の統合テスト（AC-4）** — 期待結果は**旧本文で検索してヒットしないこと / 新本文でヒットすること**であり、発行された SQL 文の形ではない。`unchanged` のときにエントリが作り直されないこと、DB 例外時に `memos` / `memo_revisions` / `search_entries` / `search_fts` の4点すべてが変わらないことも押さえる（TC-editMemo-002 / 004 / 019、TC-rollbackMemo-002 / 003 / 016）
- **到達不可の TC 行（TC-listMemoRevisions-009、TC-diffMemoRevisions-013、TC-rollbackMemo-015）** — 「AI トークンから到達不可」は実行時テストではなく**配線分離**（AI 側 presentation に配線しないこと）と、`actor: UserActor` への型の絞り込みで満たす。**AI 側 presentation がまだ存在しないので、本スライスでの担保は「型が `AiClientActor` を拒むこと」と「配線しないこと」の2点**であり、実行時に確かめる対象を持たない。実装フェーズはこの2行を**型レベルの負のテスト（`@ts-expect-error`）またはレビューでの確認**として扱い、無理に実行時テストを作らない
- **フロント** — 既存の方針（`apps/web/app/components/timeline/__tests__/` は純関数のみ、tsx コンポーネント自体のテストは無い）に倣う。差分の計算・整形は presentation の責務（`spec/domains/memo.md`「差分は保存しない」）なので、**差分アルゴリズムは純関数として切り出してユニットテストの対象にする**
- **手動テスト** — `.thread/3/testing.md` に展開する。母集団は `spec/manual-tests/timeline.md` の TC-08 / 09 / 10 / 11 / 26 / 27 / 28 / 29 / 30 / 31 / 32

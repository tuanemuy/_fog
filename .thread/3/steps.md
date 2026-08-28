# 実装手順 — Issue #3

本 Issue は spec-slice のため、**設計は新規に起こさず、チェックリスト各行の定義場所への参照で埋める。** spec が持たない実装詳細（DTO のフィールド名、エラー分岐の具体、境界値の扱い、差分アルゴリズムの選択、ファイル名）は**ここで先取りせず、実装フェーズがコードを読んで決める**。

## 設計

### ドメインモデルへの影響

エンティティ・値オブジェクトへの追加は**無い**。`Memo.edit` / `Memo.rollback` / `MemoRevision` / `MemoBody.equals` / `RevisionNumber` / `MemoErrorCode`（`EmptyBody` / `BodyTooLong` / `InvalidRevisionNumber` / `RevisionMismatch`）はすべて `packages/core/src/domain/memo/{entity,valueObject,errorCode}.ts` に実装済みである。

本 Issue が触るのは**ポート宣言だけ**:

| 台帳 ID | 追加するもの | 定義場所（正本） |
|---|---|---|
| DOM-memo-015 | `MemoRepository.save(memo, expectedVersion)` | `spec/domains/memo.md#MemoRepository`（`spec/inventory/domain.md` L73） |
| DOM-memo-023 | `MemoRepository.listRevisions(memoId)` | `spec/domains/memo.md#MemoRepository`（`spec/inventory/domain.md` L81） |
| DOM-memo-024 | `MemoRepository.findRevision(memoId, revisionNumber)` | `spec/domains/memo.md#MemoRepository`（`spec/inventory/domain.md` L82） |

同期契約（`Promise` を返さない）と `ExpectedVersion<Memo>` / `Versioned<Memo>` の扱いは `spec/domains/memo.md#MemoRepository` の規約段落、および `packages/core/src/domain/common/transactionalRepository.ts` に従う。既存の `packages/core/src/domain/memo/ports/memoRepository.ts` は冒頭の JSDoc で「`save` / revision reads は所有スライスと共に来る」と予告しており、本 Issue がその所有スライスである。

**`DOM-memo-008`（`memo.edited` イベント）は保留** — plan.md「スコープ / 保留」を参照。転記元の spec 4点が「memo はイベントを定義しない」で一致しており、実装するとその4点すべてと矛盾する。

### ユースケース / アプリケーションロジック

| 台帳 ID | ユースケース | 定義場所（正本） |
|---|---|---|
| UC-memo-005 | `editMemo` ★ | `spec/usecases/memo.md#editMemo` |
| UC-memo-006 | `listMemoRevisions` ★ | `spec/usecases/memo.md#listMemoRevisions` |
| UC-memo-007 | `diffMemoRevisions` ★ | `spec/usecases/memo.md#diffMemoRevisions` |
| UC-memo-008 | `rollbackMemo` ★ | `spec/usecases/memo.md#rollbackMemo` |

入力 DTO・出力 DTO・処理フロー・エラーケースは上記 spec の各節が全部持っているので**転記する**。共通の射影（`MemoView` / `ActorView` / `RevisionView` / `ConflictView`）は `spec/usecases/memo.md`「共通事項」が定義する。`MemoView` は `packages/core/src/application/memo/view.ts` に実装済み（`version` を既に露出しており `expectedVersion` にそのまま使える）。`ActorView` / `RevisionView` / `ConflictView` は未実装で本 Issue が足す。

**★ は人間 UI 専用の印**である。`editMemo` / `rollbackMemo` は `actor` を `UserActor` に型で狭めて `AiClientActor` を型エラーで排除し、`actor` を持たない `listMemoRevisions` / `diffMemoRevisions` は AI 側 presentation に配線しないことで排除する（`spec/usecases/memo.md`「共通事項」の二層の保証）。

**既存の分担に従う**: ドメイン遷移と `UnitOfWorkProvider.run` は Durable Object のメソッドの中で走り、usecase は `MemoGateway` 経由で RPC を打つ（`packages/core/src/adapters/cloudflare/userDataDurableObject.ts` の `postMemo` の JSDoc、`packages/core/src/application/memo/gateway.ts`）。この形は #2 が確立したもので、本 Issue で変えない。

### アダプター / 永続化 / 外部連携

| 台帳 ID | 実装するもの | 定義場所（正本） |
|---|---|---|
| ADP-memo-003 | `MemoRepository.save` — OCC 条件付き上書き + **同一トランザクションでの projection 更新** | `spec/inventory/adapter.md` L88、`spec/domains/memo.md#memorepository` |
| ADP-memo-011 | `MemoRepository.listRevisions` — `revisionNumber` 昇順、不在は空配列 | `spec/inventory/adapter.md` L96 |
| ADP-memo-012 | `MemoRepository.findRevision` — 単一取得、なければ null | `spec/inventory/adapter.md` L97 |

**スキーマ変更は無い。** `memos` / `memo_revisions` / `search_entries` / `search_fts` は #2 が v1 に置き済み（`packages/core/src/adapters/cloudflare/schema/userData.ts`）。`targetVersion` を動かさない。

踏襲する既存パターン:

- OCC の条件付き `UPDATE` — `packages/core/src/adapters/cloudflare/stores/userSettingsRepository.ts` の `save`（`updateMatchedRow` で一致行数を読み戻し、0 なら `ConflictError("OPTIMISTIC_LOCK_FAILURE")`）。ヘルパーは `packages/core/src/adapters/cloudflare/rowRunner.ts` の `updateMatchedRow`（`changes()` / `rowsWritten` の使用はその JSDoc が禁じている）
- projection — `packages/core/src/adapters/cloudflare/search/projection.ts` の `upsertSearchEntry` / `removeSearchEntry` / `rebuildSearchEntry`。**`search_entries` / `search_fts` への唯一の書き込み点**（Issue #3 コメント）。既存の呼び出し例は `stores/memoRepository.ts` の `insert` の中
- エラー変換 — 同ファイルの `mapDbError`（`RehydrationError → SystemError(DataIntegrityError)`、その他 `DatabaseError`）

**リビジョンの読み戻しは新規**である。`insertRevision` は書き込みしか実装しておらず、`Actor` の再構築（`actor_type` / `actor_connection_id` / `actor_client_name` から `UserActor` / `AiClientActor` へ）は本 Issue が書く。`Actor.userId` に当たる列は無いので `ownerId()`（`_meta.self_locator`）から補う。

### UI / プレゼンテーション

**Phase 1.5 のデザインゲートはここを見る。** デザインモックは `spec/design/pages/` に既存（新規に描く必要は無い）。

#### 新規画面 — P-05 メモ履歴 `/memos/:id/history`

| 台帳 ID | 内容 | 定義場所（正本） |
|---|---|---|
| PAGE-memo-history-001 | メモ履歴ページ（リビジョン一覧: 誰が・いつ。AI クライアントはクライアント名で表示） | `spec/pages/index.md#P-05 メモ履歴` |
| PAGE-memo-history-002 | 任意二点の選択による差分表示 | 同上 |
| PAGE-memo-history-003 | 「この内容に戻す」（確認あり） | 同上 |

- **デザインモック: `spec/design/pages/memo-history.html`**（既存。トークンは `spec/design/tokens.md`）
- ルートは新規追加。**グローバルナビに属さない**ので `navTitle` は使えず、`head` は `apps/web/app/presentation/head.ts` の `routeHead` を直接呼ぶ（既存ルートの `_app/settings.tsx` 等の書き方を読んで決める）
- 状態（`spec/pages/index.md#P-05`）: 読み込み中 → 一覧表示 / **リビジョンが1件のみ: 差分・ロールバック操作を非表示** / **対象メモ不在（削除済み・ID 不正）: 「見つからない」表示＋タイムラインへの導線** / ロールバック成功: 最新リビジョンに反映されタイムラインへ戻る
- **差分の計算・整形は presentation の責務**（`spec/domains/memo.md`「差分は保存しない」、`spec/usecases/memo.md#diffMemoRevisions`）。usecase は二点の全文とメタデータを返すだけ
- ロールバックは**リスト membership を変える操作ではなく別ページの明示操作**なので、確認 → 実行 → P-04 へ戻る（`spec/manual-tests/timeline.md` TC-11 手順3）。React 19 プリミティブによる pending / エラー UI は必要（CLAUDE.md「Frontend」の三層）

#### 既存画面の変更 — P-04 タイムライン `/`

| 台帳 ID | 内容 | 定義場所（正本） |
|---|---|---|
| PAGE-timeline-006 | メモ編集（インライン） | `spec/pages/index.md#P-04 タイムライン` |
| PAGE-timeline-007 | メモ履歴への遷移 | 同上 |

- **デザインモック: `spec/design/pages/timeline.html`**（既存。「エントリ操作メニュー（ポップオーバー）」のスタイルと、開いた状態のマークアップが末尾にある）
- 各メモに**操作メニュー**を足す。モックには「編集 / 履歴 / 削除」の3項目があるが、**本スライスで配線するのは「編集」と「履歴」の2つだけ**（削除は #7。plan.md スコープ）
- 変更対象は `apps/web/app/components/timeline/MemoEntry/index.tsx`。現在は `React.memo` 済みのサーバーコンポーネントで、その JSDoc が「per-memo アクションメニューは意図的に不在。編集・履歴・削除はそれを実装するスライスのもの」と予告している — **本 Issue がその実装スライスである**
- **所有権**: インライン編集は**リスト membership を変えない in-item mutation** なので、CLAUDE.md「Frontend」の規則どおり**リーフがサーバー関数・item-local な `useOptimistic`・エラー UI を持つ**（リスト所有者 `TimelineBoard` には移さない）。`"use client"` の島を切り出す構造変更になる
- 編集の状態（`spec/pages/index.md#P-04`）: 空文字への書き換えは保存不可 / 変更がなければリビジョンを積まない / **開始後に他者（AI）の編集があった場合は警告を表示してから保存**。警告は `ConflictView`（誰が・いつ・現在本文）を表示し、「そのまま保存」で `expectedVersion = conflict.currentVersion` として再度呼ぶ
- サーバー関数の作法は `apps/web/app/components/timeline/TimelineBoard/action.ts` に倣う（`errorResponseMiddleware` / `validateInput(zodSchema)` / `loadServerDeps` / `requireUserId`）。zod スキーマは `apps/web/app/components/timeline/schema.ts` に集約されている
- **`memoId` は URL パラメータとして外部入力になる** — transport 境界での検証が要る（CLAUDE.md「Input validation」）

### 既存ドキュメントへの影響

無し。`spec/manual-tests/timeline.md` の TC-08〜11 / 26〜32 は未実装機能の手順書として既に書かれており、本 Issue の実装がそれに追いつく側なので stale にならない。

---

## 実装ステップ

チェックリスト 75 行をレイヤーの依存順（domain → adapter → usecase → RPC / DO → frontend → test）に並べ替えて束ねたもの。各ステップの「対象ファイル」は現状のコードから見た**予想であって固定ではない** — 実装フェーズが現物を読んで確定する。

### 1. `MemoRepository` ポートに `save` / `listRevisions` / `findRevision` を宣言する

- **台帳:** DOM-memo-015 / DOM-memo-023 / DOM-memo-024
- **spec:** `spec/domains/memo.md#MemoRepository`、`spec/inventory/domain.md` L73 / L81 / L82
- **対象ファイル:** `packages/core/src/domain/memo/ports/memoRepository.ts`
- **変更内容:** 3メソッドを spec のシグネチャどおり追加する。同期契約を守り、`save` は `ExpectedVersion<Memo>` を必須引数に取る（「読まずに書く」を型エラーにするため）。冒頭 JSDoc の「所有スライスと共に来る」予告を、実際に来た分だけ更新する
- **理由:** これ以降のすべてのステップの型の土台。ポートが無いと adapter も usecase も書けない

### 2. リビジョン行の `Actor` 再構築を書く

- **台帳:** ADP-memo-011 / ADP-memo-012 の前提
- **spec:** `spec/domains/memo.md#MemoRevision`、`spec/usecases/memo.md`「共通事項」の `ActorView`
- **対象ファイル:** `packages/core/src/adapters/cloudflare/stores/memoRepository.ts`
- **変更内容:** `memo_revisions` の行（`actor_type` / `actor_connection_id` / `actor_client_name`）から `Actor` と `MemoRevision` を組み立てる関数を足す。`kind: "user"` の `userId` は `ownerId()` から補う。不整合な行は `mapDbError` 経由で `SystemError(DataIntegrityError)` へ
- **理由:** `insertRevision` は書き込みしか実装されておらず、読み戻し経路が存在しない。ステップ3の2メソッドが両方これに依存する

### 3. `MemoRepository` の `save` / `listRevisions` / `findRevision` を実装する

- **台帳:** ADP-memo-003 / ADP-memo-011 / ADP-memo-012
- **spec:** `spec/inventory/adapter.md` L88 / L96 / L97、Issue #3 コメント（projection の義務）
- **対象ファイル:** `packages/core/src/adapters/cloudflare/stores/memoRepository.ts`
- **変更内容:**
  - `save` — OCC 条件付き `UPDATE`（`updateMatchedRow`。`userSettingsRepository.ts` の `save` に倣う）。0 行更新は `ConflictError("OPTIMISTIC_LOCK_FAILURE")`。**同じ `transactionSync` の中で `projection.ts` を呼ぶ**（active はエントリを作り直し、trashed は除去する）
  - `listRevisions` — `revisionNumber` 昇順。メモ不存在は空配列（存在確認は呼び出し側の責務）
  - `findRevision` — 単一取得。なければ null
- **理由:** チェックリストの ADP 3行。`search_fts` へ他所から直接 SQL を発行しない（`projection.ts` が唯一の書き込み点）

### 4. `ActorView` / `RevisionView` / `ConflictView` の射影を足す

- **spec:** `spec/usecases/memo.md`「共通事項」（`ActorView`）、`#diffMemoRevisions`（`RevisionView`）、`#editMemo`（`ConflictView`）
- **対象ファイル:** `packages/core/src/application/memo/view.ts`
- **変更内容:** 3つの射影型と `Actor` → `ActorView` の変換を足す。`kind: "user"` は**表示名を持たない**（表示は presentation の責務）。`MemoView` は既存のまま使う
- **理由:** UC 4本の出力 DTO がこれを共有する

### 5. `editMemo` / `rollbackMemo` を実装する（書き込み系）

- **台帳:** UC-memo-005 / UC-memo-008
- **spec:** `spec/usecases/memo.md#editMemo` / `#rollbackMemo`
- **対象ファイル:** `packages/core/src/application/memo/{editMemo,rollbackMemo}.ts`（新規）、`packages/core/src/application/memo/{gateway,rpc}.ts`
- **変更内容:** 入力 DTO・出力 DTO・処理フロー・エラーケースを spec の各節から転記する。`actor` は `UserActor` に型で狭める。`editMemo` は `expectedVersion` を取り version 不一致を**エラーではなく** `result: "conflict"` で返す。`rollbackMemo` は `expectedVersion` を**取らない**。gateway / RPC DTO は primitive のみ
- **理由:** S-TL-04 と S-TL-05 の「この内容に戻す」の実体

### 6. `listMemoRevisions` / `diffMemoRevisions` を実装する（読み取り系）

- **台帳:** UC-memo-006 / UC-memo-007
- **spec:** `spec/usecases/memo.md#listMemoRevisions` / `#diffMemoRevisions`
- **対象ファイル:** `packages/core/src/application/memo/{listMemoRevisions,diffMemoRevisions}.ts`（新規）、同 `{gateway,rpc}.ts`
- **変更内容:** 転記する。**存在確認は `findByIdIncludingTrashed`**（trashed メモの履歴閲覧は人間 UI に許される）。`listMemoRevisions` は本文を含めない。`diffMemoRevisions` は**差分を計算しない**（二点の全文を返すだけ）。同一番号は `ValidationError`
- **理由:** P-05 の一覧と差分の実体

### 7. Durable Object の RPC 入口に4メソッドを足す

- **spec:** CLAUDE.md「Errors cross the request Worker ↔ Durable Object boundary as a value envelope」、既存の `postMemo` の JSDoc
- **対象ファイル:** `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`、`packages/core/src/adapters/cloudflare/memoGateway.ts`、`packages/core/src/application/__tests__/fakes/fakeMemoGateway.ts`
- **変更内容:** `editMemo` / `listMemoRevisions` / `diffMemoRevisions` / `rollbackMemo` を `this.envelope(...)` で包んで足す。**ドメイン遷移（`Memo.edit` / `Memo.rollback`）と `UnitOfWorkProvider.run` は DO の中**で走らせる（`postMemo` と同じ形）。VO の再構築が2番目の入力検証点。`toMemoRowView` が `ActiveMemo` 限定なので trashed を返す経路の要否を確認する。fake gateway にも同じメソッドを足す
- **理由:** リクエスト側コンテナは UoW を持たないので、この経路以外に書き込みの手段が無い

### 8. P-05 メモ履歴ページを新設する

- **台帳:** PAGE-memo-history-001 / 002 / 003
- **spec:** `spec/pages/index.md#P-05 メモ履歴`、デザイン `spec/design/pages/memo-history.html`、トークン `spec/design/tokens.md`
- **対象ファイル:** `apps/web/app/routes/_app/` 配下の新規ルート（`/memos/:id/history`）、`apps/web/app/components/` 配下の新規コンポーネント群、`apps/web/app/routeTree.gen.ts`（生成物）
- **変更内容:** リビジョン一覧（誰が・いつ。AI はクライアント名）、二点選択による差分、「この内容に戻す」（確認あり）。4状態（読み込み中 / 1件のみ = 差分・ロールバック非表示 / 対象不在 = 「見つからない」＋タイムライン導線 / 成功 → P-04 へ戻る）。`head` は `routeHead` を直接呼ぶ。`memoId` は transport 境界で検証する
- **理由:** S-TL-05 の器。ここが無いと履歴・差分・ロールバックがどれも到達不能

### 9. 差分の計算・整形を純関数として書く

- **spec:** `spec/domains/memo.md`「差分は保存しない」、`spec/usecases/memo.md#diffMemoRevisions`（「差分の計算・整形は presentation 層の責務」）
- **対象ファイル:** `apps/web/app/components/` 配下（P-05 のコンポーネントに隣接）
- **変更内容:** 二点の全文から追加・削除が判別できる差分を組み立てる。**アルゴリズムの選択は実装フェーズが決める**（spec は「表示時に計算する」以上を規定しない）
- **理由:** ドメインは差分を保持も計算もしない。純関数に切り出すのはユニットテストの対象にするため（plan.md テスト方針）

### 10. P-04 に操作メニューとインライン編集を足す

- **台帳:** PAGE-timeline-006 / PAGE-timeline-007
- **spec:** `spec/pages/index.md#P-04 タイムライン`、デザイン `spec/design/pages/timeline.html`（エントリ操作メニュー）
- **対象ファイル:** `apps/web/app/components/timeline/MemoEntry/index.tsx`（＋新規のクライアント島とサーバー関数）、`apps/web/app/components/timeline/schema.ts`
- **変更内容:** 各メモに操作メニュー（**「編集」「履歴」の2項目のみ**。削除は #7）を足し、「編集」でインライン編集状態へ、「履歴」で P-05 へ遷移する。編集は**リーフ所有**の in-item mutation として、サーバー関数・item-local な `useOptimistic`・エラー UI をリーフが持つ。空文字は保存不可、無変更は no-op、`router.invalidate()` で再ベースする
- **理由:** S-TL-04 の入口であり、P-05 への唯一の導線

### 11. 編集競合の警告 UI を足す

- **spec:** `spec/pages/index.md#P-04`（「開始後に他者（AI）の編集があった場合は警告を表示してから保存」）、`spec/usecases/memo.md#editMemo` の `ConflictView`、`spec/manual-tests/timeline.md` TC-29
- **対象ファイル:** ステップ10 と同じクライアント島
- **変更内容:** `result: "conflict"` を受けたら**保存せずに**警告（誰が・いつ・現在本文）を出し、「そのまま保存」で `expectedVersion = conflict.currentVersion` として再度呼ぶ。`ConflictError("OPTIMISTIC_LOCK_FAILURE")`（save 直前の割り込み）は別扱いで、再取得して再試行を促す
- **理由:** S-TL-04 異常系のうち最も落としやすい分岐。`result: "conflict"` と `ConflictError` を混ぜると成立しない

### 12. ドメイン層の未カバー境界にユニットテストを足す

- **台帳:** TC-editMemo-005 / 009 / 010 / 011 / 012、TC-diffMemoRevisions-010 / 011、TC-rollbackMemo-008 / 012
- **spec:** `spec/testcases/memo/{editMemo,diffMemoRevisions,rollbackMemo}.md`
- **対象ファイル:** `packages/core/src/domain/memo/__tests__/{entity,valueObject}.test.ts`
- **変更内容:** **既存テストが既に押さえている行は重複させない。** 既存の `entity.test.ts` / `valueObject.test.ts` を読み、未カバーの境界（完全一致等価、10,000 / 10,001、空・空白のみ、`RevisionNumber` の 0 / 負数 / 非整数、`RevisionMismatch`）だけを足す
- **理由:** `Memo.edit` / `rollback` は #2 の時点で実装・テスト済みで、本 Issue は差分だけを埋める

### 13. usecase / アダプターの統合テストを足す

- **台帳:** TC 行 59 件のうちステップ12 とステップ14 に属さないもの
- **spec:** `spec/testcases/memo/{editMemo,listMemoRevisions,diffMemoRevisions,rollbackMemo}.md`
- **対象ファイル:** `packages/core/src/application/memo/__tests__/{editMemo,listMemoRevisions,diffMemoRevisions,rollbackMemo}.integration.test.ts`（新規）、`packages/core/src/adapters/cloudflare/stores/__tests__/memoRepository.integration.test.ts`
- **変更内容:** plan.md「テスト方針」の振り分けに従って書く。**索引の検証は「旧本文で検索してヒットしないこと」「新本文でヒットすること」**であり、発行された SQL 文の形ではない。`unchanged` で索引が作り直されないこと、DB 例外で4表すべてが変わらないことも押さえる。ヘルパーは既存の `packages/core/src/application/memo/__tests__/helpers.ts`（`withAccount()`）を使う
- **理由:** チェックリストの TC 行の大半がここで閉じる。AC-4 / AC-5 の担保もここ

### 14. 到達不可の3行を型と配線で満たし、静的ゲートを通す

- **台帳:** TC-listMemoRevisions-009 / TC-diffMemoRevisions-013 / TC-rollbackMemo-015
- **spec:** `spec/usecases/memo.md`「共通事項」の二層の保証、`spec/domains/memo.md`「AI 用に公開しないもの」
- **対象ファイル:** ステップ5・6 の usecase、テスト（型レベルの負のテスト）
- **変更内容:** `rollbackMemo` の `actor` が `AiClientActor` を型で拒むことを `@ts-expect-error` の負のテストで固定する。`listMemoRevisions` / `diffMemoRevisions` は AI 側 presentation に配線しない（AI 側 presentation はまだ存在しないので、**実行時に確かめる対象を持たない**ことを記録して閉じる）。最後に `pnpm --filter @repo/web cf:types` → `pnpm typecheck && pnpm lint:fix && pnpm format && pnpm test`
- **理由:** AC-6。3行は実行時テストで満たすものではないので、無理に作らない

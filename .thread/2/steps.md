# 実装手順 — Issue #2

本 Issue は spec-slice なので、本ファイルは**新規設計ではなく転記**である。各行の定義は `spec/` 側にあり、ここはその参照先とレイヤーの依存順を並べ直したものに留める。spec が持たない実装詳細（DTO のフィールド名・エラー分岐の具体形・関数シグネチャ・境界値の書き分け）はここで先取りせず、実装フェーズがコードと spec を読んで決める。

コーディネーターの裁定2により、**検索 projection の基盤（`search_entries` / `search_fts` の DDL と `projection.ts`）を本スライスで先取りする**。裁定1により、**DOM-memo-007 は spec 側を正として実装しない**。

## 設計

### ドメインモデルへの影響

- **エンティティ / 値オブジェクト**: `spec/domains/memo.md#エンティティ`（`Memo` 集約ルート = `ActiveMemo | TrashedMemo` の直和、`MemoRevision`）、`spec/domains/memo.md#値オブジェクト`（`MemoId` / `MemoBody` / `RevisionNumber` / `TimelineCursor`）。不変条件 1〜8 と振る舞い（`create` / `edit` / `rollback` / `softDelete` / `restore`）の定義も同節。**本スライスが呼ぶのは `create` だけ**だが、型・不変条件・状態遷移は仕様どおり一式を置く（`DOM-memo-001` の要点が「trashed への edit/rollback は型エラー」を含む）
- **ポート**: `spec/domains/memo.md#MemoRepository`。同期契約（`Promise` を返さない）・`userId` を引数に取らない（テナント分離は DO の到達可能性が構造的に保証する）・`ExpectedVersion<Memo>` の発行点は読み取りメソッド側。本スライスで宣言・実装するのは 6 メソッド（`insert` / `insertRevision` / `findById` / `findByIdIncludingTrashed` / `findTimelinePage` / `findTimelineAround`）
- **ドメインイベント**: **無い（裁定1）。** `spec/domains/memo.md`「ドメイン境界に関する前提」が「memo ドメインはイベントを定義しない」と明記し、`spec/usecases/memo.md` 共通事項も「memo のユースケースはイベントを1つも発行しない」、`spec/async/index.md` の全数表も User Data DO のイベント型 0 件。`spec/inventory/domain.md` に `DOM-memo-007` の行自体が無い。→ `adr.md` ADR-002
- **索引エントリの値契約**: `spec/domains/search.md#IndexEntry`（`DOM-search-003`）。projection が受け取る値の形はこれが正。**索引の書き込み側にポートは置かない**（`spec/inventory/adapter.md`「書き込み側のアダプター行は無い」）— 索引の維持は本体を書くトランザクション内の projection 処理である
- **既存の書き方**: `packages/core/src/domain/identity/{valueObject,entity,errorCode}.ts` に倣う（`unique symbol` ブランド + `create` ファクトリのみを生成経路、違反は `BusinessRuleError<XxxErrorCode>` を throw、`reconstruct` は `RehydrationError` に包む）。共通プリミティブは `packages/core/src/domain/common/{transactionalRepository,version,text}.ts`（`codePointLength` が 10,000 文字上限の判定に要る）

### ユースケース / アプリケーションロジック

- `spec/usecases/memo.md#postMemo` / `#getTimeline` / `#jumpToDate` / `#showMemoInTimeline`。入力 DTO・出力 DTO（`MemoView` / `TimelineItemView`）・処理フロー・エラーケースはすべて同ファイルが持つ
- 共通事項（同ファイル冒頭）: 出力 DTO はプリミティブに射影する / `now` と `id` はユースケース冒頭で `clock` `idGenerator` から解決する / 書き込みは**同期コールバック**で完結する / **イベントは1つも発行しない**
- **実行場所の配置は既存 identity の形を踏襲する**（→ `adr.md` ADR-001）。値オブジェクトの再構築と `UnitOfWorkProvider.run` は Durable Object の RPC 入口側で行い、`packages/core/src/application/memo/` のユースケースはリクエスト側のオーケストレーションと DTO 射影を持つ。既存の対応物は `packages/core/src/adapters/cloudflare/userDataDurableObject.ts`（RPC 入口）/ `packages/core/src/application/identity/gateway.ts`（ポート）/ `packages/core/src/application/identity/rpc.ts`（プリミティブのみの境界型）/ `packages/core/src/application/identity/getCurrentUser.ts`（射影するだけのユースケース）

### アダプター / 永続化 / 外部連携

- **スキーマ（memo）**: `spec/database/index.md#memos` / `#memo_revisions`。直和 CHECK、索引 3 本（`memos_timeline_idx` / `memos_trash_idx` / `memos_purge_idx`）、複合 PK `(memo_id, revision_number)`、Actor の直和 CHECK、FK `ON DELETE CASCADE`
- **スキーマ（索引・先取り）**: `spec/database/index.md#search_entries` / `#search_fts`。`rowid INTEGER PRIMARY KEY`（真の rowid alias）、索引 3 本（`search_entries_id_uq` / `search_entries_topic_idx` / `search_entries_order_idx`）、`search_fts` は external-content（`content='search_entries'` / `content_rowid='rowid'` / `tokenize='trigram'`）。tokenizer 方針は `spec/database/index.md#FTS5 の tokenizer 方針`
- **置き場**: `packages/core/src/adapters/cloudflare/schema/userData.ts` の `applyV1` に追記し、`USER_DATA_TABLES` にも足す。`schema/plan.ts` の JSDoc のとおり **v2 を作らず v1 をその場で拡張する**（`targetVersion` は 1 のまま）。既に v1 で初期化済みのローカル DO には新表が来ないので、実機確認の前に `rm -rf apps/web/.wrangler/state` が要る（`docs/runtime_cloudflare.md`「Discarding local DO state」）
- **リポジトリ実装**: `spec/inventory/adapter.md` の `ADP-memo-001` / `002` / `005` / `006` / `009` / `010`。置き場は `packages/core/src/adapters/cloudflare/stores/`（既存 `userSettingsRepository.ts` / `accountStore.ts` と同じ形）。OCC の 0 行更新判定は `rowRunner.ts` の `updateMatchedRow`、不整合行は `SystemError(DataIntegrityError)`
- **UoW への配線**: `packages/core/src/application/execution/unitOfWork.ts` の `UserDataUnitOfWorkContext` に `memoRepository` を足し、`packages/core/src/adapters/cloudflare/unitOfWork.ts` の `UserDataUnitOfWorkProvider.createContext` で生成する
- **カーソル**: `spec/database/index.md#memos`「カーソル比較の実装注記」。`(posted_at, id)` の行値比較。エンコード形はアダプター実装詳細
- **projection**: `packages/core/src/adapters/cloudflare/search/projection.ts` が `search_entries` / `search_fts` への**唯一の書き込み点**。他所から `search_fts` へ直接 SQL を発行しない

### UI / プレゼンテーション

- `spec/pages/index.md#P-04 タイムライン`（機能7項目・状態6項目）と `spec/inventory/frontend.md` の `PAGE-timeline-001`〜`005`。デザインは `spec/design/pages/timeline.html`
- 現状の `apps/web/app/routes/_app/index.tsx` は空状態だけのプレースホルダーで、本スライスがこれを実体化する
- 既存の踏襲先: ストリーミング + スケルトンは `apps/web/app/routes/_app/settings.tsx` + `apps/web/app/components/settings/SettingsSkeleton`、サーバーコンポーネントからのデータ取得は `apps/web/app/components/settings/CurrentUserPanel/index.tsx`（`serverData` + `cache` + `guardStreamedRender`）、`"use client"` 島 + React 19 プリミティブは `apps/web/app/components/auth/LoginForm/`（`useActionState` + `useServerFn` + `inputValidator`）
- **リスト所有はクライアント島が持つ**（CLAUDE.md「Frontend」）: 追加読み込み・絞り込み・日付ジャンプはいずれもリスト membership を変える。投稿はリスト外に生きるフォームの `action` から dispatch する。`docs/frontend_implementation_example.md` が worked example を持つ

---

## 実装ステップ

依存方向の順（内側のレイヤーが先）に並べる。各ステップの「台帳 ID」は Issue #2 本文のチェックリスト行、または裁定2で #10 から先取りした行である（末尾の突き合わせ表を参照）。

### 1. memo ドメインの値オブジェクトとエラーコード

- **台帳 ID:** DOM-memo-003 / DOM-memo-004 / DOM-memo-005 / DOM-memo-006
- **参照:** `spec/domains/memo.md#値オブジェクト`（MemoId / MemoBody / RevisionNumber / TimelineCursor）
- **対象ファイル:** `packages/core/src/domain/memo/valueObject.ts`、`packages/core/src/domain/memo/errorCode.ts`（新規）
- **変更内容:** ブランド型 + `create` ファクトリ。`MemoErrorCode`（`InvalidId` / `EmptyBody` / `BodyTooLong` / `InvalidRevisionNumber` / `InvalidCursor` / `RevisionMismatch`）を `packages/core/src/domain/identity/errorCode.ts` と同形で置く。`MemoBody.equals`、`RevisionNumber.first()` / `next(n)` の補助ファクトリを含む。上限判定は `domain/common/text.ts` の `codePointLength`
- **理由:** 以降のすべての層がこの型を受け渡す。VO 構築が入力検証の2点目である

### 2. Memo / MemoRevision エンティティ

- **台帳 ID:** DOM-memo-001 / DOM-memo-002
- **参照:** `spec/domains/memo.md#Memo（集約ルート）`（不変条件 1〜8・振る舞い・ライフサイクル）、`#MemoRevision`
- **対象ファイル:** `packages/core/src/domain/memo/entity.ts`（新規）
- **変更内容:** `ActiveMemo | TrashedMemo` の直和と `MemoRevision`。純関数ファクトリ `create` / `edit` / `rollback` / `softDelete` / `restore`（`now: Date` と `id` は引数で受ける）。`edit` / `rollback` は `ActiveMemo` のみを受けて trashed への適用を型エラーにする。行からの再水和も同ファイルに置く（`packages/core/src/domain/identity/entity.ts` の `reconstruct` に倣う）
- **理由:** `postMemo` が呼ぶのは `create` だけだが、`DOM-memo-001` の要点は直和と遷移一式を含む

### 3. DOM-memo-007 の見送り記録（裁定1）

- **台帳 ID:** DOM-memo-007（**spec 側を正として見送り。実装しない**）
- **参照:** `spec/domains/memo.md`「ドメイン境界に関する前提」、`spec/usecases/memo.md` 共通事項、`spec/async/index.md` の全数表、`spec/inventory/domain.md`
- **対象ファイル:** なし（Issue #2 へのコメント。ステップ25 でまとめて出す）
- **変更内容:** `memo.created` に対応する spec 要素が存在しないこと（inventory に `DOM-memo-007` の行が無く、上記3ファイルとも「memo はイベントを発行しない」で一致）を根拠として、チェックを付けずに理由を Issue コメントへ残す。**`memo` ドメインにイベント型を作らない・`enqueueEvent` を呼ばない**ことがこのステップの実装上の帰結である
- **理由:** Issue 本文「完了条件」が見送り行の扱いを定めている。裁定は `adr.md` ADR-002 に記録済み

### 4. MemoRepository ポートの宣言

- **台帳 ID:** DOM-memo-013 / DOM-memo-014 / DOM-memo-017 / DOM-memo-018 / DOM-memo-021 / DOM-memo-022
- **参照:** `spec/domains/memo.md#MemoRepository`（メソッド表とエラーケース表）
- **対象ファイル:** `packages/core/src/domain/memo/ports/memoRepository.ts`（新規）
- **変更内容:** 6 メソッドを同期契約で宣言する。`findTimelinePage` / `findTimelineAround` の引数・戻り値の形は spec の型定義どおり。`packages/core/src/domain/identity/ports/userSettingsRepository.ts` の書き方に倣う
- **理由:** アダプターとユースケースの双方がこの契約に閉じる

### 5. `memos` / `memo_revisions` のスキーマ

- **台帳 ID:** ADP-memos-001 / ADP-memo-revisions-001
- **参照:** `spec/database/index.md#memos` / `#memo_revisions`
- **対象ファイル:** `packages/core/src/adapters/cloudflare/schema/userData.ts`
- **変更内容:** `applyV1` に 2 テーブルと索引 3 本を追加し、`USER_DATA_TABLES` に足す。`targetVersion` は 1 のまま（`schema/plan.ts` の v1 その場拡張の規約）。`schema.integration.test.ts` は名前の全リストを突き合わせるので、そちらの期待値も更新する
- **理由:** リポジトリ実装の前提。索引名がカーソルページングの計画を決める

### 6. `search_entries` / `search_fts` のスキーマ（#10 から先取り・裁定2）

- **台帳 ID:** ADP-search-entries-001 / ADP-search-fts-001（**#10 から先取り**）
- **参照:** `spec/database/index.md#search_entries` / `#search_fts` / `#FTS5 の tokenizer 方針`
- **対象ファイル:** `packages/core/src/adapters/cloudflare/schema/userData.ts`
- **変更内容:** **物理形は spec の定義を正として転記する**（新規設計しない）。`search_entries`（`rowid INTEGER PRIMARY KEY` + 7 列 + 索引 3 本）と `search_fts`（external-content の仮想テーブル）を `applyV1` に足し、`USER_DATA_TABLES` にも足す。マイグレーション・バージョニングの作法は現物（`schema/userData.ts` の `applyV1` / `schema/plan.ts` の `MigrationPlan` JSDoc / `migrationGate.ts`）を読んで踏襲する。**`targetVersion` は 1 のまま**
- **理由:** `ADP-memo-001` が要求する projection の書き込み先。#37 が提供しないまま CLOSED になっており、#10 を待つと `ADP-memo-001` と `TC-postMemo-003` が完了できない

### 7. `projection.ts` の新設（#10 から先取り・裁定2）

- **台帳 ID:** —（値の契約は `spec/domains/search.md#IndexEntry` = `DOM-search-003`。索引の書き込み側にポートは置かない）
- **参照:** `spec/database/index.md#search_fts`（削除の特殊コマンド構文・「旧値で delete → 新値で insert」の2段）、`spec/domains/search.md`「インデックスの維持」、Issue #2 のコメント（#37 からの引き継ぎ）
- **対象ファイル:** `packages/core/src/adapters/cloudflare/search/projection.ts`（新規）
- **変更内容:** `upsertSearchEntry(sql, entry)`（作成・更新・復元）/ `removeSearchEntry(sql, id)`（ハードデリート・ゴミ箱への移動）/ `rebuildSearchEntry(sql, entry)`（本体から作り直す）を公開する。**削除は特殊コマンド構文で書く**: `INSERT INTO search_fts(search_fts, rowid, title, body) VALUES('delete', <旧 rowid>, <旧 title>, <旧 body>)`。旧値の読み出しは同じトランザクションの中で行う。`title` / `body` は NFKC 正規化 + trim 済みの値を入れ、原文は本体テーブルに残す。**このモジュールを `search_entries` / `search_fts` への唯一の書き込み点とし、他所から `search_fts` へ直接 SQL を発行しない**
- **理由:** 同上。`DELETE FROM search_fts WHERE rowid = ?` は例外を上げずに索引を壊すので、正しい構文をこのモジュールの内側に閉じる。`removeSearchEntry` / `rebuildSearchEntry` は本スライスに呼び出し元を持たない（削除・復元経路は #7 / #8 / #9）が、3本まとめて置くことで書き込み点の唯一性が成立する

### 8. MemoRepository の書き込み実装（projection 呼び出しを含む）

- **台帳 ID:** ADP-memo-001 / ADP-memo-002
- **参照:** `spec/inventory/adapter.md`（`ADP-memo-001` / `ADP-memo-002`）、`spec/domains/memo.md#MemoRepository` のエラーケース表
- **対象ファイル:** `packages/core/src/adapters/cloudflare/stores/memoRepository.ts`（新規）
- **変更内容:** `insert`（version 0 の初回挿入）と `insertRevision`（追記のみ）。**`insert` は memo 本体行を書くのと同一 `transactionSync` の中で `upsertSearchEntry` を呼ぶ。** PK 重複・一意制約違反・DB 障害は `SystemError(DatabaseError)` に翻訳する
- **理由:** `postMemo` の書き込み経路。索引の維持義務の履行者はここ

### 9. MemoRepository の単体読み取り実装

- **台帳 ID:** ADP-memo-005 / ADP-memo-006
- **参照:** `spec/inventory/adapter.md`（`ADP-memo-005` / `ADP-memo-006`）、`spec/database/index.md#memos`
- **対象ファイル:** `packages/core/src/adapters/cloudflare/stores/memoRepository.ts`
- **変更内容:** `findById`（PK 引き + `status = 'active'`）と `findByIdIncludingTrashed`（status 条件なし、`Versioned<Memo>`）。`userId` の述語は書かない。行の再水和が不整合なら `SystemError(DataIntegrityError)`
- **理由:** `showMemoInTimeline` が対象状態の判定に `findByIdIncludingTrashed` を使う

### 10. MemoRepository のタイムライン読み取り実装

- **台帳 ID:** ADP-memo-009 / ADP-memo-010
- **参照:** `spec/inventory/adapter.md`（`ADP-memo-009` / `ADP-memo-010`）、`spec/database/index.md#memos`「カーソル比較の実装注記」、`spec/domains/memo.md#MemoRepository` の `findTimelinePage` / `findTimelineAround` 行
- **対象ファイル:** `packages/core/src/adapters/cloudflare/stores/memoRepository.ts`
- **変更内容:** `memos_timeline_idx` に対する `(posted_at, id)` の行値比較による双方向カーソルページングと、日付 / メモアンカーの前後ページ + `olderCursor` / `newerCursor`。`items` は方向によらず常に `postedAt` 降順。`keyword` は索引範囲内の部分一致（`LIKE`。FTS5 には寄せない）。`TimelineCursor` のエンコード / デコードもここに閉じ、デコード不能・limit 範囲外・`direction: "newer"` で `cursor: null` はいずれも `ValidationError`
- **理由:** 本スライスの読み取りの中核。索引の選択が性能契約そのもの

### 11. UnitOfWork コンテキストと DO の RPC 入口

- **台帳 ID:** —（上の DOM / ADP 行を配線する接続ステップ）
- **参照:** `spec/usecases/memo.md` 共通事項「書き込みは同期コールバックで行う」、CLAUDE.md「Unit of Work」、`adr.md` ADR-001
- **対象ファイル:** `packages/core/src/application/execution/unitOfWork.ts`、`packages/core/src/adapters/cloudflare/unitOfWork.ts`、`packages/core/src/adapters/cloudflare/userDataDurableObject.ts`、`packages/core/src/application/memo/rpc.ts` / `gateway.ts`（新規）、`packages/core/src/application/di/types.ts`、`packages/core/src/adapters/cloudflare/identityGateway.ts` に相当する memo 側のゲートウェイ実装
- **変更内容:** `UserDataUnitOfWorkContext` に `memoRepository` を足す。DO に 4 本の RPC 入口を置き、`envelope` + `runUnitOfWork` で包む（VO の再構築は入口側。境界を渡るのはプリミティブのみ）。リクエスト側からの到達経路をポートとして宣言し、コンテナへ足す。**`enqueueEvent` は使わない**（裁定1）
- **理由:** ユースケースがストレージへ届く唯一の経路。ここが無いと 12〜15 が書けない

### 12. postMemo ユースケース

- **台帳 ID:** UC-memo-001
- **参照:** `spec/usecases/memo.md#postMemo`（入力 DTO / 出力 DTO / 処理フロー / エラーケース）
- **対象ファイル:** `packages/core/src/application/memo/postMemo.ts`、`packages/core/src/application/memo/view.ts`（新規）
- **変更内容:** `actor` を `UserActor` に限定する。`MemoView` の射影を `view.ts` に置く（`packages/core/src/application/identity/view.ts` に倣う）
- **理由:** S-TL-01 の実体

### 13. getTimeline ユースケース

- **台帳 ID:** UC-memo-002
- **参照:** `spec/usecases/memo.md#getTimeline`
- **対象ファイル:** `packages/core/src/application/memo/getTimeline.ts`、`view.ts`
- **変更内容:** `findTimelinePage` の結果を `TimelineItemView` へ射影する。`sourceDocuments` は本スライスでは空配列（plan.md スコープ）。0 件はエラーにしない
- **理由:** S-TL-02 と S-TL-03 の絞り込み半分（`filterTimeline` は本ユースケースの `keyword` 指定として実現する）

### 14. jumpToDate ユースケース

- **台帳 ID:** UC-memo-003
- **参照:** `spec/usecases/memo.md#jumpToDate`
- **対象ファイル:** `packages/core/src/application/memo/jumpToDate.ts`
- **変更内容:** `findTimelineAround({ kind: "date" })` の結果と両方向カーソルを返す。0 件は `items: []` + 両カーソル null。`date` 不正は `ValidationError`
- **理由:** S-TL-03 の日付ジャンプ半分

### 15. showMemoInTimeline ユースケース

- **台帳 ID:** UC-memo-004
- **参照:** `spec/usecases/memo.md#showMemoInTimeline`
- **対象ファイル:** `packages/core/src/application/memo/showMemoInTimeline.ts`
- **変更内容:** `findByIdIncludingTrashed` で `targetState` を `"found" / "trashed" / "notFound"` に決め、found のときだけ `findTimelineAround({ kind: "memo" })` を引く。trashed / notFound はエラーにしない
- **理由:** P-04 の位置指定表示の受け口

### 16. タイムラインページの実体化（一覧表示・空状態・スケルトン・位置指定表示）

- **台帳 ID:** PAGE-timeline-001
- **参照:** `spec/pages/index.md#P-04 タイムライン`、`spec/inventory/frontend.md#PAGE-timeline-001`、`spec/design/pages/timeline.html`
- **対象ファイル:** `apps/web/app/routes/_app/index.tsx`、`apps/web/app/components/timeline/`（新規）
- **変更内容:** 現在のプレースホルダーを、ローダーが `renderServerComponent(...)` を **await せずに** 転送するストリーミングルートへ差し替える。日付見出しのグルーピング（UI の表示上の概念であり、ユースケースは関知しない）、Markdown 軽装飾の整形、`<Suspense>` + 実 DOM に形を合わせたスケルトン、空状態の案内、位置指定遷移でのスクロール＋ハイライトと不在時のフォールバック通知。リスト所有はローダーで種を受ける `"use client"` 島が持つ
- **理由:** 以降の 17〜20 はすべてこの所有者の状態遷移として乗る

### 17. メモ投稿

- **台帳 ID:** PAGE-timeline-002
- **参照:** `spec/pages/index.md#P-04`（投稿欄・投稿失敗の状態）、`spec/inventory/frontend.md#PAGE-timeline-002`、`docs/frontend_implementation_example.md`
- **対象ファイル:** `apps/web/app/components/timeline/`（投稿欄とその `action.ts`）
- **変更内容:** 常設投稿欄を `"use client"` 島にし、`createServerFn` + `inputValidator` の server function を `useActionState` から呼ぶ。空文字は投稿不可。失敗時は入力内容を保持したままエラー＋リトライ。投稿はフォームの `action` から dispatch し、リスト所有側が楽観追加と `router.invalidate()` による再ベースを行う
- **理由:** S-TL-01。三層目（楽観 / pending UI）は必須で、素の `<form>` 直結は既定の失敗形

### 18. 無限スクロール追加読み込み

- **台帳 ID:** PAGE-timeline-003
- **参照:** `spec/pages/index.md#P-04`（追加読み込み中の状態）、`spec/inventory/frontend.md#PAGE-timeline-003`
- **対象ファイル:** `apps/web/app/components/timeline/`
- **変更内容:** スクロールで `getTimeline` を `nextCursor` 付きで継続呼び出しし、末尾にローディングを出す。終端（`nextCursor: null`）で止める
- **理由:** S-TL-02

### 19. キーワード絞り込み・解除

- **台帳 ID:** PAGE-timeline-004
- **参照:** `spec/pages/index.md#P-04`（絞り込み結果0件の状態）、`spec/inventory/frontend.md#PAGE-timeline-004`
- **対象ファイル:** `apps/web/app/components/timeline/`、`apps/web/app/routes/_app/index.tsx`
- **変更内容:** 絞り込み欄と解除導線。結果 0 件は「見つからなかった」表示＋解除導線。URL に載せる場合は `validateSearch`、クライアント投稿なら `inputValidator` が transport 境界の検証点
- **理由:** S-TL-03 前半

### 20. 日付ジャンプ

- **台帳 ID:** PAGE-timeline-005
- **参照:** `spec/pages/index.md#P-04`、`spec/inventory/frontend.md#PAGE-timeline-005`
- **対象ファイル:** `apps/web/app/components/timeline/`
- **変更内容:** 日付指定 UI から `jumpToDate` を呼び、`olderCursor` / `newerCursor` から両方向の継続読み込みへ接続する。該当日にメモがなければ前後で最も近い位置（判定はリポジトリ契約側）
- **理由:** S-TL-03 後半

### 21. postMemo と projection のテスト

- **台帳 ID:** TC-postMemo-001 / 002 / 003 / 004 / 005 / 006 / 007 / 008 / 009 / 010 / 011 / 012 / 013
- **参照:** `spec/testcases/memo/postMemo.md`（L7〜L19）、`spec/inventory/test.md`、`spec/database/index.md#search_fts`
- **対象ファイル:** `packages/core/src/domain/memo/__tests__/`（VO・エンティティのユニット）、`packages/core/src/application/memo/__tests__/postMemo.integration.test.ts`、`packages/core/src/adapters/cloudflare/search/__tests__/projection.integration.test.ts`（新規）
- **変更内容:** 本文の境界値・空判定・コードポイント数判定・前後空白の保存・非構造テキストの保存はユニット。正常系の `MemoView` と初版リビジョンの同時記録・同一本文の連続投稿は統合。
  - **TC-postMemo-003（projection への反映）**: 期待結果は「投稿したメモが同一 `transactionSync` で索引に入り、**直後の検索からヒットする**」。**「delete → insert の2文が発行されたこと」は検証しない**（壊れた実装でも通る）。`SearchIndexPort.query` は #10 のままなので、`search_fts` に対する最小の MATCH 問い合わせで確認する
  - **TC-postMemo-013（insert DB 例外）**: 期待結果に「トランザクションはロールバックされ、メモ・リビジョン・**インデックスエントリのいずれも記録されない**」が含まれる。`memos` / `memo_revisions` / `search_entries` / `search_fts` の**4点すべて**が空であることを確認する
  - `projection.ts` 自体の整合（更新後に**旧値で検索してヒットしないこと**）も統合テストで押さえる
- **理由:** plan.md「テスト方針」の振り分けに対応。索引の壊れ方は例外を伴わないので、検索結果でしか検出できない

### 22. getTimeline のテスト

- **台帳 ID:** TC-getTimeline-001 〜 TC-getTimeline-025
- **参照:** `spec/testcases/memo/getTimeline.md`（L7〜L31）、`spec/inventory/test.md`
- **対象ファイル:** `packages/core/src/application/memo/__tests__/getTimeline.integration.test.ts`
- **変更内容:** 初期ページ / 両方向継続 / 両端終端 / 同時刻の安定ソート（001〜006）、keyword（007〜009）、0 件（010）、出典導線（011〜014 は出典 0 件までを検証。plan.md スコープ）、trashed 除外（015）、テナント分離（016）、limit / cursor の境界とエラー種別（017〜024）、DB 例外（025）
- **理由:** 同上

### 23. jumpToDate のテスト

- **台帳 ID:** TC-jumpToDate-001 〜 TC-jumpToDate-016
- **参照:** `spec/testcases/memo/jumpToDate.md`（L7〜L22）、`spec/inventory/test.md`
- **対象ファイル:** `packages/core/src/application/memo/__tests__/jumpToDate.integration.test.ts`
- **変更内容:** 正常系 / 両方向継続（001・002）、最近接と全メモの外側の日付（003〜005）、0 件（006）、keyword 継続中のジャンプと一致 0 件（007・008）、出典導線（009 は出典 0 件まで）、trashed 除外（010）、テナント分離（011）、limit 境界と範囲外（012〜014）、date 不正（015）、DB 例外（016）
- **理由:** 同上

### 24. showMemoInTimeline のテスト

- **台帳 ID:** TC-showMemoInTimeline-001 〜 TC-showMemoInTimeline-013
- **参照:** `spec/testcases/memo/showMemoInTimeline.md`（L7〜L19）、`spec/inventory/test.md`
- **対象ファイル:** `packages/core/src/application/memo/__tests__/showMemoInTimeline.integration.test.ts`
- **変更内容:** found の正常系と最新 / 最古 / 唯一の各端（001〜004）、カーソルからの継続（005）、出典導線（006 は出典 0 件まで）、trashed / 不在 / 他ユーザー所有の 3 状態がエラーにならないこと（007〜009）、limit 境界と範囲外（010・011）、`memoId` 空文字（012）、DB 例外（013）
- **理由:** 同上

### 25. 品質ゲート・手動検証・申し送り

- **台帳 ID:** —
- **参照:** CLAUDE.md「Development Commands」、`.thread/2/testing.md`
- **対象ファイル:** —
- **変更内容:**
  1. `pnpm typecheck && pnpm lint:fix && pnpm format && pnpm test` を通す
  2. `.thread/2/testing.md` の確認項目を実行する
  3. **Issue #2 へコメント**: `DOM-memo-007` を spec 側を正として見送った理由（裁定1）
  4. **Issue #10 へ申し送りコメント**: `ADP-search-entries-001` / `ADP-search-fts-001` を #2 で実装済みであること、`projection.ts` が索引への唯一の書き込み点であること（裁定2）
- **理由:** Issue 本文「完了条件」と「検証」の締め

---

## 台帳 ID の突き合わせ

Issue #2 本文のチェックリスト **97 行**（うち 1 行は spec 側を正として見送り）＋ #10 から先取りした **2 行** ＝ **99 行**。

| レイヤー | 台帳 ID | 件数 | ステップ | 備考 |
|---|---|---|---|---|
| domain | DOM-memo-003 / 004 / 005 / 006 | 4 | 1 | |
| domain | DOM-memo-001 / 002 | 2 | 2 | |
| domain | DOM-memo-007 | 1 | 3 | **spec 側を正として見送り**（裁定1・ADR-002）。実装せず Issue へ理由をコメント |
| domain | DOM-memo-013 / 014 / 017 / 018 / 021 / 022 | 6 | 4 | |
| adapter | ADP-memos-001 / ADP-memo-revisions-001 | 2 | 5 | |
| adapter | ADP-search-entries-001 / ADP-search-fts-001 | 2 | 6 | **#10 から先取り**（裁定2）。完了時に #10 へ申し送り |
| adapter | ADP-memo-001 / 002 | 2 | 8 | `ADP-memo-001` は同一 `transactionSync` で `upsertSearchEntry` を呼ぶ |
| adapter | ADP-memo-005 / 006 | 2 | 9 | |
| adapter | ADP-memo-009 / 010 | 2 | 10 | |
| usecase | UC-memo-001 | 1 | 12 | |
| usecase | UC-memo-002 | 1 | 13 | |
| usecase | UC-memo-003 | 1 | 14 | |
| usecase | UC-memo-004 | 1 | 15 | |
| frontend | PAGE-timeline-001 | 1 | 16 | |
| frontend | PAGE-timeline-002 | 1 | 17 | |
| frontend | PAGE-timeline-003 | 1 | 18 | |
| frontend | PAGE-timeline-004 | 1 | 19 | |
| frontend | PAGE-timeline-005 | 1 | 20 | |
| test | TC-postMemo-001 〜 013 | 13 | 21 | TC-postMemo-003 は「projection への反映」（行名の誤りは無視し参照先を正とする） |
| test | TC-getTimeline-001 〜 025 | 25 | 22 | 011〜014 は出典 0 件まで |
| test | TC-jumpToDate-001 〜 016 | 16 | 23 | 009 は出典 0 件まで |
| test | TC-showMemoInTimeline-001 〜 013 | 13 | 24 | 006 は出典 0 件まで |
| **合計** | | **99** | | Issue 本文 97 行（実装 96 / 見送り 1）＋ 先取り 2 行 |

内訳: domain 13（うち見送り 1）/ adapter 10（うち先取り 2）/ usecase 4 / frontend 5 / test 67。ステップ 7（`projection.ts` の新設）・11（UoW と RPC の配線）・25（品質ゲートと申し送り）は台帳 ID を持たない接続・締めのステップである。

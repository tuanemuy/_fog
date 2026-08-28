# 実装計画 — Issue #2: タイムライン: メモ投稿・閲覧・絞り込み・日付ジャンプ

**Issue:** #2
**作成日:** 2026-08-26
**規模:** 通常
**実装方針:** steps.md

---

## 目的

タイムライン（P-04）でメモを投稿し、日付見出しグルーピング・無限スクロール・キーワード絞り込み・日付ジャンプ・位置指定表示で閲覧できるようにする。

## 受け入れ基準

本 Issue は spec-slice（`spec-to-issues` が起票した縦スライス）であり、要件の正本は Issue 本文の実装チェックリストと、その各行が指す `spec/` である。ここでは検証可能な単位に束ねる。

| # | 基準（検証可能な形で） | 由来 | 対応ステップ |
|---|---|---|---|
| AC-1 | 実装チェックリスト全 97 行の実装（Issue #2 本文参照。スタブ・仮実装・部分実装は不可）。ただし DOM-memo-007 は spec に実体がないため見送り、理由を Issue へコメントする（→ スコープ） | Issue 本文「完了条件」、裁定1 | 1〜25 |
| AC-2 | **S-TL-01（メモを投稿する）** が end-to-end で動く: `/` の常設投稿欄から投稿すると、遷移・リロードなしにタイムライン最新位置へ表示され、入力欄が空に戻る。空文字は投稿不可。失敗時は入力内容を保持したままエラー＋リトライ導線が出る | spec/scenario/timeline.md#S-TL-01、spec/pages/index.md#P-04 タイムライン | 12, 16, 17, 21 |
| AC-3 | **S-TL-02（タイムラインを閲覧する）** が end-to-end で動く: メモが新しい順に日付見出しでグルーピング表示され、スクロールで過去分が順次読み込まれる。0 件は空状態の案内、読み込み中はスケルトン、追加読み込み中は末尾にローディングが出る | spec/scenario/timeline.md#S-TL-02、spec/pages/index.md#P-04 タイムライン | 13, 16, 18, 22 |
| AC-4 | **S-TL-03（絞り込み・日付ジャンプ）** が end-to-end で動く: キーワードで絞り込み・解除でき、一致 0 件は「見つからなかった」表示＋解除導線が出る。日付指定でその位置へジャンプでき、該当日にメモがなければ前後で最も近い位置が表示される | spec/scenario/timeline.md#S-TL-03、spec/pages/index.md#P-04 タイムライン | 13, 14, 19, 20, 22, 23 |
| AC-5 | 他画面からの位置指定遷移で該当メモへスクロール＋ハイライトされ、対象が不在・trashed なら通知して通常タイムラインへフォールバックする（`targetState` の3値がすべて画面で分岐する） | spec/pages/index.md#P-04 タイムライン、spec/usecases/memo.md#showMemoInTimeline | 15, 16, 24 |
| AC-6 | **投稿したメモが本体行と同一 `transactionSync` で検索索引に入り、直後の検索からヒットする。** `packages/core/src/adapters/cloudflare/search/projection.ts` が `search_entries` / `search_fts` への唯一の書き込み点であり、他所から `search_fts` へ直接 SQL を発行していない。`insert` が DB 例外で倒れたときはメモ・リビジョン・索引エントリのいずれも残らない | 裁定2（TC-postMemo-003 / TC-postMemo-013、spec/database/index.md#search_entries / #search_fts、spec/domains/search.md#IndexEntry） | 6, 7, 8, 21 |
| AC-7 | `pnpm typecheck && pnpm lint:fix && pnpm format && pnpm test` が通る | CLAUDE.md「Development Commands」 | 25 |

## スコープ

### 本スライスで先取りするもの（裁定2）

`ADP-memo-001` は「本体行を書くのと同じ `transactionSync` で `search_entries` / `search_fts` の projection を更新する」ことを要求するが、その呼び出し先（DDL と projection モジュール）はリポジトリに存在せず、#37 は CLOSED のまま提供していない。**#10 を待たず本スライスで作る。**

- `packages/core/src/adapters/cloudflare/schema/userData.ts` に `search_entries` / `search_fts` の DDL を追加する。**物理形は `spec/database/index.md#search_entries` / `#search_fts` の定義を正として転記する**（新規設計しない）。マイグレーション・バージョニングの作法は現物（`schema/userData.ts` / `schema/plan.ts` / `migrationGate.ts`）を読んで踏襲する
- `packages/core/src/adapters/cloudflare/search/projection.ts` を新設し、`upsertSearchEntry(sql, entry)` / `removeSearchEntry(sql, id)` / `rebuildSearchEntry(sql, entry)` を公開する。値の契約は `spec/domains/search.md#IndexEntry`（`DOM-search-003`）
- **FTS5 external-content の削除は特殊コマンド構文で書く**: `INSERT INTO search_fts(search_fts, rowid, title, body) VALUES('delete', <旧 rowid>, <旧 title>, <旧 body>)`。`DELETE FROM search_fts WHERE rowid = ?` は誤りで、**踏み外しても例外は上がらず索引だけが黙って壊れる**
- `MemoRepository.insert`（`ADP-memo-001`）は memo 本体行を書くのと同一 `transactionSync` の中で `upsertSearchEntry` を呼ぶ。`projection.ts` を唯一の書き込み点とし、他所から `search_fts` へ直接 SQL を発行しない
- **#10 のチェックリスト行 `ADP-search-entries-001` / `ADP-search-fts-001` を先取りする。** 完了時に Issue #10 へ「この2行は #2 で実装済み」の申し送りコメントを出す。#10 に残るのは `DOM-search-001`〜`004` と `ADP-search-001`（`SearchIndexPort.query`）および検索ページ側である

### 含まれないもの

- **DOM-memo-007「memo.created イベント」（裁定1）** — **spec に実体がないため実装しない。** `spec/inventory/domain.md` に `DOM-memo-007` の行自体が存在せず（DOM-memo-006 の次が DOM-memo-013）、`spec/domains/memo.md`「ドメイン境界に関する前提」・`spec/usecases/memo.md` 共通事項・`spec/async/index.md` の全数表（User Data DO のイベント型 0 件）の3つとも「memo はイベントを発行しない」で一致する。Issue 起票時のラベル誤りとして確定。**チェックは付けず、完了時に Issue #2 へ理由をコメントする**（Issue 本文「完了条件」の手順）。→ adr.md ADR-002
  - 同じラベル誤りが `TC-postMemo-003` にもある（Issue 本文は「memo.created イベント」だが、`spec/inventory/test.md` の実体は「projection への反映」で、参照先 `spec/testcases/memo/postMemo.md#L9` の中身も FTS5 projection）。**こちらは行名を無視し参照先を正として実装する**（上の「先取りするもの」）
- **`getTimeline` / `jumpToDate` / `showMemoInTimeline` の `sourceDocuments`（出典導線）の完成** — ドキュメントスライス（S5・Issue #5）の要素が揃って完成する。**本スライスでは出典 0 件の状態で検証する**（Issue 本文「検証」の注記）。逆引きに必要な knowledge 側のポート（`DocumentRepository.listSourceLinksByMemos` / `listByIdsIncludingTrashed`）と `source_links` / `documents` テーブルは #5 の持ち分であり、本 Issue のチェックリストに含まれない。したがって出典導線を対象とする TC 行（TC-getTimeline-011 / 012 / 013 / 014、TC-jumpToDate-009、TC-showMemoInTimeline-006）は「出典 0 件で `sourceDocuments: []` が返る」ところまでを検証範囲とする
- **メモの編集・履歴・差分・ロールバック（S-TL-04 / S-TL-05、PAGE-timeline-006 / 007、UC editMemo / listMemoRevisions / diffMemoRevisions / rollbackMemo、`MemoRepository.save` / `listRevisions` / `findRevision`）** — Issue #3 の担当。チェックリストに含まれない
- **メモの削除・ゴミ箱（S-TL-06、PAGE-timeline-008、softDeleteMemo、`MemoRepository.hardDelete` / `listTrashed` / `recalculatePurgeAfter`）** — Issue #7 / #8 / #9 の担当。したがって `projection.ts` の `removeSearchEntry` / `rebuildSearchEntry` は**本スライスでは呼び出し元を持たない**（モジュールとしては置くが、削除・復元経路の配線は各スライスの持ち分）
- **出典導線の遷移先（S-TL-07、PAGE-timeline-009、knowledge ドメイン一式）** — Issue #5 の担当
- **AI API 用ユースケース（post_memo / update_memo / recent_memos / get / delete）** — チェックリスト外。`MemoRepository.listActiveByIds` / `listByIdsIncludingTrashed` も同様に含まれない
- **検索の読み出し側（`SearchIndexPort.query` = `ADP-search-001`・`DOM-search-001`〜`004`・検索ページ P-11）** — Issue #10 の持ち分のまま。本スライスが先取りするのは索引の**書き込み側**だけである

## リスクと注意点

- **FTS5 external-content は踏み外しても例外が上がらず、索引だけが黙って壊れる。** 削除は特殊コマンド構文（`INSERT INTO search_fts(search_fts, rowid, title, body) VALUES('delete', …)`）で、旧値を渡して書く。旧値の読み出しは同じトランザクションの中で行う。型でもテストでも捕まらない誤りなので、**テストは「delete → insert の2文が発行されたこと」ではなく「更新後に旧値で検索してヒットしないこと」「投稿直後に新値で検索してヒットすること」を検証する**（Issue #2 のコメント／#37 引き継ぎ）
- **`search_entries` の PK は `rowid INTEGER PRIMARY KEY`**（真の rowid alias で VACUUM でも再採番されない）。`search_fts` の `content_rowid` がこれを参照する。**`rowid` は DO の外の DTO に出さない**（外へ出す識別子は `id` = `MemoId` / `DocumentId`）
- **`memos` / `memo_revisions` / `search_entries` / `search_fts` は v1 を「その場で」拡張する。** `schema/plan.ts` の JSDoc のとおり、初回本番デプロイまでは v2 を足さず v1 を拡張する規約。`targetVersion` を動かさないこと。`USER_DATA_TABLES` の追記漏れは `schema.integration.test.ts` が名前の全リストを突き合わせて検出する。**既に v1 で初期化済みのローカル DO には新表が来ない** — 確認前に `rm -rf apps/web/.wrangler/state` が要る（`docs/runtime_cloudflare.md`「Discarding local DO state」）
- **カーソルの物理形は行値比較の索引に一致させる。** `memos_timeline_idx (posted_at DESC, id DESC) WHERE status='active'` に対し `(posted_at, id) < (?, ?)` / `> (?, ?)` で引く。`TimelineCursor` の中身はアダプター実装詳細でありドメイン・application 層は解釈しない。デコード不能は**アダプター境界で `ValidationError`**、非空違反は**VO 構築で `BusinessRuleError(InvalidCursor)`** と、2つの層で別のエラーになる（TC-getTimeline-022 と TC-getTimeline-024 がこの差を分けて要求している）
- **`keyword` の絞り込みは索引範囲内の `LIKE '%...%'` スキャンであり、索引で解決されない。** 全文検索（FTS5）に寄せてはならない — それは #10 の別契約（`SearchIndexPort.query`）である。本スライスが FTS5 に触れるのは**書き込み側の projection だけ**
- **書き込みは同期コールバックの中で完結する。** `UnitOfWorkProvider.run` の callback に `async` を書くと型エラーになる。`enqueueEvent` は使わない（memo はイベントを1件も発行しない → 裁定1）
- **フロントの3層は必須。** 投稿は「サーバーコンポーネントで取得 → `"use client"` 島 → React 19 プリミティブ」の三層で、投稿欄は**リスト外に生きるフォーム**なので `action` から dispatch し、リスト所有はローダーで種を受けるクライアント島が持つ（CLAUDE.md「Frontend」）。無限スクロール・絞り込み・日付ジャンプはいずれもリスト所有側の状態遷移になる
- **絞り込み・日付ジャンプの入力は transport 境界で検証する。** URL 由来なら `validateSearch`、クライアント投稿なら `serverAction` の `inputValidator`。`serverData` は internal-only であり外部入力を通さない
- **`showMemoInTimeline` の3状態はエラーではない。** `targetState: "trashed" / "notFound"` を例外にすると P-04 のフォールバック表示が成立しない（TC-showMemoInTimeline-007 / 008 / 009）

## テスト方針

チェックリストの TC 行 67 件が要求する期待結果を、その性質に応じて2つのプールへ振り分ける。

- **ユニット（`pnpm test:unit` / node pool）** — ドメインの VO・エンティティ。`MemoBody` の非空 / 10,000 コードポイント上限 / 前後空白の保存 / サロゲートペア（TC-postMemo-004 / 005 / 006 / 007 / 008 / 009 / 010 / 011）、`RevisionNumber` / `MemoId` / `TimelineCursor` の制約、`Memo.create` が初版リビジョンを必ず伴うこと（TC-postMemo-002）。既存の `packages/core/src/domain/identity/__tests__/` の書き方（`*.test.ts` + `*.property.test.ts`）に倣う
- **統合（`pnpm test:integration` の `durable-objects` プロジェクト）** — リポジトリ実装とユースケース。カーソルページングの重複・欠落なし（TC-getTimeline-001〜006）、keyword 絞り込み（007〜009）、0 件（010）、trashed 除外（015）、テナント分離（016）、limit / cursor の境界と `ValidationError`（017〜024）、DB 例外の `SystemError(DatabaseError)`（025）、日付ジャンプの最近接・両方向継続（TC-jumpToDate-001〜008、012〜016）、位置指定表示の3状態と両端（TC-showMemoInTimeline-001〜005、007〜013）、投稿の正常系（TC-postMemo-001、012）。既存の `packages/core/src/adapters/cloudflare/stores/__tests__/*.integration.test.ts` と `packages/core/src/application/identity/__tests__/*.integration.test.ts` の置き場・書き方に倣う
- **projection の統合テスト（裁定2）**
  - **TC-postMemo-003** — 期待結果は「投稿したメモが同一 `transactionSync` で索引に入り、**直後の検索からヒットする**」。**「delete → insert の2文が発行されたこと」は検証しない**（壊れた実装でも通るため）。読み出しは #10 の `SearchIndexPort.query` がまだ無いので、`search_fts` に対する最小の MATCH 問い合わせで確認する（`packages/core/src/adapters/cloudflare/search/probe.ts` に相当する読みを本スライスが置く場合はそれを使う）
  - **TC-postMemo-013** — 期待結果に「トランザクションはロールバックされ、メモ・リビジョン・**インデックスエントリのいずれも記録されない**」が含まれる（`spec/testcases/memo/postMemo.md#L19`）。`memos` / `memo_revisions` に加えて `search_entries` / `search_fts` の3点すべてが空であることを確認する
  - `projection.ts` 自体のトランザクション整合（旧値で引いてヒットしないこと）も統合テストで押さえる。置き場は `packages/core/src/adapters/cloudflare/search/__tests__/projection.integration.test.ts`
- **出典導線の TC（TC-getTimeline-011〜014、TC-jumpToDate-009、TC-showMemoInTimeline-006）** — 上のスコープのとおり、本スライスでは「出典 0 件で `sourceDocuments: []`」までを検証する
- **手動テスト** — `.thread/2/testing.md` に展開する。`spec/manual-tests/timeline.md` の TC-01〜TC-08 相当（投稿・連続投稿・日付見出し・無限スクロール・絞り込み・解除・日付ジャンプ）が母集団で、複数日データを要するケースは投入手段の実在に依存する（testing.md「確認環境」の「要確認」を参照）

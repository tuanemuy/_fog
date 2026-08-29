# 実装計画 — Issue #5: ドキュメント作成・閲覧・出典リンク

**Issue:** #5
**作成日:** 2026-08-29
**規模:** 通常
**実装方針:** steps.md

---

## 目的

ドキュメントの新規作成（P-09 新規モード・出典メモ紐付け）とドキュメント閲覧（P-08）、およびメモ⇄ドキュメントの出典導線（P-04 タイムライン側・P-07 トピック詳細側）を、ドメインからフロントエンドまで縦に通して動かす。

## 受け入れ基準

| # | 基準（検証可能な形で） | 由来 | 対応ステップ |
|---|---|---|---|
| AC-1 | Issue #5 本文の実装チェックリスト全 99 行が実装されている（スタブ・仮実装・部分実装は不可）。見送るのは DOM-knowledge-022 の 1 行のみで、理由を Issue コメントに残す | Issue 本文「完了条件」 | 1〜15 |
| AC-2 | **S-DT-04**: `/topics/:id/documents/new` でタイトル・本文を入力し、出典メモを検索・選択して保存すると、ドキュメントが作成されて P-08 へ遷移し、P-07 の配下ドキュメント一覧にも現れる。タイトル空では保存できない | spec/scenario/document.md#S-DT-04 | 8, 12, 14 |
| AC-3 | **S-DT-05（閲覧側）**: P-08 が本文を整形表示し、「元になったメモ」を本文と別領域に投稿日時付きで表示する。出典 0 件なら当該領域を表示しない。ドキュメント不在時は「見つからない」表示＋所属トピック／トピック一覧への導線が出る | spec/pages/index.md#P-08 | 9, 10, 13 |
| AC-4 | **S-DT-07**: P-08 の「元になったメモ」から任意のメモを選ぶとタイムラインの該当位置へ遷移する。ソフトデリート済みメモは「削除済みのメモ」表示で遷移不可、ハードデリート済みメモは項目自体が現れない | spec/scenario/document.md#S-DT-07 | 10, 13 |
| AC-5 | **S-TL-07**: タイムラインの各メモに「→ ドキュメントX」導線が（複数可で）表示され、タップで P-08 へ遷移する。参照先がソフトデリート済みなら「削除済みのドキュメント」表示で遷移不可、ハードデリート済みなら導線自体が出ない | spec/scenario/timeline.md#S-TL-07 | 11 |
| AC-6 | チェックリストの TC 行 56 件（TC-createDocument-001〜025 / TC-getDocument-001〜009 / TC-listDocumentSourceMemos-001〜012 / TC-listDocumentsReferencingMemo-001〜010）が自動テストとして存在し、`pnpm test` で green | Issue 本文チェックリスト | 15 |
| AC-7 | ドキュメント作成と同一 `transactionSync` で検索インデックスが更新されている: 作成直後に本文語で検索してヒットし、出典メモ側エントリの `source_ids` に新ドキュメント ID が入っている（「新値でヒット／旧値でヒットしない」形で検証する。発行 SQL の本数では検証しない） | Issue コメント（#37 からの引き継ぎ）、spec/domains/search.md「インデックスの維持」 | 6, 15 |
| AC-8 | createDocument が作成先トピックを touch し、並行する `trashTopic` / `updateTopic` と OCC で直列化される（TC-createDocument-021/022/023 が green。トピックの `version` が 1 進み、内容は不変） | spec/usecases/knowledge.md#createDocument 手順 6 | 8, 15 |
| AC-9 | `pnpm typecheck && pnpm lint:fix && pnpm format` が clean、`pnpm test` が green | CLAUDE.md | 全ステップ |

## スコープ

### 含まれないもの

- **P-09 の編集モード（`/documents/:id/edit`）とその固有挙動** — 現内容の読み込み・変更理由入力欄・競合警告・`editDocument` ユースケース。Issue 本文の注記どおり S6 の担当。本 Issue が作るのは **新規モードのみ**
- **P-08 の編集・履歴・削除への導線**（PAGE-document-004 / 005 / 006）と P-10 ドキュメント履歴（`listDocumentRevisions` / `diffDocumentRevisions` / `rollbackDocument`）
- **trash 系**（`trashDocument` / `trashTopic` の配下削除・復元・ハードデリート・`deleteSourceLinksByMemo`）と、それに伴う `Document.softDelete` / `restore` / `moveToTopic`、`DocumentRepository.save` / `delete` / `listTrashedBy*` / `recalculatePurgeAfter`
- **AI 経路**（MCP `create_document` / `get` の配線、`editDocumentByAi`）。ユースケース自体は AI 公開面を持つが、presentation 側の配線は本 Issue のチェックリストに無い
- **検索ページ・検索ユースケース**（#10）。P-09 の出典メモ検索は既存のタイムライン読み取り（`getTimeline` の `keyword` 絞り込み）で賄い、新しい検索ユースケースを起こさない
- **DOM-knowledge-022「document.created イベント」** — spec と矛盾するため見送る（下の「spec と Issue 本文の矛盾」）。判断の経緯は adr.md ADR-001
- ドメイン／ポートは **本スライスの持ち分だけ**を実装する。`Document.edit` / `rollback` / トラッシュ遷移、`DocumentRepository` の未使用メソッドは実装せず、既存の `// **Limit: ...**` JSDoc の書式に倣って「どのスライスが持ってくるか」を書き足す（`packages/core/src/domain/knowledge/entity.ts` の `Document`、`ports/documentRepository.ts`、`domain/memo/ports/memoRepository.ts` に既にあるパターン）。これは仮実装ではなく、#2 / #4 が確立したスライス分割の記法である

## spec と Issue 本文の矛盾

- **DOM-knowledge-022「document.created イベント」は spec に存在しない。**
  - `spec/domains/knowledge.md` 冒頭: 「**knowledge ドメインはイベントを定義しない** — consumer が無く、業務上の変更履歴は `document_revisions` が持つからである」
  - `spec/inventory/domain.md`: `DOM-knowledge-014` の次は `DOM-knowledge-028` で、015〜027 の行は存在しない（台帳から削除済み）
  - `spec/async/index.md` の全数表: 「User Data DO のイベント型: 0 件」の行を明示的に持つ
  - `spec/usecases/knowledge.md` 共通事項: 「knowledge のユースケースはイベントを1つも発行しない」
  - → Issue 起票時の台帳が旧版（#37 以前、検索索引を Outbox consumer が維持していた設計）の ID を拾ったもの。実装すると spec の3ファイルに反するため**実装しない**。Issue の完了条件が定める手順に従い、チェックを付けず理由を Issue コメントに残す

## リスクと注意点

- **projection の呼び忘れは型でもテストでも捕まらない。** `documents` / `source_links` の本体行を書くリポジトリ実装は、同じ `transactionSync` の中で `packages/core/src/adapters/cloudflare/search/projection.ts` を呼ぶ義務を負う（Issue #5 のコメント＝#37 からの引き継ぎ）。FTS5 external-content は踏み外しても例外が上がらず、索引だけが黙って壊れる。テストは「発行 SQL の本数」ではなく「検索結果」で書く（参考: `packages/core/src/adapters/cloudflare/search/__tests__/projection.integration.test.ts`）
- **ドキュメント作成は自分のエントリだけでは閉じない。** 出典メモ側のエントリも同一トランザクションで作り直す必要がある（`source_ids` の反映）。`currentSourceIds` / `rebuildSearchEntry` が projection モジュールにある
- **createDocument のトピック touch を書き落とすと、レース排除が消える。** 「ソフトデリート済みトピック配下に active ドキュメントが生まれる」状態を防いでいるのはこの touch だけで、落としてもテストの多くは通ってしまう（TC-021/022/023 が唯一の防壁）
- **タイムラインの出典導線は 3 経路ある。** `getTimeline` / `jumpToDate` / `showMemoInTimeline` はいずれも `toTimelineItemView`（`packages/core/src/application/memo/view.ts`）を通り、`sourceDocuments` は現在つねに空配列で「knowledge スライスが埋める」と JSDoc に明記されている。DO 側の読み取りで埋めれば 3 経路とも揃うが、片方だけを埋めると導線の出るページと出ないページが混ざる
- **UoW コールバックは完全同期。** `UnitOfWorkProvider.run` の中に `await` は書けない（型エラー）。出典メモの検証・トピックの読み直し・insert 群・projection 更新はすべて 1 つの同期コールバックに収める
- **`schema_version` は v1 のまま。** `documents` / `document_revisions` / `source_links` の DDL は `packages/core/src/adapters/cloudflare/schema/userData.ts` に既にあり、未デプロイのため v2 を足さない（`schema/plan.ts` の JSDoc が正本）。本 Issue でスキーマ変更が要るとしたら v1 の中に足す
- **他ユーザー所有のケースはコードで検証しない。** テナント分離は DO の到達可能性で構造的に保証されるため、TC の「他ユーザー所有 → NotFound」は `userId` 照合ではなく「別 DO に存在しない」ことで満たす

## テスト方針

- **ユースケース統合テスト**（`packages/core/src/application/knowledge/__tests__/*.integration.test.ts`、既存の `createTopic` / `getTopic` の書式に倣う）で TC 行 56 件を実装する
  - `TC-createDocument-001〜025` — 正常系（出典あり／なし）、`changeReason` の既定値「作成」補完（省略・空白のみ）、出典 ID の重複除去、archived トピック配下への作成、境界値（本文 0 / 1,000,000 / 1,000,001 文字、タイトル 200 / 201 文字・改行・空、changeReason 200 / 201 文字・改行）、トピック不在・ゴミ箱内・他ユーザー、出典の一部不在／ゴミ箱内／他ユーザーで**全体失敗**、出典 ID 空文字、トピック touch の OCC 競合 2 件と touch の副作用範囲、AI 経由の作成、`insertSourceLinks` の DB 例外 → `SystemError(DatabaseError)` と UoW 全体のロールバック
  - `TC-getDocument-001〜009` — 正常系、空本文、出典一覧を**含まない**こと、不在・ゴミ箱内・他ユーザー、`documentId` 空文字、AI 経由、`findById` の DB 例外
  - `TC-listDocumentSourceMemos-001〜012` — 正常系、編集後メモの snippet が最新であること、ソフトデリート済みは `deleted: true` で残る／ハードデリート済みは現れない／全滅で空配列、出典なし、一括取得（N+1 回避）、ゴミ箱内ドキュメントでも取得できる、不在・他ユーザー・空文字、`listByIdsIncludingTrashed` の DB 例外
  - `TC-listDocumentsReferencingMemo-001〜010` — 正常系、ソフトデリート済み参照元は `deleted: true`／ハードデリート済みは非表示、0 件、一括取得（N+1 回避）、メモ自身がソフトデリート済みでも取得できる、不在・他ユーザー・空文字、`listSourceLinksByMemo` の DB 例外
- **アダプター統合テスト**（`packages/core/src/adapters/cloudflare/stores/__tests__/`、既存 `memoRepository.integration.test.ts` の書式）で `DocumentRepository` の書き込み・読み取りと projection 反映を検証する。projection は「作成直後に本文語で検索してヒットする」「出典メモのエントリに新ドキュメント ID が入る」という**検索結果ベース**で書く
- **ドメイン単体テスト**（`packages/core/src/domain/knowledge/__tests__/`）に `Document.create` の生成物（`version: 0` / `latestRevision: 1` / リビジョン #1 / SourceLink の重複除去）と、追加した値オブジェクト（`DocumentRevisionId` / `ChangeReason` / `RevisionNumber.first` / `next`）の境界値を足す
- **フロントエンド**は既存の `apps/web/app/components/*/__tests__/` の粒度に合わせる。導線・空状態・削除済み表示（遷移不可）の分岐を優先する
- N+1 回避（TC-listDocumentSourceMemos-007 / TC-listDocumentsReferencingMemo-005）は、一括取得ポートを経由していることを観測できる形（呼び出し回数の記録など、既存テストの fake の作り方に従う）で検証する

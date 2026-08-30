# 残存課題 — Issue #98

**作成日:** 2026-08-30

## 既知の制限

### 1. AC-7 の型レベルアサーションが steps.md のリテラルな形と異なる

- **内容**: steps.md は `type _NoEntityListRead = ...` というトップレベルの型エイリアスで書くよう指示していたが、その形はトップレベルで TS6196（未使用型エイリアス）になり、`export` を付けると Biome の `lint/suspicious/noExportsInTest` が発火する。AC-7 自身が参照している先例 `apps/web/app/.../requestContainerConfig.test.ts:61-74` の形（`it()` 内の `const reach = ...; void reach;`）を採用した。
- **理由**: 判断の経緯は `.thread/98/adr.md` ADR-008 に記録。
- **影響範囲**: AC-7 の検証は「`type _NoEntityListRead` という文字列の有無」ではなく、`@ts-expect-error` ディレクティブと `listActiveByTopic` の到達不能性で行う。検出力は変異スポットチェックで実測済み（`KnowledgeReadContext` の `Pick` に `"listActiveByTopic"` を足すと TS2578 と TS2741 の2本が red）。

### 2. `spec/inventory/usecase.md` の UC-knowledge-004（getTopic）は document 側の読みの名前を持たない

- **内容**: steps.md の仕分けでこの行は「据え置き」バケット（memo 側の `listByIdsIncludingTrashed` を指す行）だったため、`listActiveSummariesByTopic` への言及を足さず変更前の状態のままにしてある。
- **理由**: 仕分け表と AC-4 の件数ゲートは変更前の 64 行のロスターを前提にしており、据え置きバケットの行に手を入れるとゲートが崩れる。
- **影響範囲**: 台帳のこの行は `getTopic` が使う document 側の読みの名前を持たないままになる。`getTopic` 自体は ADR-004 のフォローアップ Issue（Phase 5 で起票）で射影化を検討する対象なので、そのときに合わせて更新するのが自然。

## フォローアップが必要な作業

- **`getTopic` 経由の読み取りの射影化**（steps.md step 13 / AC-12）— P-08 の所属トピック名表示のためだけに `getTopic` が配下ドキュメント一覧と関連メモまで読んでいる件、および `NewDocumentFeed`（P-09）の同型。`TopicRepository.listByIds` の返り値が `Versioned<Topic>` で新規約の4点目に反することも含む。骨子は `.thread/98/adr.md` ADR-004。**Phase 5 でメインが起票する。**
- **#6 への引き渡し** — #6 が新設する `DocumentRepository.listRevisions` / `listDocumentRevisions` は、`spec/domains/index.md` の「読み取り射影（サマリ）」の規約に従って最初から射影の形で書く。

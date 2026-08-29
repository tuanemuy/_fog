# 残存課題 — Issue #5: ドキュメント作成・閲覧・出典リンク

**Issue:** #5
**記録日:** 2026-08-29

チェックリスト 99 行のうち 98 行を実装済み。以下は実装しきれなかった項目と、実装に伴う既知の制限。

## 見送った実装

### DOM-knowledge-022 document.created イベント

- **内容:** Issue 本文のチェックリストにある `document.created` ドメインイベントを実装しない。
- **理由:** spec 4 箇所（`spec/domains/knowledge.md`「knowledge ドメインはイベントを定義しない」/ `spec/async/index.md` の全数表「User Data DO のイベント型: 0 件」/ `spec/usecases/knowledge.md`「イベントを1つも発行しない」/ `spec/inventory/domain.md` は DOM-knowledge-015〜027 を台帳から削除済み）が一致してイベントの不在を述べており、起票時に #37 以前の旧設計の ID を拾ったもの。実装すると `spec/async/index.md` の全数表と矛盾する。
- **影響範囲:** なし。この Issue の対象シナリオ（S-DT-04/05, S-DT-07, S-TL-07）はイベントを使わない。
- **決定の記録:** `.thread/5/adr.md` ADR-001。ユーザー確認済み。

## 既知の制限

### TC-createDocument-021/022 の検証形が spec の字面と一致しない

- **内容:** spec は「トピック touch と trashTopic / updateTopic の競合」で `ConflictError` を期待する形で書かれているが、実装したテストは「作成前のトークンを握る側が負ける」形で検証している。
- **理由:** Unit of Work のコールバックが完全同期であるため、トピックの読みと touch が同一 `transactionSync` に入る。createDocument 側から見た `ConflictError` は構造的に到達不能で、競合は必ず相手側（trashTopic / updateTopic）が負ける形になる。
- **影響範囲:** 競合そのものは排除できており、テストは意図した不変条件を検出する（変異スポットチェックで red 確認済み）。ただし後続の implement-audit / spec-sync が spec との字面の差を乖離として再検出しうる。
- **決定の記録:** `.thread/5/adr.md` ADR-002。

### P-08 が所属トピック名のために配下一覧まで読む

- **内容:** P-08（ドキュメントページ）は所属トピック名を表示するために `getTopic` を 1 本追加で読むが、`getTopic` は配下ドキュメント一覧と関連メモも返すため、P-08 が描かない一覧の読み取り代を払っている。
- **理由:** トピック名だけを返す読み取り経路が現状の DO RPC に存在せず、本スライスのスコープ内で新設しなかった。
- **影響範囲:** 1 ドキュメントあたり 1 回の余分な行読み取り。DO 内の SQLite 読み取りでネットワークを跨がないため実用上の遅延は小さいが、配下ドキュメントが多いトピックでは読み取り量が増える。`DocumentFeed` の JSDoc に Limit として明記済み。
- **決定の記録:** `.thread/5/adr.md` ADR-005（追随案を併記）。

### insertRevision の ConflictError 判定がドライバのメッセージ文字列に依存

- **内容:** `insertRevision` の一意制約違反を `ConflictError` に翻訳する判定が、ドライバの例外メッセージに対する `/unique constraint failed/i` と `revision_number` の照合で行われている。
- **理由:** Cloudflare の SQLite ドライバが制約違反を型付きのエラーコードで返さず、メッセージ文字列しか手掛かりがない。
- **影響範囲:** SQLite / ドライバが将来メッセージの文言を変えると、この分岐が外れて `DatabaseError` に落ちる（`ConflictError` にならない）。型でも lint でも捕まらず、統合テストが唯一の防壁。JSDoc に Limit として明記済み。

## フォローアップが必要な作業

### docs/frontend_implementation_example.md の preamble 未更新

- **内容:** 本スライスは「Suspense によるフラグメントストリーミング」と「新規作成フォーム（`useActionState` + `router.invalidate()`）」の参照実装を新たに追加したが、`docs/frontend_implementation_example.md` の preamble にある「どのパターンにどこで出荷済みの参照実装があるか」の記録は更新していない。
- **理由:** ドキュメント更新は本 Issue のスコープ外と判断した。
- **影響範囲:** 後続の実装者が参照実装の所在を preamble から辿れない。

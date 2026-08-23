# PR Review #004 — feat(identity): クレデンシャル基盤とログインの到達性検査

**PR:** #78
**Date:** 2026-08-23
**Round:** 4回目

## Summary

- Blockers: 0
- Warnings: 4
- Verdict: **APPROVED**（Blocker ゼロ。完了判定は台帳の fix ゼロなので、本ラウンドの fix を直して次ラウンドへ）

## レイヤー別ファイル

- Domain: review-004-domain.md（B: 0 / W: 2）
- Application: review-004-application.md（B: 0 / W: 0）
- Adapter: review-004-adapter.md（B: 0 / W: 1）
- Presentation: review-004-presentation.md（B: 0 / W: 1）
- **Spec: 休止**（R2・R3 と2周続けて `fix` ゼロ。台帳のラウンドブロックに記録済み）

## カバレッジ

対象127ファイル。

- 確認申告ゼロのファイル: `.thread/64/` の作業記録、および **`spec/**` の一部**（spec 観点の休止による）
  - `spec/` のうち `spec/domains/identity.md` / `spec/inventory/domain.md` は Domain が、`spec/usecases/identity.md` は Application が、`spec/async/index.md` / `spec/database/index.md` / `spec/rotation/index.md` は Adapter が、それぞれ実装との突き合わせのため確認済み
  - **残る `spec/` ファイルは、完了前の確認ラウンド（General Review 1体）で拾う**

## 推移

- R1: Blockers 7 / Warnings 34
- R2: Blockers 4 / Warnings 18
- R3: Blockers 1 / Warnings 19
- **R4: Blockers 0 / Warnings 4**

**Application 観点は指摘ゼロ**（R3 の Warning 3件がすべて解消され、UoW の同期契約・4 phase saga の同一トランザクション性・ログインの非区別性と観測値 CAS・`getCurrentUser` のエラー契約はいずれも実効テストで守られていることを確認）。

## 指摘一覧

### Blockers

なし。

### Warnings

- [W-001] `ports/credentialLocatorStore.ts:record + stores/credentialLocatorStore.ts/契約と実装の不整合` — `record` の単調非減少が「全行」に効かず、引数が保存済み最大値を超えると世代間で `credentialVersion` が分岐し、`advanceCredentialVersion` の「戻り値が一意」という自らの前提を破る（呼び出し元は今日は未到達、テストも未踏）（Domain）
- [W-002] `domain/identity/valueObject.ts:Email/canonical化` — **末尾ドメインドット**（`user@example.com.`）を畳まないため、同一メールボックスが別クレデンシャルへ割れる（重複アカウント／本人締め出し）。畳むか、限界として1文明記するか（Domain）
- [W-003] `stores/credentialMappingStore.ts:reserveCredential/テスト網羅` — 同一 `operation_id` で収束する `ON CONFLICT DO UPDATE` 側だけがテストされておらず、「活性化後の再送が settled 行を `reserved` へ押し戻さない」「収束のたびに nonce が書き直される」が SQL 文中の `status` の不在だけで守られている（Adapter）
- [W-004] `presentation/currentUser.ts:104-108 + authState.ts:21-22/セッション・パフォーマンス` — **R3 で入れた無条件 `endSession()` が、死んだ cookie が実際に残る経路（`_app.tsx` の `beforeLoad` → `readAuthStateFn`）に掛かっていない**。コメントが述べる「DO 往復を潰す」効果が主経路では実現していない（Presentation）

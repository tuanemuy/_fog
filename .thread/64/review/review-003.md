# PR Review #003 — feat(identity): クレデンシャル基盤とログインの到達性検査

**PR:** #78
**Date:** 2026-08-23
**Round:** 3回目

## Summary

- Blockers: 1
- Warnings: 19
- Verdict: **BLOCKED**

## レイヤー別ファイル

- Domain: review-003-domain.md（B: 0 / W: 5）
- Application: review-003-application.md（B: 0 / W: 3）
- Adapter: review-003-adapter.md（B: 0 / W: 3）
- Presentation: review-003-presentation.md（B: 0 / W: 4）
- Spec: review-003-spec.md（B: 1 / W: 4）

## カバレッジ

対象118ファイル。

- 確認申告ゼロのファイル: `.thread/64/` の作業記録（`plan.md` / `review/triage*.md` 以外）
  - **General Review は追加起動しない。** review-guide.md が `steps.md` / `testing.md` を意図的にレビュー対象外と定めており、`review/review-00*.md` は前ラウンドの成果物で Phase 7 で削除される
- コード・spec・docs の全ファイルは1体以上の確認申告あり

## 前ラウンドからの推移

- R1: Blockers 7 / Warnings 34
- R2: Blockers 4 / Warnings 18
- R3: Blockers 1 / Warnings 19

**Spec 観点が主眼としていた「R2 で写された5決定の照合」は通過。** 観測値 CAS の SQL・`NOT_INITIALIZED` だけの畳み込み・`AccountStore` 5メソッドの0行契約・`bucketCount` の2の冪検査・`payload_digest` の3材料はいずれも実装と一致。`ADP-identity-001`〜`041` は欠番・重複なし、実装した全ファイル / 全ポートメソッドに対応台帳行があり、4表の DDL は列・CHECK・索引名まで spec と一致、`spec/rotation/index.md` の機械検証ブロックは全項目 OK、`#L{n}` 参照の破損なし。

## 指摘一覧

### Blockers

- [B-001] `docs/test.md:19/全数申告・docs↔JSDocの矛盾` — 「`ConflictError` の出所は2つ」が偽（D1 側の翻訳者 `PendingBatch` は本 PR で呼び出し元0件になり、同じ PR が `schema.ts` で「would」へ直している）（Spec）

### Warnings

**Domain**

- [W-001] `ports/credentialLocatorStore.ts:advanceCredentialVersion/契約の完全性` — 「0行だったとき」がポートにも spec にも無く、実装は `SystemError(DataIntegrityError)` を投げる（R2 で `AccountStore` に入れた解決がこのポートへ及んでいない。テストも0行分岐を持たない）
- [W-002] `domain/identity/valueObject.ts:Email/specとの乖離` — canonical 化が spec 8手順のうち4点（local 部の非 ASCII 拒否・domain 部の NFKC・punycode・長さ2回検査）を欠き、限界の明記も追跡も無い。**canonical はそのまま HMAC 入力なので IDN / NFC・NFD の綴り違いが別クレデンシャルになる**（PR より前からの乖離）
- [W-003] `ports/accountStore.ts:AccountState.status/死んだ状態` — `status` を読む本番コードが0件で、spec の「ログインとリセットのガードが読む」が偽。R1 で fix-editorial 判定された「限界を1文」がどこにも入っていない
- [W-004] `domain/identity/errorCode.ts:LastCredentialRemoval/死んだエラーコード` — 発行者0件だが、兄弟の `InvalidSsoProviderSubject` と違いその旨が無い
- [W-005] `domain/identity/entity.ts:credentialKind/エラークラス体系` — ここだけ素の `Error` を投げる（今日は `reconstruct` 経由で必ず包まれるので到達不能）

**Application**

- [W-006] `application/identity/tuning.ts:97/test-coverage` — `createIdentityTuning` の検査5本にテストが1本も無い
- [W-007] `application/identity/tuning.ts:122/correctness` — `loginLockoutBaseMs` だけ検査が無く、0 / 負値で濫用抑止の規則 i（ロックアウト）が黙って無効化される
- [W-008] `application/identity/registerWithPassword.ts:16/dead-code` — `emailAlreadyRegistered` の `cause` 引数が唯一の呼び出し元から渡されず常に dead

**Adapter**

- [W-009] `userDataDurableObject.ts:recordCredentialLocator/呼び出し元束縛` — 「逆引きの記録は caller binding で束縛される」と JSDoc・spec が書いているのに照合が無く、限界も宣言されていない
- [W-010] `stores/credentialMappingStore.ts/モジュールJSDoc` — 「Every write is one CAS statement whose matched-row count is read back」が7つ目の書き込み（`recordAttemptOutcome`）で成立していない
- [W-011] `registerWithPassword.ts + registerWithPassword.integration.test.ts/テスト` — `account.caller_token` と `credential_mappings.caller_token` の同値性を固定するものが無い

**Presentation**

- [W-012] `session.ts:55 + currentUser.ts:58/テスト` — 発行側と検証側の `account === null` 非対称が、どちらの脚もテストで固定されていない
- [W-013] `currentUser.ts:58-60 + session.ts:54/セッション` — `AccountStateView.status` を誰も読まず、失効の権威が `beginDeletion` の SQL 1文に暗黙依存（非 active での新規発行も止まらない）
- [W-014] `currentUser.ts:13-18/ドキュメント` — 冒頭 JSDoc の「a single port call with no usecase module」が実態と食い違う
- [W-015] `currentUser.ts:99-102/cookie衛生` — 世代不一致で確定的に死んだ cookie が消されず、以後のナビゲーションごとに DO 往復を1回消費する

**Spec**

- [W-016] `spec/database/index.md:728/CAS述語の全数` — 4列の「すべて」断定が新設の6列規則と食い違い、7つの書き込み口のうち3つで成立しない
- [W-017] `docs/backend_implementation_example.md:385/d1に残るものの全数` — 同ファイル L62-63 で足した `pendingBatch.ts` が本文側に反映されていない（R2 W-002 の片側取りこぼし）
- [W-018] `spec/async/index.md:156, spec/inventory/adapter.md:168/委譲表現` — 「`.dev.vars.example` の追記は実装が担う」が既に済んだ作業を未完了として残している（R2 W-004 の双子）
- [W-019] `spec/inventory/test.md:178/TC-loginWithPassword-016` — PASS 条件に足した「重なった失敗」の前提が `spec/testcases/identity/loginWithPassword.md:22` に無い

# Spec Review #003

**Date:** 2026-08-23
**Round:** 3回目

---

## Summary

- Blockers: 1
- Warnings: 4
- Verdict: **BLOCKED**

前ラウンド（#002）の Blocker 3件 / Warning 5件はすべて閉じている。台帳（`ADP-identity-030`〜`041` / `DOM-identity-054`〜`056`）・`spec/database/index.md` の4表・`spec/rotation/index.md` の「初期状態 — 単一世代」・`spec/testcases/identity/` の `#L{n}` 参照は、実装と1対1で突き合わせて一致を確認した（詳細は「良かった点」）。今回の指摘は、**前ラウンドの修正が同じ事実について片側にしか当たっていない箇所**が中心である。

---

### Spec / ドキュメント整合性

#### Blockers

- **[B-001]** `docs/test.md` が「`ConflictError("OPTIMISTIC_LOCK_FAILURE")` の出所は2つ」と断定しているが、D1 側の出所は本 PR で消えている（同じ PR が編集したソース側コメントと逆のことを言っている）
  - 場所: `docs/test.md:19` ↔ `packages/core/src/adapters/d1/schema.ts:99-101`
  - 理由: 統合テストの **Aim** の行は「`ConflictError("OPTIMISTIC_LOCK_FAILURE")` — it has two sources, the matched-row count a DO store reads back from its conditional `UPDATE` (`userSettingsRepository.save`) and **the `_occ_guard` CHECK on the D1 side**」と現在形で書いている。しかし `_occ_guard` の CHECK を `ConflictError` へ翻訳していたのは `PendingBatch` の OCC ハンドラであり、本 PR で `D1UserRepository` / `D1UnitOfWorkProvider` が消えた結果 `pendingBatch.ts` の呼び出し元は0件である。**同じ PR が `schema.ts:99-101` を「`would` translate … because `pendingBatch.ts` has no caller left」へ書き換えて、まさにこの事実を記録している。** 実際に `_occ_guard` を動かしている `packages/core/src/adapters/d1/__tests__/occGuard.integration.test.ts` は `db.batch()` を直接叩き、`rejects.toThrow()`（ドライバ例外そのもの）しか表明していない — `ConflictError` を表明する D1 側のテストは1本も無い。したがって「2つの出所」は**現在の出所の全数として偽**であり、しかも「統合テストが検証すること」の欄に書かれているのでテストカバレッジの誤申告でもある。`docs/` に書いた保証にはテストか型が要る（無いなら限界を1文で添える）という CLAUDE.md の規約に正面から当たる。前ラウンドの B-001（同じ `docs/test.md` の全数申告）と同種の欠陥である
  - 提案: 出所を1つに直し、D1 側は限界として書く — 「`ConflictError("OPTIMISTIC_LOCK_FAILURE")` の出所は、DO のストアが条件付き `UPDATE` から読み戻す matched-row count（`userSettingsRepository.save`）**だけである**。D1 側の `_occ_guard` の CHECK は同じ役割の機構だが、翻訳していた `PendingBatch` に呼び出し元が無いので `ConflictError` は生じず、`occGuard.integration.test.ts` が固定しているのは `db.batch()` の中断とガード表が空に戻ることまでである」。`schema.ts:99-101` の書き方と同じ射程に揃えればよい

#### Warnings

- **[W-001]** `credential_mappings` の CAS 述語の全数申告が2箇所で食い違い、片方は実装と一致しない
  - 場所: `spec/database/index.md:728` ↔ `spec/domains/identity.md:439`（6操作の規則1）/ `packages/core/src/adapters/cloudflare/stores/credentialMappingStore.ts:347-425,447-482`
  - 理由: 本 PR は `spec/domains/identity.md` に「述語に入るのは `operation_id` / `change_state` / `status` / `saga_committed` / `caller_token` / `credential_id` のいずれか」という6列の規則を新設し、`ADP-credential-mappings-001` / `DOM-identity-037` にも同じ6列で写した。一方 `spec/database/index.md:728` は「**書き込みはすべて `operation_id` / `change_state` / `status` / `saga_committed` を条件に含む CAS で直列化されており**」という4列の断定のまま残っている。実装では7つの書き込み口のうち3つがこの4列をどれも述語に持たない — `cancelReservation` は `kind` / `hmac` / `credential_id` / `caller_token`、`deleteMapping` はそれに `user_id` を足したもの、`recordAttemptOutcome` は座標（`kind` / `hmac` / `credential_id`）だけである。同じ PR が同じ表について新しい正本を置いた以上、古い列挙が「すべて」を主張したまま残るのは AC-13 の「今回の実装で確定した内容と食い違う記述が残っていない」に当たる（bullet の主眼である「OCC の `version` を持たない / CAS で直列化される」自体は成立している。偽なのは列の列挙だけである）
  - 提案: `spec/database/index.md:728` の列挙を `domains/identity.md` の6列へ揃えるか、列挙を落として「述語の全数は [domains/identity.md](../domains/identity.md) の3規則が持つ」と正本を指すだけにする（同ファイル L727 で既に正本を指しているので、後者のほうが二重管理を増やさない）

- **[W-002]** `docs/backend_implementation_example.md` の「d1 に残るもの」が同じファイルの中で2通りに書かれている
  - 場所: `docs/backend_implementation_example.md:385` ↔ 同 `:62-63`
  - 理由: File Layout（L62-63）は前ラウンドの W-002 を受けて「driver-error classification + the schema its integration tests pin **+ pendingBatch.ts, the deferred-batch buffer, which has no caller**」へ直っている。しかし本文側（L385）は「**What remains of the D1 adapter is the driver-error classification and the schema its integration tests pin.**」という2項の全数申告のままで、`pendingBatch.ts` が落ちている。前ラウンドの修正が同じ事実の片側にしか当たっていない
  - 提案: L385 にも同じ限界を足す（「…and `pendingBatch.ts`, which no longer has a caller」の1句で足りる）。あるいは L62-63 側を正本として L385 は「詳細は File Layout」と指すだけにする

- **[W-003]** メール provider の秘密の帰属について、`.dev.vars.example` が既に果たしている作業を spec が「実装が担う」と未完了の指示のまま書いている
  - 場所: `spec/async/index.md:156` / `spec/inventory/adapter.md:168`（`ADP-mail-consumer-001` 末尾）↔ `apps/web/.dev.vars.example:19`
  - 理由: どちらも「**メール provider の秘密の帰属が state Worker から request Worker へ移る**（`.dev.vars.example` の追記は実装が担う）」と書いている。しかし `.dev.vars.example` の帰属表には既に `MAIL_PROVIDER_API_KEY — request Worker (the mail consumer lives there)` が載っており、追記は済んでいる。spec は現在形で「あるべき姿」を断定し委譲表現を残さない規約であり、前ラウンドの W-004 は鍵ローテーション側の同一表現を「**鍵と変数の帰属の正本は `apps/web/.dev.vars.example` である**」へ直して閉じた。同じ表現がメール consumer 側に2箇所残っているのは、その修正の取りこぼしである（`spec/inventory/adapter.md` は本 PR の変更ファイルであり、`ADP-rotation-commitments-001` は同じファイルの中で正しい現在形に直っている）
  - 提案: 2箇所とも `ADP-identity-032` / `ADP-rotation-commitments-001` と同じ形へ揃える — 「**秘密の帰属（どの Worker がどれを持つか）の正本は `apps/web/.dev.vars.example` である**」。移動そのものの事実（state Worker から request Worker へ移った）は残してよい

- **[W-004]** TC-loginWithPassword-016 の PASS 条件に、テストケース定義の前提条件が対応していない
  - 場所: `spec/inventory/test.md:178` ↔ `spec/testcases/identity/loginWithPassword.md:22`
  - 理由: 本 PR は `spec/inventory/test.md` の TC-loginWithPassword-016 に「**重なった失敗がそれぞれ数えられれば PASS**（同じ読みから算出した報告値をそのまま書く実装は、同時に走った試行の数によらずカウンタが1しか進まない）」を足した。定義側（`loginWithPassword.md:22`）の前提条件は「ログインの照合が完了した」（単数の照合）のままで、**重なった照合という前提がどこにも書かれていない。** 実装側には対応するテストがある（`loginWithPassword.integration.test.ts:473` "counts every overlapping failure that computed from the same read"）ので、欠けているのは spec の定義だけである。inventory の「定義場所」列がテストケース側を指している以上、判定条件が定義に無い状況を要求している形になる
  - 提案: `spec/testcases/identity/loginWithPassword.md` の末尾に1行足す — 「| 同じクレデンシャルに対する2つのログインが重なり、どちらも同じ `failedAttempts` を読んでから報告する | それぞれ誤ったパスワードでログインする | `failedAttempts` が2つ分前進する（観測値と一致しない報告は行自身の値から1つ進む）。`nextAttemptAllowedAt` は保存値と報告値の遅いほうになる |」。末尾追加なので既存の `#L{n}` 参照（TC-017 = L23）は動かない（新規行は L24）

#### 良かった点（記録のみ、対応不要）

- **前ラウンドで写された決定は5件とも正確である。** (1) 濫用抑止の観測値 CAS — `ADP-identity-041` の SQL は `credentialMappingStore.ts:463-470` と `CASE` の形・一致側の verbatim 書き込み・不一致側の `failed_attempts + 1`・`max(coalesce(...), coalesce(...))` まで一致し、`observedFailedAttempts` の同行も `DOM-identity-055` / `RecordAttemptOutcomeInput` / `failureOutcome` の3点で揃う。(2) 未初期化 DO — `currentUser.ts:60-71` が `NOT_INITIALIZED` **だけ**を `null` へ畳み、他の `SystemError` を通す。`session.ts` 側が非対称で `DataIntegrityError` へ落ちることも `ADP-identity-034` / `domains/identity.md` の (iii) と一致。(3) `AccountStore` 5メソッドの0行時 — `find` は `null`、`advanceSessionEpoch` / `advanceResetVersion` / `initializeCallerBinding` は `SystemError(DataIntegrityError)`、`beginDeletion` だけが読み戻しを持たない冪等成功で、`ADP-identity-029` の「読み戻しを持たない唯一のメソッド」の主張が実装と一致する。(4) `bucketCount` の2の冪 — `keyring.ts:132` の構築時検査と `keyring.test.ts` の偏り検証があり、`ADP-identity-030` の剰余規則（先頭4バイト big-endian）とも整合。(5) `payload_digest` の材料 — `userDataDurableObject.ts:109-113` が `userId` / `credentialId` / `locators` の3つで、`callerToken` を含めない理由（列は canonical payload を平文で持つ）が spec 手順5-4 と JSDoc の両方に同文で置かれている
- **台帳の採番・粒度・書式は既存を踏襲している。** `ADP-identity-001`〜`041` は重複も欠番も無く連番で、`DOM-identity-054`〜`056` との相互参照は両方向で解決する。アンカー（`#契約を満たす実装の形読みの対` / `#照合結果の報告7つめの書き込み口` / `#前提本ファイルは再検討しない`）はいずれも実在の見出しへ解決する
- **実装した要素で台帳行の無いものは残っていない。** 新設の実装ファイル9本（`crypto/keyring.ts` / `crypto/locatorDerivation.ts` / `crypto/canonicalCipher.ts` / `identityGateway.ts` / `stores/accountStore.ts` / `stores/credentialLocatorStore.ts` / `stores/credentialMappingStore.ts` / `stores/userSettingsRepository.ts` と `application/identity/gateway.ts`+`rpc.ts`）と、新設ポートの全メソッド（`AccountStore` 5 / `CredentialLocatorStore` 5 / `CredentialMappingReader` 2 / `CredentialMappingWriter` 6 / `CredentialAttemptRecorder` 1 / `UserSettingsRepository` 3）はすべて対応する ADP / DOM 行を持つ。`application/identity/tuning.ts` に行が無いのは既存の `application/delivery/tuning.ts` と同じ扱いであり、粒度として整合している。DO の RPC エントリ群は recovery / rotation の RPC エントリと違い spec 側に「全数表」を持たないので、ポート行とゲートウェイ行（`ADP-identity-033`）で射程が閉じている
- **`spec/rotation/index.md` の機械検証ブロックは全項目 OK で通る**（検査1 / 2a-2f / 3 をリポジトリルートで実行して確認）。新設の「初期状態 — 単一世代」は退化する規則を列挙したうえで「単一世代は鍵をローテーションできる状態ではない」を**限界として独立文で**書き、型側の2条件（keyring を単一値にしない / 導出関数が `generation` を返す）を課している。実装（`MappingKeyring.entries` の配列・`DerivedLocator.generation`）はその2条件を満たす。`reserveCredential` に世代ガードが無いことも「恒等に退化する」で正しく説明されている
- **`spec/database/index.md` の4表は列・NOT NULL・CHECK・PK・索引名まで DDL と一致する** — `account` 8列 / `user_settings` 4列 / `credential_locators` 11列 + `cl_hmac_uq` / `credential_mappings` 25列（識別4 + 写像2 + 認証材料5 + PII3 + 濫用抑止2 + saga6 + `caller_token` + 共通2）+ `cm_credential_id_uq` / `cm_user_idx` / `cm_reservation_idx`。名前つき索引が4本だけである点も一致。「読み書きする口は UoW コンテキストの3メンバーで全数」「書き込み経路は 6 + 1 = 7」は `application/execution/unitOfWork.ts:171-173` と `credentialMappingStore.ts` の 6 + 1 メソッドに1対1で対応する
- **`spec/testcases/identity/` の `#L{n}` 参照は1つも壊れていない**（`getCurrentUser.md` の新規行は L18、`registerWithPassword.md` は L17 / L20 を同じ行番号のまま差し替えて新規行が L24。実ファイルの行番号を数えて確認）。新設の TC-getCurrentUser-012 / TC-registerWithPassword-018 はどちらも対応するテストが実在する
- **`docs/test.md` の fake 全数（4つ）・`credential_mappings.password_verifier` への表明先・`vitest.config.*` の include 対応・「同時実行するのは2本」は、いずれも実物と一致する**（`Promise.all` を使う `*.integration.test.ts` は実際に2ファイルだけである）
- **秘密の帰属は6箇所で同一である** — `.dev.vars.example` の表 / `wrangler secret put` の行 / 両 `.tpl` の手順 / `vitest.config.do.ts` の bindings / `secrets.ts` / `keyring.ts` が、`DIRECTORY_ROUTING_SECRET` = request Worker・`IDENTITY_MAIL_ENCRYPTION_KEY` = state Worker・下限32文字で揃う。「両方を同じ Worker へ渡すと分離が潰れ、コードは気づかない」という限界も1文で書かれている

#### カバレッジ

- 確認（spec / docs / 設定・18件）: `spec/database/index.md`, `spec/domains/identity.md`, `spec/domains/index.md`, `spec/inventory/adapter.md`, `spec/inventory/domain.md`, `spec/inventory/test.md`, `spec/inventory/usecase.md`, `spec/rotation/index.md`, `spec/testcases/identity/getCurrentUser.md`, `spec/testcases/identity/registerWithPassword.md`, `spec/usecases/identity.md`, `docs/backend_implementation_example.md`, `docs/test.md`, `apps/web/.dev.vars.example`, `apps/web/wrangler.production.toml.tpl`, `apps/web/wrangler.staging.toml.tpl`, `vitest.config.d1.ts`, `vitest.config.do.ts`
- 確認（spec の断定と突き合わせるために読んだ実装・36件）: `packages/core/src/adapters/cloudflare/crypto/keyring.ts`, `.../crypto/locatorDerivation.ts`, `.../crypto/canonicalCipher.ts`, `.../crypto/__tests__/keyring.test.ts`, `.../crypto/__tests__/locatorDerivation.test.ts`, `.../identityGateway.ts`, `.../identityDirectoryDurableObject.ts`, `.../userDataDurableObject.ts`, `.../migrationGate.ts`, `.../schema/identityDirectory.ts`, `.../schema/userData.ts`, `.../stores/accountStore.ts`, `.../stores/credentialLocatorStore.ts`, `.../stores/credentialMappingStore.ts`, `.../stores/userSettingsRepository.ts`, `.../unitOfWork.ts`, `packages/core/src/application/execution/unitOfWork.ts`, `.../di/secrets.ts`, `.../di/types.ts`, `.../identity/gateway.ts`, `.../identity/rpc.ts`, `.../identity/tuning.ts`, `.../identity/view.ts`, `.../identity/getCurrentUser.ts`, `.../identity/loginWithPassword.ts`, `.../identity/registerWithPassword.ts`, `.../ports/sessionCodec.ts`, `.../application/__tests__/fakes.ts`, `.../application/__tests__/fakes/fakeIdentityGateway.ts`, `.../application/__tests__/fakes/fakePasswordHasher.ts`, `.../identity/__tests__/helpers.ts`, `.../identity/__tests__/getCurrentUser.integration.test.ts`, `.../identity/__tests__/loginWithPassword.integration.test.ts`, `.../identity/__tests__/registerWithPassword.integration.test.ts`, `apps/web/app/presentation/currentUser.ts`, `apps/web/app/presentation/session.ts`
- 確認（ドキュメントの指し先・削除の整合として読んだもの・12件）: `apps/web/app/components/settings/CurrentUserPanel/index.tsx`, `packages/core/src/adapters/d1/pendingBatch.ts`, `.../d1/schema.ts`, `.../d1/repositories/helpers.ts`, `.../d1/__tests__/helpers.ts`, `.../webcrypto/__tests__/pbkdf2PasswordHasher.test.ts`, `packages/core/src/domain/identity/entity.ts`, `.../domain/identity/errorCode.ts`, `.../domain/identity/ports/accountStore.ts`, `.../domain/identity/ports/credentialLocatorStore.ts`, `.../domain/identity/ports/credentialMappingRepository.ts`, `.../domain/identity/ports/userSettingsRepository.ts`
- 確認（削除が spec / docs の記述と矛盾しないかだけを見た・8件）: `packages/core/src/adapters/d1/__tests__/unitOfWork.integration.test.ts`(D), `.../d1/__tests__/userRepository.integration.test.ts`(D), `.../d1/repositories/userRepository.ts`(D), `.../d1/unitOfWork.ts`(D), `packages/core/src/application/__tests__/helpers.ts`(D), `.../application/execution/legacyUnitOfWork.ts`(D), `.../identity/__tests__/identity.integration.test.ts`(D), `packages/core/src/domain/identity/ports/userRepository.ts`(D)
- スキップ: `.thread/64/**`（`adr.md` / `plan.md` / `progress.md` / `steps.md` / `testing.md` / `review/*` の計19件）—— Phase 7 で整理される作業記録。`plan.md` は受け入れ基準の判定基準として、`review/triage-keys.md` / `review/triage.md` は既出判定のために読んだが、指摘対象ではない
- スキップ（テスト実装の妥当性はテスト観点の担当。spec 側の TC 定義との対応は `spec/inventory/test.md` と `spec/testcases/identity/` から確認済み・12件）: `apps/web/app/components/settings/__tests__/currentUserPanel.test.ts`, `apps/web/app/presentation/__tests__/currentUser.test.ts`, `.../__tests__/errorResponseMiddleware.test.ts`, `.../__tests__/session.test.ts`, `packages/core/src/adapters/cloudflare/__tests__/helpers.ts`, `.../__tests__/migrationGate.integration.test.ts`, `.../__tests__/schema.integration.test.ts`, `.../crypto/__tests__/canonicalCipher.test.ts`, `.../stores/__tests__/accountStore.integration.test.ts`, `.../stores/__tests__/credentialLocatorStore.integration.test.ts`, `.../stores/__tests__/credentialMappingStore.integration.test.ts`, `.../d1/__tests__/helpers.integration.test.ts`
- スキップ（spec / docs 側に対応する断定が無く、内部実装の正しさは各層の観点の担当・6件）: `packages/core/src/adapters/cloudflare/doStubs.ts`, `.../durableObjectBase.ts`, `.../schema/plan.ts`, `.../webcrypto/hmacSessionCodec.ts`, `.../webcrypto/__tests__/hmacSessionCodec.test.ts`, `packages/core/src/domain/common/transactionalRepository.ts`
- スキップ（同上・7件）: `packages/core/src/application/di/serverCloudflare.ts`, `.../di/__tests__/requestContainerConfig.test.ts`, `.../identity/__tests__/loginWithPassword.test.ts`, `.../identity/__tests__/logout.test.ts`, `packages/core/src/domain/identity/__tests__/entity.test.ts`, `.../domain/identity/__tests__/valueObject.test.ts`, `.../domain/identity/valueObject.ts`

合計 18 + 36 + 12 + 8 + 19 + 12 + 6 + 7 = 118件（変更ファイル一覧と一致）

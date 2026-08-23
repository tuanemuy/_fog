# Application Review #003

**Round:** 3回目
**観点:** Application / Use Case
**対象:** PR #78 / Issue #64 / 累積差分 118ファイル

## Summary

ゼロベースで application 層（`packages/core/src/application/**`）と、そこから見える契約面（`domain/identity/ports/*`・`adapters/cloudflare/identityGateway.ts`・2つの DO の RPC エントリ・presentation の `currentUser.ts` / `session.ts`）を通しで確認した。

主要な確認結果:

- **Unit of Work の規約は破れていない。** 新設の RPC エントリ（User Data 5本 / Identity Directory 5本）はすべて `runUnitOfWork` / `runInitializingUnitOfWork` シーム経由で、コールバックは全て同期。`run` の入れ子は無く、`provider.run` を直接叩く本番経路も無い（AC-10）。`UserDataUnitOfWorkContext` / `IdentityDirectoryUnitOfWorkContext` のメンバーは全て同期ポートで、`PasswordHasher` も暗号ポートも DO stub factory も載っていない。暗号処理（`sealCanonical` / `openCanonical` / `deriveLocator`）はすべてトランザクションの外（RPC 入口 or request Worker）にあり、ADR-001 の3分割が実装で保たれている。
- **`registerWithPassword` の4 phase は spec の手順どおり。** 1b 予約 → 2 `initialize-account` → 3 確定 → 4 逆引き の順で、phase 2 は `applyInitialSchema` + `user_settings` + `account` + `caller_token` + `operations` が1つの `transactionSync`、phase 4 は `record` + `updateOperation(phase='done')` が1つの `transactionSync`。**どちらも「片方だけ」を観測できないことが実効テストで固定されている**（`registerWithPassword.integration.test.ts` の "commits phase 2's business rows and the operations row together" / "commits phase 4's ... or neither"）。再送収束の判定材料は `userId` / `credentialId` / `locators` の3つで `callerToken` を含まず（ADR-020）、材料違い・locator 違い・別手続きの3ケースがそれぞれテストで分離されている。`activated === false` → `ConflictError("EMAIL_ALREADY_REGISTERED")` も spec のエラーケース表の3行が1行である扱いと一致。
- **`loginWithPassword` は spec 手順1〜6と1対1で対応している。** 到達性検査は「`verify` 成功後」かつ「成功報告の前」に置かれ、`credentialId` のみで引いて `credentialVersion` の一致だけを見る（世代を見ない）。未登録・予約のまま・検証材料なし・`changeState` 非 null・ロックアウト中の5つはすべて `burnVerificationTime` を通してから同一の `ValidationError("INVALID_CREDENTIALS")`。**エラー・タイミング・副作用の3面すべてが実効テストで固定されている** — 8つの失敗モードの `toSerialized()` 全一致（TC-008）、パスごとの verify 回数が1回ずつ（"per path, not just the total"）、ダミー材料が実ハッシャーで parse できることの確認、ロックアウト中はカウンタを1も動かさないこと（TC-015）。等化の残余（誤パスワードだけが報告の1往復を余分に払う）は JSDoc に条件付きで明記済み。
- **濫用抑止の書き戻しは「観測値 CAS」になっている。** ユースケース側は `observedFailedAttempts` に**減衰前**の値、`failedAttempts` に**減衰後 +1** を載せ、ストアは `failed_attempts = CASE WHEN failed_attempts = :observed THEN :reported ELSE failed_attempts + 1 END` で分岐する。並列窓（2本同時の失敗で `failed_attempts` が 2 になる）と減衰の保存到達（20 → 静穏後に 1 → 2 で、2回目の打ち間違いでロックアウトへ落ちない）が**両方とも別々のテストで実証されている**。不一致側の時刻は `max(coalesce(...), coalesce(...))` で後勝ち、両方 NULL でも NULL に落ちる。規則 iii は「呼ばない」で守られており、ストア側に分岐は無い。
- **`getCurrentUser` の往復数とエラー契約は実装・JSDoc・spec の3者で一致。** 画面1描画あたり User Data DO へ3本（`readAccountState` / `readUserSettings` / `findCredentialLocator`）+ Identity Directory へ1本（`readCanonicalForUser`）で計4往復、JSDoc も ADR-015 も同じ数を述べている。未初期化 DO → `SystemError(NOT_INITIALIZED)`（テストで固定）、初期化済みで設定行なし → `NotFoundError`、メールクレデンシャル不在／復号不能 → `SystemError(DataIntegrityError)`（2ケースともテストあり）で、`spec/testcases/identity/getCurrentUser.md` と `spec/usecases/identity.md` の記述も同じ。復号は1件だけで、`readCanonicalForUser` が `userId` で束縛され、`/canonical/i` にマッチする public メソッドが1本しか無いことまで構造的にテストされている。
- **OCC は素通し。** `UserSettingsRepository.save` は matched-row を読み戻して `ConflictError("OPTIMISTIC_LOCK_FAILURE")` を投げるだけで、application 側にリトライデコレーターは無い。
- **入力検証は2点のみ。** transport 境界（presentation）と値オブジェクト構築（ユースケース冒頭 + DO 入口の再構築）。RPC 面は全フィールドがプリミティブで、DO 側の `toCoordinate` / `toCredentialRef` / `requireText` が2点目そのものになっている。ユースケース中間で `typeof` チェックを足している箇所は無い。
- **ドメインエラーの再翻訳は無い。** `registerWithPassword` の `Email.create` / `PlainPassword.create` は `BusinessRuleError` のまま通過（spec のエラーケース表どおり）。`loginWithPassword` だけが VO 失敗を `INVALID_CREDENTIALS` へ倒すが、これは spec 手順1 が明示的に要求する列挙対策であり、テスト（TC-006 / TC-007）が `isBusinessRuleError(error) === false` を固定している。
- **broad な try/catch は3箇所で、いずれも申告済みの境界。** DO の `envelope`（RPC 入口）、`burnVerificationTime`（唯一の意図的な握り潰し。ラッチ付き warn の両半分＝発火することと2回目以降黙ることの両方がテスト済み）、`session.ts` の `writeSessionCookie`（`kind` を与えるため）。ユースケース本体に広い catch は無い。
- **非同期実行契約の3分類に反する効果の持たせ方は無い。** 本 PR が足した効果はすべて「同期実行（同じ `transactionSync` で確定）」に分類されるもので、新しい `event.type` も `jobs.kind` も増えていない（`spec/async/index.md` の roster に追加が無いことと整合）。saga の前進・後始末は #74 として明示的にスコープ外。
- **スコープ逸脱は見当たらない。** #12 側（`password_reset_tokens` / SSO 書き手）・#44 側（2世代 lookup・移送 RPC）・退会 saga 本体はいずれも実装されておらず、限界が JSDoc と ADR に落ちている。D1 レガシー UoW の撤去（AC-6）は plan の範囲内で、`LegacyUnitOfWork*` / `D1UnitOfWorkProvider` / `D1UserRepository` の残骸は grep で0件。
- **弁明・修正経緯の記述は残っていない。** application / domain / presentation の非テストソースを `review|round|previously|指摘|レビュー` 等で走査したが、該当はライブラリ JSDoc の一般的な語（"held by config review" 等）だけだった。

Blocker はなし。Warning は3件で、いずれも「今壊れている」ものではなく「壊れても気付けない」類のもの。

## Blockers

なし

## Warnings

### [W-001] `packages/core/src/application/identity/tuning.ts:97` — `createIdentityTuning` の検査5本にテストが1本も無い

`createIdentityTuning` は `IdentityTuning` の唯一の構築点であり、JSDoc は「The reservation floor is two runs of the job curve」「Summed rather than approximated as `interval × attempts`: ... which is the specific mistake `spec/recovery/index.md` forbids」という**断定**を持っている。ADR-014 も「予約 TTL が『祈り』ではなく検査になった」を成果として挙げている。ところがこの関数に対する単体テストは存在しない（`grep createIdentityTuning` の結果は DI とテスト用コンテナの組み立てのみ）。兄弟である `application/delivery/tuning.ts` には `__tests__/tuning.test.ts` があり、扱いが非対称になっている。

具体的に守られていないのは次の3点である。

- `totalBackoffMs` が**級数の総和**であること（`jobsBackoffBaseMs * jobsMaxAttempts` の等間隔近似へ書き換えても何も落ちない）。spec が名指しで禁じている過小評価がそのまま入る
- 下限が**厳密不等号**（`<=` で落とす）であること
- `IDENTITY_TUNING_DEFAULTS.reservationTtlMs = 3_600_000` が現在の `DeliveryTuning` 既定値に対して実際に床を超えていること。バックオフ設定を伸ばした側の変更で既定値が床を割ると、**本番の `createRequestContainer` が起動時ではなくリクエスト時に `SystemError(ConfigurationError)` を投げ始める**が、それを事前に捕まえるものが無い

CLAUDE.md の「Any guarantee written in `CLAUDE.md` or `docs/` needs either a test or a type that fails when it breaks, or its limit stated alongside it」は、ライブラリレベル JSDoc の断定にも同じ重みで効く。

**提案:** `packages/core/src/application/identity/__tests__/tuning.test.ts` を `delivery/__tests__/tuning.test.ts` に倣って足す。最低限、(a) 既定値が床を超えること、(b) 床ちょうどの値が落ちること（厳密不等号）、(c) `totalBackoffMs` が `jobsBackoffBaseMs * jobsMaxAttempts` より大きいこと（＝等間隔近似では通らない値が落ちること）、(d) `loginLockoutThreshold` の非整数 / 0、(e) `loginLockoutMaxMs < loginLockoutBaseMs`、(f) `loginAttemptDecayMs <= 0` の各拒否。

### [W-002] `packages/core/src/application/identity/tuning.ts:122` — `loginLockoutBaseMs` だけ検査が無く、非正の値で濫用抑止の規則 i が黙って無効化される

`createIdentityTuning` は5つの値のうち4つ（`reservationTtlMs` / `loginLockoutThreshold` / `loginLockoutMaxMs` / `loginAttemptDecayMs`）を検査するが、`loginLockoutBaseMs` そのものには下限が無い。現在の検査は `loginLockoutMaxMs < loginLockoutBaseMs` の相対比較だけなので、`{ loginLockoutBaseMs: 0 }` も `{ loginLockoutBaseMs: -1_000 }` も**構築を通る**（`0 <= 900_000` / `-1_000 <= 900_000` はどちらも真）。

その場合 `failureOutcome` の `waitMs = Math.min(base * 2 ** (n-1), max)` は閾値をいくら超えても 0 以下になり、`nextAttemptAllowedAtMs = nowMs + waitMs` は常に現在以下、つまり `loginWithPassword` の `lockedOut` 判定が二度と真にならない。**規則 i（天井付きロックアウト）が丸ごと消えるが、例外も警告も出ない。** 減衰（規則 ii）と規則 iii は生き残るので、テストを流しても症状が出るのはロックアウトを直接見るテストだけで、そこはデフォルト値で走る。

これは「構築時に落とせる位置がある値は構築時に落とす」（`createIdentityTuning` / `createMappingKeyring` / `requireSessionSecret` が揃って採っている方針）から漏れている1件であり、W-001 の欠測とあわさって二重に無防備になっている。

**提案:** `loginLockoutBaseMs <= 0` を `SystemError(ConfigurationError)` にする（メッセージは他4本と同じ形で「or the lockout never engages」）。あわせて W-001 のテストに1ケース足す。

### [W-003] `packages/core/src/application/identity/registerWithPassword.ts:16` — `emailAlreadyRegistered` の `cause` 引数が1つしかない呼び出し元から渡されておらず、常に dead である

```ts
function emailAlreadyRegistered(cause?: unknown): ConflictError {
  return new ConflictError("EMAIL_ALREADY_REGISTERED", "...", cause);
}
```

唯一の呼び出しは L121 の `throw emailAlreadyRegistered()` で、引数を渡していない。phase 1b の重複は DO 側が `ConflictError` を投げてゲートウェイ経由でそのまま伝播するため、このヘルパーが原因を包む経路は**現状も将来も無い**（包むべき `cause` を持つのは DO 側であり、そこは既に自前で構築している）。

パラメータが残っていると「ここは原因を伝える設計になっている」と読めてしまい、実際には `cause` を渡した瞬間に `ConflictError` のシリアライズ経路へ何が載るかを再検討する必要が出る。1関数1呼び出しなのでヘルパーごと畳んでもよい。

**提案:** `cause` パラメータを落とす（`function emailAlreadyRegistered(): ConflictError`）。あるいは呼び出しが1箇所しか無いのでヘルパーを廃してその場に `new ConflictError(...)` を書く。

## カバレッジ

一覧118件と1対1。

### 確認（38件）

Application 層本体:

1. `packages/core/src/application/identity/registerWithPassword.ts` — 確認（4 phase の順序・同一トランザクション性・再送収束・`activated === false` の倒し先）
2. `packages/core/src/application/identity/loginWithPassword.ts` — 確認（到達性検査の位置・5つのダミー経路・報告の線引き・減衰と天井の算式・burn のラッチ）
3. `packages/core/src/application/identity/getCurrentUser.ts` — 確認（往復数・3つのエラー枝・1件復号）
4. `packages/core/src/application/identity/gateway.ts` — 確認（12エントリ・プリミティブのみ・domain 型を返さない）
5. `packages/core/src/application/identity/rpc.ts` — 確認（全フィールドがプリミティブ・検証材料が1エントリのみ）
6. `packages/core/src/application/identity/tuning.ts` — 確認 → **W-001 / W-002**
7. `packages/core/src/application/identity/view.ts` — 確認（DTO 4フィールド・`CredentialRefInput` との一本化）
8. `packages/core/src/application/execution/unitOfWork.ts` — 確認（同期契約・2コンテキストの roster・非同期ポート不在）
9. `packages/core/src/application/di/types.ts` — 確認（`RequestContainer` から UoW が消え `identityGateway` / `identityTuning` が入った）
10. `packages/core/src/application/di/serverCloudflare.ts` — 確認（keyring 構築位置・`DB` 残置の理由コメント）
11. `packages/core/src/application/di/secrets.ts` — 確認（`RequestSecrets` のネストと keyring のブランド）
12. `packages/core/src/application/di/__tests__/requestContainerConfig.test.ts` — 確認（`UsecaseContainer` が `sessionCodec` を落とす型境界）
13. `packages/core/src/application/ports/sessionCodec.ts` — 確認（payload に `sessionEpoch`、判定は呼び出し元）
14. `packages/core/src/application/__tests__/fakes.ts` — 確認
15. `packages/core/src/application/__tests__/fakes/fakeIdentityGateway.ts` — 確認（総実装なので面の追加で赤くなる）
16. `packages/core/src/application/__tests__/fakes/fakePasswordHasher.ts` — 確認（平文を埋め込まない主張とその適用範囲）
17. `packages/core/src/application/__tests__/helpers.ts`（削除） — 確認（参照0件）
18. `packages/core/src/application/execution/legacyUnitOfWork.ts`（削除） — 確認（AC-6。参照0件）
19. `packages/core/src/application/identity/__tests__/helpers.ts` — 確認（本番同等コンテナ・codec は tripwire）
20. `packages/core/src/application/identity/__tests__/registerWithPassword.integration.test.ts` — 確認（AC-7 の両半分・レース・digest 3ケース）
21. `packages/core/src/application/identity/__tests__/loginWithPassword.integration.test.ts` — 確認（TC-001〜017 相当・並列窓・減衰の保存到達）
22. `packages/core/src/application/identity/__tests__/loginWithPassword.test.ts` — 確認（純関数2本とラッチ）
23. `packages/core/src/application/identity/__tests__/getCurrentUser.integration.test.ts` — 確認（1件復号・他人の座標・ドリフト2種）
24. `packages/core/src/application/identity/__tests__/logout.test.ts` — 確認
25. `packages/core/src/application/identity/__tests__/identity.integration.test.ts`（削除） — 確認（移設先が上の3本であることを突合）

契約面（application から見える範囲で確認）:

26. `packages/core/src/domain/identity/ports/userSettingsRepository.ts` — 確認（`insert` の限界記述・`findById` 不在）
27. `packages/core/src/domain/identity/ports/credentialLocatorStore.ts` — 確認（`INITIAL_CREDENTIAL_VERSION` の帰属）
28. `packages/core/src/domain/identity/ports/credentialMappingRepository.ts` — 確認（`CredentialAttemptRecorder` の CAS 契約が「無条件書き込みでは満たされない」と明記されている点）
29. `packages/core/src/domain/identity/ports/accountStore.ts` — 確認（5メソッドと0行時の契約）
30. `packages/core/src/domain/identity/ports/userRepository.ts`（削除） — 確認
31. `packages/core/src/domain/common/transactionalRepository.ts` — 確認（`UserSettingsRepository` が継承しない理由と整合）
32. `packages/core/src/adapters/cloudflare/identityGateway.ts` — 確認（世代プローブ・`callDurableObject` 経由・token 幅の構築時検査）
33. `packages/core/src/adapters/cloudflare/userDataDurableObject.ts` — 確認（5エントリすべてシーム経由・同期コールバック）
34. `packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts` — 確認（5エントリ・封と開封がトランザクション外）
35. `packages/core/src/adapters/cloudflare/durableObjectBase.ts` — 確認（`runUnitOfWork` / `runInitializingUnitOfWork` の型が同期を強制していること）
36. `packages/core/src/adapters/cloudflare/stores/credentialMappingStore.ts`（`recordAttemptOutcome` のみ） — 確認（観測値 CAS の SQL が port の契約どおり）
37. `packages/core/src/adapters/cloudflare/stores/userSettingsRepository.ts` — 確認（OCC の読み戻しとリトライ不在）
38. `packages/core/src/application/types.ts`（差分外だが参照） — 確認（`UsecaseContainer` の実在）

Presentation（AC-9 のエラー契約が application 側と一致するかの確認のみ）:

39. `apps/web/app/presentation/currentUser.ts` — 確認（`NOT_INITIALIZED` だけを `null` へ畳む・キャッシュ無し）
40. `apps/web/app/presentation/session.ts` — 確認（発行時に `sessionEpoch` を読む）

spec / config:

41. `spec/usecases/identity.md` — 確認（registerWithPassword 手順1〜8 / loginWithPassword 手順1〜6 / getCurrentUser 手順1〜4 とエラーケース表を実装と全行突合）
42. `spec/testcases/identity/getCurrentUser.md` — 確認（未初期化 → `SystemError(NOT_INITIALIZED)` の行）
43. `spec/testcases/identity/registerWithPassword.md` — 確認（手順5 / 手順7 の「片方だけを観測できない」行）
44. `vitest.config.do.ts` — 確認（`application/**/*.integration.test.ts` を拾っている）
45. `vitest.config.d1.ts` — 確認（allow-list から application が外れており、どちらのプールにも属さないファイルが無い）

### スキップ（本観点の担当外。他レビュー観点が担当）

- `.thread/64/**` の19件（`adr.md` / `plan.md` / `progress.md` / `steps.md` / `testing.md` / `review/` 配下14件） — スキップ（作業記録。ただし `plan.md` / `adr.md` / `review/triage-keys.md` は判断材料として読了）
- 暗号プリミティブ（Adapter 観点）: `adapters/cloudflare/crypto/canonicalCipher.ts` / `crypto/keyring.ts` / `crypto/locatorDerivation.ts` と対応する `__tests__` 3件 — スキップ（6件）
- ストア実装（Adapter 観点）: `stores/accountStore.ts` / `stores/credentialLocatorStore.ts` / `stores/credentialMappingStore.ts`（`recordAttemptOutcome` 以外）と `stores/__tests__/` 3件 — スキップ（5件）
- スキーマ・ゲート（Adapter 観点）: `schema/identityDirectory.ts` / `schema/plan.ts` / `schema/userData.ts` / `migrationGate.ts` / `unitOfWork.ts`(cloudflare) / `doStubs.ts` / `__tests__/helpers.ts` / `__tests__/migrationGate.integration.test.ts` / `__tests__/schema.integration.test.ts` — スキップ（9件）
- D1 撤去まわり（Adapter 観点。参照0件であることのみ grep で確認）: `d1/__tests__/helpers.integration.test.ts` / `d1/__tests__/helpers.ts` / `d1/__tests__/unitOfWork.integration.test.ts`(D) / `d1/__tests__/userRepository.integration.test.ts`(D) / `d1/pendingBatch.ts` / `d1/repositories/helpers.ts` / `d1/repositories/userRepository.ts`(D) / `d1/schema.ts` / `d1/unitOfWork.ts`(D) — スキップ（9件）
- WebCrypto（Adapter 観点）: `webcrypto/hmacSessionCodec.ts` / `webcrypto/__tests__/hmacSessionCodec.test.ts` / `webcrypto/__tests__/pbkdf2PasswordHasher.test.ts` — スキップ（3件。ただし `SessionCodec` の payload 拡張が port と一致することは確認済み）
- Domain（Domain 観点）: `domain/identity/entity.ts` / `errorCode.ts` / `valueObject.ts` / `__tests__/entity.test.ts` / `__tests__/valueObject.test.ts` — スキップ（5件）
- Presentation / UI（Presentation 観点）: `apps/web/app/components/settings/CurrentUserPanel/index.tsx` / `components/settings/__tests__/currentUserPanel.test.ts` / `presentation/__tests__/currentUser.test.ts` / `presentation/__tests__/errorResponseMiddleware.test.ts` / `presentation/__tests__/session.test.ts` — スキップ（5件。テスト名一覧で AC-9 の被覆だけ確認）
- 運用・配備（Infra 観点）: `apps/web/.dev.vars.example` / `apps/web/wrangler.production.toml.tpl` / `apps/web/wrangler.staging.toml.tpl` — スキップ（3件）
- ドキュメント（Spec 観点）: `docs/backend_implementation_example.md` / `docs/test.md` — スキップ（2件）
- spec 台帳（Spec 観点）: `spec/database/index.md` / `spec/domains/identity.md` / `spec/domains/index.md` / `spec/inventory/adapter.md` / `spec/inventory/domain.md` / `spec/inventory/test.md` / `spec/inventory/usecase.md` / `spec/rotation/index.md` — スキップ（8件）

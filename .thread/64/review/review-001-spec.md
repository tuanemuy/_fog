# Spec Review #001

**Date:** 2026-08-23
**Round:** 1回目

---

## Summary

- Blockers: 4
- Warnings: 5
- Verdict: **BLOCKED**

---

### Spec / ドキュメント整合性

#### Blockers

- **[B-001]** `credential_mappings` の書き込み口のうち、**6操作の `CredentialMappingWriter` と `CredentialAttemptRecorder` に ADP 台帳行が1行も無い**
  - 場所: `spec/inventory/adapter.md:36`（`## identity ポート実装` 節。`ADP-identity-001`〜`034` のどれも該当しない）/ 実装は `packages/core/src/adapters/cloudflare/stores/credentialMappingStore.ts:202-450`
  - 理由: 本 PR の主目的は「DOM 行はあるのに ADP 行が無い」穴を塞ぐことなのに、**今回いちばん大きな新設アダプターだけがその穴のまま残っている。** `spec/inventory/adapter.md` を `reserveCredential` / `recordAttemptOutcome` で grep しても 0 件である。DOM 側は `DOM-identity-037`（6操作）と `DOM-identity-055`（報告）が本 PR で整備され、`ADP-credential-mappings-001` も「読み（`DOM-identity-054`）・手続きの6段（`DOM-identity-037`）・照合結果の報告（`DOM-identity-055`）」と DOM 行を名指しするところまで直っている。にもかかわらず ADP 側にポート実装行が無いので、**この台帳から「6操作の CAS 述語がどう書かれるべきか」「matched-row count をどう読み戻すか」「`ConflictError` へどう翻訳するか」「リセットトークン副作用が現状 no-op である限界」を引ける行が存在しない。**
  - 既存の粒度規約に照らして例外になっている点が問題である。UoW コンテキストに載る他のストアはすべてメソッド単位の ADP 行を持つ — `UserSettingsRepository` は `ADP-identity-001`〜`003`、`AccountStore` は `018`/`019`/`020`/`028`/`029` の5行、`CredentialLocatorStore` は `021`〜`025` の5行。さらに `password_reset_tokens` は schema 行（`ADP-password-reset-tokens-001`）が「書き込み口は UoW コンテキストの `resetTokenStore`」と書いたうえで、**別途** `ADP-identity-014` / `015` をポート実装行として持っている。`credential_mappings` だけ schema 行への相互参照で代替するのは不揃いである
  - 提案: `ADP-identity-035`〜`040`（`reserveCredential` / `activateReservation` / `cancelReservation` / `beginCredentialChange` / `promoteVerifier` / `deleteMapping`）と `ADP-identity-041`（`recordAttemptOutcome`）を追加する。定義場所は前6本が `spec/domains/identity.md#credentialmappingrepository`、報告が `spec/domains/identity.md#照合結果の報告7つめの書き込み口`。粒度を落とすなら最低でも「6操作を1行 + 報告を1行」の2行にし、`ADP-identity-014`/`015` と同じ列構成で CAS 述語・戻り値の意味・同一トランザクションの副作用（および `password_reset_tokens` 不在ゆえ現状 no-op である限界）を書く

- **[B-002]** `spec/rotation/index.md` の「鍵コミットメントは初期デプロイから必須の常設変数である」という断定が、本 PR が確定させた実装と衝突している（かつ本 PR が追加した節と同一ファイル内で矛盾する）
  - 場所: `spec/rotation/index.md:39`（既存行）と `spec/rotation/index.md:20-29`（本 PR が追加した「初期状態 — 単一世代」）
  - 理由: L39 は **「コミットメントは初期デプロイ（単一世代）から必須の常設変数である — 予約の世代ガードが平時の全予約で評価するため、ローテーションを始めるまで配布を遅らせる運用は取れない」** と現在形で断定している。ところが本 PR が置いた初期デプロイには鍵コミットメントが存在しない（`grep -rn "commitment\|keyDigest" packages apps` のヒットは `crypto/keyring.ts:109` と `di/secrets.ts:95` の JSDoc だけで、実体も環境変数も無い）。`apps/web/.dev.vars.example:1453` はさらに **「the rotation key commitment are added by #67」** と明示的に先送りしている。つまり spec は「配布を遅らせる運用は取れない」と言い、実装と `.dev.vars.example` は「遅らせた」と言っている
  - 本 PR が追加した L27「**予約の世代ガードと退役証明の無効化は恒等に退化する**」は、ガードの*評価内容*が退化することは説明したが、**そのガードの材料であるコミットメント自体が配布されていないこと**は説明していない。L39 が言う「平時の全予約で評価する」は現在の実装では一度も評価されない。同じファイルの2箇所が食い違ったままなので、**「単一世代のあいだ何が成立していて何が成立していないか」の正本が2つある状態**になっている（AC-13 の「今回の実装で確定した内容と食い違う記述が残っていない」に反する）
  - 提案: 「初期状態 — 単一世代」の箇条書きに1行足して、**コミットメントは単一世代のあいだ配布されておらず、したがって予約の世代ガードは評価そのものが存在しない**ことを断定し、L39 を「previous を持つ世代集合を配布する時点でコミットメントも対で必須になる（単一世代のあいだは評価する相手が無い）」の形へ直す。どちらにせよ L39 と新節は同じ1つの事実を述べる形にする。なお L39 末尾の「（配布は実装が担う）」は CLAUDE.md が禁じる委譲表現でもあるので、この改訂で一緒に落とすとよい

- **[B-003]** `docs/backend_implementation_example.md` の File Layout が、本 PR で削除したファイルを列挙し、新設したファイル群を欠いている
  - 場所: `docs/backend_implementation_example.md:36` / `:50` / `:59`
  - 理由: 同じ PR が本文（`:245` / `:381`）を「レガシー UoW は消えた」「provider は1つだけ」と直したのに、**冒頭の File Layout は直っていない。**
    - `:36` — `└── legacyUnitOfWork.ts  transitional asynchronous contract for the D1 users path` は本 PR で削除したファイルである
    - `:59` — `├── d1/  transitional users path: client, schema, repositories, unitOfWork` の `unitOfWork` は削除済み、`repositories` に残るのは `helpers.ts` だけである（`repositories/userRepository.ts` は削除）
    - `:50` — `stores/  jobWriter.ts, outboxWriter.ts, operationsStore.ts` は本 PR が同ディレクトリへ足した `accountStore.ts` / `credentialLocatorStore.ts` / `credentialMappingStore.ts` / `userSettingsRepository.ts` を欠く
    - 新設の `adapters/cloudflare/crypto/`（`keyring.ts` / `locatorDerivation.ts` / `canonicalCipher.ts`）と `adapters/cloudflare/identityGateway.ts` がツリーに1行も無い。`identityGateway.ts` は「ユースケース → 2つの DO」の入口であり、`doStubs.ts` が列挙されているのと同格の存在である
  - 提案: `:36` を削除、`:59` を `d1/  driver-error classification + the schema its integration tests pin` 相当へ、`:50` に4ファイルを追記、`crypto/` と `identityGateway.ts` の行を追加する

- **[B-004]** `docs/test.md` が、削除済みの D1 UoW（deferred batch）の挙動を前提にした指針を残しており、同ファイル内の新記述と矛盾している
  - 場所: `docs/test.md:50`（"When writing tests that are conscious of concurrent / OCC..."）、`docs/test.md:19`（"**Aim**: ... batch rollback, `ConflictError("OPTIMISTIC_LOCK_FAILURE")` (raised from the `_occ_guard` CHECK ...)"）、`docs/test.md:17`（"**Targets**: ... concurrent / OCC scenarios"）
  - 理由: `:50` は **「In D1's deferred-batch UoW the outcome depends on how the two callbacks interleave」** と、本 PR が削除した `packages/core/src/adapters/d1/unitOfWork.ts`（`D1UnitOfWorkProvider`）の意味論をそのまま指針にしている。呼ぶ `run` がもう存在しないので、この段落の指示は実行不能である。しかも同じ PR が `:59` を **「No integration test runs work concurrently today.」** に書き換えているので、`:17` の "concurrent / OCC scenarios" と `:50` の「`Promise.all` で `run` を同時に撃て」は同一ファイル内で自己矛盾している
  - `:19` も、OCC 競合の出どころを `_occ_guard` CHECK **だけ**に帰しているが、本 PR 以降の唯一のアプリケーション経路は `userSettingsRepository.save` の matched-row count 読み戻しである（`docs/backend_implementation_example.md` はその差し替えを済ませている）
  - 提案: `:50` は「DO の UoW では `updateMatchedRow` が0行を返した時点で `ConflictError("OPTIMISTIC_LOCK_FAILURE")` が上がる。2つの OCC 書き込みをレースさせるテストはまだ1本も無い」の形へ書き直す（`_occ_guard` の記述は D1 プロジェクト側の説明として残してよい）。`:19` は OCC 競合の出どころを2つ（DO の matched-row count / D1 の `_occ_guard` CHECK）に直す。`:17` の "concurrent" は落とす

#### Warnings

- **[W-001]** `.dev.vars.example` の「The two keys above」が指す2件が読み取れない
  - 場所: `apps/web/.dev.vars.example:31`（差分の `+# **The two keys above are distributed to opposite Workers on purpose.**`）
  - 理由: 直上の一覧は `DIRECTORY_ROUTING_SECRET` → `IDENTITY_MAIL_ENCRYPTION_KEY` → `PROVIDER_IDEMPOTENCY_KEY` の順で、注記はこの3行目の直後に置かれている。**「above の2件」を素直に読むと `IDENTITY_MAIL_ENCRYPTION_KEY` と `PROVIDER_IDEMPOTENCY_KEY`** になるが、続く説明（「一方は住所を計算できて読めない / 他方は読めて計算できない」）が意図しているのは `DIRECTORY_ROUTING_SECRET` と `IDENTITY_MAIL_ENCRYPTION_KEY` である。帰属の正本を名乗るファイルで指示語が外れるのは避けたい
  - 提案: 「The two keys above」を `DIRECTORY_ROUTING_SECRET and IDENTITY_MAIL_ENCRYPTION_KEY` と名指しに変える

- **[W-002]** コードから `UserRepository` が消えたのに、spec 側に「旧 `UserRepository` の…」という経緯の記述が残っている
  - 場所: `spec/inventory/adapter.md:40`（`ADP-identity-001` 「**旧 `UserRepository.insert` のユーザー単位設定側**」）、`:41`（`002`）、`:42`（`003`）、`:43`/`:44`（`004`/`005` 「（旧 `UserRepository.findByEmail`）」）、`spec/domains/identity.md:371`（「**`UserRepository` は2つに割れる。**」）
  - 理由: 本 PR は `packages/core/src/domain/identity/ports/userRepository.ts` と `adapters/d1/repositories/userRepository.ts` を削除し、`UserRepository` はリポジトリ内のどこにも存在しなくなった。この時点で「旧 `UserRepository` の…」は **読み手が対照できる対象を持たない純粋な経緯**であり、CLAUDE.md の「`spec/` は現在形で『あるべき姿』を断定する。経緯を残さない」に触れる。直前のコミット `3ae8424`（"chore(spec): Issue への言及と経緯を spec から取り除く"）と同じ方向の掃除が、まさにこの PR で対象になった箇所に残った形である
  - 提案: `ADP-identity-001`〜`005` の「旧 `UserRepository.*` の」を落として現在の責務だけを書く。`spec/domains/identity.md:371` の「割れる」も「認証情報側とユーザー単位設定側の2つのポートに分かれている」の断定形へ。本 PR のスコープ判断で見送るなら、次の spec 掃除に回す前提でここに記録しておく

- **[W-003]** 追加した TC 行に対応するテストが、周囲の慣行と違って TC ID を名前に持っていない
  - 場所: `packages/core/src/application/identity/__tests__/getCurrentUser.integration.test.ts:208`（TC-getCurrentUser-012 相当）、`.../registerWithPassword.integration.test.ts:258` と `:283`（TC-registerWithPassword-018 相当）
  - 理由: 同じファイルの他のテストは `(TC-getCurrentUser-003)` `(TC-registerWithPassword-011)` のように ID を名前に埋めている。本 PR が台帳へ足した2行だけ ID が付いていないので、`spec/inventory/test.md` の行から実装へ辿る手段が名前一致に頼れない。台帳と実装の対応を取り戻すのが本 PR の主題である以上、ここは揃えたい
  - 提案: それぞれのテスト名に `(TC-getCurrentUser-012)` / `(TC-registerWithPassword-018)` を付ける。TC-018 は2つの `it` に分かれているので両方に付ける

- **[W-004]** TC-getCurrentUser-012 の PASS 条件2分岐のうち、テストが踏むのは実質1分岐である
  - 場所: `spec/inventory/test.md:135` / `spec/testcases/identity/getCurrentUser.md:18` に対し `packages/core/src/application/identity/__tests__/getCurrentUser.integration.test.ts:208-221`
  - 理由: テストは `DELETE FROM credential_locators` を撃つが、`UserSettingsRepository.find` のクレデンシャル要約自体が `credential_locators` の射影なので、実際に落ちるのは `getCurrentUser.ts:46` の「メールのクレデンシャルが1件も無い」分岐である。台帳行が並べる3条件（クレデンシャル不在 / 逆引き不在 / 復号不能）のうち、**逆引きだけが消えた状態と、復号が失敗する状態は踏まれていない。** どちらも同じ `SystemError(DataIntegrityError)` に落ちる設計なので実害は小さいが、`getCurrentUser.ts:71` の `canonical === null` 側は現在どのテストも通していない
  - 提案: `inDirectoryStorage` で `encrypted_canonical` を壊すケースを1本足すか、台帳行の PASS 条件を実際に固定できている範囲へ絞る

- **[W-005]** CLAUDE.md の「`PasswordHasher` / `MailSender` are the only asynchronous ports」が、本 PR が足した非同期アプリケーションポートと字面上ぶつかる
  - 場所: `CLAUDE.md`「Reference runtime」/ 実装は `packages/core/src/application/identity/gateway.ts`
  - 理由: `IdentityGateway` は全メソッドが `Promise` を返すアプリケーション層のポートで、`container` に載って全 identity ユースケースが触る。CLAUDE.md の文は「Domain port contracts are synchronous」に続けて「the only asynchronous ports」と書いているので、ドメインポートの列挙のつもりだと読めるが、そう読み切れる語ではない（既存の `SessionCodec` も同じ位置にある非同期アプリケーションポートなので、ゆるさ自体は本 PR 由来ではない）。一方 `spec/domains/index.md:34` は「**全ドメインポート**は同期契約」と正しく限定しており、本 PR はそこへ「locator の導出と canonical の封緘・開封もこの列挙を開かない」を足して整合させている。CLAUDE.md 側だけが取り残されている
  - 提案（書き換えは提案に留める）: CLAUDE.md の当該文を「`PasswordHasher` / `MailSender` are the only asynchronous **domain** ports」に限定し、「アプリケーション層のポート（`SessionCodec` / `IdentityGateway`）は DO 境界と暗号 API の都合で非同期であり、この列挙の対象ではない」を1文添える

---

### 良かった点（記録）

- **台帳の採番・粒度・書式は踏襲できている。** `ADP-identity-030`〜`034` / `DOM-identity-054`〜`056` はいずれも既存の連番の末尾に付き、重複も欠番も無い（`ADP-identity` は 001–034 が連続、`DOM-identity` の 013–017 の欠番は本 PR 以前から）。定義場所のアンカー（`#契約を満たす実装の形読みの対` / `#照合結果の報告7つめの書き込み口` / `#鍵の配布とコミットメント`）はすべて実在する見出しに解決する
- **AccountStore 5メソッドと `CredentialLocatorStore.findByCredentialId` の DOM ↔ ADP 対応は取れている。** `find`/`advanceSessionEpoch`/`advanceResetVersion`/`initializeCallerBinding`/`beginDeletion` はそれぞれ `ADP-identity-018`/`019`/`020`/`028`/`029` を持ち、`DOM-identity-038` が5メソッドであることを断定している。`findByCredentialId` は `DOM-identity-041` と `ADP-identity-022` の双方に「最新世代の行を返す」規則が同時に入った
- **4表の物理形は spec と一致している。** `credential_mappings` は 25 列・PK `(kind, hmac)`・名前つき索引3本（`cm_credential_id_uq` / `cm_user_idx` / `cm_reservation_idx`、部分索引の `WHERE saga_committed IS NULL` を含む）がすべて一致。`account` 8列 / `user_settings` 4列 / `credential_locators` 11列 + `cl_hmac_uq` も一致。`account.version` に OCC 条件付き更新の書き手が無いこと（`ADP-account-001`）も実装と合っている
- **「書き込み口の全数」の主張は実際に全数だった。** `grep -rn "credential_mappings" --include=*.ts` の書き込み文はすべて `stores/credentialMappingStore.ts` にあり、UoW コンテキストの3メンバー（reader / writer / attemptRecorder）以外から出る経路が無い。書き込み文は 6 + 1 = 7 で spec の宣言どおり。`credential_locators` / `user_settings` / `account` も同様に単一ストア経由で、`account.caller_token` に値を書くのは `initializeCallerBinding` の1文だけ（`insert` は `NULL` を置くだけ）
- **`.dev.vars.example` の帰属は正しい。** canonical 暗号鍵 `IDENTITY_MAIL_ENCRYPTION_KEY` は state Worker（`requireEmailEncryptionKeyring` は Identity Directory DO の中でだけ呼ばれ、`vitest.config.do.ts` の DO 側 bindings にだけ入る）、写像鍵 `DIRECTORY_ROUTING_SECRET` は request Worker（`application/di/secrets.ts` の `requireDirectoryRoutingKeyring`）。分割が型でも lint でも守れないことを1文で明示している点も CLAUDE.md の要求どおり
- **`spec/testcases/identity/` の `#L{n}` 参照を壊していない。** `getCurrentUser.md` は追記のみで新行が L18、`registerWithPassword.md` は L17 / L20 の行を同じ位置で置換し新行が L24。台帳の参照（`#L17` / `#L18` / `#L20` / `#L24`）はすべて正しい行を指す
- **`spec/rotation/index.md` の機械検証ブロックは新節の追加で壊れていない**（`| ` 始まりの表行を足していないため、検査1 / 検査2 / RI-8 のカウントに影響しない）
- **`spec/` に未来形・Issue 番号・「実装が決める」の新規混入は無い。** 本 PR が追加した spec 文はすべて現在形の断定で、Issue 番号は `.dev.vars.example`（spec ではない）にしか出ない。`spec/domains/identity.md` からは既存の「（実装形は `spec/database/index.md` と実装が決める）」がむしろ削除されている。既存の残存分は B-002 の L39「（配布は実装が担う）」と `spec/recovery/index.md:7`「実装が決める」の2箇所（後者は本 PR の射程外）
- **弁明・修正の経緯の混入は無い。** 追加された spec 本文・JSDoc はいずれも「なぜこの形か」の説明であって、レビュー指摘への応答や変更履歴になっていない

---

### 補足 — 実装と spec の突き合わせで確認済みの断定（記録のみ、指摘なし）

| spec の断定 | 実装 | 判定 |
|---|---|---|
| `ADP-identity-030` bucket 番号 = 全長 HMAC の先頭4バイト big-endian の剰余 | `locatorDerivation.ts:58` `parseInt(hmac.slice(0,8),16) % bucketCount` | 一致 |
| `ADP-identity-030` `mapping` の符号化は `g{世代}:b{bucket}:{64 hex}` で `kind` を含めない | `encodeMapping` / `MAPPING_PATTERN` | 一致 |
| `ADP-identity-030` 復号不能は throw せず `null` | `decodeMapping` | 一致 |
| `ADP-identity-031` AAD = `(kind, credentialId, encryptionGeneration)`、`hmac` を含めない | `canonicalCipher.ts:33` | 一致 |
| `ADP-identity-031` 鍵素材は秘密の UTF-8 バイト列の SHA-256 | `canonicalCipher.ts:43` | 一致 |
| `ADP-identity-031` nonce は書き込みごとに引き直し独立列 | `sealCanonical` + schema 3列 NOT NULL | 一致 |
| `ADP-identity-032` active ちょうど1件 + previous 0〜1、同世代重複なし、下限長、プローブ順保持、`role` を世代番号から導かない | `keyring.ts` `assertRoles` / `inProbeOrder` / `KeyRole` | 一致 |
| `ADP-identity-032` 世代番号と bucket 数はコード定数、環境変数は鍵素材だけ | `INITIAL_KEY_GENERATION` / `INITIAL_DIRECTORY_BUCKET_COUNT` | 一致 |
| `ADP-identity-033` 座標を返す行解決 / `IdGenerator` を使わない callerToken | `identityGateway.ts:71,87` | 一致 |
| `ADP-identity-034` トークンが発行時の `sessionEpoch` を運び、DO 側が大きければ `null`、キャッシュしない | `presentation/session.ts` / `currentUser.ts` | 一致 |
| `ADP-saga-gate-001` 初期化分岐をトランザクション無しの文の並びとして切り出す / seed を初期化分岐で走らせない | `migrationGate.ts:65` `applyInitialSchema` | 一致 |
| `UC-identity-001` 手順4 は事前読み取りを置かず予約の獲得だけで判定、手順6 の敗北も同じ `ConflictError` | `registerWithPassword.ts:83,115` | 一致 |
| `UC-identity-003` ダミーへ倒れる5経路、報告は2箇所だけ、運用値は `container` から | `loginWithPassword.ts:175,251,272,295` + `tuning.ts` | 一致 |
| `UC-identity-013` bucket 選択の座標は逆引きから取り、復号は `userId` で束縛 | `getCurrentUser.ts:59,66` | 一致 |
| `DOM-identity-054` 検証材料が bucket の外へ出るのは行解決の応答1本だけ | `identityDirectoryDurableObject.ts:215` のみ | 一致 |
| `spec/database/index.md` 未配備のあいだは v1 の DDL を拡張し `schema_version` を上げない | `targetVersion: 1` / steps 1本 | 一致 |
| `docs/test.md` の include allow-list の記述 | `vitest.config.d1.ts` / `vitest.config.do.ts` | 一致 |
| `docs/test.md`「並行実行するテストは無い」 | `*.integration.test.ts` に `Promise.all` の使用 0 件 | 一致 |

---

#### カバレッジ

**注記:** 変更ファイル一覧の実件数は **92件**（依頼文の「91件」と1件ずれる）。以下は92件と1対1で対応させている（確認 44 + スキップ 48 = 92）。

- 確認（44件）:
  - `spec/database/index.md`, `spec/domains/identity.md`, `spec/domains/index.md`, `spec/inventory/adapter.md`, `spec/inventory/domain.md`, `spec/inventory/test.md`, `spec/inventory/usecase.md`, `spec/rotation/index.md`, `spec/testcases/identity/getCurrentUser.md`, `spec/testcases/identity/registerWithPassword.md`, `spec/usecases/identity.md`
  - `docs/backend_implementation_example.md`, `docs/test.md`
  - `apps/web/.dev.vars.example`
  - `apps/web/app/presentation/currentUser.ts`, `apps/web/app/presentation/session.ts`
  - `apps/web/app/presentation/__tests__/currentUser.test.ts`, `apps/web/app/presentation/__tests__/session.test.ts`, `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts`
  - `apps/web/app/components/settings/CurrentUserPanel/index.tsx`
  - `.thread/64/plan.md`
  - `packages/core/src/adapters/cloudflare/crypto/keyring.ts`, `.../crypto/locatorDerivation.ts`, `.../crypto/canonicalCipher.ts`
  - `packages/core/src/adapters/cloudflare/identityGateway.ts`, `.../migrationGate.ts`, `.../unitOfWork.ts`
  - `packages/core/src/adapters/cloudflare/schema/identityDirectory.ts`, `.../schema/userData.ts`
  - `packages/core/src/adapters/cloudflare/stores/credentialMappingStore.ts`, `.../stores/userSettingsRepository.ts`, `.../stores/accountStore.ts`（SQL 発行箇所のみ）, `.../stores/credentialLocatorStore.ts`（SQL 発行箇所のみ）
  - `packages/core/src/adapters/cloudflare/identityDirectoryDurableObject.ts`（RPC エントリと戻り値の面のみ）
  - `packages/core/src/domain/identity/ports/credentialMappingRepository.ts`
  - `packages/core/src/application/identity/registerWithPassword.ts`, `.../getCurrentUser.ts`, `.../loginWithPassword.ts`, `.../tuning.ts`
  - `packages/core/src/application/di/secrets.ts`
  - `packages/core/src/application/identity/__tests__/getCurrentUser.integration.test.ts`, `.../registerWithPassword.integration.test.ts`（台帳行との対応確認のためテスト名と該当ケースのみ）
  - `vitest.config.d1.ts`, `vitest.config.do.ts`
- スキップ（48件）:
  - `.thread/64/adr.md`, `.thread/64/progress.md`, `.thread/64/steps.md`, `.thread/64/testing.md` — 4件。`.thread/` は spec ではなく経緯の置き場であり、本観点は「spec に経緯が漏れていないか」を見る側なので中身の検証は対象外
  - `packages/core/src/adapters/d1/**`（`__tests__/helpers.integration.test.ts`, `__tests__/helpers.ts`, `__tests__/unitOfWork.integration.test.ts`(D), `__tests__/userRepository.integration.test.ts`(D), `repositories/userRepository.ts`(D), `unitOfWork.ts`(D)） — 6件。`docs/test.md` / `docs/backend_implementation_example.md` の記述照合に必要な「何が消えたか」だけ確認し、コード差分の妥当性はアダプター観点
  - `packages/core/src/adapters/webcrypto/hmacSessionCodec.ts`, `.../__tests__/hmacSessionCodec.test.ts` — 2件。`sessionEpoch` の payload 搭載は `ADP-identity-034` として台帳側で確認済みで、コーデックの実装妥当性はアダプター観点
  - `packages/core/src/adapters/cloudflare/` の残り（`__tests__/helpers.ts`, `__tests__/migrationGate.integration.test.ts`, `__tests__/schema.integration.test.ts`, `crypto/__tests__/canonicalCipher.test.ts`, `crypto/__tests__/locatorDerivation.test.ts`, `doStubs.ts`, `durableObjectBase.ts`, `schema/plan.ts`, `stores/__tests__/accountStore.integration.test.ts`, `stores/__tests__/credentialLocatorStore.integration.test.ts`, `userDataDurableObject.ts`） — 11件。台帳行の有無は実装ファイル側から照合済みで、テスト内容と DO 実装の妥当性はアダプター / テスト観点
  - `packages/core/src/application/` の非 identity 分（`__tests__/fakes.ts`, `__tests__/fakes/fakeIdentityGateway.ts`, `__tests__/helpers.ts`(D), `di/__tests__/requestContainerConfig.test.ts`, `di/serverCloudflare.ts`, `di/types.ts`, `execution/legacyUnitOfWork.ts`(D), `execution/unitOfWork.ts`） — 8件。DI 配線とフェイクは spec の断定対象ではない（`di/types.ts` の形は `docs/backend_implementation_example.md` の抜粋と一致することだけ確認済み）
  - `packages/core/src/application/identity/` の残り（`__tests__/helpers.ts`, `__tests__/identity.integration.test.ts`(D), `__tests__/loginWithPassword.integration.test.ts`, `__tests__/loginWithPassword.test.ts`, `__tests__/logout.test.ts`, `gateway.ts`, `rpc.ts`, `view.ts`） — 8件。TC ID の存在は grep で確認済み（TC-loginWithPassword-001〜017 が全数揃っている）で、テスト本体の網羅性はテスト観点
  - `packages/core/src/application/ports/sessionCodec.ts` — 1件。ポート signature の変更は `ADP-identity-034` の断定と一致することを `session.ts` 経由で確認済み
  - `packages/core/src/domain/identity/`（`__tests__/entity.test.ts`, `entity.ts`, `errorCode.ts`, `ports/accountStore.ts`, `ports/credentialLocatorStore.ts`, `ports/userRepository.ts`(D), `ports/userSettingsRepository.ts`, `valueObject.ts`） — 8件。台帳行との対応（DOM-identity-038〜044 / 054〜056）はポート名とメソッド名の一覧で照合済みで、契約の中身はドメイン観点

# 残存課題 — Issue #64: クレデンシャル基盤・ログイン到達性検査

steps.md の22ステップはすべて実装済みで、レビュー3周目（R1〜R3）の修正まで反映済み（`pnpm typecheck` / `pnpm lint` / `pnpm format:check` / `pnpm test` はクリーン。unit 1001 / integration 223 / failed 0）。ここに記録するのは、実装できなかったものではなく、**この Issue のスコープ内では閉じられないと判明した限界**である。

## 1. 鍵ローテーションの限界（#44 へ）

### 1-1. 鍵コミットメントの照合が実装に無い

`spec/rotation/index.md` は鍵コミットメント（state Worker 側の `{ role, generation, keyDigest, bucketCount }`）と bucket 側の4点照合を定めているが、**実装に state Worker 側のコミットメント変数も照合も無い**。spec 側は「previous を持つ世代集合を配布する時点で keyring と対で必須になる」の断定へ直したので、単一世代の現状と食い違う記述は残っていない。

- **影響**: 写像鍵・メール暗号鍵を取り違えたままデプロイしても、起動時に検出されない。単一世代のあいだは「取り違えた鍵で書いて取り違えた鍵で読む」ので動いてしまい、正しい鍵に戻した時点で既存データが読めなくなる
- **なぜ本 Issue で閉じないか**: 照合は `bucketCount` と `keyDigest` の一致を見るもので、鍵世代の管理（#67）と一体の設計になる。単独で足すとコミットメントの持ち方だけ先に固定してしまう
- **記録先**: CLAUDE.md の「コードが規則に追いついていない穴は docs に記録せず issue tracker で追う」に従い、`spec/` には書いていない。**#67 が「鍵コミットメント（state Worker のデプロイ変数。役割つき・照合4点）と `.dev.vars.example` の帰属表追記」を本文でスコープ済みなので、新規起票は不要である**

### 1-2. 2世代 lookup の再プローブが無い

`spec/database/index.md` L725 の「両世代とも外れたら active を1回再プローブ」が実装に無い。active 1世代のみの最小形（ADR-002）では退化するので現時点で無害。

- **影響**: `TC-keyRotation-035` / `-036` / `-040` は依然として実行不能
- **検証できたこと**: `TC-loginWithPassword-017` が確かめられるのは「到達性検査が `generation` を見ない」ことまで。実際の2世代 lookup は検証していない

## 2. 呼び出し元が0件のまま残る実装

契約と実装は spec どおり置いたが、**本 Issue には呼び出し元が無い**もの。テストで確かめられるのは CAS 述語の効き方（0行 / 1行）までで、規則そのものは実際の呼び出し元が付いて初めて検証できる。

| 実装 | 呼び出し元が付く先 |
|---|---|
| 写像側の書き込み6操作のうち4本（`cancelReservation` / `beginCredentialChange` / `promoteVerifier` / `deleteMapping`） | #12（リセット）/ #74（後始末） |
| `AccountStore` 5メソッドのうち3本（`advanceSessionEpoch` / `advanceResetVersion` / `beginDeletion`） | #12（パスワード変更・リセットによる失効）/ #74 / 退会 saga |
| `User.addCredential` / `removeCredential` と `LastCredentialRemoval` 不変条件 | #12 / #74（**本 Issue では未実装**） |
| `credential_mappings.saga_committed` の書き手 | #74（掃除） |

**`credentialMappingStore.ts` のモジュール JSDoc が挙げる CAS 述語の列に `status` / `saga_committed` があるが、現在どの文もこの2列を条件にしていない。** 予約の掃除（＝#74 の担当）が付いて初めて述語に入る列であり、**実装のほうが正しく、列挙が先取りしている**。7つの書き込み口のうち読み戻しを持つのが4つであることは R3 で射程を限定して現在形へ直したが、この列挙は正本（`spec/database/index.md`）側の集合をそのまま写しているので残した。

## 3. リセットトークンの同時削除が no-op

`cancelReservation` / `deleteMapping` / `beginCredentialChange` は、同一トランザクションで `password_reset_tokens` 行を削除・無効化する規則を持つ（ADR-003）。**その表は #12 のスコープなので存在せず、削除は no-op になる。**

- **適用した回避策**: 限界を各操作の JSDoc に明記した
- **影響範囲**: #12 が表を足した時点で削除が実際に効き始める。それまでリセットトークンの寿命は予約のライフサイクルと連動しない

## 4. ログインのタイミング等化に残差がある

実材料に照合できない経路（未登録を含む）はダミー材料で鍵導出1回ぶんを空打ちするので、誤パスワード側の実照合と鍵導出の回数は揃う。**揃わないのは失敗の報告（`recordAttemptOutcome`）で、そのぶん誤パスワード側だけ DO 往復が1回多い。**

- **報告の線引き**: 成功は到達性検査通過後、失敗は**実材料への照合が外れたときだけ**。ダミー材料へ倒れた4経路（未登録 / 検証材料なし / `change_state` 非 NULL / 制限中）は一切報告しない。この線引き自体は「報告の有無から登録の有無が漏れない」ために必要
- **適用した回避策**: 限界を `loginWithPassword` の JSDoc に明記した
- **影響**: 往復1回ぶんの時間差が観測できる環境では、登録の有無を推測する材料になりうる。ネットワーク越しの観測で有意になるかは未測定

## 5. テストで固定できていない枝

- **`TC-loginWithPassword-010` のドライバ障害側が未検証。** DO の SQLite でテーブル単位の障害を注入するには他スイートと共有する bucket のテーブル名を変える必要があり不安定なため、行レベルのドリフト（`credential_id` を空文字に）で `SystemError(DATA_INTEGRITY_ERROR)` を固定した。「ドライバ障害 → `SystemError(DatabaseError)`」の側は未検証のまま
- **Identity Directory bucket はスイート間で共有される**（bucket はアドレスの関数、全16個）。ヘルパーはモジュールロードごとのプレフィックス付きアドレスで衝突を避けているが、**bucket 内の全行を対象にする SQL をテストに書くと将来割れる。** 行を触るときは必ず `credential_id` で絞ること

## 6. 本 Issue で解消しなかった既存の乱れ

- **`adapters/d1/pendingBatch.ts` と `repositories/helpers.ts` の `isOccGuardViolation` が呼び出し元0件になった。** `occGuard.integration.test.ts` が同じ仕掛けを pin しているので残置した。**撤去は別 Issue とし、D1 アダプター全体の整理と同時に行う**（ステップ15 が消したのはレガシー UoW と `UserRepository` まで。ここだけ先に消すと pin だけが宙に浮く）
- **`packages/core/src/adapters/d1/schema.ts:20` のコメントが「trim + lowercase で正規化済み」と旧挙動を述べている。** `Email` の canonical 化を spec の8手順へ揃えた（ADR-023）結果、事実でなくなった。D1 の `users` 表は本 PR 以降どこからも読まれないので実害は無いが、**上の撤去（D1 アダプター全体の整理）と同時に直す**
- **SSO の登録・ログイン経路は本 Issue に無い。** `CredentialMappingRepository.findBySsoIdentity` は契約として置いただけで呼び出し元が0件であり、`registerWithPassword` 側だけが「予約の獲得で判定する」形になっている。両者が揃うのは SSO 経路を実装する #12 の時点である
- **`IdentityTuning` に台帳 ID が無い**（ADR-018）。運用値は既存台帳でも「読む側の行が持つ」扱いなので規則どおりだが、次のスライスのチェックリストには載らない

## 7. 運用手順の穴（#38 へ）

**ローカル DO 状態の破棄手順が README にも `docs/` にも書かれていない。** 本 Issue は `targetVersion` を上げずに schema v1 の DDL を拡張した（ADR-005）ので、既存の `apps/web/.wrangler/state` を持ったまま起動すると新表の無い DO に当たる。破棄には `rm -rf apps/web/.wrangler/state` が要る。

- **現在の記録先**: `.thread/64/testing.md` の「確認環境」だけが持っている
- **あるべき記録先**: #38 の runbook

## 8. 登録 saga の再送収束が両側で非対称（#74 へ）

`initializeAccount` の再送は `operations.payload_digest` の照合で収束する（ADR-020）が、**認証情報側（`reserveCredential` の `ON CONFLICT ... DO UPDATE`）は digest を見ずに材料を上書きする。** 同じ再送に対して User Data DO 側だけが不一致を検出し、Identity Directory 側は黙って通る。

- **なぜ本 Issue で閉じないか**: 揃えるには `credential_mappings` へ digest 列を足す必要があり、schema + spec の変更になる
- **記録先**: #74（後始末の再送機構を持ち込む側で、両側の収束条件を揃える）
- **副次的な限界**: digest の材料に `locators` を含めたので、digest が**配列順に敏感**である。現状 saga は常に1要素なので実害は無く、ソート正規化は入れていない

## 9. 逆引きの記録が呼び出し元束縛を照合しない（#74 へ）

`userDataDurableObject.ts` の `recordCredentialLocator`（逆引きの記録の入口）は、`spec` とポート JSDoc が言う **caller binding（`account.caller_token`）の照合を実行していない。**

- **なぜ本 Issue で閉じないか**: 照合するには `caller_token` を**同一トランザクション内で読む**手段が要る。`AccountStore` は `find` / `advanceSessionEpoch` / `advanceResetVersion` / `initializeCallerBinding` / `beginDeletion` の**5メソッド**で、6メソッド目を足すと **AC-2 と `spec/domains/identity.md` L460–506 の「5メソッド」を破る**。ポートの形を先に崩す判断を、照合を要求する呼び出し元が1件も無いスライスで下すことはしない
- **適用した回避策**: 限界をポート（`initializeCallerBinding`）と DO（`recordCredentialLocator`）の**両方の JSDoc に独立文で宣言**した
- **追跡先**: **#74**。照合を要求する発行元（`record-remapped-locator` / `abandon-account`）がそのスライスに入るので、**それらの実装と同時に照合も実装する**

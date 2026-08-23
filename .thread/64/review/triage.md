# 指摘台帳 — PR #78 / Issue #64

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `presentation/currentUser.ts:getCurrentUserId/セキュリティ` | R1 | fix | 保証を真にする側へ。ADR-004 が縛るのはゲート規則で呼び出し元の翻訳は緩めない（要確認1→(a)） | 0 |
| `adapters/cloudflare/userDataDurableObject.ts:initializeAccount/冪等性` | R1 | fix | `ADP-operations-001`「違う payload の再送は ConflictError」が唯一の入口で迂回されている | 0 |
| `spec/inventory/adapter.md:36/台帳行の欠落` | R1 | fix | 本 PR の主目的の直撃。ADR-010 が台帳行の新設を既に要求済み | 0 |
| `spec/rotation/index.md:39/spec断定と実装の衝突` | R1 | fix-editorial | 鍵コミットメントは #67 がスコープ済み。単一世代でも真な断定へ直す | 0 |
| `docs/backend_implementation_example.md:36,50,59/削除済みAPIへの参照` | R1 | fix-editorial | File Layout が削除済みファイルを列挙し新設群を欠く | 0 |
| `docs/test.md:17,19,50/削除済みAPIへの参照` | R1 | fix-editorial | 削除した D1 deferred-batch UoW の意味論が残り自己矛盾 | 0 |
| `domain/identity/entity.ts:47-54,73-86/不変条件` | R1 | fix | ADR-008 が落としたのは add/removeCredential でファクトリの検査ではない | 0 |
| `domain/identity/entity.ts:49/エラーコードの意味` | R1 | fix | 生成時用の別コードを起こす。`LastCredentialRemoval` は #12 用に空ける | 0 |
| `adapters/cloudflare/stores/userSettingsRepository.ts:44-66/集約の永続化` | R1 | fix-editorial | 書かないこと自体は spec どおり。JSDoc に限界を独立文で（要確認3→(b)） | 0 |
| `domain/identity/ports/credentialMappingRepository.ts/dead contract field` | R1 | fix | DO をまたぐ以上この引数は構造的に運べない。削除する | 0 |
| `domain/identity/ports/credentialMappingRepository.ts:106-120/未実装ポート` | R1 | fix-editorial | ADR-009 が決めた限界が独立文になっていないだけ | 0 |
| `domain/identity/entity.ts:14-25/型の二重定義` | R1 | fix | `CredentialKind` の import 統一。ユニオン化は採らない（要確認4→(b)） | 0 |
| `application/identity/loginWithPassword.ts/VO再構築` | R1 | fix | 保存済み行の失敗は reader で `SystemError(DataIntegrityError)`。TC-010 と揃う | 0 |
| `domain/common/transactionalRepository.ts:57-64/同期契約` | R1 | fix | 実装0件になり同期化のコストが実質ゼロ。CLAUDE.md の明文が型で偽のまま残るのは許容しない | 0 |
| `domain/identity/errorCode.ts:8/死んだエラーコード` | R1 | fix-editorial | 削除は台帳へ波及。「現在の発行者は0件」を1行 JSDoc で明示 | 0 |
| `domain/identity/__tests__/valueObject.test.ts/テスト欠落` | R1 | fix | trim 挙動は2つの DO で値が割れるかを決めるので固定が要る | 0 |
| `application/identity/loginWithPassword.ts:failureOutcome/セキュリティ` | R1 | fix | 失敗側 SQL を単調更新にして分担を保ったまま並列窓を閉じる（要確認2→(a)） | 0 |
| `application/identity/__tests__//テストカバレッジ` | R1 | fix | plan L83 の回帰条項。TC-014/015 は今すぐ書ける | 0 |
| `application/identity/getCurrentUser.ts/パフォーマンス` | R1 | fix-editorial | RPC 統合は ADR-015 が明示的に否定した形。JSDoc の往復数記載で閉じる | 0 |
| `application/identity/loginWithPassword.ts:verifiableRow/エラー一様性` | R1 | fix | 上の VO 再構築と同根。reader 側で倒す | 0 |
| `application/identity/registerWithPassword.ts/ドキュメント` | R1 | fix-editorial | phase 3 敗北の残渣が「初期化済み孤児 DO」であることは #74 の設計材料 | 0 |
| `domain/identity/ports/credentialMappingRepository.ts/契約` | R1 | fix | 上の dead contract field と同一。JSDoc の記述も偽 | 0 |
| `wrangler.{staging,production}.toml.tpl/デプロイ` | R1 | fix | この秘密が無いと登録が全滅する。番号付き手順が閉じた列挙である以上漏れは事故 | 0 |
| `application/di/serverCloudflare.ts:86/死んだ設定` | R1 | fix-editorial | 撤去は pulumi / render-wrangler へ波及。残す理由を1文で書く | 0 |
| `adapters/d1/repositories/helpers.ts:105/ドキュメント` | R1 | fix-editorial | 参照実装として名指ししたテストを本 PR が削除。指し先を差し替える | 0 |
| `adapters/cloudflare/stores/*/エラー翻訳` | R1 | fix-editorial | 到達経路が無いことをレビュアー自身が確認済み。限界を1文で置く | 0 |
| `adapters/cloudflare/identityGateway.ts:22/定数` | R1 | fix | 採番側と照合側が別モジュールで下限ちょうど一致。構築時に検査する | 0 |
| `adapters/cloudflare/crypto/locatorDerivation.ts:58/暗号` | R1 | fix | 剰余バイアス。JSDoc 1文 + テストの `bucketCount = 7` を意図と揃える | 0 |
| `presentation/session.ts:55-59/到達不能分岐` | R1 | fix-editorial | 枝は将来のための防御。ADR-016 と対称に限界を書く | 0 |
| `presentation/__tests__/currentUser.test.ts:171/テストの形骸化` | R1 | fix | テスト名が JSDoc と逆を主張している | 0 |
| `adapters/webcrypto/hmacSessionCodec.ts:parsePayload/テスト欠落` | R1 | fix | ロールアウト時の全セッション失効を固定する意味がある | 0 |
| `presentation/session.ts:startSession/状態のモデル化` | R1 | fix-editorial | `status !== "active"` で拒否すると照合成功後に存在が漏れる。#74 と一体なので限界を1文 | 0 |
| `CurrentUserPanel/index.tsx:loginMethodLabels/不正状態の型排除` | R1 | fix | 空文字描画は直す。`SystemError` に倒す案は中間状態を壊すので採らない（要確認5→(a)） | 0 |
| `CurrentUserPanel/index.tsx:29/DTO追従` | R1 | fix | `CredentialView` を import し `switch` + `never` で `kind` を閉じる | 0 |
| `application/identity/getCurrentUser.ts/往復数の記載` | R1 | fix-editorial | 「Two Durable Objects, in order.」が同一 DO 3本を隠している | 0 |
| `apps/web/.dev.vars.example:31/記述の曖昧さ` | R1 | fix-editorial | 帰属の正本で指示語が外れている。2件を名指しに変える | 0 |
| `spec/inventory/adapter.md:40-44, spec/domains/identity.md:371/経緯の残存` | R1 | fix-editorial | `UserRepository` が消え、対照物を持たない純粋な経緯になった | 0 |
| `identity/__tests__/*.integration.test.ts/台帳↔テストの対応` | R1 | fix | 台帳から実装へ辿る手段が名前一致に頼っている。本 PR の主題そのもの | 0 |
| `spec/inventory/test.md:135/TCのPASS条件` | R1 | fix | `canonical === null` 側がどのテストも通っていない。1本足す | 0 |
| `CLAUDE.md「Reference runtime」/記述の矛盾` | R1 | wont-fix | 指摘は正しいが **CLAUDE.md は書き換えない**（Phase 7 の規約）。完了報告で提案に留める（要確認6） | 0 |

## 行内の部分不採用（Key を持たせて次ラウンドの再指摘を継承させる）

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `domain/identity/entity.ts:addCredential,removeCredential/未実装` | R1 | wont-fix | ADR-008 の既決。呼び出し元が #12 / #74 にあり、#12 の TC-unlinkSsoCredential-008 が追跡済み | 0 |
| `application/identity/getCurrentUser.ts/RPC統合` | R1 | wont-fix | ADR-015 が「出力 DTO と同じ形の応答に DTO へ載ってはいけない値を混ぜない」と決着済み | 0 |
| `application/di/serverCloudflare.ts:DB/撤去` | R1 | wont-fix | D1 アダプター全体の撤去は本 Issue 範囲外（progress.md 6）。pulumi / render-wrangler へ波及する | 0 |
| `application/identity/__tests__/TC-getCurrentUser-002,004/復元` | R1 | wont-fix | SSO 経路が本 Issue に無く再現不能。#12 へコメントで追跡 | 0 |

---

R1: 新規 41 / fix 23 / fix-editorial 17 / wont-fix 1 / defer 0 / 継承 0（方針フェーズ: 実施）
fix内訳: domain 6 / application 5 / adapter 4 / presentation 4 / spec 4
（別途、行内の部分不採用 4 件を上表に Key つきで記録）

## R2 の指摘

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `stores/credentialMappingStore.ts:478/OCC・単調更新` | R2 | fix | R1 の単調更新が規則 (ii)（減衰）を保存側に届かせない回帰。観測値 CAS へ差し替え（要確認1→(A)） | 0 |
| `docs/test.md:33,37/全数申告` | R2 | fix-editorial | 「fake は三つで全部」が偽。4つ目と `users.password_hash` の指し先を現在形へ | 0 |
| `spec/testcases/identity/getCurrentUser.md:13/TC-getCurrentUser-007` | R2 | fix-editorial | ADR-016 が実装を正と決着済み。乖離をテストのコメントで持つのは CLAUDE.md 違反 | 0 |
| `spec/inventory/adapter.md:69/ADP-identity-034` | R2 | fix-editorial | 台帳の断定が実装と逆。実装に合わせる | 0 |
| `domain/identity/entity.ts:assertHasLoginMethod/検証の形骸化` | R2 | fix | `size === 0` は要素数判定と同値でテストも `Set` 非依存 | 0 |
| `domain/identity/valueObject.ts:PlainPassword/JSDocの陳腐化` | R2 | fix-editorial | 本 PR で偽になった根拠を今も根拠として挙げている | 0 |
| `ports/credentialLocatorStore.ts:findByCredentialId/契約の欠落` | R2 | fix | bucket 選択を決める load-bearing な規則が spec だけにある | 0 |
| `ports/credentialMappingRepository.ts:CredentialAttemptRecorder/契約の欠落` | R2 | fix-editorial | 書き戻し規則の正本をポート JSDoc に置く | 0 |
| `ports/accountStore.ts:書き込み4メソッド/行欠損時の契約` | R2 | fix | 契約が無言で実装が非対称。`advanceSessionEpoch` も落とす側に（要確認3） | 0 |
| `domain/identity/entity.ts:reconstruct/getCurrentUserとの不整合` | R2 | fix-editorial | 両立の根拠が1文も無い | 0 |
| `userDataDurableObject.ts:initializeAccount/saga冪等性` | R2 | fix | digest に `locators` を含めて JSDoc の主張を真にする。`callerToken` は平文永続化になるため含めない（要確認2） | 0 |
| `application/identity/getCurrentUser.ts/エラー契約` | R2 | fix-editorial | エラー表を2行に割り JSDoc の射程も直す | 0 |
| `crypto/keyring.ts:123/暗号の正しさ` | R2 | fix | 2の冪の構築時検査が無い。ADR-006 の前提が未達 | 0 |
| `crypto/keyring.ts:168/エラー翻訳` | R2 | fix | 素の `Error` が `UNCLASSIFIED_ERROR` として出る。兄弟と揃える | 0 |
| `stores/credentialMappingStore.ts:347-425/テスト` | R2 | fix | ADR-003 が射程とした CAS 述語の効き方すら固定されていない | 0 |
| `CurrentUserPanel/index.tsx:loginMethodLabels/test-coverage` | R2 | fix | JSDoc の保証をコード自身しか支えていない | 0 |
| `CurrentUserPanel/index.tsx:loginMethodLabel/state-modeling` | R2 | fix | 空集合には文言があり空ラベルには無い非対称 | 0 |
| `crypto/locatorDerivation.ts:57/ADP-identity-030,032` | R2 | fix-editorial | 上の keyring 検査の台帳側 | 0 |
| `docs/backend_implementation_example.md:59/d1の記述` | R2 | fix-editorial | 記述が実物と不一致。撤去は範囲外なので限界を1文（要確認5） | 0 |
| `spec/domains/identity.md:417/濫用抑止 規則ii` | R2 | fix-editorial | 減衰の起点を実装（`nextAttemptAllowedAt`）へ寄せる（要確認4） | 0 |
| `spec/rotation/index.md:42/委譲表現` | R2 | fix-editorial | spec は現在形の断定のみ | 0 |
| `webcrypto/__tests__/pbkdf2PasswordHasher.test.ts:314/参照切れ` | R2 | fix-editorial | 削除済みファイルを名指し | 0 |
| `fakes/fakePasswordHasher.ts/JSDocの誤り` | R2 | fix-editorial | `docs/test.md` と同一の2欠陥がソース側にも残っていた（U9 が発見） | 0 |
| `adapters/d1/pendingBatch.ts/JSDocの時制` | R2 | fix-editorial | 呼び出し元0件の経路を現在形で生きているように書いている（U9 が発見） | 0 |

R2: 新規 24 / fix 10 / fix-editorial 14 / wont-fix 0 / defer 0 / 継承 0（方針フェーズ: 実施）
fix内訳: domain 3 / application 1 / adapter 4 / presentation 2 / spec 0
（spec 観点の指摘は全て fix-editorial。ただし spec 側は他観点の決定の写しを多数受けたため次ラウンドも起動する）

## R3 の指摘

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `docs/test.md:19/全数申告` | R3 | fix-editorial | 同じ PR が `d1/schema.ts` を「would」へ直しており docs 側だけが現在形で偽 | 0 |
| `ports/credentialLocatorStore.ts:advanceCredentialVersion/契約の完全性` | R3 | fix | R2 で `AccountStore` に入れた0行契約の解決が本ポートへ及んでいない | 0 |
| `domain/identity/valueObject.ts:Email/specとの乖離` | R3 | fix | canonical が HMAC 入力になった今、乖離は主キーの分裂を生む。未配備なら移行コスト0（要確認1→(a)） | 0 |
| `ports/accountStore.ts:AccountState.status/死んだ状態` | R3 | fix-editorial | R1 で fix-editorial とした限界1文が**未実施**だった | 0 |
| `domain/identity/errorCode.ts:LastCredentialRemoval/死んだエラーコード` | R3 | fix-editorial | 兄弟と同形の1文で揃う | 0 |
| `domain/identity/entity.ts:credentialKind/エラークラス体系` | R3 | fix-editorial | 新符号は spec の符号宣言を伴うため採らず1文で塞ぐ（要確認5→(a)） | 0 |
| `application/identity/tuning.ts:97/test-coverage` | R3 | fix | ADR-014 の成果を支えるものがコード自身しか無い | 0 |
| `application/identity/tuning.ts:122/correctness` | R3 | fix | `loginLockoutBaseMs` だけ検査が無く非正値で規則 i が黙って消える | 0 |
| `application/identity/registerWithPassword.ts:16/dead-code` | R3 | fix | 唯一の呼び出しが `cause` を渡さず、渡す経路も無い | 0 |
| `userDataDurableObject.ts:recordCredentialLocator/呼び出し元束縛` | R3 | fix-editorial | 照合実装は `AccountStore` の6メソッド目を要し AC-2 を破る。限界1文×2 + #74 で追跡（要確認2→(a)） | 0 |
| `stores/credentialMappingStore.ts/モジュールJSDoc` | R3 | fix-editorial | 全数申告が偽。射程を実装で確かめて限定した（読み戻すのは7経路中4つ） | 0 |
| `registerWithPassword.integration.test.ts/caller_token同値` | R3 | fix | 両側束縛の同値性を型も lint も守れない | 0 |
| `session.ts:55 + currentUser.ts:58/テスト` | R3 | fix | 非対称の両脚が同時に反転しても赤くならない | 0 |
| `currentUser.ts:58-60 + session.ts:54/セッション` | R3 | fix-editorial | domain W-003 と同一論点。presentation 側にも同義の1文 | 0 |
| `currentUser.ts:13-18/ドキュメント` | R3 | fix-editorial | 「a single port call」が本 PR で偽 | 0 |
| `currentUser.ts:99-102/cookie衛生` | R3 | fix | 無条件に失効 cookie を書けば3経路の非開示は保たれる（要確認3→(a)） | 0 |
| `spec/database/index.md:728/CAS述語の全数` | R3 | fix-editorial | 4列の「すべて」が6列の新正本と食い違う。正本を指す形へ | 0 |
| `docs/backend_implementation_example.md:385/d1に残るものの全数` | R3 | fix-editorial | R2 の片側取りこぼし | 0 |
| `spec/async/index.md:156, spec/inventory/adapter.md:168/委譲表現` | R3 | fix-editorial | R2 の `rotation/index.md:42` と同一表現の双子 | 0 |
| `spec/inventory/test.md:178/TC-loginWithPassword-016` | R3 | fix-editorial | 台帳の PASS 条件に対応する前提が定義側に無かった（L22 を in-place で拡張・行数不変） | 0 |

R3: 新規 20 / fix 8 / fix-editorial 12 / wont-fix 0 / defer 0 / 継承 0（方針フェーズ: 実施）
fix内訳: domain 2 / application 3 / adapter 1 / presentation 2 / spec 0→休止
（spec 観点は R2・R3 と連続で fix ゼロ。次ラウンドは起動しない）

## R4 の指摘

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `ports/credentialLocatorStore.ts:record + stores/credentialLocatorStore.ts/契約と実装の不整合` | R4 domain W-001 | fix | spec L600/L602 が既に「全行に同時に効く」「全世代が同値」を要求済み。実装と JSDoc が追いついていない実装漏れ | 0 |
| `domain/identity/valueObject.ts:Email/末尾ドメインドット` | R4 domain W-002 | fix | spec の8手順に末尾ドットの規定が無い＝**設計の穴**。canonical は HMAC 主キーで、割れると重複アカウント／締め出し。実装と spec を対で直す（ADR-024） | 0 |
| `stores/credentialMappingStore.ts:reserveCredential/テスト網羅` | R4 adapter W-001 | fix | 他5操作は両側固定済みで、収束側だけ空いている非対称 | 0 |
| `presentation/currentUser.ts:104-108 + authState.ts/セッション・パフォーマンス` | R4 presentation W-001 | fix-editorial | 指摘は事実だが折り返し後は公開画面へ出るので往復の実コストは小さい。cookie 破棄は残しコメントの効果主張を落とす（要確認1→(b)） | 0 |

R4: 新規 4 / fix 3 / fix-editorial 1 / wont-fix 0 / defer 0 / 継承 0（方針フェーズ: 実施）
fix内訳: domain 2 / application 0→休止 / adapter 1 / presentation 0→休止 / spec 休止中（R2・R3 と fix ゼロ）

## R5 の指摘

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `domain/identity/valueObject.ts:Email/IDNAラベル区切り` | R5 | fix | R4 で入れた末尾ドット畳みが `U+3002` / `U+FF61` を取りこぼし、canonical が自分自身の不動点にならない。畳みを punycode 変換の後へ移す（ADR-025） | 0 |

R5: 新規 1 / fix 1 / fix-editorial 0 / wont-fix 0 / defer 0 / 継承 0（方針フェーズ: 省略 — 新規1件・独立・fix 系のみで省略条件を満たす）
fix内訳: domain 1 / adapter 0→休止 / general 0→休止（application・presentation・spec の休止分を General Review 1体が引き受け、受け入れ基準 AC-1〜AC-13 の全達成を確認した）

## R6 の指摘

なし（Blocker 0 / Warning 0）。

R6: 新規 0 / fix 0 / fix-editorial 0 / wont-fix 0 / defer 0 / 継承 0（方針フェーズ: 省略 — 指摘ゼロ）
fix内訳: domain 0 / general 0（application・presentation・adapter・spec の休止分を General Review 1体が引き受け、受け入れ基準 AC-1〜AC-13 の全達成と品質ゲート4本の green を確認した）

**完了。** `fix` ゼロのラウンドを観測し、確認申告ゼロのコード・spec・docs ファイルも無い。Verdict: **APPROVED**。

# ADR — Issue #51: DOローカルOutbox + Alarm relay + Queue配送

## ADR-001: 同期 UoW を正本契約にし、D1 経路は Legacy 契約へ隔離して共存させる

### Context

コメント3（drift 記録）は「本 Issue がコールバックを同期化し、登録口を `enqueueEvent` へ改名する」と指定する。しかし現行コードの identity ユースケース（register/login/logout/getCurrentUser）と進行中の #2（タイムライン）は D1 + async UoW の上に載っており、D1 は同期コールバック契約（`transactionSync` 相当）を原理的に実装できない。選択肢は:

1. #51 で既存ユースケースごと DO へ再プラットフォームする — `account` / `credential_mappings` 等（#64 の台帳行）を丸ごと取り込むことになり、Issue 分割（#64 は #51 に依存して credential 基盤を実装する）と正面衝突する
2. UoW 契約を async のまま残し、DO 実装だけ足す — CLAUDE.md「no await inside a transaction を言語規則にする」が実装されず、正本契約が spec と乖離したままになる
3. **正本契約（`application/execution/unitOfWork.ts`）を spec どおり同期形 + `enqueueJob`/`enqueueEvent` に差し替え、現行 async 契約は `LegacyUnitOfWorkProvider` として明示的に隔離**。D1 実装と既存ユースケースだけが Legacy を import し、`collectEvents` は削除する

### Decision

3 を採る。正本契約と DO 実装が spec に一致し、レガシーは「名前で乖離が見える」形で残る。Legacy の削除は #64（identity の DO 化）のスコープであることを Issue コメントで追跡する（CLAUDE.md「ギャップは docs でなく Issue で追跡」）。

### Consequences

- 良い点: #2 / 既存ログインを壊さずに機構全体を land できる。spec との乖離が型名で機械的に検出できる（`Legacy*` の import 箇所 = 残作業の全数）
- トレードオフ: UoW 契約が一時的に2本並ぶ。Legacy 側は JSDoc に限界と削除予定（#64）を明記して閉じる

---

## ADR-002: 送信材料 RPC は「ガード + 応答契約 + 鍵導出」を #51 で確定し、材料解決は DO 内部 seam（ResetMailMaterialSource）に切る

### Context

送信材料 RPC の `send` 分岐は `password_reset_tokens`（生トークンの導出）と `credential_mappings.encrypted_canonical`（宛先の復号）を要するが、両テーブルとも #12 / #64 の台帳行であり #51 時点で存在しない。一方、#51 のチェックリストにはガード・応答契約を検証する TC（014 / 018 / 022 / 023 / 026 / 027 ほか）が含まれ、コメント1はガード3条件・2分岐・`providerIdempotencyKey` 導出の非交渉点を #51 に指示している。選択肢は:

1. #12 の表とユースケースまで #51 に取り込む — Issue 分割の破壊。#12 のチェックリスト 138 行と二重実装になる
2. RPC 全体を #12 へ先送りする — TC-outboxDelivery の RPC 系ケースが #51 で1件も書けず、「ガードに `status` を入れる」「published で `owner_token` を消す」といった全滅系の誤実装を検出する層が #12 まで存在しない
3. **RPC の入口（引数検証・ガード3条件・2分岐ユニオン・`providerIdempotencyKey` の決定的導出）を #51 で完全実装し、ガード通過後の材料解決だけを DO 内部の狭い seam（`ResetMailMaterialSource`: `tokenId → { to, resetToken } | null`）に切る**。#51 の本番実装は「材料なし = nothing-to-send」、テストは seam に材料源を注入して `send` 応答の契約（3項目・キーの決定性）まで検証。#12 が実テーブルで seam を実装して閉じる

### Decision

3 を採る。ガードと応答契約はコメント1が名指しする事故点（`status` 照合・`owner_token` NULL 化・分岐の列挙オラクル化）の防衛線であり、機構側の Issue で確定させる価値が最も高い。seam は DO 内部の関数1つに限定し、ポート化しない（配送機構をドメインへ出さない規約を守る）。

### Consequences

- 良い点: `send` の必要条件（ガード）と十分条件（材料の生存）が spec の言い回しどおりコード上でも分離される。#12 は seam の中身だけ書けばよく、ガードを再実装しない
- トレードオフ: TC-009 / 010 / 023 等の完成形（実テーブル基盤）は #12 まで閉じない。該当行は未チェック + Issue コメントで追跡（P-101）

---

## ADR-003: DO クラスと2表ランナーの配置 — adapters/cloudflare に共有ランナー + 2クラス、state Worker entry は apps/web の re-export

### Context

spec/database/index.md は実装先を `packages/core/src/adapters/cloudflare/` と指定し、「job table と Alarm の実装は2クラスで共有」「ランナーの実装は2表で共有」と要求する。配置の選択肢:

- DO クラスを apps/web に直接書く — Cloudflare 固有ロジックが app 側に散り、#64 以降の facade / repos 追加のたびに core の外を触ることになる
- クラスごと・表ごとに独立実装 — claim CAS / backoff / prune / 終端列の規約が4か所に複製され、「分離する規約は2つだけ」という spec の全数宣言をコードで表現できない

また `jobs` の終端モード（後始末の段）と `list-poisoned-jobs` / `requeue-poisoned-job` は spec に存在するが #51 のチェックリスト・TC に無い。

### Decision

- 共有ランナー（`rowRunner.ts`）を**テーブル記述子**（表名・状態値域・終端時に NULL にする列・prune 対象）でパラメタ化し、分離規約2つを記述子の差分として表現する。`jobs` / `outbox_events` × 2 DO クラスの4組が同一コードを通る
- DO クラス本体は `adapters/cloudflare/` に置き、`apps/web/app/worker/cloudflare/state.ts` は re-export だけの entry とする（entry point の規約: apps 側は配線のみ)
- ジョブランナーは handler registry + 「後始末の段セレクタ」の差し込み点を持つが、#51 の既定実装は「段なし」。終端モードの実装は saga を実装する Issue（#12 / #64 / 退会系）が担う

### Consequences

- 良い点: 「共通化する規約 / 分離する規約」の spec の構造がコードの構造と1対1になり、片方だけ直す事故が型で防げる。後続 Issue はハンドラ登録と seam 実装だけで乗れる
- トレードオフ: 記述子の抽象が1枚入る。過度な一般化を避けるため、記述子は2表の実在差分（列名は同一なので状態値域と NULL 化列のみ）に限定する

---

## ADR-004: MailSender は signature 定義 + dev アダプターまでを #51 が置き、本番 provider は #12

### Context

mail consumer（ADP-mail-consumer-001、#51 の行）は `send` 応答で `MailSender.sendPasswordResetMail(to, resetToken, providerIdempotencyKey)` を呼ぶ契約だが、`MailSender` の台帳行（DOM-identity-033 / ADP-identity-016）は #12 にある。consumer を型の通らない形やダミー分岐で置くことはできない。

### Decision

#51 は `MailSender` ポートを spec の signature どおり定義し、dev 用アダプター（provider を呼ばず、ログ許可リスト — provider ステータスと `providerIdempotencyKey` の有無まで — を守る）を配線する。secrets の帰属宣言（`.dev.vars.example`）はコメント1の指示どおり #51 が行う。本番 provider アダプター・URL 組み立て・本文レンダリング・台帳行のチェックは #12。

### Consequences

- 良い点: consumer の契約（RPC → send なら送信、どちらでも ack）が #51 で完結してテスト可能。非同期ポートの例外は `PasswordHasher` / `MailSender` の2つのまま
- 帰結: 第1引数は spec どおり `to: Email` である。branded type は structured clone を越えないので送信材料 RPC の応答は `string` で届き、consumer が `Email.create` で値オブジェクトを組み直す（`CLAUDE.md`「Input validation」の2つ目の検証点であって3つ目ではない）。組み直しが throw したら consumer の catch が受けて `retry()` — `max_retries` で打ち切られて DLQ へ落ちる、`spec/async/index.md` L168 が consumer の処理失敗に与えている処分そのものである
- トレードオフ: #51 の時点ではメールが実際には出ない（dev アダプター）。「send-mail が Outbox 経由で consumer へ委譲されている」という受け入れ条件は配線と契約のレベルで満たし、end-to-end は #12 完了時に成立することを Issue コメントに明記する

---

## ADR-005: operator 導線は DO の RPC としてのみ実装し、HTTP には露出しない

### Context

`list-quarantined-events` / `requeue-quarantined-event` は operator 専用 maintenance 経路だが、到達制御・監査ログ・運用手順の実体は #38 が定めるとされている。HTTP エンドポイントとして先に露出すると、到達制御が未定義のまま「`(event.id, owner_token)` の露出窓を operator 以外が操作できる」面を作る。

### Decision

#51 では DO の RPC エントリ（値エンベロープ + ゲート通過）としてだけ実装し、request Worker からの到達経路（管理 UI / CLI / 認可）は作らない。テストは `runInDurableObject` で直接呼ぶ。露出の設計は #38 へ引き継ぐ。

### Consequences

- 良い点: 機構（TC-015 / 016）は検証可能なまま、到達制御の未決を突かれる面を作らない
- トレードオフ: #38 が終わるまで運用者は wrangler / スクリプト等の帯域外手段でしか叩けない — それ自体を #38 への引き継ぎコメントに書く

---

## ADR-006: 運用値は単一の deliveryTuning モジュールに集約し、制約2本を構築時バリデーションで表現する

### Context

P-003: `Queue 最大 retry 期間 + DLQ 保持期間` に対する上限2本（トークン TTL / published 保持期間）は独立に決まる運用値で、片方だけ書くと両立しない2値を選べてしまい、破れは運用上ほぼ検出できない。値の実体は #38 が確定するが、#51 は「設定値バリデーションとして表現できるか検討」を引き継いでいる。Queue 側の retry / DLQ 保持は wrangler 設定であり、コードから直接は読めない。

### Decision

配送に関わる全チューニング（件数上限・lease・backoff・fail-closed の張り直し固定間隔・保持期間・Queue 最大 retry 期間・DLQ 保持期間・リセットトークン TTL）を1つの `deliveryTuning` 構築関数に集約し、構築時に制約2本を検証して違反なら throw する。**ただし構築関数を module scope で呼ばない** — module scope には値の宣言だけを置き、構築（＝バリデーションの実行）は DI factory / DO のコンストラクタ / queue ハンドラの中で行う。#40 は module scope の副作用が built Worker の boot を壊した事故であり、構築時 throw を top-level に置くのはそれと同型のリスクで、AC-19（boot 確認）と正面から衝突する。wrangler 側の値（retry / DLQ 保持）は同モジュールに**宣言として**持たせ、`wrangler.toml` の実値と一致させる責務をコメントで結ぶ（機械同期は #38 / CI 整備 Issue の材料）。トークン TTL は #12 が同じモジュールから読む。

### Consequences

- 良い点: 「2本で全数」がコードの1箇所に現れ、値の変更が必ずバリデーションを通る。TTL の二重定義（#12 との間）を構造的に防ぐ
- トレードオフ: wrangler の実値との一致は宣言ベース（人間の同期）に留まる。限界を JSDoc に1文で明記する

---

## ADR-007: providerIdempotencyKey は DO env の専用 secret を鍵にした HMAC(event.id) で導出する

### Context

spec の要件: `event.id` から決定的に導出・導出鍵は DO の中にあり consumer では導けない・どちらの表の列にもしない・「DO の中から出ない3つの鍵」の1つ。鍵の置き場の選択肢は (a) DO storage 内で自動生成、(b) state Worker の secret（env）から供給。(a) は bucket ごとに鍵が分かれ、PITR で鍵ごと巻き戻る・運用でローテーションできない。(b) は spec の「`.dev.vars.example` が Worker ごとの秘密の帰属を宣言する」構造に載る。

### Decision

(b)。state Worker の secret（例: `PROVIDER_IDEMPOTENCY_KEY`）を DO が env から読み、`HMAC-SHA256(key, event.id)` を base64url で切って `providerIdempotencyKey` とする。WebCrypto の HMAC は非同期だが、導出は送信材料 RPC の応答組み立て（トランザクション外・非同期文脈）で行うので `transactionSync` の制約に触れない。

### Consequences

- 良い点: 決定性（同じ `event.id` → 同じキー、TC-009）と「consumer に鍵を配らない」が同時に成立。秘密の帰属が `.dev.vars.example` に載り AC-16 と揃う
- トレードオフ: secret のローテーションで同一 `event.id` の再送が別キーになる窓が生じる — 稀事象であり、provider 冪等キーの目的（at-least-once の重複抑止）に対しては安全側（重複送信が最大1回増えるだけ）

---

## ADR-008: Outbox backlog の観測手段は #51 では実装せず、#38 の運用設計へ帰属させる

### Context

Issue 本文の実装項目6 は「**Outbox backlog**、quarantine、DLQ、再駆動を確認できる運用導線を実装する」と書いており、backlog 観測を #51 の対象として名指ししているように読める。一方 `spec/manual-tests/account.md` の TC-44 は確認ポイントで「backlog の観測手段は DO へ入る RPC なので migration ゲートの対象である」と書いており、**手段が DO の RPC として存在する前提**で切り分け手順を組んでいる。この2つを根拠に「読みのみの backlog 観測 RPC を #51 で足す」という選択肢が立つ。実地で確認した事実は次の3つ:

1. `spec/database/index.md`「operator 専用 maintenance 経路」は maintenance エントリを**全数**で列挙する（`purge-user-mappings` / 診断2本 / `rotate-encryption` の起動 / ローテーション4エントリ / `list-quarantined-events` / `requeue-quarantined-event` / `list-poisoned-jobs` / `requeue-poisoned-job`）。**backlog 観測エントリはそこに無く**、「読みしかしないエントリ」の列挙（`read-schema-version` / `list-bucket-user-ids` / `list-quarantined-events` / `read-rotation-checkpoint`）にも無い
2. `spec/manual-tests/account.md` の前提条件「配送機構の観測手段（TC-44〜46）」は6手段を挙げたうえで「**どれも実体は #38（運用ドキュメント）が定める**」「**手段が用意できない環境では該当手順を対象外とし、実行記録の備考に記録する**」と明記する。TC-44 は #51 が RPC を置かなくても「対象外」として実行できる（実行不能ではない）
3. `spec/database/index.md`「fail-closed」も「fail-closed で止まっている DO の存在は運用側がメトリクスで検知する（#38）」と帰属を書いている

選択肢は (a) 読みのみ・ゲート通過・張り直し無しの診断 RPC を #51 で足す、(b) 実装せず #38 へ引き継ぐ。

### Decision

(b)。TC-44 の「DO へ入る RPC なので migration ゲートの対象」は、**#38 が置く手段の性質の予告**（fail-closed の切り分け手順を書くために必要な性質の言明）であって #51 への実装指示ではない。maintenance 経路の全数宣言に無いエントリを #51 が足すと、**全数宣言そのものを壊す**（到達制御・監査ログの実体が未定義のまま、非終端行の件数という運用情報を返す口が1本増える）。ADR-005 が list/requeue の HTTP 露出を #38 へ送ったのと同じ線である。backlog 観測が #38 に帰属する事実と、TC-44/45/46 の6手段の仕分けはステップ16で記帳する。

### Consequences

- 良い点: maintenance 経路の全数宣言と #38 の帰属がどちらも壊れない。#51 は spec に無いエントリを1本も増やさない
- トレードオフ: #38 が終わるまで、TC-44 は「観測手段なし = 対象外」で実行される。Issue 本文の文言（実装項目6 の「backlog」）と実装範囲が食い違うので、受け入れ確認で揉めないよう記帳を必須にする（ステップ16 (f)）

---

## ADR-009: `_meta.self_locator` は facade の全 RPC が第0引数として運び、ゲートが初期化時だけ書く

**Status: Superseded by ADR-011（Round 2）。** Context の前提「Durable Object は自分の名前を内部から読めない」が**事実誤認**であり、決定を撤回する。判断の経緯を消さないためエントリは残す。以下の本文は撤回時点のままである。

### Context

Durable Object は自分の名前（`idFromName` に渡された文字列）を内部から読めないのに、`_meta.self_locator` は NOT NULL である。台帳（ADP-meta-001 / 002）は「書くのは初期化と migration ゲートだけ」と定め、`spec/database/index.md` は Identity Directory bucket を「**無条件で初期化**」（最初に届いた RPC がゲートで初期化する）と定めるので、**初期化を引き起こす呼び出しが locator を運んでいなければ書けない**。relay の Queue メッセージの routing key（AC-8）と TC-022 はこの列を読むので、後回しにすると relay の実装が詰まる。`spec/domains/identity.md` は「relay は自分の DO の routing key を自明に知っている」と書くが、それは `_meta.self_locator` が埋まっていることを前提にした言い方であって供給経路の指定ではない。選択肢:

1. **facade の全 RPC（operator / 診断エントリと UoW 実行エントリを含む全数）が第0引数として自 locator を受け、ゲートへ渡す。ゲートは未初期化のときだけ `_meta` へ書き、初期化済みなら照合する**
2. 初期化を引き起こしうる特定の RPC だけが locator を運ぶ — どの RPC が「最初の1本」になるかは実行時に決まるので、運ばない口が1つでもあれば `NOT NULL` 違反か空の locator になる。「全数」を宣言できない形は spec の他の全数宣言と噛み合わない
3. DO 側で locator を導出・生成する — 導出材料が DO 内部に無い。生成すると request Worker が引いた名前と食い違い、routing key が宛先を指さなくなる

### Decision

1 を採る。供給源は locator を知っている側 = request Worker の stub 選択アダプター（`doStubs.ts`）であり、`namespace.idFromName(locator)` を呼ぶ主体そのものなので追加の知識を要さない。**初期化済みの DO では照合だけを行い、不一致は `SystemError` にする**（誤った bucket 名を後から書き込ませない）。テスト経路も同じ口を使う。**診断 `read-schema-version` はゲートを通らないので、受け取った locator を書かない** — 「1行も書かずに未初期化を未初期化として返す」性質（`spec/database/index.md` の例外 (a)）を壊さないためである。

### Consequences

- 良い点: 「無条件で初期化」する Identity Directory でも `self_locator` が必ず埋まる。routing key の供給元が stub 選択の1箇所に閉じ、DO 側は導出も生成もしない（写像鍵が DO の中に無いという帰属と整合する）
- トレードオフ: facade の全 RPC の signature に第0引数が増える。**「全 RPC が運ぶ」を型で強制する**（facade の基底の呼び出し規約に locator を含める）ことでこの冗長さを検証可能な形に変え、運ばない口が足された時点で型で落とす

---

## ADR-010: state Worker は独立した wrangler config を持ち、vite では `auxiliaryWorkers` で同じ miniflare に載せる

### Context

2 Worker 化すると request Worker の DO namespace binding は `script_name` で state Worker を参照する。現行の `pnpm dev` / `pnpm preview` は `@cloudflare/vite-plugin` が `wrangler.toml` を自動発見して request Worker だけを miniflare 上で動かす構成なので、**state Worker を同じ miniflare に載せないと binding が解決できず boot 自体が落ちうる**。AC-19 は #40 の解消確認そのものなので、ここが未計画だと受け入れの最終ゲートで手戻りする。既存リポジトリの慣習（sibling Worker を `[env.*]` として同じ `wrangler.toml` に置き `wrangler dev --env <role>` で起こす）をそのまま延長できるかを、インストール済みの `@cloudflare/vite-plugin` 1.47.0 の型と実装で確認した:

- **デプロイ（`wrangler deploy --config`）と `pnpm start`（`wrangler dev -c`）が実ファイルを要求する**ので、どのみち独立した config ファイルが要る（**これが主たる根拠である**。Round 3 の訂正 — 当初ここに書いていた「`auxiliaryWorkers[]` の要素は `configPath` を必須に取る」は**不正確**だった。1.47.0 の `dist/index.d.mts` は `AuxiliaryWorkerConfig = AuxiliaryWorkerFileConfig | AuxiliaryWorkerInlineConfig` の直和で、**後者は `configPath` が optional で inline の `config` customizer を取る**ことを実地で確認し直した。結論は変わらないが、根拠を誤ったまま残すと後続が「inline で足りるのでは」と再検討して時間を使う）
- 環境選択は `CLOUDFLARE_ENV` 1本で entry / auxiliary の全 Worker に一律に掛かる（`resolveWorkerConfig({ ..., env: cloudflareEnv })`）ので、entry は top-level・auxiliary だけ `[env.state]`、という割り当てができない
- entry と同じ config ファイルを指すと、両者の Vite environment 名が同じ `topLevelName` から導かれて `Duplicate Vite environment name` で落ちる
- プラグインは `durable_objects.bindings[].script_name` を **worker 名**で突き合わせて cross-worker binding を張る（`workerNameToDurableObjectExportsMap` の構築）

### Decision

state Worker は独立した wrangler config ファイル（ローカル `apps/web/wrangler.state.toml`、ステージごとに `wrangler.state.{staging,production}.toml.tpl` をレンダリング）に持ち、`vite.config.cloudflare.ts` の `cloudflare({ auxiliaryWorkers: [{ configPath: "./wrangler.state.toml" }] })` で同じ miniflare に載せる。request 側の `script_name` は state config の `name` と一致させる。`render-wrangler.ts` は1ステージあたり2ファイルをレンダリングする。**初回デプロイは state → request の順**（`script_name` の参照先が先に存在する必要がある）を deploy スクリプトのコメントと `.tpl` の「Before first deploy」手順に残す。

### Consequences

- 良い点: `pnpm dev` / `pnpm preview` が2 Worker 構成のまま動き、AC-19 が実際に #40 の解消を測れる。`[env.*]` を使わないので「wrangler が `[vars]` / `d1_databases` を named environment へ継承しない」ことに由来する重複宣言も1つ減る
- トレードオフ: wrangler config ファイルが1ステージあたり2枚になり、レンダリングと `.gitignore` の対象が増える。共通値（`compatibility_date` / Queue 名）が2ファイルに割れるので、レンダリング側で同じ Pulumi 出力から供給して食い違いを防ぐ

### 追記（Round 2）: 周辺配線3点

方式そのものは実物で確認できた（型・`script_name` の解決・Queue の producer/consumer の dev 配線）。残っていた抜けを3点閉じる。

- **`pnpm start` も2 Worker 化する。** `start:cf` は現状 `wrangler dev`（単一 config）で、request 側の DO binding が `script_name` で state Worker を指すため binding が解決できない。**`wrangler dev` は `-c` の複数指定を受ける**（wrangler 4.114.0 の `cli.js` に `if (Array.isArray(args.config)) { const numWorkers = args.config.length; … MultiworkerRuntimeController(d, numWorkers) … }` の分岐があることを実地確認した）ので、**`wrangler dev -c wrangler.toml -c wrangler.state.toml` へ更新する**。**CLAUDE.md「`pnpm dev` / `pnpm build` / `pnpm start` は `:cf` の別名」を真のまま保てるので、非対応にする理由が無い。** **Round 3 で退避路を落とした** — multi-config 分岐の実在は上のとおり実地確認済みなので、ステップ15 の起動確認は達成の検証であって可否の調査ではない。**起動しなければ AC-15 は未達**であり、「非対応と決め直す」退避は採らない（残すと受け入れ時に「未達」と「想定内の退避」を計画から判別できない）。**CLAUDE.md 自体は本 Issue では書き換えない。**
- **state Worker 用の型生成を分ける。** `wrangler types` は現状 `wrangler.toml`（request Worker）だけを見て `worker-configuration.d.ts` を生成し、`postinstall` / `predev:cf` / `cf:types` の3本から走る。**DO の env（`EVENTS_QUEUE` producer / `PROVIDER_IDEMPOTENCY_KEY` secret）は state config 側にしか無い**ので、request 側の再生成だけでは DO 実装が型のない env を触る。同じファイルへ2本目を生成すると `Cloudflare.Env` がグローバルに衝突するため、**出力先と interface 名を request 側と分け**、上の3スクリプトを2本走る形へ更新する。手書きにする判断を採るなら、request 側との二重管理が限界として残る（型が config から導かれなくなるので、binding を足したときに静かにズレる）。
- **boot 確認は DO への RPC を1往復させる。** プラグインの cross-worker 配線は `workerNameToDurableObjectExportsMap.get(value.script_name)?.add(...)` で、**`script_name` がどの worker 名とも一致しないときは `?.` で黙って何もしない** — config 読み込み時にはエラーにならず、DO stub を実際に呼ぶまで露見しない。トップページはユースケースを通らないので、**本 ADR が最も壊れやすい点を AC-19 の判定がすり抜ける**。**往復させる手段は ADR-018 が持つ**（当初ここに書いた「`apps/web/scripts/` の Node スクリプトから叩く」は実装不能だったので Round 3 で差し替えた）。名前の一致は `render-wrangler.ts` が同じ Pulumi 出力から両ファイルへ供給することと、ステップ13 の静的な突き合わせでも二重に守る。

---

## ADR-011: `_meta.self_locator` は `ctx.id.name` を一次供給源にし、DO 内で導出する（ADR-009 を置き換える）

### Context

**ADR-009 は「Durable Object は自分の名前を内部から読めない」という前提の上に、facade の全 RPC が第0引数として自 locator を運ぶという侵襲的な契約変更を載せていた。この前提は事実に反する。** Round 2 のレビューが miniflare 4.20260722.0 上で実測し、反映側でも独立に再現した:

- `idFromName("dir:g1:b7")` で得た stub の DO 内では **`ctx.id.name === "dir:g1:b7"`** であり、**コンストラクタの中でも読める**
- `newUniqueId()` 経由では `ctx.id.name` は `undefined`
- **`idFromString(...)` 経由も、その id 文字列を作ったのとは別のプロセス／インスタンスからは `undefined`**（同一プロセス内では miniflare が名前の対応を保持しているので読めてしまうが、これはローカル開発の実装詳細であり本番の保証ではない）
- 型定義側も `interface DurableObjectId { … readonly name?: string }`（`@cloudflare/workers-types` 4.20260702.1 の `index.d.ts` L598-603）

計画の `doStubs.ts` は routing key → `namespace.idFromName(locator)` を唯一の stub 取得経路にしているので、**本番経路では `ctx.id.name` が常に埋まる**。`spec/database/index.md` L849 周辺が「書くのは初期化時の自 locator 書き込みと migration ゲートの `schema_version` 更新だけであり、どちらもゲート／constructor」と constructor を書き手として明示しているのも、`ctx.id.name` が読める前提と整合する。

さらに、caller 供給には**新しい恒久故障モードが増える**: 未初期化 DO への最初の1本が誤った locator を運ぶと `_meta.self_locator` に誤値が焼き付き、以後の正しい locator は照合不一致で `SystemError` になる（ADR-009 の Decision そのもの）。**その DO は全 RPC が恒久 fail-closed になり、`_meta` は書き込み口を持たないので直す手段が無い。** これは routing key（= 配送の宛先）を外部入力由来にしたことの帰結であり、CLAUDE.md「Validate at the boundaries / trust the static type in between」の趣旨からも遠い。

**ADR-009 が選択肢3（DO 側で導出）を「導出材料が DO 内部に無い」として却下していたのは、この事実誤認そのものである。** 却下理由が消えたので選択肢を再評価する。

### Decision

**`ctx.id.name` を一次供給源にし、DO 内で導出する。facade の全 RPC が第0引数として locator を運ぶという契約変更は撤回する。**

- **DO クラスの共通基底が起動時に `ctx.id.name` を読む。`undefined` なら `SystemError`（不正な起動経路）**とする（**判定点は ADR-017 で RPC エントリ / `alarm()` の先頭に移した** — コンストラクタで throw すると値エンベロープ経路から外れるため。読む位置がコンストラクタでよいことは変わらない）
- **`doStubs.ts` は `idFromName` 以外で stub を作らない**（`idFromString` / `newUniqueId` を使わない）
- ゲートは従来どおり**未初期化のときだけ `_meta.self_locator` へ書き、初期化済みなら照合する**（不一致は `SystemError`）
- 診断 `read-schema-version` はゲートを通らないので `_meta` を書かない（「1行も書かずに未初期化を未初期化として返す」性質を壊さない）

残る限界は「`idFromString` / `newUniqueId` 経由では `name` が `undefined`」の1点だけで、**上の2つの規約がどちらも1箇所に閉じているので型とテストにできる。**

### Consequences

- 良い点: **facade の全 RPC の signature に第0引数が増えない。** ADR-009 がトレードオフに挙げた「全 RPC が運ぶことを型で強制する」仕組みごと不要になる
- 良い点: **ADR-009 が持ち込んでいた「誤 locator の焼き付きによる恒久 fail-closed」という故障モードが消える。** locator の導出元がプラットフォームの1つだけになり、外部入力由来の値が `_meta` に入る経路が存在しない
- 良い点: routing key が「stub を引いた名前そのもの」であることがプラットフォーム側で保証されるので、request Worker と DO が別々に同じ文字列を持つ二重管理が無くなる
- トレードオフ: `ctx.id.name` に依存するぶん、`idFromString` / `newUniqueId` で stub を作る経路を将来足すと DO が `SystemError` で止まる。**これは静かな誤配送より倒す向きとして正しい**が、`doStubs.ts` の JSDoc に「`idFromName` が唯一の取得経路である」と1文で固定して閉じる
- トレードオフ: miniflare は同一プロセス内で `idFromString` 由来の id にも名前を返すので、**ローカルのテストだけでは `undefined` 分岐を踏めない。** `undefined` 分岐は unit テストで直接 `SystemError` を確認する

---

## ADR-012: Outbox relay の publish は行ごとの `send()` で行い、`sendBatch` を使わない

### Context

relay の相2（Queue publish）の粒度が未決定だった。`sendBatch` は **all-or-nothing** であり、1件でも上限に触れるメッセージがあるとバッチ全体が失敗する。実測した Queues の上限は **1メッセージ 128,000 B / 1バッチ 100 件 / 1バッチ 288,000 B**（miniflare の `broker.worker.js` の `MAX_MESSAGE_SIZE_BYTES` / `MAX_MESSAGE_BATCH_COUNT` / `MAX_MESSAGE_BATCH_SIZE`）。一方 `outbox_events.payload` は 100 KB/文・2 MB/行の内側であればよいので、**大きな payload の行が1本混ざるだけで同じ起床で claim した全行が失敗 → 全行 `attempt`+1 → いずれ全行 `quarantined`** になりうる。

これは `spec/testcases/async/outboxDelivery.md` L19（TC-011「**backoff は行ごとであり、1件の失敗が同じ起床の他の行の配送を止めない**」）と L21（TC-013「**同じ起床の他の行の配送は止まらない**」）と両立しない。旧 D1 実装（`apps/web/app/worker/cloudflare/handlers.ts` の `runRelayTick`）が「all-or-nothing の結果を全イベントの失敗へ写す」形なので、そのまま引き写すと同じ穴が入る。選択肢:

1. **行ごとの `send()`**
2. `sendBatch` を「件数 ≤ 100 かつ合計 ≤ 288,000 B」でサブバッチに割り、サブバッチ失敗時にそのサブバッチの行だけを失敗させる

### Decision

**1 を採る。** 2 はサブバッチ化しても「**サブバッチ内の他行を巻き込む**」形が残るので、TC-011 / TC-013 が要求する行単位の失敗隔離を**構造的には**満たさない（隔離の粒度がサブバッチであって行ではない）。relay の件数上限は元々 bounded なので、N 往復のコストは許容する。

あわせて:

- **3つの実測上限を `deliveryTuning` の宣言値として持つ**（ADR-006 が wrangler 値を宣言として持たせるのと同じ形）。直接効くのは 128,000 B だけだが、3つ揃えて持つことで将来 `sendBatch` へ寄せる変更が上限を見落とせない形にする
- **メッセージ上限に対する専用の終端分岐は置かない**（Round 3 の改訂。当初は「単体で 128,000 B を超える行は publish を試みず即 `quarantined` にする」と決めていたが、次の2点で落とした）
  - **正規経路から到達不能である。** 判定対象になるのは行の `payload` の長さではなく**組み立て済み Queue メッセージの直列化サイズ**だが、`outbox_events.payload` は `spec/database/index.md` L546 が **100 KB/文・2 MB/行の内側**を要求しており、唯一の書き込み口が `enqueueEvent` である以上、5項目（`eventId` / `type` / `payload` / `routingKey` / `ownerToken`）を組み立てても 128,000 B に触れる行は生まれない（102,400 B + 他4項目 + 直列化のオーバーヘッド < 128,000 B）
  - **spec の状態機械に無い終端遷移を足すことになる。** spec の `quarantined` への遷移は「上限超過（backoff の上限回数を超えた）」1本で定義されており（同 L534 / TC-013）、`attempt` を1つも進めずに終端させる分岐は宣言されていない。**仮に上限に触れる行が生まれても、`send()` の決定的な失敗が行単位 backoff → 上限超過 → `quarantined` という宣言済みの遷移で受ける**ので、防衛線を別に置かなくても最終状態は同じである（省けるのは往復だけで、その往復は到達不能な経路のものである）
  - 代わりに **「上限に触れない根拠」の1文を relay の JSDoc に残す** — 到達したこと自体が `enqueueEvent` の 100 KB 制約の破れを意味する、という読みを添える

### Consequences

- 良い点: 失敗の隔離粒度が **spec の期待値と同じ「行」** になり、TC-011 / TC-013 が実装の性質として満たされる（テストで偶然通るのではない）
- 良い点: プラットフォームの上限がコードの1箇所（`deliveryTuning`）に現れ、relay の件数上限との関係が読める
- 良い点: **実装が spec の状態機械に無い終端遷移を独自に持たない。** `quarantined` へ入る経路は spec が宣言する1本（上限超過）のままである
- トレードオフ: 上限件数ぶんの往復が1回の起床で発生する。件数上限は運用値（#38）なので、往復コストが問題になったときの調整点は既に存在する
- トレードオフ: 万一 `enqueueEvent` の 100 KB 制約が破れて上限超の行が生まれた場合、その行は backoff の上限回数ぶん無駄な `send()` を繰り返してから `quarantined` になる。**到達不能な経路のコストなので受ける**（防衛線を置くと、spec に無い遷移を1本増やす対価と釣り合わない）

---

## ADR-013: `payload_digest` は同期に導ける「正規化 JSON 文字列そのもの」とし、ハッシュを掛けない

### Context

`enqueueJob` は `transactionSync` の中で `payload_digest` を書き、実行可能集合の行では照合まで行う。ところが **UoW コールバックは完全同期**（CLAUDE.md「Unit of Work」— `run<T>(fn: (ctx) => T extends Promise<unknown> ? never : T): T` が async コールバックを型で拒否する）で、**WebCrypto の `crypto.subtle.digest` は非同期**なので同期文脈からは呼べない。`crypto.getRandomValues`（`owner_token`）と `crypto.randomUUID`（`EventId`）は同期なので通り、**digest だけが通らない**。

導出方式を決めずに「照合する」とだけ書くと、実装時に (a) digest のために UoW を非同期化する（**正本契約の破壊**）か (b) 呼び出し側で事前計算して `enqueueJob` の入力（`{ operationKey, kind, payload, nextRunAt }`）を変える、の分岐が発生する。

要件そのものは狭い。`spec/database/index.md` L444 が求めるのは「**射程は実行可能集合（`status IN ('pending','running')`）の行だけで、その範囲で同じ `operation_key` に違う payload が来たら `ConflictError`**」であり、**暗号学的強度は要らない**（衝突を作る攻撃者を想定する場所ではなく、`payload` は PII と再利用可能な秘密を含まない）。選択肢は (1) 正規化 JSON 文字列そのもの、(2) 同期実装の非暗号学的ハッシュ、(3) 同期 SHA-256 を `lib/` に置く。

### Decision

**(1) 正規化 JSON 文字列そのものを列に入れ、ハッシュを掛けない。** UoW の同期契約は曲げない。

- **正規化の規則**: オブジェクトのキーを Unicode コードポイント昇順で**再帰的に**並べ替えた `JSON.stringify`。配列の順序は保持し、値が `undefined` のキーは落とす
- **照合対象が「`next_run_at` を除いた payload」であること**は、`enqueueJob` の入力が `payload` と `nextRunAt` に分かれているので構造的に満たされる（`payload` だけを正規化する）
- **衝突時の帰結は存在しない**。正規形そのものなので、非暗号学的ハッシュが持つ「差の見逃し = `ConflictError` が出ない」が原理的に起きない
- **同じ正規化規則を `operations.payload_digest` にも適用する**（Round 3 の追記）。`operations` にも `payload_digest`（NOT NULL）があり、書き手は `recordOperation` で**同じ `transactionSync` の中**なので、方式を書いておかないと実装時に `operations` 側だけ `crypto.subtle.digest` を使おうとして同じ壁に当たる。**ただし射程が違う** — `jobs` は実行可能集合（`status IN ('pending','running')`）の行だけを照合するが、`operations` の列定義（`spec/database/index.md` L603）には状態の限定が無く、「同じ `operation_id` に違う payload が来たら `ConflictError`」が**行の生存期間ずっと**掛かる
- **この2文（衝突が無いこと / 代わりに storage を払うこと）を JSDoc に残す**

(3) を採らないのは、同期 SHA-256 を `lib/` に自前で置くコストが、得られる性質（衝突耐性）に対して見合わないからである — その性質は上のとおり要件に入っていない。

### Consequences

- 良い点: **UoW の完全同期契約に1文字も触らずに閉じる。** `enqueueJob` の入力も変わらない
- 良い点: 衝突が構造的に無いので、「`ConflictError` が出るはずの再投入が静かに通る」という**テストで捕まえにくい破れ**が発生しない。CLAUDE.md「Make illegal states unrepresentable at the type level before falling back to runtime checks」の向き
- トレードオフ: **限界は storage** — 列が payload の正規形を持つぶん `jobs` 行が payload 1つぶん重くなり、10 GB に算入される。`payload` は「対象 locator など」の小さな値に限られる（`spec/async/index.md` の全数表の payload 欄）ので実害は小さく、**PII と再利用可能な秘密を含まないので新しい露出面は増えない**
- トレードオフ: **statement サイズへの効きが2表で非対称である。** `jobs` は同じ INSERT の中で `payload` と `payload_digest` を bind するので **1文が payload 1つぶん倍加し、payload が育ったときに先に破れるのは 2 MB/行 ではなく 100 KB/文 のほう**になる。`operations` は `payload` 列を持たず digest だけを bind するので倍加しない代わりに、**正規形が行の生存期間ずっと storage に残る**（`jobs` の `done` 行は prune されるが `operations` 行は saga のライフサイクルで残る）。**この非対称を JSDoc の限界に含める**
- トレードオフ: 「digest」という列名に対して中身がハッシュでないので、名前と実体がズレる。JSDoc の1文でそのズレを明示して閉じる（列名は spec が持つので変えない）

---

## ADR-014: `event.type` の文字列定数はドメイン層に置き、Queue メッセージ型はアダプター層に置く

### Context

Round 1 の反映で「`identity.passwordResetRequested` の `type` 文字列の単一定義点を #51 が置き、#12 の draft ファクトリがそれを import する」と決めたが、**置き場を `packages/core/src/application/delivery/types.ts` にしてしまった。** これは依存方向と spec に反する:

- `spec/domains/identity.md` L727-745 の `passwordResetRequestedDraft` は**ドメイン層の成果物**であり、同 L743 が「**`type` の文字列・`aggregateId` の選び方・payload の形を決める唯一の場所である**」と draft ファクトリ側に単一定義点を置いている
- 定数が application にあると、#12 がファクトリを実装した時点で **domain → application の import** が生まれ、CLAUDE.md「Dependencies point inward: presentation → application → domain」に正面から違反する
- **#51 自身は型を持たないので気づかず、違反が発現するのは #12** という形も悪い

あわせて `application/delivery/types.ts` に Queue メッセージ型（`{ eventId; type; payload; routingKey; ownerToken }`）を置くことの是非も見直す。`routingKey` / `ownerToken` はどちらも**配送機構の項目**（`spec/async/index.md` は routing key を「relay が publish 時に押す項目であってドメインの payload ではない」と明示する）で、Cloudflare Queue の配送形そのものである。

### Decision

- **`event.type` の定数と payload 型・`MailKind` はドメイン層に置く** — `packages/core/src/domain/identity/passwordResetRequested.ts`（新設）。**#12 は同じファイルへ draft ファクトリ本体を足す**
- **consumer のルーティング定数と relay 側は、adapters / application からその domain 定数を import する**（内向きなので合法）
- **Queue メッセージ型は `adapters/cloudflare/` に置く**（`queueMessage.ts`）。application に置くと「フレームワーク非依存の application にプラットフォーム固有の配送形がある」という説明が要るので、置かないことでその説明ごと消す
- ステップ16 (b) の #12 引き継ぎ文言も「#51 が **domain に** 置いた定数へ #12 がファクトリを足す」に直す

### Consequences

- 良い点: **#12 が依存方向違反を踏む経路が消える。** 単一定義点が spec の言う場所（draft ファクトリと同じファイル）に立つので、spec とコードの構造が1対1になる
- 良い点: 層の帰属に説明が要らなくなる — ドメインの語彙はドメインに、Cloudflare の配送形はアダプターに、という既定の読みだけで置き場が決まる
- トレードオフ: #51 の時点では `passwordResetRequested.ts` が定数と型しか持たない「ファクトリの無いファクトリのファイル」になる。JSDoc に「ファクトリ本体は #12 がここへ足す」と引き継ぎを書いて閉じる（`spec/domains/identity.md` L727-745 を参照する）

---

## ADR-015: 副作用登録の有無は `run` の戻り値で運ばず、プロバイダの内部状態を `run` の外から取る

### Context

AC-5 は「実行可能な行を増やした主体は直後に必ず張り直す」を要求し、そのために「`run` が副作用登録の有無を返す」と書いていた。**これは CLAUDE.md の正本契約と字面で衝突する。**

```
run<T>(fn: (ctx: UnitOfWorkContext) => T extends Promise<unknown> ? never : T): T
```

戻り型はコールバックの戻り型 `T` そのものであり、そこにフラグを載せると「async コールバックを型で拒否する」という AC-2 の正本契約が壊れる。steps.md 側は「`run` が返す**内部インターフェース**」と書いていて矛盾しないが、**plan.md の AC だけを読んで実装すると戻り型を変える。**

あわせて、コンテキストは DO クラスごとに2種類（`UserDataUnitOfWorkContext` / `IdentityDirectoryUnitOfWorkContext`）あるのに、`UnitOfWorkProvider` の signature が単一の `UnitOfWorkContext` を取る形のままだった。選択肢は (1) `run` の戻り値をタプルにする、(2) プロバイダが内部にフラグを持ち `run` の外から問い合わせる、(3) 張り直しをコンテキスト側の口にする（`run` の中で `setAlarm` を呼ぶことになるので不可 — `setAlarm` は非同期で `transactionSync` の中から呼べない）。

### Decision

**(2) を採る。`run` の signature は CLAUDE.md の正本契約から1文字も動かさない。**

- `UnitOfWorkProvider<TCtx>` を**コンテキスト型でジェネリック**にする
- プロバイダが内部にフラグを持ち、**`run` が入口でクリア → `enqueueJob` / `enqueueEvent` が立てる → `transactionSync` が throw（＝ロールバック）した場合もクリアして再送出**する
- 呼び出し側は `run` が**正常復帰したあと**に `takeRearmRequest()` で読んで消費する。読む主体は ADR-016 のシーム1箇所だけである

### Consequences

- 良い点: **CLAUDE.md の正本契約が字面のまま保たれる。** AC-2（async コールバックを型で拒否する）と AC-5 が同じ signature の上で両立する
- 良い点: コンテキスト型のジェネリック化で、DO クラス別の roster（`spec/database/index.md` が正本）が型に現れる
- トレードオフ: プロバイダがミュータブルな内部状態を1つ持つ。**アダプタークラスが単一の外部リソースを包み可変状態を内部に閉じる形**（CLAUDE.md「Principles」）の範囲内であり、読み手が1箇所（ADR-016 のシーム）に限られるので露出面は増えない
- トレードオフ: 「読むのは `run` の外だけ」はプロバイダの JSDoc が持つ規約であって型では強制されない。**限界としてその1文を JSDoc に書く**

---

## ADR-016: DO 共通基底に「UoW を走らせて、副作用登録があれば直後に張り直す」シームを本番コードとして置く

### Context

AC-5 の TC-028 は3経路を測る。(c) の migration ゲート経路は #51 に実装があるが、**(a) `enqueueEvent` / (b) `enqueueJob` を駆動する「本番側の口」が #51 に1つも無い** — #51 の facade が持つ RPC は `read-schema-version` / `list-quarantined-events` / `requeue-quarantined-event` / 送信材料 RPC の4本だけで、UoW コールバックを走らせる「本体」を持つのはユースケース（#12 / #64）だからである。`requeue-quarantined-event` は行を増やす経路だが、これは TC-016 が測る別経路であって TC-028(a)(b) の代替にならない。

この状態でテストを書くと「テストから直接 UoW プロバイダを呼び、テスト側で `rearm` する」形になりやすく、**それでは規約（行を増やした主体が張る）を1つも検証していない**（テストが自分で張っているだけ）。気づいた時点で facade 設計へ戻る手戻りになる。選択肢は (1) テスト専用の RPC エントリを足す、(2) 共通基底に本番コードとしてシームを置く、(3) TC-028(a)(b) を #12 / #64 へ送る。

### Decision

**(2) を採る。** DO 共通基底に `runUnitOfWork(fn)` を1本置く — `provider.run(fn)` を呼び、戻ったあとに `provider.takeRearmRequest()`（ADR-015）を読んで真なら `await rearm(storage)` する、**張り直しの唯一の口**である。**RPC 面には出さない。**

- (1) を採らないのは、**テスト専用エントリを RPC 面に足さない原則**（AC-23 / ステップ4 の初期化分岐で同じ判断をしている）と衝突するからである
- (3) を採らないのは、`enqueueJob` / `enqueueEvent` と `rearm()` の機構が #51 の所有物であり、**その規約の検証を機構を持たない Issue へ送ると誰も測らないまま land する**からである
- #51 では**このシームの本番呼び出し元が0件**になる。TC-028(a)(b) は `runInDurableObject` からこのシームを呼ぶことで、**本番コードの張り直しを**測る
- **#12 / #64 のユースケース RPC はこのシームを通す**（自前で `run` を呼んで rearm を書かない）ことをステップ16 (l) で引き継ぐ

### Consequences

- 良い点: TC-028(a)(b) が「テストが自分で張っている」ではなく本番コードの張り直しを測る。AC-5 が宣言する3経路すべてが #51 の中で意味を持つ
- 良い点: 張り直しの口が1箇所に閉じるので、後続スライスが別経路を作れば**シームを通っていないことがレビューで見える**
- トレードオフ: #51 の時点で呼び出し元0件の本番コードが1本残る。**シームを置かないと後続が経路を割る**ことが引き継ぎの理由なので、その理由を JSDoc に1文で書いて閉じる
- トレードオフ: 「必ずシームを通す」は型では強制されない（`provider` を直接触ることは技術的に可能）。限界として JSDoc とステップ16 (l) の引き継ぎで守る

### 追補（Round 4）: シームは migration ゲートも負う

**`runUnitOfWork` の先頭で `enterRpc()`（locator 解決 → `runMigrationGate` → tuning 構築 → ゲートがジョブ行を撒いたときだけ張り直し）を呼ぶ。** シームは DO への唯一の書き込みの口なので、fail-closed の要件「書き込みを1行も通さない」がシーム自身で閉じていなければ、後続スライスが `envelope(() => this.runUnitOfWork(...))` と書いた瞬間に `schema_version` が先行した DO へ書き込みが通る。ADR-017 の「判定は RPC エントリと `alarm()` の先頭に置く」とは矛盾しない — シームはエントリ本体の内側なので、throw はそのまま値エンベロープに載る。

- RPC エントリ側の `enterRpc()` は**残す**。`list-quarantined-events` のように UoW を走らせない読み取り専用エントリもゲートを要するので、シームへ一本化はできない
- 二重実行の追加コストは `sqlite_master` と `_meta` の読み2本で、`allowInitialize: false` の DO は1行も書かない。この冪等性は `durableObject.integration.test.ts` の「the schema gate on the unit-of-work seam」3本が固定する
- 上の「型では強制されない」限界の射程は狭まる — シームを通れば fail-closed は効くので、残る限界は「`provider` を直接触ってシームを迂回すること」だけになる

---

## ADR-017: locator の判定とチューニング構築の throw は、コンストラクタではなく RPC エントリ / `alarm()` の先頭に置く

### Context

ADR-011 は「共通基底が起動時に `ctx.id.name` を読み、`undefined` なら `SystemError`」と決め、AC-17 は「`deliveryTuning` の構築（＝バリデーション throw）を module scope で走らせない」ために構築点を DO のコンストラクタに置いていた。**どちらもコンストラクタで throw する形である。**

ところが CLAUDE.md は「Errors cross the request Worker ↔ Durable Object boundary as a value envelope」と定めており、**コンストラクタでの throw は値エンベロープに入らない** — DO の起動そのものが失敗し、呼び出し側にはプラットフォーム失敗として出る。最終的には `doStubs.ts` がプラットフォーム失敗を翻訳するので `SerializedError` にはなるが、**エンベロープ経路とは別の経路**なので、テストの期待値も規約の説明も分岐する。

### Decision

**コンストラクタは値の保持と構築関数の保持までに留め、判定（throw）は RPC エントリと `alarm()` の先頭に置く。**

- `ctx.id.name` はコンストラクタで読んで保持し、**`undefined` の判定は RPC エントリ / `alarm()` の先頭**で行う
- `deliveryTuning` は**最初の RPC エントリ / `alarm()` の先頭で1度だけ構築してキャッシュする**（module scope では呼ばないという AC-17 の制約はそのまま守られ、#40 と同型の boot 破壊も起きない）
- **`alarm()` の先頭で失敗した場合は throw せず、fail-closed と同じ扱い**（固定間隔で張り直して戻り、relay / jobs パスに到達しない）にする。`alarm()` から throw しない規約を守りつつ、**新しい終端モードを増やさない**

### Consequences

- 良い点: 起動経路の誤りとチューニングの違反が**どちらも値エンベロープに載る**ので、テストの期待値が1種類で済む
- 良い点: `alarm()` 側の扱いが既存の fail-closed と同形になり、`alarm()` の中の分岐が増えない
- トレードオフ: 判定が「起動時1回」ではなく「エントリごと（構築はキャッシュ済み）」になる。`ctx.id.name` の読みは同期のプロパティ参照なのでコストは無視できる
- トレードオフ: コンストラクタが「不正な状態のまま構築される」窓を持つ。**その状態で到達できる口は RPC エントリと `alarm()` の2つで全数**であり、どちらも先頭で判定するので、窓の中で何かが起きる経路は無い

---

## ADR-018: AC-19 の boot 確認は request Worker の内側に置いた診断経路で行う

### Context

AC-19 の判定 (2)「DO への RPC が1往復する」の手段として、Round 2 では「`apps/web/scripts/` に smoke スクリプトを1本置き、`doStubs.ts` 経由で診断 `read-schema-version` を叩く」と書いた。**これは実装不能である。**

- `apps/web/scripts/` のスクリプトは **Node プロセスで動くので DO namespace binding を持てない**。`doStubs.ts` は `namespace.idFromName(locator)` を呼ぶ関数であり、その `namespace` は Worker の `env` からしか取れない。`vite preview` が起こした miniflare の中の binding を外から掴む口は無い
- `wrangler` の `getPlatformProxy()` は Node から binding を触る唯一の既存手段だが、**`wrangler.toml` から自前の miniflare を別に起動する**ので、検証したいもの（`@cloudflare/vite-plugin` が `workerNameToDurableObjectExportsMap.get(script_name)?.add(...)` で張る cross-worker binding）とは**別の配線を叩く**ことになり、AC-19 (2) の目的（`script_name` と state config の `name` のズレを露見させる）を1つも果たさない

一方で AC-19 (2) を足した理由そのものは正しい（`?.` の silent no-op は `dist/index.mjs` L48087 で実地確認済み）。**目的は妥当で手段だけが成立しない。**

### Decision

**request Worker の内側から叩く形に置き換える。**

- **preview / dev でだけ登録される診断 HTTP 経路を request Worker に1本置く。** `doStubs.ts` 経由で診断 `read-schema-version` を1回呼び、`schema_version` を返すだけ。本番では登録されない形（環境変数または `import.meta.env.DEV`）にし、smoke はそれを `fetch` するだけにする
- **通るのは検証対象そのものである cross-worker binding** なので、`script_name` のズレが必ず露見する
- **書き込みは1行も起きず、返るのは `schema_version` だけ**なので、ADR-005 が閉じた面（`list-quarantined-events` / `requeue-quarantined-event` の到達制御）は開かない。**ADR-005 の射程は operator maintenance 経路であって診断2本ではなく、`spec/database/index.md` L852 が診断2本を例外として別扱いしている**ので、線は崩れない
- **副として、`wrangler.toml` の `durable_objects.bindings[].script_name` と `wrangler.state.toml` の `name`（およびレンダリング済み `.tpl` の対）が一致することを unit テストで突き合わせる**（ステップ13）。`?.` の silent no-op が起きる条件はこの不一致だけなので、**同じ穴を別の層でも塞ぐ**。ただしプラグイン側の解決そのもの（`auxiliaryWorkers` の載り方）は静的には測れないので、**診断経路を主・静的テストを副**にする
- **診断経路は恒久として残す**（確認後に外さない）。AC-19 は #40 の回帰ゲートであり、外すと同じ回帰を次の config 変更で捕まえられず、その都度アドホックに書き直すことになる。**ステップ4 の前倒し boot smoke でも最小形で先に使う**ので、ステップ15 で初めて触る形にもならない

### Consequences

- 良い点: AC-19 (2) が**測りたいものを測る**。ADR-010 の最も壊れやすい点（`script_name` の解決）が受け入れで落ちる
- 良い点: 静的テストと合わせて2層になるので、preview を回さない CI でも不一致は落ちる
- トレードオフ: 本番では登録されないとはいえ、経路の登録が環境分岐に依存する。**分岐そのものが壊れれば本番に読み取り専用の経路が1本出る** — 返るのは `schema_version` のみで PII も秘密も乗らないが、限界として1文を JSDoc に残す

## ADR-019: `SystemErrorCode` に運用系の3コードを足し、`_meta` の単一行制約は構造で守る

### Context

実装に入って初めて具体化した2点がある。(1) `deliveryTuning` の制約違反・`ctx.id.name` が `undefined` の起動経路・fail-closed（コードより新しい `schema_version`）・未初期化 User Data DO の4つは、すべて spec が「応答の種別は `SystemError`」と定めているが、既存の `SystemErrorCode`（`DATABASE_ERROR` / `DATA_INTEGRITY_ERROR` / `CRYPTO_ERROR` / `SESSION_ERROR` / `NETWORK_ERROR` / `EXTERNAL_API_ERROR`）にはどれも当てはまらない。(2) `spec/database/index.md` L26 は `_meta` の単一行制約の掛け方を実装裁量としているが、`_meta` は2列で全数（AC-3）であり、索引も「表ごとに3本 = DO クラスあたり6本」で全数（AC-3）なので、番兵列も一意索引も足せない。

### Decision

(1) `SystemErrorCode` に3件を追加する — `CONFIGURATION_ERROR`（宣言した運用値が制約に違反した / 名前を持たない stub 経由で DO に入った）・`SCHEMA_VERSION_AHEAD`（fail-closed）・`NOT_INITIALIZED`（未初期化 DO への本番エントリ）。いずれも `kind: "system"` のままなので、トランスポート境界の HTTP マッピングも `isSystemError` ガードも変わらない。コードを分けるのは運用側がログ・アラートで振り分けるためで、既存の `DatabaseError` / `DataIntegrityError` を分けている理由と同じである。

(2) `_meta` の単一行制約は SQL 制約ではなく**構造**で守る。`_meta` は非集約ストアで唯一「書き込み口を持たない」表であり、書き手は migration ゲートの初期化分岐1箇所だけで、その分岐は定義上「`_meta` の行が無いとき」にしか走らない。この2点で行が2本になる経路が存在しない。

### Consequences

- 追加した3コードは `RETRYABLE_SYSTEM_CODES` に入れない。どれもリトライで直らない（デプロイ状態・宣言値・DO の存在有無）。
- `_meta` の単一行性はテストで直接測っている（`schema.integration.test.ts` の「records its own locator and the schema version in the single `_meta` row」が行数1を検証する）。**限界**: 保証しているのは「本 spec の書き手が2行目を作らない」ことであって、DDL としての強制ではない。将来 `_meta` に別の書き手を足すなら、この ADR の前提が崩れるので同時に制約の形を決め直す必要がある。

## ADR-020: DO クラスは `cloudflare:workers` の `DurableObject` を継承し、`packages/core` に workerd のグローバル型参照を1本置く

### Context

facade RPC（stub のメソッド呼び出し）を成立させるには DO クラスが `cloudflare:workers` の `DurableObject` を継承している必要がある。ところが `packages/core/tsconfig.json` は `types: ["node"]` で、`@cloudflare/workers-types` は**モジュールとして** import しているため（`import type { D1Database } from "@cloudflare/workers-types"`）、同パッケージの `index.d.ts` にある `declare module "cloudflare:workers"` が program に載らず、`Cannot find module 'cloudflare:workers'` になる。

### Decision

`packages/core/src/adapters/cloudflare/workers-runtime.d.ts` に `/// <reference types="@cloudflare/workers-types" />` を1行だけ置き、workerd のグローバル型を program に載せる。あわせて `adapters/cloudflare/**` からは `@cloudflare/workers-types` の**名前付き import を全廃**し、`DurableObjectState` / `DurableObjectStorage` / `SqlStorage` / `Queue` などはすべてグローバル型として参照する。

グローバルとモジュールの両方から同名の型を取ると**別の型として扱われて代入不能になる**（実際 `DurableObjectState` で踏んだ）ので、アダプター群の中では供給源を1つに揃える。

### Consequences

- `apps/web` 側は `wrangler types` が生成する `worker-configuration.d.ts` が同じグローバルを供給するので、core のアダプターを import しても型が割れない。
- `lib.dom` と workerd のグローバルが同居するが、重複宣言は `.d.ts` 内で起きるので `skipLibCheck: true` が吸収する（`apps/web` が以前から同じ同居をしている）。
- **限界**: 参照ファイルはどこからも import されないので、`include` から外れた瞬間に静かに効かなくなる。効かなくなれば `cloudflare:workers` が解決できず `pnpm typecheck` が落ちるので、無言では壊れない。

## ADR-021: 統合テストの vitest project は2本に割り、DO テストは `useSQLite` を明示する

### Context

ステップ13 の方針どおり projects で D1 系と DO 系を分けたが、実装時に2点が具体化した。(1) `@cloudflare/vitest-pool-workers` の miniflare 設定で `durableObjects` を文字列（クラス名）だけで書くと **KV バックエンドの DO** になり、`ctx.storage.sql` が使えず全テストが落ちる。(2) `runInDurableObject` の `instance` 引数は `DurableObject<Cloudflare.Env>` を制約に持つのに対し、本 Issue の DO クラスは **state Worker の bindings** でジェネリックなので、型引数を明示しても制約に弾かれ、推論に任せると基底クラスのユニオンに落ちて RPC エントリが型から消える。

### Decision

(1) `vitest.config.do.ts` の `durableObjects` を `{ className, useSQLite: true }` の形で書く。これは `wrangler.state.toml` の `new_sqlite_classes` に対応する宣言であり、片方だけ変えるとテストだけが別のバックエンドを見る。

(2) テストヘルパー（`__tests__/helpers.ts`）に `inUserData` / `inIdentityDirectory` の2本を置き、`runInDurableObject` のインスタンス型の復元を**1箇所のキャスト**に閉じる。各テストがそれぞれキャストする形は採らない。

### Consequences

- `useSQLite` の一致は wrangler config と vitest config の2箇所に同じ宣言が並ぶ形になる。ズレるとテストが「SQL is not enabled」で即落ちるので、静かには壊れない。
- ヘルパーのキャストは型検査を1箇所で外す。**限界**: そのキャストの内側では DO クラスと stub の対応がコンパイラに見えないので、`inUserData` に Identity Directory の stub を渡す取り違えは引数の型でしか防いでいない。

## ADR-022: `pnpm start`（`wrangler dev`）は multi-config へ更新するが、`wrangler` をソース entry に直接走らせる形（dev / deploy 双方）は TanStack Start の仮想モジュールが原因で成立しない

### Context

AC-15 / ステップ12 は `start:cf` を `wrangler dev -c wrangler.toml -c wrangler.state.toml` にすること、ステップ15 はその起動確認を求めており、「退避路は置かない／起動しなければ未達」としていた。実行したところ **multi-config 分岐そのものは動作した**（wrangler が2つの Worker を認識してどちらもバンドルしにいく）が、request Worker のバンドルが `#tanstack-start-entry` / `#tanstack-router-entry` / `tanstack-start-manifest:v` を解決できずに失敗する。

### Decision

`start:cf` は計画どおり multi-config 形へ更新し、**この失敗を「2 Worker 化による未達」とは記録しない**。根拠は実測で、**変更前と同じ単一 config（`wrangler dev -c wrangler.toml`）でも同じ3つの未解決が同じ形で出る**（`Could not resolve` が3件）。すなわち `wrangler dev` をソースの entry に対して直接走らせる形は本 Issue 以前から成立していない。**state Worker 単独（`wrangler dev -c wrangler.state.toml`）は `Ready on http://localhost:8790` まで到達する**ので、本 Issue が足した config・DO 宣言・Queue producer の側に問題は無い。

### Consequences

- AC-15 のうち「config が2 Worker で同期していること」「`start:cf` が2つの config を渡す形になっていること」は満たしている。**満たしていないのは「`pnpm start` が起動すること」の1点で、原因は TanStack Start の仮想モジュールを `wrangler dev` が解決できないことである。**
- boot の確認（AC-19）は `pnpm preview` で満たしている — トップページが応答し（`/` → `/login` へ 307 → 200）、`/__diagnostics/schema-version` が `doStubs.ts` 経由で DO へ1往復して `{"schemaVersion":null}` を返す。**cross-worker binding が実際に張られていることはこれで測れている。**
- **同じ未解決は `wrangler deploy` にも及ぶ。** `wrangler deploy -c wrangler.toml --dry-run` は同じ3件（`#tanstack-start-entry` / `#tanstack-router-entry` / `tanstack-start-manifest:v`）を解決できずに失敗する。ステージ別 `.tpl` の `main` も同じソース entry なので、`pnpm deploy:<stage>` と `pnpm deploy:<stage>:all` の後半も同じ形で落ちる。**落ちるのは request 側だけで、state 側（`wrangler deploy -c wrangler.state.toml --dry-run` / `pnpm deploy:<stage>:state`）は成功する。** 両 `.tpl` のヘッダの deploy 手順はこの但し書きを持つ。
- `wrangler` をソース entry に対して直接走らせる形を成立させるには TanStack Start 側の alias 設定が要る。**dev / deploy 双方を射程に含めて、本 Issue のスコープ外の別 Issue として起票する対象**（Phase 5）。request Worker の deploy については、Vite プラグインが吐く `dist/server/wrangler.json` を `wrangler deploy -c` に渡す形へ切り替える解もあるが、その生成物の設定はローカル `wrangler.toml` 由来なのでステージ別の名前と vars を別途手当てする必要がある。

## ADR-023: state 側の生成物は `apps/web/tsconfig.json` の `exclude` に置き、同一プログラムに入れない

### Context

ステップ12 は「同じファイルへ2本生成すると `Cloudflare.Env` がグローバルに衝突する」ので出力先と interface 名を分けよ、としていた。分けて生成したところ、`__BaseEnv_Env` / `__BaseEnv_StateEnv` と `Env` / `StateEnv` は確かに分かれたが、グローバルの衝突は分離しきれていない。

- **両ファイルとも `declare namespace Cloudflare { interface Env extends … }` を出力する**ので、`Cloudflare.Env` は2 Worker の bindings の**和集合**として interface マージされる。
- 加えて**両ファイルが `Cloudflare.GlobalProps.mainModule` と `StringifyValues` を出力する**ので、`include: ["**/*"]` の同一プログラムに両方が入ると `worker-configuration.state.d.ts(13,3) TS2717`（`mainModule` は `app/server.cloudflare` と `app/worker/cloudflare/state` のどちらか一方にしかなれない）と `(19,6) TS2300: Duplicate identifier 'StringifyValues'` が立つ。**この2件は `skipLibCheck: true` が隠していただけ**で、`false` にすると実際に3件（request 側にも同名の `TS2300` が1件）現れる。

### Decision

`apps/web/tsconfig.json` の `exclude` に `worker-configuration.state.d.ts` を足し、衝突が成立しない形にする。`skipLibCheck` の値には依存させない。生成コマンド2本（`postinstall` / `predev:cf` / `cf:types`）は AC-15 の明文の要求なので残す。

`StateEnv` はこの時点で**リポジトリ内の参照が0件**である — DO 側は `packages/core` に手書きした `StateWorkerEnv` を受け取っており、`apps/web` のどのモジュールも state 側の生成物を読まない。よって除外しても壊れる参照は無い。将来 `StateEnv` を使う側が来たら、その file から明示的に `import` する（グローバル宣言としては見えない）。

`Cloudflare.Env` については据え置く。本 Issue のコードは1箇所も参照していない — request Worker は `ServerEnv`、DO は `StateWorkerEnv` を明示的に定義して受け取る。`Cloudflare.Env` を読むのは `cloudflare:test` の `env` だけで、テストの `env.d.ts` がそこへ必要な binding を足している。

### Consequences

- 除外後は `Cloudflare.Env` / `Cloudflare.GlobalProps` とも request 側の生成物だけから決まる。`mainModule` は `app/server.cloudflare` に一意で、`Cloudflare.Exports` / `ctx.exports` がどちらの Worker のものか不定になる状態も消える。
- **検証**: `skipLibCheck: false` で `pnpm typecheck` を回すと、除外前に出ていた上記3件が除外後は0件になる。残る差分は `worker-configuration.d.ts` と `lib: ["DOM", …]` の重複宣言だけで、これは本 ADR 以前から `skipLibCheck: true` が担っている射程であり本件とは独立である。
- **限界**: `StateEnv` は `apps/web` のプログラムから見えないので、state 側 binding の増減が `apps/web` の typecheck では検出されない。検出は state 側の wrangler config と DO が受け取る `StateWorkerEnv` の対応に委ねられており、その一致を見るテストは無い。
- **限界**: `Cloudflare.Env` は request 側の binding だけになったので、state 側にしか無い binding を `cloudflare:test` の `env` から読むテストは、テスト側の `env.d.ts` で宣言を足す必要がある（DO テストの `EVENTS_QUEUE` は既にその形になっている）。ADR-010 の Consequences が言う「request 側との二重管理」の実体はここである。

### 追記（Round 4）: 生成物を読む state 専用プログラムを足す

`exclude` は維持したまま（衝突は成立させない）、`apps/web/tsconfig.state.json` を足した。`include` は `worker-configuration.state.d.ts` と `app/worker/cloudflare/stateEnv.check.ts` の2本だけで、生成物の `mainModule: typeof import("./app/worker/cloudflare/state")` が state entry を引き込む。`@repo/web` の `typecheck` は `tsgo && tsgo -p tsconfig.state.json` の2本になり、root の `pnpm typecheck` に載る。表明ファイルも main program からは `exclude` する（`StateEnv` はこの program にしか存在しない）。

- 上の Decision が書いた「将来 `StateEnv` を使う側が来たら、その file から明示的に `import` する」は**成立しない** — 生成物は import / export を持たないグローバルスクリプトで、`StateEnv` は `declare` された global interface だからである。読む経路はこの program1本に限られる。
- 表明は2本: `Cloudflare.GlobalProps["durableNamespaces"]` が state entry の export 名に含まれること（`new_sqlite_classes` と再 export のズレが赤くなる）、`StateEnv["EVENTS_QUEUE"]` が `StateWorkerEnv["EVENTS_QUEUE"]` に代入可能であること（Queue producer binding の消失・型違いが赤くなる）。
- これで上の1つ目の**限界**は `wrangler.state.toml` から決まる項目に限って閉じる。**残る限界**: 生成物の secret 項目は `wrangler types` がローカルの `.dev.vars`（gitignore 対象）から拾うので機械ごとに異なり、`PROVIDER_IDEMPOTENCY_KEY` を含めて表明の対象にできない。

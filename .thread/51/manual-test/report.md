# 動作検証レポート — Issue #51

**PR:** #72
**実施日:** 2026-08-22
**判定:** メイン（観測はサブエージェントが担当。api = コマンド実行、browser = manual-test）

## サマリー

| 区分 | 件数 |
|---|---|
| PASS | 11 |
| FAIL（変更と無関係・起票済み） | 1 |
| FAIL（変更起因） | **0** |
| 観測不成立 | 0 |

**変更起因の FAIL はゼロ。** 唯一の FAIL は #51 以前からの事象で、Issue #73 として起票済み。検証としては**通過**。

## 確認項目の判定

| # | 項目 | 手段 | 判定 | 根拠 |
|---|---|---|---|---|
| 1 | 静的ゲートと自動テストの通過 | api | **PASS** | `typecheck` / `lint` / `format:check` / `test` がすべて exit 0。unit 910 / integration 184 が pass（下記の注記1） |
| 2 | イベント型の全数と `event.type` 定数の置き場 | api | **PASS** | 旧イベント型・復号機構の grep が0件、`"identity.passwordResetRequested"` が `domain/identity/passwordResetRequested.ts` の1件のみ、`application/` 配下が0件 |
| 3 | wrangler 構成が2 Worker に畳まれている | api | **PASS** | `script_name` と state config の `name` が文字列一致、`new_sqlite_classes` に2クラス、`EVENTS_QUEUE` producer、events consumer の `dead_letter_queue` / `max_retries`、旧4 Worker の痕跡0件、`auxiliaryWorkers` 配線あり |
| 4 | package.json のスクリプト整理と state 用の型生成 | api | **PASS** | 旧スクリプト0件、`start:cf` が multi-config、`deploy:*:state` 新設、型生成2ファイルで interface 名が衝突しない |
| 5 | `.dev.vars.example` の秘密の帰属表 | api | **PASS** | 秘密4件が帰属つきで宣言、`PROVIDER_IDEMPOTENCY_KEY` だけが state config を指す、但し書き3点あり |
| 6 | D1 era パイプラインの削除と drop migration の適用 | api | **PASS** | 旧ファイル・旧識別子とも0件、`pnpm db:migrate` exit 0、実テーブルが `users` と `_occ_guard` の2つだけ |
| 7 | `pnpm dev` の boot と cross-worker DO binding | browser | **PASS** | request / state の両 Worker が起動、トップページ描画、診断経路が **200** で `{"locator":"dir:g1:b0","schemaVersion":null}`。DO 側の例外ログなし |
| 8 | `pnpm build` → `pnpm preview` で built Worker が boot | browser | **PASS** | `build` exit 0、`preview` が boot（ポート4177）、トップページ描画、診断経路 **200**。`crypto.randomUUID()` 系の workerd エラーは1行も出ず、**#40 の解消を確認** |
| 9 | `pnpm start`（multi-config の `wrangler dev`） | browser | **FAIL（変更と無関係）** | 下記参照 |

## エッジケース・異常系の判定

| # | 項目 | 手段 | 判定 | 根拠 |
|---|---|---|---|---|
| E1 | `script_name` をズラすと診断往復が落ちる（負のコントロール） | browser | **PASS** | トップページは正常描画のまま診断だけ **500**（`The Durable Object could not be reached`）。`pnpm test:unit` も `wranglerConfig.test.ts` が不一致で fail。復元後は診断 200・unit 910 pass に回復。`git diff apps/web/wrangler.toml` は空 |
| E2 | 未初期化の User Data DO への診断 | browser | **PASS（testing.md の期待記述を訂正）** | 下記参照 |
| E3 | state config を渡さない単一 config 起動 | browser | **PASS** | トップページは 307→`/login` で描画、診断経路は **500**（DO stub 解決不能）。dev registry を隔離して `[not connected]` を確認したうえでの結果 |
| E4 | 既存 identity ユースケース（影響確認） | browser | **PASS** | サインアップ → タイムライン到達 → ログアウト → ログイン → 復帰まで全ステップでエラーなし、セッション成立 |

---

## 注記1 — 確認項目1 の「`TC-outboxDelivery-0` が0件」について

観測担当は `pnpm test` の出力に `TC-outboxDelivery-0` が0件、`test:integration` に project 名が現れないと報告した。**これは vitest の既定レポーターが個々の pass したテスト名を印字しないためで、実装側の欠落ではない。** メインが `--reporter=verbose` で再実行して確認した:

- `TC-outboxDelivery-0` を含むテスト名: **49件**
- project 名: **`d1` と `durable-objects` の2つ**が出力に現れる

よって期待結果（TC 名が現れる / 2 project に分かれる / DO 系に D1 setup が掛からない）は満たされている。**判定は PASS。**

## 確認項目9（`pnpm start`）の FAIL — 変更と無関係

**観測:** バインディング一覧には request / state の両 Worker が出て DO も `local [connected]` になるが、直後に esbuild が `#tanstack-router-entry` / `#tanstack-start-entry` / `tanstack-start-manifest:v` の3件で `Build failed`。8787 は LISTEN するがリクエストは無応答（curl exit 28）。

**分類: 変更と無関係の FAIL。**

- 原因は `wrangler` が**ソース entry の TanStack Start 仮想モジュールを解決できない**ことで、**単一 config でも同型に再現する**（レビュー Round 2 の方針フェーズが `wrangler deploy --dry-run` で同じ3件の未解決を実測。state 側は成功する）
- したがって **#51 以前からの事象**であり、この PR の変更が原因ではない。ADR-022 に記録済みで、レビュー台帳でも `defer` と判定している
- **Issue #73 として起票済み**（`bug`。ケース9 の実測エラーをそのまま記録）

AC-15 のうち config・スクリプト形・型生成・consumer 設定・deploy 順序の各条項は充足しており、`wranglerConfig.test.ts` が静的に固定している。未達は起動条項の1点のみ。

## エッジケース E2 — testing.md の期待記述が実装より古かった

観測は期待と2点食い違ったが、**どちらも実装が正しく、testing.md の期待記述のほうが実装の決定に追いついていなかった**。

**(1) User Data DO の locator を渡すと 200 ではなく 400 が返る**

診断 HTTP 経路は `locator` が Identity Directory bucket の形（`dir:g{n}:b{m}`）でなければ **400** を返す。これは実装の意図的な境界検証で、`handleDiagnostic` の JSDoc が「`schemaVersion` は初期化済みかを暴くので userId locator は通さない」と明記している。**レビュー Round 1 の指摘（診断経路の `locator` が境界で未検証＝存在オラクル）への修正そのもの**であり、testing.md はその修正より前に書かれていた。

AC-23 (3)（診断はゲートを通らず1行も書かずに未初期化を返す）は **DO レベルの契約**で、統合テストが直接駆動して充足を確認している（Round 7 の General Review が AC-23 充足と判定）。HTTP 経路が追加で locator の形を絞ることは、その契約と矛盾しない。

**(2) `dir:g1:b0` の `schemaVersion` が v1 ではなく `null`**

Identity Directory の「無条件で初期化」は、**ゲートを通る RPC が最初に届いたとき**に起きる。診断エントリは AC-23 の要求どおり**ゲートを通らない**ので、診断だけを叩き続けても初期化されない。identity 系はまだ `LegacyUnitOfWorkProvider`（D1 経路）なので、Identity Directory DO へゲート経由の RPC がまだ1度も届いていない（#64 未着手）。

つまり `null` が返るのは**正しい**。むしろ「DO 状態を退避した完全新規状態で2回叩いても `null` のまま」「未使用 locator `dir:g9:b99` も 200/`null`」という観測は、**診断が1行も書いていないこと（AC-23 (3) の本題）を実証している**。

**対応:** `testing.md` の E2 の期待記述を実装に合わせて訂正した（下記「testing.md の訂正」）。実装は変更していない。

## testing.md の訂正

E2 の期待結果を次のとおり訂正した（実装ではなく手順書の側を直す）:

- 手順2/3 の対象を「User Data DO の locator」から「**未使用の Identity Directory bucket の locator**」に変え、期待を「2回叩いても `schemaVersion` が `null` のまま（＝1行も書いていない）」にする
- 「User Data DO の locator は 400 で拒否される（存在オラクルを作らないための境界検証）」を別の観点として追加する
- 手順4 の期待を「`schema_version`（v1）が返る」から「**ゲート経由の RPC がまだ無いので `null` が返る。v1 が返るのは `initialize-account`（#64）以降**」に訂正する

## 起票した Issue

- **#73** — `pnpm start` が TanStack Start の仮想モジュールを解決できず起動しない（`bug`）

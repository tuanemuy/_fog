# Spec / 台帳整合 Review #005

**Date:** 2026-08-24
**Round:** 5回目

## Summary

- **Blockers: 0**
- **Warnings: 0**
- **Verdict: APPROVED**

収束を確認するラウンドとして、`spec/` 5ファイルの訂正と `.thread/38/` の計画成果物をゼロベースで検証した。**新規の指摘は無い。** 判定に使った実行結果を以下に残す。

### 実行した検証（すべて再現可能）

- **`testing.md` の `api` 手段の grep コマンドを 86 本すべて実行し、86 本とも期待結果と一致した**（内訳は下の「`testing.md` の実行可能性」）。偽の FAIL / 偽の PASS はゼロ
- `pnpm test:unit` = **39 files / 1020 tests 緑**（確認項目4 手順4 の宣言と一致）
- `pnpm test:integration` = **16 files / 230 tests 緑**（確認項目2 手順5 の「230 件」と一致）
- 一時ファイルは作っておらず、`git status` は本レビューファイル群を除いてクリーンのままである

## Blockers

なし。

## Warnings

なし。

---

## 観点別の確認結果

### 1. spec の訂正が実測と一致しているか

`git diff --numstat $(git merge-base main HEAD) -- spec/` は5ファイルで全件 insertions == deletions。内容は6点すべてが実測と整合する。

| 点 | 箇所 | 実測との対応 |
|---|---|---|
| 1 | `spec/database/index.md:458` / `:565` の定義セル + 用途セル | `schema/plan.ts:120` / `:149` の現物 DDL（`(status, lease_until) WHERE status = '…'`）と1対1。用途セルの「Alarm の張り直し」は、`*_lease_idx` を `WHERE` の項で読む文がリポジトリ全体で `alarmSchedule.ts` の `min(lease_until)` 2本だけである実測と一致 |
| 2 | `:517`（+ コードブロック `:508-511`）/ `:1032` / `spec/inventory/adapter.md:167` の**断定3箇所** | `alarmSchedule.ts:44` / `:48` の runnable 側2本にだけ `status IN (…) AND status = 'pending'` があり、lease 側2本には無い（`git grep -n "status = 'pending'" -- alarmSchedule.ts` が **3件** = 発行文2本 + 理由の JSDoc 1件）。EQP アサーション4本が緑であることが索引選択側の裏づけ |
| 3 | `:480` の spike | `jobs.kind` の handler 登録は今も0件。「プラットフォーム上限と1件の過去実測からの導出であって実走行の測定ではない」という形になっており、**Issue 番号を含まない**（ADR-032） |
| 4 | `spec/testcases/async/outboxDelivery.md:14` / `spec/inventory/test.md:874` | 判定点が「2点」→「3点」へ揃い、両ファイルとも `EXPLAIN QUERY PLAN` へ直っている。台帳側の要約行も同じ形 |
| 5 | `:1027` / `:1030` / `:471` | `git grep -n "claim の入口ではない"` が **3件**（`:471` / `:1027` / `:1030`）、`git grep -n "回収用の" -- spec/` が **0件**。`:1027` / `:1030` は索引名を答えとして挙げておらず、#84 の射程（`:457` / `:1026`）の偽の断定を二重に持っていない |
| 6 | `spec/usecases/identity.md:11` | 「いずれも暫定値であって測定値ではない」が消え、3群それぞれの確定根拠が入っている。`identity/tuning.ts` の settled 化と食い違わない |

`spec/database/index.md:457` / `:1026`（claim → `*_runnable_idx`）は**意図どおり触られていない**（ADR-021 / #84）。

### 2. spec の持ち分・全数宣言

- maintenance 経路の全数列挙（`:924`）・3類型の全数表（`spec/async/index.md`）・配送の制約2本・索引一覧の行数・`spec/inventory/test.md` の台帳総数は**すべて無変更**。`git diff --numstat` の insertions == deletions がその機械的な裏づけになっている
- `spec/` に GitHub Issue 番号は **0件**（`git grep -nE "#[0-9]+" -- spec/` のヒットはカラーコード / リビジョン番号 / 見出しアンカーだけ）。ADR-032 が守られている

### 3. 同じ事実を述べる箇所の片肺修正

`*_lease_idx` の用途を述べる4箇所（`:458` / `:565` / `:471` / `:1032`）と、再武装の発行形を述べる3箇所（`:517` + `:508-511` / `:1032` / `adapter.md:167`）を全数で読み直した。**片方だけ直った箇所は無い。** `alarmSchedule.ts` の JSDoc・`schema.integration.test.ts:51-53` のコメント・runbook 章7 の注記も同じ射程（lease 側は索引定義が、runnable 側は冗長述語が seek を成立させる）で一致している。

### 4. `.thread/38/` の計画成果物

1. **却下・改訂された ADR:** ADR-002 / 003 / 004 / 011 が「却下」、ADR-007 → ADR-020、ADR-009 → ADR-019、ADR-024 → ADR-031、ADR-028 → ADR-029 がいずれも見出しの直後に理由と差し替え先つきで明記されており、様式が揃っている。ADR-034 が指示した3件（ADR-030 Consequences の宣言形 / ADR-029 Consequences の `:1032` / plan.md AC-21 の「断定3箇所」）は**すべて反映済み**であることを本文で確認した
2. **`plan.md` の宣言と出荷の一致:** C3 の最終範囲（ADR-030 Consequences = 6点・5ファイル・行の増減ゼロ）が実 diff と一致。テスト方針（EQP アサーション + 床の2本 = 全数。ADR-033）が `pnpm test:unit` の 1018 → 1020 と一致。AC-19（値は1つも動かない / `.tpl` 3ファイル無変更）を diff で確認。plan.md C3 行と steps.md ステップ2 が「着手時点の契約」として据え置かれていることは本文に明記されており、正本の所在（ADR-030）が示されている
3. **`testing.md` の実行可能性:** 下の節に全数を記録
4. **`progress.md` と起票済み Issue:** #80〜#84 が実在し（`gh issue view` で全件 OPEN / タイトル一致）、起票候補4番が #12 のコメントへ紐づいている（`#38` を含むコメント 3 件）。`CLAUDE.md` 突き合わせ表は **14 行**（progress.md:185-198）で各行が「一致」「是正」で埋まっており、`CLAUDE.md` 自体の diff は空
5. **`plan.md` / `steps.md` / `adr.md` の相互矛盾:** 見当たらない。ADR-033（テスト2本）・ADR-035（JSDoc 訂正の枠）・ADR-023（rotation の非対称）・ADR-034（宣言形）はいずれも plan.md / steps.md 側に反映されている

### `testing.md` の実行可能性（最重要項目）

`api` 手段の grep 系コマンドを **86 本**実行し、**86 本すべてが期待結果と一致**した。とくに数を判定に使っている箇所:

| 判定点 | 期待 | 実測 |
|---|---|---|
| 確認項目1 手順2 `#38` | 0件（ベースライン 11件 / 5ファイル） | 0件。merge-base での内訳が `README.md` 3 / `runtime_cloudflare.md` 1 / `durableObject.integration.test.ts` 2 / `delivery/tuning.ts` 4 / `delivery/types.ts` 1 で**宣言と完全一致** |
| 確認項目2 手順3 `status = 'pending'` | 3件 | 3件 |
| 確認項目3 手順2 `選ばれない` | 3件 | 3件（`:517` / `:1032` / `adapter.md:167`） |
| 確認項目3 手順5 | `claim の入口ではない` 3件 / `回収用の` 0件 | 3件 / 0件 |
| 確認項目3 手順6 | 1件 | 1件（`identity.md:11`） |
| 確認項目3・15 手順7/4 | `OK: all files insertions == deletions` / 5ファイル | 一致 |
| 確認項目7 手順5 | 3件 | 3件（`readSchemaVersion` / `listQuarantinedEvents` / `requeueQuarantinedEvent`） |
| 確認項目12 手順2 `three delivery constraints` | 0件 | 0件 |
| 確認項目12 手順5 | 章12 の外に4件（章7 の runnable 2 + 8.3/8.5 の completed 2） | 4件（`:417` / `:421` / `:532` / `:560`）で内訳も一致 |
| 確認項目15 手順1 | `docs/` に1件（runbook 自身のコマンド行） | 1件（`runtime_cloudflare.md:76`） |
| 確認項目15 手順3 | 57行 / 集計 50 + 7 | 57行。「本 Issue の委任ではない」が **7件ちょうど**（#4, #41〜#46）で空欄0 |
| 確認項目16 手順1 | 表 14 行 | 14 行（progress.md:185-198） |
| 確認項目17 手順1 | `#38` 0件 | 0件 |
| エッジケース4 手順1 | `miniflare.persist` 不在 | `miniflare:` はあるが `persist` は0件 |

runbook が「確認方法」として本文に載せている grep **3本**（`idFromName` / logger パターン / `message.body`）も、runbook が書いている期待どおりの結果になった（`idFromName` の全ヒットが bucket 形 locator か `userId`、logger パターンは無出力、`message.body` は `handleEventsBatch` の分解 1 + `loggableIdentity()` 3 の計4件）。

runbook が5ラウンド書き替わったことによる**日本語の期待文と英語本文のズレも見当たらない** — 期待結果に引用されているリテラル約60本を `grep -F` で全数照合し、全件ヒットした（`Reality: None ([#81])` だけは本文で Markdown リンク形 `Reality: None ([#81](…))` になっているが、確認項目13 手順1 の実コマンドはこれをパターンに使っておらず、判定に影響しない）。

未実行は `api` のうち grep 以外のもの — 確認項目1 手順1（`pnpm typecheck` / `lint` / `format:check` は他観点の担当）、確認項目5 手順3 の `ls`（実行済み。6ファイル一致）、確認項目14 手順1 の `ls spec/manual-tests/`（実行済み。8ファイルが章13 導入文の列挙と一致）、確認項目17 手順4（`pnpm dev` を要する実測）、確認項目2 手順5（一時改変を伴う検知力の確認）である。

---

## カバレッジ

| 変更ファイル | 扱い |
|---|---|
| `.thread/38/adr.md` | **確認**（ADR-001〜036 を全数通読。却下・改訂の様式、C3 の最終範囲の正本、テスト方針の上書き、rotation の非対称の根拠） |
| `.thread/38/plan.md` | **確認**（AC-1〜41 と スコープ宣言を出荷物と突き合わせ） |
| `.thread/38/progress.md` | **確認**（起票結果 / 赤の記録 / `CLAUDE.md` 突き合わせ表 14 行 / 起票しないもの） |
| `.thread/38/research.md` | **確認**（委任対応表 57 行の全数と集計、ADR-014 の実測記録） |
| `.thread/38/steps.md` | **確認**（設計節とステップ1〜10、plan.md / adr.md との相互整合） |
| `.thread/38/testing.md` | **確認**（確認項目1〜19 + エッジケース1〜4。`api` の grep 86 本を実行） |
| `.thread/38/review/*` | **スキップ**（レビューの足場。まとめてスキップ申告。ただし `triage-keys.md` は既出判定として、`review-001-spec.md` は ADR-026 由来の懸念が1周目に決着済みであることの確認として読んだ） |
| `spec/database/index.md` | **確認**（12:12。6点のうち5点がここに落ちる） |
| `spec/inventory/adapter.md` | **確認**（1:1。`ADP-outbox-relay-001` の断定） |
| `spec/inventory/test.md` | **確認**（1:1。台帳総数は無変更） |
| `spec/testcases/async/outboxDelivery.md` | **確認**（1:1。判定点2点→3点） |
| `spec/usecases/identity.md` | **確認**（1:1。運用値3群の確定根拠） |
| `README.md` | **スキップ**（ドキュメント観点の担当。ただし確認項目17 の grep 3本は `testing.md` の実行可能性の検証として走らせた） |
| `docs/runtime_cloudflare.md` | **スキップ**（同上。ただし `testing.md` / runbook 自身の grep が指すリテラルの実在確認と、`spec/` の全数宣言を壊していないこと（制約2本 / 索引名の不記載 / maintenance 全数列挙）の照合のために機械的に参照した。内容そのものは評価していない） |
| `apps/web/app/worker/cloudflare/state.ts` | **スキップ**（アダプター観点の担当。ADR-035 の枠に収まることだけ確認） |
| `packages/core/src/adapters/cloudflare/__tests__/{alarmSchedule,durableObject,schema}.integration.test.ts` | **スキップ**（テスト観点の担当。`testing.md` の期待件数の照合のために grep / 実行はした） |
| `packages/core/src/adapters/cloudflare/alarmSchedule.ts` | **スキップ**（アダプター観点の担当。spec の断定との1対1照合のために参照） |
| `packages/core/src/adapters/cloudflare/durableObjectBase.ts` | **スキップ**（同上。確認項目7 手順5 の3件の照合のみ） |
| `packages/core/src/adapters/cloudflare/schema/plan.ts` | **スキップ**（同上。索引定義セルとの1対1照合のために参照） |
| `packages/core/src/application/delivery/{tuning,types}.ts` / `identity/tuning.ts` | **スキップ**（アプリケーション観点の担当。`spec/usecases/identity.md:11` の訂正と食い違わないことのみ確認） |
| `packages/core/src/application/delivery/__tests__/tuning.test.ts` | **スキップ**（テスト観点の担当。ADR-033 が認めた2本であることと件数 1020 の照合のみ） |

差分外で参照したもの: `spec/async/index.md`（制約2本の全数宣言）、`spec/manual-tests/`（章13 の出典の全数）、`vitest.config.do.ts`（エッジケース4）、`apps/web/app/worker/cloudflare/queueHandlers.ts`（runbook の grep の期待結果）、`apps/web/.dev.vars.example`、GitHub Issue #80〜#84 / #12。

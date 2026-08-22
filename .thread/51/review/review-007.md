# PR Review #007 — [実装] DOローカルOutbox + Alarm relay + Queue配送を実装する

**PR:** #72
**Date:** 2026-08-22
**Round:** 7回目（**General Review 1体の確認ラウンド** — 休止中の Domain / Application / Adapter の範囲を含めて全体を1度見直す）

## Summary

- Blockers: 0
- Warnings: 1
- Verdict: **BLOCKED**（`fix` 1件のため、修正後に再レビューが要る）

## レイヤー別ファイル

- General Review: review-007-general.md（B: 0 / W: 1）

## 受け入れ基準の突き合わせ（General Review が全23行を実装と照合）

- **満たされている: 22 / 23**
- **未達: AC-15 の1点のみ** — `pnpm start:cf` が起動しない。原因は wrangler がソース entry の TanStack Start 仮想モジュールを解決できないことで、**単一 config でも同型に再現し state Worker 単独は起動する**。台帳で **defer**（ADR-022・#51 以前からの事象・Phase 5 で起票）と判定済み。AC-15 の他の条項（config・スクリプト・型生成・consumer 設定・deploy 順序）はすべて充足し `wranglerConfig.test.ts` が静的に固定している
- AC-21 は充足。#12 依存（`send` 分岐・TC-001(b)/002(b)）と #10 依存（TC-003 全体・TC-001(a)/002(a) の FTS5 観測部）は `progress.md` (a)(e) に記帳済み

## カバレッジ

- 確認申告ゼロのファイル: なし（`.thread/51/**` は計画・レビュー成果物としてスキップ。意図どおり）

## 指摘一覧

- [W-001] `adapters/cloudflare/__tests__/*.integration.test.ts:テスト命名/追跡性` — DO 系テストに台帳 ID（`TC-outboxDelivery-NNN`）が1件も付いておらず、`steps.md` ステップ13（「28ケースを台帳 ID つきで実装」）・既存 identity 系テストの規約と食い違う（fix・適用済み）

## 実地検証（General Review 報告）

`pnpm typecheck` / `lint` / `format:check` すべて exit 0、`pnpm test`（unit 910 / integration 184）全 pass、`pnpm build` 成功、`pnpm preview` でトップページ 307→`/login` 200 と `/__diagnostics/schema-version` が `{"locator":"dir:g1:b0","schemaVersion":null}` を返す DO 実往復（AC-19 / #40 の解消）。

依存方向の逆流・層をまたぐ契約の食い違い・削除物の残存参照・`alarm()` からの throw・`queue()` からの rejection・トランザクション内の外部 I/O・module scope の副作用は、いずれも見つからなかった。スコープ外の変更の混入も無し。

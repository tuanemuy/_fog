# PR Review #006 — [実装] DOローカルOutbox + Alarm relay + Queue配送を実装する

**PR:** #72
**Date:** 2026-08-22
**Round:** 6回目（Worker / Infra の1観点のみ起動。他3観点は Round 5 で fix ゼロのため休止）

## Summary

- Blockers: 0
- Warnings: 2（いずれもドキュメントの文言のみ = `fix-editorial`）
- Verdict: **APPROVED**（Blocker ゼロ / `fix` ゼロ）

## レイヤー別ファイル

- Worker / Infra: review-006-worker-infra.md（B: 0 / W: 2）
- Domain / Application / Adapter: 休止（Round 5 で fix ゼロ）

## カバレッジ

- 確認申告ゼロのファイル: 休止中の3観点が担当していた範囲 → **Round 7 の General Review 確認ラウンドで拾う**

## 指摘一覧

- [W-001] `docs/test.md:36/docs整合` — `FakeLogger` の説明が削除済みの `eventRelayWorker` を指し続けている（fix-editorial・適用済み）
- [W-002] `README.md:41/docs整合` — `scripts/` の注記が1ステージ2本をレンダリングする実装と合っていない（fix-editorial・適用済み）

## 実地検証（レビュアー報告）

`pnpm typecheck` / `lint` / `format:check` / `test:unit`(910) / `test:integration`(184) / `build` を通過。**AC-19 を `pnpm preview` + curl で実証**（トップ 307→/login 200、`/__diagnostics/schema-version` が 200 で `schemaVersion:null` を返し request→state の DO RPC が1往復、不正 locator は 400）。

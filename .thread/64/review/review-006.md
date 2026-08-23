# PR Review #006 — feat(identity): クレデンシャル基盤とログインの到達性検査

**PR:** #78
**Date:** 2026-08-23
**Round:** 6回目（完了判定ラウンド）

## Summary

- Blockers: 0
- Warnings: 0
- Verdict: **APPROVED**

## レイヤー別ファイル

- Domain: review-006-domain.md（B: 0 / W: 0）
- General（Application / Presentation / Adapter / Spec の休止分を引き受け）: review-006-general.md（B: 0 / W: 0）

## 受け入れ基準

**AC-1 〜 AC-13 のすべてが達成。** General Review が実装・テスト・spec と1つずつ突き合わせて確認した。

## 品質ゲート

- `pnpm typecheck` — 成功
- `pnpm lint` — 成功（201ファイル・指摘0。GritQL プラグイン込み）
- `pnpm format:check` — 成功（220ファイル・差分0）
- `pnpm test` — unit **39 files / 1018 tests** + integration **16 files / 226 tests** = **1244 tests 全 pass、失敗0・skip0**

## 前ラウンドの修正の確認

R5 で `Email` の canonical 化の末尾ドットの畳みを punycode 変換の後へ移した。Domain レビュアーが **52 入力で不動点性を実測し、破れ0件**を確認:

- ASCII 経路（`user@example.com.`）でも末尾ドットが落ちる
- IDNA のラベル区切り4文字（`.` / `．` / `。` / `｡`）がすべて同一 canonical へ収束する
- **空ラベルの拒否は維持**（`user@.` / `user@example.com..` / `user@。` ほか）
- **別アドレスが同一 canonical へ潰れる経路は増えていない** — 同一 canonical へ落ちた群は「root ドットの4通りの綴り」「全角英数」「IDNA/UTS46 の写像」だけで、いずれも同じメールボックスの別綴り。`user@exä.com/x` / `user@exä.com:8080` は `url.href` の全量一致チェックで拒否される
- spec（`spec/domains/identity.md` 手順6 / `DOM-identity-005`）は実装と一文単位で一致

## カバレッジ

対象135ファイル。**確認申告ゼロのコード・spec・docs ファイルなし**（`.thread/64/` の作業記録のみが両体でスキップ）。

## 推移

| Round | Blockers | Warnings | fix | 観点 |
|---|---|---|---|---|
| R1 | 7 | 34 | 23 | domain / application / adapter / presentation / spec |
| R2 | 4 | 18 | 10 | 同上 |
| R3 | 1 | 19 | 8 | 同上 |
| R4 | 0 | 4 | 3 | domain / application / adapter / presentation（spec 休止） |
| R5 | 0 | 1 | 1 | domain / adapter / general（application・presentation・spec 休止） |
| **R6** | **0** | **0** | **0** | **domain / general（他4観点の休止分を general が引き受け）** |

**`fix` ゼロのラウンドを観測したので完了。**

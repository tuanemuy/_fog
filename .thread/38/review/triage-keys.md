# 既出判定（wont-fix / defer のみ）

このファイルはレビュアーに配る薄いビュー。`wont-fix` / `defer` と判定した指摘だけを載せる。**この表にある Key は再提出しない。**

| Key | 判定 | 理由の所在 |
|---|---|---|
| `spec/usecases/identity.md/C3 の4点外の spec 編集` | wont-fix | ADR-030（C3 の範囲は6点。宣言の正本は ADR-030） |
| `alarmSchedule.ts:10-16/正本宣言の段落が写しを増やしている` | wont-fix | ADR-036（写しは AC-15 / AC-20 / AC-21 が要求。段落は限界の並記そのもの）。3回目到達で決着済み |
| `delivery/types.ts/completed_at の nullability を型・テスト・Issue で追跡していない` | wont-fix | ADR-036（NULL は同一文で書かれるので発生しない。`?? 0` は total な読みであって復旧ではない）。3回目到達で決着済み |
| `delivery/__tests__/tuning.test.ts/床が片側からしか固定されていない` | wont-fix | 1 ms の差で operator の行動も設計判断も変わらない。式は両側から留まっている |
| `delivery/tuning.ts/制約1 の左辺第2項の意味` | wont-fix（確定文で決着） | ADR-036。押さえるのは events queue の最終 retry で、DLQ 側の脚は配送を1つも運ばない |
| `docs/runtime_cloudflare.md・spec・JSDoc/運用値の写しが複数箇所にある` | wont-fix | ADR-036（写しは受け入れ基準が要求。正本の所在と限界を並記して閉じる） |

`defer`: ゼロ件（スコープ外の課題は #80〜#84 として起票済み）。

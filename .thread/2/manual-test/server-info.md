# 検証環境

- リポジトリ: `/Users/hikaru/github.com/tuanemuy/fog`
- ブランチ: `issue/2/timeline-memo-post-browse`（作業ツリーはクリーン）
- 実行日: 2026-08-26
- サーバー: `pnpm dev`（= `dev:cf` / `vite dev --config vite.config.cloudflare.ts`）→ http://localhost:3000
- `apps/web/.dev.vars`: 既存のものをそのまま使用（`SESSION_SECRET` 66 文字 / `DIRECTORY_ROUTING_SECRET` 110 文字。いずれも非空）
- ローカル DO 状態: `apps/web/.wrangler/state` を検証開始前に退避（`rm -rf` 相当。実体は scratchpad へ `mv`）。したがって DO は本 PR の DDL を含む v1 で初期化されている
- D1 マイグレーション: 実施せず（testing.md「確認環境」のとおり不要）
- 確認用アカウント: `/signup` で `test@example.com` / `password123` を作成（シードスクリプトは存在しない）
- agent-browser: 0.33.2

## 補助手段

- エッジケース2 の「オフライン」は DevTools が使えないため、agent-browser の
  `network route "**/_serverFn/**" --abort` でサーバー関数呼び出しだけを中断させて代替した。
  復帰は `network unroute`。

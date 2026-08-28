# 再検証（スコープ実行）の環境

- リポジトリ: `/Users/hikaru/github.com/tuanemuy/fog`
- ブランチ: `issue/2/timeline-memo-post-browse`（作業ツリーはクリーン）
- HEAD: `0870304 chore: レビュー R9（スコープラウンド）の記録を残す`
- 検証対象の修正コミット: `3faa0a5 fix(presentation): 抽出済みのエラーを表示層で二度抽出しないようにする`
- 実行日: 2026-08-26
- サーバー: `pnpm dev`（= `vite dev --config vite.config.cloudflare.ts`）→ http://localhost:3000
  （`/` は未ログインで 307、`/login` は 200）
- `apps/web/.dev.vars`: 既存のものをそのまま使用（`SESSION_SECRET` 66 文字 / `DIRECTORY_ROUTING_SECRET` 110 文字。いずれも 32 文字以上）
- ローカル DO 状態: 検証開始前に `apps/web/.wrangler/state` を退避（scratchpad へ `mv`）。DO は本 PR の DDL を含む v1 で初期化されている
- 確認用アカウント: `/signup` で `test@example.com` / `password123` を新規作成
- agent-browser: 0.33.2（セッション名 `verify-recheck`）

## 補助手段・制約

- 通信断は DevTools が使えないため `network route "**/_serverFn/**" --abort` で代替し、`network unroute` で復帰した。
- 本文 10,000 / 10,001 文字は `node -e "process.stdout.write('あ'.repeat(N))"` で生成し、`fill textarea <文字列>` で投入した
  （`python3` はこの環境で利用不可）。
- 画面状態の読み取りは `snapshot -i -c` と `eval` による DOM 取得で行った。表示文言は `[role=alert]` の `innerText` を
  そのまま転記している。

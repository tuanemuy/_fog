# テスト環境セットアップ記録 (Issue #3)

実施日: 2026-08-29 / ブランチ: `issue/3/memo-edit-history-rollback`

## 実施した準備作業

1. `apps/web/.dev.vars` の存在と中身を確認（既存を流用、変更なし）
2. ローカル Durable Object 状態（`apps/web/.wrangler/state`）を調査して破棄
3. `pnpm --filter @repo/web cf:types` を実行して Worker 型を再生成
4. D1 マイグレーションは実行していない（README「Database migrations」のとおり、DO スキーマは初回 RPC で遅延適用され、実行すべきコマンドは存在しない）
5. 確認用アカウントは作成していない（シードスクリプトは存在せず、後続テストが `/signup` から作る）

## `apps/web/.dev.vars`

**既存ファイルを使用（新規作成せず、値も変更していない）。** 設定済みキー（値はマスク）:

| キー | 状態 |
| --- | --- |
| `SESSION_SECRET` | 設定済み（64文字、32文字以上の要件を満たす） |
| `AI_CLIENT_TOKEN_SECRET` | 設定済み |
| `DIRECTORY_ROUTING_SECRET` | 設定済み（JSON 配列形式、`bucketCount: 16`） |
| `IDENTITY_MAIL_ENCRYPTION_KEY` | 設定済み（JSON 配列形式） |
| `IDENTITY_RESET_TOKEN_KEY` | 設定済み（JSON 配列形式） |
| `MAIL_PROVIDER_API_KEY` | 設定済み |
| `PROVIDER_IDEMPOTENCY_KEY` | 設定済み |

## `.wrangler/state` の扱い

**破棄した**（`rm -rf apps/web/.wrangler/state`。手順の正本は `docs/runtime_cloudflare.md` の「Discarding local DO state」。専用の npm script は無い）。

判断の根拠:

- 破棄前の状態は Issue #2 の作業期間中（2026-08-26 12:04 最終更新）に初期化されたもので、`schema_version = 1`。`UserDataDurableObject` の SQLite を読み取り専用で確認したところ、#2 が足した `memos` / `memo_revisions` / `search_entries` / `search_fts` は**すべて存在**していた。したがってスキーマ観点では破棄不要だった。
- Issue #3 の差分（`main...HEAD`）に DDL 変更は無く（`userDataDurableObject.ts` の diff に `CREATE` / `ALTER` / `DROP` / スキーマ版数の変更なし）、`schema/userData.ts` の `targetVersion` は 1 のまま。スキーマ観点でも破棄は不要。
- **破棄した理由は残存アカウント。** `IdentityDirectoryDurableObject`（`dir:g1:b3`）に `credential_mappings` が 1 行残っており、#2 の動作確認で作られたアカウントとみられる。それが `test@example.com` の場合、後続テストの `/signup` が重複エラーで落ちる。「その signup が通る状態を用意する」ことが本作業のゴールなので、作り直しの安い側に倒して破棄した。
- 破棄時点で `vite` / `wrangler` / `workerd` のプロセスは動いていないことを確認済み。

## 後続テストが使用するアカウント

まだ作成されていない。後続のテスト実行エージェントが `/signup` から作る想定:

- メールアドレス: `test@example.com`
- パスワード: `password123`

DO は初回 RPC でスキーマを遅延適用するため、`pnpm dev` 起動後の最初の signup で `UserDataDurableObject` / `IdentityDirectoryDurableObject` が両方とも新規に初期化される。

## 問題と対処

- `cf:types` 実行後も `git status` はクリーン。生成物（`worker-configuration.d.ts` / `worker-configuration.state.d.ts`）は内容が既存と一致しており、差分は出ていない。
- 起動コマンドは `pnpm dev`（= `pnpm dev:cf`、workerd 上の vite dev、http://localhost:3000）。`pnpm start` は既知の不具合（[#73](https://github.com/tuanemuy/fog/issues/73)）でブートしないため使わないこと。

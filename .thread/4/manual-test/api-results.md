# api 項目の観測結果 — Issue #4 / PR #96

**実行日:** 2026-08-29
**ブランチ:** issue/4/topic-management
**コミット:** 5d4ba03

## 確認項目 1: 静的ゲートと自動テストの通過

### `pnpm --filter @repo/web cf:types`
- 終了コード: 0
- 出力:
```
$ wrangler types && wrangler types --config wrangler.state.toml --env-interface StateEnv --include-runtime=false worker-configuration.state.d.ts

 ⛅️ wrangler 4.114.0
────────────────────
Generating project types...

interface __BaseEnv_Env {
	DB: D1Database;
	ASSETS: Fetcher;
	APP_URL: "http://localhost:3000";
	DIAGNOSTICS_ENABLED: "true";
	SESSION_SECRET: string;
	AI_CLIENT_TOKEN_SECRET: string;
	DIRECTORY_ROUTING_SECRET: string;
	IDENTITY_MAIL_ENCRYPTION_KEY: string;
	IDENTITY_RESET_TOKEN_KEY: string;
	MAIL_PROVIDER_API_KEY: string;
	PROVIDER_IDEMPOTENCY_KEY: string;
	USER_DATA: DurableObjectNamespace /* UserDataDurableObject from tanstack-start-template-state */;
	IDENTITY_DIRECTORY: DurableObjectNamespace /* IdentityDirectoryDurableObject from tanstack-start-template-state */;
}
declare namespace Cloudflare {
	interface GlobalProps {
		mainModule: typeof import("./app/server.cloudflare");
	}
	interface Env extends __BaseEnv_Env {}
}
interface Env extends __BaseEnv_Env {}
type StringifyValues<EnvType extends Record<string, unknown>> = {
	[Binding in keyof EnvType]: EnvType[Binding] extends string ? EnvType[Binding] : string;
};
declare namespace NodeJS {
	interface ProcessEnv extends StringifyValues<Pick<Cloudflare.Env, "APP_URL" | "DIAGNOSTICS_ENABLED" | "SESSION_SECRET" | "AI_CLIENT_TOKEN_SECRET" | "DIRECTORY_ROUTING_SECRET" | "IDENTITY_MAIL_ENCRYPTION_KEY" | "IDENTITY_RESET_TOKEN_KEY" | "MAIL_PROVIDER_API_KEY" | "PROVIDER_IDEMPOTENCY_KEY">> {}
}

Generating runtime types...

Runtime types generated.


✨ Types written to worker-configuration.d.ts

📖 Read about runtime types
https://developers.cloudflare.com/workers/languages/typescript/#generate-types
📣 Remember to rerun 'wrangler types' after you change your wrangler.toml file.


 ⛅️ wrangler 4.114.0 (update available 4.127.1)
───────────────────────────────────────────────
Generating project types...

interface __BaseEnv_StateEnv {
	EVENTS_QUEUE: Queue;
	SESSION_SECRET: string;
	AI_CLIENT_TOKEN_SECRET: string;
	DIRECTORY_ROUTING_SECRET: string;
	IDENTITY_MAIL_ENCRYPTION_KEY: string;
	IDENTITY_RESET_TOKEN_KEY: string;
	MAIL_PROVIDER_API_KEY: string;
	PROVIDER_IDEMPOTENCY_KEY: string;
}
declare namespace Cloudflare {
	interface GlobalProps {
		mainModule: typeof import("./app/worker/cloudflare/state");
		durableNamespaces: "UserDataDurableObject" | "IdentityDirectoryDurableObject";
	}
	interface Env extends __BaseEnv_StateEnv {}
}
interface StateEnv extends __BaseEnv_StateEnv {}
type StringifyValues<EnvType extends Record<string, unknown>> = {
	[Binding in keyof EnvType]: EnvType[Binding] extends string ? EnvType[Binding] : string;
};
declare namespace NodeJS {
	interface ProcessEnv extends StringifyValues<Pick<Cloudflare.Env, "SESSION_SECRET" | "AI_CLIENT_TOKEN_SECRET" | "DIRECTORY_ROUTING_SECRET" | "IDENTITY_MAIL_ENCRYPTION_KEY" | "IDENTITY_RESET_TOKEN_KEY" | "MAIL_PROVIDER_API_KEY" | "PROVIDER_IDEMPOTENCY_KEY">> {}
}


✨ Types written to worker-configuration.state.d.ts

📣 Remember to rerun 'wrangler types' after you change your wrangler.toml file.
```

### `pnpm typecheck`
- 終了コード: 0
- 出力:
```
$ tsgo && pnpm -r typecheck
Scope: 3 of 4 workspace projects
packages/core typecheck$ tsgo
infra/cloudflare/pulumi typecheck$ tsc --noEmit
packages/core typecheck: Done
infra/cloudflare/pulumi typecheck: Done
apps/web typecheck$ tsgo && tsgo -p tsconfig.state.json
apps/web typecheck: Done
```

### `pnpm lint`
- 終了コード: 0
- 出力:
```
$ biome lint
Checked 310 files in 335ms. No fixes applied.
```

### `pnpm format:check`
- 終了コード: 0
- 出力:
```
$ biome format
Checked 329 files in 61ms. No fixes applied.
```

### `pnpm test`
- 終了コード: 0
- 出力:
```
$ pnpm test:unit && pnpm test:integration
$ vitest run

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog


 Test Files  58 passed (58)
      Tests  1283 passed (1283)
   Start at  17:55:36
   Duration  2.43s (transform 2.27s, setup 0ms, import 5.35s, tests 1.48s, environment 6ms)

$ pnpm test:integration:cf
$ vitest run --config vitest.config.integration.ts

 RUN  v4.1.10 /Users/hikaru/github.com/tuanemuy/fog


 Test Files  33 passed (33)
      Tests  490 passed (490)
   Start at  17:55:40
   Duration  8.40s (transform 3.24s, setup 161ms, import 15.72s, tests 13.48s, environment 3ms)
```

## 観測のまとめ

| コマンド | 終了コード | 観測した結果 |
|---|---|---|
| `pnpm --filter @repo/web cf:types` | 0 | `worker-configuration.d.ts` および `worker-configuration.state.d.ts` に型が書き込まれた |
| `pnpm typecheck` | 0 | `packages/core typecheck: Done` / `infra/cloudflare/pulumi typecheck: Done` / `apps/web typecheck: Done` |
| `pnpm lint` | 0 | `Checked 310 files in 335ms. No fixes applied.` |
| `pnpm format:check` | 0 | `Checked 329 files in 61ms. No fixes applied.` |
| `pnpm test` | 0 | unit: `Test Files 58 passed (58)` / `Tests 1283 passed (1283)`、integration: `Test Files 33 passed (33)` / `Tests 490 passed (490)` |

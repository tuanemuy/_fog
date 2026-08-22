import { cloudflareTest } from "@cloudflare/vitest-pool-workers";
import { defineConfig } from "vitest/config";

// Durable Object integration project.
//
// `main` points at a test entry that re-exports both Durable Object
// classes and hosts the queue handlers, so `runInDurableObject` and
// `createMessageBatch` address the same instances the bindings do.
export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  plugins: [
    cloudflareTest({
      main: "packages/core/src/adapters/cloudflare/__tests__/testWorker.ts",
      miniflare: {
        compatibilityDate: "2026-05-01",
        compatibilityFlags: ["nodejs_compat"],
        // `useSQLite` mirrors `new_sqlite_classes` in
        // `wrangler.state.toml`. Without it the classes get the key-value
        // backend and `ctx.storage.sql` is unavailable.
        durableObjects: {
          USER_DATA: {
            className: "UserDataDurableObject",
            useSQLite: true,
          },
          IDENTITY_DIRECTORY: {
            className: "IdentityDirectoryDurableObject",
            useSQLite: true,
          },
        },
        queueProducers: {
          EVENTS_QUEUE: "tanstack-start-template-events",
        },
        // Mirrors the request Worker's config so the disposition of a
        // batch in tests matches what real queues would produce.
        //
        // The values are literals rather than reads of
        // `DELIVERY_TUNING_DEFAULTS`: Vitest loads this config through
        // Node's strip-only TypeScript support, which rejects the
        // parameter properties `CodedError` uses, so importing the
        // tuning module here fails to load at all. `wranglerConfig.test.ts`
        // parses this block instead and pins every value below against
        // the declared tuning and the wrangler config.
        queueConsumers: {
          "tanstack-start-template-events": {
            maxBatchSize: 25,
            maxBatchTimeout: 30,
            maxRetries: 3,
            deadLetterQueue: "tanstack-start-template-events-dlq",
          },
          "tanstack-start-template-events-dlq": {
            maxBatchSize: 25,
            maxBatchTimeout: 30,
            maxRetries: 1,
          },
        },
        bindings: {
          // The provider-idempotency derivation key is a state-Worker
          // secret; the tests need a value, not the real one.
          PROVIDER_IDEMPOTENCY_KEY: "test-provider-idempotency-key",
        },
      },
    }),
  ],
  test: {
    name: "durable-objects",
    include: [
      "packages/core/src/adapters/cloudflare/**/*.integration.test.ts",
      "apps/web/app/worker/cloudflare/**/*.integration.test.ts",
    ],
    exclude: ["**/node_modules/**", "**/dist/**", "**/.direnv/**"],
  },
});

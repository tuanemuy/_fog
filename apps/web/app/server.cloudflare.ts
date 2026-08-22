// `node:async_hooks` lives only here (not in `di/serverCloudflare.ts`) so
// the import does not leak into the client bundle through server-fn
// dynamic imports traced by vite.
import { AsyncLocalStorage } from "node:async_hooks";
import type { ExecutionContext, MessageBatch } from "@cloudflare/workers-types";
import {
  callDurableObject,
  DIRECTORY_LOCATOR,
  selectDurableObjectStub,
} from "@repo/core/adapters/cloudflare/doStubs";
import type { OutboxQueueMessage } from "@repo/core/adapters/cloudflare/queueMessage";
import { installContainerStore } from "@repo/core/application/di/containerStore";
import {
  createQueueContainer,
  createRequestContainer,
  readRequestServerConfig,
  type ServerEnv,
} from "@repo/core/application/di/serverCloudflare";
import type { RequestContainer } from "@repo/core/application/di/types";
import { ConsoleLogger } from "@repo/core/application/ports/logger";
import { default as defaultEntry } from "@tanstack/react-start/server-entry";
import {
  handleQueueBatch,
  loggableCause,
} from "./worker/cloudflare/queueHandlers";

// SSR and RSC are separate module graphs in the same isolate; pin the
// ALS on `globalThis` (and on `import.meta.hot.data` for HMR) so both
// resolve the same store.
const ALS_SYMBOL: unique symbol = Symbol.for(
  "@tanstack-start-template/request-als",
) as never;
type AlsHotData = { als?: AsyncLocalStorage<RequestContainer> };
type AlsGlobalSlot = { [ALS_SYMBOL]?: AsyncLocalStorage<RequestContainer> };
const alsHotData: AlsHotData = (import.meta.hot?.data ?? {}) as AlsHotData;
const alsGlobal = globalThis as unknown as AlsGlobalSlot;
const storage =
  alsGlobal[ALS_SYMBOL] ??
  alsHotData.als ??
  new AsyncLocalStorage<RequestContainer>();
alsGlobal[ALS_SYMBOL] = storage;
if (import.meta.hot) {
  (import.meta.hot.data as AlsHotData).als = storage;
}
installContainerStore({ getStore: () => storage.getStore() });

export type AppEnv = ServerEnv;

const DIAGNOSTIC_PATH = "/__diagnostics/schema-version";
const DEFAULT_DIAGNOSTIC_LOCATOR = "dir:g1:b0";

/**
 * A single round trip from the request Worker into a Durable Object,
 * registered in dev and preview only (`DIAGNOSTICS_ENABLED` is declared
 * in the local wrangler config and in no deployed stage).
 *
 * **This exists because a top page responding proves nothing about the
 * cross-Worker binding.** The Vite Cloudflare plugin resolves
 * `durable_objects.bindings[].script_name` against the *name* of another
 * Worker and, when nothing matches, does nothing at all — the mismatch
 * raises no error at config load and stays invisible until a DO stub is
 * actually called. The top page never calls one.
 *
 * It goes through the stub-selection adapter, so what it exercises is the
 * binding under test rather than a substitute. It calls the
 * `read-schema-version` diagnostic, which does not pass the schema gate
 * and writes no row, so it is safe against an uninitialised DO — and it
 * opens nothing the operator maintenance entries closed, whose reach is
 * those entries and not the two diagnostics.
 *
 * **The locator is validated at this boundary and only bucket locators
 * pass.** `schemaVersion` distinguishes an initialised Durable Object
 * from an untouched one, so accepting the other locator shape — a
 * `userId` — would answer whether an account holds data.
 *
 * **Kept permanently.** It is the regression gate for the boot failure
 * this Issue fixed; removing it would mean the next config change had to
 * rediscover the same `script_name` drift by hand.
 */
async function handleDiagnostic(
  request: Request,
  env: AppEnv,
): Promise<Response | null> {
  if (env.DIAGNOSTICS_ENABLED !== "true") return null;
  const url = new URL(request.url);
  if (url.pathname !== DIAGNOSTIC_PATH) return null;

  const locator = url.searchParams.get("locator") ?? DEFAULT_DIAGNOSTIC_LOCATOR;
  if (!DIRECTORY_LOCATOR.test(locator)) {
    return Response.json(
      { error: "locator must address an Identity Directory bucket" },
      { status: 400 },
    );
  }
  const stub = selectDurableObjectStub(
    { USER_DATA: env.USER_DATA, IDENTITY_DIRECTORY: env.IDENTITY_DIRECTORY },
    locator,
  );
  const result = await callDurableObject(() => stub.readSchemaVersion());
  return Response.json({ locator, schemaVersion: result.schemaVersion });
}

export default {
  async fetch(
    request: Request,
    env: AppEnv,
    _ctx: ExecutionContext,
  ): Promise<Response> {
    const diagnostic = await handleDiagnostic(request, env);
    if (diagnostic) return diagnostic;

    const container = createRequestContainer(readRequestServerConfig(env));
    return storage.run(container, async () => defaultEntry.fetch(request));
  },

  /**
   * The queue consumers live in the request Worker. What the Outbox
   * classification asks is who owns a delivery's completion — the queue's
   * retry and its DLQ — not which Worker the consumer runs in.
   *
   * **Building the container is inside the boundary too.** It runs the
   * delivery-tuning validation, which throws on a configuration the
   * declared values cannot satisfy — and a throw out of `queue()` is the
   * one thing the consumers' own catches exist to prevent. There is no
   * container yet at that point, so the fallback is the batch-wide retry
   * and a log through the default logger; the failure is deterministic, so
   * what the retry buys is an operator-visible record rather than a
   * different outcome.
   */
  async queue(
    batch: MessageBatch<OutboxQueueMessage>,
    env: AppEnv,
    _ctx: ExecutionContext,
  ): Promise<void> {
    try {
      await handleQueueBatch(batch, createQueueContainer(env));
    } catch (error) {
      ConsoleLogger.error("Queue batch could not be handled", {
        cause: loggableCause(error),
      });
      batch.retryAll();
    }
  },
};

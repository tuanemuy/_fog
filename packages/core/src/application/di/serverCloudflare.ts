import type { D1Database } from "@cloudflare/workers-types";
import type { DurableObjectBindings } from "@repo/core/adapters/cloudflare/doStubs";
import type { IdentityDirectoryDurableObject } from "@repo/core/adapters/cloudflare/identityDirectoryDurableObject";
import type { UserDataDurableObject } from "@repo/core/adapters/cloudflare/userDataDurableObject";
import { createConsoleMailSender } from "@repo/core/adapters/console/mailSender";
import { getDatabase } from "@repo/core/adapters/d1/client";
import { D1UnitOfWorkProvider } from "@repo/core/adapters/d1/unitOfWork";
import { createHmacSessionCodec } from "@repo/core/adapters/webcrypto/hmacSessionCodec";
import { createPbkdf2PasswordHasher } from "@repo/core/adapters/webcrypto/pbkdf2PasswordHasher";
import { content } from "@repo/core/config";
import type { MailSender } from "@repo/core/domain/identity/ports/mailSender";
import { createDeliveryTuning, type DeliveryTuning } from "../delivery/tuning";
import { SystemClock } from "../ports/clock";
import { UuidV7Generator } from "../ports/idGenerator";
import { ConsoleLogger } from "../ports/logger";
import { type RequestSecrets, requireSessionSecret } from "./secrets";
import type { AppConfig, RequestContainer, SharedDeps } from "./types";

export {
  type ContainerStore,
  installContainerStore,
} from "./containerStore";
export type { AppConfig, RequestContainer, SharedDeps } from "./types";

/**
 * Container for the `queue()` handlers — the mail consumer and the DLQ
 * handler, both hosted in the request Worker.
 *
 * It carries no repository and no unit of work: a consumer makes no
 * business judgement, so there is no aggregate for it to mutate. What it
 * needs is the Durable Object bindings (to call the send-materials RPC)
 * and the mail provider adapter.
 *
 * **`tuning` is held so that building the container checks the declared
 * operating values, and neither handler reads it.** The constraints on
 * those values are enforced at construction, and this is one of the two
 * places construction happens.
 *
 * There is deliberately no processed-events store on it. Idempotency is
 * declared per consumer, and this one keeps no key at all.
 *
 * It lives in this composition root rather than in `di/types.ts` because
 * `bindings` is a Cloudflare namespace type: the layer-neutral container
 * module stays free of platform types, and only the entry point that
 * already names the platform carries them.
 */
export type QueueContainer = SharedDeps &
  Readonly<{
    tuning: DeliveryTuning;
    bindings: DurableObjectBindings;
    mailSender: MailSender;
  }>;

/**
 * Request-path config: extends `AppConfig` (SSR head/meta) with the
 * runtime bindings the request container needs to construct its UoW.
 */
export type RequestServerConfig = AppConfig &
  Readonly<{
    binding: D1Database;
    secrets: RequestSecrets;
  }>;

/**
 * Bindings of the **request Worker**.
 *
 * It serves HTTP, does the CPU-bound work, and hosts the queue consumers
 * and the DLQ handler in its `queue()` handler; the Durable Object
 * classes live in the state Worker and are reached through these two
 * namespace bindings, whose `script_name` names that Worker.
 *
 * The mail provider's secret is a request-Worker secret because the
 * consumer lives here. The provider-idempotency derivation key is not:
 * it belongs to the state Worker and never leaves the Durable Object.
 */
export type ServerEnv = Readonly<{
  DB: D1Database;
  APP_URL: string;
  USER_DATA: DurableObjectNamespace<UserDataDurableObject>;
  IDENTITY_DIRECTORY: DurableObjectNamespace<IdentityDirectoryDurableObject>;
  // Delivered as a wrangler secret (`wrangler secret put` / `.dev.vars`),
  // never as a `[vars]` entry.
  SESSION_SECRET?: string;
  MAIL_PROVIDER_API_KEY?: string;
  DIRECTORY_ROUTING_SECRET?: string;
  // Registered as a `[vars]` entry in the local config only, so the
  // diagnostic route exists in dev / preview and in no deployed stage.
  DIAGNOSTICS_ENABLED?: string;
}>;

export function readRequestServerConfig(env: ServerEnv): RequestServerConfig {
  return {
    ...content,
    appUrl: env.APP_URL,
    binding: env.DB,
    secrets: { sessionSecret: requireSessionSecret(env.SESSION_SECRET) },
  };
}

function buildSharedDeps(): SharedDeps {
  return {
    clock: SystemClock,
    idGenerator: UuidV7Generator,
    logger: ConsoleLogger,
  };
}

/**
 * Build the request-scoped container.
 *
 * `unitOfWorkProvider` is still the transitional D1 provider: the
 * identity usecases have not moved into the User Data DO yet (#64).
 */
export function createRequestContainer(
  config: RequestServerConfig,
): RequestContainer {
  const db = getDatabase(config.binding);
  const { binding: _binding, secrets, ...appConfig } = config;
  return {
    ...buildSharedDeps(),
    config: appConfig satisfies AppConfig,
    unitOfWorkProvider: new D1UnitOfWorkProvider(db, UuidV7Generator),
    passwordHasher: createPbkdf2PasswordHasher(),
    sessionCodec: createHmacSessionCodec({
      secret: secrets.sessionSecret,
    }),
  };
}

/**
 * Build the container the `queue()` handlers use.
 *
 * **This is one of the two places the delivery tuning is constructed, and
 * construction is where its constraints are checked.** Doing it at module
 * scope would make a violated constraint a top-level throw in the built
 * Worker and stop it from booting at all; doing it here means the failure
 * surfaces on the path that needs the values.
 *
 * The consumers hold no repositories and no unit of work: every business
 * judgement about a delivery is made inside the emitting Durable Object.
 */
export function createQueueContainer(env: ServerEnv): QueueContainer {
  return {
    ...buildSharedDeps(),
    tuning: createDeliveryTuning(),
    bindings: {
      USER_DATA: env.USER_DATA,
      IDENTITY_DIRECTORY: env.IDENTITY_DIRECTORY,
    },
    mailSender: createConsoleMailSender(ConsoleLogger),
  };
}

export type { DeliveryTuning };

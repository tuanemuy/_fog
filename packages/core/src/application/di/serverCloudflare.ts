import type { D1Database } from "@cloudflare/workers-types";
import type { DurableObjectBindings } from "@repo/core/adapters/cloudflare/doStubs";
import type { IdentityDirectoryDurableObject } from "@repo/core/adapters/cloudflare/identityDirectoryDurableObject";
import { createIdentityGateway } from "@repo/core/adapters/cloudflare/identityGateway";
import { createKnowledgeGateway } from "@repo/core/adapters/cloudflare/knowledgeGateway";
import { createMemoGateway } from "@repo/core/adapters/cloudflare/memoGateway";
import type { UserDataDurableObject } from "@repo/core/adapters/cloudflare/userDataDurableObject";
import { createConsoleMailSender } from "@repo/core/adapters/console/mailSender";
import { createHmacSessionCodec } from "@repo/core/adapters/webcrypto/hmacSessionCodec";
import { createPbkdf2PasswordHasher } from "@repo/core/adapters/webcrypto/pbkdf2PasswordHasher";
import { content } from "@repo/core/config";
import type { MailSender } from "@repo/core/domain/identity/ports/mailSender";
import { createDeliveryTuning, type DeliveryTuning } from "../delivery/tuning";
import { createIdentityTuning } from "../identity/tuning";
import { SystemClock } from "../ports/clock";
import { UuidV7Generator } from "../ports/idGenerator";
import { ConsoleLogger } from "../ports/logger";
import {
  type RequestSecrets,
  requireDirectoryRoutingKeyring,
  requireSessionSecret,
} from "./secrets";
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
 * runtime bindings and secrets the request container is built from.
 *
 * `bindings` carries the two Durable Object namespaces because the
 * identity gateway reaches both — the directory bucket a credential
 * routes to, and the user's own object. It is a platform type, which is
 * why this shape lives in the composition root and not in `di/types.ts`.
 */
export type RequestServerConfig = AppConfig &
  Readonly<{
    bindings: DurableObjectBindings;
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
  // No request path reads this binding any more; it stays because
  // dropping it also rewrites the Pulumi resources and the wrangler
  // renderer, and retiring the D1 adapter is a change of its own.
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
    bindings: {
      USER_DATA: env.USER_DATA,
      IDENTITY_DIRECTORY: env.IDENTITY_DIRECTORY,
    },
    secrets: {
      sessionSecret: requireSessionSecret(env.SESSION_SECRET),
      directoryRoutingKeyring: requireDirectoryRoutingKeyring(
        env.DIRECTORY_ROUTING_SECRET,
      ),
    },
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
 * **The tuning is constructed here, and construction is where its
 * constraints are checked** — the same rule the delivery tuning follows,
 * and for the same reason: at module scope a violated constraint would
 * stop the Worker from booting instead of surfacing on the path that
 * needs the values.
 */
export function createRequestContainer(
  config: RequestServerConfig,
): RequestContainer {
  const { bindings: _bindings, secrets, ...appConfig } = config;
  return {
    ...buildSharedDeps(),
    config: appConfig satisfies AppConfig,
    identityGateway: createIdentityGateway(
      config.bindings,
      secrets.directoryRoutingKeyring,
    ),
    identityTuning: createIdentityTuning(),
    memoGateway: createMemoGateway(config.bindings),
    knowledgeGateway: createKnowledgeGateway(config.bindings),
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

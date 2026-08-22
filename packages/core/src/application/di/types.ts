/**
 * Layer-neutral container types, shared by every entry point.
 *
 * A container whose shape names a platform type belongs to that
 * platform's composition root (`di/serverCloudflare.ts`), not here: this
 * module is imported by presentation and application code alike, so a
 * binding type leaking in would put a runtime dependency on all of them.
 */
import type { PasswordHasher } from "@repo/core/domain/identity/ports/passwordHasher";
import type { LegacyUnitOfWorkProvider } from "../execution/legacyUnitOfWork";
import type { Clock } from "../ports/clock";
import type { IdGenerator } from "../ports/idGenerator";
import type { Logger } from "../ports/logger";
import type { SessionCodec } from "../ports/sessionCodec";

export type AppConfig = Readonly<{
  appUrl: string;
  siteName: string;
  defaultTitle: string;
  defaultDescription: string;
  twitterHandle?: string;
  themeColor: string;
}>;

/**
 * Cross-cutting deterministic deps shared between request and worker
 * containers. Held as ports so domain / application code stays free of
 * ambient time, id generation, and IO sinks.
 */
export type SharedDeps = Readonly<{
  clock: Clock;
  idGenerator: IdGenerator;
  logger: Logger;
}>;

/**
 * Request-path container. Provided to usecases that mutate aggregates
 * (which must run inside `unitOfWorkProvider.run`) and to the
 * presentation layer for SSR head/meta via `config`.
 *
 * `unitOfWorkProvider` is the **transitional** D1 provider
 * (`LegacyUnitOfWorkProvider`), which the identity usecases still run
 * on; it disappears with the D1 `users` path in #64. Domain events do
 * not travel through it — `outbox_events` lives in the emitting Durable
 * Object and its only write path is the canonical context's
 * `enqueueEvent`.
 *
 * Repositories stay off the container: the UoW context is their single
 * point of issue, which is what keeps every aggregate access inside a
 * unit of work. `passwordHasher` is a deliberate exception to that rule
 * — it is a domain port but not a repository, it touches no storage, and
 * spec/usecases/identity.md requires hashing to happen *before* the unit
 * of work opens so a CPU-bound derivation never sits inside a
 * transaction.
 *
 * `sessionCodec` is for the presentation layer only — usecases are handed
 * `UsecaseContainer`, which omits it. The session secret itself is not on
 * the container at all: it is consumed while constructing the codec.
 */
export type RequestContainer = SharedDeps &
  Readonly<{
    config: AppConfig;
    unitOfWorkProvider: LegacyUnitOfWorkProvider;
    passwordHasher: PasswordHasher;
    sessionCodec: SessionCodec;
  }>;

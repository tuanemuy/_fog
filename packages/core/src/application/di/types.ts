/**
 * Layer-neutral container types, shared by every entry point.
 *
 * A container whose shape names a platform type belongs to that
 * platform's composition root (`di/serverCloudflare.ts`), not here: this
 * module is imported by presentation and application code alike, so a
 * binding type leaking in would put a runtime dependency on all of them.
 */
import type { PasswordHasher } from "@repo/core/domain/identity/ports/passwordHasher";
import type { IdentityGateway } from "../identity/gateway";
import type { IdentityTuning } from "../identity/tuning";
import type { KnowledgeGateway } from "../knowledge/gateway";
import type { MemoGateway } from "../memo/gateway";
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
 * Request-path container, handed to usecases and — for SSR head/meta via
 * `config` — to the presentation layer.
 *
 * **No unit of work.** The transaction scope is a Durable Object, and the
 * request path cannot open one: it calls in, and the object runs the unit
 * of work on the far side. `identityGateway` / `memoGateway` /
 * `knowledgeGateway` are those calls, and they are the only route from a
 * usecase to stored state.
 * Repositories stay off the container for the same reason: the UoW
 * context is their single point of issue, and that context exists inside
 * the object.
 *
 * `passwordHasher` is a deliberate exception — a domain port that is not a
 * repository, touches no storage, and must run *before* any transaction
 * opens so a CPU-bound derivation never sits inside one.
 *
 * `identityTuning` carries the operating values the identity usecases
 * read; a usecase reads such a value from here and never from a literal.
 *
 * `sessionCodec` is for the presentation layer only — usecases are handed
 * `UsecaseContainer`, which omits it. The session secret itself is not on
 * the container at all: it is consumed while constructing the codec.
 */
export type RequestContainer = SharedDeps &
  Readonly<{
    config: AppConfig;
    identityGateway: IdentityGateway;
    identityTuning: IdentityTuning;
    memoGateway: MemoGateway;
    knowledgeGateway: KnowledgeGateway;
    passwordHasher: PasswordHasher;
    sessionCodec: SessionCodec;
  }>;

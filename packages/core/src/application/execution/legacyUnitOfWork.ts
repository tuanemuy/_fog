import type { UserRepository } from "@repo/core/domain/identity/ports/userRepository";

/**
 * Transitional, asynchronous unit-of-work contract for the D1 era.
 *
 * **This is not the canonical contract.** The canonical one lives in
 * `./unitOfWork.ts`, is synchronous, and type-rejects `async` callbacks;
 * D1 has no interactive transactions and cannot implement it. Keeping the
 * two under different names is what stops the D1 provider from claiming
 * to satisfy a guarantee it structurally cannot.
 *
 * **Limit, stated deliberately:** while this contract exists, the
 * identity usecases that run on it (`registerWithPassword` /
 * `loginWithPassword` / `logout` / `getCurrentUser`) do not get the "no
 * `await` inside a transaction" guarantee — they get D1's deferred-batch
 * approximation of it.
 *
 * It is deleted together with the D1 `users` path when those usecases
 * move into the User Data DO (#64). Nothing else may import it.
 *
 * The event-collection method that used to sit on this context is gone:
 * `outbox_events` lives in the emitting Durable Object now, and the only
 * write path into it is the canonical context's `enqueueEvent`.
 */
export interface LegacyUnitOfWorkContext {
  userRepository: UserRepository;
}

export interface LegacyUnitOfWorkProvider {
  run<T>(fn: (ctx: LegacyUnitOfWorkContext) => Promise<T>): Promise<T>;
}

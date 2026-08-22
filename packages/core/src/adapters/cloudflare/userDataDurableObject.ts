import type { UserDataUnitOfWorkContext } from "@repo/core/application/execution/unitOfWork";
import { SystemClock } from "@repo/core/application/ports/clock";
import { UuidV7Generator } from "@repo/core/application/ports/idGenerator";
import { ConsoleLogger } from "@repo/core/application/ports/logger";
import {
  AsyncWorkDurableObject,
  type StateWorkerEnv,
} from "./durableObjectBase";
import { USER_DATA_MIGRATION_PLAN } from "./schema/userData";
import { UserDataUnitOfWorkProvider } from "./unitOfWork";

/**
 * One user's data, in one Durable Object.
 *
 * **`allowInitialize` is `false`.** The initialisation branch of the
 * schema gate may be run by `initialize-account` (#64) and nothing else —
 * that is the whole of it. Keeping the branch closed is what stops a
 * correctly signed session for a `userId` that does not exist, or a
 * recovery pass addressing an uninitialised DO, from creating an **empty**
 * DO — one holding every table and `_meta` but no account row. An empty
 * DO cannot be reached from `list-bucket-user-ids` and its internal id
 * cannot be turned back into a `userId`, so it can be neither reclaimed
 * nor found.
 *
 * Zero event types are defined for this DO class. It carries
 * `outbox_events` and the relay all the same, because what is placed on
 * both classes is the table and the machinery, not the event types.
 */
export class UserDataDurableObject extends AsyncWorkDurableObject<UserDataUnitOfWorkContext> {
  constructor(ctx: DurableObjectState, env: StateWorkerEnv) {
    super(ctx, env, {
      plan: USER_DATA_MIGRATION_PLAN,
      allowInitialize: false,
      clock: SystemClock,
      idGenerator: UuidV7Generator,
      logger: ConsoleLogger,
    });
  }

  protected override createUnitOfWorkProvider(): UserDataUnitOfWorkProvider {
    return new UserDataUnitOfWorkProvider(
      this.ctx.storage,
      this.config.clock,
      this.config.idGenerator,
    );
  }
}

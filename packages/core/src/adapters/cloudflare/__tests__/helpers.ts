import { env, runInDurableObject } from "cloudflare:test";
import type { IdentityDirectoryDurableObject } from "../identityDirectoryDurableObject";
import { runMigrationGate } from "../migrationGate";
import { IDENTITY_DIRECTORY_MIGRATION_PLAN } from "../schema/identityDirectory";
import { USER_DATA_MIGRATION_PLAN } from "../schema/userData";
import type { UserDataDurableObject } from "../userDataDurableObject";

// Each test addresses a fresh locator instead of resetting shared state:
// a Durable Object is identified by its name, so a new name is a new,
// empty object.
let counter = 0;
function nextSuffix(): number {
  counter += 1;
  return counter;
}
export const nextUserId = (): string => `user-${nextSuffix()}`;
export const nextBucket = (): string => `dir:g1:b${nextSuffix()}`;

export function userDataStub(
  userId: string,
): DurableObjectStub<UserDataDurableObject> {
  return env.USER_DATA.get(env.USER_DATA.idFromName(userId));
}

export function identityStub(
  locator: string,
): DurableObjectStub<IdentityDirectoryDurableObject> {
  return env.IDENTITY_DIRECTORY.get(env.IDENTITY_DIRECTORY.idFromName(locator));
}

/**
 * Initialises a User Data DO by driving the gate directly.
 *
 * There is deliberately no RPC that does this: the initialisation branch
 * belongs to `initialize-account` alone, and adding a test-only entry to
 * the RPC surface would dissolve exactly the structural guarantee the
 * restriction exists for. Tests therefore reach the gate function itself.
 */
export async function initialiseUserData(
  userId: string,
): Promise<DurableObjectStub<UserDataDurableObject>> {
  const stub = userDataStub(userId);
  await runInDurableObject(stub, (_instance, state) => {
    runMigrationGate({
      storage: state.storage,
      plan: USER_DATA_MIGRATION_PLAN,
      selfLocator: userId,
      allowInitialize: true,
      now: Date.now(),
    });
  });
  return stub;
}

/**
 * Initialises an Identity Directory bucket the way production does — any
 * entry initialises it, because the restriction on the initialisation
 * branch applies to the User Data DO alone.
 */
export async function initialiseBucket(
  locator: string,
): Promise<DurableObjectStub<IdentityDirectoryDurableObject>> {
  const stub = identityStub(locator);
  await runInDurableObject(stub, (_instance, state) => {
    runMigrationGate({
      storage: state.storage,
      plan: IDENTITY_DIRECTORY_MIGRATION_PLAN,
      selfLocator: locator,
      allowInitialize: true,
      now: Date.now(),
    });
  });
  return stub;
}

// `runInDurableObject` types its instance parameter as
// `DurableObject<Cloudflare.Env>`, and these classes are generic over the
// **state Worker's** bindings instead — that is the whole of the
// mismatch. Inference through `DurableObjectStub<T>` does not recover the
// class either, so the callbacks would see the base-class union and none
// of the entries under test. These two wrappers restore the class type in
// one place rather than at every call site.
function inDurableObject<TInstance, R>(
  stub: DurableObjectStub<never>,
  fn: (instance: TInstance, state: DurableObjectState) => R | Promise<R>,
): Promise<R> {
  return runInDurableObject(
    stub as unknown as DurableObjectStub,
    (instance, state) => fn(instance as unknown as TInstance, state),
  );
}

export function inUserData<R>(
  stub: DurableObjectStub<UserDataDurableObject>,
  fn: (
    instance: UserDataDurableObject,
    state: DurableObjectState,
  ) => R | Promise<R>,
): Promise<R> {
  return inDurableObject<UserDataDurableObject, R>(
    stub as unknown as DurableObjectStub<never>,
    fn,
  );
}

export function inIdentityDirectory<R>(
  stub: DurableObjectStub<IdentityDirectoryDurableObject>,
  fn: (
    instance: IdentityDirectoryDurableObject,
    state: DurableObjectState,
  ) => R | Promise<R>,
): Promise<R> {
  return inDurableObject<IdentityDirectoryDurableObject, R>(
    stub as unknown as DurableObjectStub<never>,
    fn,
  );
}

/** Runs a unit of work through the production seams on the DO base class. */
export type UnitOfWorkSeam<TCtx> = {
  runUnitOfWork<T>(
    fn: (ctx: TCtx) => T extends Promise<unknown> ? never : T,
  ): Promise<T>;
  /**
   * The seam that may bring an object into existence. Reached directly
   * because the only production caller is `initialize-account`, and the
   * property under test is what happens when its body fails.
   */
  runInitializingUnitOfWork<T>(
    fn: (ctx: TCtx) => T extends Promise<unknown> ? never : T,
  ): Promise<T>;
};

export function seamOf<TCtx>(instance: unknown): UnitOfWorkSeam<TCtx> {
  return instance as UnitOfWorkSeam<TCtx>;
}

export function countRows(
  storage: DurableObjectStorage,
  table: string,
): number {
  return (
    storage.sql
      .exec<{ n: number }>(`SELECT count(*) AS n FROM ${table}`)
      .toArray()[0]?.n ?? 0
  );
}

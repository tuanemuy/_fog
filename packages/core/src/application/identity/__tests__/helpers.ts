import { env, runInDurableObject } from "cloudflare:test";
import {
  activeKey,
  createMappingKeyring,
  INITIAL_DIRECTORY_BUCKET_COUNT,
  INITIAL_KEY_GENERATION,
  type MappingKeyring,
} from "@repo/core/adapters/cloudflare/crypto/keyring";
import {
  bucketLocatorOf,
  deriveLocator,
} from "@repo/core/adapters/cloudflare/crypto/locatorDerivation";
import { createIdentityGateway } from "@repo/core/adapters/cloudflare/identityGateway";
import { createKnowledgeGateway } from "@repo/core/adapters/cloudflare/knowledgeGateway";
import { createMemoGateway } from "@repo/core/adapters/cloudflare/memoGateway";
import type { RequestContainer } from "@repo/core/application/di/types";
import { createIdentityTuning } from "@repo/core/application/identity/tuning";
import { SystemClock } from "@repo/core/application/ports/clock";
import { UuidV7Generator } from "@repo/core/application/ports/idGenerator";
import { ConsoleLogger } from "@repo/core/application/ports/logger";
import { content } from "@repo/core/config";
import { Email } from "@repo/core/domain/identity/valueObject";
import { FakePasswordHasher } from "../../__tests__/fakes";
import { registerWithPassword } from "../registerWithPassword";

export const PASSWORD = "password123";

/**
 * The routing keyring these suites derive with.
 *
 * A literal rather than a binding: the mapping key belongs to the request
 * Worker, and these suites *are* the request side. What matters is that
 * one value is used both by the container under test and by the seeding
 * helpers below, or the two would address different buckets.
 */
export const ROUTING_KEYRING: MappingKeyring = createMappingKeyring([
  {
    role: "active",
    generation: INITIAL_KEY_GENERATION,
    key: "test-directory-routing-secret-0123456789",
    bucketCount: INITIAL_DIRECTORY_BUCKET_COUNT,
  },
]);

const BINDINGS = {
  USER_DATA: env.USER_DATA,
  IDENTITY_DIRECTORY: env.IDENTITY_DIRECTORY,
};

/**
 * A production-equivalent request container wired to the two Durable
 * Object bindings.
 *
 * The hasher is the cheap fake, on the standing rule that a real key
 * derivation per registration is not what these suites are measuring.
 * The session codec is a tripwire: no identity usecase touches it — that
 * is the presentation layer's.
 */
export function createTestContainer(
  overrides: Partial<RequestContainer> = {},
): RequestContainer {
  return {
    config: { ...content, appUrl: "http://localhost:3000" },
    identityGateway: createIdentityGateway(BINDINGS, ROUTING_KEYRING),
    identityTuning: createIdentityTuning(),
    memoGateway: createMemoGateway(BINDINGS),
    knowledgeGateway: createKnowledgeGateway(BINDINGS),
    passwordHasher: new FakePasswordHasher(),
    sessionCodec: {
      issue: async () => {
        throw new Error("a usecase must not issue a session");
      },
      verify: async () => {
        throw new Error("a usecase must not verify a session");
      },
    },
    clock: SystemClock,
    idGenerator: UuidV7Generator,
    logger: ConsoleLogger,
    ...overrides,
  };
}

// Buckets are shared across every suite in the isolate — the bucket is a
// function of the address — so an address reused between two tests would
// have them writing the same row. This prefix makes each module load
// produce its own addresses.
const SUITE = crypto.randomUUID().slice(0, 8);
let counter = 0;

export function nextEmail(): string {
  counter += 1;
  return `user-${SUITE}-${counter}@example.com`;
}

export function userDataStub(userId: string) {
  return env.USER_DATA.get(env.USER_DATA.idFromName(userId));
}

export async function inUserDataStorage<R>(
  userId: string,
  fn: (storage: DurableObjectStorage) => R,
): Promise<R> {
  return runInDurableObject(userDataStub(userId), (_instance, state) =>
    fn(state.storage),
  );
}

/** The bucket the address routes to, under the active generation. */
export async function inDirectoryStorage<R>(
  email: string,
  fn: (storage: DurableObjectStorage) => R,
): Promise<R> {
  const derived = await deriveLocator(
    activeKey(ROUTING_KEYRING),
    "email",
    Email.create(email),
  );
  const stub = env.IDENTITY_DIRECTORY.get(
    env.IDENTITY_DIRECTORY.idFromName(bucketLocatorOf(derived)),
  );
  return runInDurableObject(stub, (_instance, state) => fn(state.storage));
}

export type RegisteredAccount = Readonly<{
  userId: string;
  credentialId: string;
  email: string;
}>;

/**
 * Registers through the real four-phase saga — the only path that creates
 * an account — and reads back the credential identity the two sides agreed
 * on.
 */
export async function registerAccount(
  container: RequestContainer,
  email: string = nextEmail(),
  password: string = PASSWORD,
): Promise<RegisteredAccount> {
  const { userId } = await registerWithPassword({
    container,
    input: { email, password },
  });
  const credentialId = await inUserDataStorage(
    userId,
    (storage) =>
      storage.sql
        .exec<{ credential_id: string }>(
          "SELECT credential_id FROM credential_locators",
        )
        .toArray()[0]?.credential_id ?? "",
  );
  return { userId, credentialId, email };
}

export async function capture(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    await fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the usecase to reject");
}

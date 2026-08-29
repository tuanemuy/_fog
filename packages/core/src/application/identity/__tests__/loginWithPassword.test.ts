import type { RequestContainer } from "@repo/core/application/di/types";
import { SystemClock } from "@repo/core/application/ports/clock";
import { UuidV7Generator } from "@repo/core/application/ports/idGenerator";
import { describe, expect, it, vi } from "vitest";
import { content } from "../../../config";
import {
  FakeLogger,
  trippingIdentityGateway,
  trippingKnowledgeGateway,
  trippingMemoGateway,
} from "../../__tests__/fakes";
import { effectiveFailedAttempts, failureOutcome } from "../loginWithPassword";
import type { CredentialMappingView } from "../rpc";
import { createIdentityTuning } from "../tuning";

type LoginWithPassword =
  typeof import("../loginWithPassword").loginWithPassword;

const WARNING =
  "Login timing equalisation is inactive: the password hasher could not verify the dummy hash";

const UNKNOWN_ADDRESS = {
  email: "nobody@example.com",
  password: "password123",
};

class UnreadableDummyError extends Error {
  constructor() {
    super("stored hash is not in this hasher's encoding");
    this.name = "UnreadableDummyError";
  }
}

// The latch lives in module scope, so the module — not the container — is
// what a test has to re-create to observe the first warning.
async function freshLogin(): Promise<LoginWithPassword> {
  vi.resetModules();
  return (await import("../loginWithPassword")).loginWithPassword;
}

// An unknown address: the lookup misses, and nothing else on the gateway
// may be reached — a login that wrote anything for an address nobody
// registered would be an enumeration oracle of its own.
const absentCredential = trippingIdentityGateway(
  (name) => {
    throw new Error(`an unknown address must not reach ${name}`);
  },
  { findEmailCredentialForLogin: async () => null },
);

function container(
  logger: FakeLogger,
  burnFailure: () => Promise<never>,
): RequestContainer {
  return {
    config: { ...content, appUrl: "http://localhost:3000" },
    identityGateway: absentCredential,
    identityTuning: createIdentityTuning(),
    memoGateway: trippingMemoGateway((name) => {
      throw new Error(`login must not touch ${name}`);
    }),
    knowledgeGateway: trippingKnowledgeGateway((name) => {
      throw new Error(`login must not touch ${name}`);
    }),
    passwordHasher: {
      hash: async () => {
        throw new Error("login must not hash");
      },
      verify: burnFailure,
    },
    sessionCodec: {
      issue: async () => {
        throw new Error("login must not issue a session");
      },
      verify: async () => null,
    },
    clock: SystemClock,
    idGenerator: UuidV7Generator,
    logger,
  };
}

// The usecase always rejects here (an unknown address is
// `INVALID_CREDENTIALS` whether or not the burn threw); these tests are
// about what reached the logger on the way out.
async function attempt(
  login: LoginWithPassword,
  logger: FakeLogger,
  burnFailure: () => Promise<never> = async () => {
    throw new UnreadableDummyError();
  },
): Promise<void> {
  await login({
    container: container(logger, burnFailure),
    input: UNKNOWN_ADDRESS,
  }).catch(() => undefined);
}

// This warning is the only signal that login's timing equalisation has
// stopped working, and it is latched.
// Both halves need pinning: a latch that never fires and a latch that
// never holds are equally silent failures of that signal.
describe("burnVerificationTime's unreadable-dummy warning", () => {
  it("reports an unreadable dummy hash, naming the failure's type only", async () => {
    const login = await freshLogin();
    const logger = new FakeLogger();

    await attempt(login, logger);

    // Exact, not `toContain`: the contract is that the failure's *type*
    // travels and its message, stack and cause chain do not, because a
    // swapped-in hasher could have put a `PlainPassword` in any of them.
    expect(logger.entries).toEqual([
      {
        level: "warn",
        message: WARNING,
        meta: { cause: "UnreadableDummyError" },
      },
    ]);
  });

  it("names the type when the hasher rejects with a non-Error", async () => {
    const login = await freshLogin();
    const logger = new FakeLogger();

    await attempt(login, logger, () => Promise.reject("unreadable"));

    expect(logger.byLevel("warn")[0]?.meta).toEqual({ cause: "string" });
  });

  it("stays silent for every later attempt in the same isolate", async () => {
    const login = await freshLogin();
    const first = new FakeLogger();
    const later = new FakeLogger();

    await attempt(login, first);
    await attempt(login, later);
    await attempt(login, later);

    expect(first.entries).toHaveLength(1);
    // A fresh container does not re-arm the latch: the fact being reported
    // belongs to the process, so unauthenticated traffic cannot inflate the
    // signal by arriving on new containers.
    expect(later.entries).toEqual([]);
  });

  // Without this the suite above would still pass against a `warn` that
  // fires on every burn rather than only on a failed one.
  it("says nothing when the hasher can read the dummy hash", async () => {
    const login = await freshLogin();
    const logger = new FakeLogger();
    const readable = container(logger, async () => {
      throw new Error("unreachable");
    });

    await login({
      container: {
        ...readable,
        passwordHasher: {
          ...readable.passwordHasher,
          verify: async () => false,
        },
      },
      input: UNKNOWN_ADDRESS,
    }).catch(() => undefined);

    expect(logger.entries).toEqual([]);
  });
});

const TUNING = createIdentityTuning();
const NOW_MS = 1_700_000_000_000;

function mappingView(
  overrides: Partial<CredentialMappingView> = {},
): CredentialMappingView {
  return {
    credentialId: "cred-1",
    userId: "user-1",
    kind: "email",
    usableForLogin: true,
    credentialVersion: 0,
    changeState: null,
    changeOrigin: null,
    failedAttempts: 0,
    nextAttemptAllowedAtMs: null,
    ...overrides,
  };
}

// Abuse rule (ii). The counter is per credential rather than per origin,
// so an attacker who knows an address can keep it failing — and without a
// decay the owner would never reach the reset that only a success grants.
describe("effectiveFailedAttempts (TC-loginWithPassword-015)", () => {
  it("forgives nothing until a whole span has passed", () => {
    const mapping = mappingView({
      failedAttempts: 4,
      nextAttemptAllowedAtMs: NOW_MS - TUNING.loginAttemptDecayMs + 1,
    });

    expect(effectiveFailedAttempts(mapping, NOW_MS, TUNING)).toBe(4);
  });

  it("forgives one failure per span since the row last allowed an attempt", () => {
    const mapping = mappingView({
      failedAttempts: 4,
      nextAttemptAllowedAtMs: NOW_MS - TUNING.loginAttemptDecayMs * 2,
    });

    expect(effectiveFailedAttempts(mapping, NOW_MS, TUNING)).toBe(2);
  });

  it("floors at zero rather than going negative", () => {
    const mapping = mappingView({
      failedAttempts: 2,
      nextAttemptAllowedAtMs: NOW_MS - TUNING.loginAttemptDecayMs * 9,
    });

    expect(effectiveFailedAttempts(mapping, NOW_MS, TUNING)).toBe(0);
  });

  // The stated limit of measuring from `next_attempt_allowed_at`: a row
  // that never recorded one does not decay. Harmless, because its counter
  // is zero at the same time.
  it("does not decay a row that has never recorded a timestamp", () => {
    const mapping = mappingView({ failedAttempts: 3 });

    expect(effectiveFailedAttempts(mapping, NOW_MS, TUNING)).toBe(3);
  });
});

// Abuse rule (i). The wait doubles past the threshold and then stops
// growing, so an attacker cannot push the owner's next chance out
// indefinitely.
describe("failureOutcome (TC-loginWithPassword-016)", () => {
  it("advances the counter and leaves the next attempt immediate below the threshold", () => {
    expect(failureOutcome(mappingView(), NOW_MS, TUNING)).toEqual({
      outcome: "failure",
      observedFailedAttempts: 0,
      failedAttempts: 1,
      nextAttemptAllowedAtMs: NOW_MS,
    });
  });

  // The failure *at* the threshold still allows the next attempt at once,
  // and still writes the timestamp — that write is what the decay above
  // measures from.
  it("still writes a timestamp for the failure that reaches the threshold", () => {
    const mapping = mappingView({
      failedAttempts: TUNING.loginLockoutThreshold - 1,
      nextAttemptAllowedAtMs: NOW_MS,
    });

    expect(failureOutcome(mapping, NOW_MS, TUNING)).toEqual({
      outcome: "failure",
      observedFailedAttempts: TUNING.loginLockoutThreshold - 1,
      failedAttempts: TUNING.loginLockoutThreshold,
      nextAttemptAllowedAtMs: NOW_MS,
    });
  });

  it("doubles the wait for each failure past the threshold", () => {
    const first = failureOutcome(
      mappingView({
        failedAttempts: TUNING.loginLockoutThreshold,
        nextAttemptAllowedAtMs: NOW_MS,
      }),
      NOW_MS,
      TUNING,
    );
    const second = failureOutcome(
      mappingView({
        failedAttempts: TUNING.loginLockoutThreshold + 1,
        nextAttemptAllowedAtMs: NOW_MS,
      }),
      NOW_MS,
      TUNING,
    );

    expect(first.outcome === "failure" && first.nextAttemptAllowedAtMs).toBe(
      NOW_MS + TUNING.loginLockoutBaseMs,
    );
    expect(second.outcome === "failure" && second.nextAttemptAllowedAtMs).toBe(
      NOW_MS + TUNING.loginLockoutBaseMs * 2,
    );
  });

  it("stops growing at the ceiling", () => {
    const outcome = failureOutcome(
      mappingView({ failedAttempts: 40, nextAttemptAllowedAtMs: NOW_MS }),
      NOW_MS,
      TUNING,
    );

    expect(
      outcome.outcome === "failure" && outcome.nextAttemptAllowedAtMs,
    ).toBe(NOW_MS + TUNING.loginLockoutMaxMs);
  });

  // The two rules compose: the failure is counted against the decayed
  // value, not against whatever the row still stores — while the stored
  // value travels along untouched, because the store needs it to tell an
  // uncontended report from one an overlapping attempt has moved under.
  it("counts against the decayed value rather than the stored one", () => {
    const mapping = mappingView({
      failedAttempts: TUNING.loginLockoutThreshold + 2,
      nextAttemptAllowedAtMs: NOW_MS - TUNING.loginAttemptDecayMs * 3,
    });

    expect(failureOutcome(mapping, NOW_MS, TUNING)).toEqual({
      outcome: "failure",
      observedFailedAttempts: TUNING.loginLockoutThreshold + 2,
      failedAttempts: TUNING.loginLockoutThreshold,
      nextAttemptAllowedAtMs: NOW_MS,
    });
  });
});

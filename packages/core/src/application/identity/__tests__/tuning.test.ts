import { isSystemError } from "@repo/core/application/errors";
import { describe, expect, it } from "vitest";
import { createDeliveryTuning } from "../../delivery/tuning";
import { createIdentityTuning, IDENTITY_TUNING_DEFAULTS } from "../tuning";

function capture(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  return undefined;
}

// Two runs of the declared job curve — (1 + 2 + 4 + 8 + 16) seconds each.
// Pinned from both sides below, so a change to the delivery defaults or to
// the summation lands here rather than in the request path.
const RESERVATION_FLOOR_MS = 62_000;

describe("createIdentityTuning", () => {
  it("accepts the declared defaults", () => {
    const tuning = createIdentityTuning();
    expect(tuning).toEqual(IDENTITY_TUNING_DEFAULTS);
  });

  it("rejects a reservation TTL at the floor exactly", () => {
    const error = capture(() =>
      createIdentityTuning({ reservationTtlMs: RESERVATION_FLOOR_MS }),
    );
    expect(isSystemError(error)).toBe(true);
    expect(isSystemError(error) && error.code).toBe("CONFIGURATION_ERROR");
  });

  it("accepts a reservation TTL one millisecond above the floor", () => {
    const tuning = createIdentityTuning({
      reservationTtlMs: RESERVATION_FLOOR_MS + 1,
    });
    expect(tuning.reservationTtlMs).toBe(RESERVATION_FLOOR_MS + 1);
  });

  it("declares a default reservation TTL that clears the floor", () => {
    expect(IDENTITY_TUNING_DEFAULTS.reservationTtlMs).toBeGreaterThan(
      RESERVATION_FLOOR_MS,
    );
  });

  // The floor is the sum of an exponential curve, not `interval ×
  // attempts`: a TTL that clears the flat estimate and nothing more is
  // exactly the under-estimate `spec/recovery/index.md` forbids.
  it("rejects a reservation TTL that only clears the flat estimate", () => {
    const delivery = createDeliveryTuning();
    const flatEstimateMs =
      2 * delivery.jobsBackoffBaseMs * delivery.jobsMaxAttempts;
    expect(flatEstimateMs).toBeLessThan(20_000);
    expect(20_000).toBeLessThanOrEqual(RESERVATION_FLOOR_MS);

    const error = capture(() =>
      createIdentityTuning({ reservationTtlMs: 20_000 }),
    );
    expect(isSystemError(error)).toBe(true);
    expect(isSystemError(error) && error.code).toBe("CONFIGURATION_ERROR");
  });

  it.each([[1.5], [0], [-1]])(
    "rejects a lockout threshold of %s",
    (loginLockoutThreshold) => {
      const error = capture(() =>
        createIdentityTuning({ loginLockoutThreshold }),
      );
      expect(isSystemError(error)).toBe(true);
      expect(isSystemError(error) && error.code).toBe("CONFIGURATION_ERROR");
    },
  );

  // Abuse rule (i) — without a positive base the backoff is 0 at every
  // count and the lockout never engages.
  it.each([[0], [-1_000]])(
    "rejects a lockout base of %s",
    (loginLockoutBaseMs) => {
      const error = capture(() => createIdentityTuning({ loginLockoutBaseMs }));
      expect(isSystemError(error)).toBe(true);
      expect(isSystemError(error) && error.code).toBe("CONFIGURATION_ERROR");
    },
  );

  it("rejects a ceiling below the first lockout", () => {
    const error = capture(() =>
      createIdentityTuning({
        loginLockoutBaseMs: 60_000,
        loginLockoutMaxMs: 30_000,
      }),
    );
    expect(isSystemError(error)).toBe(true);
    expect(isSystemError(error) && error.code).toBe("CONFIGURATION_ERROR");
  });

  // Abuse rule (ii) — a non-positive span forgives nothing or forgives
  // backwards.
  it.each([[0], [-1_000]])(
    "rejects an attempt decay of %s",
    (loginAttemptDecayMs) => {
      const error = capture(() =>
        createIdentityTuning({ loginAttemptDecayMs }),
      );
      expect(isSystemError(error)).toBe(true);
      expect(isSystemError(error) && error.code).toBe("CONFIGURATION_ERROR");
    },
  );

  it("accepts overrides that satisfy every bound", () => {
    const tuning = createIdentityTuning({
      reservationTtlMs: 7_200_000,
      loginLockoutThreshold: 3,
      loginLockoutBaseMs: 1_000,
      loginLockoutMaxMs: 1_000,
      loginAttemptDecayMs: 1,
    });
    expect(tuning.loginLockoutThreshold).toBe(3);
    expect(tuning.loginLockoutMaxMs).toBe(1_000);
  });
});

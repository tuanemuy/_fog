import {
  backoffDelayMs,
  createDeliveryTuning,
  type DeliveryTuning,
} from "../delivery/tuning";
import { SystemError, SystemErrorCode } from "../errors";

/**
 * Every operational value the identity usecases read, in one place.
 *
 * **A usecase reads an operating value from the container and never from a
 * literal** (`spec/usecases/identity.md`, 共通事項). Two of the three abuse
 * rules the domain fixes — the ceiling on how far a lockout may be pushed
 * out, and the decay that lowers the counter as time passes — are policy
 * rather than storage, so the store does not hold them and this does.
 *
 * **The values are settled, and settled by derivation**, exactly as the
 * delivery tuning's are. `reservationTtlMs` is derived against a floor
 * rather than tracking one: {@link createIdentityTuning} computes that
 * floor from the delivery tuning's job curve and rejects a value at or
 * below it, so the floor moves with the curve while the declared value
 * is a fixed literal that only a person moves. **The declared 3,600,000
 * ms stands well clear of today's floor of 62,000 ms, so the curve has to
 * grow by a large factor before the check reacts at all.** The
 * four lockout values are chosen against the shape the domain requires —
 * a threshold that leaves the first failures immediate, a base that
 * doubles, a ceiling the doubling stops at, and a decay that returns the
 * counter to zero without a success — rather than against measured
 * attacker behaviour. **What would change them is field data on real
 * login traffic, which does not exist yet.**
 *
 * **The throttle window for password-reset requests is not here.** It is
 * a single value read by two layers, and the layer that would read it
 * has not landed (#12); adding a field nothing reads would make the
 * container's roster disagree with the code. `docs/runtime_cloudflare.md`
 * records where it goes and which issue receives it.
 */
export type IdentityTuning = Readonly<{
  /**
   * How long a credential reservation holds a canonical value.
   *
   * **Bounded from below rather than chosen freely**
   * (`spec/recovery/index.md`, 予約 TTL の不等式): it has to outlast the
   * forward-progress retries *and* the clean-up's own retries, because the
   * clean-up reads the reservation row for its material. Sweeping the row
   * first would leave an `active` account with no login method and no way
   * to be found. {@link createIdentityTuning} checks that floor.
   */
  reservationTtlMs: number;

  /**
   * Failed verifications tolerated before a lockout is imposed at all.
   * The failure at this count still leaves the next attempt immediate.
   */
  loginLockoutThreshold: number;
  /** First lockout past the threshold; doubles with each further failure. */
  loginLockoutBaseMs: number;
  /**
   * Abuse rule (i) — the ceiling. The backoff stops growing here rather
   * than running away, so an attacker throwing wrong passwords at a known
   * address cannot push the owner's next chance out indefinitely.
   */
  loginLockoutMaxMs: number;
  /**
   * Abuse rule (ii) — the decay. One failure is forgiven for every span of
   * this length that passes after the moment the counter last said the
   * user could try again, so success is not the only way back to zero.
   */
  loginAttemptDecayMs: number;
}>;

export const IDENTITY_TUNING_DEFAULTS: IdentityTuning = {
  reservationTtlMs: 3_600_000,

  loginLockoutThreshold: 5,
  loginLockoutBaseMs: 30_000,
  loginLockoutMaxMs: 900_000,
  loginAttemptDecayMs: 900_000,
};

/**
 * Total wall-clock a run of retries takes before it gives up, for one of
 * the two backoff curves the DO runs.
 *
 * Summed rather than approximated as `interval × attempts`: the curve is
 * exponential, and the flat estimate lands well under the real elapsed
 * time — which is the specific mistake `spec/recovery/index.md` forbids,
 * because it puts the expiry sweep ahead of the clean-up.
 */
function totalBackoffMs(tuning: DeliveryTuning): number {
  let total = 0;
  for (let attempt = 0; attempt < tuning.jobsMaxAttempts; attempt += 1) {
    total += backoffDelayMs(
      attempt,
      tuning.jobsBackoffBaseMs,
      tuning.jobsBackoffMaxDelayMs,
    );
  }
  return total;
}

/**
 * Build a validated identity tuning set.
 *
 * Like the delivery tuning, this must be called from a DI factory rather
 * than at module scope: a throw at module scope would be a top-level side
 * effect of the built Worker and would break boot instead of surfacing on
 * the path that needs the values.
 *
 * The reservation floor is two runs of the job curve — forward progress,
 * then the clean-up that follows it — with the margin left to whoever sets
 * the value. The check is a strict inequality because the spec's is.
 */
export function createIdentityTuning(
  overrides: Partial<IdentityTuning> = {},
  delivery: DeliveryTuning = createDeliveryTuning(),
): IdentityTuning {
  const tuning: IdentityTuning = { ...IDENTITY_TUNING_DEFAULTS, ...overrides };
  const reservationFloorMs = 2 * totalBackoffMs(delivery);

  if (tuning.reservationTtlMs <= reservationFloorMs) {
    throw new SystemError(
      SystemErrorCode.ConfigurationError,
      "Identity tuning: reservationTtlMs must exceed the forward-progress and clean-up backoff runs combined",
    );
  }
  if (!Number.isInteger(tuning.loginLockoutThreshold)) {
    throw new SystemError(
      SystemErrorCode.ConfigurationError,
      "Identity tuning: loginLockoutThreshold must be an integer >= 1",
    );
  }
  if (tuning.loginLockoutThreshold < 1) {
    throw new SystemError(
      SystemErrorCode.ConfigurationError,
      "Identity tuning: loginLockoutThreshold must be an integer >= 1",
    );
  }
  if (tuning.loginLockoutBaseMs <= 0) {
    throw new SystemError(
      SystemErrorCode.ConfigurationError,
      "Identity tuning: loginLockoutBaseMs must be positive, or the lockout never engages",
    );
  }
  if (tuning.loginLockoutMaxMs < tuning.loginLockoutBaseMs) {
    throw new SystemError(
      SystemErrorCode.ConfigurationError,
      "Identity tuning: loginLockoutMaxMs must not be below loginLockoutBaseMs",
    );
  }
  if (tuning.loginAttemptDecayMs <= 0) {
    throw new SystemError(
      SystemErrorCode.ConfigurationError,
      "Identity tuning: loginAttemptDecayMs must be positive, or the counter never decays",
    );
  }
  return Object.freeze(tuning);
}

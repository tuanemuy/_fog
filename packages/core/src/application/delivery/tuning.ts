import { SystemError, SystemErrorCode } from "../errors";

/**
 * Every operational value the delivery machinery reads, in one place.
 *
 * **Values here are provisional** — declarations, not measurements.
 * `spec/database/index.md` leaves the operating values to #38.
 *
 * **Where a declared value meets the real setting.** `eventsMaxRetries`,
 * `dlqMaxRetries` and `eventsMaxBatchTimeoutMs` also appear in the request
 * Worker's wrangler config (the events consumer's `max_retries` /
 * `dead_letter_queue` / `max_batch_timeout`), and the agreement between
 * the two is held by config review. `eventsRetryDelayMs` is the
 * counterpart of that consumer's `retry_delay`, which the config leaves
 * unset today; the declared `0` is the value the derivation below assumes
 * for it, and a config that starts setting `retry_delay` has to move this
 * one with it. `dlqRetentionMs` corresponds to the Queue's
 * `message_retention_period`, which is **not** a wrangler config key at
 * all — it is a Queue-resource setting reachable only through `wrangler
 * queues create/update --message-retention-period-secs`
 * (`@pulumi/cloudflare`'s `QueueArgs` takes `accountId` / `name` and
 * nothing else), so that one stays an out-of-band operational step for
 * #38.
 *
 * **`queueMaxRetryPeriodMs` has no config key of its own.** No wrangler
 * or Queue-resource setting states how long the platform keeps retrying a
 * message; the period is a consequence of the consumer settings above. It
 * is therefore bounded from below by
 * {@link createDeliveryTuning}'s third check rather than mirrored, and
 * the declared value is not a guarantee of what the platform will
 * actually take — the slack above the floor is the margin #38 sets.
 *
 * **Queue value ranges are real** — checked against the `cli.js` of the
 * wrangler `apps/web` resolves and its scripts launch, 4.114.0. The tree
 * carries a second, older copy under `@cloudflare/vitest-pool-workers`,
 * so the version to reproduce this against is the one
 * `pnpm --filter @repo/web exec wrangler --version` prints, not whatever
 * the store happens to hold: `message_retention_period` accepts
 * 60–1,209,600 seconds and
 * `delivery_delay` accepts 0–86,400 seconds. Both constraints below are
 * jointly satisfiable inside those ranges as long as the reset-token TTL
 * is not on the order of minutes.
 */
export type DeliveryTuning = Readonly<{
  /** Rows the relay pass may claim in one wake-up. */
  relayMaxRowsPerPass: number;
  relayLeaseMs: number;
  relayBackoffBaseMs: number;
  relayBackoffMaxDelayMs: number;
  /** Publish attempts past which the row becomes `quarantined`. */
  relayMaxAttempts: number;

  /**
   * Tier 1 of the three-tier bound on how much one wake-up touches:
   * jobs claimed per pass. Held independently of the relay's limit so a
   * backlog in one pass cannot starve the other.
   */
  jobsMaxJobsPerPass: number;
  /**
   * Tier 2: chunk iterations one job may run. Reaching it returns the
   * row to `pending` and releases `lease_until` / `owner_token` in the
   * same transaction that commits the progress — this threshold *is*
   * what makes that rule implementable, so it cannot be omitted.
   */
  jobsMaxChunkIterations: number;
  /** Tier 3: rows one chunk may touch. */
  jobsMaxRowsPerChunk: number;
  jobsLeaseMs: number;
  jobsBackoffBaseMs: number;
  jobsBackoffMaxDelayMs: number;
  jobsMaxAttempts: number;

  /**
   * Fixed interval a fail-closed DO re-arms its Alarm with. **No backoff
   * is applied to it** (`spec/database/index.md`, "fail-closed"): the
   * cause is deployment state, not data, and the DO must keep checking at
   * a steady rate until the code catches up.
   */
  failClosedRearmIntervalMs: number;

  /** Retention of normally-terminated rows; the abnormal ones are kept forever. */
  publishedRetentionMs: number;
  doneRetentionMs: number;
  /** Rows one prune sweep may delete (kept inside the 100-bind ceiling). */
  pruneMaxRowsPerPass: number;

  /** Declared counterparts of the request Worker's queue-consumer config. */
  eventsMaxRetries: number;
  dlqMaxRetries: number;
  /**
   * Declared counterparts of the events consumer's `max_batch_timeout` and
   * `retry_delay` — the two settings that, together with
   * `eventsMaxRetries`, put a floor under `queueMaxRetryPeriodMs`.
   */
  eventsMaxBatchTimeoutMs: number;
  eventsRetryDelayMs: number;
  /**
   * Declared counterpart of the Queue resource's `message_retention_period`.
   *
   * **The out-of-band step that sets it is mandatory, not an adjustment:
   * on the platform default both constraints in
   * {@link createDeliveryTuning} are broken at once.** The `queues create`
   * / `queues update` of the wrangler `apps/web` launches (4.114.0, as
   * above) omit `settings.message_retention_period`
   * from the request body when `--message-retention-period-secs` is absent
   * (`cli.js`), so a queue nobody configured keeps Cloudflare's documented
   * default of 4 days — 345,600,000 ms, at which
   * `queueMaxRetryPeriodMs + dlqRetentionMs` exceeds `resetTokenTtlMs` and
   * `publishedRetentionMs` alike.
   *
   * The staging and production deploy templates carry that step in their
   * headers, and
   * `apps/web/app/worker/cloudflare/__tests__/wranglerConfig.test.ts` pins
   * the seconds those headers pass to this declaration, so moving one
   * without the other turns the suite red. What is pinned is the
   * instruction, not the queue: whether anyone ran it, and what the Queue
   * resource ended up set to, is observable nowhere in this repository, so
   * the checks in {@link createDeliveryTuning} still hold over the declared
   * values only.
   */
  dlqRetentionMs: number;
  /**
   * How long the platform may keep retrying one message before it reaches
   * the DLQ. Derived from the three settings above at construction time,
   * where it is checked to cover them.
   */
  queueMaxRetryPeriodMs: number;
  resetTokenTtlMs: number;

  /**
   * Measured Cloudflare Queue ceilings (miniflare's queues broker:
   * `MAX_MESSAGE_BATCH_COUNT` / `MAX_MESSAGE_BATCH_SIZE` /
   * `MAX_MESSAGE_SIZE_BYTES`). Only the per-message one can bite today
   * because the relay publishes row by row, but all three are carried so
   * that a future move to `sendBatch` cannot overlook a ceiling.
   */
  queueMaxBatchCount: number;
  queueMaxBatchBytes: number;
  queueMaxMessageBytes: number;

  /**
   * Page size of `list-quarantined-events`. **Provisional** — the spec
   * assigns the real value and the shape of the continuation to #38.
   */
  listQuarantinedEventsLimit: number;
}>;

/**
 * The declared values. Module scope holds the declaration only —
 * validation lives in {@link createDeliveryTuning}, which must be called
 * from a DI factory, a queue handler, or a Durable Object's RPC entry /
 * `alarm()` prologue. Calling it at module scope would make a throw a
 * top-level side effect of the built Worker and break boot.
 */
export const DELIVERY_TUNING_DEFAULTS: DeliveryTuning = {
  relayMaxRowsPerPass: 25,
  relayLeaseMs: 60_000,
  relayBackoffBaseMs: 1_000,
  relayBackoffMaxDelayMs: 300_000,
  relayMaxAttempts: 5,

  jobsMaxJobsPerPass: 10,
  jobsMaxChunkIterations: 20,
  jobsMaxRowsPerChunk: 100,
  jobsLeaseMs: 60_000,
  jobsBackoffBaseMs: 1_000,
  jobsBackoffMaxDelayMs: 300_000,
  jobsMaxAttempts: 5,

  failClosedRearmIntervalMs: 300_000,

  publishedRetentionMs: 86_400_000,
  doneRetentionMs: 86_400_000,
  pruneMaxRowsPerPass: 50,

  eventsMaxRetries: 3,
  dlqMaxRetries: 1,
  eventsMaxBatchTimeoutMs: 30_000,
  eventsRetryDelayMs: 0,
  dlqRetentionMs: 600_000,
  queueMaxRetryPeriodMs: 300_000,
  resetTokenTtlMs: 3_600_000,

  queueMaxBatchCount: 100,
  queueMaxBatchBytes: 288_000,
  queueMaxMessageBytes: 128_000,

  listQuarantinedEventsLimit: 50,
};

/**
 * Build a validated tuning set.
 *
 * The two constraints on delivery operating values are the whole of them
 * (`spec/async/index.md`): both have the same left-hand side, the Queue's
 * maximum retry period plus the DLQ retention, and differ only in what
 * bounds it.
 *
 *  1. `< resetTokenTtl` — a functional requirement: re-driving from the
 *     DLQ late in its stay must still deliver a link that works.
 *  2. `<= publishedRetention` — the call guard requires the row to
 *     exist, so a DLQ re-drive after the prune removed it always misses.
 *
 * Writing only one of them lets the value-setter pick two numbers that
 * cannot both hold, and the resulting permanent miss is close to
 * undetectable in operation.
 *
 * A third check anchors the left-hand side itself. `queueMaxRetryPeriodMs`
 * is not a setting anyone can write down: what the platform is configured
 * to do is `eventsMaxRetries` attempts, each waiting `eventsRetryDelayMs`
 * and then up to `eventsMaxBatchTimeoutMs` for its batch to form. So the
 * declared period must cover
 * `eventsMaxRetries * (eventsRetryDelayMs + eventsMaxBatchTimeoutMs)`.
 * That is a floor, not a model of the platform's scheduler — it says the
 * budget cannot be smaller than the retries already bought, which is what
 * stops the retry count and the period from being raised independently
 * until the two describe different systems.
 */
export function createDeliveryTuning(
  overrides: Partial<DeliveryTuning> = {},
): DeliveryTuning {
  const tuning: DeliveryTuning = { ...DELIVERY_TUNING_DEFAULTS, ...overrides };
  const queueRetryFloorMs =
    tuning.eventsMaxRetries *
    (tuning.eventsRetryDelayMs + tuning.eventsMaxBatchTimeoutMs);
  const deliveryBudget = tuning.queueMaxRetryPeriodMs + tuning.dlqRetentionMs;

  if (tuning.queueMaxRetryPeriodMs < queueRetryFloorMs) {
    throw new SystemError(
      SystemErrorCode.ConfigurationError,
      "Delivery tuning: queueMaxRetryPeriodMs must cover eventsMaxRetries * (eventsRetryDelayMs + eventsMaxBatchTimeoutMs)",
    );
  }
  if (deliveryBudget >= tuning.resetTokenTtlMs) {
    throw new SystemError(
      SystemErrorCode.ConfigurationError,
      "Delivery tuning: queueMaxRetryPeriodMs + dlqRetentionMs must be strictly less than resetTokenTtlMs",
    );
  }
  if (deliveryBudget > tuning.publishedRetentionMs) {
    throw new SystemError(
      SystemErrorCode.ConfigurationError,
      "Delivery tuning: queueMaxRetryPeriodMs + dlqRetentionMs must not exceed publishedRetentionMs",
    );
  }
  return Object.freeze(tuning);
}

/**
 * Exponential backoff for the next attempt, capped. Shared by the job
 * runner and the relay — the backoff rule is one of the conventions the
 * two tables hold in common (`spec/database/index.md`).
 */
export function backoffDelayMs(
  attempt: number,
  baseMs: number,
  maxDelayMs: number,
): number {
  const raw = baseMs * 2 ** Math.max(0, attempt);
  return Math.min(raw, maxDelayMs);
}

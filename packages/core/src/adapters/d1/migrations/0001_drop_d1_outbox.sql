-- The transactional outbox moved into the emitting Durable Object: an
-- event row is written in the same `transactionSync` as the business
-- data, which only that DO's own tables allow. `processed_events` goes
-- with it — idempotency keys are declared per consumer and there is no
-- shared processed-events store.
--
-- `users` and `_occ_guard` are untouched: the D1 identity path stays
-- until those usecases move into the User Data DO.
DROP TABLE IF EXISTS `outbox_events`;
--> statement-breakpoint
DROP TABLE IF EXISTS `processed_events`;

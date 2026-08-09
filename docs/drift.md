# Drift

The ledger of where the code has not caught up with `CLAUDE.md`. That file is the template base and states its rules as settled on purpose; every entry here names something that is not yet true in this repository, and carries its own deletion condition — when the code moves, delete the entry in the same change. Nothing that has another home belongs here: reference implementations are named in `docs/*_implementation_example.md`, decision history lives in `.adr/`, and open work lives on the issue tracker. Nothing mechanical enforces this boundary; review does.

## Broken commands

- `pnpm start` (`wrangler dev`) and `pnpm preview` both fail to boot — use `pnpm dev`, the only way to run the app locally. The bundle builds fine; workerd then rejects it because `packages/core/src/application/workers/eventRelayWorker.ts` calls `crypto.randomUUID()` at module scope, which is disallowed outside a handler. The top-level Worker pulls that module in via `server.cloudflare.ts → application/di/serverCloudflare.ts → application/di/env.ts → application/workers/eventRelayWorker.ts` (`env.ts` value-imports the `DEFAULT_*` tuning constants from it). `pnpm dev` is unaffected because Vite evaluates modules inside the request handler. [#40](https://github.com/tuanemuy/fog/issues/40) recorded this and was closed without a fix — the module goes away with the #51 migration below. Delete this entry when the built Worker boots.

## Stale documents

- `docs/runtime_cloudflare.md` still describes the D1 era (a relay Worker of its own, an outbox in D1) and is rewritten by [#38](https://github.com/tuanemuy/fog/issues/38) — do not read it as the current topology. "Migration in progress" below is what says which parts of that era still run. Delete this entry when #38 lands.

## Migration in progress — [#51](https://github.com/tuanemuy/fog/issues/51)

**`CLAUDE.md` states the rules; the code has not moved yet.** Until #51 lands, the running system is still D1 with a D1-backed outbox, and this is the only place that says so. An earlier migration issue planned this move and was closed without landing; #51 carries the implementation, and the history behind that hand-off lives on the issues, not here.

- `packages/core/src/adapters/d1/` is the live adapter group. `UnitOfWorkProvider.run` is still asynchronous and its context still exposes `collectEvents` — #51 is what makes the callback synchronous and renames the registration point to `enqueueEvent`; `pendingBatch.ts` and the `_occ_guard` table still exist.
- Still on disk from the D1 era, and still the ones that actually run: `apps/web/app/worker/cloudflare/{relay,consumer,pruner,dlq}.ts`. #51 deletes the processed-events table with them, **but the outbox itself is not deleted**: it moves into each DO's own SQLite as `outbox_events`, the relay moves into the DO's `alarm()`, and the consumer and DLQ handler move into the request Worker's `queue()` handler.
- Nothing named Durable Object, `jobs` or Alarm exists in the code yet, and search has no FTS5 index. The "Key concepts" rules that #51 implements have no module or JSDoc standing behind them until it lands — `spec/` is the only authority for those in the meantime.
- The `apps/web/.dev.vars.example` declaration of the mail provider's secrets on the request-Worker side also follows in #51.

When #51 lands, delete this section.

# App notes

The app-specific half of `CLAUDE.md`. That file is the template base and must stay true for any app built on it; this file records where **this** app currently stands against those rules — reference implementations, known-broken commands, migrations in flight, and the issue / ADR numbers behind them. Every entry here is expected to expire: when the code moves, update or delete the entry in the same change. Never let a statement that belongs here migrate into `CLAUDE.md` — nothing mechanical enforces that boundary; review does.

## ADR index

The decisions `CLAUDE.md` leans on without naming their ADR numbers:

- Cloudflare Workers + per-user Durable Objects as the accepted target (the lock-in under "Reference runtime") — `.adr/002`.
- `Symbol.for()` error brands and structural guards instead of `instanceof`, and the `extractSerializedError` invariant (the "Error handling" bullets) — `.adr/016`.

## Frontend reference implementations

- Form submission through `useActionState`: `apps/web/app/components/auth/{LoginForm,SignupForm}`.
- Out-of-form action through `useTransition`: `apps/web/app/components/settings/LogoutButton`.
- Per-fragment streaming: `apps/web/app/routes/_app/settings.tsx`. Skeletons live under `apps/web/app/components/ui/Skeleton` (generic) and `apps/web/app/components/settings/SettingsSkeleton` (shaped to the settings DOM).
- The list-owner half of the mutation-ownership rule has **no reference implementation** — no screen owns a list yet, and `useOptimistic` appears nowhere in `apps/web/app/`; `docs/frontend_implementation_example.md` carries the only worked example.
- The route-level-pending interaction on a streaming route was measured on `/settings`: the `/_serverFn/...` hop took 253 ms with 1500 ms injected into the handler, so the route-level pending showed before the fragment skeleton.

## Known issues

- `pnpm start` (`wrangler dev`) and `pnpm preview` both fail to boot — use `pnpm dev`, the only way to run the app locally. The bundle builds fine; workerd then rejects it because `packages/core/src/application/workers/eventRelayWorker.ts` calls `crypto.randomUUID()` at module scope, which is disallowed outside a handler. The top-level Worker pulls that module in via `server.cloudflare.ts → application/di/serverCloudflare.ts → application/di/env.ts → application/workers/eventRelayWorker.ts` (`env.ts` value-imports the `DEFAULT_*` tuning constants from it). `pnpm dev` is unaffected because Vite evaluates modules inside the request handler. [#40](https://github.com/tuanemuy/fog/issues/40) recorded this and was closed without a fix — the module goes away with the #51 migration below.
- `docs/runtime_cloudflare.md` still describes the D1 era (a relay Worker of its own, an outbox in D1) and is rewritten by [#38](https://github.com/tuanemuy/fog/issues/38) — do not read it as the current topology. "Migration in progress" below is what says which parts of that era still run.

## Migration in progress — [#51](https://github.com/tuanemuy/fog/issues/51)

**`CLAUDE.md` states the rules; the code has not moved yet.** Until #51 lands, the running system is still D1 with a D1-backed outbox, and this is the only place that says so — `CLAUDE.md` is written as settled rule on purpose. An earlier migration issue planned this move and was closed without landing; #51 carries the implementation, and the history behind that hand-off lives on the issues, not here.

- `packages/core/src/adapters/d1/` is the live adapter group. `UnitOfWorkProvider.run` is still asynchronous and its context still exposes `collectEvents` — #51 is what makes the callback synchronous and renames the registration point to `enqueueEvent`; `pendingBatch.ts` and the `_occ_guard` table still exist.
- Still on disk from the D1 era, and still the ones that actually run: `apps/web/app/worker/cloudflare/{relay,consumer,pruner,dlq}.ts`. #51 deletes the processed-events table with them, **but the outbox itself is not deleted**: it moves into each DO's own SQLite as `outbox_events`, the relay moves into the DO's `alarm()`, and the consumer and DLQ handler move into the request Worker's `queue()` handler.
- Nothing named Durable Object, `jobs` or Alarm exists in the code yet, and search has no FTS5 index. The "Key concepts" rules that #51 implements have no module or JSDoc standing behind them until it lands — `spec/` is the only authority for those in the meantime.
- The `apps/web/.dev.vars.example` declaration of the mail provider's secrets on the request-Worker side also follows in #51.

When #51 lands, delete this section.

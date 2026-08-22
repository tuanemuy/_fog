# Runtime: Cloudflare

[#38](https://github.com/tuanemuy/fog/issues/38) writes the operational runbook here: deployment and rollback, Durable Object operations (lazy migration, Alarm, PITR, per-user export and deletion), the operator paths for quarantined events and the DLQ, the production delivery-tuning values, and the secret procedures including `SESSION_SECRET`.

Until it lands, operational information lives next to what it configures:

| Topic | Where it lives |
| ----- | -------------- |
| Topology — two Workers, per-user SQLite-backed Durable Objects, the Outbox relay inside each DO's `alarm()`, the queue consumers in the request Worker | `CLAUDE.md` ("Reference runtime"), `README.md` ("Reference runtime") |
| Pre-deploy checklist, deploy order, per-stage resource names, the out-of-band DLQ retention setting | the headers of `apps/web/wrangler.staging.toml.tpl` / `apps/web/wrangler.production.toml.tpl` and `apps/web/wrangler.state.staging.toml.tpl` / `apps/web/wrangler.state.production.toml.tpl` |
| Which Worker owns which secret, and the `wrangler secret put` line for each | `apps/web/.dev.vars.example` |
| Local development, build / preview, and the D1 migration commands | `README.md` |
| Storage layout, schema migrations, and the `jobs` / `outbox_events` contracts | `spec/database/index.md`, `spec/async/index.md`, `spec/recovery/index.md` |

# Knowledgebase

Cross-cutting operational knowledge: environment quirks, tooling gotchas, infrastructure state,
and process lessons that aren't tied to one phase. Phase-specific implementation history stays in
`docs/archive/`; this folder is for things a new session needs regardless
of which phase it's working on.

Add a file here when you hit something that cost real time to figure out and will cost the next
session the same time if it isn't written down. Update a file in place rather than appending a new
dated entry — this is a reference, not a log.

## Index

- [agent-ops-gotchas.md](agent-ops-gotchas.md): git, CI, permission-check, Windows and test (unchecked Supabase errors,
  Playwright/SPA timing, locators, test-data orphans) traps for agent sessions.
- [local-dev-environment.md](local-dev-environment.md) — running the app locally on Windows: known
  install/build quirks and the fixes.
- [supabase-projects.md](supabase-projects.md) — the old `ecommerce-warehouse` project, the harness's
  Supabase blocks and the test OTP bypass.
- [production-setup.md](production-setup.md): the steps and settings (names only) for the first production
  environment, and the preflight and smoke commands to run before the first shop (S16).
- [test-deployment.md](test-deployment.md): the test and production deployments (Cloudflare, Railway, Supabase), their settings
  by name, and how to redeploy.
- [agy-builder.md](agy-builder.md): how to launch the AGY builder, its quirks, the model quota and the open security
  items.
- [db-backup.md](db-backup.md): the daily backup, restoring it by hand, and restoring one store.
- [delivery-map.md](delivery-map.md): the cardless MapLibre + OpenFreeMap + Geoapify checkout map pin setup (#595).
- [analytics-events.md](analytics-events.md): PostHog `/ingest/*` proxy, replay masking, event taxonomy, and Sentry correlation.

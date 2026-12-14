# Knowledgebase

Cross-cutting operational knowledge: environment quirks, tooling gotchas, infrastructure state,
and process lessons that aren't tied to one phase. Phase-specific implementation history stays in
`docs/archive/`; this folder is for things a new session needs regardless
of which phase it's working on.

Add a file here when you hit something that cost real time to figure out and will cost the next
session the same time if it isn't written down. Update a file in place rather than appending a new
dated entry — this is a reference, not a log.

## Index

- [agent-ops-gotchas.md](agent-ops-gotchas.md): git, CI, permission-check and Windows traps for agent sessions
  (moved from `docs/agent-workflow.md`).
- [local-dev-environment.md](local-dev-environment.md) — running the app locally on Windows: known
  install/build quirks and the fixes.
- [ci-testing-gotchas.md](ci-testing-gotchas.md) — unchecked Supabase client errors,
  Playwright/SPA timing, locators that the wrong element can satisfy, test-data orphans.
- [supabase-projects.md](supabase-projects.md) — which Supabase projects exist, what's actually in
  them, and which one (if any) is safe to use for what.
- [production-setup.md](production-setup.md): the steps and settings (names only) for the first production
  environment, and the preflight and smoke commands to run before the first shop (S16).
- [test-deployment.md](test-deployment.md): the free test deployment of `main` (Vercel, Railway, the
  Supabase test project), its settings by name, and how to redeploy it.
- [agy-builder.md](agy-builder.md): how to launch the AGY builder, its quirks, the model quota and the open security
  items.
- [telegram-staff-otp-status.md](telegram-staff-otp-status.md): Telegram staff OTP is spec only, no code; what to
  decide before building per-store credentials.

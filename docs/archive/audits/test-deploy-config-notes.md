# test-deploy-config notes (2026-12-04)

Branch `chore/test-deploy-config`, from `origin/main`. Prompt: `prompts/test-deploy-config.md`.

## Who wrote this
**Claude (Sonnet 5.5) wrote this code, with the owner's approval.** AGY, the builder, was out of quota,
so the owner decided on 2026-12-04, for this change only, that Claude makes the two edits. The AGY run
failed (`.agent-runs/test-deploy-config-20261204-211353.log`, exit 3, no edits):

    error: Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 134h13m14s.
    AGY_ERROR: {"short_error":"RESOURCE_EXHAUSTED (code 429): Individual quota reached. ...","status":"RESOURCE_EXHAUSTED","error_code":429,...}

## What changed and why
1. `vercel.json`: deleted the `build.env` block (hard-coded `VITE_API_URL`, `VITE_SUPABASE_URL`,
   `VITE_SUPABASE_ANON_KEY` of projects that no longer exist). Those go into the Vercel project's
   environment settings. Commit d588569.
2. Removed the runtime DDL route `POST /admin/migrate` and `GET /admin/migrate/sql`: deleted
   `artifacts/api-server/src/routes/migration.ts` and its import and mount in `routes/index.ts`.
   Commit ab748d3. `git grep "routes/migration|migrationRouter|admin/migrate" -- artifacts scripts lib`
   prints nothing.
3. `railway.json` was dropped from scope (Railway config-as-code is deprecated); the build command,
   start command and health check (`/api/healthz`) are set on the Railway service.

## Tests added, changed, renamed, moved, deleted
None. `tests/admin-routes.test.ts` covers `routes/admin/index`, not the migration router.

## Commands (real output, trimmed)
- `pnpm run typecheck`: all packages `Done`, no errors.
- `pnpm test:unit`: `Test Files 79 passed (79)`, `Tests 801 passed (801)`.
- `pnpm run audit:invariants`: `All invariant checks passed.`
- `pnpm run docs:index:check`: `All indexes current.`
- `pnpm --filter @workspace/api-server run build`: `Done in 2690ms`, `dist/index.mjs` 3725455 bytes.

## Break-once proof (route is gone)
`grep -c "admin/migrate" artifacts/api-server/dist/index.mjs` after a build of `origin/main` plus the
prompt: **2**. After the removal and a rebuild: **0**.

## Blocked / Assumptions / Not verified
- Blocked: AGY quota (above).
- Assumption: the owner sets `VITE_API_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` on Vercel and
  `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET` (32+ chars),
  `ALLOWED_ORIGINS` on Railway.
- Not verified: `api-integration` and `env-validation` tiers (need Supabase and a server; CI only), a real
  Vercel or Railway deploy, Railway's `pnpm` workspace build. No hosted service was contacted.
- The old anon key remains in git history; it belongs to a project that no longer exists.

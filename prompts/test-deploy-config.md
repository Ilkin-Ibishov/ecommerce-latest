# Task: test-deploy config (Vercel + Railway + Supabase test project)

Branch `chore/test-deploy-config`, cut from `origin/main`. Three small items, nothing else. Do not touch
`.env` files, secrets, migrations, `docs/tasks/`, or any file not named here. Never delete, skip or weaken a
test; never add `as any` or `@ts-ignore`. Do not push. Commit each item separately as
`<type>(<scope>): <what>`. Do not run Docker, Supabase or any hosted service.

## 1. `vercel.json`: delete the `build.env` block
The root `vercel.json` ends with a `"build": { "env": { ... } }` object (lines 9-15) that hard-codes
`VITE_API_URL`, `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` for projects that no longer exist.
Delete the whole `"build"` key (and the comma after the `rewrites` array so the JSON stays valid). Keep
`buildCommand`, `outputDirectory`, `installCommand`, `framework` and `rewrites` exactly as they are.
These values move to the Vercel project's environment settings (done by the owner, not in the repo).
Check: `node -e "JSON.parse(require('fs').readFileSync('vercel.json','utf8'))"` and
`git grep -n "pnzhfqgrlcmwjzcdduxh\|railway.app" -- vercel.json` prints nothing.

## 2. Add `railway.json` (repo root)
Railway builds the pnpm workspace from the repository root and runs only the API. Create exactly:
```json
{
  "$schema": "https://railway.com/railway.schema.json",
  "build": {
    "builder": "RAILPACK",
    "buildCommand": "pnpm --filter @workspace/api-server run build"
  },
  "deploy": {
    "startCommand": "pnpm --filter @workspace/api-server run start",
    "healthcheckPath": "/api/healthz",
    "healthcheckTimeout": 60,
    "restartPolicyType": "ON_FAILURE",
    "restartPolicyMaxRetries": 3
  }
}
```
Facts behind it: `artifacts/api-server/package.json` has `"build": "node ./build.mjs"` and
`"start": "node --enable-source-maps ./dist/index.mjs"`; `src/app.ts` mounts the router at `/api`
(`app.use("/api", router)`) and `src/routes/health.ts` serves `GET /healthz`, so the health path is
`/api/healthz`. Do not invent any other key.

## 3. Remove the runtime migrate route
`artifacts/api-server/src/routes/migration.ts` defines `POST /admin/migrate` and `GET /admin/migrate/sql`
and runs DDL against the database at runtime. Remove it:
- delete the file `artifacts/api-server/src/routes/migration.ts`;
- in `artifacts/api-server/src/routes/index.ts` delete line 14 `import migrationRouter from "./migration";`
  and line 42 `router.use(migrationRouter);`.
Nothing else imports it (`git grep -n "routes/migration\|migrationRouter"` must then print nothing).
`tests/admin-routes.test.ts` imports `routes/admin/index`, not this router, so no test change is expected;
if `git grep -n "admin/migrate" -- artifacts` still finds a test, update only that list and tell me which.

## Done when
`pnpm run typecheck`, `pnpm test:unit` and `pnpm run audit:invariants` pass, and
`pnpm --filter @workspace/api-server run build` produces `artifacts/api-server/dist/index.mjs`.
Report the real output of each command and every file touched.

# Test deployment of `main` (free plans)

Created 2026-12-04 for the owner to test the app visually. It is not production: it uses the Supabase
**test** project, which CI also writes to. Do not put real customer data in it.

| Part | Where | Plan & state |
|---|---|---|
| Storefront and admin (active test site) | Vercel `ilkin-ibishovs-projects/ecommerce-latest`, https://ecommerce-latest-six.vercel.app | Hobby (free); auto-deploys `main`, test Supabase/API env vars configured |
| Storefront and admin (secondary) | Vercel `ilkin-ibishovs-projects/ecommerce-test2`, https://ecommerce-test2-theta.vercel.app | Hobby (free); **no Vercel env vars configured** (builds fall back to `placeholder.supabase.co`) |
| API | Railway project `ecommerce-test`, service `api`, https://api-production-2c05c05d.up.railway.app | Trial until about 2027-01-03, then Hobby (owner's decision, 2026-12-13) |
| Database | Supabase project `jcvsnoiacrknzejouxah` (the CI test project) | Free; pauses after 7 days without activity |

The Railway project is in the owner's workspace "Ilkin Ateshgah's Projects". Railway restricted the workspace
"Compound Talk's Projects" for "unusual activity", and the trial of "ilkin-ibishov's Projects" had expired,
so neither could create a project.

## Configuration (names only, never values)

- **Railway `api`:**
  - set by the orchestrator: `NODE_ENV=production`, `SUPABASE_URL`, `VITE_SUPABASE_URL`,
    `ALLOWED_ORIGINS` (the Vercel URL), `RAILPACK_NODE_VERSION=24`, `RAILPACK_BUILD_CMD`
    (`pnpm --filter @workspace/api-server run build`), `RAILPACK_START_CMD`
    (`pnpm --filter @workspace/api-server run start`);
  - `SESSION_SECRET`: 64 random characters, piped in with `--stdin` and never printed;
  - set by the owner: `SUPABASE_ANON_KEY` (publishable), `SUPABASE_SERVICE_ROLE_KEY` (secret),
    `ULTRAMSG_INSTANCE`, `ULTRAMSG_TOKEN`.

  Railway's `railway.json` (config-as-code) is deprecated, so the repository has none.
- **Vercel (`ecommerce-latest`):** `VITE_API_URL` (the Railway URL plus `/api`), `VITE_SUPABASE_URL`,
  `VITE_SUPABASE_ANON_KEY`. These variables are marked Sensitive, so `vercel env pull` returns them empty. Copy
  keys from Supabase, never from Vercel. `ecommerce-test2` has no Vercel env vars set yet, so builds there fall
  back to `placeholder.supabase.co`.
- **Login:** OTP goes through UltraMsg (WhatsApp). With `NODE_ENV=production`, the test phones and their
  fixed code do not work. The owner's number, `+994556195907`, is admin (set 2026-12-04). It is also the
  default `ADMIN_PHONE`, so a code sent to it may appear in the owner's own WhatsApp chat
  ("Message yourself"). Not confirmed.

## Redeploying after a merge to `main`

- **Storefront (`ecommerce-latest`):** auto-deploys from `main` on Vercel (`vercel.json` disables PR branch deploys,
  #369). `VITE_*` values are read at build time, so redeploy after changing them. (`ecommerce-test2` falls back to
  `placeholder.supabase.co` until its Vercel env vars are configured.)
- **API (`ecommerce-test` on Railway):** has no automatic deploy until the Hobby plan (`RAILWAY_TOKEN` / PR #375
  after ~2027-01-03). Deploy manually from a clean, detached checkout of `main` with no `.env` files:

```bash
git worktree add --detach <dir> origin/main
cd <dir>
railway link --project ecommerce-test --environment production --service api
railway up --service api --ci
```

Check with `curl https://api-production-2c05c05d.up.railway.app/api/healthz`, which should return
`{"status":"ok"}`. Then open https://ecommerce-latest-six.vercel.app and confirm that its requests go to the
Railway host and to `jcvsnoiacrknzejouxah.supabase.co`.

## Not verified

- That OTP messages are delivered: the API logged two requests that UltraMsg accepted without error.
- E2E tests against this deployment.

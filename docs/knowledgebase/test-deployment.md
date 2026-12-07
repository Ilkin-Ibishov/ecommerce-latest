# Test deployment of `main` (free plans)

Created 2026-12-04 for the owner to test the app visually. It is not production: it uses the Supabase
**test** project, which CI also writes to. Do not put real customer data in it.

| Part | Where | Plan |
|---|---|---|
| Storefront and admin | Vercel project `ecommerce-latest`, https://ecommerce-latest-six.vercel.app | Hobby (free) |
| API | Railway project `ecommerce-test`, service `api`, https://api-production-2c05c05d.up.railway.app | Trial until about 2027-01-03, then Free |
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
- **Vercel:** `VITE_API_URL` (the Railway URL plus `/api`), `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
  These variables are marked Sensitive, so `vercel env pull` returns them empty. Copy keys from Supabase,
  never from Vercel.
- **Login:** OTP goes through UltraMsg (WhatsApp). With `NODE_ENV=production`, the test phones and their
  fixed code do not work. The owner's number, `+994556195907`, is admin (set 2026-12-04). It is also the
  default `ADMIN_PHONE`, so a code sent to it may appear in the owner's own WhatsApp chat
  ("Message yourself"). Not confirmed.

## Redeploying after a merge to `main`

`.github/workflows/deploy-api.yml` deploys the API on every merge to `main` that touches the API, `lib/`
or the lockfile. It needs the repository secret `RAILWAY_TOKEN`, a Railway project token for
project `ecommerce-test`, environment `production`. Without it the job skips. To deploy by hand (for
example with the token missing), the service has no GitHub link: deploy from a clean, detached checkout of `main` that has no `.env` files:

```bash
git worktree add --detach <dir> origin/main
cd <dir>
railway link --project ecommerce-test --environment production --service api
railway up --service api --ci
```

Then rebuild the storefront. `VITE_*` values are read at build time, so redeploy the latest production
deployment after changing them:

```bash
vercel ls ecommerce-latest --prod
vercel redeploy <url> --target production
```

Check with `curl https://api-production-2c05c05d.up.railway.app/api/healthz`, which should return
`{"status":"ok"}`. Then open the site and confirm that its requests go to the Railway host and to
`jcvsnoiacrknzejouxah.supabase.co`.

## Not verified

- That OTP messages are delivered: the API logged two requests that UltraMsg accepted without error.
- E2E tests against this deployment.

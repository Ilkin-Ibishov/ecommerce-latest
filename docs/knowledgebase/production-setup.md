# Production setup runbook (S16, issue #230)

The steps to stand up the first production environment, in order. Names only, never values. Steps marked
**owner** cost money, need an account or a decision that belongs to the owner, or touch production settings, so an
agent does not do them. Everything else is in the repo already. Test deployment for comparison:
`test-deployment.md`.

## 1. Database (owner)
1. Project: `satio-prod` (`hitzpsmcgyehhngakalg`, Frankfurt, free plan; refs and workflows in `test-deployment.md`;
   `db-backup.yml` backs it up). It exists; no paid plan is needed.
2. Migrations: `prod-migrate.yml` applies them. Never edit a migration to make it apply; a failure is a bug to fix
   in a new migration.
3. Auth settings (Supabase dashboard, Authentication): **turn off "Allow new users to sign up"**. The API makes
   every user itself; an open sign-up lets anyone with the public anon key make Auth users (S16 review A2, D8c,
   #366). Keep the **Email provider itself on**: the API signs users in with an email link it makes on the server.
   Phone provider stays off (codes go through WhatsApp from the API). If a phone's sign-in ever answers 500 with
   "Session creation failed" in the log, an Auth user someone else made holds its address: delete that user in the
   dashboard (the preflight counts such users).
4. Do not run the "auto-enable RLS for new tables" recipe from the Supabase docs (event trigger `ensure_rls`,
   function `rls_auto_enable`). The test project has it because someone ran that recipe by hand; it is not in the
   migrations and not needed: pgTAP and the preflight check that every table has RLS.
5. Control plane (stores, plans, invoices): schema `control_plane` in this same project, made by the same
   migrations, so no second project is needed (docs/archive/design-notes/control-plane-schema.md). Owner steps:
   - Settings > Data API > Exposed schemas: add `control_plane` (keep `public` and `graphql_public`). Without it the
     platform pages answer "Invalid schema". It stays server-only: the browser roles have no grant on it.
   - Make the platform admin with an email no shop uses (Authentication > Add user), then in the SQL editor:
     `insert into control_plane.platform_admins (user_id) values ('<that user id>');`. The insert removes the
     account's automatic shopper row and refuses an account that works in a shop.

## 2. API on Railway (owner)
1. Run `.\scripts\setup-prod-api.ps1` from the repo root. It prompts for Supabase and UltraMsg keys (and optional
   `SENTRY_DSN`, `PLAN_BANK_DETAILS`), creates Railway project `satio-prod` / service `api`, sets all production vars
   with generated secrets, deploys from `origin/main`, sets GitHub secrets, and checks `/api/healthz`.
2. Never set `DEV_LOGIN_PHONES`, `E2E_DISABLE_GLOBAL_RATELIMIT`, or `E2E_DISABLE_AUTH_RATELIMIT`. Read the start-up log
   after deploy (`artifacts/api-server/src/lib/production-config.ts`).
3. Own shop domains use Cloudflare custom hostnames: zone setup and the `CF_SAAS_*` variables are in
   [own-domains.md](own-domains.md). Until they are set, own domains do not work.
4. **Role editor (`RBAC_ROLE_EDITOR`, optional):** unset or `off` keeps every employee on the default role; permission
   checks are on either way. Opening it (store ids separated by commas, later `all`) is the owner's rollout step in
   [roles-and-permissions.md](../design-notes/roles-and-permissions.md) §6. Once a store has a custom role, fix forward only.
5. **Media storage on Cloudflare R2 (owner, recommended before launch):**
   - Enable R2 in Cloudflare Dashboard, create bucket `satio-media-prod` (and `satio-media-test` for test), and
     connect custom domains `media.satio.website` (prod) and `media-test.satio.website` (test).
   - Create a scoped R2 API token (Object Read & Write on that bucket) and set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
     `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, and `R2_PUBLIC_URL` on Railway `api`. Until all 5 are set, uploads fall
     back to Supabase Storage; setting only some of them refuses startup.
   - To copy existing Supabase Storage files to R2, run `pnpm exec tsx artifacts/api-server/src/scripts/migrate-storage-to-r2.ts --dry-run`
     first, then without `--dry-run`.

## 3. Storefront on Cloudflare Workers (owner)
Worker `satio-storefront` deploys from branch `production`.
- Build variables are listed in `test-deployment.md`; set `VITE_API_URL` to the API URL plus `/api` and redeploy.
- Set `API_ORIGIN` in `wrangler.jsonc` (top-level `vars`, not `env.test`) and `DEFAULT_API_ORIGIN` in
  `cloudflare/worker.ts` to the API URL.

## 4. Scheduled jobs
`.github/workflows/purge-due.yml` runs daily for both environments: `test` (`PLATFORM_API_URL` /
`PLATFORM_SCHEDULER_SECRET`) and `production` (`PROD_PLATFORM_API_URL` / `PROD_PLATFORM_SCHEDULER_SECRET`, set by
`scripts/setup-prod-api.ps1`). Missing secrets skip cleanly.

## 5. Checks before the first shop
The commands below use bash syntax. In Windows PowerShell set each variable first (`$env:API_URL="https://..."`) and
then run the `pnpm run ...` part; Git Bash cannot type the codes in prompt mode, use PowerShell or cmd. The preflight
needs `psql` (PostgreSQL client tools for Windows, or run it from WSL).
1. Preflight, read-only: `DATABASE_URL=<direct connection URL> API_URL=<API URL> pnpm run launch:preflight`.
   It checks every migration is applied, RLS on every table, a policy on every store table, no TRUNCATE-like grants
   for the browser roles, the reviewed SECURITY DEFINER list, views running as the caller, sign-in users carrying their
   store, and `/api/healthz`. Needs `psql`. Exit 0 means passed.
2. Smoke test (#168): `API_URL=<API URL> PLATFORM_DOMAIN=<domain> SMOKE_OTP=prompt SMOKE_PHONE_OWNER_A=<phone>
   SMOKE_PHONE_OWNER_B=<phone> SMOKE_PHONE_SHOPPER=<phone> pnpm run launch:smoke`. It signs up two stores, signs in,
   adds a product with stock and a coupon, places a cash-on-delivery order with the coupon, checks the owner sees it,
   stock went down, the other store cannot see it, and an unknown subdomain answers "store not found". You type each
   WhatsApp code. The API must run with `MULTI_TENANT_ACTIVATION=1` and reach the control plane, or sign-up stops at
   "provisioning". Add `SUPABASE_URL` and `SUPABASE_ANON_KEY` (the public key) to also check the order list the way
   the admin page reads it; without them that extra check is skipped and the script says so. Each phone can sign up only one store, so use fresh numbers; the run leaves two test stores behind
   to remove by hand.
3. Open `https://satio.website` (landing) and verify a newly created store subdomain loads and serves orders.

# Production setup runbook (S16, issue #230)

The steps to stand up the first production environment, in order. Names only, never values. Steps marked
**owner** cost money, need an account or a decision that belongs to the owner, or touch production settings, so an
agent does not do them. Everything else is in the repo already. Test deployment for comparison:
`test-deployment.md`.

## 1. Database (owner)
1. Create a new Supabase project on a paid plan (the free plan pauses after 7 days without activity). Region near
   Baku (Frankfurt). Record its project ref in `supabase-projects.md`.
2. Apply the migrations from `main`: `pnpm exec supabase link --project-ref <ref>` and `pnpm exec supabase db push`.
   Never edit a migration to make it apply; a failure is a bug to fix in a new migration.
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
   migrations, so no second project is needed (docs/design-notes/control-plane-schema.md). Owner steps:
   - Settings > Data API > Exposed schemas: add `control_plane` (keep `public` and `graphql_public`). Without it the
     platform pages answer "Invalid schema". It stays server-only: the browser roles have no grant on it.
   - Make the platform admin with an email no shop uses (Authentication > Add user), then in the SQL editor:
     `insert into control_plane.platform_admins (user_id) values ('<that user id>');`. The insert removes the
     account's automatic shopper row and refuses an account that works in a shop.

## 2. API on Railway (owner buys Hobby)
Variables, by name:
- `NODE_ENV=production`, `PORT` (Railway sets it), `RAILPACK_NODE_VERSION=24`, build and start commands as in
  `test-deployment.md`.
- Database: `SUPABASE_URL` (https), `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`; control plane:
  `CONTROL_PLANE_SUPABASE_URL`, `CONTROL_PLANE_SUPABASE_SERVICE_KEY`, set to the same values as `SUPABASE_URL` and
  `SUPABASE_SERVICE_ROLE_KEY` (kept separate so the control plane could move by env alone).
- `SESSION_SECRET` (64 random characters), `PLATFORM_SCHEDULER_SECRET`, `STORE_PLATFORM_SECRET`,
  `PLATFORM_SECRET_MASTER`, `MESSAGING_CREDENTIALS_KEY` (32 random bytes, base64), `BOOTSTRAP_SECRET`.
- `PLATFORM_DOMAIN` (the bought domain), `PUBLIC_API_URL`, `ALLOWED_ORIGINS` (the platform's own site,
  `https://<domain>`; store subdomains and verified own domains are allowed without listing them), `MULTI_TENANT_ACTIVATION=1` when stores may activate themselves.
- WhatsApp sender for sign-in codes: `ULTRAMSG_INSTANCE`, `ULTRAMSG_TOKEN`.
- Plans: `PLAN_BANK_DETAILS` (the text shown on a plan invoice); own domains on Pro: `VERCEL_TOKEN`,
  `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID`.
- Sentry: `SENTRY_DSN` (project `satio-api`), `SENTRY_ENVIRONMENT=production`.
- Never set in production: `DEV_LOGIN_PHONES`, `E2E_DISABLE_GLOBAL_RATELIMIT`, `E2E_DISABLE_AUTH_RATELIMIT`.

The API refuses to start in production with a rate limit switched off, `DEV_LOGIN_PHONES` set, a missing Supabase
URL or key, a non-https Supabase URL, or a short session secret, and logs a warning for each missing recommended
setting (`artifacts/api-server/src/lib/production-config.ts`). Read the start-up log after the first deploy.

## 3. Storefront on Vercel (owner: Vercel Pro and the domain)
- Buy the domain (#138) and point the apex and a wildcard `*.<domain>` at Vercel; add both to the project.
  Own shop domains on Pro need Vercel Pro (owner's decision, 2026-12-13).
- Variables: `VITE_API_URL` (API URL plus `/api`), `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`,
  `VITE_PLATFORM_DOMAIN`, `VITE_CONTROL_PLANE_SUPABASE_URL`, `VITE_CONTROL_PLANE_SUPABASE_ANON_KEY`,
  `VITE_SENTRY_DSN` (project `satio-store`). The two `VITE_CONTROL_PLANE_*` take the same values as `VITE_SUPABASE_*`.
  `VITE_*` values are read at build time: redeploy after changing one.

## 4. Scheduled jobs (owner: GitHub secrets, #135)
- `purge-due` (`.github/workflows/purge-due.yml`) needs the repository secrets `PLATFORM_API_URL` and
  `PLATFORM_SCHEDULER_SECRET` (same value as the API's). It has failed daily since 2026-12-10 on the test setup; check
  its log after setting them.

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
3. Open `shop.ilk-electronics.xyz` (the first store) and check it still works.

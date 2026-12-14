# Design note: multi-tenancy T4/T5 (runtime branding, per-host SEO, provisioning, control plane)

Status: for review. Written 2026-12-06. Spec: `docs/archive/tasks/shared-multi-tenancy.md` §6–7. Gap list: items 4.4, 4.7, 5.2, 5.3.
These parts do not need DB or API isolation (T2/T3) to be built, but **activation of a second real store does** (§3 gate).

## 1. Runtime branding (small, done in the same PR)
The admin shell read `VITE_STORE_NAME` at build time, so every store would show one name. `site_settings.store_name`
(az/ru/en) already exists and the storefront already uses it. New hook `useStoreName(locale)` reads the settings cache,
then `/site-settings`, and falls back to "Store". `AdminLayout` uses it. Left for later: `api-server/lib/whatsapp.ts`
still reads `VITE_STORE_NAME` for the OTP text. That is per-store WhatsApp (gap 4.3) and belongs to the messaging slice.

## 2. SEO per host
Facts read in code: `useDocumentHead` already sets canonical from `window.location.origin`, so canonical is per host.
Titles use `getStoreName`. `public/robots.txt` is static (`Allow: /`, no sitemap). No sitemap exists for stores.
The store is a client-rendered SPA, so crawlers that do not run JS (WhatsApp previews) see only `index.html`.

Proposal, in order:
1. **`GET /api/public/seo/robots` and `/api/public/seo/sitemap`**: take `Host` (or `X-Forwarded-Host`), resolve the
   store through `store_domains` (as `store-by-host.ts`), return plain text or XML with that host's absolute URLs
   (products, categories, CMS pages, az/ru/en). Unknown host or non-`active` store: robots `Disallow: /`, no sitemap.
2. **`vercel.json`**: for store hosts rewrite `/robots.txt` and `/sitemap.xml` to the API URLs above (platform host keeps
   its own landing files). The API base is hard-coded in the rewrite because Vercel cannot read env vars there.
3. **Provisioning stores stay out of the index**: `StoreHostGate`'s "coming soon" page sets `noindex`.
4. Out of scope: server-side rendering or prerendering for link previews. Trade-off: a small edge/API HTML shell for
   product URLs would fix WhatsApp previews but is a separate task (`docs/tasks/seo-optimization.md`).
Simplification considered: serve one sitemap from Vercel static files at build time. Rejected, it is per store and changes with catalog.

## 3. Provisioning (activate a `store_signups` reservation)
Input: store `provisioning` + `store_domains` + `store_signups(phone, owner_name)` from PR 88. Output: store `active`.
`POST /api/platform/stores/:id/activate` (super admin only). Idempotent steps, each safe to run again, progress stored in a new
`store_provisioning_steps(store_id, step, done_at, error)` table (service-role only, RLS on, store-scoped):
1. `seed`: insert default `site_settings`, `store_settings`, `payment_methods` rows for the store with `ON CONFLICT DO NOTHING`
   (defaults copied from one template; the first store is never used as a source of customer data).
2. `owner`: create the Auth user (email `<digits>.<store_id>@phoneauth.internal`, depends on gap 2.4) and the `users` row with
   `role='admin'` and `store_id`. Skip if present.
3. `domain`: confirm the `store_domains` row is verified and resolves via `store-by-host`.
4. `smoke`: call the store's own `/site-settings` and `/products` through its host; must return only that store's rows.
5. `activate`: set `stores.status='active'`; later mirror status to the control plane (§4).
**Gate:** the endpoint refuses (409) unless `MULTI_TENANT_ACTIVATION=1`, which stays off until the T2/T3 isolation matrices pass
(spec §7). Until then only steps 1 and 3 can run, so the code and tests ship without exposing a second real store.

**Built (PR 4), with two deviations from the plan above:** (1) no `store_provisioning_steps` table: each step computes `isDone()` from real state
(rows exist, domain verified, admin exists, status active), so there is no second copy of progress to drift and no migration. (2) `domain` cannot create a
domain itself; it fails with a pointer to `/api/platform/store-domains` until a verified primary exists. `POST /api/platform/store-activation/:id` (super admin)
runs `lib/platform/provision.ts`; without `MULTI_TENANT_ACTIVATION=1` only `seed` and `domain` run. The `owner` step creates the Auth user with an email unique
per store, upserts `users` with the store id and promotes through `set_user_role`; if `handle_new_user` put the row in the default store it stops with
"identity not ready" (gap 2.3). `smoke` is a data-level check, not HTTP. Added: a `register` step (CP row with `shared_store_id`, needs `PLATFORM_DOMAIN` and `PUBLIC_API_URL`; owner email is derived as `<slug>@stores.<platform domain>` because sign-up collects none). The `role-written-only-by-users-route` invariant now lists this file as a third
`set_user_role` caller, same reason as bootstrap (first admin of a store).

## 4. Control plane off one-instance-per-store (read from code 2026-12-06)
What the code does today. Control plane (CP) is its own DB (`supabase/control-plane`, chain 001..009) with a `stores` registry:
`instance_url`, `metrics_endpoint_url`, `per_store_credential_hash` (all NOT NULL), `platform_status`, `subscription_status`, plan, owner.
- **Status and quota (store → CP):** `middlewares/platformStatus.ts` and `lib/store-hooks/quota-io.ts` call `PLATFORM_STATUS_URL` / `PLATFORM_QUOTA_URL`
  over HTTP with `X-Store-Id` and `Authorization: Bearer $STORE_PLATFORM_SECRET`. The status cache is already keyed per store id (main, other thread);
  the single **env secret** is the per-instance leftover. HTTP is kept on purpose: spec §6 says the store side never holds a CP key.
- **Metrics (CP → store):** `routes/platform/metrics.ts` fetches each row's `metrics_endpoint_url` with `per_store_credential_hash` as bearer;
  `routes/store-metrics.ts` serves it (reads settings per request; still tied to one store).
- **Lifecycle** (`routes/platform/lifecycle.ts`, 590 lines): register, suspend, activate, disable write only CP `stores`; nothing writes shared `stores.status`.
- **Billing** (`lib/billing/*`), plans, notifications, audit key on CP store id only: they work unchanged for many stores.
- **Offboarding** (`lib/platform/offboarding.ts`) is a retention state machine over control-plane records only (it never reads store data), so it needs no change. The gap
  is tenant data: there is no per-store export or delete (spec §9, gap 5.6).
Decisions (to avoid a rewrite):
1. **Keep CP ids; add `shared_store_id uuid unique`** to CP `stores` (new CP migration 010). No FK rewrite for the first store's existing CP row. The header
   `X-Store-Id` carries the shared id; the CP resolves it.
2. **Per-store credential without storage:** `credential = HMAC-SHA256(PLATFORM_SECRET_MASTER, shared_store_id)`; both sides recompute it. Replaces
   `STORE_PLATFORM_SECRET`. `per_store_credential_hash` gets a fixed marker for shared stores.
3. **Registration** is a provisioning step `register` between `owner` and `smoke`: insert the CP row (`instance_url` = the primary host, `metrics_endpoint_url` =
   `<api>/api/store-metrics`, status `onboarding`, `shared_store_id`). Idempotent via the unique column.
4. **Status sync CP → shared:** after every lifecycle write, set shared `stores.status` (`active` → `active`; `onboarding` → `provisioning`; `suspended`/`disabled` → `suspended`).
   Runtime enforcement stays with the status gate (cached CP answer); `stores.status` only drives host resolution and SEO. No background job: sync on write.
5. **Metrics:** `/api/store-metrics` takes the store from the HMAC-verified `X-Store-Id`, not from env or default.
6. **Not changed:** billing, plans, notifications, audit, super-admin auth.
**Built (PRs 4.2 and 4.3):** `lib/platform/store-credential.ts` (HMAC, env `PLATFORM_SECRET_MASTER`; unset keeps the legacy `STORE_PLATFORM_SECRET`), used by the
status and quota senders, `store-metrics` and the CP verifier (`store-feed.ts` looks the row up by `id` or `shared_store_id`; linked rows use the derived credential,
others the stored one). The metrics poll sends the shared id and derived credential for linked rows. `lib/platform/shared-status.ts` copies status to shared
`stores.status` after the four lifecycle transitions (best effort, logged on failure, never touches `archived`). `notifications-proxy` still sends only the
legacy secret and no `X-Store-Id` (unchanged, not verified to work for shared stores).

**Built (4.4):** `GET /api/platform/store-export/:id` (super admin) streams every tenant table for one store as JSON lines, ordered by primary key; the table list
is generated from the schema snapshot and a test fails when it drifts; `messaging_credentials` is excluded. **Per-store hard delete is built in `store-deletion-retention.md`** (30-day retention, then `purge_store_data`). Original reasoning: per-store hard delete. 53 tenant
tables reference `stores` without cascade, and ledger tables forbid deletes by trigger, so a purge needs a reviewed SQL function and an owner retention decision. Until then
an offboarded store is set to `archived` and its data stays; delete is a manual, reviewed SQL job.

PR order for this part: 4.1 CP migration 010 + `register` step; 4.2 HMAC credential in status, quota, metrics; 4.3 lifecycle to `stores.status` sync;
4.4 per-store offboarding. The CP migration is applied to the hosted CP database by the owner through the SQL Editor, like the main chain.

## 4b. Custom domain per store (owner request 2026-12-06)
Base: `store_domains(hostname unique lower, is_primary, verified_at)` already maps host to store; `store-by-host` only accepts rows with
`verified_at`. Missing: proof of ownership, TLS, CORS and primary-host rules. Proposal:
1. **Add** (`POST /api/admin/domain`, store admin; later behind plan limits): validate hostname (no platform domain, no IP, no
   reserved), insert `store_domains` with `verified_at NULL` and new columns `verify_token`, `vercel_status`. Migration is small and
   goes in the provisioning PR. Subdomains of the platform stay auto-verified (as PR 88 does).
2. **Verify ownership**: owner creates `TXT _shop-verify.<hostname> = <verify_token>` plus a CNAME (subdomain) or A record (apex) to Vercel.
   `POST /api/admin/domain/:id/verify` resolves TXT with `dns.resolveTxt` and sets `verified_at`. No background job: the owner presses
   "check" (shops are few; a manual check is enough).
3. **Vercel + SSL**: after TXT passes, API calls Vercel "add project domain" (`POST /v10/projects/{id}/domains`) with a token held only by
   the API (`VERCEL_TOKEN`, `VERCEL_PROJECT_ID`, new env, never in the store bundle) and then polls "get domain config" for `misconfigured`.
   Vercel issues the certificate once DNS points at it. Status is shown in admin ("waiting for DNS", "active"). Removing a domain calls the delete endpoint.
   Why TXT before Vercel: stops a stranger claiming someone else's domain on our Vercel project. Vercel plan domain limits: Not verified.
4. **Primary host**: one `is_primary` per store (partial unique index). Canonical, sitemap and robots (§2) use the primary host; the other
   verified hosts answer but their canonical points at the primary; optional later 308 redirect to primary.
5. **CORS**: `isAllowedOrigin` gains a lookup of verified `store_domains` hostnames (https, no port). Cache per process 60 s keyed by hostname;
   a DB read per preflight is fine at this scale but the short cache avoids one per request. `ALLOWED_ORIGINS` stays for platform hosts only.
6. **Cookies/Auth**: sessions are per host (spec §4.1 says per-store accounts), so switching host logs a customer out. Accepted and stated in UI.
Order: subdomains first (§2, §3), custom domain after (needs the Vercel token from Ilkin, and the `PLATFORM_DOMAIN` setup). Security: the
verify token is random 128 bit; domain add is rate limited; a hostname can belong to one store only (existing unique index).

**Built (PR 3):** migration `20261207110000_store_domain_verification` (`verify_token`, one primary per store; tested only by CI schema replay,
snapshot edited by hand because no Docker here). `lib/custom-domain.ts`, super-admin routes `/api/platform/store-domains` (list, add, verify, set primary,
delete) and a CORS check for verified domains (`lib/store-origins.ts`, 60 s cache). Decision: routes are **super-admin first**; the store-admin self-serve
version reuses the same lib once T2/T3 scope admins to a store. Env: `VERCEL_TOKEN`, `VERCEL_PROJECT_ID`, optional `VERCEL_TEAM_ID` (without them verify
still works and reports `vercel: not_configured`).

## 5. PR order
1. This PR: design note + runtime branding (`useStoreName`).
2. Per-host robots/sitemap API + `vercel.json` rewrite + `noindex` on coming-soon (needs PR 88 merged for the `stores.status` rule only if used; it is independent).
3. Provisioning steps 1 and 3 + the table + tests; gate flag.
4. Custom domains (§4b): built.
5. Control plane (§4): PRs 4.1 to 4.4. Owner decisions (payment provider, prices) stay open (spec §10).

## 6. Blocked / Assumptions / Not verified
- Blocked: none.
- Assumptions: PR 88's `store_signups` shape is final; the design applies after it merges. Hosted DB gets migrations via SQL Editor.
- Not verified: Vercel external rewrites forward the original host (`X-Forwarded-Host`); behavior of Auth with email-only users (spec §12);
  Vercel domain API limits on the current plan and how DNS apex records are checked; control plane offboarding internals and exact lifecycle transition names (read only partly); template defaults for step 1 (to be read from `site_settings` migrations).

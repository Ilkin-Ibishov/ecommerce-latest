# Test and production deployments

Frontend is on to Cloudflare Workers Static Assets on `satio.website` (Namecheap → Cloudflare DNS)
and production Supabase (`satio-prod`) is separate from Test (`satio-test`). Do not put real customer data in
the **test** project.

| Part | Test / Staging (`main` branch) | Production (`production` branch) |
|---|---|---|
| **Storefront & admin** | Cloudflare Worker `satio-storefront-test` (`https://test.satio.website`, `*.test.satio.website`); Free, auto-deploys `main` | Cloudflare Worker `satio-storefront` (`https://satio.website`, `www.satio.website`, `*.satio.website`); Free, auto-deploys `production` |
| **Database** | Supabase `satio-test` (`qnqgcmggujsptgielhhr`, Frankfurt); Free, `host-migrate.yml` (old `ecommerce-warehouse` / `jcvsnoiacrknzejouxah` in Mumbai is paused) | Supabase `satio-prod` (`hitzpsmcgyehhngakalg`, Frankfurt); Free, `prod-migrate.yml`, `prod-keepalive.yml` (3d ping), `control_plane` exposed |
| **API** | Railway `ecommerce-test` (`test` env) / `api` (`https://api-test-66760bc6.up.railway.app`, trial until ~2027-01-03 then Hobby) | Railway `satio-prod` / `api` (`https://api-production-df0115cb.up.railway.app`, `ams`, trial until ~2027-01-03 then Hobby) |

Railway lives in workspace "Ilkin Ateshgah's Projects".

## Configuration (names only, never values)

- **Cloudflare Workers Builds** (account `64b750e043dc8bb286db11a1f8f79119`, zone `satio.website`):
  - `satio-storefront-test` (`main`, `npx wrangler deploy --env test`): `VITE_API_URL`, `VITE_SUPABASE_URL` (`qnqgcmggujsptgielhhr`), `VITE_SUPABASE_ANON_KEY`, `VITE_PLATFORM_DOMAIN=test.satio.website`, `VITE_SENTRY_DSN` (`satio-store`), `VITE_SENTRY_ENVIRONMENT=test`, `VITE_POSTHOG_KEY`, optional `VITE_POSTHOG_HOST` (defaults to same-origin `/ingest` Worker proxy), `VITE_MAP_SEARCH_KEY` (optional, see [delivery-map.md](delivery-map.md)). Routes `test.satio.website/*` + `*.test.satio.website/*` override `*.satio.website/*`.
  - `satio-storefront` (`production`, `npx wrangler deploy`): `VITE_API_URL`, `VITE_SUPABASE_URL` (`hitzpsmcgyehhngakalg`), `VITE_SUPABASE_ANON_KEY`, `VITE_PLATFORM_DOMAIN=satio.website`, `VITE_SENTRY_DSN` (`satio-store`), `VITE_SENTRY_ENVIRONMENT=production`, `VITE_POSTHOG_KEY`, optional `VITE_POSTHOG_HOST` (defaults to same-origin `/ingest` Worker proxy), `VITE_MAP_SEARCH_KEY` (optional, see [delivery-map.md](delivery-map.md)).
  - `VITE_*` are **build** variables (Settings > Build), read by Vite at build time; rebuild after a change.
  - Deploy via Workers Builds or Cloudflare MCP (local `wrangler` CLI may point to another account).
- **Railway `api` (`ecommerce-test`):** `NODE_ENV=production`, `SUPABASE_URL`, `VITE_SUPABASE_URL`, `CONTROL_PLANE_SUPABASE_URL`, `CONTROL_PLANE_SUPABASE_SERVICE_KEY`, `PLATFORM_DOMAIN=test.satio.website`, `MULTI_TENANT_ACTIVATION=1`, `PLATFORM_SECRET_MASTER`, `MESSAGING_CREDENTIALS_KEY` (verified 32-byte base64), `ALLOWED_ORIGINS` (includes `https://test.satio.website`), `LEGACY_FIRST_STORE_HOSTS` (includes `test.satio.website`), `RAILPACK_NODE_VERSION=24`, `RAILPACK_BUILD_CMD`, `RAILPACK_START_CMD` (`node artifacts/api-server/dist/index.mjs`: no pnpm parent, no source maps, to save RAM), `SESSION_SECRET`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ULTRAMSG_INSTANCE`, `ULTRAMSG_TOKEN`, `SENTRY_DSN`, `SENTRY_ENVIRONMENT=test`, `POSTHOG_API_KEY`, `POSTHOG_HOST`, optional `RBAC_ROLE_EDITOR` (role editor: `off` by default, store ids or `all`; [production-setup.md](production-setup.md) §2), plus optional Cloudflare R2 vars (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET=satio-media-test`, `R2_PUBLIC_URL=https://media-test.satio.website`; falls back to Supabase Storage when all 5 are unset).
- **GitHub Secrets (prod DB):** `PROD_SUPABASE_PROJECT_REF`, `PROD_SUPABASE_DB_PASSWORD`, `PROD_SUPABASE_ANON_KEY`, org-wide `SUPABASE_ACCESS_TOKEN`, `BACKUP_PASSPHRASE`.
- **Login:** OTP via UltraMsg (WhatsApp). Admin phone: `+994556195907`.

## Redeploying

- **Frontends:** automatic on push to `main` (test) or `production` (prod). `build-landing.ts` applies `VITE_PLATFORM_DOMAIN` and `VITE_API_URL` at build time.
- **API (`ecommerce-test` on Railway):** manual until Hobby plan (`RAILWAY_TOKEN` / PR #375 after ~2027-01-03):

```bash
git worktree add --detach <dir> origin/main
cd <dir>
railway link --project ecommerce-test --environment test --service api
railway up --service api --ci
```

Verify `curl https://api-test-66760bc6.up.railway.app/api/healthz` (`{"status":"ok"}`) and `https://test.satio.website/az`.

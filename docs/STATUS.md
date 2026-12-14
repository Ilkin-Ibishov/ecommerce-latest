# Project status: current state only

Last updated: 2026-12-14 (`main` & `production` at `dec94f27`; CI green: Test `49373935072`, Schema Replay `49373934474`). Under 5 KB.
Decisions: `docs/decisions.md` · Rules: `docs/business-rules.md` · Process: `docs/agent-workflow.md` · Tasks/bugs: GitHub Issues.

## Where things stand

- **Multi-tenancy T0–T5 merged** (#69–#225): store-isolation RLS, store-scoped API/storage, per-store auth/OTP/WhatsApp,
  custom domains, per-host SEO, provisioning, 30-day purge, trials. Control plane in schema `control_plane` (#372).
- **Not live for a 2nd store yet:** `MULTI_TENANT_ACTIVATION=1` is off. S15 plans, trial tracking & platform plan
  payments (#370, #379) built; paused storefronts answer 200 and refuse online orders (503).
- **Platform landing & sign-up built** (`artifacts/store/src/lib/landing/`, `POST /api/public/signup`): Satio,
  19/49/99 AZN, 14-day trial; `satio.website` active (`build-landing.ts` reads `VITE_PLATFORM_DOMAIN` / `VITE_API_URL`, #398).
- **v1 slices done:** S1–S4, P, S6–S13, S15, S16 (#368, isolation review #229). Design D shop window & shop admin
  merged (#393, closes #283/#284; `docs/design-notes/shop-redesign.md`).
- **2026-12-14 merges:** S8 (#361), S11 (#357/#362/#363), S16 (#368), plan payments (#370/#379), parallel CI
  (#371/#383), `control_plane` (#372), phone+password sign-in (#373), Sentry (#389), Design D (#393), QA/S16 fixes +
  `vitest.config.ts` (#395), Cloudflare Workers (#396), staging/prod DB workflows (#397), keep-alive & landing env (#398).
- **Test vs Production (Free plans, `docs/knowledgebase/test-deployment.md`):**
  - **Test (`main`):** Cloudflare `satio-storefront-test` (`https://test.satio.website`), Supabase `ecommerce-warehouse`
    (`jcvsnoiacrknzejouxah`, `host-migrate.yml`, newest `20261218110500_auth_ip_blocks.sql`), Railway `ecommerce-test`.
  - **Production (`production`):** Cloudflare `satio-storefront` (`https://satio.website`, `www`/`*.satio.website`),
    Supabase `satio-prod` (`hitzpsmcgyehhngakalg`, Frankfurt, 115 tables + RLS + `control_plane`; `prod-migrate.yml`
    `49376080006`, `prod-keepalive.yml` `49376429579` REST 200, `db-backup.yml`). **Needs own Production Railway API**
    (`VITE_API_URL` temporarily points to test Railway API).
- **Observability & backups:** Sentry + structured logs (#214/#389, off without DSN); daily encrypted DB backup (#177).
- **PRs & branches:** closed #110, #292, #394. Open: **#375 (Draft)** (`claude/railway-deploy-action`, waits for Hobby ~2027-01-03). Nothing in flight.

## v1 scope (owner, 2026-12-09 / 2026-12-14)

- **No online card payment** (#258 after v1), **no multi-location**, suppliers, back-in-stock notice or in-app customer
  data removal in v1. Own shop domain on Pro (`docs/design-notes/custom-domains.md`).
- **Design D** active for shop window & shop admin (#393); platform pages keep old look; font stays Inter.

## Next

1. **Production API backend:** provision a separate Production Railway `api` service connected to `satio-prod`
   (`hitzpsmcgyehhngakalg`), then point `satio-storefront` (`VITE_API_URL`, `wrangler.jsonc` `API_ORIGIN`) to it.
2. **Test Railway redeploy:** run manual `railway up` on `ecommerce-test` so `/api/delivery-*` and `control_plane`
   `purge-due` go live (fixes scheduled `Purge due stores` failures).
3. **Production launch (#168, #230):** complete `docs/knowledgebase/production-setup.md` preflight & smoke checks.
4. **Design D follow-ups:** #390–#392 (`docs/design-notes/shop-redesign.md`) and `docs/audits/s12-open-items.md`.

## Waiting on the owner (`blocked:owner`)

- Optional `satio.az` domain (#138; `satio.website` active), seller interviews (#261), demo outreach (#265).
- Railway env vars (#136), `purge-due` secrets (#135), Railway Hobby plan when trial ends ~2027-01-03 (PR #375).
- Carried from 2026-12-06: staff delivery fee, `AnnouncementBar` text, 3 M4 minors, "not selling" floor, SHL-010 banner,
  `google-developer-knowledge` API key.

## Open engineering & business items

- DB hardening #246–#250; S16 SQL leftovers #366 (D8c/D8e) & #367 (D6); redesign #390–#392; refactors #140, #152–#154.
- Carried: `track_stock` minor-10 race, `chk_orders_fee_before_dispatch` (`NOT VALID`), `m4-stock-signals.unit.test.ts`,
  `stk-receipts-ui.contract.test.ts:117` one-off flake.
- Business: 500-product catalog owner; design-partner agreement.

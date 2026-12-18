# Project status: current state only

Last updated: 2026-12-18. `main` = `a07aa2ae` (#462 merged). Newest migration `20261218130100_admin_save_product_barcode.sql`. Under 5 KB.
Decisions: `docs/decisions.md` · Rules: `docs/business-rules.md` · Process: `docs/agent-workflow.md` · Tasks/bugs: GitHub Issues.

## Where things stand

- **Multi-tenancy T0–T5 merged** (#69–#225): store-isolation RLS, store-scoped API/storage, per-store auth/OTP/WhatsApp,
  custom domains, per-host SEO, provisioning, 30-day purge, trials. Control plane in schema `control_plane` (#372).
- **Test API activation on:** `MULTI_TENANT_ACTIVATION=1` is active on `ecommerce-test` (`PLATFORM_DOMAIN=test.satio.website`).
  S15 plans, trial tracking & platform plan payments (#370, #379) built; paused storefronts answer 200 and refuse online orders (503).
- **Platform landing & sign-up built** (`artifacts/store/src/lib/landing/`, `POST /api/public/signup`): Satio,
  19/49/99 AZN, 14-day trial; `satio.website` active (`build-landing.ts` reads `VITE_PLATFORM_DOMAIN` / `VITE_API_URL`, #398).
- **v1 slices done:** S1–S4, P, S6–S13, S15, S16 (#368, isolation review #229). Design D shop window & shop admin
  merged (#393, closes #283/#284; `docs/design-notes/shop-redesign.md`).
- **2026-12-16 – 12-18 merges:** counter zero-sale guard (#451), Sentry fixes (#457), pending-order holds (#459),
  stale store-by-host (#460), Playwright CT i18n (#461), barcode camera scanning (#458), Antigravity skills + safety
  hooks (#463), test-suite cleanup (#462: obsolete/mock-only tests pruned, offline API tests in `tests/unit/` run by
  `env-validation` in the `unit` CI job, `api-integration` no longer double-runs them).
- **Test vs Production (Free plans, `docs/knowledgebase/test-deployment.md`):**
  - **Test (`main`):** Cloudflare `satio-storefront-test` (`https://test.satio.website`), Supabase `satio-test`
    (`qnqgcmggujsptgielhhr`, Frankfurt, `host-migrate.yml`; old `jcvsnoiacrknzejouxah` paused), Railway `ecommerce-test` (`ams`, `MESSAGING_CREDENTIALS_KEY` & `PLATFORM_SECRET_MASTER` set).
  - **Production (`production`):** Cloudflare `satio-storefront` (`https://satio.website`, `www`/`*.satio.website`),
    Supabase `satio-prod` (`hitzpsmcgyehhngakalg`, Frankfurt, 115 tables + RLS + `control_plane`; `prod-migrate.yml`
    `49376080006`, `prod-keepalive.yml` `49376429579` REST 200, `db-backup.yml`). **Needs own Production Railway API**
    (`VITE_API_URL` temporarily points to test Railway API).
- **Observability & backups:** Sentry + structured logs (#214/#389, off without DSN); daily encrypted DB backup (#177).
- **CI on `a07aa2ae`:** Test `50294578938`, Schema Replay `50294579142`.
- **PRs & branches:** open PR only **#375 (Draft)** (`claude/railway-deploy-action` `70b67e3`, waits for Hobby ~2027-01-03).
  Unmerged branches without an open PR: `fix/pwa-store-app-icon` `e80fb2c` (no PR yet, owner to decide),
  `claude/slice-cycle-pointer` `f01a89f`, `claude/project-thread-o7d10u` `3cc3c5b`. Stale (PR closed/merged, safe to
  delete): `claude/admin-fix-f2-openapi-operations`, `claude/db-backup-170`, `claude/product-create-page`,
  `claude/project-thread-e1k6so`, `claude/project-thread-qpb8yz`, `claude/qa-storefront-ui`, `vercel/install-and-configure-vercel-w-8sjjd0`.
  `production` is 117 commits behind `main`. Nothing running.

## v1 scope (owner, 2026-12-09 / 2026-12-14)

- **No online card payment** (#258 after v1), **no multi-location**, suppliers, back-in-stock notice or in-app customer
  data removal in v1. Own shop domain on Pro (`docs/design-notes/custom-domains.md`).
- **Design D** active for shop window & shop admin (#393); platform pages keep old look; font stays Inter.

## Next

1. **Production API:** the owner runs `scripts/setup-prod-api.ps1` (#400), then point `satio-storefront`
   (`VITE_API_URL`, `wrangler.jsonc` `API_ORIGIN`, `DEFAULT_API_ORIGIN`) at the new URL.
2. **Production launch (#168, #230):** `docs/knowledgebase/production-setup.md` preflight and smoke checks.
3. **After launch:** own shop domains are still coded for Vercel; `docs/audits/s12-open-items.md`.

## Waiting on the owner (`blocked:owner`)

- Optional `satio.az` domain (#138; `satio.website` active), seller interviews (#261), demo outreach (#265).
- Run the production API script (#230), Railway Hobby plan when trial ends ~2027-01-03 (PR #375).
- Carried from 2026-12-06: staff delivery fee, `AnnouncementBar` text, 3 M4 minors, "not selling" floor, SHL-010 banner,
  `google-developer-knowledge` API key.

## Open engineering & business items

- DB hardening #246–#250; S16 SQL leftovers #366 (D8c/D8e) & #367 (D6); refactors #140, #152–#154.
- Carried: `track_stock` minor-10 race, `chk_orders_fee_before_dispatch` (`NOT VALID`), one-off 5 s timeouts under
  full local load (`stk-receipts-ui.contract.test.ts:117`, `s4-order-stock-ui.test.ts:64`; both pass alone).
- Business: 500-product catalog owner; design-partner agreement.

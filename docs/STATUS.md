# Project status: current state only

Last updated: 2026-12-22 (facts only; a full handoff is due). `main` = `ec05352a` (#562 merged). Newest migration `20261223090600_order_views_schedule.sql`. Under 5 KB.
Decisions: `docs/decisions.md` · Rules: `docs/business-rules.md` · Process: `docs/agent-workflow.md` · Tasks/bugs: GitHub Issues.

## Where things stand

- **Multi-tenancy T0–T5 merged** (#69–#225): store-isolation RLS, store-scoped API/storage, per-store auth/OTP/WhatsApp,
  custom domains, per-host SEO, provisioning, 30-day purge, trials. Control plane in schema `control_plane` (#372).
- **Test API activation on:** `MULTI_TENANT_ACTIVATION=1` is active on `ecommerce-test` (`PLATFORM_DOMAIN=test.satio.website`).
  S15 plans, trial tracking & platform plan payments (#370, #379) built; paused storefronts answer 200 and refuse online orders (503).
- **Platform landing & sign-up built** (`artifacts/store/src/lib/landing/`, `POST /api/public/signup`): Satio,
  19/49/99 AZN, 14-day trial; `satio.website` active (`build-landing.ts` reads `VITE_PLATFORM_DOMAIN` / `VITE_API_URL`, #398).
- **v1 slices done:** S1–S4, P, S6–S13, S15, S16 (#368, isolation review #229). Design D shop window & shop admin
  merged (#393, closes #283/#284; `docs/archive/design-notes/shop-redesign.md`).
- **Recent merges (#451–#594):** see `git log`. Offline API tests live in `tests/unit/` and run by `env-validation`
  in the `unit` CI job; `api-integration` does not double-run them (#462).
- **Test vs Production (Free plans, `docs/knowledgebase/test-deployment.md`):**
  - **Test (`main`):** Cloudflare `satio-storefront-test` (`https://test.satio.website`), Supabase `satio-test`
    (`qnqgcmggujsptgielhhr`, Frankfurt, `host-migrate.yml`; old `jcvsnoiacrknzejouxah` paused), Railway `ecommerce-test` (`test` env, `https://api-test-66760bc6.up.railway.app`, `ams`).
  - **Production (`production`):** Cloudflare `satio-storefront` (`https://satio.website`, `www`/`*.satio.website`),
    Supabase `satio-prod` (`hitzpsmcgyehhngakalg`, Frankfurt, `prod-migrate.yml`, `prod-keepalive.yml`, `db-backup.yml`, `platform_admins` configured), Railway `satio-prod` / `api` (`https://api-production-df0115cb.up.railway.app`, `ams`).
- **Observability & backups:** Sentry + structured logs (#214/#389, off without DSN); daily encrypted DB backup (#177).
- **PRs & branches:** open PR **#375 (Draft)** (`claude/railway-deploy-action` `70b67e3`, waits for Hobby ~2027-01-03).
  Feature branch `feat/bank-commission-407` (`f9b2afd`, #407: design note #567 and schema #573 merged into it; PR 3
  next). Also `claude/google-maps-address-selection-529be9`, `design-578` and `production` (behind `main`).

## v1 scope

Owner's cuts and design D: `docs/decisions.md` (no online card payment #258, no multi-location, suppliers, back-in-stock
notice or in-app customer data removal; own shop domain on Pro, `docs/archive/design-notes/custom-domains.md`).

## Next

1. **Production launch (#168, #230):** run `pnpm run launch:preflight` and `pnpm run launch:smoke` against `https://api-production-df0115cb.up.railway.app` / `satio.website`.
2. **After launch:** own shop domains are still coded for Vercel; `docs/audits/s12-open-items.md`.

## Waiting on the owner (`blocked:owner`)

- Optional `satio.az` domain (#138; `satio.website` active), seller interviews (#261), demo outreach (#265).
- Production smoke OTP phones (#168), Railway Hobby plan when trial ends ~2027-01-03 (PR #375).
- Carried from 2026-12-06: staff delivery fee, `AnnouncementBar` text, 3 M4 minors, "not selling" floor, SHL-010 banner,
  `google-developer-knowledge` API key.

## Open engineering & business items

- DB hardening #246–#250; S16 SQL leftovers #366 (D8c/D8e) & #367 (D6); refactors #140, #152–#154.
- Carried: `track_stock` minor-10 race, `chk_orders_fee_before_dispatch` (`NOT VALID`), one-off 5 s timeouts under
  full local load (`stk-receipts-ui.contract.test.ts:117`, `s4-order-stock-ui.test.ts:64`; both pass alone).
- Business: 500-product catalog owner; design-partner agreement.

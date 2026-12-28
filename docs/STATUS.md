# Project status: current state only

Last updated: 2026-12-28. `main` = `d46de879` (#786). Newest migration
`20261227221100_product_images_variant_id.sql`. Refresh the facts with `pnpm run status:facts`. Under 5 KB.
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
- **Merged 2026-12-23 to 28:** goods receipt control (#602, #603), gift orders (#694), audit log and product status
  (#682, #691), Pul v2 without the bank tab (#697–#699), order numbers and closed days (#717, #720), WhatsApp through
  Evolution (#735), Vercel removed (#730), speed work (#745, #747), refactor waves 1–4 (#746, #748), backend audit
  fixes (#752), product variants (#780). Proof: Test `52253737615` green on #786's branch (no Test run on push to `main`, by
  design); Host Migrate `52241665097` green on `main`.
- **Test vs Production (Free plans, `docs/knowledgebase/test-deployment.md`):**
  - **Test (`main`):** Cloudflare `satio-storefront-test` (`https://test.satio.website`), Supabase `satio-test`
    (`qnqgcmggujsptgielhhr`, Frankfurt, `host-migrate.yml`; old `jcvsnoiacrknzejouxah` paused), Railway `ecommerce-test` (`test` env, `https://api-test-66760bc6.up.railway.app`, `ams`).
  - **Production (`production`):** Cloudflare `satio-storefront` (`https://satio.website`, `www`/`*.satio.website`),
    Supabase `satio-prod` (`hitzpsmcgyehhngakalg`, Frankfurt, `prod-migrate.yml`, `prod-keepalive.yml`, `db-backup.yml`, `platform_admins` configured), Railway `satio-prod` / `api` (`https://api-production-df0115cb.up.railway.app`, `ams`).
- **Observability & backups:** Sentry + structured logs (#214/#389, off without DSN); PostHog EU analytics & replay (#644, off without key); daily encrypted DB backup (#177).
- **PRs & branches:**
  - **#375 (Draft)** `claude/railway-deploy-action` `70b67e3`: waits for Railway Hobby (~2027-01-03).
  - `feat/bank-commission-407` `f9b2afd`: open PRs #608 (PR 3) and #609 (PR 4, on top of #608); merges into `main` only
    when finished. The Pul v2 bank tab waits for it.
  - Not merged, no PR: `claude/google-maps-address-selection-529be9` `c5e4367`, `design-578` `6bc276a`,
    `fix/753-reorder-low-stock-ux` `2732fc8`. `production` `99de4b4` (2026-12-26) is behind `main`.

## v1 scope

Owner's cuts and design D: `docs/decisions.md` (no online card payment #258, no multi-location, suppliers, back-in-stock
notice or in-app customer data removal; own shop domain on Pro, `docs/archive/design-notes/custom-domains.md`).

## Next

1. **QA Pass 1 bugs (#755), all `v1 pilot` p1:** #757, #758, #763, #764, #765, #772, #775, #776, #781, #782.
2. **Production launch (#168, #230):** run `pnpm run launch:preflight` and `pnpm run launch:smoke` against
   `https://api-production-df0115cb.up.railway.app` / `satio.website`. Other `v1 pilot` issues: #424, #435, #543, #724.

## Waiting on the owner (`blocked:owner`)

- Legal entity details on the landing (#424).
- Seller interviews (#261), demo outreach (#265), paid-plan gateway (#232); optional `satio.az` domain.
- Production smoke OTP phones (#168), Railway Hobby plan when trial ends ~2027-01-03 (PR #375).
- Carried from 2026-12-06: staff delivery fee, `AnnouncementBar` text, 3 M4 minors, "not selling" floor, SHL-010 banner,
  `google-developer-knowledge` API key.

## Open engineering & business items

- DB hardening #246–#250; S16 SQL leftovers #366 (D8c/D8e) & #367 (D6); refactors #140, #152, #154.
- Carried: `track_stock` minor-10 race, `chk_orders_fee_before_dispatch` (`NOT VALID`), one-off 5 s timeouts under
  full local load (`stk-receipts-ui.contract.test.ts:117`, `s4-order-stock-ui.test.ts:64`; both pass alone).
- Business: 500-product catalog owner; design-partner agreement.

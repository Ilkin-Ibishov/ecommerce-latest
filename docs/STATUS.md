# Project status: current state only

Last updated: 2026-12-22 (full handoff, #597). `main` = `ec05352a` (#562 merged 16:14 UTC). Newest migration
`20261223090600_order_views_schedule.sql`. Under 5 KB.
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
- **Merged 2026-12-21/22 (#572–#594):** till line discount (#580, #582, #585), till favourites (#583), one-call till
  search (#589, #590), checkout code places the order (#591), web image search removed (#592), delivery schedule DB
  (#593, #506/#508), keyboard/scan goods receipt (#594), tracked order by short ID (#562), CI flake fixes (#576),
  Sentry replay and cron check-in (#577). Proof: Test `51105428814` green on #562's head (no Test run on push to `main`,
  by design); Host Migrate `51104787570` green. No background job is running.
- **Test vs Production (Free plans, `docs/knowledgebase/test-deployment.md`):**
  - **Test (`main`):** Cloudflare `satio-storefront-test` (`https://test.satio.website`), Supabase `satio-test`
    (`qnqgcmggujsptgielhhr`, Frankfurt, `host-migrate.yml`; old `jcvsnoiacrknzejouxah` paused), Railway `ecommerce-test` (`test` env, `https://api-test-66760bc6.up.railway.app`, `ams`).
  - **Production (`production`):** Cloudflare `satio-storefront` (`https://satio.website`, `www`/`*.satio.website`),
    Supabase `satio-prod` (`hitzpsmcgyehhngakalg`, Frankfurt, `prod-migrate.yml`, `prod-keepalive.yml`, `db-backup.yml`, `platform_admins` configured), Railway `satio-prod` / `api` (`https://api-production-df0115cb.up.railway.app`, `ams`).
- **Observability & backups:** Sentry + structured logs (#214/#389, off without DSN); daily encrypted DB backup (#177).
- **PRs & branches:**
  - **#598** `chore/agent-files-audit` `f6afbd8`: agent files audit; owner merges. The #597 PR builds on it.
  - **#596** `feat/delivery-time-api` `5ae3311`: delivery time API (#506, #508), open for review.
  - **#375 (Draft)** `claude/railway-deploy-action` `70b67e3`: waits for Railway Hobby (~2027-01-03).
  - `feat/bank-commission-407` `f9b2afd`: #567 (design note) and #573 (schema) merged into it; AGY builds the
    rest; merges into `main` only when finished.
  - Not merged, no PR: `claude/google-maps-address-selection-529be9` `c5e4367`, `design-578` `6bc276a`.
    `production` `f7d5ca9` is behind `main`.

## v1 scope

Owner's cuts and design D: `docs/decisions.md` (no online card payment #258, no multi-location, suppliers, back-in-stock
notice or in-app customer data removal; own shop domain on Pro, `docs/archive/design-notes/custom-domains.md`).

## Next

1. Owner merges #598, then the #597 PR; review #596.
2. **Production launch (#168, #230):** run `pnpm run launch:preflight` and `pnpm run launch:smoke` against
   `https://api-production-df0115cb.up.railway.app` / `satio.website`. Other `v1 pilot` issues: #424, #435, #543.
3. **After launch:** own shop domains still call the Vercel API (#415); retire the legacy Vercel project (#599).

## Waiting on the owner (`blocked:owner`)

- Legal entity details on the landing (#424); keep or delete the legacy Vercel project (#599); own-domain move (#415).
- Seller interviews (#261), demo outreach (#265), paid-plan gateway (#232); optional `satio.az` domain.
- Production smoke OTP phones (#168), Railway Hobby plan when trial ends ~2027-01-03 (PR #375).
- Carried from 2026-12-06: staff delivery fee, `AnnouncementBar` text, 3 M4 minors, "not selling" floor, SHL-010 banner,
  `google-developer-knowledge` API key.

## Open engineering & business items

- DB hardening #246–#250; S16 SQL leftovers #366 (D8c/D8e) & #367 (D6); refactors #140, #152–#154; standing-admin
  OTP race in tests #575.
- Carried: `track_stock` minor-10 race, `chk_orders_fee_before_dispatch` (`NOT VALID`), one-off 5 s timeouts under
  full local load (`stk-receipts-ui.contract.test.ts:117`, `s4-order-stock-ui.test.ts:64`; both pass alone).
- Business: 500-product catalog owner; design-partner agreement.

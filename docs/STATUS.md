# Project status: current state only

Last updated: 2026-12-29. `main` = `6a5359f6` (#863). Newest migration `20261228160100_order_item_pin_variant_backfill.sql`. Refresh the facts with `pnpm run status:facts`. Under 5 KB.
Decisions: `docs/decisions.md` · Rules: `docs/business-rules.md` · Process: `docs/agent-workflow.md` · Tasks/bugs: GitHub Issues.

## Where things stand

- **Multi-tenancy T0–T5 merged** (#69–#225): store-isolation RLS, store-scoped API/storage, per-store auth/OTP/WhatsApp, custom domains, per-host SEO, provisioning, 30-day purge, trials. Control plane in `control_plane` (#372).
- **Test API activation on:** `MULTI_TENANT_ACTIVATION=1` on `ecommerce-test` (`PLATFORM_DOMAIN=test.satio.website`). S15 plans, trials & platform payments (#370, #379) built; paused storefronts answer 200 and refuse online orders (503).
- **Platform landing & sign-up** (`artifacts/store/src/lib/landing/`, `POST /api/public/signup`): Satio, 19/49/99 AZN, 14-day trial; `satio.website` active (`VITE_PLATFORM_DOMAIN` / `VITE_API_URL`, #398).
- **v1 slices done:** S1–S4, P, S6–S13, S15, S16 (#368, isolation #229); Design D shop window & admin (#393, `docs/archive/design-notes/shop-redesign.md`).
- **Merged 2026-12-23 to 28:** goods receipt (#602, #603), gift orders (#694), audit log & product status (#682, #691), Pul v2 sans bank tab (#697–#699), order numbers & closed days (#717, #720), Evolution WhatsApp (#735), Vercel removed (#730), speed (#745, #747), refactors (#746, #748), audit fixes (#752), variants (#780).
- **Merged 2026-12-28 to 29:** QA Pass 1 & journey/pilot bug fixes (#838–#864: #486, #756, #759, #760, #761, #762, #766, #767, #768, #769, #770, #771, #774, #777, #778, #779, #783, #784, #800, #801, #822, #823, #824, #826, #833, #850) and closed obsolete #724. Proof: CI green on every merged PR through #863 (`6a5359f6`); Host Migrate `52358982126` green on `main`; Railway `ecommerce-test` (`test` / `api`) deployed at `5ce2155a` (`4cb79454-6fba-4e10-a067-6562339dc703`, verified `/api/healthz` 200 and `/api/size-guides/...` 200 null; `#863` is storefront-only, auto-deployed by Cloudflare `satio-storefront-test`).
- **Test vs Production (`docs/knowledgebase/test-deployment.md`):**
  - **Test (`main`):** Cloudflare `satio-storefront-test` (`https://test.satio.website`), Supabase `satio-test` (`qnqgcmggujsptgielhhr`, `host-migrate.yml`), Railway `ecommerce-test` (`https://api-test-66760bc6.up.railway.app`).
  - **Production (`production`):** Cloudflare `satio-storefront` (`https://satio.website`), Supabase `satio-prod` (`hitzpsmcgyehhngakalg`, `prod-migrate.yml`, `prod-keepalive.yml`, `db-backup.yml`), Railway `satio-prod` / `api` (`https://api-production-df0115cb.up.railway.app`).
- **Observability & backups:** Sentry + structured logs (#214/#389, off without DSN); PostHog EU (#644, off without key); daily encrypted DB backup (#177).
- **In flight:** Nothing running (0 open fix PRs, all merged branches/worktrees cleaned).
- **Open PRs & branches:**
  - `#375` (Draft) `claude/railway-deploy-action`: waits for Railway Hobby (~2027-01-03).
  - `feat/bank-commission-407`: open PRs `#608` (PR 3) and `#609` (PR 4), far behind `main`, not a `v1 pilot` blocker; Pul v2 bank tab waits for it.
  - `production` is behind `main` until owner promotes.

## v1 scope

Owner's cuts and design D in `docs/decisions.md` (no online card payment #258, no multi-location, suppliers, back-in-stock notice or in-app customer data removal; own shop domain on Pro, `docs/archive/design-notes/custom-domains.md`).

## Waiting on owner (blocking next work)

- `#467` (`v1 pilot`, Tier M): add `counter_sales` to `get_dashboard_summary` SQL or rename label to "Onlayn sifarişlər"?
- `#753` (`v1 pilot`, p1): issue body truncated mid-item 1; needs items 2–4.
- `#367` (`v1 pilot`, Tier L): fail-closed service-role without store header — needs `docs/design-notes/` note & owner approval before coding.
- `#424` (`v1 pilot`, `blocked:owner`): legal entity placeholders (VÖEN, contact) & EN landing / demo store.
- `#773` / `#831` (`v1.1`): non-fiscal counter receipt wording (§5 open rule) & held-sale cash handling decision.

## Next

1. Resolve owner decisions above (`#467`, `#753`, `#367` design note, `#424`), plus remaining `v1 pilot` tasks (`#435`, `#543`, `#544`, close `#755` once `#773` settled).
2. Production launch (`#168`, `#230`): `pnpm run launch:preflight` and `pnpm run launch:smoke` against prod (`api-production-df0115cb.up.railway.app` / `satio.website`). `v1.1` backlog: 41 open issues.

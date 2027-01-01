# Project status: current state only

Last updated: 2027-01-01. `main` = `c3125ae5` (#972). Newest migration `20261231130100_write_off_loss_person.sql`. Refresh the facts with `pnpm run status:facts`. Under 5 KB.
Decisions: `docs/decisions.md` · Rules: `docs/business-rules.md` · Process: `docs/agent-workflow.md` · Tasks/bugs: GitHub Issues.

## Where things stand

- **Multi-tenancy T0–T5 merged** (#69–#225): store-isolation RLS, store-scoped API/storage, per-store auth/OTP/WhatsApp, custom domains, per-host SEO, provisioning, 30-day purge, trials. Control plane in `control_plane` (#372).
- **Test API activation on:** `MULTI_TENANT_ACTIVATION=1` on `ecommerce-test` (`PLATFORM_DOMAIN=test.satio.website`). S15 plans, trials & platform payments (#370, #379) built; paused storefronts answer 200 and refuse online orders (503).
- **Platform landing & sign-up** (`artifacts/store/src/lib/landing/`, `POST /api/public/signup`): Satio, 19/49/99 AZN, 14-day trial; `satio.website` active (`VITE_PLATFORM_DOMAIN` / `VITE_API_URL`, #398).
- **v1 slices done:** S1–S4, P, S6–S13, S15, S16 (#368, isolation #229); Design D shop window & admin (#393, `docs/archive/design-notes/shop-redesign.md`).
- **Merged 2026-12-23 to 2027-01-01:** goods receipt, gifts, audit/product status, Pul v2, order numbers, Evolution WhatsApp, Vercel out, variants, QA/pilot fixes (#838–#864), service-role fail-closed (#905/#367), write-off (#925), Alış panel (#939–#942), Cursor agent-context + `docs/product.md` (#956).
- **Test check 2027-01-01 ~23:20 Asia/Baku (read-only):** Cloudflare `satio-storefront-test` build for #956 succeeded (23:16 Asia/Baku); `https://test.satio.website/` and `/az` 200. Railway `ecommerce-test` `api`/`evolution` Online; latest `api` deploy SUCCESS 11:41 Asia/Baku; `/api/healthz` 200. Git SHA of that deploy was not returned. Supabase `satio-test` `ACTIVE_HEALTHY`; applied `20261231130100`. Last Host Migrate on `main`: success 2026-12-31 13:58 Asia/Baku, `3f16eb3a` (#925). PR #956 head `2fcb1b4a`: `tier`, `changes`, `unit`, `bundle-size`, `integration-e2e`, GHAS, GitGuardian success. `test.yml` does not run on push to `main`.
- **Test vs Production (`docs/knowledgebase/test-deployment.md`):**
  - **Test (`main`):** Cloudflare `satio-storefront-test` (`https://test.satio.website`), Supabase `satio-test` (`qnqgcmggujsptgielhhr`, `host-migrate.yml`), Railway `ecommerce-test` (`https://api-test-66760bc6.up.railway.app`).
  - **Production (`production`):** Cloudflare `satio-storefront` (`https://satio.website`), Supabase `satio-prod` (`hitzpsmcgyehhngakalg`, `prod-migrate.yml`, `prod-keepalive.yml`, `db-backup.yml`), Railway `satio-prod` / `api` (`https://api-production-df0115cb.up.railway.app`). Git tip `1be2ecde` (#955) promotes `main` through #942 (`78b2eaff`). Live production Railway, Cloudflare and `satio-prod` were not opened.
- **Observability & backups:** Sentry + structured logs (#214/#389, off without DSN); PostHog EU (#644, off without key); daily encrypted DB backup (#177).
- **In flight:** Nothing running.
- **Open PRs & branches:**
  - `#375` (Draft) `claude/railway-deploy-action`: waits for Railway Hobby (~2027-01-03).
  - `feat/bank-commission-407`: open PRs `#608` (PR 3) and `#609` (PR 4), far behind `main`, not a `v1 pilot` blocker; Pul v2 bank tab waits for it.
  - `#954` `feat/943-pr7-till` into `feat/mobile-admin-audit-943` (till favourites on phones).
  - Git `production` `1be2ecde` is behind `main` `c3125ae5` until the owner promotes.

## v1 scope

Owner's cuts and design D in `docs/decisions.md` (no online card payment #258, no multi-location, supplier returns or price lists (suppliers are an optional name on a receipt, #486), back-in-stock notice or in-app customer data removal; own shop domain on Pro, `docs/archive/design-notes/custom-domains.md`).

## Waiting on owner (blocking next work)

- `#467` (`v1 pilot`): add `counter_sales` to `get_dashboard_summary` SQL or rename label to "Onlayn sifarişlər"?
- `#424` (`v1 pilot`, `blocked:owner`): legal entity placeholders (VÖEN, contact) & EN landing / demo store.
- `#773` / `#831` (`v1.1`): non-fiscal counter receipt wording (§5 open rule) & held-sale cash handling decision.

## Next

1. Resolve owner decisions above (`#467`, `#424`), plus remaining `v1 pilot` tasks (`#435`, `#543`, `#544`, close `#755` once `#773` settled).
2. Production launch (`#168`, `#230`): `pnpm run launch:preflight` and `pnpm run launch:smoke` against prod (`api-production-df0115cb.up.railway.app` / `satio.website`). `v1.1` backlog: 49 open issues.

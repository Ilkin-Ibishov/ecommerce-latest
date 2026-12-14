# Project status: current state only

Last updated: 2026-12-14 (`main` at `c411f9e3`, #393 + post-QA S16/UI fixes). Under 5 KB.
Decisions: `docs/decisions.md` · Rules: `docs/business-rules.md` · Process: `docs/agent-workflow.md` · Tasks/bugs: GitHub Issues.

## Where things stand

- **Multi-tenancy T0–T5 merged** (#69–#225): store-isolation RLS, store-scoped API/storage, per-store auth/OTP/WhatsApp,
  custom domains, per-host SEO, provisioning, 30-day purge, trials. Control plane in schema `control_plane` (#372).
- **Not live for a 2nd store yet:** `MULTI_TENANT_ACTIVATION=1` is off. S15 plans, trial tracking and platform plan
  payments (#370, #379) are built; paused storefronts answer 200 and refuse online orders (503).
- **Platform landing & sign-up built** (`artifacts/store/src/lib/landing/`, `POST /api/public/signup`): Satio,
  19/49/99 AZN, 14-day trial; domain open (#138).
- **v1 slices done:** S1–S4, P, S6–S13, S15, S16 (#368, isolation review #229). Design D shop window & shop admin
  merged (#393, closes #283/#284; `docs/design-notes/shop-redesign.md`).
- **2026-12-14 key merges:** S8 (#361), S11 (#357/#362/#363), S16 (#368), Vercel main-only (#369), plan payments
  (#370/#379), lighter & parallel CI (#371/#383), `control_plane` schema (#372), phone+password sign-in (#373),
  CORS 403 (#385), Sentry logs/traces (#389), Design D (#393), plus S16 API isolation (#364/#365/#366 A6),
  `purge-due` 503 guard, checkout caret/CTA polish, and root `vitest.config.ts`.
- **Observability & backups:** Sentry + structured logs (#214/#389, off without DSN); daily encrypted DB backup (#177).
- **Hosted test DB `jcvsnoiacrknzejouxah`:** `host-migrate.yml` applies migrations on `main` push (newest:
  `20261218110500_auth_ip_blocks.sql`). Deploy details: `docs/knowledgebase/test-deployment.md`. **No production project exists.**
- **PRs:** closed #110, #292. Open: **#375 (Draft)** (Railway deploy action; parked until Hobby plan ~2027-01-03),
  **#394 (Draft)** (Vercel Web Analytics).

## v1 scope (owner, 2026-12-09 / 2026-12-14)

- **No online card payment** (#258 after v1), **no multi-location**, suppliers, back-in-stock notice or in-app customer
  data removal in v1. Own shop domain on Pro (`docs/design-notes/custom-domains.md`).
- **Design D** active for shop window & shop admin (#393); platform pages keep old look; font stays Inter.

## Next

1. **Production launch (#168, #230):** `docs/knowledgebase/production-setup.md` (preflight & smoke ready); waits on owner.
2. **Test Railway redeploy:** run manual `railway up` so `/api/delivery-*` and `control_plane` `purge-due` go live on test.
3. **Design D follow-ups:** #390–#392 (`docs/design-notes/shop-redesign.md`) and `docs/audits/s12-open-items.md`.

## Waiting on the owner (`blocked:owner`)

- Domain satio.az (#138), seller interviews (#261), demo outreach (#265).
- Railway env vars (#136), `purge-due` secrets (#135), control-plane setup (`production-setup.md` §1.5), Railway Hobby
  plan when trial ends ~2027-01-03 (PR #375 parked until then).
- Carried from 2026-12-06: staff delivery fee, `AnnouncementBar` text, 3 M4 minors, "not selling" floor, SHL-010 banner,
  `google-developer-knowledge` API key.

## Open engineering & business items

- DB hardening #246–#250; S16 SQL leftovers #366 (D8c/D8e) & #367 (D6); redesign #390–#392; refactors #140, #152–#154.
- Carried: `track_stock` minor-10 race, `chk_orders_fee_before_dispatch` (`NOT VALID`), `m4-stock-signals.unit.test.ts`,
  `stk-receipts-ui.contract.test.ts:117` one-off flake.
- Business: 500-product catalog owner; design-partner agreement.

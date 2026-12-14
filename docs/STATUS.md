# Project status: current state only

Last updated: 2026-12-14 (`main` at `c411f9e3`, #393). Entry point for new sessions; under 5 KB.
Decisions: `docs/decisions.md`. Rules: `docs/business-rules.md`. Process: `docs/agent-workflow.md`.
Tasks, bugs and owner blockers live in GitHub Issues.

## Where things stand

- **`main` is at `c411f9e3`** (#393, 2026-12-14). Run `pnpm run status:facts` first; if `main` moved, read the merges.
- **Multi-tenancy T0–T5 is built and merged** (#69–#225): store-isolation RLS, store-scoped API/storage, per-store
  auth/OTP/WhatsApp, custom domains, per-host SEO, provisioning, 30-day purge, trials. Control plane lives in
  schema `control_plane` (#372; `docs/design-notes/control-plane-schema.md`).
- **A second real store is not live:** `MULTI_TENANT_ACTIVATION=1` is not set. S15 plans, trial tracking and
  platform plan payments (#370, #379) are built; paused storefronts answer 200 and refuse online orders (503).
- **Platform landing & sign-up built** (`artifacts/store/src/lib/landing/`, `POST /api/public/signup`): Satio,
  19/49/99 AZN, 14-day trial; domain open (#138).
- **v1 slices done:** S1–S4 (stock/cost), P (UI base), S6 (till payments), S7 (till close & courier hand-over),
  S8 (money page, #361), S9 (manual orders), S10 (delivery), S11 (returns & exchange, #357, #362, #363),
  S13 (gift boxes), S15 (plans & trial), S16 (launch gate, #368). S12 catalog/reviews done (`docs/audits/s12-open-items.md`).
- **2026-12-14 merges:** S8 money page (#361), S11 returns/exchange (#357, #362, #363), S16 launch gate (#368;
  isolation review passed #229), Vercel main-only (#369), platform plan payments (#370), lighter CI (#371),
  `control_plane` schema (#372), phone+password sign-in with WhatsApp reset (#373), Railway `.rgignore` (#377),
  platform plan columns (#379), parallel CI `integration-e2e` (#383), CORS 403 (#385), registry backfill (#386),
  Sentry logs/traces (#389), Design D shop window & shop admin redesign (#393, closes #283/#284;
  `docs/design-notes/shop-redesign.md`).
- Sentry and structured logs (#214, #389), off without a DSN. Daily encrypted DB backup (#177).
- **Hosted test DB `jcvsnoiacrknzejouxah`:** `host-migrate.yml` applies migrations on push to `main`; newest
  migration on `main` is `20261218110500_auth_ip_blocks.sql`. Test deploy: `docs/knowledgebase/test-deployment.md`.
  **No production project exists.**
- **PRs:** closed obsolete #110, #292. Open PRs: only **#375 (Draft)** — Railway deploy action, parked until
  Hobby plan (`RAILWAY_TOKEN`) around ~2027-01-03.

## v1 scope (owner, 2026-12-09 / 2026-12-14)

- **No online card payment in v1** (#258 after v1). **No multi-location**, suppliers, back-in-stock notice or
  in-app customer data removal in v1.
- **Own shop domain in v1** on Pro (`docs/design-notes/custom-domains.md`); Ilkin turns on Vercel Pro.
- **Design D** (#283/#284) merged for shop window & shop admin (#393); platform pages keep old look, font stays Inter.

## Next

1. **Production launch (#168, #230):** S16 built (`docs/knowledgebase/production-setup.md`, preflight & smoke
   scripts); waits on the owner's steps there.
2. **Design D check & follow-ups:** verify `ecommerce-latest` and manual Railway deploy after #393; open items
   live in `docs/design-notes/shop-redesign.md` (#390–#392) and `docs/audits/s12-open-items.md`.

## Waiting on the owner (`blocked:owner`)

- Domain satio.az (#138), seller interviews (#261), demo outreach (#265).
- Production & Railway secrets (#135, #136), control-plane setup (`production-setup.md` §1.5), and Railway Hobby
  plan when the trial ends ~2027-01-03 (API stays on Railway; PR #375 parked until then).
- `purge-due` failed 2026-12-08–12-12 (needs `PLATFORM_API_URL` / `PLATFORM_SCHEDULER_SECRET`).
- Carried from 2026-12-06, not re-checked: staff delivery fee, `AnnouncementBar` text, three M4 minors, "not
  selling" date floor, SHL-010 banner, `google-developer-knowledge` API key.

## Open engineering & business items

- DB hardening #246–#250; S16 P2/P3 follow-ups #364–#367; redesign follow-ups #390–#392; refactors #140, #152–#154.
- Carried: `track_stock` minor-10 race, `chk_orders_fee_before_dispatch` (`NOT VALID`), `m4-stock-signals.unit.test.ts`,
  `stk-receipts-ui.contract.test.ts:117` one-off failure on `e652571`.
- Business: nobody owns names, prices and photos for 500 products; no design-partner agreement signed.

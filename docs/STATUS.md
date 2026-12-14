# Project status: current state only

Last updated: 2026-12-13 (docs reword pass; facts from `pnpm run status:facts`). This file is the entry point
for a new session and stays under 5 KB. Decisions: `docs/decisions.md`. Business rules: `docs/business-rules.md`
(merged in #289). Process: `docs/agent-workflow.md`. Tasks, bugs and owner blockers live in GitHub Issues.

## Where things stand

- **`main` was at `9bcbf658`** (#304, 2026-12-13) when this was written. Run `pnpm run status:facts` first; if
  `main` moved, read the merges.
- **Multi-tenancy T0–T5 is built and merged** (#69–#225): store-isolation RLS on every tenant table, store-scoped
  API and storage, per-store sign-in, OTP and WhatsApp, custom domains, per-host SEO, control plane, provisioning,
  30-day deletion with purge, trial tracking. It is not "next" any more.
- **A second real store is not live:** `MULTI_TENANT_ACTIVATION=1` is not set. The trial end is recorded
  (`stores.trial_ends_at`) but not enforced: no lockout, no billing.
- **Platform landing and self-serve sign-up are built** (`artifacts/store/src/lib/landing/`,
  `POST /api/public/signup`): brand Satio, 19/49/99 AZN, 14-day trial. Domain is open (#138).
- Product import with dry run and variants: API (#267, #271) and admin page (#270), merged. Design system M1 (#289),
  counter price change (#277), cash and expense design note (#278) and categories/delivery rules (#291) are merged.
- v1 slices S1, S2, P (UI parts), S3 (#312), S4 (stock), S6 (till sales), S7 (till close), S8 (money page:
  bank, expenses, profit), S9 (phone orders), S10 (delivery, couriers), S11 (returns), S13 (gift boxes) and S16 (launch gate) are done;
  S15 (plans, trial, domain, onboarding) is built.
- 2026-12-13 merges: stock safety fixes (#297), stock audit decisions (#298, #304), debt cap (#296), v1 slice
  cycle with `ba`/`qa` agents (#299), rules split into `docs/rules/` and Render removed (#300).
- Sentry and structured logs, off without a DSN (#214). Daily encrypted DB backup (#177).
- **Hosted test project `jcvsnoiacrknzejouxah`:** `host-migrate.yml` applies every migration on a push to `main`
  (no cutoff file). Its last run, 2026-12-08, succeeded and covered the newest migration `20261208160000`.
- Test deployment: `docs/knowledgebase/test-deployment.md`. **No production project exists.**
- Open PRs: #303 (only the server calls the stock-writing functions), #292 (rules: new-product page and bundles),
  #110 (whatsapp settings operations).

## v1 scope (owner, 2026-12-09)

- **No online card payment in v1.** Money comes in on delivery (cash, or card on the courier's terminal) and at
  the counter. #258 (ePoint) waits until after v1.
- **No multi-location in v1** (branches, separate warehouses). Plans limit stores 1/1/3, products and staff.
- **No suppliers, back-in-stock notice or in-app customer data removal in v1**; after v1 (removal by hand meanwhile).
- **Own shop domain is in v1** (`docs/design-notes/custom-domains.md`); our top (Pro) plan only; Ilkin turns on Vercel Pro. Reviews with approval are in v1 (Ilkin 2026-12-13).
- Redesign: base theme D, epic #288 (M0–M6 are #281–#287). The canvas and design decisions are in the owner's
  Claude project.

## Next

1. S16 built: isolation review passed (#229); runbook `docs/knowledgebase/production-setup.md` with
   preflight and smoke commands. The production run (#168, #230) waits on the owner's steps there.
2. Courier cash settlement and daily close (#280; design note `docs/design-notes/cash-and-expenses.md`, merged). With no online card, all money passes
   through couriers and the counter, so this is the first v1 feature.
3. Redesign M2 and M3 (#283, #284) in one PR, note `docs/design-notes/shop-redesign.md`; M1 merged in #289.

## Waiting on the owner (label `blocked:owner`)

- Domain satio.az (#138), seller interviews (#261), demo outreach (#265).
- Railway env vars (#136), purge-cron GitHub secrets (#135), control plane setup (production-setup §1.5). The scheduled `purge-due` run
  has failed every day from 2026-12-10 to 2026-12-12 (a manual run failed at "Call purge-due" on 2026-12-08); cause not checked.
- The Railway trial ends about 2027-01-03: the owner buys the Hobby plan then and the API stays on Railway (decided
  2026-12-13; no move).
- Carried from 2026-12-06, not re-checked: may staff record the delivery fee; `AnnouncementBar` text; three M4
  minors that need migrations; the "not selling" date floor, the SHL-010 banner; replace
  the `google-developer-knowledge` API key.

## Open engineering items

- Carried, not re-checked: the `track_stock` minor-10 race; `chk_orders_fee_before_dispatch` is `NOT VALID`;
  `m4-stock-signals.unit.test.ts` tests copies of the logic.
- DB hardening #246–#250. Refactors #140, #152–#154.
- `stk-receipts-ui.contract.test.ts:117` failed once on `e652571` (order or timing). Cause not found.

## Business blockers

- Carried: nobody owns the names, prices and photos for the 500 products; no design-partner agreement is signed.

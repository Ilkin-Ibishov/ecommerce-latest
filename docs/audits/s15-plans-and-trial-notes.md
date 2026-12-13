# Slice S15 plans and trial: builder notes

Spec `docs/tasks/s15-plans-and-trial.md`, design note `docs/design-notes/s15-plans-and-trial.md`, QA plan
`docs/audits/s15-plans-and-trial-qa.md`.

## Gaps
### G-S15-1: limits count visible products, but products cannot be hidden yet   status: ruled
- Found at: rules §7 ("limits count visible products"); there is no hidden flag on products.
- Blocks this slice: no
- Ruling: until hiding lands (S12), every product counts and a downgrade asks the owner to delete or wait. When
  hiding lands, `countPlanUsage` counts hidden products only while they have stock (stock audit Q11).

### G-S15-2: the platform owner has no screen to confirm transfers   status: ruled
- Ruling: the platform routes take the service token too, so the owner can confirm with one command until the
  platform admin screen exists (after v1 unless S16 needs it). Recorded in `docs/decisions.md`.

## Blocked
- Nothing in the backend.

## Assumptions
- Sales points (1/1/3) are not enforced: v1 has one location.
- Bank details come from env `PLAN_BANK_DETAILS`; Ilkin sets them.

## Not verified
- Vercel domain calls against the live API (no token in the workspace).
- API integration tests that need the API server: CI only. Run here: typecheck, unit tests, invariants, pgTAP
  (whole suite through `pnpm db:rebuild --skip-api`), and the in-process integration files
  `admin-route-guards`, `admin-routes`, `enforce-quota`.

## Open items (not this PR)
- Plan, onboarding and own-domain screens: S15 screen PR (slice P has merged).
- The paused page on the storefront (status 503 page for the SPA): S15 screen PR, using `store-by-host.paused`.
- Primary host in canonical, sitemap and WhatsApp links: `docs/design-notes/custom-domains.md` item 5.
- `VERCEL_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID`, `PLAN_BANK_DETAILS` on the API host, and Vercel Pro: Ilkin.
- `purge-due.yml` is failing (#135); the new step runs even when earlier steps fail.

# Slice S15: plans, trial and own domain (backend)

Status: done. Backend in PR #323; plan, own-domain, checklist and paused screens in the S15 screen PR.
Plan row: `docs/planning/v1-slices.md` S15. Rules: `docs/rules/07-plans-and-trial.md`, `docs/rules/01-stores-and-accounts.md`.
Design note: `docs/design-notes/s15-plans-and-trial.md`. Issues: #260 (trial and checklist), #232 (billing).
Owner sign-off: delegated (Ilkin, 2026-12-13 20:55: "all decisions yours, every PR approved").

## Goal
A new store runs a 14-day trial, picks Start, Biznes or Pro, pays by bank transfer, and keeps selling while the
platform owner confirms. Limits hold, a store that has not paid pauses, and only Pro gets its own domain.
No money is collected or charged by the code.

## Acceptance criteria
1. `GET /api/admin/plan` gives the three plans (monthly and yearly price, limits, own domain), the store's state
   (none, trial, paid, awaiting confirmation, paused) with the reason, usage, the open invoice and bank details.
2. `POST /api/admin/plan/choose` makes one invoice (month price, or 10 months for a year). Choosing again voids the
   open invoice; while an "I paid" waits it answers 409. A smaller plan is refused (409) while products or staff
   are over its limits.
3. `POST /api/admin/plan/invoices/:id/paid` marks "I paid"; the store stays open 3 days from then.
4. The platform owner lists, confirms or rejects invoices (`/api/platform/plan-invoices`). Confirming places the
   paid period: an upgrade starts now and moves queued lower periods after it; the same or a lower plan starts when
   the last paid period ends.
5. Products and staff seats (sellers plus couriers) stop at the plan's limit with 403 `plan_limit`. Trial gets the
   Biznes limits. Stores with no trial and no invoices have no limits and never pause.
6. A paused store: storefront orders answer 503 `store_paused`, till sales and new reservations 403 `store_paused`.
   Reading, stock work, the plan page and paying stay open. `store-by-host` says `paused`.
7. Own domain: owner routes under `/api/admin/domain` (add, check, remove), Pro in force only. Apex plus www
   redirected; DNS values read from Vercel; Vercel's own TXT proof shown when it asks. A daily platform job removes
   the domain once Pro ended more than 3 days ago and makes the subdomain primary again.
8. `GET /api/admin/onboarding` gives the first-steps checklist from what the store already has.
9. `GET /api/admin/trial` works again (it threw on the non-store-scoped `stores` table).

## Out of this PR
Plan, onboarding and domain screens (S15 screen PR, using slice P parts); the paused page (storefront); the
platform admin screen for invoices; hiding products (S12, gap G-S15-1). See the notes file.

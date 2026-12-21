# Slice S15 plans and trial: builder notes

Spec `docs/archive/tasks/s15-plans-and-trial.md`, design note `docs/design-notes/s15-plans-and-trial.md`, QA plan
`docs/archive/audits/s15-plans-and-trial-qa.md`.

## Gaps
### G-S15-1: limits count visible products, but products cannot be hidden yet   status: ruled
- Found at: rules §7 ("limits count visible products"); there is no hidden flag on products.
- Blocks this slice: no
- Ruling: until hiding lands (S12), every product counts and a downgrade asks the owner to delete or wait. When
  hiding lands, `countPlanUsage` counts hidden products only while they have stock (stock audit Q11).

### G-S15-2: the platform owner has no screen to confirm transfers   status: ruled
- Ruling: the platform routes take the service token too, so the owner can confirm with one command. The
  screen was built on 2026-12-14: `/platform/plan-payments` (`docs/archive/design-notes/platform-plan-payments.md`).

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

## Audit findings (docs/archive/audits/claude-s15-plans-trial-audit.md)
- 1 blocker, store made before plans paused on "choose": fixed, such a store is "none" until something is paid.
- 2 major, pause gate bypassed by URL case: fixed, the path is compared in lower case (unit test billing-gate).
- 3 major, period overlap in confirm_plan_invoice: fixed, a plan starts after the same or higher plan's paid time
  and lower queued months move after it (pgTAP 12-15).
- 4 minor, queued Pro kept the domain early: fixed, only started Pro periods count.
- 5 minor, endless claim and reject loop: fixed, the grace runs once from the first claim since the last payment.
- 6 minor, limit check also on the same or a bigger plan: kept. By rule §7 a store over a plan's limits hides
  products first, whichever plan it picks.
- 7 minor, import refusal had no `reason`: fixed.
- 8 minor, two creates at once can pass the limit: fixed (#325). Each check writes the limits to
  `store_plan_limits`; triggers on products and staff roles re-check under a per-store lock (ST152, 403).
- 9 minor, with `PLATFORM_QUOTA_URL` set the S15 limits are skipped: fixed (#326), the store plan is checked first.
- 10 minor, "active" with no www record: fixed, both records must be in place.
- 11 minor, store made before plans could add an own domain: fixed, adding needs paid Pro.
- 12 minor, two adds at once: fixed, the later row is taken back and answers 409.

## Screen audit (Claude reviewer, S15 screen PR)
- Fixed: domain status shown on load; no add form for a store from before plans; text for a claimed
  transfer; plan and domain error codes mapped; the plan reloads after a 409; a failed domain read offers a retry.
- Fixed in the follow-up PR: the "store is open" step links to the plan page only when the plan paused the
  store (otherwise "the platform opens the store"); the plan banner reads once; the `invalid_hostname` reason is shown.

## Open items (not this PR)
- The paused page answers 200 by decision (`docs/decisions.md`, 2026-12-14): the storefront is a static SPA, so a
  503 needs an edge check on every page load; the API refuses new orders with 503 as rule §7 asks.
- `store_plan_limits` is written only by the API's limit check, so it is missing before a store's first API create
  and stale after a time change (trial end) until the next check. Every API create runs that check first. An
  owner's direct database insert of products (existing "Products: admin write" policy) skips both: issue #331.
- Two checks racing right after an upgrade can write the older limits last; that one create gets 403 and a retry
  works. Accepted as minor.
- `VERCEL_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID`, `PLAN_BANK_DETAILS` on the API host, and Vercel Pro: Ilkin.
- `purge-due.yml` is failing (#135); the new step runs even when earlier steps fail.

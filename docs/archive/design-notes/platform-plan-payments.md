# Design note: platform Plan payments page

Status: decided by Claude under Ilkin's delegation (2026-12-13 20:55); asked for by Ilkin on 2026-12-14
("is there no admin page for me in v1?"). Closes gap G-S15-2 (`docs/archive/audits/s15-plans-and-trial-notes.md`).
Notes: `docs/archive/audits/platform-plan-payments-notes.md`.

## Why
Billing is manual (rules §7). A shop picks a plan, pays the platform owner and presses "I paid". S15 left the
owner's side as API calls only, so a pilot owner would need a terminal to switch a shop's plan on.

## Spec
1. `/platform/plan-payments`, in the existing platform panel (nav link "Plan payments"), behind the same super
   admin login as every other `/platform` page.
2. The list shows invoices that wait: claimed ("I paid") first, the longest waiting on top (its 3-day grace is
   running); then open invoices (a plan chosen, no "I paid" yet), the newest on top.
3. Each row: store display name (`site_settings.store_name`, az, then en, then ru) with its slug, plan and
   interval, amount and currency, state, and the claim time (or the creation time for an open invoice).
4. Confirm on every row; Reject only on claimed rows. Both ask once more in the row before anything is sent.
5. Confirm calls `POST /platform/plan-invoices/:id/confirm` (S15 `confirm_plan_invoice`); the page shows the
   period it placed. Reject calls `POST /platform/plan-invoices/:id/reject`.
6. A 409 (decided elsewhere) or 404 shows a message; the list reloads after every decision.

## Choices
- **Reuse, no new route.** The S15 list route already returns one status at a time; the page asks for `claimed`
  and `open` and merges them. The only API change: the list adds `store_name`, read in a second query, so a
  name that cannot be read leaves the slug and never fails the list.
- **The super admin session, not the service token, in the browser.** The token also runs the purge and expiry
  jobs; keeping it out of a web page keeps it a server secret. Scripts still use it.
- **No reject on an open invoice.** The shop has not said it paid, so there is nothing to reject; it can choose
  again (which voids the open invoice). Confirm stays on open rows: the money can reach the owner on WhatsApp
  before the shop presses "I paid".
- Platform pages read raw JSON through `platformFetch`, like the other `/platform` pages; the platform routes
  are not in `openapi.yaml` (the `admin-routes-in-openapi` invariant covers admin routes only).
- Shop screens are unchanged.

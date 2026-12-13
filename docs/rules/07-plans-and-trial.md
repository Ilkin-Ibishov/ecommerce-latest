# §7. Plans and trial

D decided · B built · P proposed (needs the owner's yes) · O open. `[delegated …]` = Claude decided for the owner;
counts as D, the owner may veto. Sources in brackets. Index: `docs/business-rules.md`.

- D Plans 19 / 49 / 99 AZN per month [PR 165]. B Trial, plan choice, manual billing, limits, pause and own domain
  are built in the API (S15 backend, `docs/design-notes/s15-plans-and-trial.md`); the screens follow (#260, #232).
- D When the 14-day trial ends without a chosen plan, the store pauses (the storefront stops taking orders) and the
  admin asks the owner to choose a plan to continue [owner 2026-12-10].
- D Yearly billing stays: a year costs 10 months' price [owner 2026-12-10].
- D No multi-location (branches, separate warehouses) in v1 [owner 2026-12-09].
- D Billing is manual in v1: the owner picks a plan, gets an invoice with the bank details and pays by transfer, then
  presses "I paid". The store stays open up to 3 days while the platform owner checks the transfer in the platform
  admin and confirms it [delegated 2026-12-10, boards 40, 44].
- D Limits count visible products and staff seats. A hidden product counts while it has stock and stops counting
  at 0 [Ilkin 2026-12-13, stock audit Q11], so hiding frees a slot only for an item with no stock. At the limit a dialog offers the
  next plan or hiding products [delegated 2026-12-10, board 41]. A downgrade below the shown products asks the owner
  to hide products first [delegated 2026-12-13].
- D "I paid" with no transfer found after 3 days: the store pauses and the admin says why. A yearly plan cancelled
  early runs to its end with no refund. A leaving store can export products, orders and customers before the purge
  [delegated 2026-12-13].
- D A paused store shows a "temporarily closed" page with status 503; order tracking and policy pages stay open; the
  admin stays usable but takes no new orders. Trial end and pause are checked when a request runs, not by a
  scheduler [delegated 2026-12-10, board 41].
- D [delegated 2026-12-13] During the trial a store has the Biznes limits and no own domain. Staff seats are
  sellers plus couriers; the owner is not counted. Sales points are not enforced in v1 (one location).
- D [delegated 2026-12-13] One open invoice per store; choosing again replaces it, but not while an "I paid" waits.
  No proration: an upgrade starts when the transfer is confirmed and later paid lower months move after it; the
  same or a lower plan starts when the paid time ends. Renewal can be paid any time.
- D [delegated 2026-12-13] A paused store also takes no till sales and no new reservations, so a till-only shop is
  asked to pay too. Stores made before plans existed (no trial, no invoice) have no limits and never pause.
- D [delegated 2026-12-13] A rejected transfer pauses the store at once unless it is in its trial or paid time.
  The platform owner confirms with the platform admin session or the platform service token.

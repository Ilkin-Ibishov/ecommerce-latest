# v1 slice plan: the order v1 is built in

v1 is built as 15 vertical slices in six steps (S5 and S14 left the plan on 2026-12-13, see below; the other
numbers stay as they are); each slice runs the gates in skill `slice-cycle` and gets its
own spec in `docs/tasks/` at G0. Written 2026-12-13 at the owner's request; the owner approved the plan and
asked for S0 the same day. Phase 1 holds every stock and cost gap from the 2026-12-13 stock audit, because
the owner ruled that they must be fixed first (PRs #297 and #298 carry the audit's first fixes and decisions).

| # | Slice | Holds | After |
|---|---|---|---|
| S0 | Process in the repo | agents `ba`, `qa`, skill `slice-cycle`, this plan; PR #293 (agent context) | — |
| **Phase 1** | **Stock and cost foundation** | | |
| S1 | Safety fixes (done) | per-store negative-stock setting, closed adjust endpoint, hold expiry, immutable posted documents, order idempotency, store checks (#297); server-only stock writers (#303); low-stock signals per store (#301) | S0 |
| S2 | Roles in the database (done) | courier role, one owner per store, cost and stock hidden from couriers, a route-guard test for every admin route, sellers see only their own till sales (`docs/archive/tasks/s2-roles.md`) | S1 |
| S3 | Freeze cost (done) | opening cost, cost on each sale line, one RPC for all movements, cost correction, receipt cancel, extra costs into cost, cost of negative stock (`docs/archive/tasks/s3-freeze-cost.md`) | S2 |
| S4 | Stock flows (done) | online order reserves and leaves stock at courier hand-over, courier refusal, till sale cancel, zero stock at the till, count timing, theft and loss report, the audit's small gaps; from S5: concurrency tests on real Postgres (two sales of the last unit at once, till sale against online order, lock order) and the stock integrity check `verify_stock_integrity` in CI; also #321 (no stock in without a cost) and S3 items 8, 14–16 (`docs/archive/tasks/s4-stock-flows.md`) | S3 |
| ~~S5~~ | ~~Proof under load~~ | merged into S4 on 2026-12-13; heavy load testing comes after the pilot | — |
| P | Design system (done) | base parts in the current look for new shop screens: field, inputs, checkbox, switch, segmented choice, notice, money (#282); theme from M1 (#289); no Satio on shop screens (owner, 2026-12-13) | S0 |
| **Phase 2** | **Daily money** | | |
| S6 | Till payments (done) | cash, card, card to card, debt with its limit, split payment, line price edit | S4, P |
| S7 | Till close and courier hand-over (done) | blind count, differences over 5 AZN to the owner, courier cash (#280) | S6 |
| S8 | Bank, expenses, profit (done) | money page, fees, expenses (#279) | S7 |
| **Phase 3** | **Orders and delivery** | | |
| S9 | Manual orders (done) | phone and WhatsApp orders, call note, "paid by transfer", edits before dispatch (`docs/archive/tasks/s9-manual-orders.md`; open items in `docs/archive/audits/s9-manual-orders-notes.md`) | S4 |
| S10 | Delivery (done) | methods, cities, courier assignment and the courier's own screen (#259) (`docs/archive/tasks/s10-delivery.md`; open items in `docs/archive/audits/s10-delivery-notes.md`) | S9, S2 |
| S11 | Returns (done) | returns and refunds by payment method (bible §4) | S6, S10 |
| **Phase 4** | **Catalog and storefront** | | |
| S12 | Catalog and storefront | categories, reviews with approval, product import (#270), storefront redesign (#283, #284); S12a backend, S12b one category per product, S12c admin screens and S12d storefront screens done (`docs/archive/tasks/s12-catalog-backend.md`, `s12b-one-category.md`, `s12c-admin-screens.md`, `s12d-storefront-screens.md`); redesign #283/#284 merged (#393); rest in `docs/audits/s12-open-items.md` | P |
| S13 | Gift boxes (done) | prepared boxes in batches (bible §11): box with a parts list, batch holds, confirm, damage, break, box parts on till sales; coupons and till discounts skip box lines (`docs/archive/tasks/s13-gift-boxes.md`; open items in `docs/archive/audits/s13-gift-boxes-notes.md`) | S3, S6 |
| ~~S14~~ | ~~Offline till~~ | moved after v1 on 2026-12-13 | — |
| **Phase 5** | **Platform and launch** | | |
| S15 | Plans and onboarding (done) | trial, plan choice, own domain on Pro (#260, bible §7); `docs/archive/tasks/s15-plans-and-trial.md`; plan page, checklist, paused page | P |
| S16 | Launch gate (done) | isolation review and fixes (`docs/archive/audits/s16-isolation-review.md`), production startup checks, runbook `docs/knowledgebase/production-setup.md`, preflight and smoke scripts (`scripts/launch/`); the production run waits for the owner's steps (#168, #230) | all |

The pilot runs in two shops once v1 is finished. The owner passes on their reviews, and each fix they need
becomes a GitHub issue (owner, 2026-12-13).

## Not in a slice
- The Railway trial ends about 2027-01-03: the API stays on Railway and the owner buys the Hobby plan then
  (`docs/decisions.md`, 2026-12-13). No move.

## After v1
- Offline till (was S14): 24 hours offline, sync oldest first; the rule stays in `docs/rules/05-counter.md` (owner,
  2026-12-13).
- Heavy load testing (was part of S5): after the pilot (owner, 2026-12-13).

Gaps the BA ruled can wait (skill `slice-cycle`): none yet.

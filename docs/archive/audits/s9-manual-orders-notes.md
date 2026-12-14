# S9 manual orders: builder notes

Spec `docs/archive/tasks/s9-manual-orders.md`, design note `docs/archive/design-notes/s9-manual-orders.md`, audit
`docs/archive/audits/claude-s9-manual-orders-audit.md`. Built on branch `claude/s9-manual-orders` under Ilkin's
delegation (2026-12-13 20:55).

## What was built

- Database: `orders.source`, `entered_by`, `confirmed_total`, nullable `user_id`; seller read policies on orders,
  lines and status history; append-only `order_calls` and `order_transfers` (one void by the owner);
  `place_manual_order`, `edit_order`, `log_order_call`, `record_order_transfer`, `void_order_transfer`; the "confirm
  again" guard on courier assignment (OR008); view `order_marks`. Error codes OR001–OR009, OR012, OR013.
- API: `POST /admin/orders/manual`, `PATCH /admin/orders/:id`, `POST /admin/orders/:id/calls`,
  `POST /admin/orders/:id/transfers`, `POST /admin/orders/:id/transfers/:transferId/void` (owner). The counter
  lookup answer now carries `product_id`. A paused store takes no phone orders.
- Screens: `/admin/orders/new`; on the order detail the calls, transfers and edit panels and the marks; on the list
  "New order" and the marks. Sellers now open the orders pages; status, notes, notifications and export stay with
  the owner.

## Audit findings and what was done

1. Unrounded line totals refused real prices (3 × 1.10): fixed, the API rounds lines and subtotal to the qəpik.
2. A retry priced again before it looked for the first order: fixed, the replay lookup runs first and answers the
   first order whatever changed since; another staff member's order under the key is a conflict.
3. A paused store took phone orders: fixed, `/admin/orders/manual` is in `PAUSED_ADMIN_WRITES`; the screen says the
   store is paused.
4. Short stock did not name the items: fixed, both routes answer 409 with every short line (title, needed, free),
   the edit counting the order's own holds as free; the screens list them.
5. "Confirm again" stayed after an edit back down: fixed, `confirmed_total` keeps the total the customer agreed to,
   and an edit back to it or below clears the mark.
6. The fee path can raise the total without "confirm again": left open (below).
7. Units added to a kept line take its placement price: kept, decided in `docs/decisions.md` (owner may veto).

## Open items

- Audit finding 6: `PATCH /admin/orders/:id/status` with a fee (`set_order_status_with_fee`, owner only, pre-S9) can
  raise the total of a confirmed order and assign the courier in one call, with no "confirm again". S10 replaces the
  typed fee with the delivery method's fee and should run that change through the same check.
- Courier assignment by sellers and the courier's screen: S10. Delivery methods and cities: S10 (#259); until then
  the fee is the store's fee rule.
- Refund of a prepaid order and the "overpaid" mark's follow-up: S11.
- Card-to-card transfers on the money page: S8.
- No discount, price change or coupon on a manual order (counter limits are S6).
- Owner WhatsApp "new order" message (#110 settings); no message to the customer about an edit.
- For a seller the order detail still asks the owner-only notifications endpoint, gets 403 and shows nothing (the
  panel is hidden for sellers); a small clean-up for S10, which reworks this page.
- Not verified: the screens in a real browser (the workspace cannot download a browser); covered by store unit tests.

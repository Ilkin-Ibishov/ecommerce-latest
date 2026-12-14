# Slice S9: Manual orders

Status: done (merged with S9)
Plan row: `docs/planning/v1-slices.md` S9. Depends on: S4 (holds at placement, stock out at courier assignment).

## Purpose
Most orders of a small Azerbaijani shop arrive by phone or WhatsApp. Today only the online checkout can create an
order, a phone call leaves no trace, a card-to-card transfer cannot be recorded and an order cannot be changed. After
S9 the owner or a seller types such an order in admin, logs each call, marks a transfer paid, and changes the order
until a courier is assigned; the courier knows how much is left to collect.

## Rules this slice builds
- §4: a phone or WhatsApp order is entered by a seller in admin and starts as `phone_verified`, with no confirmation call.
- §4: the shop confirms every online order by phone; after 3 logged calls without an answer it shows as "no answer"
  and waits until the owner cancels it (no automatic cancel, §1).
- §4: "paid, transfer" is a payment mark with an amount, not a status; the courier collects nothing or the unpaid
  rest. A refused or cancelled prepaid order is refunded by transfer back (the refund itself is S11).
- §4: before a courier is assigned, staff may change items, quantities, address and the customer's details; the
  server recomputes stock, fee and total; if the total goes up, the customer confirms by phone again; after
  assignment the order is not edited. Prices are fixed when the order is placed.
- §4: a missing item at the confirmation call is swapped or removed with the customer's yes (an edit).
- Roles table (`docs/design-notes/roles-and-permissions.md` §2): owner and seller see all orders, confirm by phone and
  log a call, mark "paid, transfer" and edit before a courier is assigned; only the owner cancels.

## Acceptance criteria
1. Given a seller signed in, when they create an order for a name, phone, address, source (phone or WhatsApp) and
   items, then the order is saved with status `phone_verified`, source, the seller as `entered_by`, list prices of
   that moment, the store's computed delivery fee, one status history row (none → `phone_verified`) and an active
   hold per stock-tracked line.
2. Given an item with fewer available units than asked, when a manual order is created, then nothing is saved and
   the answer names the short items (409).
3. Given a manual order created twice with the same Idempotency-Key, then one order exists and the second answer
   returns it.
4. Given a customer account in the store with the same phone, when a manual order is created, then the order is
   linked to that account (it appears in the customer's order list); otherwise it has no account.
5. Given an order that is not finished, when staff log a call with outcome answered or no answer and an optional
   note, then the call is kept with who and when, and cannot be changed or deleted.
6. Given a `pending` order with 3 calls without an answer and none answered after them, then the order list and
   detail show "no answer"; nothing cancels it.
7. Given a `pending` order, when staff log an answered call with "confirm", then the call is kept and the order moves
   to `phone_verified` in the same step, with a status history row.
8. Given an open order (`pending` to `shipped`), when staff record a transfer of an amount, then it is kept with who
   and when; the order shows the paid sum and "courier collects" = total − paid, never below 0.
9. Given recorded transfers, when one more would take the paid sum above the order total, then it is refused.
10. Given a transfer, when the owner voids it with a reason, then it stops counting; a seller cannot void; a voided
    transfer cannot be voided again or changed.
11. Given a `pending` or `phone_verified` order, when staff change items, quantities, address, name, phone or notes,
    then the server keeps each existing line's price, prices new lines at the current list price, releases and
    re-takes the holds, recomputes subtotal, coupon discount, fee and total, and logs the change.
12. Given an edit that would need more units than available, then nothing changes (409, short items named).
13. Given a `phone_verified` order whose edit raises the total, then it is marked "confirm again" and courier
    assignment is refused until an answered call is logged; an edit that does not raise the total marks nothing.
14. Given an order at `courier_assigned` or later, or cancelled, when anyone edits it, then it is refused (409).
15. Given an order placed before S4 (stock taken at placement), when its items are edited, then it is refused; its
    address and contact may still change.
16. Given a courier, or a user of another store, then none of the S9 endpoints or tables are reachable.
17. Given a seller, then they can read orders, their lines, status history, calls and transfers (RLS), but not line
    costs.
18. The admin orders page has "New order"; the detail page shows calls, transfers and the edit form, with the
    "no answer", "confirm again" and "paid" marks also on the list.

## Out of scope
- Delivery methods, cities and a method-based fee (S10, #259). Until then the fee is the store's fee rule.
- Courier assignment by sellers and the courier's screen (S10). Refunds of a prepaid order (S11). Kartdan karta on the
  money page (S8).
- Discounts or price changes on a manual order (the counter's limit rules are S6); coupons on manual orders.
- Owner WhatsApp "new order" message (#110 settings); a WhatsApp message to the customer about an edit.

## Owner questions
- None asked: Ilkin delegated all v1 decisions on 2026-12-13 20:55. Decisions taken are in `docs/decisions.md`.

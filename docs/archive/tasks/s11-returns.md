# Slice S11: Returns

Status: done (2026-12-14, PR to follow). Notes: `docs/archive/audits/s11-returns-notes.md`.
Plan row: `docs/planning/v1-slices.md` S11. Depends on: S6 (till payment legs, debt), S10 (delivered orders).

## Purpose
Today a till sale can only be voided on its own day, and a delivered order cannot be undone at all; a prepaid order
that was cancelled has no way to record the transfer back. After S11 the owner or a seller finds a sale by its
receipt number or an order by its code, picks the lines, quantities and reasons, and the refund is worked out the way
the customer paid. Stock comes back or is written off by reason, and every refund is one row by method, so the till
close (S7) and the bank balance (S8) can subtract it.

## Rules this slice builds
- §5: returns within 14 days, found by receipt or order number; per line quantity and reason; faulty (came with
  the defect) and damaged (broke after the sale) never go back to stock and show apart in the loss report.
- §5: refund in cash, on the card terminal or by kartdan karta; for an online order in cash at the shop or by kartdan
  karta (through the courier: after S7, see Out of scope). Delivery fee only when the whole order comes back.
- §5: a seller's return needs the owner's approval; a return is never edited.
- §5: the 14 days are for change of mind; a faulty item has no 14-day limit.
- §5: a refund goes back the way the customer paid; a debt sale first lowers the debt; a coupon line refunds what
  was paid for it.
- §3: a customer return goes back to stock at the cost on the original sale line.
- §4: a refused or cancelled prepaid order is refunded by transfer back (S9 left the refund to S11).
- §11: a whole box back unopened within 14 days goes back to box stock; faulty: full refund. Box parts: see Out of scope.

## Acceptance criteria
1. Given a posted till sale, when the owner returns k units of a line with reason change of mind within 14 Baku days
   of the day the sale was posted, then a return is posted with a store-wide number, the units come back to stock as
   a `customer_return` movement at the cost kept on the sale's movement, and the refund is the line's paid amount
   for k units (cumulative rounding: the last unit takes what is left).
2. Given the same with reason faulty or damaged, then the units come in and are written off in the same step with
   note `faulty:` or `damaged:`, on hand ends where it was, and the loss report shows faulty and damaged apart.
3. Change of mind and damaged are refused after the 14th Baku day; faulty is accepted at any age.
4. Units already returned (posted or waiting) cannot be returned again: the quantity is capped per line.
5. A till refund goes back the way the sale was paid: the debt leg first (lowering the customer's debt by a debt entry
   of kind `return`, never below what they still owe), then card, card to card and cash, each capped at what it paid
   less what earlier returns gave back; what is left (debt already repaid) goes back in cash.
6. A voided sale, a sale waiting for the owner and an item that does not track stock: a voided or waiting sale is
   refused; a line of an item that does not track stock is refunded with no movement.
7. A till sale with a posted or waiting return can no longer be voided.
8. Given a delivered order, staff return k units of a line within 14 days of delivery; the refund is the line's paid
   share (the order's coupon discount spread over the non-box lines it covered) for k units, by one method picked:
   cash or card to card. Units the courier brought back (refused at the door) are not returnable.
9. When a return brings the whole order back, the delivery fee is added to its refund.
10. Given a cancelled or refused order paid by transfer, or an order whose transfers are above its total, staff
    record a transfer back of at most what is still refundable; it is a return with no lines.
11. Given a seller, their return is saved as waiting for the owner: nothing moves until the owner approves it (stock
    and refunds then take effect, dated at the approval) or rejects it with a reason. The owner's return posts at once.
12. A return is never edited or deleted; refunds and lines are append-only; the only status change is waiting →
    posted or rejected, once.
13. The same request sent twice with the same Idempotency-Key makes one return.
14. A whole gift box back unopened (change of mind) goes back to box stock; faulty or damaged is written off as the
    box. A box whose parts list changed since the sale is refused for change of mind.
15. A courier, an anonymous user and another store's staff reach none of the S11 endpoints or rows.
16. Screens: a returns list (waiting first, approve and reject for the owner), a new-return page found by receipt
    number or order code with per-line quantity and reason and the refund split shown before confirming, a return
    button on the till receipt and on the order page, and a transfer-back action on the order page.

## Suggested approaches
Header, lines and refunds as three append-only tables written only by SECURITY DEFINER functions; one quote function
that both the preview and the create call, so the screen shows exactly what will be posted.

## Out of scope
- Returns of single parts of an opened gift box (§11 shares per part): after v1, issue to open.
- Refund through the courier: needs courier cash (S7, #280).
- Exchange without the owner's approval (§5, stock audit Q10): after v1; in v1 an exchange is a return and a new sale.
- A personalised or service flag on products: staff judge; no flag in v1.
- Reports: the till close reads cash refunds (S7), the money page reads card and card to card refunds (S8).

## Owner questions
- None: the owner delegated every decision on 2026-12-13 20:55; decisions are in `docs/decisions.md` (S11 row).

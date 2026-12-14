# Slice S6: till payments

Status: done (2026-12-14), archived
Plan row: `docs/planning/v1-slices.md` S6. Depends on: S4 (stock flows), P (base UI parts).

## Purpose
The till takes money the way small shops in Azerbaijan are paid: cash, the card terminal, a transfer to the shop's
card (kartdan karta) and debt (Borc), alone or mixed in one sale. Today the till knows only cash, card and "other",
one method per sale, no debt at all, and a seller's price cuts are only flagged afterwards. After S6 every sale
records each method and its amount, debt is tied to a named customer with limits the owner sets, and a seller who
goes past the discount limit, sells below cost or gives debt past a limit sends the sale to the owner for approval
instead of finishing it alone.

## Rules this slice builds
- §5 payment methods (four, "Other" dropped, a sale may mix methods).
- §5 credit sale (Borc), debt limit per customer and store default, overdue days, the store-wide debt cap, lowering
  a limit, only the owner changes limits (logged), debt revenue on the sale day, repayment and write-off.
- §5 one discount limit per seller (price changes and sale discount together), below-cost approval; §2 selling above
  the standard price (store setting, optional maximum).
- §1 and `docs/design-notes/roles-and-permissions.md` §3: a seller's ◐ action waits for the owner; the request stays
  open until the owner approves or declines or the seller withdraws it.
- §6 kartdan karta is its own method; settings name the receiving card in words only.

## Acceptance criteria
Database tests are pgTAP in `supabase/tests`; API tests in `artifacts/api-server/tests`; screens by unit or
component test.

**Payments**
1. Given a cart of 30.00, when the till posts payments cash 10.00, card 15.00 and card_to_card 5.00, then the sale has
   three payment rows that sum to 30.00 and its header method is `split`.
2. A sale with one payment row keeps that method in the header (cash, card, card_to_card or debt).
3. Payments that do not sum to the total, a negative or zero leg (except a 0.00 sale), a method listed twice or a
   method outside cash, card, card_to_card and debt are refused (ST084) and nothing is saved. "other" is no longer
   accepted for a new sale; old sales keep it.
4. A request with the old single `payment_method` still works as one leg of the whole total.

**Debt**
5. A debt leg needs a till customer of the store (ST085 without one). A customer is a name and a phone, one per phone
   per store; the seller finds or adds them at the till.
6. Given a customer with no own limit, a store default of 100 and no other debt, when a seller sells 120 with 80 as
   debt, then the sale posts and the customer's balance is 80. When the seller then sells 30 more as debt, the sale is
   held for the owner (`needs_owner`, reason `approval`, `approval_reasons` holds `debt_limit`), moves no stock and
   adds no debt.
7. A customer's own limit replaces the default, higher or lower; a limit of 0 (own, or the store default with no own
   limit) turns debt off for that customer: any debt sale, the owner's too, is refused (ST091, rules §5).
8. A customer whose oldest unpaid debt sale is older than the overdue days (default 30) gets no new debt from a
   seller: the sale is held with `debt_overdue`.
9. With the store cap on (default 1000), a seller's debt sale that takes the store's open debt above the cap is held
   with `debt_cap`, even inside the customer's limit. Cap off means no cap; cap 0 holds every seller debt sale.
10. The owner's own debt sales are never held for these reasons.
11. A repayment (cash, card or card_to_card) by a seller or the owner lowers the balance; a repayment above the
    balance is refused (ST086). Only the owner writes debt off, with a reason; a seller gets 403. Only the owner
    reverses a repayment or write-off typed by mistake, once, with a reason; the amount goes back on the balance
    (ST092 for a reversal or an entry reversed already; added after the audit, finding M1).
12. Balance = posted debt legs − repayments − write-offs + reversals. A held or voided sale counts nothing. Repayments pay the
    oldest debt first: "owed since" is the date of the oldest debt sale not yet covered.
13. Voiding a debt sale lowers the balance; a void that would take the balance below 0 is refused (ST087).
14. Only the owner changes the default limit, a customer's limit, the overdue days and the cap; each change writes an
    audit row with old and new values. Lowering a limit changes no debt already given.
15. The debts page (owner and seller) lists customers with a balance, oldest debt first, with total open debt and the
    cap at the top; a customer card shows the debt sales, repayments and write-offs.

**Prices and discounts**
16. Given a store discount limit of 10%, when a seller's price cuts plus the sale discount lower a sale by more than
    10% of its list total, the sale is held with `discount_limit`; at or under 10% it posts. Raises are not netted
    against cuts. The owner has no limit.
17. A seller may now give a sale discount (it was the owner's only); it counts toward the same limit.
18. When the store does not allow selling above the standard price, or a raise passes the owner's maximum percent, a
    seller's sale is refused (ST083). The owner is not limited.
19. A seller's sale whose total is below the cost of its lines is held with `below_cost`.
20. The owner approves a held sale (stock and cost move at approval, as for a short-stock hold) or declines it (void
    with a reason). The seller who rang it up may withdraw it while it waits; it is then voided with the reason
    "withdrawn by the seller". A till count typed on a held sale is written at once; at approval a debt sale is
    refused when the customer's limit is now 0 (ST091).

**Screens**
21. The till shows four method buttons and a "split" mode where the seller types an amount per method; Complete waits
    until the amounts sum to the total. Debt opens a customer search/add box and shows the customer's balance, limit
    and whether the sale will need the owner.
22. A held sale shows the seller which approval it waits for, with a "withdraw" button, at the till and in the
    seller's own sales list.
23. The receipt lists each payment leg and, for debt, the customer's name.
24. The owner sets the discount limit, selling above the standard price and its maximum, the debt default, overdue
    days, the cap and its switch, and the kartdan karta card name in Settings.

## Not in this slice
- Returns and refunds by method (S11), the till close and expected cash (S7), the money page and bank balance (S8).
- A WhatsApp message to the owner for each approval request: the request shows in the owner's admin inbox
  (`counter_needs_owner`), as held sales do today.
- Offline till (after v1).

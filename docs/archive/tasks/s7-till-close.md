# Slice S7: till close and courier hand-over

Status: in build (2026-12-14). Plan row: `docs/planning/v1-slices.md` S7 (#280). Depends on: S6 (till payments).
Decided by Claude under the owner's delegation of 2026-12-13 20:55; the owner may veto (`docs/decisions.md`).

## Purpose
Today nothing records the cash box: no starting amount, no count, no difference, no record of money taken out, and
courier cash reaches the shop with no trace. After S7 the shop knows what should be in the box at any moment, closes
the day with a blind count, sends a seller's large difference to the owner, and takes courier cash against the
delivered orders it pays for, with any shortfall kept as the courier's debt.

## Rules this slice builds
§6: blind count by denomination, recount then reason, seller difference over 5 AZN to the owner, kept amount and
who took the rest, closed days never edited; expected cash; courier settlement and owner confirmation; courier
extra cash; non-sale cash movements; one box per store, everything since the last close. §6 reservation deposits by
a recorded method. #336 (repayment idempotency) from S6, because a repayment in cash enters expected cash.

## Acceptance criteria
pgTAP in `supabase/tests/s7_till_close.test.sql`; API in `artifacts/api-server/tests`; screens by component test.

**Start and expected cash**
1. A store with no cash start has no expected cash; only the owner starts the box with a counted amount (ST120 for a
   seller, ST121 when it is already started). Sales and movements before the start never count.
2. Expected cash = last close's kept amount (or the start amount) + cash legs of posted till sales + cash debt
   repayments − their reversals + cash deposits + accepted courier cash − reopened courier cash + top-ups −
   owner take-outs − deposit refunds (manual reversals undo a movement). A voided sale's cash leaves expected cash
   when it is voided, also after a close. A held sale counts from its approval. Card, kartdan karta and debt legs
   never count.
3. Money recorded while a close runs is never lost between two periods: it shows in the next period.

**Blind count and close**
4. A count is by denomination (200, 100, 50, 20, 10, 5, 1 AZN; 50, 20, 10, 5, 3, 1 qəpik), whole non-negative
   counts; anything else is refused (ST122). Every count is kept, with who and when.
5. A seller never receives expected cash before their count; the count's answer gives expected and difference.
6. A close uses the closer's latest count of this period. With a difference it needs a second count (ST123) and a
   reason (ST124). The difference is counted − expected at the close.
7. The closer gives the amount kept in the box (0 to counted, ST125); the rest is taken out by a named store user
   (ST126 without one). The next period opens with the kept amount.
8. A seller's close with a difference above 5.00 AZN either way waits for the owner; exactly 5.00 does not. The
   owner approves it with an optional note (ST127 for a seller, or a close not waiting). The close stands either
   way: a closed day is never edited or deleted (database refuses updates other than the approval).
9. Two closes of one period at once: one wins, the other is refused (ST128). Couriers cannot count or close.

**Cash movements**
10. Top-up, owner take-out and deposit refund are recorded by the owner or a seller with an amount above 0, a reason
    and the person who gave or took the money (ST129). The owner reverses a mistaken one with a reason (ST140); a
    reversal cannot be reversed. Rows are never edited.
11. Sending the same movement or repayment twice with the same client key records it once (#336).

**Deposits**
12. A reservation deposit (at creation or later) records its method: cash, card or card_to_card. Only cash enters
    expected cash. Old calls without a method record cash.

**Courier hand-over**
13. The hand-over list shows a courier's delivered orders still to settle: delivered after the box start, not in an
    active hand-over, with money left to collect (total − transfers − refused lines' value).
14. The owner or a seller picks a courier (a store user with role courier), ticks orders, marks each cash or card
    (the courier's terminal), and types the cash handed over. Expected = the ticked cash orders' amounts.
15. Cash below expected leaves the gap as the courier's debt. Cash above it pays the courier's open debt first; the
    rest is extra cash, recorded and flagged for the owner. An order can be in one active hand-over only (ST141).
16. A seller's hand-over waits for the owner; the owner's is confirmed at once. The owner confirms, or reopens with a
    reason: the cash leaves expected cash, the orders return to the list, and the courier's debt from it is undone.
    A reopened hand-over is never edited (ST142).
17. The owner writes a courier's debt off with a reason (ST143). Courier debt is never in the customer debt cap.

**Screens**
18. Close the till: denomination grid, count, recount, reason, kept amount and who took the rest. A seller sees the
    expected amount only after counting.
19. Cash box (owner): start, current period by kind, movements with reverse, closes with approval, hand-overs
    waiting, courier debts with write-off. Sellers see the movement form and their own close only.
20. Courier hand-over: courier, orders to tick with cash/card, amount, result with shortfall or extra and a WhatsApp
    receipt link for the courier.
21. Reservation deposit forms pick the method.

## Out of scope
Expenses and the money page (S8, which adds `expense` to expected cash), cash refunds (S11), courier assignment and
the courier's own screen (S10), the courier debt block on new orders (S10 reads `courier_cash_debts`).

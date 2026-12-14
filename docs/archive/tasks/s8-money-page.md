# Slice S8: bank, expenses, profit (the money page)

Status: done (2026-12-14, archived with the slice). Plan row: `docs/planning/v1-slices.md` S8 (#279). Depends on: S7 (till close).
Decided by Claude under the owner's delegation of 2026-12-13 20:55; the owner may veto (`docs/decisions.md`).

## Purpose
After S7 the shop knows its cash box, but not its bank account, its running costs or its real profit. After S8 the
owner opens one page and sees, for any period, what was sold, what it cost, what was spent and what is left; where
the card money is (in transit or in the bank); and whether the bank balance matches what the shop recorded.

## Rules this slice builds
§6: expenses (#279) with how they were paid, net profit = gross profit − expenses, buying stock is never an expense;
`expense` in the fixed list of non-sale cash movements and in expected cash; profit from the unit cost kept on each
sale; the money page is the owner's only; one bank balance per store with a starting balance and a commission rate
in Settings; expected bank balance; kartdan karta its own method, at once, no commission; card money in transit per
day until the owner marks the payout received (difference = commission); balance checks with a reason, never edited.
Handed on: the S3 margin item (profit from kept line cost), S9 kartdan karta on the money page, S7 expenses in cash.

## Acceptance criteria
pgTAP in `supabase/tests/s8_money_page.test.sql`; API in `artifacts/api-server/tests`; screens by component test.

**Expenses**
1. The owner records an expense: category from the fixed list (rent, utilities, salary, transport, marketing,
   packaging, tax, other), amount above 0 with two decimals, the day it was spent (not after today in Asia/Baku),
   paid from cash or bank, a note; a cash expense also names the store user who paid it. Anything else is refused
   (ST171). A seller records only cash expenses dated today; a courier nothing (ST170).
2. A cash expense needs a started cash box (ST121) and lowers expected cash at once (`expense` kind). A bank expense
   lowers the expected bank balance. Neither is ever edited; the owner reverses a mistaken one with a reason, once,
   and a reversal is never reversed (ST172). A reversed expense leaves profit, cash and bank.
3. The same request sent twice with the same client key records one expense; the key with other details is refused.

**Bank**
4. Only the owner starts the bank once with the balance in the bank app (0 or more; ST173 when already started), and
   sets the commission rate, 0 to 10 % with two decimals (ST177), in Settings.
5. Card money is per business day (Asia/Baku): posted till sales' card legs, courier terminal card on active
   hand-overs (the day the order was delivered), card taken at store pickup (the day handed over), card deposits,
   card debt repayments that are not reversed. Days from 5 days before the bank start onward are listed; each day
   shows its card total split by where it came from, and each unpaid day its estimated commission (total × rate).
6. The owner marks one or more listed days received with the amount that arrived (0 or more, two decimals; ST175 for
   an unlisted, empty or already received day, or a bad amount). The days' card total is kept on the payout and the
   difference is recorded as commission. The owner undoes a payout with a reason (ST172); its days return to the list.
   Card money recorded after its day was received (a courier who hands over late) puts the day back in transit for
   what is left, and a later payout takes it.
7. Kartdan karta money (till legs, order transfers not voided, deposits, debt repayments not reversed) goes into the
   bank at once with no commission, and is listed per day.
8. The owner records money moved into or out of the bank by hand (transfer in, transfer out), amount above 0, reason
   (ST174); reverses it once with a reason (ST172).
9. Expected balance in the bank = the last check's real balance (or the starting balance) + received payouts +
   kartdan karta + transfers in − transfers out − bank expenses since then. In transit = unpaid card days (gross) −
   their estimated commission. Expected total = expected balance in the bank + in transit.
10. The owner types the real balance from the bank app; with a difference a reason is required: in transit,
    commission difference, unrecorded expense or unknown (ST176). A check is never edited and becomes the base of the
    next expected balance.

**Profit**
11. For a period of Asia/Baku days (from ≤ to, at most 366 days; ST178), the summary gives: till revenue (posted
    sales by the day sold), online revenue (delivered orders by the day delivered: goods less discount less the
    value of lines the courier took back) and delivery fees; cost of goods from the unit cost kept on each line;
    gross profit; expenses by category; bank commission (received payouts by the days they cover, estimated for
    unpaid days); net profit = gross profit − expenses − commission. Lines without a kept cost are counted and shown.
12. The summary also gives money in by method (cash, card, kartdan karta, debt), store pickup included, and money in
    per day.
13. Only the owner gets the summary and the bank (ST170 for a seller or courier; the routes answer 403).

**Screens**
14. "Pul" page (owner): period picker (today, 7 days, this month, custom), profit block, money by method, cash box
    expected now with a link to Kassa, bank block (start form when not started; expected balance, in transit, last
    check), card days with "received", payouts with undo, kartdan karta per day, bank transfers form and list,
    balance check form and history, expenses form and list with reverse.
15. Settings, till tab: commission rate. Kassa: a seller and the owner can record a cash expense in the movement form.
16. Returns (S11) on the money page: returned goods and fees lower revenue, a change-of-mind unit's cost comes off
    COGS, card refunds net off their card day, kartdan karta refunds leave the bank, refunds are listed by method.

## Out of scope
Ticking single card
payments per bank transfer (only if the bank pays per payment; the owner has not checked a statement yet). The
per-product margin report keeps its own query (movement costs, which S3 froze too). A second bank account.
Recurring expenses and receipt photos. A receipt-by-receipt list inside a card day (the day shows its total by source).

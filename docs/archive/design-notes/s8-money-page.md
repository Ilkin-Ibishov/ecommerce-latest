# Design note: S8 money page (bank, expenses, profit)

Spec `docs/archive/tasks/s8-money-page.md`. Rules `docs/rules/06-money.md`. Issue #279. Decided by Claude under Ilkin's
delegation (2026-12-13 20:55); the owner may veto any line (`docs/decisions.md`, 2026-12-14 S8).

## Data
- `expenses`: append-only, kind `expense` or `reversal`. An expense has category (fixed list), amount, `paid_from`
  cash or bank, `spent_on` (Asia/Baku day, not after today, at most 366 days back), note, and for cash the store user
  who paid it. A reversal names the expense it undoes and a reason; it is never reversed itself.
- `bank_settings`: one row per store, `commission_pct` 0–10.
- `bank_checks`: a chain like S7's cash closes. `start` once, then `check` rows; each keeps the real balance, the
  expected one, the difference, a reason when the difference is not 0, and a snapshot of `bank_totals`.
- `bank_payouts`: kind `payout` (days covered, their card total, amount received, commission = card − received) or
  `reversal`.
- `bank_movements`: `transfer_in`, `transfer_out` or `reversal`, with a reason.
- All five: RLS on, owner read policies, store isolation, store_api write guard, append-only trigger (ST179).

## Expected balance (same pattern as S7's cash box)
`bank_totals(store)` sums, per kind, everything that ever moved money in the bank account: received payouts,
kartdan karta, transfers in, transfers out, bank expenses (each net of reversals). A check keeps that snapshot.
Expected in bank = last check's real balance + (totals now − snapshot). A new kind starts from rows that did not exist
before, so older snapshots count it as 0.

Card money is not in the bank until the owner marks its day received. `bank_money_items(store)` lists every card and
kartdan karta payment with its business day and source: till card legs (day sold), courier terminal card on active
hand-overs (day delivered), card taken at store pickup (day handed over), deposits, debt repayments not reversed,
order transfers not voided (kartdan karta). Card days from 5 days before the bank start are listed; older card money
is taken as already in the starting balance. Each payout keeps the card money it took per day (`day_amounts`); a
day's money in transit = its card total − what payouts took, so card money recorded after its day was received (a
courier who hands over late) is in transit again. In transit = that money − its estimated commission (per day).

## Expense in expected cash
`cash_box_totals` gets the key `expense` (cash expenses net of reversals, negative). It is rebuilt from the latest
definition (S7 pickup follow-up) so `pickup_cash` stays. A cash expense takes the cash box lock and needs a started
box (ST121); a bank expense takes the bank lock and needs a started bank (ST173).

## Profit (`money_summary(from, to)`)
Till revenue by day sold; online revenue by day delivered (goods − discount − lines the courier took back) plus
delivery fees; cost of goods from the kept unit cost of each line (lines without one are counted and shown);
expenses by category for `spent_on` in the period; commission: actual on received payouts split over the days they cover (by each day's card money),
estimated on unpaid card days; net = gross − expenses − commission. Money in by method and day covers till legs,
courier cash and card, store pickup, deposits and debt repaid.

## Who does what
Owner: everything. Seller: a cash expense dated today (from the Kassa page). Courier: nothing. Errors ST170–ST179
(`artifacts/api-server/src/lib/db-error.ts`).

## Screens
`/admin/money` (owner): period (today, 7 days, this month, custom), profit, money in, expenses form and list with
undo, bank block (start, expected, in transit, card days with source split and "received", transfers, balance check,
history). Settings, till tab: commission rate. Kassa: the expense form for owner and seller.

## Long migrations
`20261216120300_s8_bank_functions.sql` (about 490 lines) and `20261216120500_s8_money_summary.sql` (about 215) are
over 200 lines: each holds one group of functions that call each other (the bank's items, totals, state and writes;
the summary and its lists), and splitting them would only spread one definition over files read together.

## Returns (S11)
Posted returns count on their posted day. `bank_money_items` lists card and kartdan karta refunds as negative
`return_refund` items, so a card refund nets off its day in transit and a kartdan karta refund lowers the bank's
kartdan karta total. `money_summary` takes returned goods and delivery fees off revenue and change-of-mind units'
kept cost off COGS, and lists refunds by method. Tested in `supabase/tests/s8_money_returns.test.sql`.

## Left for later
Per-payment payout ticking (only if the bank statement shows one transfer per payment); a receipt-by-receipt list
inside a card day; the margin report still reads movement costs.

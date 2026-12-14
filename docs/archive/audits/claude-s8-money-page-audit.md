# S8 money page: adversarial audit (2026-12-14)

Read-only audit of branch `claude/s8-money-page` by a separate reviewer session. Verdict: BLOCK (findings 1 and 2).
Checked and found correct: grants and RLS, store isolation, role checks, locks, reversal-of-reversal guards,
append-only triggers, `cash_box_totals` keeping every S7 key (`pickup_cash` included), no card payment counted twice,
i18n keys the same in az, en and ru.

| # | Severity | Finding | Builder's response |
|---|---|---|---|
| 1 | major | Card money recorded after its day was received (courier hands over late) fell on a paid day: never in transit, never payable, and the payout that already held it was refused (ST175). | Fixed. Each payout keeps the card money it took per day (`day_amounts`); a day's money in transit = its total − what payouts took; a later payout takes the rest. pgTAP in `s8_money_pickup.test.sql`. |
| 2 | major | AC 14 parts missing: period presets, cash expected now with a Kassa link, money in per day (kartdan karta per day). | Fixed: Today / 7 days / This month buttons, "Cash expected in the till now" with a link to Kassa, money in by day table. Component tests added. |
| 3 | minor | Actual commission booked on the payout's last day, not on the days it covers. | Fixed: a payout's commission is split over its days by their card money (`bank_payout_days`). Per-day rounding can differ by a qəpik from the payout's total. |
| 4 | minor | Profit's estimated commission includes card days before the bank start, which can never be received. | Kept on purpose: commission is a cost of every card sale; before the bank is tracked the estimate is the only figure. The bank's "in transit" counts only days it can receive. Recorded in the notes. |
| 5 | minor | A seller's resend after midnight is refused (day check before the key lookup). | Fixed: a resend with the same details returns the first row before the day checks; the check under the lock stays for two sends at once. |
| 6 | minor | Settings showed rate 0 when loading failed, so Save could overwrite the real rate. | Fixed: an error shows and no form. |
| 7 | minor | Two migrations over 200 lines without a reason in the design note. | Reason added to the design note ("Long migrations"). |
| 8 | minor | In-transit commission rounded once on the total, per day on each row. | Fixed: the total is the sum of the per-day estimates. |
| 9 | minor | Courier cash in "money in" is the expected amount, not the counted one. | Kept, already in the notes: the count's gap shows in Kassa and the courier's debt. |

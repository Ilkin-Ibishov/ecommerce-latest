# Slice S8 money page (bank, expenses, profit): builder notes

Spec `docs/archive/tasks/s8-money-page.md`, design note `docs/archive/design-notes/s8-money-page.md`. Decisions: `docs/decisions.md`
(2026-12-14, S8). Issue: #279.

## Gaps
- Rules §6 said "expected bank balance … − estimated commission". Built as two numbers: expected in the bank (only
  money that arrived) and in transit (unpaid card days less their estimated commission); expected total adds them.
  Rules §6 updated to say so.

## Blocked
- Nothing.

## Assumptions
- The bank pays one sum per day (rules §6 default). Ilkin has not checked a bank statement yet.
- Card money from more than 5 days before the bank start is already in the starting balance.
- A payout's received amount is 0 up to the days' card total; more is refused (ST175), since it would not be only
  that card money.
- Commission is counted in net profit: a payout's commission split over the days it covers by their card money,
  estimated (rate × card money not received) on the rest.
- A seller records only a cash expense dated today, paid by a store user; the owner undoes any expense.
- Courier cash in "money in" is the cash expected on active hand-overs, not the counted amount.
- An expense can be dated at most 366 days back, never after today (Asia/Baku).

## Not verified
- The screens in a real browser (the workspace cannot download a browser). Covered by component tests and typecheck.
- Two payouts for the same day at the same moment rely on the bank lock; pgTAP runs one session and does not race them.

## Audit
- Adversarial audit `docs/archive/audits/claude-s8-money-page-audit.md`: BLOCK with 2 major, 7 minor. Findings 1, 2,
  3, 5, 6, 7 and 8 fixed on this branch; 4 and 9 kept on purpose (reasons there and below).

## Open items
- Per-payment payout ticking: only if Ilkin's bank statement shows one transfer per payment (rules §6, open question).
- A card refund on a day whose card money is already received, or nets to 0 or less, is never taken off a payout;
  the next balance check shows the gap.
- A sale voided, or a debt repayment reversed, after its card day was received does not change that payout's kept
  card total; the next balance check shows the gap. (Card money added after a payout is in transit again.)
- Profit's estimated commission also covers card days from before the bank start (commission is a cost of every
  card sale), so it can be higher than the bank's "in transit" commission.
- A payout's commission split over its days is rounded per day, so the days can differ by a qəpik from the payout.
- A card day shows its total by source, not each receipt.
- The per-product margin report still reads movement costs (S3 froze them too); the money page uses kept line costs.

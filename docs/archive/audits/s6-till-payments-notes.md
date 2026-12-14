# Slice S6 till payments: builder notes

Spec `docs/archive/tasks/s6-till-payments.md`, design note `docs/archive/design-notes/s6-till-payments.md`, QA plan
`docs/archive/audits/s6-till-payments-qa.md`. Decisions: `docs/decisions.md` (2026-12-14, S6).

## Gaps
### G-S6-1: limit 0 in the spec differed from the rules   status: ruled
- Found at: spec AC 7 said limit 0 holds every seller debt; rules §5 (Ilkin 2026-12-13) say 0 turns debt off.
- Ruling: the rule wins. A limit of 0 that applies refuses any debt sale, the owner's too (ST091). Spec fixed.

## Blocked
- Nothing.

## Assumptions
- Below cost compares the sale total with quantity × average cost (cost price when no average); a variant with no
  cost counts 0.
- A held sale keeps its cart lines; on withdraw at the till an empty cart gets them back to ring again.

## Not verified
- The screens in a real browser (the workspace cannot download a browser). Covered by component tests and typecheck.
- The owner's phone ping for approvals (not built, see open items).

## Audit (docs/archive/audits/claude-s6-till-payments-audit.md): ship after fixes, no blockers
- M1 a mistaken repayment or write-off could not be corrected: fixed, owner reversal (`reverse_counter_debt_entry`,
  ST092, Reverse on the customer card).
- M2 a seller could withdraw a held sale only right after ringing it: fixed, Withdraw in the seller's sales list.
- M3 approval skipped limit 0 and the debt lock: fixed, ST091 and the lock in `post_pending_counter_sale`.
- m1 a till count on a held sale was dropped: fixed, written as a correction when the sale is held.
- m2 a seller sees other cashiers' debt sales on a customer card: kept (spec AC 15, a seller collects debts), but
  the receipt links on the card are the owner's only. Recorded in docs/decisions.md.
- m3 a cash sale could carry the debt customer: fixed, the customer is sent and printed only with a debt leg.
- m4 withdraw replaced a cart already started: fixed, the lines come back only to an empty cart.
- m5 no store cap warning at the till: fixed, a warning for the seller (held) and the owner.
- m6 a bundle line cut the bundle price cancels still holds the sale: open, issue #335.
- m7 one person added twice under +994… and 0…: fixed, one form for phones, search on digits.
- m8 a repayment sent twice is recorded twice: open, issue #336 (the owner can now reverse the extra one).
- m9 the owner's flagged tab did not say why a sale waits: fixed, it reads the approval reasons.
- Design note §3 and §6 wording: fixed.

## Open items
1. #335: a bundle line price cut that the bundle price cancels still holds a seller's sale (false hold, no loss).
2. #336: repayments have no idempotency key; a double press records twice (the owner can reverse it).
3. The hold pick-up (deposit) payment takes cash or card only; kartdan karta there is not offered yet.
4. The owner is not pinged on the phone (WhatsApp) for a held sale; it waits in the till sales list ("Yoxlanmalı").
5. Split payment has no cash change calculator: the seller types the cash part as received.

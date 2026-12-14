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
- A held sale keeps its cart lines; on withdraw the till gets the cart back to ring again.

## Not verified
- The screens in a real browser (the workspace cannot download a browser). Covered by component tests and typecheck.
- The owner's phone ping for approvals (not built, see open items).

## Open items
1. A held sale's till count ("there are N") is not applied again at approval; approval may then fail with
   "not enough stock" until the owner counts. Recorded here; S7 (till close) or the next till pass.
2. The hold pick-up (deposit) payment takes cash or card only; kartdan karta there is not offered yet.
3. The owner is not pinged on the phone (WhatsApp) for a held sale; it waits in the till sales list ("Yoxlanmalı").
4. Split payment has no cash change calculator: the seller types the cash part as received.

# Slice S7 till close and courier hand-over: builder notes

Spec `docs/archive/tasks/s7-till-close.md`, design note `docs/archive/design-notes/s7-till-close.md`. Decisions: `docs/decisions.md`
(2026-12-14, S7). Issues: #280 (courier hand-over), #336 (repayment sent twice).

## Gaps
- None found against the rules; rules §6 updated where S7 settled an older line (opening amount, courier excess).

## Blocked
- Nothing.

## Assumptions
- Opening amount = the last close's kept amount; no separate morning count in v1 (a gap shows at the next close).
- A deposit is handed back from the box only once its hold is released or expired (an active hold can still be
  picked up, and pick-up credits all that was paid). A deposit recorded before S7 has no payment row: it is not in
  expected cash and counts as cash for a refund.
- A refused line's value on a courier order is line total × refused units ÷ line quantity, rounded to 2 (the same
  approximation S4 uses for courier units).
- The start count's denominations are not kept, only its amount (later counts keep theirs).
- A close compares the closer's latest count with expected cash at the moment of the close, so a cash sale between
  the count and the close shows as a difference (rules §6: counted − expected at the close).
- A seller sees expected cash in the answer to their own count (by design: blind until they count). Their first
  count is kept on the close (`first_difference`), so a recount that hides a gap of more than 5 AZN still goes to
  the owner.

## Not verified
- The screens in a real browser (the workspace cannot download a browser). Covered by component tests and typecheck.
- Two hand-overs of the same order at the same moment rely on row locks; pgTAP runs one session and does not race them.
- A seller's hand-over and close answers without the owner-only fields are tested on the shaping helper, not end to
  end (the serial test has no delivered order to settle as a seller).

## Audit
- Adversarial audit `docs/archive/audits/claude-s7-till-close-audit.md`: BLOCK with 1 blocker, 3 major, 4 minor.
  Findings 1-7 fixed on this branch (see the builder's response there); finding 8 (courier filter) fixed after S10 merged:
  each courier settles the orders S10 gave them plus older orders with no courier, never a pickup order.

## Open items
- A hand-over whose shortfall was written off, or paid by a later hand-over's extra cash, cannot be reopened while
  that holds (the courier's debt would go below 0); the owner reopens the later hand-over first.
- Courier debt limit: built in the S7 follow-up (#345). `counter_settings.courier_debt_limit` (default 200 AZN, owner
  sets it in Settings); `assign_order_courier` refuses (ST145) a courier whose debt is over it for an order with cash
  to collect. An order already with the courier keeps them; the courier screens do not show the debt before choosing.
- Pickup cash (#346, decided under Ilkin's delegation): at hand-over the seller presses "paid in cash" or "paid by
  card"; `set_pickup_order_delivered` writes `pickup_payments` (the amount still to collect) and delivers the order.
  Cash shows as "Cash from store pickups" in expected cash (`cash_box_totals.pickup_cash`). A trigger (ST147) refuses
  delivered on a pickup order with money owed and no payment. Left: card pickup payments are recorded but not yet in
  card money in transit (S8 money page); a cash refund of a pickup order is S11; a pickup order delivered before this
  change has no payment row; an order fully paid by transfer records nothing whichever button is pressed.
- Expenses in expected cash: S8 (`expense` kind). Cash refunds: S11 (`cash_refund` kind).
- #335 (bundle line cut below the bundle price still holds the sale) stays open; not in S7's scope.
- The courier's receipt is a WhatsApp link with the hand-over summary, not a printed or PDF receipt.

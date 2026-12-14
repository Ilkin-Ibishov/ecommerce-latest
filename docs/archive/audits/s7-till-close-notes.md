# Slice S7 till close and courier hand-over: builder notes

Spec `docs/archive/tasks/s7-till-close.md`, design note `docs/archive/design-notes/s7-till-close.md`. Decisions: `docs/decisions.md`
(2026-12-14, S7). Issues: #280 (courier hand-over), #336 (repayment sent twice).

## Gaps
- None found against the rules; rules §6 updated where S7 settled an older line (opening amount, courier excess).

## Blocked
- Nothing.

## Assumptions
- Opening amount = the last close's kept amount; no separate morning count in v1 (a gap shows at the next close).
- A deposit recorded before S7 has no payment row. It is not in expected cash, and a deposit refund from the box
  is allowed only up to the cash paid on the hold through S7's ledger, so an older deposit is handed back outside
  the box (or recorded as an owner take-out with a reason).
- A refused line's value on a courier order is line total × refused units ÷ line quantity, rounded to 2 (the same
  approximation S4 uses for courier units).
- The start count's denominations are not kept, only its amount (later counts keep theirs).
- A close compares the closer's latest count with expected cash at the moment of the close, so a cash sale between
  the count and the close shows as a difference (rules §6: counted − expected at the close).
- A seller sees expected cash in the answer to their own count (by design: blind until they count).

## Not verified
- The screens in a real browser (the workspace cannot download a browser). Covered by component tests and typecheck.
- Two hand-overs of the same order at the same moment rely on row locks; pgTAP runs one session and does not race them.
- A seller's successful hand-over answer without the courier's debt fields: the code path is typed and reviewed,
  but no API test has a delivered order to settle as a seller.

## Open items
- Courier debt limit (default 200 AZN) blocking new cash orders: S10 reads `courier_cash_debts` when it assigns
  orders to couriers.
- Couriers to settle are all store users with role courier; S10's `orders.courier_id` narrows
  `courier_orders_to_settle` and `record_courier_handover` per courier.
- Expenses in expected cash: S8 (`expense` kind). Cash refunds: S11 (`cash_refund` kind).
- #335 (bundle line cut below the bundle price still holds the sale) stays open; not in S7's scope.
- The courier's receipt is a WhatsApp link with the hand-over summary, not a printed or PDF receipt.

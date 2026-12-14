# Slice S4: stock flows

Status: done (merged with PR for S4, 2026-12-14)
Plan row: `docs/planning/v1-slices.md` S4 (S5's concurrency tests, lock order and `verify_stock_integrity` in CI
folded in on 2026-12-13). Depends on: S3.

## Purpose
Stock on the shelf matches stock in the system through every daily flow. Today an online order takes stock out when
it is placed (`decrement_order_stock`), so the till and a count see goods as gone while they are still on the shelf;
a cancel or a refusal puts everything back at once (`set_order_status`), even what the courier never brought back;
a seller cannot fix a till sale at 0, a till void has no day limit, a hold pick-up leaves no sale, and a count keeps
its first snapshot and accepts a past date. The owner gets true on-hand figures, a weekly view of where stock went
and by whom, and proof on real Postgres that two people working at once cannot break stock.

## Rules this slice builds
- §3 Q2 "An online order reserves its stock when it is placed; the stock leaves on hand when a courier is assigned"
  and the S4 line on available stock and courier assignment (audit #5). "Courier hand-over" in the plan row is
  `courier_assigned`.
- §3 Q6 courier returns and the S4 line on units "with the courier" (audit #7); §4 partial refusal.
- §3 counter and reservations, till correction "I counted, there are N" (audit #11, #14, Q9); §1 seller limits.
- §3 count timing, zones, full or partial, "0 sayılacaq", no typed posting date (audit #12, Q5; S3 open item 8).
- §3 write-off reasons (no theft reason) and the loss report (audit #24).
- §5 till void owner only, same day (audit #8); hold pick-up as a till sale (audit #15).
- All S4 lines are `[delegated 2026-12-13, S4]`; summary row in `docs/decisions.md`.

## Acceptance criteria
Database tests are pgTAP in `supabase/tests`; API tests in `artifacts/api-server/tests`; screens by component test.

**Online orders**
1. Given a store with 5 on hand, when `place_order` takes 2 of a tracked variant, then an active `order_hold`
   reservation of 2 exists for that order line, on hand stays 5, available is 3 and no `online_sale` movement exists.
2. Given available 1 (with `allow_negative_stock` off and on), when an order asks for 2, then it is refused (ST014)
   and nothing is saved.
3. Given an order in `pending` or `phone_verified`, when it is cancelled, then its reservations are released, no
   movement is written, on hand is unchanged and the coupon is released as today.
4. Given an order with reserved lines, when it moves to `courier_assigned`, then one `online_sale` movement per
   tracked line leaves on hand, each line keeps its cost (`order_item_costs`, S3), its reservations are no longer
   active, and available is unchanged by the step.
5. Given the till sold the reserved units so on hand is short, when the owner moves the order to `courier_assigned`
   (flag off and on), then it is refused, the API answers 409 naming each short item with on hand and needed, and
   nothing changes.
6. Given an order cancelled at `courier_assigned`, or `refused_at_delivery`, then no movement is written at the
   status change and every unit of its lines shows as "with the courier".
7. Given units with the courier, when a seller or the owner records k units of a line received, then one
   `customer_return` movement of k is written; receiving more than is outstanding is refused; a courier's token
   gets 403.
8. Given a `shipped` order, when the owner marks it `delivered` with r units of one line refused, then the order is
   `delivered`, those r units are with the courier and no movement is written until they are received (criterion 7).
9. Given units still with the courier, when the owner marks them not returned, then the order holds an amount owed
   of round(`line_total` × units ÷ `quantity`, 2); when the owner waives it with a note, the owed amount is 0 and
   the waived amount, note and owner are kept; without a note it is refused; a seller gets 403.
10. Given an order placed before S4 (it has an `online_sale` movement and no reservation), when it is cancelled,
    then its stock comes back once, as today.

**Till**
11. Given on hand 1, no active reservation and a cart of 3, when the seller sends the sale with "there are 3",
    then one `stocktake_correction` of +2 by the seller with a till note and the sale's movement are written in one
    transaction and on hand is 0. "There are 4" (above the cart) or "there are 1" (not above on hand) is refused and
    nothing is written; if the sale fails, the correction is not kept.
12. Given the item has an active reservation and on hand is short, when the seller sends a correction, then it is
    refused; the same sale without a correction is held `needs_owner` with no movement, and the owner's approval
    still takes the cost at approval (`post_pending_counter_sale`, #316).
13. Given on hand 3 and 2 reserved, when a till sale takes 2, then it posts with `reservation_override` true on the
    line; the till's lookup answer names the reserved quantity, and the till screen shows a warning that needs a
    confirm before payment (component test). A seller calling `POST /admin/reservations/:id/release` gets 403.
14. Given a till correction today, then the owner's inbox lists it as an event with seller, item and units, and a
    seller's inbox does not (API test).

**Void and hold pick-up**
15. Given a posted till sale, when the owner voids it with a reason on the same Asia/Baku day, then it is voided as
    today; on a later Baku day (sold 23:59 Baku, voided 00:01 Baku) it is refused and nothing changes; without a
    reason ST026; a seller gets 403. A `needs_owner` sale from an earlier day can be voided.
16. Given an active hold with a deposit paid, when it is picked up with the final payment, then one counter sale
    at the agreed price exists with its line, line cost row (`counter_sale_line_costs`), payment for the final
    amount and one `counter_sale` movement on that sale; the hold is fulfilled and linked to the sale, and the
    deposit is not a new payment on the pick-up day. A shortfall is still refused (ST015).

**Stocktake**
17. Given a stocktake create or update with a `posting_date`, then it is refused (400); a draft that already has one
    posts at the time it is posted, and its movements carry that time.
18. Given on hand 7, when a line counts 5 at t1 and the till sells 2 at t2, then posting writes −2 and on hand is 3.
    When the line's quantity is edited at t3, its count time and system quantity are taken again at t3.
19. Given two lines of one item with different `location_note` values, then they add up with no resolution; two
    lines in the same zone or with none are refused at posting (ST009) until the owner resolves them; an item with a
    movement between its first and last count line is refused the same way until resolved.
20. Given a full stocktake, then the uncounted list holds every tracked variant with on hand other than 0 and no
    line; posting without the owner's explicit confirm of that list is refused; with it each listed item goes to 0
    by a `stocktake_correction`. A partial stocktake leaves them unchanged. The list screen shows the items and a
    confirm the owner must tick (component test).

**Loss report**
21. Given a week with till corrections, stocktake corrections, write-offs, a void and courier items not returned,
    when the owner opens the report, then each staff member's rows give units and value per kind (write-offs by
    reason), values equal the movements' cost rows (`stock_movement_costs`) and amounts, and totals match the
    period's movements; a seller or courier gets 403. The write-off reasons offered do not include theft.

**Proof under load**
22. Given one unit on hand and negative stock off, when two sessions post a till sale of it at the same moment
    (repeated 20 times), then one sale posts, the other is held `needs_owner`, on hand ends at 0, never −1, and no
    deadlock (40P01) is raised.
23. Given one unit, when a till sale and an online order for it run at the same moment, then either the order is
    refused (ST014) and the sale posts, or the order is reserved and the sale posts with `reservation_override`;
    available never goes below 0 through an order, and no deadlock is raised.
24. Given an order on variants A and B, a till sale of B then A, and a stocktake on both, when courier assignment,
    the sale and the posting run together (20 times), then no deadlock is raised. The lock order (document row,
    then variants by id, then cost rows) is written in the design note and every S4 writer follows it.
25. Given CI, when the schema replay job finishes the database tests, then it runs `verify_stock_integrity()` on the
    database and fails on any row; a rolled-back test that breaks on hand shows the check reports it.
26. Given `supabase/tests/stock_quantity_fuzz.test.sql` (on `origin/main`), then its 'order' step reserves (on hand
    unchanged, `pg_temp.held` counts order holds, allowed only when available ≥ quantity whatever the flag); a new
    assignment step takes stock out; 'cancel' releases before assignment and puts units "with the courier" after;
    new steps receive them back, mark them not returned, and make a till correction; the model checks on hand and
    available ≥ 0 after every step, and the "every kind of step ran" count names the new total.

## Suggested approaches
- Order reservations: reuse `reservations` with `hold_type = 'order_hold'` so every available-stock sum already
  counts them; it has no column naming an order or line today, so add a link (column or link table). A separate
  table is cleaner to read but every availability check would need a second sum.
- Assignment inside `set_order_status` keeps today's single order lock; a separate function is easier to test but
  must take the same locks in the same order.
- Units with the courier: one owner-readable table per order line (outstanding, received, not returned, owed,
  waived) rather than columns on `order_items`; refused lines need a line-quantity input on the delivered step.
- Till correction as a per-line field in the `post_counter_sale` payload keeps it in one transaction; a separate
  call before the sale can race with another sale.
- Same day: compare `posting_date` and `now()` at time zone Asia/Baku in the database; a store time-zone setting
  can replace the constant later (the code has none; dashboard and margin report already assume Asia/Baku).
- Two sessions: `dblink` inside pgTAP runs in the existing CI job but needs the extension and a connection string;
  Vitest with two `pg` clients is closer to the API but needs the database URL in CI.

## Out of scope
- Payment methods and split payment at pick-up (today's methods only): S6. Courier cash and settling what a courier
  owes: S7. Profit from sale documents: S8. Order edits and the missing-item call: S9. A courier on the order and
  the courier's own screen (until then the owner marks refused lines in admin): S10. Customer returns, refunds and
  undoing an older till sale: S11. Boxes at the till: S13. Offline till and late sales in a count: after v1.
  Heavy load testing: after the pilot.

## Owner questions
None (delegated 2026-12-13). Rulings are in `docs/rules/03-stock.md`, `docs/rules/05-counter.md` and one row in
`docs/decisions.md`.

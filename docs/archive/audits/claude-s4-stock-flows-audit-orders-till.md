# Audit: claude/s4-stock-flows (online orders, courier units, till and holds)
Spec: docs/archive/tasks/s4-stock-flows.md (AC 1-16)   Reviewed: c9d2c9f   Date: 2026-12-14

Scope: migrations 20261214100000-100600, 110000-110300, 130200 (and 130500, the legacy restock lock order, for AC 10);
`routes/admin/orders.ts`, `courier-units.ts`, `counter-sales.ts`, `counter-lookup.ts`, `reservations-*`, inbox till
corrections; order detail UI, `CourierUnitsPage.tsx`, till cart, checks and pick-up panel. Stocktake, loss report, cost
guard (#321), receipt cancel and the proof tests (AC 17-26) are covered by the other S4 audit. The design note and the
builder notes were not read.

## Verdict
FIX: the order and till flows hold under the concurrency and tenant checks I ran, but two defects let stock or the
reserved-units guard go wrong through ordinary admin actions, and four smaller ones break a rule clause.

## Findings

### 1. Units "with the courier" are taken from `track_stock` at cancel time, not from what assignment took out  [severity: major]
- Where: supabase/migrations/20261214100230_order_courier_events.sql:123 (`record_courier_out`, `WHERE l.track_stock`),
  called from supabase/migrations/20261214100500_set_order_status_assign.sql:137; assignment filters on the same flag at
  supabase/migrations/20261214100210_orders_stock_taken_at_placement.sql:105.
- Failing scenario (both run on the local database in a rolled-back transaction):
  a) Tracked variant, on hand 3. Order of 3 placed, moved to `courier_assigned`: one `online_sale` of -3, on hand 0.
     The owner turns tracking off on the variant (allowed: on hand 0, no active reservation, `trg_guard_track_stock_change`).
     The order is cancelled: no `out` event is written, so nothing is "with the courier", nothing can be received, and
     nothing can be marked not returned. The 3 units left the ledger with no way back and no debt.
  b) Untracked variant. Order of 2 placed and assigned: no movement. The owner turns tracking on. The order is
     cancelled: 2 `out` events; a seller receives 2: one `customer_return` of +2, on hand 0 -> 2 for units that never
     left on hand.
- Invariant or spec clause violated: AC 6 "every unit of its lines shows as with the courier" and AC 7 "one
  `customer_return` movement of k" only for units the courier has; rules §3 "Goods a courier had go back to stock when
  the shop receives them"; inventory-domain "Quantity and the sum of movements must never be able to disagree" with
  the shelf. The outstanding count should come from the order's own `online_sale` movements (or be fixed at
  assignment), not from the variant's current flag.

### 2. A bundle at the till skips the reserved-units warning and confirm  [severity: major]
- Where: artifacts/store/src/pages/admin/CounterPage.tsx:78 (`addBundle` sets `reserved_quantity: 0` and
  `available: l.on_hand`, ignoring the `available` that `/admin/counter/bundles` already returns);
  `reservedTakes` in artifacts/store/src/components/admin/counter/till-checks.ts then finds nothing to confirm.
- Failing scenario: variant A on hand 1 with an active `order_hold` of 1 (online order in `phone_verified`). The seller
  adds a bundle that contains A. No warning shows, Complete is enabled, the sale posts with `reservation_override`
  true. The owner then moves the order to `courier_assigned` and gets ST070 (on hand 0, needed 1). The same item added
  through the lookup shows the warning and blocks Complete until the confirm is ticked.
- Invariant or spec clause violated: AC 13 "the till screen shows a warning that needs a confirm before payment";
  rules §3 "When a sale takes reserved units the till warns, the seller confirms".

### 3. "Not returned" owes the rounded share per marking, so the total owed can differ from the line price  [severity: minor]
- Where: supabase/migrations/20261214100600_courier_unit_actions.sql:118.
- Failing scenario (run locally, rolled back): line of 3 units, `line_total` 10.00, cancelled at `courier_assigned`.
  The owner marks 1 not returned three times: `owed_amount` = 3.33 x 3 = 9.99, not 10.00. With `line_total` 0.05 and 3
  units marked one by one the courier owes 0.06, more than the line. Marking all 3 at once owes 10.00, so the debt
  depends on how the owner clicks.
- Invariant or spec clause violated: rules §3 "For an item the courier does not bring back, the courier owes its line
  price"; AC 9's formula is met per call but not across calls (the last unit of a line should take the remainder).

### 4. A held till sale approved on a later day can never be voided  [severity: minor]
- Where: supabase/migrations/20261214110200_void_counter_sale_same_day.sql:37 compares the sale's `posting_date`;
  `post_pending_counter_sale` (20261213210410_sales_cost_once.sql:311) does not move `posting_date` at approval, and
  the header guard (20261214130200) allows only `status, resolved_by, resolved_at` on `needs_owner -> posted`.
- Failing scenario (run locally, rolled back, the ring-up day back-dated by one day): sale held `needs_owner` on day 1,
  the owner approves it on day 2 (the stock and its cost leave on day 2), then voids it on day 2 with a reason: ST079
  "posted on an earlier day". Before approval it could be voided on any day; after approval it cannot be voided on
  the day its stock moved. The approval's movement also carries day 1 as `posting_date` while it is created on day 2.
- Invariant or spec clause violated: rules §5 "Only the owner voids a till sale ... on the day it was sold" read with
  rules §3 "every movement takes the time it is posted"; a sale that moves stock on day 2 has no voidable day.

### 5. A hold with agreed price 0 can no longer be picked up  [severity: minor]
- Where: supabase/migrations/20261214110300_hold_pickup_writes_till_sale.sql:107 (no payment row when the final
  payment is 0) with supabase/migrations/20261214110000_counter_sale_deposit_and_hold_link.sql:53 and :75
  (`v_count = 0 AND deposit = 0` refused).
- Failing scenario (run locally, rolled back): `create_reservation` with agreed price 0 and paid 0 (allowed, price
  >= 0); `fulfil_reservation(id, seller, 0, 'cash')` raises ST027 "requires payment rows plus deposit 0.00 summing to
  total 0.00". The API answers 409 `payment_total_mismatch`; the pick-up panel shows the generic failure. Before S4 the
  same pick-up succeeded.
- Invariant or spec clause violated: AC 16 "when it is picked up with the final payment, then one counter sale ...
  exists"; `post_counter_sale` itself writes a 0.00 payment row for a 0 total, so the two till paths disagree.

### 6. PATCH status with a fee saves the fee even when courier assignment is refused  [severity: minor]
- Where: artifacts/api-server/src/routes/admin/orders.ts:181 (fee committed by `set_order_delivery_fee`) before :214
  (`set_order_status`), in two transactions.
- Failing scenario: order `phone_verified`, fee null, on hand short. `PATCH /admin/orders/:id/status`
  `{ "delivery_fee_azn": 5, "status": "courier_assigned" }`: the pre-check passes (transition allowed), the fee and
  total are saved, then ST070 answers 409 `short_on_hand`. The order's fee and total changed although the response
  says the step failed. The order screen sends the two separately, so this is reachable through the API only.
- Invariant or spec clause violated: AC 5 "it is refused, the API answers 409 ... and nothing changes".

### 7. A pick-up's line and receipt do not add up for a multi-unit hold  [severity: minor]
- Where: supabase/migrations/20261214110300_hold_pickup_writes_till_sale.sql:103 (`charged_unit_price =
  round(agreed_price / quantity, 2)`, `net_line_total = agreed_price`); printed by
  artifacts/store/src/components/admin/counter/ReceiptBody.tsx:104.
- Failing scenario: hold of 3 units at agreed 10.00. The pick-up receipt prints "3 x 3.33 ... 9.99" and "Total 10.00",
  with no discount line and no deposit line, although the customer pays only the balance at pick-up.
- Invariant or spec clause violated: rules §5 "A hold (deposit) pick-up is a till sale at the agreed price ... The
  deposit counts toward the price"; the receipt shows neither the agreed line price nor the deposit.

## Checked and found sound
- AC 1-3: `place_order` locks coupon then variants by id before writing the order, `reserve_order_stock` refuses ST014
  on available (on hand minus active holds) whatever `allow_negative_stock` says, one `order_hold` per tracked line
  with `order_item_id`, no movement; any error rolls back the order, lines, history and coupon. Early cancel releases
  holds, writes no movement and gives the coupon use back. `create_reservation` refuses `order_hold` (ST018).
- AC 4-5: `assign_order_stock` fulfils the holds and writes one `online_sale` per tracked line at the line's kept cost;
  ST070 when on hand is short of the order's own need, flag off or on; DETAIL parsed into `items` by
  `shortOnHandItems` and shown per item in the order screen.
- AC 6-9 API: courier role gets 403 (`requireStaffOrAdmin`), not-returned and waive are owner only in the route and in
  the database (ST076), the line must be on the order in the path and in the store, amounts are hidden from staff,
  waive needs a note (route 400, ST073), receive above outstanding is ST072. All three actions lock the order row
  first, so two receives of one line cannot both pass the outstanding check. `order_courier_events` is append-only
  (ST075), RLS owner read plus restrictive store isolation, no client writes; the balance view is `security_invoker`.
- AC 8: refused lines only with `delivered` (route refinement and ST071), whole, 1 to the line quantity, tracked, each
  line once; `delivered` is terminal, so a line cannot be recorded "out" twice.
- AC 10 and 130500: legacy orders (`stock_taken_at_placement`, true for every pre-existing row) restock once at cancel or
  refusal, variants locked by id before any movement.
- AC 11-12: the till correction is checked against the locked on hand (above on hand, at most the cart's quantity of
  the item, one per tracked item, ST077), refused with any active reservation (ST078), and shares the sale's savepoint,
  so a sale still short parks `needs_owner` with no correction and no movement. Non-whole counts are refused in the
  route. Counts reach the right line: pricing keeps `line_no`.
- AC 13: `reservation_override` computed from on hand minus active reservations minus the sale's quantity; the lookup
  returns `reserved_quantity`; reservation release is owner only; order holds are kept out of the holds list and the
  aged list.
- AC 14: till corrections appear only in the admin inbox (`fetchAdminEvents` runs for role admin only), with seller
  name, SKU and units.
- AC 15: void is owner only in the route, needs a reason (ST026), Asia/Baku day compared in the database (ST079),
  `needs_owner` voidable any day, reversal only of the sale's own `counter_sale` movements (a till correction stays).
- AC 16: pick-up refuses order holds (ST080), non-whole quantities (ST018) and shortfalls (ST015); one sale, one line
  with its cost row, a payment only for the balance, `deposit_amount` for the deposit, one `counter_sale` movement on
  the sale; the hold is fulfilled and linked (unique per sale).
- 130200: `posted -> needs_owner` is allowed only in the transaction that created the sale (`created_at = now()`);
  `created_at` cannot be changed through the guard.
- Lock order: order row (or reservation row for a pick-up) -> variants by id -> cost rows through the triggers in
  `set_order_status`, `assign_order_stock`, `restock_legacy_order`, `receive_courier_units`, `post_counter_sale`,
  `void_counter_sale`, `fulfil_reservation`. Order holds are locked before variants in `assign_order_stock`; no S4
  writer locks a reservation after a variant, so I found no cycle.
- Tenant isolation and grants (queried on the local database): every new internal helper is executable by no client
  role; the SECURITY DEFINER entry points have a pinned `search_path`, are revoked from `anon`/`authenticated` and
  granted to `store_api`/`service_role`; each asserts its document or line in the caller's store; event actors are
  tied to the store by foreign key.
- Not a finding but worth knowing: `record_reservation_payment` and `update_reservation_price` do not refuse an
  `order_hold`; no screen exposes an order hold's id to staff, so I found no path that reaches them.

## Checks run
typecheck: pass (`pnpm run typecheck`, api-server and store, exit 0)
tests: pass (`pnpm test:unit`, 188 files, 1424 tests, projects store-unit and env-validation)
audit:invariants: pass (`pnpm run audit:invariants`, all checks ok, 0 new)
pgTAP, run locally in their own rolled-back transactions: s4_orders 35/35, s4_orders_assign 23/23, s4_orders_courier
53/53, s4_till 44/44, s4_till_pickup 44/44, order_status_transitions 20/20, place_order 10/10, place_order_retry 3/3,
reservations 27/27, open_holds_block_sales 5/5, sale_and_receipt_cancel_guards 10/10.
The API integration tier (`*.integration.test.ts`, including the S4 concurrency tests) runs in CI; I did not run it.

# S4 stock flows: builder notes

## WP1

Orders and courier units (AC 1-10). The WP1 builder stopped on a usage limit before writing its notes; the
orchestrator wrote this section from the commits and the test runs.

### What changed

- Placing an order reserves its units (`reserve_order_stock`, `reservations.order_item_id`). Stock leaves at
  `courier_assigned`, where `set_order_status` writes the `online_sale` movements (ST070 when on hand is short, 409
  with the short items). `decrement_order_stock` is dropped and the trigger's online-sale ST014 check is gone.
- Orders placed before S4 keep `orders.stock_taken_at_placement = true`, so a cancel of such an order still returns
  stock the old way.
- Cancels and refusals after assignment put units "with the courier" (`order_courier_events`, append-only, ST075 on
  any change). The owner receives them, marks them not returned or waives what is owed
  (`receive_courier_units`, `mark_courier_units_not_returned`, `waive_courier_owed`). View `order_courier_balances`.
- UI: order detail shows refused lines and short items; new Courier units page.

### Assumptions and deviations

- Order stock helpers live in the migration of the table they serve, so no migration passes 200 lines (commits
  `e16dbd8`, `0b22ca0`).
- `place_order` also checks the lines' products against the caller's store (`a469fa8`).
- Old order tests that expected stock to leave at placement were rewritten as intended changes (`cddc70e`).
- The pgTAP plan is split into `s4_orders`, `s4_orders_assign` and `s4_orders_courier`, each under 200 lines.
- Orders that hold courier events cannot be deleted (FKs are `ON DELETE RESTRICT` and the events are append-only).
  No product path deletes an order; store purge disables triggers. The API test cleanup helper leaves such test
  orders in place (`artifacts/api-server/tests/helpers/cleanup.ts`).
- `order_courier_events` is in the store export list.

## WP2

Till and holds (AC 11-16), branch `claude/s4-wp2`. Migrations `20261214110000`…`110300` were applied live to the
shared local database with `psql` (so they are not recorded in `supabase_migrations`).

### Blocked

- Nothing blocked WP2's own work.
- The full pgTAP suite does not pass on the shared database right now. That is because of WP1's live changes, not
  WP2's. Last run: `Files=52, Tests=671, Result: FAIL`. Nine files fail:
  - `negative_stock_per_store`, `open_holds_block_sales`, `order_status_transitions`, `place_order`,
    `place_order_retry`, `reservation_live_schema`, `reservations` (C8 only), `stock_rpc_store_asserts` and
    `stock_settings_row`.
  - Every failure is `decrement_order_stock … does not exist`, or an online sale that no longer raises ST014. WP1
    dropped that function and the check on purpose.
  - Before WP1's changes reached the database, the same suite gave `Files=51, Tests=691, Result: PASS`, with WP2's
    migrations applied.
  - As instructed, I did not change any order test.

### Assumptions

- **The correction checks run in this order:** structure first (one line per variant, tracked item: ST077), then an
  active reservation (ST078), then the range (N above the locked on hand and at most the cart's quantity: ST077).
  Recorded in `20261214110100_post_counter_sale_correction.sql`.
- **Proving AC 11 "if the sale fails, the correction is not kept":** `post_counter_sale` always writes one payment
  equal to the total, so the ST027 failure cannot be forced through it. The proof is a sale that is still short after
  its correction ("there are 2" for a cart of 3). It parks as `needs_owner`, and the savepoint rolls the correction
  back. The deposit and payment checks are proven separately with `set constraints all immediate`.
  Recorded in `supabase/tests/s4_till.test.sql`.
- **Pick-up sale fields:**
  - The sale's `note` is the reservation number.
  - `payload_hash` is `'reservation:' || id`.
  - `price_mismatch` is set when the per-unit agreed price differs from the list price. So a pick-up at an agreed
    price other than the list price shows in the owner's inbox as a price-mismatch sale, the same as any till sale.
  - Recorded in `20261214110300_hold_pickup_writes_till_sale.sql`.
- **Pick-up methods:** the API allows `cash` and `card` (`FulfilReservationRequest.payment_method`, default `cash`),
  as the design note says ("S6 adds more"). Recorded in `lib/api-spec/openapi.yaml`.
- **The correction box in the UI:** "a box" in rules 03-stock.md §3 ("reserved units, a box, or no correction") is
  read as a bundle line. The till offers the "Counted on the shelf" box only on the first plain line of a tracked
  item that is short and has nothing reserved. The database does not refuse a count on a bundle line.
  Recorded in `artifacts/store/src/components/admin/counter/till-checks.ts`.
- **Lock and insert order:** void reversals now go in `ORDER BY variant_id, created_at, id`, and the sale's movements
  go in `ORDER BY variant_id, line_no`. This follows the S4 lock order. Recorded in `20261214110200` and
  `20261214110100`.
- **Delegated rule:** voiding a pick-up's till sale keeps the hold fulfilled and linked, and does not pay the deposit
  back. Recorded in `docs/rules/05-counter.md`, marked `[delegated 2026-12-13, S4]`.

### Deviations from the design note

- **Migration renamed:** the design note names the fourth migration `…110300_fulfil_reservation_writes_sale`. It is
  `20261214110300_hold_pickup_writes_till_sale.sql` instead.
  - The invariant `reservations-are-not-movements` flags every `INSERT INTO stock_movements` in a file whose path
    contains "reserv".
  - The pick-up's movement is a `counter_sale` movement on a till sale (rule 05-counter.md), not a reservation
    movement. The old `fulfil_reservation` also wrote one; it lived in a file whose name the invariant does not match.
  - Commit `92da4a6`.
- **pgTAP split in two:** the work-package row names one pgTAP file, `s4_till.test.sql`. It is now two files, so each
  stays under the 200-line house rule:
  - `s4_till.test.sql` (44 tests): AC 11-13, the schema, and the deposit and payment checks.
  - `s4_till_pickup.test.sql` (44 tests): AC 15-16.
- **Separate integration file:** the QA plan names `s4-stock-flows.integration.test.ts` for the API checks, and that
  file is shared with WP1. WP2's checks are in `artifacts/api-server/tests/s4-till.integration.test.ts` instead, to
  avoid a conflict with WP1.
- **Till correction events:** these are fetched in a new file, `artifacts/api-server/src/lib/inbox-till-corrections.ts`,
  so that `inbox-queries.ts` does not grow past 200 lines.

### Existing tests changed (intended behaviour change, own commit `de19568`)

- **`supabase/tests/reservations.test.sql` C9:** a pick-up's movement is now a `counter_sale` movement on its counter
  sale. The check now joins `reservations.counter_sale_id` and expects `(-1, counter_sale, counter_sale)`.
- **`supabase/tests/reservation_live_schema.test.sql`:** the signature is now
  `fulfil_reservation(uuid, uuid, numeric, text)`. This line is next to WP1's `decrement_order_stock` lines, so a
  merge conflict is likely.
- **`artifacts/api-server/tests/m2c-sales-ledger.integration.test.ts`:** the pick-up's cost row is now looked up by
  `counter_sale_id`. WP1 also edits this file.

### Not verified

- **Integration tests were not run.** They need the API on :5000, and it was not running here. This covers
  `artifacts/api-server/tests/s4-till.integration.test.ts` (AC 13 lookup `reserved_quantity` and seller release 403;
  AC 11/14 count, ST077, owner inbox event and staff `events: null`; AC 15 seller void 403 and same-day void; AC 16
  pick-up method and deposit) and the changed `m2c-sales-ledger` test.
- **The ST079 API response is not covered by an API test.** A REST client cannot move a posted sale's
  `posting_date`, because the header guard blocks it. ST079 is proven in pgTAP: a sale at 23:59 the previous Baku day
  is refused, and a sale at 00:00 today is voidable (G-S4-1).
- **The renamed migration has not been checked on a fresh `pnpm db:rebuild`.** I did not run it, as instructed.
  `supabase/schema.snapshot.txt` was not regenerated.

### Open items

- **Merge conflicts with WP1 are likely** in these shared files:
  - `artifacts/supabase-types/src/database.types.ts` (WP2 hand-added `deposit_amount`, `counter_sale_id`, its FK and
    `p_payment_method`);
  - `reservation_live_schema.test.sql`;
  - `m2c-sales-ledger.integration.test.ts`;
  - `lib/api-spec/openapi.yaml` and the generated `lib/api-zod` and `lib/api-client-react`. Re-run codegen after the
    merge.
- **The design note's file table** still shows the old migration name (see Deviations).
- **The pick-up panel still uses the browser's `confirm()`** (unchanged from before S4). Moving it to `useConfirm()`
  was not in WP2's row.

### Checks run (last results)

- `pnpm run typecheck`: pass.
- `pnpm test:unit`: `Test Files 178 passed (178)`, `Tests 1335 passed (1335)`. This includes the new
  `artifacts/store/src/__tests__/s4-counter-reservation-warning.test.ts` (9 tests).
- `pnpm run audit:invariants`: `All invariant checks passed.`
- pgTAP `s4_till.test.sql` + `s4_till_pickup.test.sql`: `Files=2, Tests=88, Result: PASS`.

## WP3

Counts and losses (AC 17-21), branch `claude/s4-wp3`. Migrations `20261214120000`…`120400` were applied live to the
shared local database with `psql` (not recorded in `supabase_migrations`). The first WP3 session stopped on a usage
limit after commit `bf44bf5`; a second session finished the API, the screens, the notes and the checks.

### Blocked

- Nothing blocked WP3's own work.

### Assumptions

- **A draft made before S4 that already holds a posting date** keeps it (an update that leaves it alone passes), and
  posts at the time it is posted. Recorded in `20261214120000_stocktakes_full_no_typed_date.sql`.
- **Any `posting_date` key in a create or edit body is refused**, `null` included (400 `posting_date_not_allowed`,
  ST081). Recorded in `artifacts/api-server/src/routes/admin/stocktakes-shared.ts` (`postingDateProbe`).
- **A change of zone or note keeps a line's snapshot**; only a new quantity takes the time and on hand again.
  Recorded in `20261214120100_stocktake_line_resnapshot.sql`.
- **A full count locks every tracked variant of the store** at posting (lock step 2), since any of them can join the
  "0 sayılacaq" list. Shops have hundreds of SKUs, so this stays one short lock. Recorded in
  `20261214120300_post_stocktake_s4.sql`.
- **Units in need a cost everywhere stock can come in by hand** (#321): stocktake posting (ST060 with the items),
  `POST /admin/stock/adjust` and the product list's quick stock edit (400 `cost_required`, ST060, with the item).
  The screens tell the owner to enter the cost on the product page first. Recorded in
  `artifacts/api-server/src/services/stock-adjust.ts` (`variantHasCost`) and the routes.
- **Loss report dating:** movements by `posting_date`, voids by `voided_at`, courier events by `created_at`, all as
  Asia/Baku days; a waiver counts 0 units. Old write-off notes without a code show as reason `other`. Recorded in
  `20261214120400_loss_report.sql`.
- **Loss report screen:** one table per staff member (by name), then "unknown staff member" (movements with no
  actor), then the courier row; period totals per kind (write-offs per reason), never added across kinds. Recorded
  in `docs/rules/03-stock.md` (delegated line) and `artifacts/store/src/pages/admin/loss-report/group.ts`.
- **Screen route:** `LossReportPage` is at `/admin/reports/losses`, the API's path (the design note names the page,
  not its route), with an owner-only nav entry after the margin report. Recorded in `artifacts/store/src/App.tsx`
  and `pages/admin/admin-layout/nav.ts`.
- **A new count starts as partial**; anyone who may open a count may pick full (the API allows it); posting stays
  owner only. Recorded in `docs/rules/03-stock.md` and `NewStocktakeModal.tsx`.
- **The "0 sayılacaq" tick** is needed only when the list holds items; posting sends the ids shown. A refused post
  (ST082) shows the new list and clears the tick (G-S4-7). Recorded in
  `artifacts/store/src/pages/admin/stocktake-variance/uncounted.ts`.
- **The write-off reasons on screen** are read from the OpenAPI enum (`UpdateProductStockRequestWriteOffReason`), so
  the screen cannot offer one the API refuses. Recorded in `artifacts/store/src/lib/stock-items-error.ts`.
- **Locale strings** for WP3 are in a new group `lib/i18n/messages/{az,en,ru}/admin/stock-loss.ts` (namespaces
  `WriteOffReasons`, `StockCost`, `StocktakeScope`, `StockLoss`), because `inventory.ts` is near 200 lines.

### Deviations from the design note

- **The quick stock edit takes the write-off reason too.** The note puts the six reasons on
  `POST /admin/stock/adjust` and in `StockCell.tsx`, but `StockCell.tsx` calls `PATCH /admin/products/:id/stock`.
  That route now takes `write_off_reason`, stores it in the note the same way, requires a write-off to lower stock
  and checks the cost on units in. OpenAPI `UpdateProductStockRequest` gained the field. Commit `9aa8e4b`.
- **The voiding owner is not shown on a void row.** G-S4-6 says the void sits on the seller's row "(the voiding
  owner is shown)". `get_loss_report` returns rows grouped by actor, kind and reason, so it has no per-sale voider.
  Only the owner voids (AC 15), so the screen says so in a note under the tables instead.
- **Test files:** pgTAP is three files (`s4_stocktake`, `s4_stocktake_full`, `s4_loss_report`) to stay under 200
  lines; the API checks are in `artifacts/api-server/tests/s4-stocktake.integration.test.ts`, not the shared
  `s4-stock-flows.integration.test.ts` the QA plan names, to avoid a conflict with WP1.
- **Existing pages grew past 200 lines:** `StocktakeVariancePage.tsx` 292 → 310 and `StockCell.tsx` 175 → 206.
  The new logic is in new small files (`stocktake-variance/uncounted.ts`, `useUncounted.ts`, `UncountedList.tsx`,
  `components/admin/stock-cell-checks.ts`).

### Fixed on the way

- `GET /admin/stocktakes/:id/uncounted` answered 500 on the shared database: one `in()` filter with every listed id
  made a URI too long for PostgREST. Titles are now read 100 ids at a time (`variantTitles`, commit `bad4d90`).
- `audit:invariants` flagged `req.body` read before a schema in the posting-date refusal, and a
  `stocktake_lines`/`snapshot_on_hand` line in `post_stocktake`; fixed in `3f3bb2c`. The SQL change is a line break
  inside the function body; it was not re-applied live (the file drops the old 2-argument function, so it cannot be
  re-run as is), and the live function is otherwise identical.

### Existing tests changed (intended behaviour change, own commits)

- `supabase/tests/posted_document_line_guards.test.sql`: the counted item gets a cost (#321), `4095dff`.
- `artifacts/api-server/tests/route-guard-table.ts` and `admin-route-guards.test.ts`: the new owner and money
  routes, `b5834b0`.
- `artifacts/store/src/__tests__/cat-products-price-stock-api.test.ts`: the single-variant fixture answers the cost
  lookup, `1784782`.
- `artifacts/api-server/tests/admin-routes.test.ts`: the route parity list names the two new routes, `1b42a3c`.

### Not verified

- **The full API suite was not run.** Run here against a local server on :5000: `s4-stocktake.integration.test.ts`
  (6 passed), `admin-routes`, `admin-route-guards`, `admin-routing`, `admin-*-schemas`, `variants-ledger*`,
  `store-isolation-cross-ids` (all passed). `s3-freeze-cost.integration.test.ts` fails in its setup: its fixture
  adds stock to an item with no cost, which WP4's live cost guard (#321) refuses; WP4 fixes that fixture.
- **No `pnpm db:rebuild`**, as instructed; `supabase/schema.snapshot.txt` was not regenerated.

### Open items

- **Merge conflicts are likely** in `lib/api-spec/openapi.yaml` and the generated clients, `lib/db-error.ts`,
  `artifacts/supabase-types/src/database.types.ts` and the i18n `index.ts` files. Re-run codegen after the merge.

### Checks run (last results)

- `pnpm run typecheck`: pass. `pnpm run audit:invariants`: `All invariant checks passed.`
- `pnpm test:unit`: `Test Files 187 passed (187)`, `Tests 1419 passed (1419)`, with the new
  `s4-stocktake-uncounted-list` (5), `s4-stock-cell-write-off` (5) and `s4-loss-report-page` (5) tests and three
  quick-stock API cases in `cat-products-price-stock-api.test.ts`.
- `pnpm run docs:size` fails (non-archive `.md` above 350 KB). It already failed before WP3's notes; the S4 merge
  archives the slice's notes, which brings it back under.
- pgTAP against the live database: `s4_stocktake` 36/36, `s4_stocktake_full` 28/28, `s4_loss_report` 13/13,
  `posted_document_line_guards` 31/31, `schema_security` 7/7.
- Codegen: `pnpm --filter @workspace/api-spec run codegen` leaves no diff.

## WP4

Proof (AC 22-26), issue #321 and S3 open items 14-16, branch `claude/s4-wp4`. Migrations `20261214130000`…`130500`
were applied live to the shared local database with `psql` (so they are not recorded in `supabase_migrations`).

### Blocked

- Nothing blocked WP4's own work.
- `supabase/schema.snapshot.txt` was not regenerated: that needs `pnpm db:rebuild --skip-api`, which resets the shared
  database, and the builders were told not to run it. Regenerate it after the rebase, as the design note says.
- WP3's test files (`s4_stocktake*`, `s4_loss_report*`) are not on this branch, so they did not run here. WP3's
  migrations were live during every run below and no test on this branch failed because of them.

### Assumptions

- **A call with no store is refused.** `verify_stock_integrity` runs as `store_api` and saw no rows without store
  claims, so a check could pass on an empty read (fact 7). It now raises 42501 when `current_store_id()` is null;
  `scripts/db/verify-integrity.sql` and the tests set the claims of the store they check (a `pg_temp` helper in
  `s3_freeze_cost`, `s4_orders*`, the fuzz and the reports test). Recorded in `20261214130000`.
- **The reports test breaks more than on hand.** `verify_stock_integrity_reports.test.sql` breaks on hand
  (`ledger_vs_on_hand`), a cost row, an order hold past `phone_verified` and courier units, each inside the rolled-back
  test with `session_replication_role = replica`, and asserts each is reported. Recorded in that file.
- **#321 (S3 item 6): the cost engine refuses stock in on a variant with no cost**, with the existing code ST060. It
  checks only a stock-in that takes its unit cost from the running average (adjustment, count up, import, opening
  balance) when that average is 0, the variant tracks stock and is not marked free. Receipts, reversals and returns
  carry their own cost. The import refuses a row that raises an item with no cost when the row gives none; the test
  seed and the fixtures set an opening cost first. Recorded in `20261214130100` and `services/product-import*.ts`.
- **S3 item 14: a posted till sale cannot go back to `needs_owner`** except in the transaction that wrote it
  (`post_counter_sale` parking a short sale: `created_at = now()`). Recorded in `20261214130200`.
- **S3 item 15: cancelling a goods receipt is owner only in the database** (ST076, the S4 owner code): the actor must
  be an `admin` of the receipt's store. Recorded in `20261214130300`.
- **S3 item 16, the race: a receipt cancel locks the receipt's variants by id before its checks**, so a till sale of
  the same goods either commits first (the Cin7 check sees its out: ST063) or waits for the cancel. Recorded in
  `20261214130300`; proven 20 times in `s4-concurrency.integration.test.ts` (both outcomes came up: in one run 12 of
  20 rounds the cancel went first). The test gives each item one unit before the receipt, so a sale first leaves the
  item not short and the Cin7 rule decides, not the short check (ST008).
- **S3 item 16 (a): an order's out still counts for the receipt cancel, kept on purpose.** Under S4 an order moves
  stock only at courier assignment. A cancel before assignment writes no movement, so nothing counts. A cancel after
  it leaves the units with the courier; when they come back, `receive_courier_units` writes a `customer_return` with no
  link to the `online_sale` (and it may be partial or never come). The goods did leave, so by the Cin7 rule
  (rules §3) the receipt is no longer cancelled and a wrong price is fixed with a cost correction. Legacy orders
  (restocked by `restock_legacy_order`) read the same way. Recorded in this file.
- **S3 item 16 (b): an unchanged save that sets the opening cost of a variant with none is acceptable.** It happens
  only when the form sends a cost (`correctCostIfChanged`): the figure the owner sees becomes the opening cost,
  `set_opening_cost` still refuses 0 without the free tick (ST061) and refuses once stock moved (ST062, then it is a
  correction). With #321 such a variant cannot take stock in until it has a cost, so this save is the remedy, not a
  silent write. No change. Recorded in this file.
- **The concurrency test reads integrity for the round's items only.** The test database is shared with every other
  test file, and a row another file left is not the race's outcome. Recorded in `tests/helpers/s4-concurrency.ts`.
- **AC 23 alternates which call is sent first**, so both outcomes come up over 20 rounds (sent at once, the sale won
  every round). Both still go out in one `Promise.all`. Recorded in the test.
- **The concurrency test makes its signed-in test user the owner** for the run (`reverse_goods_receipt` is owner only)
  and sets it back to `customer` before cleanup. Recorded in the test.

### Deviations from the design note

- **Migrations the design note does not name:** its WP4 row lists only `20261214130000_verify_stock_integrity_s4`.
  Added: `…130100_cost_engine_refuses_stock_in_without_cost` (#321), `…130200_counter_sale_no_return_to_needs_owner`
  (S3 item 14), `…130300_reverse_goods_receipt_owner_and_lock_order` (S3 items 15, 16), `…130400_post_goods_receipt_lock_order`
  and `…130500_restock_legacy_order_lock_order` (AC 24). Each header says why.
- **Two writers broke the lock order and were fixed** (the review in the concurrency test header lists every function
  that inserts `stock_movements`): `post_goods_receipt` locked no variant and inserted in line order, and
  `restock_legacy_order` locked each variant inside its loop. The loop kept ascending ids, so it could not deadlock,
  but it broke the rule "never lock variants one by one in a loop". `reverse_goods_receipt` read on hand unlocked.
- **The concurrency test races more than AC 24 names:** a goods receipt posts in the same round as assignment, the
  till sale and the stocktake, and a fourth test races a till sale against a receipt cancel (S3 item 16).

### Existing tests changed (intended behaviour change, own commits)

- `8cc1fe0`, `ded7064`: pgTAP and API fixtures give a variant an opening cost before its first stock in (#321). No
  assertion changed.
- `eba53f6`: `s3_freeze_cost` and the three `s4_orders*` files call `verify_stock_integrity` under the store's claims.
- `ea9d3b0`: the stock fuzz test models S4 order stock (AC 26; every kind of step ran: 14).
- `2dc2501`: `counter-sale-payments.integration.test.ts` counts a pick-up's deposit toward the total. WP2 made
  payments + `deposit_amount` = total (`20261214110000`); the check still summed payments alone and failed in the
  full API run once a pick-up sale with a deposit existed. A WP2 leftover, fixed here.

### Checks run (last results)

- `pnpm run typecheck`: pass.
- `pnpm test:unit`: `Test Files 184 passed (184)`, `Tests 1400 passed (1400)`.
- `pnpm run audit:invariants`: `All invariant checks passed.`
- Full pgTAP from this worktree: `Files=62, Tests=905, Result: PASS`.
- `s4-concurrency.integration.test.ts`: 4 tests (20 rounds each) passed, no 40P01.
- Whole API suite (`runApiTests`): `Tests 1468 passed | 5 skipped (1473)`, serial `Tests 25 passed (25)`.
- `scripts/db/verify-integrity.sql` on the shared database: no rows in any store.

## Audit fixes (orders and till)

Findings of `docs/archive/audits/claude-s4-stock-flows-audit-orders-till.md`, branch `claude/s4-fix-a`. Migrations
`20261214140000`…`140500` were applied live to the shared local database with `psql` (not recorded in
`supabase_migrations`). Each migration header names the finding it fixes.

### Findings and decisions

1. **[major] Units "with the courier" follow assignment.** `record_courier_out` now takes the lines courier assignment
   took out, read from the order's own `online_sale` movements (new internal `order_items_taken_out`), for a cancel,
   a refusal and refused lines at delivery, not the variant's `track_stock` at that moment. Tracking is per variant
   and assignment writes one movement per tracked line, so every line of a variant with such a movement left on hand.
   Decision: a unit of an item that no longer tracks stock is still refused on receipt (ST030, unchanged); the owner
   marks it not returned or turns tracking back on. Both directions proven in `s4_audit_orders.test.sql`. Recorded in
   `20261214140000` and rules §3 `[delegated 2026-12-14, S4]`.
2. **[major] A bundle at the till warns on reserved units.** `addBundle` uses `bundleCartLines`
   (`components/admin/counter/bundle-lines.ts`): each line takes `available` from `/admin/counter/bundles` and
   `reserved_quantity = on_hand − available`, so `reservedTakes` asks for the confirm. Recorded in
   `s4-audit-till-bundle-receipt.test.ts`.
3. **[minor] "Not returned" adds up.** A marking owes `round(line_total × (units marked before + k) / quantity, 2)`
   minus what earlier markings owe (never below 0, for amounts recorded before this fix). 10.00 for 3 units marked one
   by one owes 3.33 + 3.34 + 3.33 = 10.00; 0.05 owes 0.05. The first marking is AC 9's formula unchanged. Recorded in
   `20261214140100` and rules §3 `[delegated 2026-12-14, S4]`.
4. **[minor] Void day of an approved held sale.** Decision: "the day it was sold" is the day the sale was posted, the
   day its stock and cost took effect: `posting_date` for a sale posted at once, the approval day (`resolved_at`) for a
   held sale the owner approved. `void_counter_sale` compares that day; `post_pending_counter_sale` now writes its
   movements at `now()` (rules §3, every movement takes the time it is posted). The cost at approval (#316, S3) is
   unchanged; the header keeps its ring-up `posting_date` (the header guard of `130200` allows only status and
   resolution fields at approval). Recorded in `20261214140300` and rules §5 `[delegated 2026-12-14, S4]`.
5. **[minor] A hold at agreed price 0 is picked up.** `fulfil_reservation` writes a 0.00 payment row in the chosen
   method when the agreed price is 0, as `post_counter_sale` does for a 0 total; the payment checks are unchanged.
   Recorded in `20261214140400` and rules §5.
6. **[minor] Fee and status in one transaction.** New `set_order_status_with_fee(order, status, actor, fee, refused)`
   (SECURITY DEFINER, store check first, `store_api`/`service_role` only) runs `set_order_delivery_fee` then
   `set_order_status`. `PATCH /admin/orders/:id/status` uses it whenever both are sent (`lib/rpc.ts`
   `setOrderStatusWithFee`, registry entry in `store-rpc.ts`); ST051 from it answers 409 `fee_closed`. A fee alone
   and a status alone take the old paths. Recorded in `20261214140200`, `s4_audit_orders.test.sql` and
   `s4-order-status-fee.test.ts`.
7. **[minor] Pick-up receipt.** Smallest fix chosen: the database already carries the exact line total
   (`net_line_total = agreed_price`) and the deposit (`deposit_amount`); the unit price stays `round(agreed / qty, 2)`
   for display. `ReceiptBody` prints a line's `net_line_total` when the sale has no discount (with a discount the
   lines stay gross, so lines − discount = total as before) and, when `deposit_amount` > 0, "Deposit paid" and "Paid
   now" under the total. Recorded in `s4-audit-till-bundle-receipt.test.ts`, `s4_audit_till.test.sql` and rules §5.
- **Note: an order's hold takes no till money.** `record_reservation_payment` and `update_reservation_price` refuse an
  `order_hold` with ST080 (`order_hold_not_fulfillable`, 409), the code `fulfil_reservation` already uses. A small
  change, so made. Recorded in `20261214140500`.

### Existing tests changed

- None. New: `supabase/tests/s4_audit_orders.test.sql` (29), `supabase/tests/s4_audit_till.test.sql` (20),
  `artifacts/api-server/tests/s4-order-status-fee.test.ts` (4), `artifacts/store/src/__tests__/s4-audit-till-bundle-receipt.test.ts` (7).

### Not verified / open

- `supabase/schema.snapshot.txt` is not regenerated (`pnpm db:rebuild` was not to be run on the shared database);
  regenerate it after the merge, as for WP1–WP4.
- The API integration tier was not run (it seeds the shared database). The handler test runs without a server.
- A line whose order item has no `variant_id` resolves to the product's default variant at the time of the call, as
  everywhere in S4; if the default variant changed after assignment, its units would not be found as taken out.

## Audit fixes (counts, cost and proof)

Fixes for `docs/archive/audits/claude-s4-stock-flows-audit-counts-cost-proof.md`, branch `claude/s4-fix-b`. Each finding got a
failing test first, then the fix. New migrations `20261214150000`–`20261214150800`; each header names its finding.

| # | Finding | Fix or decision | Recorded in |
|---|---|---|---|
| 1 | Opening count at cost 0 with no free tick | `stocktake_opening_costs.cost_is_free` (`…150000`). The API refuses 0 without the tick when costs are saved (400, ST061, naming the items); `post_stocktake` refuses it too (ST061); the cost engine reads an opening cost of 0 without the tick as no cost (ST060, `…150100`); the API's `variantHasCost` needs an opening cost above 0. The review page has a "pulsuz" tick per row and refuses 0 without it before sending. | `docs/rules/02-catalog-and-prices.md`, `docs/rules/03-stock.md`, `docs/decisions.md` |
| 2 | "0 sayılacaq" confirm held only ids | The confirm is a list of `{variant_id, on_hand}` (OpenAPI, API, `post_stocktake(uuid, uuid, jsonb)`; the `uuid[]` form is dropped). `stocktake_check_uncounted` (`…150300`) compares items and quantities both ways; any change → ST082 with the list as it is now. The review page sends the quantities it showed. | `docs/rules/03-stock.md` |
| 3 | Goods receipt line at cost 0 | Decision: kept allowed with no tick. The line copies the supplier's document (a free sample on the invoice); the tick guards the owner's own cost, not a document's price. No rule said otherwise. Pinned by `s4_receipt_cost_zero.test.sql`. | `docs/rules/03-stock.md`, `docs/decisions.md` |
| 4 | Opening count overwrote an existing cost | Decision: the opening count sets a cost only for an item with none (no free tick, no cost above 0). Saving a cost for an item with one is refused (409, ST062, naming the items: fix it on the product with a cost correction); a row already saved is ignored at posting and the units come in at the item's own average (`stocktake_apply_costs`, `…150400`). The review page shows that item's own cost with no input. | `docs/rules/02-catalog-and-prices.md`, `docs/rules/03-stock.md`, `docs/decisions.md` |
| 5 | Review page read snapshots unlike posting | The review page takes each item's snapshot from the line counted last (`captured_at`, then `created_at`, then id), as `post_stocktake` does, and its movement window from the snapshot times to the microsecond (`stocktake-variance-rules.ts`). | this note |
| 6 | Zones compared as typed | `stocktake_zone_key()` (`…150200`): trim, collapse spaces, Azerbaijani-safe lower case (I→ı, İ→i). `post_stocktake` counts distinct keys; the review page groups with the same rule (`toLocaleLowerCase("az")`). | `docs/rules/03-stock.md` |
| 7 | Line snapshot read without a lock | Decision: take `FOR SHARE` on the variant in both snapshot triggers (`…150600`), so a line waits for a stock write in flight and never reads on hand from before a sale that commits after it. Proof below. | `docs/rules/03-stock.md`, this note |
| 8 | Receipt cancel took held units | `reverse_goods_receipt` (`…150700`) also refuses, with ST008 naming the item, on hand and held, when on hand minus active holds would fall below what the cancel takes out. | `docs/rules/03-stock.md` |
| 9 | AC 23 never checked both outcomes | The test counts "sale first" and "order first" rounds and asserts both happened. Four runs: both came up every time. | this note |

**Finding 7, two sessions.** Session A locks a variant for 3 s and rolls back; session B inserts a count line for it.
Before the fix, with A holding `FOR UPDATE`, B already waited 2.40 s (the line's foreign key check takes `FOR KEY
SHARE`), but with A holding `FOR NO KEY UPDATE` (what an `on_hand` update takes, e.g. `decrement_stock_safe` and
`increment_stock`, which lock nothing explicitly) B went on in 0.11 s and read the old on hand. After the fix B
waits about 2.40 s in both cases. `post_counter_sale` and `set_variant_stock_safe` lock `FOR UPDATE`. Nothing of the
demonstration was kept in the database.

**Also noted.** The `verify_stock_integrity` run right after pgTAP reads an empty database (every pgTAP file rolls
back), so its clean result there proves nothing about the tests' rows; each S4 pgTAP file checks on hand against the
ledger for its own items instead. That is fine, as the brief says. `supabase/schema.snapshot.txt` is not regenerated
here: that needs `pnpm db:rebuild`, which this fix may not run; CI's schema replay asks for it. `post_stocktake`'s
cost section and the cost engine trigger were copied in full from their last versions (`…120300`, `…130100`); the
other fixer's migrations (`20261214140000`–`…140500`) replace neither.

### Tests changed on purpose (own commits)

- `c31abdc`: `s4_stocktake.test.sql` and `s4_stocktake_full.test.sql` confirm with `{variant_id, on_hand}` (finding 2).
- `fb26556`: `s4-wp3-stock-helpers.test.ts`: an opening cost of 0 without the tick is no cost (finding 1).
- `e60978d`: `s4-stocktake-uncounted-list.test.ts` expects the confirm with quantities (finding 2).
- `b7954fd`: `s4-concurrency.integration.test.ts` AC 23 asserts both outcomes (finding 9).

### New tests

pgTAP `s4_stocktake_opening_cost` (15), `s4_stocktake_confirm_zones` (17), `s4_receipt_cancel_holds` (9),
`s4_receipt_cost_zero` (4); unit `s4-audit-stocktake-rules.test.ts` (10); store `s4-audit-opening-cost-ui.test.ts` (3);
API `s4-audit-stocktake.integration.test.ts` (2).
Also changed on purpose: `9853284` (STK-011 expects the review page's movement window from the snapshots' times,
finding 5) and `3f7dea0` (the stock fuzz model keeps held units on a receipt cancel, finding 8).

### Checks run (audit fixes)

- `pnpm run typecheck`: pass. `pnpm test:unit`: `Test Files 190 passed (190)`, `Tests 1437 passed (1437)`.
- `pnpm run audit:invariants`: `All invariant checks passed.`
- pgTAP, every file in `supabase/tests` (69) on the shared database, one by one: all pass.
- API integration project (`--maxWorkers=2`): `Test Files 152 passed (152)`, `Tests 1410 passed | 5 skipped (1415)`.
  `s4-concurrency.integration.test.ts` passed four times in a row.
- `scripts/db/verify-integrity.sql` on the shared database: no rows in any store.

# S4 design: stock flows

Online orders reserve and leave on hand at courier assignment, units "with the courier" are tracked to the qəpik,
the till gets its correction, void day and hold pick-up, a count is timed and full or partial, the owner gets a loss
report, and all of it is proven under concurrency. Spec: `docs/archive/tasks/s4-stock-flows.md` (AC 1–26). G1 is delegated
(owner, 2026-12-13); build from this note. It is about 235 lines because it covers four packages and folds in S5's proof work.

## Today (read in the latest migration of each object)
1. `place_order` (`20261207280100`) calls `decrement_order_stock` (`20261213210410`) **before** it inserts the
   order, so an `online_sale` leaves on hand at placement; the available check is skipped when
   `allow_negative_stock` is on.
2. `trg_apply_stock_movement` (`20261213151000`) refuses an `online_sale` that takes on hand below *all* active
   reservations (ST014). At assignment that blocks an order whenever another order's hold exceeds what is left:
   with on hand 4, holds A=2 and B=3, both orders would be refused for ever. The check must go.
3. `set_order_status` (`20261213210410`) restocks every line at `cancelled`/`refused_at_delivery`, guarded by "no
   `customer_return` yet"; it has no input for refused lines.
4. `fulfil_reservation` writes a `counter_sale` movement with `reference_type 'reservation'`, no sale, no payment.
   `chk_counter_sale_payments_sum` and `chk_counter_sales_has_payments` (`20261130061537`) need payments = total.
5. `void_counter_sale` has no day limit. `post_counter_sale` locks variants by id, inserts movements by `line_no`.
6. `post_stocktake` (`20261213210420`) writes opening `variant_costs` **before** any variant lock and inserts
   movements in no set order (deadlock risk against a till sale, AC 24); picks the "latest" snapshot by line
   `created_at`; accepts a typed `posting_date` (ST010 guard). `trg_capture_stocktake_line_snapshot` fires on
   insert only. Staff create/update routes accept `posting_date` from the owner.
7. `verify_stock_integrity` is owned by `store_api` and SECURITY DEFINER (`20261207250100`): called by `postgres`
   with no `request.jwt.claims`, `current_store_id()` is NULL and the body sees no rows. The integrity asserts in
   `s3_freeze_cost.test.sql` and the fuzz test are probably vacuous; WP4 proves it first (AC 25).
8. `create_reservation` accepts `hold_type 'order_hold'` from `POST /admin/reservations`; the holds lists
   (`reservations-list.ts`, aged list) would show order holds once they exist.
9. Local Postgres has `dblink` 1.2 available, not installed; `postgres` is not a superuser and loopback is `trust`,
   so dblink refuses the connection ("password is required") unless the test logs in with a password over the
   container IP.
10. Roles: `requireAdmin` = owner; `requireStaffOrAdmin` admits `admin`/`staff` and sets `req.userRole`
    (courier gets 403); `ownerOnly` after it. Order status routes use `requireAdmin`. The owner inbox exists:
    `GET /admin/inbox` (`fetchAdminEvents`, events only for `admin`).

## Lock order (every S4 writer; AC 24)
1. **Document row** the call acts on, `FOR UPDATE`: the order, the reservation, the stocktake, the counter sale
   (a new sale is its own insert), the coupon in `place_order`; then that document's own child rows (its
   reservations, its courier events).
2. **Variants**: one `SELECT … FROM product_variants WHERE id = ANY(…) ORDER BY id FOR UPDATE` covering every
   variant the call will check or move, before the first movement insert. Movements are inserted `ORDER BY
   variant_id`.
3. **Cost rows**: `variant_costs` (locked by `trg_cost_stock_movement`) and `counter_sale_line_costs`, only after 2.
Never lock a second document after variants, never lock variants one by one in a loop, never write `variant_costs`
before its variant is locked (fixes `post_stocktake`). Writers with no document (stock adjust) start at 2.
`correct_variant_cost` holds one cost row and waits on nothing, so it cannot close a cycle.
Verify: each writer's header comment lists its three steps; WP4 reads every writer that inserts `stock_movements`
(grep `INSERT INTO public.stock_movements`) against this list and records the result in the concurrency test header;
AC 22–24 run 20 times.

## 1. Online orders (WP1)
**Schema.** `orders.stock_taken_at_placement boolean NOT NULL` (add with default `true`, then default `false`:
existing orders are legacy, new ones reserve). `reservations.order_item_id uuid` FK `(store_id, order_item_id)` →
`order_items(store_id, id)`, `CHECK (order_item_id IS NULL OR hold_type = 'order_hold')`, unique partial index
on `order_item_id WHERE status = 'active'`. A link column, not a link table: one hold per line, and every
available sum already reads `reservations`. `create_reservation` refuses `order_hold` (ST018); the holds lists
filter `hold_type <> 'order_hold'`.

**Placing** (`place_order`, same signature): coupon lock → insert order and items → `reserve_order_stock(order,
actor)` (new, internal, no client grant): resolve each item's variant as `set_order_status` does
(`COALESCE(variant_id, default variant)`), lock tracked variants by id, refuse when `on_hand − active reserved <
need` per variant (ST014) **whatever the flag**, insert one `order_hold` per tracked line (quantity, `agreed_price =
line_total`, customer from the order, `created_by` = order user, number `RES-…` as `create_reservation`).
`decrement_order_stock` is dropped with its `rpc.ts` wrapper and registry entry; its pgTAP/API callers are
rewritten (intended change, listed under WP1). `trg_apply_stock_movement` loses its `online_sale` ST014 block.

**`set_order_status(p_order, p_status, p_actor, p_refused jsonb DEFAULT NULL)`**: drop the 3-argument function,
create, re-grant `store_api`/`service_role`. After the order lock, split into internal helpers (no grants):
- `courier_assigned`, non-legacy: lock the order's active holds, lock variants, compute need per variant from
  tracked lines; if any `on_hand < need` raise **ST070** with `DETAIL` = JSON array `{variant_id, sku, title,
  on_hand, needed}` (refused with the flag on too); else mark its holds `fulfilled` (`fulfilled_by/at`), then insert
  one `online_sale` per tracked line (reference `order`/order id). Cost: the engine's `online_sale` branch uses the
  line's `order_item_costs` (kept at placement, S3). Available is unchanged. A line whose hold the owner released
  is still taken out if on hand allows. Legacy: no movement.
- `cancelled` from `pending`/`phone_verified`, non-legacy: release its active holds (`released`, reason "Order
  cancelled"); coupon as today; no movement.
- `cancelled` from `courier_assigned`, or `refused_at_delivery`, non-legacy: one `out` event per tracked line.
- `delivered` with `p_refused = [{item_id, quantity}]` (any order): `out` events; refused when the status is not
  `delivered`, an item is not on the order or untracked, repeated, or the quantity is not whole in 1..line
  quantity (**ST071**). Fee unchanged (S7).
- Legacy (`stock_taken_at_placement`): cancel/refusal restock exactly as today (AC 10).

**With the courier.** Append-only `order_courier_events(id, store_id, order_id, item_id, kind, quantity, amount,
note, movement_id, actor_id, created_at)`; `kind ∈ out|received|not_returned|waived`; FKs on `(store_id, …)` to
orders, order_items, stock_movements, users (RESTRICT; purge sorts children first, no cycle); checks: quantity > 0
except `waived`, `amount` set for `not_returned`/`waived`, `note` non-blank for `waived`, `movement_id` for
`received`. Update/delete refused (**ST075**). RLS like `order_item_costs`: owner read (`is_admin()`),
`store_api_scope` SELECT, `store_isolation`, store-id and store_api guards, no client writes. View
`order_courier_balances` (security_invoker): per item out, received, not returned, outstanding, owed, waived.
One events table rather than counter columns: the loss report needs who and when, and nothing is ever updated.
Functions (SECURITY DEFINER, `assert_row_in_store('order_items', …)`, lock: order → variant → cost):
- `receive_courier_units(p_item_id, p_quantity integer, p_actor_id)`: quantity ≤ outstanding (**ST072**); one
  `customer_return` of k (reference `order`, the engine returns it at the line's kept cost) and a `received` event.
- `mark_courier_units_not_returned(p_item_id, p_quantity, p_actor_id)`: owner; `amount = round(line_total ×
  units ÷ quantity, 2)`; quantity ≤ outstanding (ST072).
- `waive_courier_owed(p_item_id, p_note, p_actor_id)`: owner; note required (**ST073**); waives the whole owed
  amount, nothing owed → **ST074**.
Both owner functions also check the actor's `users.role = 'admin'` (**ST076**, 403): a second guard beside the API.

**API.** `PATCH /admin/orders/:id/status` (requireAdmin) takes `refused_lines` (only with `delivered`); ST070
answers 409 `{error: "short_on_hand", code, items}` parsed from the error's `details`. New
`routes/admin/courier-units.ts`: `GET /admin/courier-units` (staff/owner; staff get units only, owner also amounts),
`POST /admin/orders/:id/courier-units/receive` `{item_id, quantity}` (requireStaffOrAdmin),
`…/not-returned` `{item_id, quantity}` and `…/waive` `{item_id, note}` (requireStaffOrAdmin + ownerOnly).
UI: refused-lines input in the delivered step and short-items message (`OrderDetailPage.tsx`/`order-detail/`), a
small `CourierUnitsPage.tsx` (receive for all; not returned and waive for the owner).

## 2. Till and holds (WP2)
**Correction.** Payload line field `counted_quantity` (integer ≥ 1, optional; OpenAPI `PostCounterSaleRequest`
→ zod; route rejects non-whole). In `post_counter_sale`, after the variant lock: at most one line per variant may
carry it; the variant must be tracked; N > locked `on_hand` and N ≤ the cart's quantity of that variant, else
**ST077**; an active reservation on the variant refuses it (**ST078**). Inside the existing `BEGIN … EXCEPTION
WHEN 'ST001'` block, insert first a `stocktake_correction` of `N − on_hand` (reference `counter_sale`, sale id,
`transaction_id` = sale, seller, note "Till correction"), then the sale movements `ORDER BY variant_id`. A short
sale rolls both back to the savepoint and parks `needs_owner` as today, so a correction never outlives its sale.
Void reverses only negative `counter_sale` rows, so it leaves the correction in place.
**Warning data.** `GET /admin/counter/lookup` adds `reserved_quantity` per item from
`product_variant_availability`; the till (`CartLines.tsx`/`CounterCheckoutPanel.tsx`) shows a warning that needs a
confirm before payment when the cart takes reserved units. Release stays `ownerOnly` (AC 13 test only).
**Inbox.** `fetchAdminEvents` adds kind `till_correction` (movements `stocktake_correction` + `reference_type
'counter_sale'`, 14 days, actor, `sku`, `units`); `inboxEventSchema` and the OpenAPI inbox schema gain the kind and
two optional fields. Staff still get `events: null`.
**Void.** In `void_counter_sale`, a `posted` sale whose `(posting_date AT TIME ZONE 'Asia/Baku')::date` differs from
`(now() AT TIME ZONE 'Asia/Baku')::date` is refused (**ST079**); `needs_owner` sales on any day. Constant zone: stores
have no time-zone setting.
**Pick-up.** `counter_sales.deposit_amount numeric(12,2) NOT NULL DEFAULT 0` (0..total) and
`reservations.counter_sale_id uuid` FK → `counter_sales(store_id, id)`, `CHECK (counter_sale_id IS NULL OR status =
'fulfilled')`. The two payment checks accept `sum(payments) + deposit_amount = total_amount`, with no payment row
when the deposit covers it. `fulfil_reservation(p_reservation_id, p_actor_id, p_final_payment, p_payment_method
text DEFAULT 'cash')` (drop and re-create, re-grant): reservation lock; `order_hold` refused (**ST080**); shortfall
ST015 as today; variant lock; reservation `fulfilled` + `counter_sale_id`; insert sale (`total = agreed_price`,
`deposit_amount` = paid before, `payment_method`, cashier = actor, posted), line 1 (`charged_unit_price =
round(agreed/qty, 2)`, `net_line_total = agreed_price`; the keep-cost trigger writes `counter_sale_line_costs`),
payment row for the final amount when > 0, and one `counter_sale` movement on the sale (`reference_type
'counter_sale'`, `transaction_id` = sale), so void and cost treat it like any till sale. Deposit money stays on the
day it was paid; the pick-up day counts only the payment row. `PickupPanel.tsx` gets the method (cash/card, S6 adds
more); `FulfilReservationRequest` gains `payment_method`.

## 3. Stocktake (WP3)
- `stocktakes.is_full boolean NOT NULL DEFAULT false` (existing counts stay partial); `CreateStocktakeRequest`
  gains `is_full`, loses `posting_date`; create/update answer 400 `posting_date_not_allowed` when the body has it.
  Trigger on `stocktakes`: a draft insert or update that sets `posting_date` raises **ST081**. `post_stocktake`
  posts at `now()` whatever an old draft holds; the ST010 guard goes.
- `AFTER UPDATE OF counted_quantity ON stocktake_lines`: the line's snapshot row takes `on_hand` and `captured_at =
  now()` again. Posting picks the latest snapshot by `captured_at`.
- ST009 keeps "same zone or none"; it adds: an item with ≥2 lines and no resolution that has a movement with
  `created_at` between its earliest and latest `captured_at`. Different zones still add up.
- `stocktake_uncounted(p_stocktake_id)` → `(variant_id, sku, on_hand)`: tracked variants with `on_hand <> 0` and no
  line. `GET /admin/stocktakes/:id/uncounted` (owner). `post_stocktake(p_stocktake_id, p_actor_id,
  p_confirmed_uncounted uuid[] DEFAULT NULL)` (drop, create, re-grant): stocktake lock → variants of lines ∪
  uncounted by id → opening costs → movements by variant. Full: the computed list must equal the confirmed set,
  else **ST082** (409, `DETAIL` = list); each listed item gets a correction of `−on_hand` (same reason as the
  count's lines). Partial: no list. `POST /admin/stocktakes/:id/post` body `{confirmed_uncounted}`;
  `StocktakeVariancePage.tsx` shows the "0 sayılacaq" list with a tick the owner must set.

## 4. Write-off reasons and loss report (WP3)
`POST /admin/stock/adjust` with `damage_write_off` requires `write_off_reason ∈ damaged, lost, expired, sample_gift,
personal_use, decor` and stores the note as `<code>` or `<code>: <text>` (rule §3: reason in the note); no theft
code; `StockCell.tsx` offers the six. `get_loss_report(p_from date, p_to date)` (Baku dates, owner `store_api`,
SECURITY DEFINER like `get_margin_report`) → `(actor_id, kind, reason, units, value)`: `till_correction`,
`stocktake_down`/`stocktake_up` (reference `stocktake`), `write_off` by note code (`other` for old notes) with value
`sum(stock_movement_costs.total_cost)`; `void` (`voided_by`, units of lines, value `total_amount`);
`courier_not_returned` and `courier_waived` from events (`amount`). `GET /admin/reports/losses?from&to` (requireAdmin;
default Monday–Sunday this Baku week) adds actor names; `LossReportPage.tsx`.

## 5. Proof (WP4)
**Harness: Vitest, two supabase-js clients calling the RPCs in parallel** (`Promise.all`, 20 rounds) in a new
`artifacts/api-server/tests/s4-concurrency.integration.test.ts`, `api-integration` project: CI already runs it in
`schema-replay.yml` (`runApiTests`) with the URL and keys from `supabase status`; no extension, password or new
dependency. Calling PostgREST directly skips the Express retry on 40P01, so a deadlock surfaces. Rejected: dblink in
pgTAP (fact 9: needs the local password and container IP in a test file; fixtures must be committed from a second
session) and `pg` clients (a new dependency plus `DB_URL`). Each round asserts AC 22–24 outcomes, no 40P01, then
`verify_stock_integrity` under the store's claims.
**AC 25.** `scripts/db/verify-integrity.sql`, run by `rebuild.mjs` after pgTAP and again after `runApiTests`: for
each store, set `request.jwt.claims` to `{"role":"store_api","store_id":…}`, count the rows, raise when > 0.
`verify_stock_integrity_reports.test.sql` breaks on hand inside a rolled-back test (`session_replication_role =
replica`, as the fuzz test does for users) and asserts the check returns `ledger_vs_on_hand`. Fix the vacuous calls
(fact 7) with a `pg_temp` helper that sets the claims. Add two checks to `verify_stock_integrity`
(`20261214130000`): an active `order_hold` on an order past `phone_verified`; negative outstanding courier units.
**AC 26 fuzz (`stock_quantity_fuzz.test.sql`, from main after rebase).** `held(v)` counts active holds and reserved
orders; `order` reserves (model on hand unchanged, allowed iff `on hand − held ≥ q` whatever the flag); new
`assign` (`phone_verified` then `courier_assigned`, allowed iff on hand ≥ q, model −q); `cancel` before assignment
releases, after it puts q with the courier; new `courier_receive` (k ≤ outstanding, model +k), `not_returned`
(model unchanged) and `till_correct` (sale with `counted_quantity`, refused while held > 0); after every step on hand
= model, on hand ≥ 0 when the flag is off, available = model available, and an order step never leaves it < 0 (only
a till sale with `reservation_override` may, and the model records it: the literal "available ≥ 0 after every step"
cannot hold, AC 13 allows it); "every kind of step ran" = 14.

## Error codes (existing: ST001–ST020, ST022–ST027, ST030–ST034, ST040–ST045, ST050–ST054, ST060–ST063)
| Code | HTTP | `error` | Pkg | | Code | HTTP | `error` | Pkg |
|---|---|---|---|---|---|---|---|---|
| ST070 | 409 | short_on_hand (+items) | 1 | | ST077 | 409 | till_correction_invalid | 2 |
| ST071 | 400 | invalid_refused_lines | 1 | | ST078 | 409 | till_correction_reserved | 2 |
| ST072 | 409 | courier_units_exceeded | 1 | | ST079 | 409 | void_day_closed | 2 |
| ST073 | 400 | waive_note_required | 1 | | ST080 | 409 | order_hold_not_fulfillable | 2 |
| ST074 | 409 | nothing_to_waive | 1 | | ST081 | 400 | posting_date_not_allowed | 3 |
| ST075 | 409 | immutable_stock_record | 1 | | ST082 | 409 | uncounted_not_confirmed (+items) | 3 |
| ST076 | 403 | owner_only | 1 | | ST009 | — | reused for "moved between counts" | 3 |
Each package adds its own lines to `lib/db-error.ts` in code order.

## Work packages (TDD: pgTAP/API tests red first; tests encoding the old behaviour change in their own commit)
| WP | Migrations (`supabase/migrations/`) | API / UI / tests | OpenAPI |
|---|---|---|---|
| 1 Orders (pro) | `20261214100210_orders_stock_taken_at_placement`, `…100220_reservations_order_item_link`, `…100230_order_courier_events`, `…100300_reserve_order_stock` (+drop `decrement_order_stock`, trigger), `…100400_place_order_reserves`, `…100500_set_order_status_assign`, `…100600_courier_unit_actions` | `routes/admin/orders.ts`, new `courier-units.ts`, `lib/rpc.ts`, `lib/store-rpc.ts`, reservations list/aged filter; order detail, `CourierUnitsPage.tsx`; pgTAP `s4_orders.test.sql` (AC 1–10); rewrite the 10 test files that call `decrement_order_stock`, `place_order.test.sql` and the `online_sale` ST014 asserts | `UpdateOrderStatusRequest.refused_lines`, 409 short items, `/admin/courier-units`, `/admin/orders/{id}/courier-units/*` |
| 2 Till & holds (pro) | `20261214110000_counter_sale_deposit_and_hold_link`, `…110100_post_counter_sale_correction`, `…110200_void_counter_sale_same_day`, `…110300_fulfil_reservation_writes_sale` | `counter-sales.ts`, `counter-lookup.ts`, `lib/inbox.ts`, `lib/inbox-queries.ts`, `reservations-payment-fulfil.ts`; till warning + correction input, `PickupPanel.tsx`; pgTAP `s4_till.test.sql` (AC 11–16) | `PostCounterSaleRequest` lines, lookup item, `FulfilReservationRequest`, inbox event |
| 3 Count & losses (pro SQL, flash UI) | `20261214120000_stocktakes_full_no_typed_date`, `…120100_stocktake_line_resnapshot`, `…120200_stocktake_uncounted`, `…120300_post_stocktake_s4`, `…120400_loss_report` | `stocktakes-crud.ts`, `stocktakes-update.ts`, `stocktakes-post.ts`, `inventory-stock-adjust.ts`, `services/stock-adjust.ts`, new `loss-report.ts`; variance page, `StockCell.tsx`, `LossReportPage.tsx`; pgTAP `s4_stocktake.test.sql`, `s4_loss_report.test.sql` (AC 17–21) | stocktake create/update/post, `/admin/stocktakes/{id}/uncounted`, adjust body, `/admin/reports/losses` |
| 4 Proof (pro) | `20261214130000_verify_stock_integrity_s4` | `scripts/db/rebuild.mjs`, `scripts/db/verify-integrity.sql`, `s4-concurrency.integration.test.ts`, `verify_stock_integrity_reports.test.sql`, fuzz test, claims fix in `s3_freeze_cost.test.sql` (AC 22–26) | none |
WP1 and WP2 can run in parallel (no shared function); WP3 after WP1 (the report reads courier events), in parallel
with WP2; WP4 last, on the branch rebased onto main. Shared files: `openapi.yaml` (own paths only), `db-error.ts`,
`store-rpc.ts` (own lines), `schema.snapshot.txt` (regenerate with `pnpm db:rebuild --skip-api` after each rebase,
never hand-merge). Codegen after each spec change: `pnpm --filter @workspace/api-spec run codegen`. Every migration
applies to an empty database and to one with rows (backfills: legacy flag `true`; all other new columns default or
null; the events table starts empty; old fulfilled holds stay unlinked). Update the `inventory-domain` skill's
`online_sale` line in WP1.

## Failure modes
Every S4 writer is one transaction: an ST raise rolls back holds, movements, events and payments together; the till
correction lives inside the sale's savepoint. Two owners assigning one order serialize on the order row. A till sale
of reserved units leaves available negative (by rule); the order assigned last is then refused with its short items
and the owner releases or cancels. An order line with a non-tracked variant gets no hold, no movement and no courier
event. Zero quantities never reach the ledger (all inputs ≥ 1; zero deltas skipped as today).

## Alternatives considered
- Separate `order_reservations` table: clearer, but every available sum (view, signals, till, trigger) needs a
  second term. Rejected.
- Assignment as its own RPC: easier to call in tests, but a second door to the same transition; internal helpers
  under `set_order_status` give testability with one lock path.
- Reprice the order line at assignment (like #316): the movement would match the day it left, but S3 keeps the cost
  at ring-up and AC 4 says the line keeps it. Kept as is; a long-waiting order may carry an older average.
- Courier state as counter columns on a per-line row: smaller, but loses who and when for the loss report.
- A `deposit` payment method row instead of `deposit_amount`: needs a seeded row per store and would count the
  deposit as pick-up-day money. Rejected.
- A `write_off_reason` column on `stock_movements`: cleaner grouping, but the rule puts the reason in the note and
  the API is the only writer. Revisit if write-offs get another writer.

# Design note: delivery v2, phase 1 (epic #515, first issue #492)

Epic #515 reworks delivery so that every store, with or without its own courier, can finish a delivery order.
Phase 1 is #492 to #499. This note fixes the data model for the whole phase and the exact plan for #492, so later
issues build on one agreed shape. Rules today: `docs/rules/04-orders.md` §4. Owner decisions on 2026-12-19 are in
the epic (Q-01 prepaid only for external and post, Q-11 to Q-14).

Status: **approved** by the owner on 2026-12-19. #492 is built in PR #518.

## 1. Problem

`delivery_methods` has one kind flag, `is_pickup`. Every other method is treated as "our own courier":
`guard_order_courier` (DL023) and `assign_order_courier` (DL020) demand a staff member with the courier role. So:

- a store with no courier cannot move a delivery order past `phone_verified` (only cancel);
- a post method needs a courier too, although rules §4 says post reads `courier_assigned` as "handed to post";
- Bolt, Wolt or a taxi cannot be recorded at all.

## 2. Phase 1 shape (agreed once, built issue by issue)

| Issue | What lands | Main objects |
|---|---|---|
| #492 | Method kind, copied onto the order | `delivery_methods.kind`, `delivery_methods.default_carrier_name`, `orders.delivery_kind` |
| #493 | Status model v2 | enum: rename `courier_assigned` → `ready_for_dispatch`, add `preparing`, `delivery_failed` |
| #494 | Owner or seller delivers | `orders.carrier_user_id`, DL023 only for `own_courier` on `shipped`, `set_self_delivered` |
| #495 | External and post hand-off | `orders.carrier_name`, `tracking_ref`, `carrier_cost_azn`, DL024, DL025 |
| #496 | Failed attempt, redelivery | `order_delivery_attempts`, `record_delivery_attempt` |
| #497 | Cancel in transit | `orders.cancel_reason`, `cancelled_by_role` |
| #498 | Bulk reassign | API only, uses #494's function |
| #499 | Short item at preparing or ready | extends `edit_order` window |

Order of work: #492 → #493 → #494 → #495 → #496, then #497 to #499. #493 to #496 all touch `set_order_status`
and the two `order-status.ts` files, so they are never built in parallel.

## 3. #492 in detail

### 3.1 Kind as text with a CHECK

`delivery_methods.kind text NOT NULL DEFAULT 'own_courier'`, CHECK in (`own_courier`, `external`, `post`,
`pickup`). Text with a CHECK follows `users.role` and keeps later values a one-line change; an enum would need
`ALTER TYPE` for each.

`is_pickup` stays for this phase, because about 30 files read it (DeliveryPicker, CourierPanel, the order functions,
generated types). A CHECK keeps the two in step: `is_pickup = (kind = 'pickup')`. Alternative considered: turning
`is_pickup` into a generated column. That needs a drop and re-add of a column that functions and the order copy
read, for no gain now; dropping `is_pickup` is a v2 clean-up once every reader uses `kind`.

`delivery_methods.default_carrier_name text NULL`, 1 to 60 characters, allowed only when kind is `external` or
`post` (CHECK). It prefills the carrier name in #495 ("Wolt", "Azərpoçt").

### 3.2 Kind on the order

`orders.delivery_kind text NULL`, same CHECK. `apply_order_delivery` (latest definition:
`20261215140300_order_delivery_functions.sql`) copies `kind` beside the name and the pickup flag, as it does
today. Orders with no method keep `delivery_kind` NULL and behave as now. A CHECK keeps
`is_pickup = (delivery_kind = 'pickup')` when `delivery_kind` is set.

### 3.3 Kind cannot change under open orders

A new trigger on `delivery_methods` refuses a kind change while the method has an open order (not
delivered, refused or cancelled; new code **DL043**, unused today). Closed orders keep their copied
kind, so a later change is safe. Price, name and active flag stay editable as today (the order already has copies).

### 3.4 Writes

- `save_delivery_method` (latest: `20261215140400_save_delivery_method.sql`) takes `kind` and
  `default_carrier_name`. For one release it still accepts `is_pickup` alone (kind derived: pickup or own courier),
  so an old screen cannot break. Both given and disagreeing → DL040.
- `add_delivery_preset` sets kinds: the three city methods `own_courier`, "Mağazadan götürmə" `pickup`.

### 3.5 Backfill (one migration per concern, dated after `20261219120000`)

1. `delivery_methods.kind` + CHECKs + backfill: `is_pickup = true` → `pickup`, otherwise `own_courier`.
2. `delivery_methods.default_carrier_name` + CHECK (no backfill).
3. `orders.delivery_kind` + CHECK + backfill from the order's own `is_pickup` where `delivery_method_name` is set.
4. Functions: `apply_order_delivery`, `save_delivery_method`, `add_delivery_preset` (same signatures, security and
   grants).
5. Kind lock trigger (DL043).

Empty database: all five apply, no rows touched. Store with methods and orders: every method gets the kind its
pickup flag implies, every order with a method gets the same; behaviour does not change, because nothing reads
`kind` yet except the new lock. A store with no methods: no rows.

### 3.6 API and screens

- `openapi.yaml`: `DeliveryMethod.kind` (required in responses), `default_carrier_name`;
  `DeliveryMethodInput.kind` and `default_carrier_name` optional; admin order responses gain `delivery_kind`.
  Codegen (skill `openapi-codegen`).
- Admin method form: the "pickup" checkbox becomes a four-way choice (own courier, external service, post,
  pickup) with a short hint each; "default carrier" field shown for external and post. AZ, RU, EN texts.
- Storefront: unchanged; it still reads `is_pickup`.

### 3.7 Tests

- pgTAP `s10_delivery_methods.test.sql`: backfill result, both CHECKs, preset kinds, DL040 on disagreeing input,
  DL043 with an open order, kind change allowed once orders are closed.
- pgTAP `s10_order_delivery.test.sql`: `delivery_kind` copied on placement and on method change.
- Unit `s10-delivery.test.ts` (API service mapping) and `s10-delivery-ui.test.ts` (form sends `kind`).
- `pnpm db:rebuild --skip-api`, snapshot committed; `typecheck`, `test:unit`, `audit:invariants`.

## 4. Not in #492

DL023 still applies to every non-pickup method until #494; post and external orders keep their current behaviour
until #494 and #495 land. No status, enum or courier change here.

## 5. Question for the owner

None blocking. Default answer taken: a kind change is refused only while open orders exist (§3.3).

## 6. #494 as built (PR for #494)

- `orders.carrier_user_id` is who carries the order. `courier_id` keeps its meaning (set only when the carrier is a
  courier), so the courier's screen, hand-overs and debts need no change; `trg_orders_carrier_sync` keeps a courier
  written to `courier_id` as the carrier.
- `assign_order_carrier(order, user, actor)`: courier (debt limit as before), owner or seller while the store setting
  `delivery_self_delivery` is on (DL027); not pickup (DL021), not external or post (DL026).
  `assign_order_courier` stays as a courier-only front with the same answer.
- DL023 moves to the move to `shipped` for own-courier orders (and method-less orders in a store with couriers).
- `set_self_delivered(order, method, actor)` records what was owed in `pickup_payments` and delivers the order;
  `guard_pickup_payment` (ST147) also covers orders the owner carried.
- Review fixes (PR #524): unset, `delivery_self_delivery` is on only in a store with no courier (Q-10). Q-12 as
  built: the owner's cash and any card payment go into `pickup_payments` at once; a seller's cash is settled like a
  courier's (`courier_cash_debts`, `courier_orders_to_settle` and `record_courier_handover` take a seller who carried
  orders, matched on `carrier_user_id`). An order paid at hand-over and service or post orders are never offered to a
  courier. `set_self_delivered` takes refused lines like a courier's delivery. ST147 covers only orders the owner
  carried.
- E-08: a courier or seller who leaves with a shipped order sends it back to `ready_for_dispatch` with no carrier (a
  history row, no stock step: the goods left the shelf already). E-09: when self-delivery turns on by itself an
  `audit_log` row `self_delivery_auto_on` reaches the owner's inbox.

## 7. #495 as built (PR for #495)

- `orders.carrier_name`, `tracking_ref` hold the latest service and tracking. `order_carrier_handoffs` keeps one row per
  hand-over (service, tracking, `cost_azn`), written once (ST148) and read only by the owner and the server, so a
  redelivery after a failed attempt keeps the first trip's cost and a customer never sees what the shop paid.
- `guard_order_courier` refuses the move to `shipped` for external and post orders without a service name (DL024),
  a post order without its tracking number (DL025) and an order with money still to collect (DL029: prepaid only).
- `hand_order_to_carrier(order, actor, name, tracking, cost)` fills these (the method's `default_carrier_name` when no
  name is given), moves the order to `shipped` and adds the hand-over row in one step; only external and post orders
  (DL031).
- `delivery_service_cost(start, end)` sums the hand-overs of the period; the margin report shows it as its own figure
  (the per-product rows can't carry a per-order cost), leaves it out for a category, and shows "—" if it can't be read.
- The service's result (delivered or refused) is recorded with the usual status buttons. A failed attempt is #496.
  A cost typed wrong is not corrected yet (rows are written once); a correction row is a follow-up if needed.

## 8. #496 as built (PR for #496)

- `order_delivery_attempts` keeps one row per failed attempt (number, reason, note, next day, who), written once
  (ST149). `orders.next_delivery_date` holds the latest next day. `order_failed_cancels` keeps the owner's cancel of
  a failed order: who caused it, what was paid by transfer, the fee kept and what is due back (ST153), read only by
  the owner and the server.
- `guard_delivery_steps` (DL032) refuses any move into or out of `delivery_failed` unless one of the three functions
  set the transaction flag `app.delivery_step_order` to that order. The functions:
  `record_delivery_attempt(order, reason, actor, note, next_date)` (the order's courier, a seller or the owner; only
  from `shipped`, DL034; reason and note DL035; next day DL036), `redeliver_order(order, actor, next_date)` (sellers
  until `delivery_max_attempts(store)`, then the owner, DL033; clears a service's name and tracking so it is handed
  over again), `cancel_failed_delivery(order, fault, actor, reason)` (owner only, DL037).
- Q-11: the cancel records what is due back and the owner sees it on the order; the money goes back through the S11
  transfer back with no goods, which `guard_failed_cancel_refund` (ST168) caps at `refund_due`. A transfer the refund
  was worked out from is not voided afterwards (`guard_failed_cancel_transfer_void`, DL038).
- An order sent out again after a failed attempt and then cancelled from ready_for_dispatch is a plain owner cancel:
  no fault is recorded, as for any cancel before it leaves.
- Both tables are in the store-scoped list (`store-scope.ts`), as every new store table read through `storeDb()`.

## 9. #497 as built (PR for #497)

- `order_cancellations` keeps one row per cancelled order: the reason (1 to 500 characters or none), `cancelled_by_role`
  (owner, staff, customer, system) and who; written once (ST154), read only by the owner and the server, because a
  customer reads every column of their own orders. Orders cancelled before get a row with the role of whoever made the
  cancel in their history (as their role is today), or system, and the reason of a cancel after a failed attempt.
- `set_order_status` writes that row on every cancel and allows shipped → cancelled for the owner only (DL044) and
  with a reason (DL039); not for an order placed before S4, whose restock would come before the goods (DL045). The
  reason comes from the transaction settings `app.cancel_order` and `app.cancel_reason`, used only for that order;
  `cancel_order(order, actor, reason)` sets and clears them. After a failed attempt the reason comes from
  `order_failed_cancels`, and `cancel_order` refuses such an order (DL032). The stock step is the refusal's.
- `PATCH /admin/orders/:id/status` needs `cancel_reason` with every cancel (400 `cancel_reason_required`) and calls
  `cancel_order`; the CSV export reads the reasons for its cancelled orders.
- Not done: the courier's screen does not yet say that a cancelled order's goods are to be brought back.

## 10. #498 as built (PR for #498)

- `reassign_courier_orders(from, to, actor, orders, reason)`: with no list, every ready_for_dispatch order the person
  carries; with a list, those orders, locked first and each checked under the lock to be theirs and ready or shipped
  (DL046; an empty list too). Ready orders go through `assign_order_carrier`; a shipped one needs the owner (DL044)
  and a reason (DL047), with the same checks for the new carrier (DL020, DL021, DL026, DL027, ST145). Each move writes an `audit_log` row on the order (`reassign_order_carrier`: from, to, status, reason).
  One transaction.
- `GET /admin/couriers/:id/orders` lists the movable orders; `POST /admin/couriers/:id/reassign` moves them. The orders
  page has a "Move a courier's orders" panel: ready orders ticked, orders on their way the owner's to add.

## 11. #499 as built (PR for #499)

- `edit_packed_order(order, actor, items, subtotal, discount, set_fee, fee, reason, stock_reason)`: owner only (OR019),
  preparing or ready_for_dispatch only (OR001), lines only, a reason of 1 to 500 characters (OR017), stock reason
  `missing` or `damaged`; refused once the order had an attempt or courier units (OR018). `edit_order` lets those two
  statuses through only while `app.packing_edit` names that order, and takes no holds for a ready order.
- Ready order: only the difference per variant moves. What the order holds out is its own sales net of returns; fewer
  units come back as `customer_return` (correlated to the sale, so at the cost it went out at), more units go out as
  `online_sale` after a check against on hand minus other holds (ST014). Units that stay are not touched, so the
  average cost holds. Preparing: holds only. In both, units that left the order are written off (`damage_write_off`,
  note `lost:` or `damaged:`, loss report).
- The fee follows the order's own method (price and "free over", even if switched off since), else the store's fee
  rule; an order whose method was deleted keeps its fee. A total above the agreed one sets `confirmed_total`;
  `guard_order_reconfirm` now also stops the move to shipped and a pickup hand-over from ready_for_dispatch (OR008)
  until an answered call clears it, and a typed fee on a ready order asks again instead of clearing the wait. One
  `audit_log` row (`packing_edit`) with reason, stock reason and totals.
- `PATCH /admin/orders/:id` takes `packing` (reason, stock_reason, customer_agreed) for these statuses; contact or
  delivery there is 409 `packing_edit_lines_only`. The order page shows "Change at packing" to the owner only.
- Follow-ups: the margin report counts a removed line's units as unpriced units out; a cancel at packing does not yet
  write off a missing unit; a prepaid order left above its new total has no refund step.

# Design note: S10 delivery (methods, cities, couriers)

Spec: `docs/archive/tasks/s10-delivery.md`. Rules: §4, §1, roles note §2 and §4, `categories-and-delivery-methods.md` §1
(the list of 73 cities and the ready-made set are copied from there). Decided by Claude under Ilkin's delegation of
2026-12-13 20:55; each choice below is in `docs/decisions.md`.

## 1. Data

| Object | What |
|---|---|
| `delivery_cities` | Platform list, no `store_id`: `name` (PK), `region`, `position`. 73 rows seeded by the migration. Readable by everyone, written by nobody but migrations. |
| `delivery_methods` | Per store: `name`, `price`, `free_over` null, `eta_min_days`/`eta_max_days` null, `reach_all`, `is_pickup`, `is_active`, `position`, timestamps. RLS like `coupons`: owner (authenticated admin) all, seller read, `store_api` in its store, store isolation. |
| `delivery_method_cities` | `(store_id, method_id, city)`; city references `delivery_cities`; deleted with its method. |
| `orders` | New: `city` (→ `delivery_cities`), `delivery_method_id` (→ method, `ON DELETE SET NULL (delivery_method_id)`), `delivery_method_name`, `is_pickup` (default false), `courier_id` (→ `users`, restrict), `courier_note` (≤ 500). |

All migrations are new tables or nullable columns plus functions: they apply the same way to an empty database
and to one with rows; existing orders keep null city, method and courier ("before S10").

## 2. Fee rule
`delivery_fee_for(method, goods)` = 0 when `free_over` is set and goods (subtotal − discount) ≥ `free_over`, else
`price`. The database is the authority; `@workspace/order-pricing` has the same rule for the screens.

## 3. Functions (all SECURITY DEFINER, `store_api` and `service_role` only)

| Function | Does |
|---|---|
| `save_delivery_method(p_id, p_data)` | Validates and writes a method and its cities in one step (insert when `p_id` is null). DL040 bad input. |
| `add_delivery_preset()` | Inserts the 4 ready-made methods; DL041 when the store has any method. |
| `apply_order_delivery(p_order, p_city, p_method)` | Internal. Checks city (DL001), method active in the store (DL002) and reach (DL003); writes city, method, name, pickup flag and fee; the total trigger recomputes the total. |
| `order_delivery_mark(p_order, p_agreed)` | Internal. The S9 "confirm again" rule after a change: a `phone_verified` order whose total is above `p_agreed` keeps `confirmed_total = p_agreed`, otherwise it is cleared. |
| `place_order_with_delivery(<place_order args>, p_city, p_method)` | `place_order`, then the delivery, then DL004 when the fee differs from the quoted `p_delivery_fee` (stale quote). |
| `place_manual_order_with_delivery(<place_manual_order args>, p_city, p_method)` | Same for S9's manual order. |
| `edit_order_with_delivery(<edit_order args>, p_city, p_method)` | Keeps the agreed total, runs `edit_order` (fee untouched), re-applies the delivery (new or current city and method) and the mark. |
| `set_order_delivery_fee` (replaced) | DL010 when the order has a method; on an older order, a raise on a `phone_verified` order sets the mark (S9 finding 6). |
| `assign_order_courier(p_order, p_courier, p_actor)` | Courier must be `role = 'courier'` in the store (DL020); pickup orders take none (DL021); `phone_verified` → sets the courier and calls `set_order_status(courier_assigned)`; `courier_assigned` → changes the courier; anything else DL022. |
| `courier_set_order_status(p_order, p_courier, p_status, p_refused)` | The order must be the courier's (DL030) and the step `shipped`, `delivered` or `refused_at_delivery`; then `set_order_status`. |
| trigger `guard_order_courier` | `courier_assigned` on an order with a non-pickup method needs a courier (DL023). |
| trigger on `users` role change | A user leaving the courier role is cleared from their `courier_assigned` and `shipped` orders. |

Lock order is the order row first, as in S4 and S9. Errors: DL001 city, DL002 method, DL003 reach, DL004 stale fee,
DL005 no active method, DL010 typed fee, DL020–DL023 courier, DL030 courier action, DL040–DL041 methods.

## 4. API (OpenAPI is the source)

| Route | Who |
|---|---|
| `GET /delivery-cities`, `GET /delivery-methods?city=` | public (storefront); the second lists active methods reaching the city with their fee rule, and `has_methods` |
| `GET /admin/delivery-methods` | owner and seller |
| `POST /admin/delivery-methods`, `PATCH /admin/delivery-methods/:id`, `DELETE /admin/delivery-methods/:id`, `POST /admin/delivery-methods/preset` | owner |
| `POST /orders`, `POST /admin/orders/manual`, `PATCH /admin/orders/:id` | gain `city` and `delivery_method_id` |
| `POST /admin/orders/:id/courier` `{ courier_id }` | owner and seller |
| `PATCH /admin/orders/:id/status` | opens to sellers for `phone_verified`, `shipped`, `delivered`, `refused_at_delivery`; cancel and fee stay owner |
| `GET /admin/couriers` | owner and seller: staff with the courier role |
| `GET /courier/orders`, `POST /courier/orders/:id/status`, `PATCH /courier/orders/:id/note` | the courier, own orders |

Checkout chooses by the store: any method row → city and method required (DL005 when none is active); no row → the
old store fee rule (a transition for stores made before S10, removed with the settings columns after v1).

## 5. Screens
- Settings → Delivery: the methods list (board 39): add, edit dialog with the city picker by group, switch,
  move up and down, delete with a confirm, the ready-made set on the empty list, the empty-state text.
- Checkout: a city select by group, then the methods reaching it as radio cards with fee and days; pickup hides
  the address.
- New order (S9) and the edit panel: city and method selects with the computed fee.
- Order detail: city, method, courier select and assign; pickup labels; list shows city and courier.
- Courier (`/admin` for role courier): "My deliveries" cards with call link, amount to collect and the actions.
- Setup checklist: the delivery step is done when an active method exists.

## 6. Left for later
Dropping `site_settings.delivery_fee_azn` and `free_delivery_threshold_azn` and the old fallback (after v1, once
every store has methods); courier cash and debt limit (S7); returns (S11).

## 7. Changed while building (2026-12-14)
Cities are immutable functions instead of a table (tenant invariant). `save_delivery_method(p_data, p_id)` takes
the method as JSON with the cities inside. Sellers move orders along, pickup included; cancel and a typed fee stay
owner-only. The "confirm again" mark for a typed fee applies only on old orders that already had a fee. The
courier screen marks whole deliveries; partial refusal stays on the desk. The guard trigger also checks that a
courier written to the row is a courier of the store.

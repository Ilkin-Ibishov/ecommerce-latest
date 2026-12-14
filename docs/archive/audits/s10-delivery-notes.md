# S10 delivery: builder notes

Spec `docs/archive/tasks/s10-delivery.md`, design note `docs/archive/design-notes/s10-delivery.md`. Built on branch
`claude/s10-delivery` under Ilkin's delegation (2026-12-13 20:55). Decisions: `docs/decisions.md` (2026-12-14, S10).

## What was built

- Database: cities as `delivery_cities()` and `is_delivery_city()`; `delivery_methods` and `delivery_method_cities`
  with RLS (store isolation, staff and owner read, writes through functions); order columns `city`,
  `delivery_method_id`, `delivery_method_name`, `is_pickup`, `courier_id`, `courier_note`; `delivery_fee_for`,
  `apply_order_delivery`, `save_delivery_method`, `add_delivery_preset`, `place_order_with_delivery`,
  `place_manual_order_with_delivery`, `edit_order_with_delivery`, `set_order_delivery_fee`, `assign_order_courier`,
  `courier_set_order_status`, `set_order_courier_note`, the courier guard and "courier left" triggers. Error codes
  DL001–DL042. pgTAP: `s10_delivery_methods`, `s10_order_delivery`, `s10_courier`.
- API: `GET /delivery-cities`, `GET /delivery-methods`, owner method routes under `/admin/delivery-methods`,
  `GET /admin/couriers`, `POST /admin/orders/:id/courier`, `GET /courier/orders`, `POST /courier/orders/:id/status`,
  `PATCH /courier/orders/:id/note`. Sellers now reach `PATCH /admin/orders/:id/status` (cancel and typed fee stay
  owner-only). Checkout, phone order and order edit take `city` and `delivery_method_id`.
- Screens: city and method picker at checkout, on the phone order page and in the order edit panel; courier panel on
  the order detail; the courier's own "My deliveries" screen; delivery methods in Settings > Delivery (preset of
  three methods for an empty store); city and method in the orders list.

## Audit findings and what was done

1. Two internal SECURITY DEFINER helpers had no `service_role` grant (invariant): fixed.
2. `requireCourier` used the admin client without being on the allow-list: added.
3. A seller opening an order detail called the owner-only notifications endpoint and got 403 (from S9): fixed, the
   page does not ask for sellers.
4. A fee typed on a status change raised the total without "confirm again" (S9 finding 6): fixed for old orders that
   already had a fee; orders with a method refuse a typed fee.
5. The owner's direct table access could write any user as an order's courier: fixed, the guard trigger refuses
   anyone who is not a courier of the store (DL020), with a pgTAP test.
6. Unused texts of the old courier placeholder screen: removed.
7. The unit test that imports the whole app (request id) timed out at 5 s in the full run: given 20 s (#338).
8. CI: the new tables were not on the store-scoped list, so checkout answered 500 on a real database; both are
   listed now and in the per-store export. Older server tests now know the seller status route and delivery
   methods; the settings screen survives an unexpected answer.

## Open items

- Courier cash hand-over and the courier debt limit: slice S7 (#280).
- The old settings fee path (store with no methods) and its columns: remove after v1 (design note §6).
- The courier screen marks whole deliveries only; partial refusal is done on the desk (decision, not a bug).
- Method order in the list follows `position` then name; there is no drag to reorder yet (after v1).

# Design note: EARN-03 (#960, epic #957)

This note says how the API sends and changes a seller and a credited carrier. Stop for review. No product code until Ilkin says yes. Names read on `feat/staff-earnings-957` `29616831`. Board K8 copy wins over the epic. Upload read: the packed EARN canvas. Prior notes: `earn-01.md`, `earn-02.md`. Rules: `docs/rules/12-staff-results-and-bonus.md`.

## Scope

Till post and hold fulfil gain an optional seller. Sales list and detail, and order attribution reads, return seller and carrier. Four change routes call the EARN-02 functions. OpenAPI and codegen follow (skill `openapi-codegen`). Screens stay in EARN-04 and EARN-05.

EARN-02 already stores `counter_sales.seller_id`, `orders.seller_id`, credited carrier `orders.carrier_user_id` at `delivered`, `sale_attribution_changes`, and `change_counter_sale_seller`, `change_order_seller`, `assign_order_seller`, `change_order_carrier`. Hold pick-up keeps `reservations.created_by` while that person is still an allowed seller, otherwise credits the cashier.

## Routes

- `POST /admin/counter/sales`: optional `seller_id`. Needs `counter.manage`. Missing id credits the cashier. `post_counter_sale` already accepts `p_sale->>'seller_id'`.
- `POST /admin/reservations/:id/fulfil`: optional `seller_id` passed as `p_seller_id`. Missing id keeps the hold default above. Needs `orders.manage|counter.manage`. Latest body `20270102131500`. The fulfil helper does not pass `p_seller_id` today.
- `GET /admin/counter/sellers`: people the till may pick. `counter.manage`. `users.role` `staff` or `admin` of the store. Couriers omitted. Rows: `id`, `name` from `users.full_name`. `GET /admin/users` needs `employees.view`, so a cashier cannot use it.
- `GET /admin/counter/sales` and `GET /admin/counter/sales/:id`: add `seller_id` and `seller_name`. Keep the cashier.
- Admin orders are read in the store client (`getOrders`, `selectAdminOrder`). There is no `GET /admin/orders` or `GET /admin/orders/:id`. This slice adds `GET /admin/orders/:id/attribution` and `GET /admin/orders/attribution?ids=` (at most 30, the list page size). Both need `orders.view`. Each row: `id`, `seller` `{id, name}` or null, `carrier` `{id, name}` or null, `can_change_seller`, `can_assign_seller`, `can_change_carrier`. Carrier is `orders.carrier_user_id` when `status = 'delivered'`. Never `courier_id`. A storefront order with no seller returns `seller: null` (board: **Təyin edilməyib**).
- `POST /admin/counter/sales/:id/seller` calls `change_counter_sale_seller`.
- `POST /admin/orders/:id/seller` calls `change_order_seller` when the order already has a seller.
- `POST /admin/orders/:id/seller/assign` calls `assign_order_seller` when `seller_id` is null.
- `PATCH /admin/orders/:id/carrier-credit` calls `change_order_carrier`. `POST /admin/orders/:id/carrier` stays the dispatch assign (`orders.manage`).

## Request and response

Change body: the new person id and `reason`, trimmed, 1 to 200. Success 200 returns the id and the new person. The function writes one `sale_attribution_changes` row and one `audit_log` row. The route writes no second audit row. Register the four RPCs in `store-rpc.ts`. `rpc-permissions.ts` already maps them to `sales.attribute`. A change to the person already credited is 409 `attribution_unchanged` before the function, so the log stays empty. The functions today would write that no-op.

`counter_sale_json` (latest body `20261214160800`) does not return `seller_id`. The post route adds `seller_id` and `seller_name` after the RPC. A replay keeps the stored seller.

## Switch and auth

`staff_earnings_enabled` is on unless `store_settings.value = 'false'`. New routes run `requireTeam`, then `staffEarningsGate`, then `guard`. Off: 404 `{ "error": "not_found" }` before the permission check, same as the four EARN-01 routes.

Till post, fulfil, and sale reads are not EARN endpoints. While the switch is off they still work: the API drops a sent `seller_id`, omits seller fields, and the database keeps the EARN-02 default. `post_counter_sale` does not read the switch, so the API must not forward `seller_id` while it is off. Seller list, attribution reads, and the four change routes answer 404.

Pick at the till: `counter.manage`. Change after posting: `sales.attribute` on the route and again in the function (`RB001`). The owner holds every key. K8: **Dəyiş** and **Təyin et** only for **Satıcını dəyiş**. Couriers are not in the till list. The seller name is not printed on the receipt.

`can_change_seller`: switch on, `sales.attribute`, till sale `posted` or `needs_owner`, or an order that already has a seller. `can_assign_seller`: switch on, `sales.attribute`, order seller null. `can_change_carrier`: switch on, `sales.attribute`, status `delivered`, not pickup, not external or post. Staff or admin as carrier also needs `self_delivery_enabled`.

## Refusal codes

`db-error.ts` does not map ST183–ST187 or ST189. Unmapped codes answer 500. Proposed maps:

| Code | HTTP | `error` |
|---|---|---|
| ST183 | 400 | `seller_not_allowed` |
| ST184 | 400 | `reason_required` |
| ST185 | 409 | `sale_seller_locked` |
| ST186 | 409 | `order_seller_locked` |
| ST187 | 404 | `not_found` |
| ST189 | 409 | `carrier_change_not_delivered` |

RB001 stays 403 `missing_permission`. DL020, DL021, DL026, DL027 keep their current maps. Another store's sale, order, or user answers not found. No token: 401.

## Not here

Screens, till picker, order dialog, results, ledger, settings UI for the switch, backfill of `sales.attribute` onto existing Menecer copies, WhatsApp location copy, §4 phone/WhatsApp-only rewrite, bonus amounts on the change dialog.

## Acceptance (#960)

- Given `counter.manage` and no `sales.attribute`, post a sale for B: 200 and B is the seller; change after posting: 403.
- Given `sales.attribute`, assign a storefront order to Leyla with a reason: the attribution read shows her; `audit_log` has `assign_order_seller`.
- Switch off: new fields absent; new routes 404; till post still succeeds and credits the cashier.
- Integration tests per route with `createTestStore`, including another store's ids.

## Owner confirms

Switch off on till and fulfil drops `seller_id` and omits fields. Order pages get attribution reads. Route names above. Same-person change is 409. ST183–ST189 are mapped in this slice.

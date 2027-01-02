# Design note: EARN-02 (#959, epic #957)

This note says how EARN-02 credits a seller and a carrier. Stop for review. No product code until Ilkin says yes. Names read on `feat/staff-earnings-957` `c54228ee`.

## Columns

`counter_sales.seller_id` uuid. FK `(store_id, seller_id)` to `users(store_id, id)` `ON DELETE RESTRICT`, as `orders.entered_by`. Add nullable, backfill `cashier_id`, then `NOT NULL`.

`orders.seller_id` uuid NULL, same FK. Backfill `entered_by`. Storefront rows stay null.

No new courier column. Credited carrier is `orders.carrier_user_id` at `status = 'delivered'`. Never `courier_id`.

Empty database and one with rows. Migrations: columns, then the table, then function bodies.

## Seller

`users.role` is `staff` or `admin`, same store. No active flag: `set_user_role` removes a member by setting `role = 'customer'`. A `courier` or `customer` is refused.

## Posting

Keep each signature, `SECURITY DEFINER`, and grants. Latest body:

- `post_counter_sale` (`20261222090100`): `cashier_id` stays `p_session_user`. Optional `p_sale->>'seller_id'`; missing means the cashier. A held sale writes `seller_id` on that insert.
- `post_pending_counter_sale` (`20261221110300`): approval does not rewrite `seller_id`.
- `fulfil_reservation` (`20261214140400`): `cashier_id` stays `p_actor_id`. Default `seller_id` is `reservations.created_by`. The till picker is EARN-04.
- `post_return_by_exchange` (`20261228150000`) inserts no sale. The replacement sale already went through `post_counter_sale`.
- `place_manual_order` (`20270102120100`) sets `seller_id = entered_by`. `place_manual_order_with_delivery` calls it.
- `place_order` (`20261219140200`) leaves `seller_id` null. `place_order_with_delivery` calls it.

A new function argument would change every grant. The jsonb key and the hold default avoid that.

## Change and assign

`change_counter_sale_seller`, `change_order_seller`, `assign_order_seller`, `change_order_carrier`. Grants `service_role`, `store_api`.

`require_permission(actor, ARRAY['sales.attribute'])` raises `RB001`. The owner already holds every key. Reason trimmed, 1 to 200. Lock the sale or order. `assert_row_in_store` refuses another store. One change row and one `audit_log` row. No ledger line.

Till change: `posted` or `needs_owner`, not voided. Order change needs a seller; assign needs null. Carrier change only when `delivered`: set `carrier_user_id`, and `courier_id` only when the new user is a `courier`, as `reassign_courier_orders` does. That function stops at `shipped`. Handed-over cash is not rewritten.

While `staff_earnings_enabled` is false, these writes refuse. New refusal codes are chosen at implementation from unused codes.

## Table

`sale_attribution_changes`: `id`, `store_id`, `entity_type` (`counter_sale` or `order`), `entity_id`, `field` (`seller` or `carrier`), `old_user_id`, `new_user_id`, `changed_by`, `reason`, `changed_at`. No FK on `entity_id`: it names two tables. `add_store_isolation(..., true)`. Trigger refuses UPDATE and DELETE, as `trg_stock_movement_costs_append_only`. No INSERT for `authenticated`. pgTAP per skill `rls-test`, red with RLS off.

## Not here

API, screens, picker, dialog, ledger.

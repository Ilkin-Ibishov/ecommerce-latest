# Design note: EARN-02 (#959, epic #957)

This note says how EARN-02 credits a seller and a carrier. Stop for review. No product code until Ilkin says yes. Names read on `feat/staff-earnings-957` `c54228ee`.

## Columns

`counter_sales.seller_id` uuid. FK `(store_id, seller_id)` to `users(store_id, id)` `ON DELETE RESTRICT`, as `orders.entered_by`. Add nullable and backfill `cashier_id`. Set `NOT NULL` only after the till inserts write `seller_id`.

`orders.seller_id` uuid NULL, same FK. Backfill `entered_by`. Storefront rows stay null.

No new courier column. Credited carrier is `orders.carrier_user_id` at `status = 'delivered'`. Never `courier_id`.

Empty database and one with rows. Columns and backfill first. Then the table. The till functions write `seller_id` before `NOT NULL`. Order inserts can follow.

## Seller

`users.role` is `staff` or `admin`, same store. No active flag: `set_user_role` removes a member by setting `role = 'customer'`. A `courier` or `customer` is refused.

## Posting

Keep `SECURITY DEFINER` and grants on the functions whose signature stays. Latest body:

- `post_counter_sale` (`20261222090100`): `cashier_id` stays `p_session_user`. Optional `p_sale->>'seller_id'`; missing means the cashier. A held sale writes `seller_id` on that insert. A replay with the same payload hash leaves `seller_id` as stored.
- `post_pending_counter_sale` (`20261221110300`): approval does not rewrite `seller_id`.
- `fulfil_reservation` (`20261214140400`): `cashier_id` stays `p_actor_id`. Add optional `p_seller_id uuid DEFAULT NULL`. Null means `reservations.created_by` while that user is still an allowed seller. If no seller is sent and `created_by` is no longer an allowed seller, the seller is `p_actor_id`, the cashier. A sent id must be an allowed seller. The new signature restates grants `service_role`, `store_api`. The fulfil route stays `orders.manage|counter.manage`. It does not need `sales.attribute`. EARN-04 sends the chosen seller. Until then a missing argument keeps this default. Asiman decided the cashier fallback on 2027-01-02.
- `post_return_by_exchange` (`20261228150000`) inserts no sale. The replacement sale already went through `post_counter_sale`.
- `place_manual_order` (`20270102120100`) sets `seller_id = entered_by`. `place_manual_order_with_delivery` calls it.
- `place_order` (`20261219140200`) leaves `seller_id` null. `place_order_with_delivery` calls it.

A new argument on `post_counter_sale` would change every grant. The jsonb key avoids that. The hold needs the new argument: a later `sales.attribute` change is the wrong permission for the till pick.

## Change and assign

`change_counter_sale_seller`, `change_order_seller`, `assign_order_seller`, `change_order_carrier`. Each is `SECURITY DEFINER`, `search_path` empty, revoked from `PUBLIC`, `anon`, and `authenticated`, granted to `service_role` and `store_api`.

`require_permission(actor, ARRAY['sales.attribute'])` raises `RB001`. The owner already holds every key. Reason trimmed, 1 to 200. Lock the sale or order. `assert_row_in_store` refuses another store. One change row and one `audit_log` row. No ledger line.

Till change: `posted` or `needs_owner`, not voided. Order change needs a seller; assign needs null.

Carrier change only when `delivered`. One `UPDATE` sets `carrier_user_id` and sets `courier_id` to the new user when that user is a `courier`, otherwise null. `trg_orders_carrier_sync` would otherwise put the old courier back. `record_courier_handover` matches `courier_id` or `carrier_user_id`, so this slice also keeps unhanded cash with the person who collected it: the carrier at delivery, which is `old_user_id` of the first carrier change. A recorded hand-over is not rewritten. `reassign_courier_orders` stops at `shipped`.

The new carrier is `courier`, `staff`, or `admin` of the store. Refuse a pickup (`DL021`), a service or post order (`DL026`), and `staff` or `admin` when `self_delivery_enabled` is false (`DL027`), as `assign_order_carrier` does.

## Switch

Each new function calls `staff_earnings_enabled(store_id)`. That function is granted only to `service_role`, so the caller reaches it through `SECURITY DEFINER`. While the switch is off, the function refuses the write. EARN-03 still answers those endpoints with 404 `{ "error": "not_found" }`. The refusal code is chosen at implementation from an unused code. The user does not see it.

## Table

`sale_attribution_changes`: `id`, `store_id`, `entity_type` (`counter_sale` or `order`), `entity_id`, `field` (`seller` or `carrier`), `old_user_id`, `new_user_id`, `changed_by`, `reason`, `changed_at`.

No FK on `entity_id`: it names two tables. The function refuses a missing sale or order in the same store.

`(store_id, old_user_id)`, `(store_id, new_user_id)`, and `(store_id, changed_by)` reference `users(store_id, id)` `ON DELETE RESTRICT`. `old_user_id` is null when a storefront order is assigned. `new_user_id` and `changed_by` are required.

`add_store_isolation(..., true)`. Then `GRANT SELECT` to `authenticated` and `store_api`, and a read policy for `authenticated` with `sales.attribute`, as `order_window_changes` does for `orders.view`. Trigger refuses UPDATE and DELETE, as `trg_stock_movement_costs_append_only`. No INSERT for `authenticated`. pgTAP per skill `rls-test`: a holder of `sales.attribute` reads the store's row, and the test is red with RLS off.

## Not here

API, screens, picker, dialog, ledger.

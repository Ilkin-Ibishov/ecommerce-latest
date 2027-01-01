# Design note: EARN-01 (#958, epic #957)

This note confirms the EARN data model so later notes stay short.

Stop for review. No code until Ilkin says yes. Names: `origin/main` `5bf40a63`. Boards win. Board 66 not uploaded. Archive frees nothing.

Keep (absent): `counter_sales.seller_id` NOT NULL; `orders.seller_id` NULL; `sale_attribution_changes`; `staff_bonus_rates`; `staff_bonus_category_rates`; `staff_earnings`; `staff_earning_periods`; `courier_pay_rules`; `courier_pay_method_rates`; `sales.attribute`; `expenses.payee_user_id`; `expenses.earnings_period`; key `staff_earnings_enabled`; `/admin/team/results`, `/bonuses`, `/bonus-rules`; `/admin/me/results`.

Replace: `users` PK `id`; FK `(store_id,id)` `users_store_id_id_key` RESTRICT. `return_line_id` → `customer_return_lines.id`. MOD-1 unbuilt → `staff_earnings_enabled` default on (`value <> 'false'`, as `delivery_self_delivery`). Two courier-pay tables. `chk_orders_source` + `instagram`,`other` (`place_manual_order` still `phone|whatsapp`). Courier = `carrier_user_id` at `delivered`, not `courier_id`. Day `order_delivered_at`. Qty `order_items.quantity` − `order_courier_events` `out`. `person_id` stays cash payer. `sales.attribute`: sensitive, `orders`, requires NULL, `manager` only (S12 copies unchanged).

New tables: `store_id`, RLS, `add_store_isolation` (append-only `true`), pgTAP `rls-test`. No `authenticated` INSERT. Posting sets `seller_id` (backfill `cashier_id`/`entered_by`). Attribution + `audit_log` in EARN-02. Rates: newest `effective_from <= day`. Ledger unique `(kind, source ids)` `NULLS NOT DISTINCT`. `period` = Baku month start. `reattribution_out` = −SUM of that person's `sale`+`return`+`void` on that sale/order. Closed month → open month. Owner closes after month end. Results at read; no job. Hold seller: `reservations.created_by`. Till: staff/admin, not courier. Admin order: creator. Pay rules: `per_method|fee_pct|manual|salary`; refusal `none|travel|full`; child `delivery_methods.id`.

Till base `net_line_total`. Order `line_total` − `discount_azn` share (§5). Fee never. Partial: delivered qty. `round(base×rate/100,2)`. Category, else person, else none. Return uses `refund_amount` × original rate. Margin `money.view`.

Locks, same txn: `post_counter_sale` variants by id; `post_pending_counter_sale` sale then variants; `fulfil_reservation` reservation then variant; `void_counter_sale` sale then variants; `set_order_status` order (callers `courier_set_order_status`, `set_self_delivered`, `set_pickup_order_delivered`, `set_order_status_with_fee`); `customer_return_plan` sale/order; `approve_customer_return` sale/order then return; `post_return_by_exchange` both sales by id then return; `customer_return_post` variants; EARN-02 sale/order; pay period then `record_expense`. Unique retry = no-op.

Off: 404 `{ "error": "not_found" }`, not OR027/400. K8 **Satış kimə yazılır**, **Satıcını dəyiş**. Chips Instagram · WhatsApp · Telefon zəngi · Digər (live Telefon). **Satıcı: … (siz).** **Sayt**. K1 Tarix aralığı…; KPI **Satıcısı təyin edilməyib**; row **Satıcı təyin edilməyib**. K3 **Aralıq**. K5 cari ay · bağlanmağa hazırdır · bağlanıb · bağlanıb, ödənilib. K6 **Başqasından keçib**. K7 **Kuryerə ödəniş**. Else **Mənim nəticələrim**. K2 till: Tarix, Satış, Xalis satış, Endirim, Qaytarma, Nəticəyə təsiri.

JSON rates skip FKs. After yes: key, sources, switch, §12.

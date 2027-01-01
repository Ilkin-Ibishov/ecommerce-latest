# Design note: EARN-01 (#958)

Confirms the EARN data model for later notes.

## Names kept

`counter_sales.seller_id` NOT NULL, `orders.seller_id` NULL, `sale_attribution_changes`, `staff_bonus_rates`, `staff_bonus_category_rates`, `staff_earnings`, `staff_earning_periods`, `courier_pay_rules`, `courier_pay_method_rates`, `sales.attribute`, `expenses.payee_user_id`, `expenses.earnings_period`, `staff_earnings_enabled`, `/admin/team/results`, `/bonuses`, `/bonus-rules`, `/admin/me/results`.

## Names replaced

PK `users.id`; FKs `users_store_id_id_key`. `return_line_id` = `customer_return_lines.id`. No MOD-1: `staff_earnings_enabled` defaults on. Two courier-pay tables. Sources add `instagram`, `other`. Courier `carrier_user_id`, not `courier_id`. Day `order_delivered_at`. `person_id` is cash payer. `sales.attribute`: `manager` only.

## Tables

`store_id`, RLS, `add_store_isolation`, pgTAP. Newest `effective_from` wins. Unique kind and source. `period` is Baku month. Till `net_line_total`. Order `line_total` - `discount_azn`. Return `refund_amount`. Off: 404 `not_found`.

## Locks

`post_counter_sale` variants by id. Pending/void: sale then variants. `fulfil_reservation` then variant. `set_order_status` the order. Returns: sale/order then return. Pay: period then `record_expense`.

## Board copy

K8 Satış kimə yazılır; Satıcını dəyiş. Instagram · WhatsApp · Telefon zəngi · Digər. K1 Satıcısı təyin edilməyib / Satıcı təyin edilməyib. K3 Aralıq. K5 cari ay · bağlanmağa hazırdır · bağlanıb · bağlanıb, ödənilib. K6 Başqasından keçib. K7 Kuryerə ödəniş.

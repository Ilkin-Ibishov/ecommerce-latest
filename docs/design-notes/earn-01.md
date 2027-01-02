# Design note: EARN-01 (#958, epic #957)

This note confirms the EARN data model so later notes can stay short.

Stop for review. No product code until Ilkin says yes. Names checked on `origin/main` `5bf40a63`. Board copy wins. Board 66 was not uploaded.

## Scope

Later EARN notes use these names. After a yes, EARN-01 implementation is the `sales.attribute` key, the `instagram` and `other` sources, the store switch, and rules §12. Those pieces are not in this PR.

## Names kept

These names are free on main. Keep them.

`counter_sales.seller_id` NOT NULL. `orders.seller_id` NULL. `sale_attribution_changes`. `staff_bonus_rates`. `staff_bonus_category_rates`. `staff_earnings`. `staff_earning_periods`. `courier_pay_rules`. `courier_pay_method_rates`. `sales.attribute`. `expenses.payee_user_id`. `expenses.earnings_period`. `staff_earnings_enabled`. Routes `/admin/team/results`, `/admin/team/bonuses`, `/admin/team/bonus-rules`, `/admin/me/results`. Komanda is module `team`.

## Names replaced

`users` primary key is `id`. Store-scoped foreign keys use `users_store_id_id_key` UNIQUE `(store_id, id)`, `ON DELETE RESTRICT`, as `orders.entered_by` already does.

Epic `return_line_id` is `customer_return_lines.id`. Epic `courier_handover_id` points at `courier_handovers.id`.

MOD-1 is not built: `artifacts/store/src/pages/admin/admin-layout/modules.ts` hard-codes modules. The switch is `store_settings` key `staff_earnings_enabled`, on unless `value = 'false'`, as `delivery_self_delivery`.

Courier pay is two tables, not one. Parent `courier_pay_rules`. Child `courier_pay_method_rates` with `delivery_methods.id`.

`chk_orders_source` today is `online|phone|whatsapp`. Add `instagram` and `other`. `chk_orders_entered_by_manual` is `(source = 'online') = (entered_by IS NULL)`, so those new sources still hold when `entered_by` is set. `place_manual_order` still accepts only `phone|whatsapp` until the sources change.

The courier credited is `orders.carrier_user_id` when the order reaches `delivered`. Never `courier_id`. The day is `order_delivered_at`. The Baku day is `money_day`. Delivered quantity is `order_items.quantity` minus `order_courier_events` rows with `kind = 'out'` on `item_id`.

`expenses.person_id` stays the cash payer. `payee_user_id` and `earnings_period` are new. `expenses_category_check` already allows `salary` and `courier`. Append-only guard ST179 stays.

`sales.attribute` is new. Kind `sensitive`, module `orders`, `requires` NULL, template `manager` only. A store role is a copy of a template; existing copies stay unchanged (S12).

## Attribution

Posting sets `seller_id`. Backfill: till from `cashier_id`, admin orders from `entered_by`. Storefront orders stay null.

Till default is the cashier. Another active `staff` or `admin` may be picked. A `courier` is not in the list. An admin order is credited to its creator, `orders.entered_by`, with no seller field. A hold pick-up defaults to `reservations.created_by`, then may change at the till like any sale. `fulfil_reservation` writes that till sale.

Change and assign, plus one `audit_log` row, land in EARN-02.

## Shared table rules

Every new table has `store_id`, RLS, and `add_store_isolation`. Append-only tables pass `true`, as `order_window_changes` does. `staff_earnings` also refuses UPDATE and DELETE the way `trg_stock_movement_costs_append_only` does. Each new table gets a pgTAP test in the shape of skill `rls-test`. `authenticated` gets no INSERT. Writes go through the function named below.

Rate lookup: the newest row with `effective_from <= day`. Category first, including a parent through `categories.parent_id` and the product's `product_categories` row. Else the person's rate. Else no line.

JSON rate payloads skip foreign-key names. The function checks store and ids.

## Tables

`sale_attribution_changes`, append-only. Columns: `id`, `store_id`, entity (`counter_sale` or `order`), entity id, field (`seller` or `carrier`), old user, new user, changed by, reason 1–200, changed at. Keys: `id`; FKs to the sale or order and to `users`. Writer: EARN-02 change and assign.

`staff_bonus_rates`, versions. Columns: `store_id`, `user_id`, `rate_pct` 0–50 with 2 decimals, `effective_from`, created by, created at. Writer: the later rules function for K7.

`staff_bonus_category_rates`, versions. Columns: `store_id`, `category_id`, `rate_pct` (0 means no bonus), `effective_from`, reason, created by, created at. Applies to every person. Writer: the same rules function.

`courier_pay_rules`, versions. Columns: `store_id`, courier `user_id`, `mode` `per_method|fee_pct|manual|salary`, percent, minimum AZN, refusal `none|travel|full`, travel AZN, `effective_from`. Writer: the later courier-pay function.

`courier_pay_method_rates`. Columns: `store_id`, rule id, `delivery_method_id`, amount AZN. Writer: that same function.

`staff_earnings`, append-only ledger. Columns: `id`, `store_id`, `user_id`, `period` (first day of the Baku month of the event), `kind` `sale|delivery|refused_delivery|return|void|reattribution_out|reattribution_in|adjustment`, source ids `counter_sale_id`, `counter_sale_line_no`, `order_id`, `order_item_id`, `customer_return_id`, `return_line_id`, `courier_handover_id`, `base_amount`, `rate_pct` or `unit_amount`, signed `amount`, rule version id, `reverses_id`, note, created by, created at. Unique `(kind, source ids)` `NULLS NOT DISTINCT`, so a retried event is a no-op. Writer: the function that records the event, same transaction.

`staff_earning_periods`. Columns: `store_id`, `period`, `status` `open|closed`, closed by, closed at. Writer: the later close-month function. The owner closes a month by hand after it has ended. Nothing closes by itself. No reopen in v1.

## Base and rate

Till line base is `counter_sale_lines.net_line_total`. Order line base is `order_items.line_total` minus that line's share of `orders.discount_azn`, spread as rules §5 spreads a percent discount: per line to 1 qəpik, half up, last line takes the difference. The delivery fee never counts. A partial refusal uses the delivered quantity only.

A line's bonus is `round(base × rate / 100, 2)`, half up. Statements add lines and do not round again. A return is `−round(refund_amount × original rate / 100, 2)` for the original seller, on the day the return posts, using the rate kept on the original line.

Margin is shown only to `money.view`. Sellers never see cost.

A till sale earns when `status = 'posted'`, on `posting_date`. A held sale earns nothing until approval and keeps the seller chosen at the till. An order earns on `delivered`. Cancelled, refused, or never delivered earns nothing for the seller.

## Ledger hooks

Lines are written inside the function that records the event. No job. Results are computed at read time. No stored totals.

- Till posted, including an approved held sale and a hold pick-up: `post_counter_sale`, `post_pending_counter_sale`, `fulfil_reservation`. `sale` per line.
- Till voided: `void_counter_sale`. `void` reversing each `sale` line.
- Order to `delivered` or `refused_at_delivery`: `set_order_status`. Callers `courier_set_order_status`, `set_self_delivered`, `set_pickup_order_delivered`, `set_order_status_with_fee`. `sale` for the seller, none if `seller_id` is null. `delivery` or `refused_delivery` for the carrier. `salary` writes no per-delivery line. `manual` writes the amount typed at hand-over.
- Return approved: `approve_customer_return`. Exchange: `post_return_by_exchange`. `customer_return_plan` and `customer_return_post` sit on that path. `return` per line.
- Seller or courier changed after posting: EARN-02. `reattribution_out` for the old person is minus the sum of that person's `sale`, `return`, and `void` on that sale or order. `reattribution_in` is the same amount for the new person. A storefront order assigned after delivery writes `reattribution_in` only.
- Owner correction: `adjustment`, open month only.

If the event's month is already closed, both reattribution lines post into the open month. A closed month does not change.

## Locks

Same transaction, and the ledger write happens while those locks are held.

- `post_counter_sale`: variants by id.
- `post_pending_counter_sale` and `void_counter_sale`: the sale, then variants by id.
- `fulfil_reservation`: the reservation, then the variant.
- `set_order_status`: the order. Callers above keep that order.
- `customer_return_plan` locks the sale or order when asked.
- `approve_customer_return`: the sale or order, then the return.
- `post_return_by_exchange`: both sales by id, then the return.
- `customer_return_post`: variants by id.
- EARN-02 change: the sale or order.
- Pay: the period row, then `record_expense`.
- A unique-key retry is a no-op.

## Switch and permission

While `staff_earnings_enabled` is off, every EARN endpoint answers HTTP 404 `{ "error": "not_found" }`, not OR027 / 400.

## Board copy

K8 title **Satış kimə yazılır**. Permission label **Satıcını dəyiş**. Chips Instagram · WhatsApp · Telefon zəngi · Digər. The live form still says Telefon. Admin note **Satıcı: … (siz)**. Storefront channel **Sayt**.

K1 chip **Tarix aralığı…**. KPI **Satıcısı təyin edilməyib**. Row **Satıcı təyin edilməyib**. K3 chip **Aralıq**. K5 states **cari ay · bağlanmağa hazırdır · bağlanıb · bağlanıb, ödənilib**. K6 **Başqasından keçib**. K7 **Kuryerə ödəniş**. Staff screen **Mənim nəticələrim**.

K2 till columns, proposed: Tarix, Satış, Xalis satış, Endirim, Qaytarma, Nəticəyə təsiri.

## After yes

Key, sources, switch, §12. Then the later EARN notes.

-- EARN-02 (#959): posting paths, approval, hold pick-up, orders, audit, other store, carrier cash.
-- Ids use prefix 00000000-0000-4000-8000-0000000e04. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000e0401', 'earn02-path-owner@example.invalid'),
  ('00000000-0000-4000-8000-0000000e0402', 'earn02-path-seller@example.invalid'),
  ('00000000-0000-4000-8000-0000000e0403', 'earn02-path-buyer@example.invalid'),
  ('00000000-0000-4000-8000-0000000e0404', 'earn02-path-courier@example.invalid'),
  ('00000000-0000-4000-8000-0000000e0405', 'earn02-path-courier2@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000e0401';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id)
  where id = '00000000-0000-4000-8000-0000000e0402';
update public.users set role = 'courier', store_role_id = null
  where id in ('00000000-0000-4000-8000-0000000e0404', '00000000-0000-4000-8000-0000000e0405');
set local session_replication_role = origin;

insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000e0410', 'pgtap-earn02-path', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock) values
  ('00000000-0000-4000-8000-0000000e0411', '00000000-0000-4000-8000-0000000e0410', 'EARN02-P1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-0000000e0411', 4, false);
insert into public.stock_movements (variant_id, quantity_delta, reason) values
  ('00000000-0000-4000-8000-0000000e0411', 30, 'manual_adjustment');

create function pg_temp.items() returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object(
    'product_id', '00000000-0000-4000-8000-0000000e0410',
    'variant_id', '00000000-0000-4000-8000-0000000e0411',
    'quantity', 1, 'product_price_snapshot', 10, 'product_title_snapshot', 'EARN path',
    'variant_title_snapshot', null, 'sku_snapshot', null, 'line_total', 10))
$$;

-- Held sale: seller B stays B after the owner approves.
select public.post_counter_sale(jsonb_build_object(
  'id', '00000000-0000-4000-8000-0000000e0421', 'sold_at', now(), 'payment_method', 'cash',
  'bundle_discount', 0, 'owner_discount', 0, 'displayed_total', 7, 'total_amount', 7,
  'seller_id', '00000000-0000-4000-8000-0000000e0401',
  'lines', jsonb_build_array(jsonb_build_object(
    'line_no', 1, 'variant_id', '00000000-0000-4000-8000-0000000e0411',
    'quantity', 1, 'charged_unit_price', 7, 'net_line_total', 7))),
  'earn02-held', '00000000-0000-4000-8000-0000000e0402');
select is((select row(status, seller_id)::text from public.counter_sales
  where id = '00000000-0000-4000-8000-0000000e0421'),
  '(needs_owner,00000000-0000-4000-8000-0000000e0401)', 'a held sale keeps the seller chosen when it was rung up');
select public.post_pending_counter_sale('00000000-0000-4000-8000-0000000e0421', '00000000-0000-4000-8000-0000000e0401');
select is((select seller_id from public.counter_sales where id = '00000000-0000-4000-8000-0000000e0421'),
  '00000000-0000-4000-8000-0000000e0401'::uuid, 'approval does not rewrite the seller');

-- Replay leaves the stored seller.
select public.post_counter_sale(jsonb_build_object(
  'id', '00000000-0000-4000-8000-0000000e0422', 'sold_at', now(), 'payment_method', 'cash',
  'bundle_discount', 0, 'owner_discount', 0, 'displayed_total', 10, 'total_amount', 10,
  'seller_id', '00000000-0000-4000-8000-0000000e0402',
  'lines', jsonb_build_array(jsonb_build_object(
    'line_no', 1, 'variant_id', '00000000-0000-4000-8000-0000000e0411',
    'quantity', 1, 'charged_unit_price', 10, 'net_line_total', 10))),
  'earn02-replay', '00000000-0000-4000-8000-0000000e0401');
select public.post_counter_sale(jsonb_build_object(
  'id', '00000000-0000-4000-8000-0000000e0422', 'sold_at', now(), 'payment_method', 'cash',
  'bundle_discount', 0, 'owner_discount', 0, 'displayed_total', 10, 'total_amount', 10,
  'seller_id', '00000000-0000-4000-8000-0000000e0401',
  'lines', jsonb_build_array(jsonb_build_object(
    'line_no', 1, 'variant_id', '00000000-0000-4000-8000-0000000e0411',
    'quantity', 1, 'charged_unit_price', 10, 'net_line_total', 10))),
  'earn02-replay', '00000000-0000-4000-8000-0000000e0401');
select is((select seller_id from public.counter_sales where id = '00000000-0000-4000-8000-0000000e0422'),
  '00000000-0000-4000-8000-0000000e0402'::uuid, 'a replay leaves the stored seller');

insert into public.reservations (
  id, reservation_number, variant_id, quantity, customer_name, customer_phone, hold_type, agreed_price, paid_amount, created_by, status
) values (
  '00000000-0000-4000-8000-0000000e0431', 'RES-EARN02', '00000000-0000-4000-8000-0000000e0411', 1, 'Hold', '+994500000404',
  'deposit', 10, 0, '00000000-0000-4000-8000-0000000e0402', 'active');
select public.fulfil_reservation('00000000-0000-4000-8000-0000000e0431', '00000000-0000-4000-8000-0000000e0401', 10, 'cash');
select is((select s.seller_id from public.counter_sales s
  join public.reservations r on r.counter_sale_id = s.id
  where r.id = '00000000-0000-4000-8000-0000000e0431'),
  '00000000-0000-4000-8000-0000000e0402'::uuid, 'a pick-up with no choice credits the hold creator');

insert into public.reservations (
  id, reservation_number, variant_id, quantity, customer_name, customer_phone, hold_type, agreed_price, paid_amount, created_by, status
) values (
  '00000000-0000-4000-8000-0000000e0432', 'RES-EARN02B', '00000000-0000-4000-8000-0000000e0411', 1, 'Hold B', '+994500000409',
  'deposit', 10, 0, '00000000-0000-4000-8000-0000000e0402', 'active');
select public.fulfil_reservation(
  '00000000-0000-4000-8000-0000000e0432', '00000000-0000-4000-8000-0000000e0401', 10, 'cash',
  '00000000-0000-4000-8000-0000000e0401');
select is((select s.seller_id from public.counter_sales s
  join public.reservations r on r.counter_sale_id = s.id
  where r.id = '00000000-0000-4000-8000-0000000e0432'),
  '00000000-0000-4000-8000-0000000e0401'::uuid, 'a pick-up that sends a seller credits that seller');

insert into public.reservations (
  id, reservation_number, variant_id, quantity, customer_name, customer_phone, hold_type, agreed_price, paid_amount, created_by, status
) values (
  '00000000-0000-4000-8000-0000000e0433', 'RES-EARN02C', '00000000-0000-4000-8000-0000000e0411', 1, 'Hold C', '+994500000410',
  'deposit', 10, 0, '00000000-0000-4000-8000-0000000e0402', 'active');
select throws_ok($$select public.fulfil_reservation(
    '00000000-0000-4000-8000-0000000e0433', '00000000-0000-4000-8000-0000000e0401', 10, 'cash',
    '00000000-0000-4000-8000-0000000e0404')$$,
  'ST183', null, 'a pick-up refuses a courier sent as the seller');

select public.place_manual_order('00000000-0000-4000-8000-0000000e0441', '00000000-0000-4000-8000-0000000e0402',
  'phone', 'Phone buyer', '+994500000e04', 'Baku', 10, pg_temp.items(), null, null, 0);
select is((select seller_id from public.orders where id = '00000000-0000-4000-8000-0000000e0441'),
  '00000000-0000-4000-8000-0000000e0402'::uuid, 'a manual order is credited to the employee who entered it');

select public.place_order('00000000-0000-4000-8000-0000000e0442', '00000000-0000-4000-8000-0000000e0403',
  'Buyer', '+994500000e05', 'Baku', 10, 0, 10, pg_temp.items(), null, 0, null);
select is((select seller_id from public.orders where id = '00000000-0000-4000-8000-0000000e0442'),
  null::uuid, 'a storefront order has no seller');

select public.assign_order_seller('00000000-0000-4000-8000-0000000e0442',
  '00000000-0000-4000-8000-0000000e0402', 'walk-in helped online', '00000000-0000-4000-8000-0000000e0401');
select is((select seller_id from public.orders where id = '00000000-0000-4000-8000-0000000e0442'),
  '00000000-0000-4000-8000-0000000e0402'::uuid, 'assign writes the seller on a storefront order');
select is((select count(*) from public.sale_attribution_changes
  where entity_id = '00000000-0000-4000-8000-0000000e0442' and field = 'seller'),
  1::bigint, 'assign writes one change row');
select is((select count(*) from public.audit_log
  where entity_id = '00000000-0000-4000-8000-0000000e0442' and action = 'assign_order_seller'),
  1::bigint, 'assign writes one audit row');

select throws_ok($$select public.change_order_seller(
    '00000000-0000-4000-8000-0000000e0441', '00000000-0000-4000-8000-0000000e0401',
    'no permission', '00000000-0000-4000-8000-0000000e0402')$$,
  'RB001', null, 'a seller without sales.attribute cannot change an order seller');

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000e04b0', 'pgtap-earn02-path-b');
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000e04b1', 'earn02-path-owner-b@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null, store_id = '00000000-0000-4000-8000-0000000e04b0'
  where id = '00000000-0000-4000-8000-0000000e04b1';
insert into public.counter_sales (
  id, store_id, payload_hash, sold_at, posting_date, payment_method, total_amount, displayed_total,
  cashier_id, posted_by, status, seller_id
) values (
  '00000000-0000-4000-8000-0000000e04b2', '00000000-0000-4000-8000-0000000e04b0', 'earn02-b', now(), now(),
  'cash', 10, 10, '00000000-0000-4000-8000-0000000e04b1', '00000000-0000-4000-8000-0000000e04b1', 'posted',
  '00000000-0000-4000-8000-0000000e04b1');
set local session_replication_role = origin;
select throws_ok($$select public.change_counter_sale_seller(
    '00000000-0000-4000-8000-0000000e04b2', '00000000-0000-4000-8000-0000000e0402',
    'other store', '00000000-0000-4000-8000-0000000e0401')$$,
  'ST185', null, 'a sale of another store is refused');

set local session_replication_role = replica;
insert into public.orders (
  id, store_id, user_id, status, source, entered_by, seller_id, customer_name, customer_phone, delivery_address,
  subtotal_azn, discount_azn, delivery_fee_azn, total_azn, carrier_user_id, courier_id, delivery_kind
) values
  ('00000000-0000-4000-8000-0000000e04b4', '00000000-0000-4000-8000-0000000e04b0',
   '00000000-0000-4000-8000-0000000e04b1', 'phone_verified', 'phone',
   '00000000-0000-4000-8000-0000000e04b1', '00000000-0000-4000-8000-0000000e04b1',
   'Other', '+994500000406', 'Baku', 10, 0, 0, 10, null, null, 'own_courier'),
  ('00000000-0000-4000-8000-0000000e04b5', '00000000-0000-4000-8000-0000000e04b0',
   '00000000-0000-4000-8000-0000000e04b1', 'phone_verified', 'online',
   null, null, 'Other', '+994500000407', 'Baku', 10, 0, 0, 10, null, null, 'own_courier'),
  ('00000000-0000-4000-8000-0000000e04b6', '00000000-0000-4000-8000-0000000e04b0',
   '00000000-0000-4000-8000-0000000e04b1', 'delivered', 'online',
   null, null, 'Other', '+994500000408', 'Baku', 10, 0, 0, 10,
   '00000000-0000-4000-8000-0000000e04b1', null, 'own_courier');
set local session_replication_role = origin;
select throws_ok($$select public.change_order_seller(
    '00000000-0000-4000-8000-0000000e04b4', '00000000-0000-4000-8000-0000000e0402',
    'other store', '00000000-0000-4000-8000-0000000e0401')$$,
  'ST186', null, 'an order of another store cannot change seller');
select throws_ok($$select public.assign_order_seller(
    '00000000-0000-4000-8000-0000000e04b5', '00000000-0000-4000-8000-0000000e0402',
    'other store', '00000000-0000-4000-8000-0000000e0401')$$,
  'ST186', null, 'an order of another store cannot be assigned a seller');
select throws_ok($$select public.change_order_carrier(
    '00000000-0000-4000-8000-0000000e04b6', '00000000-0000-4000-8000-0000000e0404',
    'other store', '00000000-0000-4000-8000-0000000e0401')$$,
  'ST189', null, 'a delivered order of another store cannot change carrier');

set local session_replication_role = replica;
insert into public.orders (
  id, user_id, status, source, customer_name, customer_phone, delivery_address,
  subtotal_azn, discount_azn, delivery_fee_azn, total_azn, carrier_user_id, courier_id, delivery_kind
) values (
  '00000000-0000-4000-8000-0000000e0451', '00000000-0000-4000-8000-0000000e0403', 'delivered', 'online',
  'Buyer', '+994500000405', 'Baku', 10, 0, 0, 10,
  '00000000-0000-4000-8000-0000000e0404', '00000000-0000-4000-8000-0000000e0404', 'own_courier');
insert into public.order_status_history (order_id, old_status, new_status, changed_by, changed_at)
values ('00000000-0000-4000-8000-0000000e0451', 'shipped', 'delivered',
  '00000000-0000-4000-8000-0000000e0404', now());
set local session_replication_role = origin;
select public.change_order_carrier('00000000-0000-4000-8000-0000000e0451',
  '00000000-0000-4000-8000-0000000e0405', 'wrong courier credited', '00000000-0000-4000-8000-0000000e0401');
select is((select row(carrier_user_id, courier_id)::text from public.orders
  where id = '00000000-0000-4000-8000-0000000e0451'),
  '(00000000-0000-4000-8000-0000000e0405,00000000-0000-4000-8000-0000000e0405)',
  'a delivered order names the new courier on both carrier columns');
select is((select old_user_id from public.sale_attribution_changes
  where entity_id = '00000000-0000-4000-8000-0000000e0451' and field = 'carrier'),
  '00000000-0000-4000-8000-0000000e0404'::uuid, 'the change row keeps the carrier at delivery');

set local session_replication_role = replica;
insert into public.orders (
  id, user_id, status, source, customer_name, customer_phone, delivery_address,
  subtotal_azn, discount_azn, delivery_fee_azn, total_azn, carrier_user_id, courier_id, delivery_kind, is_pickup
) values
  ('00000000-0000-4000-8000-0000000e0452', '00000000-0000-4000-8000-0000000e0403', 'delivered', 'online',
   'Buyer', '+994500000411', 'Baku', 10, 0, 0, 10,
   null, null, 'pickup', true),
  ('00000000-0000-4000-8000-0000000e0453', '00000000-0000-4000-8000-0000000e0403', 'delivered', 'online',
   'Buyer', '+994500000412', 'Baku', 10, 0, 0, 10,
   null, null, 'external', false),
  ('00000000-0000-4000-8000-0000000e0454', '00000000-0000-4000-8000-0000000e0403', 'delivered', 'online',
   'Buyer', '+994500000413', 'Baku', 10, 0, 0, 10,
   '00000000-0000-4000-8000-0000000e0404', '00000000-0000-4000-8000-0000000e0404', 'own_courier', false);
set local session_replication_role = origin;
select throws_ok($$select public.change_order_carrier(
    '00000000-0000-4000-8000-0000000e0452', '00000000-0000-4000-8000-0000000e0405',
    'pickup', '00000000-0000-4000-8000-0000000e0401')$$,
  'DL021', null, 'a pickup order refuses a carrier change');
select throws_ok($$select public.change_order_carrier(
    '00000000-0000-4000-8000-0000000e0453', '00000000-0000-4000-8000-0000000e0405',
    'service', '00000000-0000-4000-8000-0000000e0401')$$,
  'DL026', null, 'a service order refuses a carrier change');
insert into public.store_settings (store_id, key, value)
values (public.default_store_id(), 'delivery_self_delivery', 'false');
select throws_ok($$select public.change_order_carrier(
    '00000000-0000-4000-8000-0000000e0454', '00000000-0000-4000-8000-0000000e0402',
    'seller as carrier', '00000000-0000-4000-8000-0000000e0401')$$,
  'DL027', null, 'a seller cannot become the carrier while self-delivery is off');
delete from public.store_settings where key = 'delivery_self_delivery' and store_id = public.default_store_id();

select public.start_cash_box('{"100":1}'::jsonb, '00000000-0000-4000-8000-0000000e0401')
  where not exists (select 1 from public.cash_closes where kind = 'start');
select throws_ok($$select public.record_courier_handover(
    '00000000-0000-4000-8000-0000000e0405',
    '[{"order_id":"00000000-0000-4000-8000-0000000e0451","method":"cash"}]'::jsonb,
    10, null, null, '00000000-0000-4000-8000-0000000e0401')$$,
  'ST141', null, 'the new carrier cannot hand over cash the old carrier collected');
select lives_ok($$select public.record_courier_handover(
    '00000000-0000-4000-8000-0000000e0404',
    '[{"order_id":"00000000-0000-4000-8000-0000000e0451","method":"cash"}]'::jsonb,
    10, null, null, '00000000-0000-4000-8000-0000000e0401')$$,
  'the carrier at delivery still hands over the unhanded cash');

insert into public.store_settings (store_id, key, value)
values (public.default_store_id(), 'staff_earnings_enabled', 'false');
select throws_ok($$select public.change_order_seller(
    '00000000-0000-4000-8000-0000000e0441', '00000000-0000-4000-8000-0000000e0401',
    'switch off', '00000000-0000-4000-8000-0000000e0401')$$,
  'ST187', null, 'a change is refused while staff earnings are off');

select is(public.staff_earnings_enabled(public.default_store_id()), false, 'the switch reads off');

select * from finish();
rollback;

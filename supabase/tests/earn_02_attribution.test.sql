-- EARN-02 (#959): seller and carrier credit. Red before the migrations. Ids use prefix
-- 00000000-0000-4000-8000-0000000e02. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

select has_column('public', 'counter_sales', 'seller_id', 'counter_sales.seller_id exists');
select has_column('public', 'orders', 'seller_id', 'orders.seller_id exists');
select has_table('public', 'sale_attribution_changes', 'sale_attribution_changes exists');
select has_function('public', 'change_counter_sale_seller', 'change_counter_sale_seller exists');
select has_function('public', 'change_order_seller', 'change_order_seller exists');
select has_function('public', 'assign_order_seller', 'assign_order_seller exists');
select has_function('public', 'change_order_carrier', 'change_order_carrier exists');

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000e0201', 'earn02-owner@example.invalid'),
  ('00000000-0000-4000-8000-0000000e0202', 'earn02-seller@example.invalid'),
  ('00000000-0000-4000-8000-0000000e0203', 'earn02-courier@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000e0201';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id)
  where id = '00000000-0000-4000-8000-0000000e0202';
update public.users set role = 'courier', store_role_id = null where id = '00000000-0000-4000-8000-0000000e0203';
set local session_replication_role = origin;

insert into public.products (id, slug, price, kind) values
  ('00000000-0000-4000-8000-0000000e0210', 'pgtap-earn02', 10, 'single');
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock) values
  ('00000000-0000-4000-8000-0000000e0211', '00000000-0000-4000-8000-0000000e0210', 'EARN02-1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-0000000e0211', 4, false);
insert into public.stock_movements (variant_id, quantity_delta, reason) values
  ('00000000-0000-4000-8000-0000000e0211', 20, 'manual_adjustment');

create function pg_temp.sale(p_id uuid, p_seller uuid default null) returns jsonb language sql as $$
  select public.post_counter_sale(jsonb_strip_nulls(jsonb_build_object(
    'id', p_id, 'sold_at', now(), 'payment_method', 'cash', 'bundle_discount', 0, 'owner_discount', 0,
    'displayed_total', 10, 'total_amount', 10, 'seller_id', p_seller,
    'lines', jsonb_build_array(jsonb_build_object(
      'line_no', 1, 'variant_id', '00000000-0000-4000-8000-0000000e0211',
      'quantity', 1, 'charged_unit_price', 10, 'net_line_total', 10)))),
    'earn02-' || p_id::text, '00000000-0000-4000-8000-0000000e0201')
$$;

select lives_ok(
  $$select pg_temp.sale('00000000-0000-4000-8000-0000000e0221')$$,
  'cashier posts a sale with no seller chosen');
select is(
  (select seller_id from public.counter_sales where id = '00000000-0000-4000-8000-0000000e0221'),
  '00000000-0000-4000-8000-0000000e0201'::uuid,
  'a sale with no choice is credited to the cashier');

select lives_ok(
  $$select pg_temp.sale('00000000-0000-4000-8000-0000000e0222', '00000000-0000-4000-8000-0000000e0202')$$,
  'cashier posts a sale credited to another staff member');
select is(
  (select seller_id from public.counter_sales where id = '00000000-0000-4000-8000-0000000e0222'),
  '00000000-0000-4000-8000-0000000e0202'::uuid,
  'the chosen staff member is the seller');

select throws_ok(
  $$select pg_temp.sale('00000000-0000-4000-8000-0000000e0223', '00000000-0000-4000-8000-0000000e0203')$$,
  'ST183', null, 'a courier cannot be the seller');

select throws_ok(
  $$select public.change_counter_sale_seller(
      '00000000-0000-4000-8000-0000000e0221',
      '00000000-0000-4000-8000-0000000e0202',
      'wrong person',
      '00000000-0000-4000-8000-0000000e0202')$$,
  'RB001', null, 'a seller without sales.attribute cannot change the seller');

select throws_ok(
  $$select public.change_counter_sale_seller(
      '00000000-0000-4000-8000-0000000e0221',
      '00000000-0000-4000-8000-0000000e0202',
      '   ',
      '00000000-0000-4000-8000-0000000e0201')$$,
  'ST184', null, 'a change with no reason is refused');

select lives_ok(
  $$select public.change_counter_sale_seller(
      '00000000-0000-4000-8000-0000000e0221',
      '00000000-0000-4000-8000-0000000e0202',
      'sold by the other seller',
      '00000000-0000-4000-8000-0000000e0201')$$,
  'the owner can change a posted sale seller');
select is(
  (select seller_id from public.counter_sales where id = '00000000-0000-4000-8000-0000000e0221'),
  '00000000-0000-4000-8000-0000000e0202'::uuid,
  'the posted sale now names the new seller');
select is(
  (select count(*) from public.sale_attribution_changes
    where entity_id = '00000000-0000-4000-8000-0000000e0221' and field = 'seller'),
  1::bigint,
  'the seller change writes one change row');
select is(
  (select count(*) from public.audit_log
    where entity_id = '00000000-0000-4000-8000-0000000e0221' and action = 'change_counter_sale_seller'),
  1::bigint,
  'the seller change writes one audit row');

select * from finish();
rollback;

-- EARN-02 (#959): hold pick-up seller after the creator is no longer allowed.
-- Ids use prefix 00000000-0000-4000-8000-0000000e06. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000e0601', 'earn02-hold-owner@example.invalid'),
  ('00000000-0000-4000-8000-0000000e0602', 'earn02-hold-creator@example.invalid'),
  ('00000000-0000-4000-8000-0000000e0603', 'earn02-hold-cashier@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null
  where id = '00000000-0000-4000-8000-0000000e0601';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id)
  where id in ('00000000-0000-4000-8000-0000000e0602', '00000000-0000-4000-8000-0000000e0603');
set local session_replication_role = origin;

insert into public.products (id, slug, price)
values ('00000000-0000-4000-8000-0000000e0610', 'pgtap-earn02-hold', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock) values
  ('00000000-0000-4000-8000-0000000e0611', '00000000-0000-4000-8000-0000000e0610', 'EARN02-H1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-0000000e0611', 4, false);
insert into public.stock_movements (variant_id, quantity_delta, reason) values
  ('00000000-0000-4000-8000-0000000e0611', 10, 'manual_adjustment');

insert into public.reservations (
  id, reservation_number, variant_id, quantity, customer_name, customer_phone, hold_type, agreed_price, paid_amount, created_by, status
) values (
  '00000000-0000-4000-8000-0000000e0631', 'RES-EARN02H1', '00000000-0000-4000-8000-0000000e0611', 1, 'Hold', '+994500000601',
  'deposit', 10, 0, '00000000-0000-4000-8000-0000000e0602', 'active');
select public.fulfil_reservation(
  '00000000-0000-4000-8000-0000000e0631', '00000000-0000-4000-8000-0000000e0603', 10, 'cash');
select is((select s.seller_id from public.counter_sales s
  join public.reservations r on r.counter_sale_id = s.id
  where r.id = '00000000-0000-4000-8000-0000000e0631'),
  '00000000-0000-4000-8000-0000000e0602'::uuid,
  'a pick-up with no choice keeps a creator who is still an allowed seller');

set local session_replication_role = replica;
update public.users set role = 'customer', store_role_id = null
  where id = '00000000-0000-4000-8000-0000000e0602';
set local session_replication_role = origin;

insert into public.reservations (
  id, reservation_number, variant_id, quantity, customer_name, customer_phone, hold_type, agreed_price, paid_amount, created_by, status
) values (
  '00000000-0000-4000-8000-0000000e0632', 'RES-EARN02H2', '00000000-0000-4000-8000-0000000e0611', 1, 'Hold B', '+994500000602',
  'deposit', 10, 0, '00000000-0000-4000-8000-0000000e0602', 'active');
select lives_ok($$select public.fulfil_reservation(
    '00000000-0000-4000-8000-0000000e0632', '00000000-0000-4000-8000-0000000e0603', 10, 'cash')$$,
  'a pick-up still completes after the creator is no longer an allowed seller');
select is((select s.seller_id from public.counter_sales s
  join public.reservations r on r.counter_sale_id = s.id
  where r.id = '00000000-0000-4000-8000-0000000e0632'),
  '00000000-0000-4000-8000-0000000e0603'::uuid,
  'that pick-up credits the cashier');
select is((select status from public.reservations where id = '00000000-0000-4000-8000-0000000e0632'),
  'fulfilled', 'the hold is fulfilled');

select * from finish();
rollback;

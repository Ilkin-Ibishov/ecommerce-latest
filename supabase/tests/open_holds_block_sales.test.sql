-- Stock audit AR-07: an active reservation keeps holding its stock after its hold date (rule §1: nothing expires).
-- One unit on hand, one active hold whose date passed an hour ago: nobody else can take that unit.
-- Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000004a1', 'hold-staff@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-0000000004a1';
set local session_replication_role = origin;

insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000004b0', 'pgtap-hold-no-expiry', 50);
insert into public.product_variants (id, product_id, price, is_default)
values ('00000000-0000-4000-8000-0000000004b1', '00000000-0000-4000-8000-0000000004b0', 50, true);
-- #321: stock comes in only on a variant with a cost, so the fixture gives its variants an opening cost.
select public.set_opening_cost(v, 1) from unnest(array['00000000-0000-4000-8000-0000000004b1']::uuid[]) v;
select public.set_variant_stock_safe('00000000-0000-4000-8000-0000000004b1'::uuid, 1::numeric);

insert into public.reservations (id, reservation_number, variant_id, quantity, customer_name, customer_phone, status,
  agreed_price, paid_amount, created_by, expires_at)
values ('00000000-0000-4000-8000-0000000004c1', 'PGTAP-HOLD-001', '00000000-0000-4000-8000-0000000004b1', 1, 'Aysel',
  '+994501234567', 'active', 50, 10, '00000000-0000-4000-8000-0000000004a1', now() - interval '1 hour');

select results_eq(
  $$select reserved_quantity, available_quantity from public.product_variant_availability
    where variant_id = '00000000-0000-4000-8000-0000000004b1'$$,
  $$values (1::numeric(12,3), 0::numeric(12,3))$$,
  'a hold past its date still counts as reserved');

-- S4: an online sale's units are held when the order is placed, so the check moved from the online_sale movement
-- (which now only happens at courier assignment, for units already held) to placing the order.
select throws_ok(
  $$select public.place_order('00000000-0000-4000-8000-0000000004d1', '00000000-0000-4000-8000-0000000004a1', 'Murad',
    '+994507654321', 'Baku', 50, 0, 50, '[{"product_id":"00000000-0000-4000-8000-0000000004b0",
    "variant_id":"00000000-0000-4000-8000-0000000004b1","quantity":1,"product_price_snapshot":50,
    "product_title_snapshot":"Hold","line_total":50}]'::jsonb)$$,
  'ST014', null, 'an online order cannot take the held unit');

select throws_ok(
  $$select public.create_reservation('00000000-0000-4000-8000-0000000004b1'::uuid, 1, 'Murad', '+994507654321', 50, 0,
    'deposit', null, null, '00000000-0000-4000-8000-0000000004a1'::uuid, 'PGTAP-HOLD-002')$$,
  'ST014', null, 'a second hold cannot take the held unit');

-- The signal function runs as store_api, so it reads the store from the token like the API does.
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}';
select is(
  (select reserved_quantity from public.get_low_stock_signals() where variant_id = '00000000-0000-4000-8000-0000000004b1'),
  1::numeric,
  'low stock signals count the hold');
reset request.jwt.claims;

select is(
  (select effective_status from public.reservations_view where id = '00000000-0000-4000-8000-0000000004c1'),
  'expired',
  'the owner still sees the hold as past its date');

select * from finish();
rollback;

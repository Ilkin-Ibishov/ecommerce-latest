-- pgTAP tests for create_reservation, record_reservation_payment, and update_reservation_price (ORD-005, API-005).
-- Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

-- Fixtures: staff actor, product, tracked variant (on_hand = 2) and non-tracked variant
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000003a1', 'staff-res@example.invalid');

set local session_replication_role = replica;
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-0000000003a1';
set local session_replication_role = origin;

insert into public.products (id, slug, price)
values ('00000000-0000-4000-8000-0000000003b0', 'pt-res-atomic-product', 100);

insert into public.product_variants (id, product_id, price, is_default, track_stock) values
  ('00000000-0000-4000-8000-0000000003b1', '00000000-0000-4000-8000-0000000003b0', 100, true, true),
  ('00000000-0000-4000-8000-0000000003b2', '00000000-0000-4000-8000-0000000003b0', 50, false, false);
-- #321: stock comes in only on a variant with a cost, so the fixture gives its variants an opening cost.
select public.set_opening_cost(v, 1) from unnest(array['00000000-0000-4000-8000-0000000003b1']::uuid[]) v;

select public.set_variant_stock_safe('00000000-0000-4000-8000-0000000003b1'::uuid, 2::numeric);

-- 1. Privilege checks: anon and authenticated cannot execute any of the 3 RPCs
select is(has_function_privilege('anon', 'public.create_reservation(uuid, numeric, text, text, numeric, numeric, text, text, timestamp with time zone, uuid, text, text)', 'EXECUTE'), false,
  'anon cannot execute create_reservation');
select is(has_function_privilege('authenticated', 'public.create_reservation(uuid, numeric, text, text, numeric, numeric, text, text, timestamp with time zone, uuid, text, text)', 'EXECUTE'), false,
  'authenticated cannot execute create_reservation');
select is(has_function_privilege('anon', 'public.record_reservation_payment(uuid, numeric, uuid, text)', 'EXECUTE'), false,
  'anon cannot execute record_reservation_payment');
select is(has_function_privilege('authenticated', 'public.record_reservation_payment(uuid, numeric, uuid, text)', 'EXECUTE'), false,
  'authenticated cannot execute record_reservation_payment');
select is(has_function_privilege('anon', 'public.update_reservation_price(uuid, numeric, uuid)', 'EXECUTE'), false,
  'anon cannot execute update_reservation_price');
select is(has_function_privilege('authenticated', 'public.update_reservation_price(uuid, numeric, uuid)', 'EXECUTE'), false,
  'authenticated cannot execute update_reservation_price');

set local role service_role;

-- 2. create_reservation rejects non-tracked variant with ST030
select throws_ok(
  $$select public.create_reservation('00000000-0000-4000-8000-0000000003b2'::uuid, 1, 'Alice', '+994501111111', 50, 10, 'deposit', null, null, '00000000-0000-4000-8000-0000000003a1'::uuid)$$,
  'ST030', null, 'create_reservation rejects non-tracked variant with ST030'
);

-- 3. create_reservation rejects missing variant with ST002
select throws_ok(
  $$select public.create_reservation('00000000-0000-4000-8000-0000000003ff'::uuid, 1, 'Alice', '+994501111111', 50, 10, 'deposit', null, null, '00000000-0000-4000-8000-0000000003a1'::uuid)$$,
  'ST002', null, 'create_reservation rejects missing variant with ST002'
);

-- 4. create_reservation succeeds for 2 units (leaving 0 available) and writes zero stock_movements
select lives_ok(
  $$select public.create_reservation('00000000-0000-4000-8000-0000000003b1'::uuid, 2, 'Alice', '+994501111111', 200, 50, 'deposit', 'counter hold', null, '00000000-0000-4000-8000-0000000003a1'::uuid, 'RES-PGTAP-001')$$,
  'create_reservation succeeds for 2 available units'
);

select is((select available_quantity from public.product_variant_availability where variant_id = '00000000-0000-4000-8000-0000000003b1'),
  0::numeric(12,3), 'available_quantity drops to 0 after reservation');

-- 5. Second reservation for same variant fails with ST014 (no over-reserve)
select throws_ok(
  $$select public.create_reservation('00000000-0000-4000-8000-0000000003b1'::uuid, 1, 'Bob', '+994502222222', 100, 20, 'deposit', null, null, '00000000-0000-4000-8000-0000000003a1'::uuid, 'RES-PGTAP-002')$$,
  'ST014', null, 'create_reservation rejects over-reserve with ST014'
);

-- 6. record_reservation_payment increments paid_amount atomically
select is(
  ((select public.record_reservation_payment(
    (select id from public.reservations where reservation_number = 'RES-PGTAP-001'),
    30,
    '00000000-0000-4000-8000-0000000003a1'::uuid
  ))->>'paid_amount')::numeric,
  80::numeric,
  'first installment updates paid_amount from 50 to 80'
);

select is(
  ((select public.record_reservation_payment(
    (select id from public.reservations where reservation_number = 'RES-PGTAP-001'),
    20,
    '00000000-0000-4000-8000-0000000003a1'::uuid
  ))->>'paid_amount')::numeric,
  100::numeric,
  'second installment updates paid_amount from 80 to 100'
);

-- 7. Payment exceeding remaining balance raises ST019
select throws_ok(
  $$select public.record_reservation_payment((select id from public.reservations where reservation_number = 'RES-PGTAP-001'), 150, '00000000-0000-4000-8000-0000000003a1'::uuid)$$,
  'ST019', null, 'overpayment raises ST019'
);

-- 8. Payment <= 0 raises ST018; missing reservation raises ST016
select throws_ok(
  $$select public.record_reservation_payment((select id from public.reservations where reservation_number = 'RES-PGTAP-001'), 0, '00000000-0000-4000-8000-0000000003a1'::uuid)$$,
  'ST018', null, 'zero payment raises ST018'
);

select throws_ok(
  $$select public.record_reservation_payment('00000000-0000-4000-8000-0000000003ff'::uuid, 10, '00000000-0000-4000-8000-0000000003a1'::uuid)$$,
  'ST016', null, 'missing reservation payment raises ST016'
);

-- 9. update_reservation_price rejects price below paid_amount with ST019, accepts valid price
select throws_ok(
  $$select public.update_reservation_price((select id from public.reservations where reservation_number = 'RES-PGTAP-001'), 90, '00000000-0000-4000-8000-0000000003a1'::uuid)$$,
  'ST019', null, 'price below paid_amount raises ST019'
);

select is(
  ((select public.update_reservation_price(
    (select id from public.reservations where reservation_number = 'RES-PGTAP-001'),
    180,
    '00000000-0000-4000-8000-0000000003a1'::uuid
  ))->>'agreed_price')::numeric,
  180::numeric,
  'update_reservation_price updates agreed_price to 180'
);

-- 10. Released reservation rejects both payment and price update with ST017
update public.reservations
set status = 'released',
    released_by = '00000000-0000-4000-8000-0000000003a1',
    released_at = now(),
    release_reason = 'test'
where reservation_number = 'RES-PGTAP-001';

select throws_ok(
  $$select public.record_reservation_payment((select id from public.reservations where reservation_number = 'RES-PGTAP-001'), 10, '00000000-0000-4000-8000-0000000003a1'::uuid)$$,
  'ST017', null, 'payment on released reservation raises ST017'
);

select throws_ok(
  $$select public.update_reservation_price((select id from public.reservations where reservation_number = 'RES-PGTAP-001'), 150, '00000000-0000-4000-8000-0000000003a1'::uuid)$$,
  'ST017', null, 'price update on released reservation raises ST017'
);

-- 11. Active reservation past its hold date still takes a payment and a price change (stock audit AR-07, rule §1)
select public.create_reservation(
  '00000000-0000-4000-8000-0000000003b1'::uuid,
  1,
  'Expired Hold',
  '+994503333333',
  100,
  20,
  'deposit',
  null,
  now() - interval '1 hour',
  '00000000-0000-4000-8000-0000000003a1'::uuid,
  'RES-PGTAP-EXP'
);

select lives_ok(
  $$select public.record_reservation_payment((select id from public.reservations where reservation_number = 'RES-PGTAP-EXP'), 10, '00000000-0000-4000-8000-0000000003a1'::uuid)$$,
  'payment on an active reservation past its hold date is accepted'
);

select lives_ok(
  $$select public.update_reservation_price((select id from public.reservations where reservation_number = 'RES-PGTAP-EXP'), 150, '00000000-0000-4000-8000-0000000003a1'::uuid)$$,
  'price change on an active reservation past its hold date is accepted'
);

reset role;
select * from finish();
rollback;

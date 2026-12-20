-- Tests for reservations, availability views, and stock guards (C1-C6, C8-C9).
-- Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

-- Fixtures: staff and customer users, product, and variants
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000b1', 'staff@example.invalid'),
  ('00000000-0000-4000-8000-0000000000b2', 'customer@example.invalid');

set local session_replication_role = replica;
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-0000000000b1';
set local session_replication_role = origin;

insert into public.products (id, slug, price)
values ('00000000-0000-4000-8000-0000000000a0', 'pt-reservation-product', 50);

insert into public.product_variants (id, product_id, price, is_default) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000a0', 50, true),
  ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-0000000000a0', 50, false),
  ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-0000000000a0', 50, false),
  ('00000000-0000-4000-8000-000000000008', '00000000-0000-4000-8000-0000000000a0', 50, false),
  ('00000000-0000-4000-8000-000000000009', '00000000-0000-4000-8000-0000000000a0', 50, false);
-- #321: stock comes in only on a variant with a cost, so the fixture gives its variants an opening cost.
select public.set_opening_cost(pv.id, 1) from public.product_variants pv where pv.product_id = '00000000-0000-4000-8000-0000000000a0';

-- Stock is set through the supported function, and no reservation code or test writes to the ledger directly.
select public.set_variant_stock_safe(v.id, v.qty)
from (values
  ('00000000-0000-4000-8000-000000000001'::uuid, 1::numeric),
  ('00000000-0000-4000-8000-000000000002'::uuid, 5::numeric),
  ('00000000-0000-4000-8000-000000000008'::uuid, 5::numeric),
  ('00000000-0000-4000-8000-000000000009'::uuid, 5::numeric)
) as v(id, qty);

-- Reservations inserted as postgres
insert into public.reservations (id, reservation_number, variant_id, quantity, customer_name, customer_phone, status, agreed_price, paid_amount, created_by, expires_at) values
  ('00000000-0000-4000-8000-000000000011', 'PGTAP-001', '00000000-0000-4000-8000-000000000001', 3, 'Alice', '+994501111111', 'active', 150, 50, '00000000-0000-4000-8000-0000000000b1', null),
  ('00000000-0000-4000-8000-000000000012', 'PGTAP-002', '00000000-0000-4000-8000-000000000002', 1, 'Bob', '+994502222222', 'active', 50, 20, '00000000-0000-4000-8000-0000000000b1', null),
  ('00000000-0000-4000-8000-000000000013', 'PGTAP-003', '00000000-0000-4000-8000-000000000002', 2, 'Charlie', '+994503333333', 'active', 100, 30, '00000000-0000-4000-8000-0000000000b1', now() - interval '1 hour'),
  ('00000000-0000-4000-8000-000000000014', 'PGTAP-004', '00000000-0000-4000-8000-000000000003', 1, 'Diana', '+994504444444', 'active', 50, 10, '00000000-0000-4000-8000-0000000000b1', now() + interval '1 day'),
  ('00000000-0000-4000-8000-000000000018', 'PGTAP-008', '00000000-0000-4000-8000-000000000008', 4, 'Evan', '+994505555555', 'active', 200, 50, '00000000-0000-4000-8000-0000000000b1', null),
  ('00000000-0000-4000-8000-000000000019', 'PGTAP-009', '00000000-0000-4000-8000-000000000009', 1, 'Frank', '+994506666666', 'active', 50, 20, '00000000-0000-4000-8000-0000000000b1', null);

-- C1: 1 on hand, active reservation of 3 -> reserved 3, available 0, deficit 2
select results_eq(
  $$select reserved_quantity, available_quantity, deficit_quantity from public.product_variant_availability where variant_id = '00000000-0000-4000-8000-000000000001'$$,
  $$values (3::numeric(12,3), 0::numeric(12,3), 2::numeric(12,3))$$,
  'C1: product_variant_availability gives reserved 3, available 0, deficit 2'
);

-- C2: 5 on hand, active reservation of 1 without expires_at, active reservation of 2 past its hold date
-- -> reserved 3, available 2. A hold keeps its stock until a person releases it (stock audit AR-07, rule §1).
select results_eq(
  $$select reserved_quantity, available_quantity from public.product_variant_availability where variant_id = '00000000-0000-4000-8000-000000000002'$$,
  $$values (3::numeric(12,3), 2::numeric(12,3))$$,
  'C2: an active reservation past its hold date still counts towards reserved quantity'
);

-- C3: reservations_view.effective_status is expired for past one, active for no expires_at, and active for future
select results_eq(
  $$select id, status, effective_status from public.reservations_view where id in (
    '00000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-000000000013', '00000000-0000-4000-8000-000000000014'
  ) order by id$$,
  $$values
    ('00000000-0000-4000-8000-000000000012'::uuid, 'active'::text, 'active'::text),
    ('00000000-0000-4000-8000-000000000013'::uuid, 'active'::text, 'expired'::text),
    ('00000000-0000-4000-8000-000000000014'::uuid, 'active'::text, 'active'::text)$$,
  'C3: reservations_view effective_status is expired for past reservation and active for active ones'
);

-- C4: product_variant_public_availability columns and readable by anon and authenticated
select columns_are('public', 'product_variant_public_availability', ARRAY['variant_id', 'product_id', 'available_quantity'],
  'C4: product_variant_public_availability has exactly variant_id, product_id, available_quantity');
set local role anon;
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-000000000001"}';
select is((select available_quantity from public.product_variant_public_availability where variant_id = '00000000-0000-4000-8000-000000000002'),
  2::numeric(12,3), 'C4: anon reads C2 available_quantity = 2');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000b2","role":"authenticated"}';
select is((select available_quantity from public.product_variant_public_availability where variant_id = '00000000-0000-4000-8000-000000000002'),
  2::numeric(12,3), 'C4: authenticated reads C2 available_quantity = 2');
reset role;
reset request.jwt.claims;

-- C5: selecting from product_variant_availability fails with 42501 for anon and authenticated; service_role succeeds
set local role anon;
select throws_ok($$select * from public.product_variant_availability$$, '42501', null, 'C5: anon cannot select from product_variant_availability');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000b2","role":"authenticated"}';
select throws_ok($$select * from public.product_variant_availability$$, '42501', null, 'C5: authenticated cannot select from product_variant_availability');
reset role;
reset request.jwt.claims;
select is(has_any_column_privilege('anon', 'public.product_variant_availability', 'SELECT'), false, 'C5: anon has no column privilege on product_variant_availability');
select is(has_any_column_privilege('authenticated', 'public.product_variant_availability', 'SELECT'), false, 'C5: authenticated has no column privilege on product_variant_availability');
set local role service_role;
select lives_ok($$select * from public.product_variant_availability$$, 'C5: service_role can select from product_variant_availability');
reset role;

-- C6: reservations_view security_invoker in reloptions, staff see reservations, customer sees none, anon 42501
select is(
  (select 'security_invoker=true' = ANY(c.reloptions) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'reservations_view'),
  true, 'C6: reservations_view has security_invoker=true in reloptions'
);
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated"}';
select is(
  (select count(*) from public.reservations_view where id in (
    '00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000012',
    '00000000-0000-4000-8000-000000000013', '00000000-0000-4000-8000-000000000014',
    '00000000-0000-4000-8000-000000000018', '00000000-0000-4000-8000-000000000019'
  ))::integer, 6, 'C6: staff see fixture reservations'
);
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000b2","role":"authenticated"}';
select is(
  (select count(*) from public.reservations_view where id in (
    '00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000012',
    '00000000-0000-4000-8000-000000000013', '00000000-0000-4000-8000-000000000014',
    '00000000-0000-4000-8000-000000000018', '00000000-0000-4000-8000-000000000019'
  ))::integer, 0, 'C6: signed-in customer sees none'
);
reset role;
reset request.jwt.claims;
set local role anon;
select throws_ok($$select * from public.reservations_view$$, '42501', null, 'C6: anon gets 42501 on reservations_view');
reset role;

-- C8: online order refusals and acceptances against the held units (5 on hand, 4 held, 1 available).
-- S4: placing an order holds its units instead of taking them out (decrement_order_stock is gone), so the accepted
-- order leaves on hand at 5, writes no movement and holds its 1 unit; the refused one leaves nothing behind.
create function pg_temp.place_c8(p_order uuid, p_qty integer) returns uuid language sql as $$
  select public.place_order(p_order, '00000000-0000-4000-8000-0000000000b2', 'C8 Buyer', '+994501234500', 'Baku',
    50 * p_qty, 0, 50 * p_qty, jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-0000000000a0',
    'variant_id', '00000000-0000-4000-8000-000000000008', 'quantity', p_qty, 'product_price_snapshot', 50,
    'product_title_snapshot', 'C8', 'line_total', 50 * p_qty))) $$;
set local role service_role;
select throws_ok(
  $$select pg_temp.place_c8('00000000-0000-4000-8000-000000000081'::uuid, 3)$$,
  'ST014', null, 'C8: order for 3 refused with ST014'
);
select is((select count(*) from public.orders where id = '00000000-0000-4000-8000-000000000081'),
  0::bigint, 'C8: no order written for refused order');
select is((select on_hand from public.product_variants where id = '00000000-0000-4000-8000-000000000008'),
  5::numeric, 'C8: on_hand remains at 5');
select lives_ok(
  $$select pg_temp.place_c8('00000000-0000-4000-8000-000000000082'::uuid, 1)$$,
  'C8: order for 1 accepted'
);
select is((select on_hand from public.product_variants where id = '00000000-0000-4000-8000-000000000008'),
  5::numeric, 'C8: on_hand is still 5 (the unit is held, not taken)');
select results_eq(
  $$select r.quantity, r.hold_type, (select count(*) from public.stock_movements where reference_id = '00000000-0000-4000-8000-000000000082')
    from public.reservations r join public.order_items oi on oi.id = r.order_item_id
    where oi.order_id = '00000000-0000-4000-8000-000000000082'$$,
  $$values (1::numeric(12,3), 'order_hold'::text, 0::bigint)$$,
  'C8: exactly one order_hold of 1 for that order and no movement'
);
reset role;

-- C9: fulfil_reservation shortfall refusal and full payment success
set local role service_role;
select throws_ok(
  $$select public.fulfil_reservation('00000000-0000-4000-8000-000000000019'::uuid, '00000000-0000-4000-8000-0000000000b1'::uuid, 10)$$,
  'ST015', null, 'C9: fulfil_reservation with shortfall fails with ST015'
);
select is((select status from public.reservations where id = '00000000-0000-4000-8000-000000000019'),
  'active', 'C9: reservation stays active');
select is((select count(*) from public.stock_movements where variant_id = '00000000-0000-4000-8000-000000000009' and reason = 'counter_sale'),
  0::bigint, 'C9: the failed pick-up writes no sale movement');
select lives_ok(
  $$select public.fulfil_reservation('00000000-0000-4000-8000-000000000019'::uuid, '00000000-0000-4000-8000-0000000000b1'::uuid, 30)$$,
  'C9: fulfil_reservation with full payment succeeds'
);
select is((select status from public.reservations where id = '00000000-0000-4000-8000-000000000019'),
  'fulfilled', 'C9: reservation status becomes fulfilled');
-- S4 (rule §5): a pick-up is a till sale, so its movement sits on the counter sale the hold links to.
select results_eq(
  $$select sm.quantity_delta, sm.reason::text, sm.reference_type from public.stock_movements sm
    join public.reservations r on r.counter_sale_id = sm.transaction_id where r.id = '00000000-0000-4000-8000-000000000019'$$,
  $$values (-1::numeric(12,3), 'counter_sale'::text, 'counter_sale'::text)$$,
  'C9: exactly one counter_sale movement of -1, on the counter sale the hold links to'
);
reset role;

select * from finish();
rollback;

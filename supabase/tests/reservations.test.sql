-- Tests for reservations, availability views, and stock guards (C1-C9).
-- Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(36);

-- Fixtures: staff and customer users, product, and variants
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000b1', 'staff@example.invalid'),
  ('00000000-0000-4000-8000-0000000000b2', 'customer@example.invalid');

set local session_replication_role = replica;
update public.users set role = 'staff' where id = '00000000-0000-4000-8000-0000000000b1';
set local session_replication_role = origin;

insert into public.products (id, slug, price)
values ('00000000-0000-4000-8000-0000000000a0', 'pt-reservation-product', 50);

insert into public.product_variants (id, product_id, price, is_default) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000a0', 50, true),
  ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-0000000000a0', 50, false),
  ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-0000000000a0', 50, false),
  ('00000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-0000000000a0', 50, false),
  ('00000000-0000-4000-8000-000000000008', '00000000-0000-4000-8000-0000000000a0', 50, false),
  ('00000000-0000-4000-8000-000000000009', '00000000-0000-4000-8000-0000000000a0', 50, false);

-- Stock: Stock is added only through stock_movements
insert/*seed*/into public.stock_movements (variant_id, quantity_delta, reason) values
  ('00000000-0000-4000-8000-000000000001', 1, 'opening_balance'),
  ('00000000-0000-4000-8000-000000000002', 5, 'opening_balance'),
  ('00000000-0000-4000-8000-000000000008', 5, 'opening_balance'),
  ('00000000-0000-4000-8000-000000000009', 5, 'opening_balance');

-- Reservations inserted as postgres
insert into public.reservations (id, reservation_number, variant_id, quantity, customer_name, customer_phone, status, agreed_price, paid_amount, created_by, expires_at) values
  ('00000000-0000-4000-8000-000000000011', 'RES-001', '00000000-0000-4000-8000-000000000001', 3, 'Alice', '+994501111111', 'active', 150, 50, '00000000-0000-4000-8000-0000000000b1', null),
  ('00000000-0000-4000-8000-000000000012', 'RES-002', '00000000-0000-4000-8000-000000000002', 1, 'Bob', '+994502222222', 'active', 50, 20, '00000000-0000-4000-8000-0000000000b1', null),
  ('00000000-0000-4000-8000-000000000013', 'RES-003', '00000000-0000-4000-8000-000000000002', 2, 'Charlie', '+994503333333', 'active', 100, 30, '00000000-0000-4000-8000-0000000000b1', now() - interval '1 hour'),
  ('00000000-0000-4000-8000-000000000014', 'RES-004', '00000000-0000-4000-8000-000000000003', 1, 'Diana', '+994504444444', 'active', 50, 10, '00000000-0000-4000-8000-0000000000b1', now() + interval '1 day'),
  ('00000000-0000-4000-8000-000000000018', 'RES-008', '00000000-0000-4000-8000-000000000008', 4, 'Evan', '+994505555555', 'active', 200, 50, '00000000-0000-4000-8000-0000000000b1', null),
  ('00000000-0000-4000-8000-000000000019', 'RES-009', '00000000-0000-4000-8000-000000000009', 1, 'Frank', '+994506666666', 'active', 50, 20, '00000000-0000-4000-8000-0000000000b1', null);

-- C1: 1 on hand, active reservation of 3 -> reserved 3, available 0, deficit 2
select results_eq(
  $$select reserved_quantity, available_quantity, deficit_quantity from public.product_variant_availability where variant_id = '00000000-0000-4000-8000-000000000001'$$,
  $$values (3::numeric(12,3), 0::numeric(12,3), 2::numeric(12,3))$$,
  'C1: product_variant_availability gives reserved 3, available 0, deficit 2'
);

-- C2: 5 on hand, active reservation of 1 without expires_at, past active reservation of 2 -> reserved 1, available 4
select results_eq(
  $$select reserved_quantity, available_quantity from public.product_variant_availability where variant_id = '00000000-0000-4000-8000-000000000002'$$,
  $$values (1::numeric(12,3), 4::numeric(12,3))$$,
  'C2: expired reservation does not count towards reserved quantity'
);

-- C3: reservations_view.effective_status is expired for past one, active for no expires_at, and active for future
select results_eq(
  $$select id, status, effective_status from public.reservations_view where id in (
    '00000000-0000-4000-8000-000000000012',
    '00000000-0000-4000-8000-000000000013',
    '00000000-0000-4000-8000-000000000014'
  ) order by id$$,
  $$values
    ('00000000-0000-4000-8000-000000000012'::uuid, 'active'::text, 'active'::text),
    ('00000000-0000-4000-8000-000000000013'::uuid, 'active'::text, 'expired'::text),
    ('00000000-0000-4000-8000-000000000014'::uuid, 'active'::text, 'active'::text)$$,
  'C3: reservations_view effective_status is expired for past reservation and active for active ones'
);

-- C4: product_variant_public_availability columns and readable by anon and authenticated
select columns_are(
  'public',
  'product_variant_public_availability',
  ARRAY['variant_id', 'product_id', 'available_quantity'],
  'C4: product_variant_public_availability has exactly variant_id, product_id, available_quantity'
);
set local role anon;
select is(
  (select available_quantity from public.product_variant_public_availability where variant_id = '00000000-0000-4000-8000-000000000002'),
  4::numeric(12,3),
  'C4: anon reads C2 available_quantity = 4'
);
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000b2","role":"authenticated"}';
select is(
  (select available_quantity from public.product_variant_public_availability where variant_id = '00000000-0000-4000-8000-000000000002'),
  4::numeric(12,3),
  'C4: authenticated reads C2 available_quantity = 4'
);
reset role;
reset request.jwt.claims;

-- C5: selecting from product_variant_availability fails with 42501 for anon and authenticated; service_role succeeds
set local role anon;
select throws_ok(
  $$select * from public.product_variant_availability$$,
  '42501',
  null,
  'C5: anon cannot select from product_variant_availability'
);
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000b2","role":"authenticated"}';
select throws_ok(
  $$select * from public.product_variant_availability$$,
  '42501',
  null,
  'C5: authenticated cannot select from product_variant_availability'
);
reset role;
reset request.jwt.claims;
select is(
  has_any_column_privilege('anon', 'public.product_variant_availability', 'SELECT'),
  false,
  'C5: anon has no column privilege on product_variant_availability'
);
select is(
  has_any_column_privilege('authenticated', 'public.product_variant_availability', 'SELECT'),
  false,
  'C5: authenticated has no column privilege on product_variant_availability'
);
set local role service_role;
select lives_ok(
  $$select * from public.product_variant_availability$$,
  'C5: service_role can select from product_variant_availability'
);
reset role;

-- C6: reservations_view security_invoker in reloptions, staff see reservations, customer sees none, anon 42501
select is(
  (select 'security_invoker=true' = ANY(c.reloptions) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'reservations_view'),
  true,
  'C6: reservations_view has security_invoker=true in reloptions'
);
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated"}';
select is(
  (select count(*) from public.reservations_view)::integer,
  6,
  'C6: staff see fixture reservations'
);
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000b2","role":"authenticated"}';
select is(
  (select count(*) from public.reservations_view)::integer,
  0,
  'C6: signed-in customer sees none'
);
reset role;
reset request.jwt.claims;
set local role anon;
select throws_ok(
  $$select * from public.reservations_view$$,
  '42501',
  null,
  'C6: anon gets 42501 on reservations_view'
);
reset role;

-- C7: allow_negative_stock and negative_stock_override types/defaults and negative stock behavior
select col_type_is('public', 'site_settings', 'allow_negative_stock', 'boolean', 'C7: site_settings.allow_negative_stock is boolean');
select col_not_null('public', 'site_settings', 'allow_negative_stock', 'C7: site_settings.allow_negative_stock is not null');
select col_default_is('public', 'site_settings', 'allow_negative_stock', 'false', 'C7: site_settings.allow_negative_stock default false');
select col_type_is('public', 'stock_movements', 'negative_stock_override', 'boolean', 'C7: stock_movements.negative_stock_override is boolean');
select col_not_null('public', 'stock_movements', 'negative_stock_override', 'C7: stock_movements.negative_stock_override is not null');
select col_default_is('public', 'stock_movements', 'negative_stock_override', 'false', 'C7: stock_movements.negative_stock_override default false');

select throws_ok(
  $$insert/*test*/into public.stock_movements (variant_id, quantity_delta, reason) values ('00000000-0000-4000-8000-000000000007', -1, 'manual_adjustment')$$,
  'ST001',
  null,
  'C7: movement taking stock below zero fails with ST001'
);
update public.site_settings set allow_negative_stock = true;
select lives_ok(
  $$insert/*test*/into public.stock_movements (id, variant_id, quantity_delta, reason) values ('00000000-0000-4000-8000-000000000071', '00000000-0000-4000-8000-000000000007', -1, 'manual_adjustment')$$,
  'C7: movement accepted when allow_negative_stock is true'
);
select is(
  (select negative_stock_override from public.stock_movements where id = '00000000-0000-4000-8000-000000000071'),
  true,
  'C7: negative_stock_override is true'
);
update public.site_settings set allow_negative_stock = false;

-- C8: decrement_order_stock refusals and acceptances
set local role service_role;
select throws_ok(
  $$select public.decrement_order_stock('00000000-0000-4000-8000-000000000081'::uuid, jsonb_build_array(jsonb_build_object('variant_id', '00000000-0000-4000-8000-000000000008'::uuid, 'quantity', 3)))$$,
  'ST014',
  null,
  'C8: order for 3 refused with ST014'
);
select is(
  (select count(*) from public.stock_movements where reference_id = '00000000-0000-4000-8000-000000000081'),
  0::bigint,
  'C8: no movement written for refused order'
);
select is(
  (select on_hand from public.product_variants where id = '00000000-0000-4000-8000-000000000008'),
  5::numeric,
  'C8: on_hand remains at 5'
);
select lives_ok(
  $$select public.decrement_order_stock('00000000-0000-4000-8000-000000000082'::uuid, jsonb_build_array(jsonb_build_object('variant_id', '00000000-0000-4000-8000-000000000008'::uuid, 'quantity', 1)))$$,
  'C8: order for 1 accepted'
);
select is(
  (select on_hand from public.product_variants where id = '00000000-0000-4000-8000-000000000008'),
  4::numeric,
  'C8: on_hand is 4'
);
select results_eq(
  $$select quantity_delta, reason::text, reference_type from public.stock_movements where reference_id = '00000000-0000-4000-8000-000000000082'$$,
  $$values (-1::numeric(12,3), 'online_sale'::text, 'order'::text)$$,
  'C8: exactly one online_sale movement of -1 for that order'
);
reset role;

-- C9: fulfil_reservation shortfall refusal and full payment success
set local role service_role;
select throws_ok(
  $$select public.fulfil_reservation('00000000-0000-4000-8000-000000000019'::uuid, '00000000-0000-4000-8000-0000000000b1'::uuid, 10)$$,
  'ST015',
  null,
  'C9: fulfil_reservation with shortfall fails with ST015'
);
select is(
  (select status from public.reservations where id = '00000000-0000-4000-8000-000000000019'),
  'active',
  'C9: reservation stays active'
);
select is(
  (select count(*) from public.stock_movements where reference_type = 'reservation' and reference_id = '00000000-0000-4000-8000-000000000019'),
  0::bigint,
  'C9: no movement refers to failed reservation'
);
select lives_ok(
  $$select public.fulfil_reservation('00000000-0000-4000-8000-000000000019'::uuid, '00000000-0000-4000-8000-0000000000b1'::uuid, 30)$$,
  'C9: fulfil_reservation with full payment succeeds'
);
select is(
  (select status from public.reservations where id = '00000000-0000-4000-8000-000000000019'),
  'fulfilled',
  'C9: reservation status becomes fulfilled'
);
select results_eq(
  $$select quantity_delta, reason::text, reference_type from public.stock_movements where reference_type = 'reservation' and reference_id = '00000000-0000-4000-8000-000000000019'$$,
  $$values (-1::numeric(12,3), 'counter_sale'::text, 'reservation'::text)$$,
  'C9: exactly one counter_sale movement whose reference_type is reservation and quantity is -1'
);
reset role;

select * from finish();
rollback;

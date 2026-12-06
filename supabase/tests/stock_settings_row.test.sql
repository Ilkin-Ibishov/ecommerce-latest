-- Tests that decrement_order_stock and trg_apply_stock_movement still enforce ST014 reserved stock when site_settings has no row.
-- Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

-- Fixtures: staff and customer users, product, and variants (each with on_hand 5 and active reservation of 4 -> available 1)
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000f0b1', 'ssr-staff@example.invalid'),
  ('00000000-0000-4000-8000-00000000f0b2', 'ssr-customer@example.invalid');

set local session_replication_role = replica;
update public.users set role = 'staff' where id = '00000000-0000-4000-8000-00000000f0b1';
set local session_replication_role = origin;

insert into public.products (id, slug, price)
values ('00000000-0000-4000-8000-00000000f0a0', 'pt-stock-settings-row', 50);

insert into public.product_variants (id, product_id, price, is_default) values
  ('00000000-0000-4000-8000-00000000f001', '00000000-0000-4000-8000-00000000f0a0', 50, true),
  ('00000000-0000-4000-8000-00000000f002', '00000000-0000-4000-8000-00000000f0a0', 50, false),
  ('00000000-0000-4000-8000-00000000f003', '00000000-0000-4000-8000-00000000f0a0', 50, false),
  ('00000000-0000-4000-8000-00000000f004', '00000000-0000-4000-8000-00000000f0a0', 50, false),
  ('00000000-0000-4000-8000-00000000f005', '00000000-0000-4000-8000-00000000f0a0', 50, false),
  ('00000000-0000-4000-8000-00000000f006', '00000000-0000-4000-8000-00000000f0a0', 50, false);

select public.set_variant_stock_safe(v.id, v.qty)
from (values
  ('00000000-0000-4000-8000-00000000f001'::uuid, 5::numeric),
  ('00000000-0000-4000-8000-00000000f002'::uuid, 5::numeric),
  ('00000000-0000-4000-8000-00000000f003'::uuid, 5::numeric),
  ('00000000-0000-4000-8000-00000000f004'::uuid, 5::numeric),
  ('00000000-0000-4000-8000-00000000f005'::uuid, 5::numeric),
  ('00000000-0000-4000-8000-00000000f006'::uuid, 5::numeric)
) as v(id, qty);

insert into public.reservations (id, reservation_number, variant_id, quantity, customer_name, customer_phone, status, agreed_price, paid_amount, created_by, expires_at) values
  ('00000000-0000-4000-8000-00000000f011', 'PGTAP-SSR-001', '00000000-0000-4000-8000-00000000f001', 4, 'Alice', '+994501111111', 'active', 200, 50, '00000000-0000-4000-8000-00000000f0b1', null),
  ('00000000-0000-4000-8000-00000000f012', 'PGTAP-SSR-002', '00000000-0000-4000-8000-00000000f002', 4, 'Bob', '+994502222222', 'active', 200, 50, '00000000-0000-4000-8000-00000000f0b1', null),
  ('00000000-0000-4000-8000-00000000f013', 'PGTAP-SSR-003', '00000000-0000-4000-8000-00000000f003', 4, 'Charlie', '+994503333333', 'active', 200, 50, '00000000-0000-4000-8000-00000000f0b1', null),
  ('00000000-0000-4000-8000-00000000f014', 'PGTAP-SSR-004', '00000000-0000-4000-8000-00000000f004', 4, 'Diana', '+994504444444', 'active', 200, 50, '00000000-0000-4000-8000-00000000f0b1', null),
  ('00000000-0000-4000-8000-00000000f015', 'PGTAP-SSR-005', '00000000-0000-4000-8000-00000000f005', 4, 'Evan', '+994505555555', 'active', 200, 50, '00000000-0000-4000-8000-00000000f0b1', null),
  ('00000000-0000-4000-8000-00000000f016', 'PGTAP-SSR-006', '00000000-0000-4000-8000-00000000f006', 4, 'Frank', '+994506666666', 'active', 200, 50, '00000000-0000-4000-8000-00000000f0b1', null);

-- 1. Row present with allow_negative_stock = false (default)
set local role service_role;
select throws_ok(
  $$select public.decrement_order_stock('00000000-0000-4000-8000-00000000f081'::uuid, jsonb_build_array(jsonb_build_object('variant_id', '00000000-0000-4000-8000-00000000f001'::uuid, 'quantity', 3)))$$,
  'ST014', null, 'default allow_negative_stock=false: decrement_order_stock for 3 raises ST014'
);
reset role;

select throws_ok(
  $$insert into public.stock_movements (variant_id, quantity_delta, reason) values ('00000000-0000-4000-8000-00000000f001', -3, 'online_sale')$$,
  'ST014', null, 'default allow_negative_stock=false: online_sale movement of -3 raises ST014'
);

set local role service_role;
select lives_ok(
  $$select public.decrement_order_stock('00000000-0000-4000-8000-00000000f082'::uuid, jsonb_build_array(jsonb_build_object('variant_id', '00000000-0000-4000-8000-00000000f001'::uuid, 'quantity', 1)))$$,
  'default allow_negative_stock=false: decrement_order_stock for 1 succeeds'
);
reset role;

select lives_ok(
  $$insert into public.stock_movements (variant_id, quantity_delta, reason) values ('00000000-0000-4000-8000-00000000f002', -1, 'online_sale')$$,
  'default allow_negative_stock=false: online_sale movement of -1 succeeds'
);

-- 2. Row present with allow_negative_stock = true
update public.site_settings set allow_negative_stock = true;

set local role service_role;
select lives_ok(
  $$select public.decrement_order_stock('00000000-0000-4000-8000-00000000f083'::uuid, jsonb_build_array(jsonb_build_object('variant_id', '00000000-0000-4000-8000-00000000f003'::uuid, 'quantity', 3)))$$,
  'allow_negative_stock=true: decrement_order_stock for 3 succeeds'
);
reset role;

select lives_ok(
  $$insert into public.stock_movements (variant_id, quantity_delta, reason) values ('00000000-0000-4000-8000-00000000f004', -3, 'online_sale')$$,
  'allow_negative_stock=true: online_sale movement of -3 succeeds'
);

-- 3. site_settings row deleted inside the transaction
delete from public.site_settings;

select is(
  (select count(*) from public.site_settings),
  0::bigint,
  'site_settings has 0 rows after delete'
);

set local role service_role;
select throws_ok(
  $$select public.decrement_order_stock('00000000-0000-4000-8000-00000000f084'::uuid, jsonb_build_array(jsonb_build_object('variant_id', '00000000-0000-4000-8000-00000000f005'::uuid, 'quantity', 3)))$$,
  'ST014', null, 'site_settings missing: decrement_order_stock for 3 still raises ST014'
);
reset role;

select throws_ok(
  $$insert into public.stock_movements (variant_id, quantity_delta, reason) values ('00000000-0000-4000-8000-00000000f005', -3, 'online_sale')$$,
  'ST014', null, 'site_settings missing: online_sale movement of -3 still raises ST014'
);

set local role service_role;
select lives_ok(
  $$select public.decrement_order_stock('00000000-0000-4000-8000-00000000f085'::uuid, jsonb_build_array(jsonb_build_object('variant_id', '00000000-0000-4000-8000-00000000f005'::uuid, 'quantity', 1)))$$,
  'site_settings missing: decrement_order_stock for 1 succeeds'
);
reset role;

select lives_ok(
  $$insert into public.stock_movements (variant_id, quantity_delta, reason) values ('00000000-0000-4000-8000-00000000f006', -1, 'online_sale')$$,
  'site_settings missing: online_sale movement of -1 succeeds'
);

select * from finish();
rollback;

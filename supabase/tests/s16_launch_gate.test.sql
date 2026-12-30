-- S16 launch gate (docs/tasks/s16-launch-gate.md criteria 2-4; docs/archive/audits/s16-isolation-review.md).
-- The caller is store A (the first store) through the service-role client with its x-store-id header, as the API
-- calls the database. Store B holds the rows. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000016e0', 'pgtap-s16-b');
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-4000-8000-0000000016a2', 's16-b@example.invalid', '{"store_id":"00000000-0000-4000-8000-0000000016e0"}'::jsonb);
insert into public.products (id, slug, price, store_id)
values ('00000000-0000-4000-8000-0000000016b0', 'pgtap-s16-b', 10, '00000000-0000-4000-8000-0000000016e0');
insert into public.product_variants (id, product_id, price, is_default, store_id)
values ('00000000-0000-4000-8000-0000000016b1', '00000000-0000-4000-8000-0000000016b0', 10, true,
        '00000000-0000-4000-8000-0000000016e0');
insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, subtotal_azn, total_azn, store_id)
values ('00000000-0000-4000-8000-0000000016c1', '00000000-0000-4000-8000-0000000016a2', 'B', '+994500000016', 'x', 10, 10, '00000000-0000-4000-8000-0000000016e0');
insert into public.coupons (id, code, discount_type, discount_value, store_id)
values ('00000000-0000-4000-8000-0000000016d1', 'S16B', 'fixed', 1, '00000000-0000-4000-8000-0000000016e0');

set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-000000000001"}';

-- A1: the availability view keeps only the caller's store.
select is((select count(*)::int from public.product_variant_availability
           where variant_id = '00000000-0000-4000-8000-0000000016b1'), 0,
  'store A does not see store B''s stock in product_variant_availability');

-- D1, D2, D3: functions refuse another store's ids before reading them.
select throws_ok(
  $$select * from public.set_order_delivery_fee(null, '00000000-0000-4000-8000-0000000016c1',
    (select delivery_fee_azn from public.orders where id = '00000000-0000-4000-8000-0000000016c1'))$$,
  '42501', 'row belongs to another store', 'set_order_delivery_fee refuses another store''s order');
select throws_ok(
  $$select public.set_user_role(null, '00000000-0000-4000-8000-0000000016a2', 'staff')$$,
  '42501', 'row belongs to another store', 'set_user_role refuses another store''s user');
select throws_ok(
  $$select public.place_order('00000000-0000-4000-8000-0000000016c9', null, 'A', '+994500000017', 'x', 10, 1, 9,
    '[]'::jsonb, null, null, '00000000-0000-4000-8000-0000000016d1')$$,
  '42501', 'row belongs to another store', 'place_order refuses another store''s coupon');

-- D4: the legacy stock writers treat another store's variant or product as unknown (ST002), like a missing id.
select throws_ok($$select public.set_variant_stock_safe('00000000-0000-4000-8000-0000000016b1', 10)$$,
  'ST002', null, 'set_variant_stock_safe: another store''s variant is not found');
select throws_ok($$select public.set_product_stock_safe('00000000-0000-4000-8000-0000000016b0', 10)$$,
  'ST002', null, 'set_product_stock_safe: another store''s product is not found');
select throws_ok($$select public.decrement_stock_safe('00000000-0000-4000-8000-0000000016b1', 1)$$,
  'ST002', null, 'decrement_stock_safe: another store''s variant is not found');
select throws_ok($$select public.increment_stock('00000000-0000-4000-8000-0000000016b1', 1)$$,
  'ST002', null, 'increment_stock: another store''s variant is not found');

-- Store B sees its own stock (the filter is not "nothing for everyone").
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-0000000016e0"}';
select is((select count(*)::int from public.product_variant_availability
           where variant_id = '00000000-0000-4000-8000-0000000016b1'), 1,
  'store B sees its own stock');
reset role;
reset request.jwt.claims;
reset request.headers;

-- A2: only a user the server created for the store is found by its internal address.
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-4000-8000-0000000016a3', '994500000018.00000000-0000-4000-8000-0000000016e0@phoneauth.internal', '{}'::jsonb),
  ('00000000-0000-4000-8000-0000000016a4', '994500000019.00000000-0000-4000-8000-0000000016e0@phoneauth.internal',
   '{"store_id":"00000000-0000-4000-8000-0000000016e0"}'::jsonb),
  ('00000000-0000-4000-8000-0000000016a5', '994500000020.00000000-0000-4000-8000-0000000016e0@phoneauth.internal',
   '{"store_id":"00000000-0000-4000-8000-000000000001"}'::jsonb);
select is(public.find_auth_user_id_by_email('994500000018.00000000-0000-4000-8000-0000000016e0@phoneauth.internal'), null,
  'a self-made Auth user (no store in app_metadata) is not adopted');
select is(public.find_auth_user_id_by_email('994500000019.00000000-0000-4000-8000-0000000016e0@phoneauth.internal'),
  '00000000-0000-4000-8000-0000000016a4'::uuid, 'a server-created user of the store is found');
select is(public.find_auth_user_id_by_email('994500000020.00000000-0000-4000-8000-0000000016e0@phoneauth.internal'), null,
  'a user whose app_metadata names another store is not adopted');

-- Criterion 3: no table or view grants TRUNCATE, TRIGGER, REFERENCES or MAINTAIN to the browser roles.
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
           cross join (values ('anon'), ('authenticated')) r(role)
           cross join (values ('TRUNCATE'), ('TRIGGER'), ('REFERENCES'), ('MAINTAIN')) p(priv)
           where n.nspname in ('public', 'private') and c.relkind in ('r', 'p', 'v', 'm', 'f')
             and has_table_privilege(r.role, c.oid, p.priv)), 0,
  'anon and authenticated hold no TRUNCATE, TRIGGER, REFERENCES or MAINTAIN');
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname in ('public', 'private') and c.relkind = 'S'
             and (has_sequence_privilege('anon', c.oid, 'UPDATE') or has_sequence_privilege('authenticated', c.oid, 'UPDATE'))), 0,
  'anon and authenticated cannot setval any sequence');

-- New objects get nothing for the browser roles unless a migration grants it.
create table public.pgtap_s16_new_table (id int);
alter table public.pgtap_s16_new_table enable row level security;
create function public.pgtap_s16_new_fn() returns int language sql as 'select 1';
select ok(not has_table_privilege('anon', 'public.pgtap_s16_new_table', 'SELECT'), 'a new table grants anon nothing');
select ok(not has_table_privilege('authenticated', 'public.pgtap_s16_new_table', 'TRUNCATE'),
  'a new table grants authenticated no TRUNCATE');
select ok(not exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
           where p.oid = 'public.pgtap_s16_new_fn()'::regprocedure
             and a.grantee in ('anon'::regrole, 'authenticated'::regrole)),
  'a new function grants anon and authenticated nothing by name (EXECUTE through PUBLIC stays, see the migration)');
select ok(has_function_privilege('service_role', 'public.pgtap_s16_new_fn()', 'EXECUTE'), 'service_role keeps EXECUTE on new functions');

-- Criterion 4: SECURITY DEFINER functions the browser roles may call are exactly the reviewed ones.
-- private.public_variant_availability_for is the per-product form of public_variant_availability (20261230100000).
-- #537: has_my_permission backs the RBAC read policies and answers only for auth.uid() (rbac-v1.md §7).
-- #566: private.order_hold_queue_rows backs the order_hold_queue view; it returns rows only to holders of stock.view,
-- counter.view or orders.view, in their own store (20261221160000).
select set_eq(
  $$select n.nspname || '.' || p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where p.prosecdef and n.nspname in ('public', 'private')
      and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))$$,
  $$values ('public.current_store_id'), ('public.is_admin'), ('public.is_store_admin'), ('public.has_my_permission'),
           ('private.category_is_visible'), ('private.public_variant_availability'), ('private.public_variant_availability_for'),
           ('private.order_hold_queue_rows')$$,
  'only the reviewed SECURITY DEFINER functions are callable by anon or authenticated');

select * from finish();
rollback;

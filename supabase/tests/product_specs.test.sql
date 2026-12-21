-- Product specs: RLS, grants, public read, API-only write, and cascade delete.
-- Since #540 F4 (rbac-v1 §9.4, S34) the owner's browser session no longer writes specs ("ProductSpecs: admin write"
-- and the authenticated write grants are gone); the API (service_role) does. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin@example.invalid'),
  ('00000000-0000-4000-8000-0000000000a2', 'customer@example.invalid');

set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000000a1';
set local session_replication_role = origin;

insert into public.products (id, slug, price) values
  ('00000000-0000-4000-8000-0000000000b1', 'test-product-specs', 10.00);

select is(
  (select c.relrowsecurity
   from pg_class c
   join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname = 'product_specs'),
  true,
  'RLS is enabled on public.product_specs'
);

select is(
  has_table_privilege('anon', 'public.product_specs', 'TRUNCATE'),
  false,
  'anon has no TRUNCATE privilege on public.product_specs'
);

select is(
  has_table_privilege('authenticated', 'public.product_specs', 'TRUNCATE'),
  false,
  'authenticated has no TRUNCATE privilege on public.product_specs'
);

set local role service_role;

select lives_ok(
  $$insert into public.product_specs (product_id, spec_key, spec_value, sort_order)
    values ('00000000-0000-4000-8000-0000000000b1', 'Color', 'Red', 0)$$,
  'the API (service_role) can insert a spec'
);

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}';

select throws_ok(
  $$insert into public.product_specs (product_id, spec_key, spec_value, sort_order)
    values ('00000000-0000-4000-8000-0000000000b1', 'Size', 'L', 1)$$,
  '42501', null,
  'admin browser session cannot insert a spec'
);

select throws_ok(
  $$update public.product_specs set spec_value = 'Blue'
    where product_id = '00000000-0000-4000-8000-0000000000b1' and spec_key = 'Color'$$,
  '42501', null,
  'admin browser session cannot update a spec'
);

select is(
  (select spec_value from public.product_specs
   where product_id = '00000000-0000-4000-8000-0000000000b1' and spec_key = 'Color'),
  'Red',
  'admin reads the spec, unchanged'
);

select throws_ok(
  $$delete from public.product_specs
    where product_id = '00000000-0000-4000-8000-0000000000b1' and spec_key = 'Color'$$,
  '42501', null,
  'admin browser session cannot delete a spec'
);

reset role;
reset request.jwt.claims;
delete from public.product_specs
where product_id = '00000000-0000-4000-8000-0000000000b1' and spec_key = 'Color';

insert into public.product_specs (product_id, spec_key, spec_value, sort_order)
values ('00000000-0000-4000-8000-0000000000b1', 'Material', 'Cotton', 1);

set local role anon;
reset request.jwt.claims;
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-000000000001"}';

select is(
  (select count(*) from public.product_specs
   where product_id = '00000000-0000-4000-8000-0000000000b1'),
  1::bigint,
  'anon can select a spec row'
);

select throws_ok(
  $$insert into public.product_specs (product_id, spec_key, spec_value, sort_order)
    values ('00000000-0000-4000-8000-0000000000b1', 'Weight', '100g', 2)$$,
  '42501',
  null,
  'anon cannot insert a spec'
);

select throws_ok(
  $$update public.product_specs set spec_value = 'Silk'
    where product_id = '00000000-0000-4000-8000-0000000000b1'$$,
  '42501',
  null,
  'anon cannot update a spec'
);

select throws_ok(
  $$delete from public.product_specs
    where product_id = '00000000-0000-4000-8000-0000000000b1'$$,
  '42501',
  null,
  'anon cannot delete a spec'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}';

select is(
  (select count(*) from public.product_specs
   where product_id = '00000000-0000-4000-8000-0000000000b1'),
  1::bigint,
  'customer can select a spec row'
);

select throws_ok(
  $$insert into public.product_specs (product_id, spec_key, spec_value, sort_order)
    values ('00000000-0000-4000-8000-0000000000b1', 'Weight', '100g', 2)$$,
  '42501',
  null,
  'customer cannot insert a spec'
);

select throws_ok(
  $$update public.product_specs set spec_value = 'Silk'
    where product_id = '00000000-0000-4000-8000-0000000000b1'$$,
  '42501', null,
  'customer cannot update a spec'
);

select throws_ok(
  $$delete from public.product_specs
    where product_id = '00000000-0000-4000-8000-0000000000b1'$$,
  '42501', null,
  'customer cannot delete a spec'
);

reset role;
reset request.jwt.claims;

delete from public.products where id = '00000000-0000-4000-8000-0000000000b1';

select is(
  (select count(*) from public.product_specs
   where product_id = '00000000-0000-4000-8000-0000000000b1'),
  0::bigint,
  'deleting the product deletes its specs'
);

select * from finish();
rollback;

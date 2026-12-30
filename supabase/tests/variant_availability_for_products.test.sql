-- public.product_variant_availability_for(uuid[]) (20261230100000): only the asked products, only the caller's
-- store. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-000000af00e0', 'pgtap-avail-b');
insert into public.products (id, slug, price) values
  ('00000000-0000-4000-8000-000000af00a1', 'pgtap-avail-a1', 10),
  ('00000000-0000-4000-8000-000000af00a2', 'pgtap-avail-a2', 10);
insert into public.product_variants (id, product_id, price, is_default) values
  ('00000000-0000-4000-8000-000000af00b1', '00000000-0000-4000-8000-000000af00a1', 10, true),
  ('00000000-0000-4000-8000-000000af00b2', '00000000-0000-4000-8000-000000af00a2', 10, true);
insert into public.products (id, slug, price, store_id)
values ('00000000-0000-4000-8000-000000af00a3', 'pgtap-avail-b', 10, '00000000-0000-4000-8000-000000af00e0');
insert into public.product_variants (id, product_id, price, is_default, store_id)
values ('00000000-0000-4000-8000-000000af00b3', '00000000-0000-4000-8000-000000af00a3', 10, true,
        '00000000-0000-4000-8000-000000af00e0');

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-000000000001"}';
select results_eq(
  $$select variant_id from public.product_variant_availability_for(array['00000000-0000-4000-8000-000000af00a1']::uuid[])$$,
  $$values ('00000000-0000-4000-8000-000000af00b1'::uuid)$$,
  'anon gets the variants of the asked product only');
select is_empty(
  $$select 1 from public.product_variant_availability_for(array['00000000-0000-4000-8000-000000af00a3']::uuid[])$$,
  'another store''s product returns nothing');
select is_empty(
  $$select 1 from public.product_variant_availability_for('{}'::uuid[])$$, 'no ids, no rows');
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-000000af00e0"}';
select results_eq(
  $$select variant_id from public.product_variant_availability_for(array['00000000-0000-4000-8000-000000af00a3']::uuid[])$$,
  $$values ('00000000-0000-4000-8000-000000af00b3'::uuid)$$,
  'store B reads its own product (positive control)');
set local request.headers = '{}';
select is_empty(
  $$select 1 from public.product_variant_availability_for(array['00000000-0000-4000-8000-000000af00a1']::uuid[])$$,
  'anon with no store header sees nothing');
reset role;

select is(has_function_privilege('anon', 'public.product_variant_availability_for(uuid[])', 'EXECUTE'), true,
  'anon may call the function');
select is((select prosecdef from pg_proc where oid = 'public.product_variant_availability_for(uuid[])'::regprocedure),
  false, 'the public entry point runs as the caller');
select columns_are('public', 'product_variant_public_availability',
  array['variant_id', 'product_id', 'available_quantity'], 'the view is unchanged');

select * from finish();
rollback;

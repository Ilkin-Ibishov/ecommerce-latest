-- product_variant_public_availability is a security_invoker view over a narrow definer function.
-- Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

select ok(
  (select coalesce(c.reloptions, '{}') && array['security_invoker=true', 'security_invoker=on']
   from pg_class c where c.oid = 'public.product_variant_public_availability'::regclass),
  'view is security_invoker');

select columns_are('public', 'product_variant_public_availability',
  array['variant_id', 'product_id', 'available_quantity'], 'view exposes only the three safe columns');

select is(
  (select array_agg(privilege_type order by privilege_type)::text
   from information_schema.role_table_grants
   where table_schema = 'public' and table_name = 'product_variant_public_availability' and grantee = 'anon'),
  '{SELECT}', 'anon has SELECT only on the view');

select is(has_schema_privilege('anon', 'private', 'USAGE'), true, 'anon can use schema private');
select is(has_function_privilege('anon', 'private.public_variant_availability()', 'EXECUTE'), true,
  'anon can execute the availability function');

set local role anon;
select lives_ok($$select variant_id, product_id, available_quantity from public.product_variant_public_availability$$,
  'anon can read the view');
select throws_ok($$select on_hand from public.product_variant_availability limit 1$$, '42501', null,
  'anon still cannot read the full availability view');
reset role;

select * from finish();
rollback;

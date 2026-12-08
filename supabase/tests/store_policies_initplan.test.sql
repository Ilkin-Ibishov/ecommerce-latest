-- #208: store isolation policies evaluate current_store_id() once per statement (scalar subquery), not per row.
begin;
create extension if not exists pgtap with schema extensions;
select plan(3);

select is(
  (select count(*) from pg_policies
   where schemaname = 'public' and policyname in ('store_isolation', 'store_api_scope')
     and (qual !~* 'select' or (with_check is not null and with_check !~* 'select'))),
  0::bigint,
  'no store policy calls current_store_id() per row');

select cmp_ok(
  (select count(*) from pg_policies where schemaname = 'public' and policyname = 'store_isolation'),
  '>', 40::bigint, 'store_isolation policies still exist on the tenant tables');

select is(
  (select count(*) from pg_policies where schemaname = 'public' and policyname = 'store_isolation')
  - (select count(*) from pg_policies where schemaname = 'public' and policyname = 'store_api_scope'),
  0::bigint, 'every store_isolation policy has its store_api_scope twin');

select * from finish();
rollback;

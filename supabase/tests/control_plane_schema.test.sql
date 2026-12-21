-- Control plane in schema control_plane of the shared database (design note control-plane-schema).
-- Deny by default, its default row, and platform admins kept out of the store customer list.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

select has_schema('control_plane', 'schema control_plane exists');

select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'control_plane' and c.relkind = 'r'), 16, 'control_plane holds the 16 control-plane tables');

select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'control_plane' and c.relkind = 'r' and not c.relrowsecurity), 0,
  'every control_plane table has row level security');

select is((select count(*)::int from pg_policies where schemaname = 'control_plane'), 0,
  'no policy opens a control_plane table');

select ok(not has_schema_privilege('anon', 'control_plane', 'USAGE'), 'anon cannot use schema control_plane');
select ok(not has_schema_privilege('authenticated', 'control_plane', 'USAGE'), 'authenticated cannot use schema control_plane');
select ok(has_table_privilege('service_role', 'control_plane.stores', 'INSERT'), 'service_role writes the store registry');

select is((select count(*)::int from control_plane.billing_config where id = 1), 1, 'billing_config has its one default row');

-- A new sign-in account gets a customer row in the first store; becoming a platform admin removes it.
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000c1', 'cp-admin@example.invalid');
select is((select count(*)::int from public.users where id = '00000000-0000-4000-8000-0000000000c1'), 1,
  'the new account first gets a store customer row');
insert into control_plane.platform_admins (user_id) values ('00000000-0000-4000-8000-0000000000c1');
select is((select count(*)::int from public.users where id = '00000000-0000-4000-8000-0000000000c1'), 0,
  'becoming a platform admin removes the store customer row');
select is((select count(*)::int from control_plane.platform_admins where user_id = '00000000-0000-4000-8000-0000000000c1'), 1,
  'the platform admin row is kept');

-- A store member cannot become a platform admin.
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000c2', 'cp-staff@example.invalid');
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-0000000000c2';
select throws_ok($$insert into control_plane.platform_admins (user_id) values ('00000000-0000-4000-8000-0000000000c2')$$,
  '23514', null, 'a store staff account cannot become a platform admin');
select is((select role from public.users where id = '00000000-0000-4000-8000-0000000000c2'), 'staff',
  'the refused staff account is unchanged');

select * from finish();
rollback;

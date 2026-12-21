-- #537 (docs/design-notes/rbac-v1.md §6.3, §15.3 item 5; O9): the browser's read policies on the role tables call
-- has_my_permission, which reads the same tables as their owner, so a read does not recurse. A seller reads only
-- their own role; a holder of employees.view reads every role of the store. Ids use 00000000-0000-4000-8000-000005373.
-- Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000005373a01', 'k5373-seller@example.invalid'),
  ('00000000-0000-4000-8000-000005373a02', 'k5373-manager@example.invalid'),
  ('00000000-0000-4000-8000-000005373a03', 'k5373-owner@example.invalid');
select set_config('k.owner', coalesce((select id::text from public.users where role = 'admin'
  and store_id = public.default_store_id() limit 1), '00000000-0000-4000-8000-000005373a03'), true);
select public.set_user_role(current_setting('k.owner')::uuid, current_setting('k.owner')::uuid, 'admin');
select public.set_user_role(current_setting('k.owner')::uuid, '00000000-0000-4000-8000-000005373a01', 'staff');
select set_config('k.mgr', public.create_store_role(current_setting('k.owner')::uuid, 'Menecer pgtap', null, 'manager', null)::text, true);
select public.set_user_role(current_setting('k.owner')::uuid, '00000000-0000-4000-8000-000005373a02', 'staff',
  current_setting('k.mgr')::uuid);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000005373a01","role":"authenticated"}';
select lives_ok($$select count(*) from public.store_roles$$, 'a seller reads store_roles without a recursion error');
select is((select array_agg(name) from public.store_roles), array['Satıcı'], 'a seller sees only their own role');
select is((select count(*)::int from public.store_role_permissions), 7, 'and only its keys');
select throws_ok($$update public.store_roles set name = 'x'$$, '42501', null, 'nobody writes roles from the browser');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000005373a02","role":"authenticated"}';
select ok((select count(*) from public.store_roles) >= 2, 'a holder of employees.view reads every role');
select throws_ok($$update public.users set store_role_id = null where id = '00000000-0000-4000-8000-000005373a02'$$,
  '42501', null, 'nobody writes their own store role from the browser');
reset role;

select * from finish();
rollback;

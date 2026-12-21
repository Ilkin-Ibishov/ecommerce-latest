-- #537 (docs/design-notes/rbac-v1.md §7, §15.3 item 2; Y1, O9, O10): who may call the permission checks and what they
-- answer. Ids use the prefix 00000000-0000-4000-8000-000005370. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000005370a01', 'k537-seller@example.invalid'),
  ('00000000-0000-4000-8000-000005370a02', 'k537-courier@example.invalid'),
  ('00000000-0000-4000-8000-000005370a03', 'k537-customer@example.invalid'),
  ('00000000-0000-4000-8000-000005370a04', 'k537-owner@example.invalid');
-- The default store's owner: the existing one, or this test's.
select set_config('k537.owner', coalesce((select id::text from public.users where role = 'admin'
  and store_id = public.default_store_id() limit 1), '00000000-0000-4000-8000-000005370a04'), true);
select public.set_user_role(current_setting('k537.owner')::uuid, current_setting('k537.owner')::uuid, 'admin');
select public.set_user_role(current_setting('k537.owner')::uuid, '00000000-0000-4000-8000-000005370a01', 'staff');
select public.set_user_role(current_setting('k537.owner')::uuid, '00000000-0000-4000-8000-000005370a02', 'courier');

select ok(not has_function_privilege('authenticated', 'public.has_permission(uuid, text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.has_permission(uuid, text)', 'EXECUTE'),
  'has_permission is not callable from the browser (Y1)');
select ok(not has_function_privilege('authenticated', 'public.get_team_access(uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.require_permission(uuid, text[])', 'EXECUTE'),
  'get_team_access and require_permission are server only');
select ok(has_function_privilege('authenticated', 'public.has_my_permission(text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.has_my_permission(text)', 'EXECUTE'),
  'has_my_permission: signed-in callers only');
select ok(has_function_privilege('store_api', 'public.has_permission(uuid, text)', 'EXECUTE'), 'the API checks anyone');

select ok(public.has_permission(current_setting('k537.owner')::uuid, 'employees.manage')
  and public.has_permission(current_setting('k537.owner')::uuid, 'orders.delivery_fee'), 'the owner has every key (D3)');
select ok(public.has_permission('00000000-0000-4000-8000-000005370a01', 'counter.manage'), 'a seller has a Seller key');
select ok(not public.has_permission('00000000-0000-4000-8000-000005370a01', 'money.view'), 'a seller lacks money.view');
select ok(not public.has_permission('00000000-0000-4000-8000-000005370a02', 'orders.view'), 'a courier has no key');
select ok(not public.has_permission('00000000-0000-4000-8000-000005370a03', 'orders.view'), 'a customer has no key');
select ok(not public.has_permission('00000000-0000-4000-8000-000005370a01', 'no.such_key'),
  'an unknown key is simply false');
select is((select cardinality(permissions) from public.get_team_access(current_setting('k537.owner')::uuid)), 24,
  'get_team_access gives the owner all 24 keys');
select is((select row(role, store_role_name, cardinality(permissions))::text
  from public.get_team_access('00000000-0000-4000-8000-000005370a01')), '(staff,Satıcı,7)',
  'get_team_access gives a seller the default role and its 7 keys');
select is((select row(role, store_role_id, permissions)::text from public.get_team_access('00000000-0000-4000-8000-000005370a02')),
  '(courier,,{})', 'a courier gets no keys');
select throws_ok($$select public.require_permission('00000000-0000-4000-8000-000005370a01', array['money.view','money.out'])$$,
  'RB001', null, 'require_permission raises RB001 without any of the keys');
select is(public.require_permission('00000000-0000-4000-8000-000005370a01', array['money.view','counter.view']), 'staff',
  'require_permission passes with any one key and returns the role');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000005370a01","role":"authenticated"}';
select ok(public.has_my_permission('orders.view') and not public.has_my_permission('employees.view'),
  'has_my_permission answers for the caller only');
reset role;

select * from finish();
rollback;

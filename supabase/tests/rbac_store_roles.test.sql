-- #537 (docs/design-notes/rbac-v1.md §8.1, §11, §15.2; S3, S15, S16, S18, S27, S33, S35, S45): roles a store creates,
-- edits and deletes, and who may move an employee between roles. Ids use the prefix 00000000-0000-4000-8000-000005372.
-- Two parallel creates at 19 roles and two parallel first sellers both serialise on advisory locks; they need two
-- sessions, so the integration tests cover them. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

insert into auth.users (id, email)
select ('00000000-0000-4000-8000-000005372a0' || n)::uuid, 'k5372-' || n || '@example.invalid' from generate_series(1, 7) n;
select set_config('k.owner', coalesce((select id::text from public.users where role = 'admin'
  and store_id = public.default_store_id() limit 1), '00000000-0000-4000-8000-000005372a07'), true);
select public.set_user_role(current_setting('k.owner')::uuid, current_setting('k.owner')::uuid, 'admin');
create function pg_temp.o() returns uuid language sql as $$ select current_setting('k.owner')::uuid $$;
create function pg_temp.u(p text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000005372a0' || p)::uuid $$;
create function pg_temp.r(p_name text) returns uuid language sql as $$
  select id from public.store_roles where store_id = public.default_store_id() and name = p_name $$;
create temp table k (n text primary key, id uuid);

-- Create (S16, S27).
select lives_ok($$insert into k select 'mgr', public.create_store_role(pg_temp.o(), ' Menecer ', null, 'manager', null)$$,
  'the owner copies a template');
select is((select row(name, source_template_key, is_default)::text from public.store_roles where id = (select id from k where n = 'mgr')),
  '(Menecer,manager,f)', 'the name is trimmed and the template is the label');
select is((select count(*)::int from public.store_role_permissions where role_id = (select id from k where n = 'mgr')), 21,
  'the copy holds the template''s keys');
select lives_ok($$insert into k select 'copy', public.create_store_role(pg_temp.o(), 'Menecer 2', null, null, (select id from k where n = 'mgr'))$$,
  'the owner copies another role');
select is((select source_template_key from public.store_roles where id = (select id from k where n = 'copy')), 'manager',
  'a copy of a role keeps the original template label (S16)');
select throws_ok($$select public.create_store_role(pg_temp.o(), 'menecer', null, 'seller', null)$$, 'RB011', null,
  'a name taken in any case is refused');
select throws_ok($$select public.create_store_role(pg_temp.o(), 'X', null, 'seller', (select id from k where n = 'mgr'))$$,
  'RB016', null, 'a template and a source role together are refused');
select throws_ok($$select public.create_store_role(pg_temp.o(), 'X', null, 'no_such', null)$$, 'RB016', null,
  'an unknown template is refused');
select public.create_store_role(pg_temp.o(), 'R' || n, null, 'cashier', null)
from generate_series(1, 20 - (select count(*)::int from public.store_roles where store_id = public.default_store_id())) n;
select throws_ok($$select public.create_store_role(pg_temp.o(), 'R21', null, 'cashier', null)$$, 'RB010', null,
  'the 21st role is refused (S27)');

-- Save (S45).
select throws_ok($$select public.save_store_role(pg_temp.o(), (select id from k where n = 'copy'), 'Menecer 2', null,
  array['orders.cancel'])$$, 'RB013', null, 'an open set (orders.cancel without orders.manage) is refused');
select throws_ok($$select public.save_store_role(pg_temp.o(), (select id from k where n = 'copy'), 'Menecer 2', null,
  array['orders.view', 'no.such'])$$, 'RB012', null, 'an unknown key is refused');
select is(public.save_store_role(pg_temp.o(), (select id from k where n = 'copy'), 'Menecer 2', 'desc',
  array['orders.view', 'orders.manage', 'orders.cancel', 'employees.view', 'employees.manage']) -> 'member_count', '0'::jsonb,
  'a closed set is saved and the member count returned');
select is((select array_agg(permission_key order by permission_key) from public.store_role_permissions
  where role_id = (select id from k where n = 'copy')),
  array['employees.manage', 'employees.view', 'orders.cancel', 'orders.manage', 'orders.view'], 'the keys are replaced');

-- Owner only (S3).
select public.set_user_role(pg_temp.o(), pg_temp.u('1'), 'staff', (select id from k where n = 'mgr'));
select throws_ok($$select public.create_store_role(pg_temp.u('1'), 'X', null, 'seller', null)$$, 'RB002', null,
  'an employee does not create roles, even a manager');
select throws_ok($$select public.delete_store_role(pg_temp.u('1'), (select id from k where n = 'copy'))$$, 'RB002', null,
  'an employee does not delete roles');

-- Delete (S15, S33).
select throws_ok($$select public.delete_store_role(pg_temp.o(), (select id from k where n = 'mgr'))$$, 'RB015', null,
  'a role with members cannot be deleted');
select public.set_user_role(pg_temp.o(), pg_temp.u('2'), 'staff');
select throws_ok($$select public.delete_store_role(pg_temp.o(), pg_temp.r('Satıcı'))$$, 'RB014', null,
  'the default role cannot be deleted');
select lives_ok($$select public.delete_store_role(pg_temp.o(), pg_temp.r('R1'))$$, 'an empty role is deleted');
select is((select changes ->> 'name' from public.audit_log where action = 'delete_store_role' order by created_at desc limit 1),
  'R1', 'the audit keeps the deleted role''s name');

-- Team changes (§11.2). u1: Menecer (21 keys, no employees.manage yet); give it employees.manage.
select public.save_store_role(pg_temp.o(), (select id from k where n = 'mgr'), 'Menecer', null,
  array(select permission_key from public.store_role_permissions where role_id = (select id from k where n = 'mgr'))
  || array['employees.manage']);
select lives_ok($$select public.change_team_member(pg_temp.u('1'), pg_temp.u('3'), 'staff', null)$$,
  'a manager adds a seller with the default role');
select is((select store_role_id from public.users where id = pg_temp.u('3')), pg_temp.r('Satıcı'), 'with the default role');
select throws_ok($$select public.change_team_member(pg_temp.u('1'), pg_temp.u('1'), 'customer', null)$$, 'RB022', null,
  'nobody changes their own role (rule 1)');
select throws_ok($$select public.change_team_member(pg_temp.u('1'), pg_temp.o(), 'customer', null)$$, 'ST043', null,
  'nobody changes the owner (rule 2)');
select public.delete_store_role(pg_temp.o(), pg_temp.r('R2'));
select lives_ok($$select public.create_store_role(pg_temp.o(), 'Kassa+', null, 'accountant', null)$$, 'a role with money.out');
select throws_ok($$select public.assign_store_role(pg_temp.u('1'), pg_temp.u('3'), pg_temp.r('Kassa+'))$$, 'RB024', null,
  'a manager cannot hand out money.out, which they lack (rule 4)');
select public.set_user_role(pg_temp.o(), pg_temp.u('4'), 'staff', pg_temp.r('Kassa+'));
select throws_ok($$select public.change_team_member(pg_temp.u('1'), pg_temp.u('4'), 'customer', null)$$, 'RB023', null,
  'a manager cannot remove someone with a key they lack (rule 3)');
select public.set_user_role(pg_temp.o(), pg_temp.u('5'), 'staff', (select id from k where n = 'mgr'));
select throws_ok($$select public.change_team_member(pg_temp.u('1'), pg_temp.u('5'), 'customer', null)$$, 'RB025', null,
  'peers who manage employees cannot remove each other (rule 5)');
select lives_ok($$select public.change_team_member(pg_temp.u('1'), pg_temp.u('3'), 'courier', null)$$,
  'a manager with orders.manage and money.manage makes a courier (rule 6)');
select public.save_store_role(pg_temp.o(), (select id from k where n = 'copy'), 'Menecer 2', null,
  array['orders.view', 'orders.manage', 'employees.view', 'employees.manage']);
select public.set_user_role(pg_temp.o(), pg_temp.u('6'), 'staff', (select id from k where n = 'copy'));
select throws_ok($$select public.change_team_member(pg_temp.u('6'), pg_temp.u('3'), 'customer', null)$$, 'RB023', null,
  'without money.manage nobody changes a courier (rule 6)');
select throws_ok($$select public.assign_store_role(pg_temp.o(), pg_temp.u('3'), pg_temp.r('Satıcı'))$$, 'RB020', null,
  'only a seller has a store role');
select throws_ok($$select public.change_team_member('00000000-0000-4000-8000-000005372a02', pg_temp.u('3'), 'customer', null)$$,
  'RB001', null, 'a seller without employees.manage changes nobody');

select * from finish();
rollback;

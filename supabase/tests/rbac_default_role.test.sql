-- #537 (docs/design-notes/rbac-v1.md §6.4, §8.2, §8.3, §15.1 T8, §15.3 item 3; S32, B3): every seller has a store role,
-- whatever path made them a seller; anyone else has none. Ids use the prefix 00000000-0000-4000-8000-000005371.
-- Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000005371a01', 'k5371-a@example.invalid'),
  ('00000000-0000-4000-8000-000005371a02', 'k5371-b@example.invalid'),
  ('00000000-0000-4000-8000-000005371a03', 'k5371-c@example.invalid'),
  ('00000000-0000-4000-8000-000005371a04', 'k5371-owner@example.invalid');
select set_config('k.owner', coalesce((select id::text from public.users where role = 'admin'
  and store_id = public.default_store_id() limit 1), '00000000-0000-4000-8000-000005371a04'), true);
select public.set_user_role(current_setting('k.owner')::uuid, current_setting('k.owner')::uuid, 'admin');
create function pg_temp.u(p text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000005371a' || p)::uuid $$;
create function pg_temp.role_of(p text) returns text language sql as $$
  select coalesce(r.name, '-') from public.users u left join public.store_roles r on r.id = u.store_role_id where u.id = pg_temp.u(p) $$;

select is(pg_temp.role_of('01'), '-', 'a customer has no store role');
select lives_ok($$select public.set_user_role(current_setting('k.owner')::uuid, pg_temp.u('01'), 'staff')$$,
  'the old 3-argument call still makes a seller (named arguments of the API keep working)');
select is(pg_temp.role_of('01'), 'Satıcı', 'a new seller gets the store''s default role');
select is((select count(*)::int from public.store_roles where store_id = public.default_store_id() and is_default), 1,
  'the store has one default role');
select is((select count(*)::int from public.store_role_permissions rp join public.store_roles r on r.id = rp.role_id
  where r.is_default and r.store_id = public.default_store_id()), 7, 'the default role holds the Seller keys');

select public.set_user_role(current_setting('k.owner')::uuid, pg_temp.u('02'), 'courier');
select is(pg_temp.role_of('02'), '-', 'a courier has no store role');
select public.set_user_role(current_setting('k.owner')::uuid, pg_temp.u('02'), 'staff');
select is(pg_temp.role_of('02'), 'Satıcı', 'courier to seller gets the default role (T8)');
select public.set_user_role(current_setting('k.owner')::uuid, pg_temp.u('02'), 'customer');
select is(pg_temp.role_of('02'), '-', 'seller to customer clears the role (T8)');

-- A plain write of users.role (the path an older API took) is covered by the trigger too.
update public.users set role = 'staff' where id = pg_temp.u('03');
select is(pg_temp.role_of('03'), 'Satıcı', 'a direct role write also gets the default role');
update public.users set store_role_id = (select id from public.store_roles
  where store_id = public.default_store_id() and is_default) where id = pg_temp.u('02');
select is(pg_temp.role_of('02'), '-', 'a customer given a store role has it cleared by the trigger');
set local session_replication_role = replica;
select throws_ok($$update public.users set store_role_id = (select id from public.store_roles
  where store_id = public.default_store_id() and is_default) where id = pg_temp.u('02')$$, '23514', null,
  'with the trigger bypassed, the invariant still refuses a customer with a role');
set local session_replication_role = origin;
select is((select count(*)::int from public.users where (role = 'staff') <> (store_role_id is not null)), 0,
  'the invariant holds for every row');
select ok((select convalidated from pg_constraint where conname = 'users_store_role_matches_role'),
  'the invariant is validated');
select throws_ok($$select public.set_user_role(current_setting('k.owner')::uuid, pg_temp.u('01'), 'staff',
  '00000000-0000-4000-8000-0000000000ff')$$, 'RB021', null, 'a role id outside the store is refused');
select throws_ok($$select public.set_user_role(current_setting('k.owner')::uuid, pg_temp.u('01'), 'courier',
  (select id from public.store_roles where store_id = public.default_store_id() and is_default))$$, 'RB021', null,
  'a role id with any role but staff is refused');

select * from finish();
rollback;

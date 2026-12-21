-- Issue #309: each store keeps at least one owner, whatever other stores hold.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

-- Stores C and D, each with one owner; store C also has a second user.
insert into public.stores (id, slug) values
  ('00000000-0000-4000-8000-0000000309c0', 'pgtap-309-c'),
  ('00000000-0000-4000-8000-0000000309d0', 'pgtap-309-d');
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-4000-8000-0000000309c1', 'owner-c-309@example.invalid', '{"store_id":"00000000-0000-4000-8000-0000000309c0"}'),
  ('00000000-0000-4000-8000-0000000309c2', 'second-c-309@example.invalid', '{"store_id":"00000000-0000-4000-8000-0000000309c0"}'),
  ('00000000-0000-4000-8000-0000000309d1', 'owner-d-309@example.invalid', '{"store_id":"00000000-0000-4000-8000-0000000309d0"}');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null
where id in ('00000000-0000-4000-8000-0000000309c1', '00000000-0000-4000-8000-0000000309d1');
set local session_replication_role = origin;

select is(
  (select count(*)::int from public.users
   where role = 'admin' and store_id = '00000000-0000-4000-8000-0000000309c0'),
  1, 'store C starts with one owner'
);

select throws_ok(
  $$update public.users set role = 'customer', store_role_id = null where id = '00000000-0000-4000-8000-0000000309c1'$$,
  'ST040', null, 'store C''s only owner cannot lose the role while store D has an owner'
);

select throws_ok(
  $$delete from public.users where id = '00000000-0000-4000-8000-0000000309c1'$$,
  'ST040', null, 'store C''s only owner cannot be deleted while store D has an owner'
);

select is(
  (select role from public.users where id = '00000000-0000-4000-8000-0000000309c1'),
  'admin', 'store C''s owner is unchanged'
);

-- An older store holding two admins may drop to one.
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000309c2';
set local session_replication_role = origin;
select lives_ok(
  $$update public.users set role = 'customer', store_role_id = null where id = '00000000-0000-4000-8000-0000000309c2'$$,
  'a store with two admins can drop to one'
);

select is(
  (select role from public.users where id = '00000000-0000-4000-8000-0000000309d1'),
  'admin', 'store D''s owner is untouched'
);

select * from finish();
rollback;

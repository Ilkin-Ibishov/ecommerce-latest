-- set_user_role writes its audit row into the changed user's store. #367: a service_role call must name that store.
begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000000f9', 'pgtap-audit-b');
insert into auth.users (id, email, raw_app_meta_data)
values ('00000000-0000-4000-8000-0000000000fa', 'audit-b@example.invalid', '{"store_id":"00000000-0000-4000-8000-0000000000f9"}'),
       ('00000000-0000-4000-8000-0000000000fb', 'audit-b2@example.invalid', '{"store_id":"00000000-0000-4000-8000-0000000000f9"}');

set local request.jwt.claims = '{"role":"service_role"}';
set local request.headers = '{}';

select throws_ok(
  $$select public.set_user_role('00000000-0000-4000-8000-0000000000fa', '00000000-0000-4000-8000-0000000000fa', 'admin')$$,
  '42501', null, 'set_user_role refuses a service_role call without a store header');

set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-0000000000f9"}';
select lives_ok(
  $$select public.set_user_role('00000000-0000-4000-8000-0000000000fa', '00000000-0000-4000-8000-0000000000fa', 'admin')$$,
  'set_user_role works with the user''s store header');
select is(
  (select store_id from public.audit_log where entity_id = '00000000-0000-4000-8000-0000000000fa' and action = 'change_user_role'),
  '00000000-0000-4000-8000-0000000000f9'::uuid, 'audit row carries the user''s store');

-- A session without JWT claims (default_store_id() is the first store) still writes the audit row in the user's store.
reset request.jwt.claims;
reset request.headers;
select public.set_user_role('00000000-0000-4000-8000-0000000000fa', '00000000-0000-4000-8000-0000000000fb', 'courier');
select is(
  (select store_id from public.audit_log where entity_id = '00000000-0000-4000-8000-0000000000fb' and action = 'change_user_role'),
  '00000000-0000-4000-8000-0000000000f9'::uuid, 'audit row carries the user''s store, not the session default');

select * from finish();
rollback;

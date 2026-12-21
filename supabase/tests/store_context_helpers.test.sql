-- T2: current_store_id(), is_store_admin(), jwt_store_id(), header_store_id().
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000000b2', 'pgtap-store-b');
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000e1', 'admin-a@example.invalid'),
  ('00000000-0000-4000-8000-0000000000e2', 'cust-b@example.invalid');

set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000000e1';
update public.users set store_id = '00000000-0000-4000-8000-0000000000b2'
  where id = '00000000-0000-4000-8000-0000000000e2';
set local session_replication_role = origin;

-- store_api: the signed claim decides. The role has no access to the pgTAP schema, so the
-- result is carried out in a setting and compared as the owner.
set local role store_api;
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-0000000000b2"}';
select set_config('t2.claim_ok', coalesce(public.current_store_id()::text, 'null'), true);
set local request.jwt.claims = '{"role":"store_api"}';
select set_config('t2.claim_missing', coalesce(public.current_store_id()::text, 'null'), true);
set local request.jwt.claims = '{"role":"store_api","store_id":"not-a-uuid"}';
select set_config('t2.claim_bad', coalesce(public.current_store_id()::text, 'null'), true);
reset role;
select is(current_setting('t2.claim_ok'), '00000000-0000-4000-8000-0000000000b2', 'store_api: claim is the store');
select is(current_setting('t2.claim_missing'), 'null', 'store_api without claim: no store');
select is(current_setting('t2.claim_bad'), 'null', 'store_api with malformed claim: no store, no error');

-- authenticated: the user's own store; claim and header cannot override it.
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000000e2","store_id":"00000000-0000-4000-8000-000000000001"}';
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-000000000001"}';
select is(public.current_store_id(), '00000000-0000-4000-8000-0000000000b2'::uuid, 'authenticated: users.store_id wins over claim and header');
select is(public.is_store_admin('00000000-0000-4000-8000-0000000000b2'), false, 'customer is not store admin');

set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000000e1"}';
select is(public.is_store_admin('00000000-0000-4000-8000-000000000001'), true, 'admin of store A is admin of A');
select is(public.is_store_admin('00000000-0000-4000-8000-0000000000b2'), false, 'admin of store A is not admin of B');
select is(public.is_store_admin(null), false, 'null store: not admin');

-- anon: only the header.
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-0000000000b2"}';
select is(public.current_store_id(), '00000000-0000-4000-8000-0000000000b2'::uuid, 'anon: header is the store');
set local request.headers = '{"x-store-id":"zzz"}';
select is(public.current_store_id(), null::uuid, 'anon with malformed header: no store, no error');
set local request.headers = '{}';
select is(public.current_store_id(), null::uuid, 'anon without header: no store');

-- service_role gets no store (it bypasses RLS and must pass store_id explicitly).
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select is(public.current_store_id(), null::uuid, 'service_role: no implicit store');

select * from finish();
rollback;

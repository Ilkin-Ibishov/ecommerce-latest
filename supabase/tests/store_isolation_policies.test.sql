-- T2 PR 2: store A cannot read or write store B through anon, authenticated or store_api.
-- Representative table: categories (public read; browser writes closed since #540 F4, so the cross-store update by
-- the owner of A is refused by the missing grant). The full matrix is a later PR.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000000b3', 'pgtap-iso-b');
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000f1', 'iso-admin-a@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000000f1';
set local session_replication_role = origin;

insert into public.categories (id, slug, store_id) values
  ('00000000-0000-4000-8000-0000000000f2', 'iso-cat-a', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-0000000000f3', 'iso-cat-b', '00000000-0000-4000-8000-0000000000b3');

-- anon: only the header's store; no header, nothing.
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-0000000000b3"}';
select is((select count(*) from public.categories where slug like 'iso-cat-%'), 1::bigint, 'anon + header B sees one category');
select is((select slug from public.categories where slug like 'iso-cat-%'), 'iso-cat-b', 'anon + header B sees B''s category');
set local request.headers = '{}';
select is((select count(*) from public.categories where slug like 'iso-cat-%'), 0::bigint, 'anon without header sees nothing');

-- authenticated admin of store A: A only, cannot write into B.
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000000f1"}';
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-0000000000b3"}';
select is((select slug from public.categories where slug like 'iso-cat-%'), 'iso-cat-a', 'admin of A sees only A even with header B');
select throws_ok(
  $$insert into public.categories (slug, store_id) values ('iso-x', '00000000-0000-4000-8000-0000000000b3')$$,
  '42501', null, 'admin of A cannot insert into B');
select throws_ok(
  $$update public.categories set slug = 'iso-hack' where id = '00000000-0000-4000-8000-0000000000f3'$$,
  '42501', null, 'admin of A cannot update a B row (no browser UPDATE since F4)');
select is((select count(*) from public.categories where slug = 'iso-hack'), 0::bigint, 'B row was not changed');

-- store_api: the claim's store only. Results travel out in settings (the role has no pgTAP access).
set local role store_api;
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-0000000000b3"}';
select set_config('t2.api_slug', (select string_agg(slug, ',') from public.categories where slug like 'iso-cat-%'), true);
insert into public.categories (id, slug, store_id) values ('00000000-0000-4000-8000-0000000000f4', 'iso-api-b', '00000000-0000-4000-8000-0000000000b3');
select set_config('t2.api_cross', (select (
  case when exists (select 1 from public.categories where id = '00000000-0000-4000-8000-0000000000f2') then 'visible' else 'hidden' end)), true);
reset role;
select is(current_setting('t2.api_slug'), 'iso-cat-b', 'store_api B sees only B');
select is(current_setting('t2.api_cross'), 'hidden', 'store_api B cannot see A row by id');
select is((select store_id from public.categories where slug = 'iso-api-b'), '00000000-0000-4000-8000-0000000000b3'::uuid, 'store_api insert for own store works');

-- store_api cannot insert into another store.
set local role store_api;
do $$ begin
  insert into public.categories (slug, store_id) values ('iso-bad', '00000000-0000-4000-8000-000000000001');
  perform set_config('t2.api_bad', 'inserted', true);
exception when insufficient_privilege then
  perform set_config('t2.api_bad', 'denied', true);
end $$;
reset role;
select is(current_setting('t2.api_bad'), 'denied', 'store_api B cannot insert into A');

select * from finish();
rollback;

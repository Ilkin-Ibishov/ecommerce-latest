-- T2 PR 8: a write that reaches the database through the API without a store is refused, not sent to the first store.
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000000b5', 'pgtap-default-b');

-- Direct database session (no request context): falls back to the first store.
reset request.jwt.claims;
select is(public.default_store_id(), '00000000-0000-4000-8000-000000000001'::uuid, 'no request context: first store');

-- API-style request without a store: no default store, and the write guard refuses the write (#367).
set local request.jwt.claims = '{"role":"service_role"}';
set local request.headers = '{}';
select is(public.default_store_id(), null::uuid, 'service_role without header: no default store');
select throws_ok(
  $$insert into public.categories (slug) values ('default-none')$$,
  '42501', null, 'insert without a store is refused (#367: the write guard stops it before NOT NULL)');

-- With the header the row lands in that store.
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-0000000000b5"}';
insert into public.categories (id, slug) values ('00000000-0000-4000-8000-0000000000c5', 'default-b');
select is((select store_id from public.categories where id = '00000000-0000-4000-8000-0000000000c5'),
  '00000000-0000-4000-8000-0000000000b5'::uuid, 'insert with header lands in the header store');

-- search_products-style reads are store-scoped through current_store_id().
select is(public.current_store_id(), '00000000-0000-4000-8000-0000000000b5'::uuid, 'service_role + header: header store');

select * from finish();
rollback;

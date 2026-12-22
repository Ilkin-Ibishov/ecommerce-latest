-- #578: the till's favourites. At most 5 products per store, each once, only the store's own products, gone with the
-- product, and written only by the API. Ids use the prefix 00000000-0000-4000-8000-0000000578..; every row is rolled back.
-- Two people adding the 5th product at the same moment cannot be tested in one session; the trigger's lock covers it.
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

create function pg_temp.p(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-000000057' || lpad(n::text, 3, '0'))::uuid $$;
create function pg_temp.fav(p_store uuid) returns text language sql as $$
  select string_agg(ltrim(right(product_id::text, 3), '0'), ' ' order by created_at, product_id)
  from public.counter_favorites where store_id = p_store $$;

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000005780b0', 'pgtap-favorites-b');
insert into public.products (id, slug, price) select pg_temp.p(n), 'pgtap-fav-' || n, n from generate_series(1, 8) n;
insert into public.products (id, slug, price, store_id)
select pg_temp.p(100 + n), 'pgtap-fav-b-' || n, n, '00000000-0000-4000-8000-0000005780b0' from generate_series(1, 5) n;
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000005780a1', 'favorites@example.invalid');
-- A store may already have a list of its own on a used database.
delete from public.counter_favorites where store_id = public.default_store_id();

-- 1-5. The limit, and what it does not change. The rows of one transaction share now(), so the order is given here.
select lives_ok($$insert into public.counter_favorites (product_id, created_at)
  select pg_temp.p(x.n), now() - interval '1 hour' + x.o * interval '1 minute' from (values (3, 1), (1, 2), (5, 3), (2, 4), (4, 5)) x(n, o)$$,
  'five products fit');
select throws_ok($$insert into public.counter_favorites (product_id) values (pg_temp.p(6))$$, 'ST098', null, 'the sixth is refused');
select throws_ok($$insert into public.counter_favorites (product_id) values (pg_temp.p(3))$$, '23505', null,
  'a product already in a full list is a duplicate, not a sixth');
select is(pg_temp.fav(public.default_store_id()), '3 1 5 2 4', 'the order is the order they were added');
select lives_ok($$insert into public.counter_favorites (store_id, product_id)
  select '00000000-0000-4000-8000-0000005780b0', pg_temp.p(100 + n) from generate_series(1, 5) n$$,
  'another store has five places of its own');

-- 6-8. Removed and added again goes last, in the place that became free.
delete from public.counter_favorites where product_id = pg_temp.p(1);
select throws_ok($$insert into public.counter_favorites (product_id) values (pg_temp.p(101))$$, '23503', null,
  'a product of another store is refused');
select lives_ok($$insert into public.counter_favorites (product_id) values (pg_temp.p(1))$$, 'the free place can be used');
select is(pg_temp.fav(public.default_store_id()), '3 5 2 4 1', 'removed and added again goes last');

-- 9-10. A deleted product leaves the list and frees its place.
delete from public.products where id = pg_temp.p(5);
select is(pg_temp.fav(public.default_store_id()), '3 2 4 1', 'a deleted product is no longer in the list');
select lives_ok($$insert into public.counter_favorites (product_id) values (pg_temp.p(7))$$, 'its place is free');

-- 11-14. Browser roles hold nothing on the table.
select is(has_any_column_privilege('anon', 'public.counter_favorites', 'SELECT, INSERT, UPDATE'), false, 'anon has no access');
select is(has_any_column_privilege('authenticated', 'public.counter_favorites', 'SELECT, INSERT, UPDATE'), false,
  'a signed-in browser has no access');
select is(has_table_privilege('anon', 'public.counter_favorites', 'DELETE'), false, 'anon cannot delete');
select is(has_table_privilege('authenticated', 'public.counter_favorites', 'DELETE'), false, 'a signed-in browser cannot delete');

-- 15-20. store_api sees and writes only its store. Results travel out in settings (the role has no pgTAP access).
set local role store_api;
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-0000005780b0"}';
select set_config('fav.seen', (select count(*) || '/' || count(*) filter (where store_id = '00000000-0000-4000-8000-0000005780b0')
  from public.counter_favorites), true);
delete from public.counter_favorites where store_id = '00000000-0000-4000-8000-000000000001';
delete from public.counter_favorites where product_id = '00000000-0000-4000-8000-000000057101';
do $$ begin
  insert into public.counter_favorites (store_id, product_id)
  values ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000057008');
  perform set_config('fav.cross', 'inserted', true);
exception when insufficient_privilege then
  perform set_config('fav.cross', 'denied', true);
end $$;
insert into public.counter_favorites (store_id, product_id)
values ('00000000-0000-4000-8000-0000005780b0', '00000000-0000-4000-8000-000000057101');
do $$ begin
  insert into public.counter_favorites (store_id, product_id)
  values ('00000000-0000-4000-8000-0000005780b0', '00000000-0000-4000-8000-000000057101');
  perform set_config('fav.again', 'inserted', true);
exception when unique_violation then
  perform set_config('fav.again', 'duplicate', true);
end $$;
reset role;
reset request.jwt.claims;
select is(current_setting('fav.seen'), '5/5', 'store_api B sees only the five of B');
select is(pg_temp.fav('00000000-0000-4000-8000-000000000001'), '3 2 4 1 7', 'store_api B cannot delete from A');
select is(current_setting('fav.cross'), 'denied', 'store_api B cannot add to A');
select is(current_setting('fav.again'), 'duplicate', 'store_api B adds and removes in its own list');
select is((select count(*) from public.counter_favorites where store_id = '00000000-0000-4000-8000-0000005780b0'), 5::bigint,
  'B still has five');
select is(has_table_privilege('store_api', 'public.counter_favorites', 'UPDATE'), false, 'nothing updates a row');

select * from finish();
rollback;

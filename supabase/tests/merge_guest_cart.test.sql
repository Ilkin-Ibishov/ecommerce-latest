-- #785: merge_guest_cart merges a guest cart into the user's cart in one transaction.
-- Ids use prefix 00000000-0000-4000-8000-0000000785..; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

create function pg_temp.id(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000785' || lpad(n::text, 2, '0'))::uuid $$;

insert into public.stores (id, slug) values (pg_temp.id(90), 's785-other');
insert into auth.users (id, email, raw_app_meta_data) values
  (pg_temp.id(1), 's785-buyer@example.invalid', '{}'::jsonb),
  (pg_temp.id(2), 's785-other@example.invalid', '{"store_id":"00000000-0000-4000-8000-000000078590"}'::jsonb);

insert into public.products (id, slug, price) values
  (pg_temp.id(11), 's785-a', 10),
  (pg_temp.id(13), 's785-b', 10);
insert into public.products (id, store_id, slug, price) values
  (pg_temp.id(12), pg_temp.id(90), 's785-other-p', 15);
insert into public.product_variants (id, product_id, sku, price, is_default) values
  (pg_temp.id(21), pg_temp.id(11), 'S785-1', 10, true),
  (pg_temp.id(22), pg_temp.id(11), 'S785-2', 10, false);

-- The user's cart.
insert into public.cart_items (user_id, product_id, variant_id, quantity) values
  (pg_temp.id(1), pg_temp.id(11), pg_temp.id(21), 1),
  (pg_temp.id(1), pg_temp.id(11), null, 5),
  (pg_temp.id(1), pg_temp.id(13), null, 60);
-- The guest cart: two rows for one key, a line the user lacks, a no-variant match and one over the cap.
insert into public.cart_items (session_id, product_id, variant_id, quantity) values
  ('s785', pg_temp.id(11), pg_temp.id(21), 2),
  ('s785', pg_temp.id(11), pg_temp.id(21), 3),
  ('s785', pg_temp.id(11), pg_temp.id(22), 4),
  ('s785', pg_temp.id(11), null, 1),
  ('s785', pg_temp.id(13), null, 60);
-- Rows that must stay: another session, and the same session id in another store.
insert into public.cart_items (session_id, product_id, quantity) values ('s785-else', pg_temp.id(11), 7);
insert into public.cart_items (store_id, session_id, product_id, quantity) values
  (pg_temp.id(90), 's785', pg_temp.id(12), 8);

create function pg_temp.user_cart() returns table (product uuid, variant uuid, quantity int) language sql as $$
  select c.product_id, c.variant_id, c.quantity from public.cart_items c
  where c.user_id = pg_temp.id(1)
  order by c.product_id, c.variant_id nulls first $$;

set local role store_api;
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}';
select throws_ok(
  $$select public.merge_guest_cart('s785', '00000000-0000-4000-8000-000000078502')$$,
  '42501', null, 'a user of another store is refused'
);
select is(
  public.merge_guest_cart('s785', '00000000-0000-4000-8000-000000078501'), 5,
  'returns the number of guest lines merged'
);
reset role;
reset request.jwt.claims;

select results_eq(
  $$select * from pg_temp.user_cart()$$,
  $$values
    (pg_temp.id(11), null::uuid, 6),
    (pg_temp.id(11), pg_temp.id(21), 6),
    (pg_temp.id(11), pg_temp.id(22), 4),
    (pg_temp.id(13), null::uuid, 99)$$,
  'sums into matching lines (NULL variant too), inserts the new one, caps at 99'
);
select is(
  (select count(*)::int from public.cart_items
   where session_id = 's785' and store_id = '00000000-0000-4000-8000-000000000001'),
  0, 'guest rows are deleted'
);
select is(
  (select quantity from public.cart_items where session_id = 's785-else'), 7,
  'another session is untouched'
);
select is(
  (select quantity from public.cart_items where session_id = 's785' and store_id = pg_temp.id(90)), 8,
  'another store''s rows are untouched'
);

set local role store_api;
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}';
select is(
  public.merge_guest_cart('s785', '00000000-0000-4000-8000-000000078501'), 0,
  'a second call merges nothing'
);
reset role;
reset request.jwt.claims;
select results_eq(
  $$select quantity from pg_temp.user_cart()$$,
  $$values (6), (6), (4), (99)$$,
  'a second call leaves quantities unchanged'
);
select ok(
  not has_function_privilege('authenticated', 'public.merge_guest_cart(text, uuid)', 'execute'),
  'shoppers cannot call it directly'
);

select * from finish();
rollback;

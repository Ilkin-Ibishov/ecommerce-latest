-- The till's catalogue read (counter_catalog, TILL-1): which categories the left menu shows, which products a list
-- holds, and every field of a product. Ids use the prefixes 00000000-0000-4000-8000-000000113/114/115; every row
-- is rolled back. The default store may hold other rows, so the checks look only at this file's ids.
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

create function pg_temp.p(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-000000113' || lpad(n::text, 3, '0'))::uuid $$;
create function pg_temp.v(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-000000114' || lpad(n::text, 3, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-000000115' || lpad(n::text, 3, '0'))::uuid $$;
-- One product of the answer, by id; null when it is not there.
create function pg_temp.prod(n int) returns jsonb language sql as $$
  select i from jsonb_array_elements(public.counter_catalog()->'products') i where (i->>'product_id')::uuid = pg_temp.p(n) $$;
-- This file's categories in the answer's order, as their numbers.
create function pg_temp.cats() returns text language sql as $$
  select string_agg(right(i->>'id', 3)::int::text, ' ' order by n)
  from jsonb_array_elements(public.counter_catalog()->'categories') with ordinality x(i, n)
  where (i->>'id')::uuid between pg_temp.c(0) and pg_temp.c(999) $$;

-- on_hand is written by the stock functions only; a test sets it directly, without their triggers.
set local session_replication_role = replica;
insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000001130b0', 'pgtap-catalog-b');
-- 1 main (position 2) with subcategory 2; 3 main (position 1), switched off for the online shop; 4 main, only an
-- archived product; 5 main, only a product whose variants are all archived; 6 main, empty.
insert into public.categories (id, slug, parent_id, position, is_active) values
  (pg_temp.c(1), 'pgtap-cat-1', null, 2, true), (pg_temp.c(3), 'pgtap-cat-3', null, 1, false),
  (pg_temp.c(4), 'pgtap-cat-4', null, 3, true), (pg_temp.c(5), 'pgtap-cat-5', null, 4, true),
  (pg_temp.c(6), 'pgtap-cat-6', null, 5, true);
insert into public.categories (id, slug, parent_id, position) values (pg_temp.c(2), 'pgtap-cat-2', pg_temp.c(1), 1);
-- 7: a grandchild of main category 3.
insert into public.categories (id, slug, parent_id, position) values (pg_temp.c(8), 'pgtap-cat-8', pg_temp.c(3), 1);
insert into public.categories (id, slug, parent_id, position) values (pg_temp.c(7), 'pgtap-cat-7', pg_temp.c(8), 1);
insert into public.category_translations (category_id, lang_code, title) values
  (pg_temp.c(1), 'ru', 'Pgtap rus'), (pg_temp.c(1), 'az', 'Pgtap az');
insert into public.products (id, slug, price, sku, status) values
  (pg_temp.p(1), 'pgtap-ct-1', 10, 'CT-1', 'active'), (pg_temp.p(2), 'pgtap-ct-2', 20, 'CT-2', 'hidden'),
  (pg_temp.p(3), 'pgtap-ct-3', 30, 'CT-3', 'archived'), (pg_temp.p(4), 'pgtap-ct-4', 40, 'CT-4', 'active'),
  (pg_temp.p(5), 'pgtap-ct-5', 50, 'CT-5', 'active'), (pg_temp.p(6), 'pgtap-ct-6', 60, 'CT-6', 'active');
insert into public.product_translations (product_id, lang_code, title) values
  (pg_temp.p(1), 'ru', 'Pgtap rus'), (pg_temp.p(1), 'az', 'Pgtap saat'), (pg_temp.p(2), 'az', 'Pgtap şam');
insert into public.product_variants (id, product_id, sku, price, on_hand, track_stock, sort_order, is_default, archived_at) values
  (pg_temp.v(1), pg_temp.p(1), 'CT-1-A', 12.50, 3, true, 1, true, null),
  (pg_temp.v(2), pg_temp.p(1), 'CT-1-B', 15, 2, true, 2, false, null),
  (pg_temp.v(3), pg_temp.p(1), 'CT-1-OLD', 99, 7, true, 3, false, now()),
  (pg_temp.v(4), pg_temp.p(2), 'CT-2', 20, 0, false, 1, true, null),
  (pg_temp.v(5), pg_temp.p(3), 'CT-3', 30, 1, true, 1, true, null),
  (pg_temp.v(6), pg_temp.p(4), 'CT-4', 40, 1, true, 1, false, now()),
  (pg_temp.v(7), pg_temp.p(5), 'CT-5', 50, 0, true, 1, true, null),
  (pg_temp.v(8), pg_temp.p(6), 'CT-6-A', 60, 2, true, 1, true, null),
  (pg_temp.v(9), pg_temp.p(6), 'CT-6-B', 61, 0, false, 2, false, null);
insert into public.product_categories (product_id, category_id) values
  (pg_temp.p(1), pg_temp.c(2)), (pg_temp.p(1), pg_temp.c(1)), (pg_temp.p(2), pg_temp.c(3)), (pg_temp.p(3), pg_temp.c(4)),
  (pg_temp.p(4), pg_temp.c(5)), (pg_temp.p(6), pg_temp.c(7));
insert into public.reservations (id, reservation_number, variant_id, quantity, customer_name, customer_phone, agreed_price, created_by, status) values
  (pg_temp.p(301), 'CT-R-1', pg_temp.v(1), 1, 'Aysel', '1', 1, pg_temp.p(900), 'active');
-- The same kind of rows in another store.
insert into public.categories (id, slug, store_id) values (pg_temp.c(50), 'pgtap-cat-1', '00000000-0000-4000-8000-0000001130b0');
insert into public.products (id, slug, price, store_id) values (pg_temp.p(50), 'pgtap-ct-1', 10, '00000000-0000-4000-8000-0000001130b0');
insert into public.product_variants (id, product_id, sku, price, store_id) values (pg_temp.v(50), pg_temp.p(50), 'CT-1-A', 1, '00000000-0000-4000-8000-0000001130b0');
insert into public.product_categories (product_id, category_id, store_id) values (pg_temp.p(50), pg_temp.c(50), '00000000-0000-4000-8000-0000001130b0');
set local session_replication_role = origin;

-- 1-6. The menu.
select is(pg_temp.cats(), '3 1', 'only main categories with something to sell, in the shop''s order');
select ok(pg_temp.cats() !~ '(^| )2( |$)', 'a subcategory is not a menu entry of its own');
select ok(pg_temp.cats() !~ '(^| )4( |$)', 'a category holding only an archived product is left out');
select ok(pg_temp.cats() !~ '(^| )5( |$)', 'a category whose product has only archived variants is left out');
select ok(pg_temp.cats() !~ '(^| )6( |$)', 'an empty category is left out');
select is((select i->>'title' from jsonb_array_elements(public.counter_catalog()->'categories') i where (i->>'id')::uuid = pg_temp.c(1)),
  'Pgtap az', 'a category''s title is its az title first');

-- 7-15. The products.
select is(pg_temp.prod(1)->'category_ids', jsonb_build_array(pg_temp.c(1)), 'a product of a subcategory falls under its main category');
select is(pg_temp.prod(1)->>'title', 'Pgtap saat', 'a product''s title is its az title first');
select is((pg_temp.prod(1)->>'price_min')::numeric, 12.50, 'the lowest price of its active variants');
select is((pg_temp.prod(1)->>'price_max')::numeric, 15::numeric, 'the highest price, an archived variant left out');
select is((pg_temp.prod(1)->>'variant_count')::int, 2, 'archived variants are not counted');
select is((pg_temp.prod(1)->>'available')::numeric, 4::numeric, 'available is free stock: on hand less active reservations');
select is(pg_temp.prod(2)->'available', 'null'::jsonb, 'a product that does not track stock has no available quantity');
select is(pg_temp.prod(5)->'category_ids', '[]'::jsonb, 'a product without a category has an empty list');
select is((pg_temp.prod(5)->>'available')::numeric, 0::numeric, 'stock 0 still lists the product, with its quantity');

-- 16-19. What is left out.
select is(pg_temp.prod(3), null, 'an archived product is left out');
select is(pg_temp.prod(4), null, 'a product with only archived variants is left out');
select is(pg_temp.prod(50), null, 'another store''s product is left out');
select is(
  (select array_agg(k order by k) from jsonb_object_keys(pg_temp.prod(1)) k),
  array['available', 'category_ids', 'price_max', 'price_min', 'product_id', 'title', 'variant_count'],
  'a product carries exactly these fields: no cost');

-- 20-22. Deeper trees and mixed stock.
select is(pg_temp.prod(6)->'category_ids', jsonb_build_array(pg_temp.c(3)), 'a grandchild category counts under its main category');
select is(jsonb_array_length(pg_temp.prod(1)->'category_ids'), 1, 'in a main category and its subcategory, the main category once');
select is(pg_temp.prod(6)->'available', 'null'::jsonb, 'one variant that does not track stock makes the quantity unknown');

-- 23. A hidden product is still sold at the till (rule Q11).
select isnt(pg_temp.prod(2), null, 'a hidden product is listed');

-- 24-25. Called by the API only.
select is(has_function_privilege('anon', 'public.counter_catalog()', 'EXECUTE'), false, 'not anon');
select is(has_function_privilege('authenticated', 'public.counter_catalog()', 'EXECUTE'), false, 'not a signed-in browser');

select * from finish();
rollback;

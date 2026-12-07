-- Slug and coupon-code uniqueness is per store: two stores may share a value, one store may not repeat it.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000000b6', 'pgtap-uniq-b');

-- The same value in the first store and in store B is allowed.
select lives_ok($$insert into public.categories (slug, store_id) values ('uniq-cat', '00000000-0000-4000-8000-000000000001'), ('uniq-cat', '00000000-0000-4000-8000-0000000000b6')$$, 'categories.slug repeats across stores');
select lives_ok($$insert into public.pages (slug, store_id) values ('uniq-page', '00000000-0000-4000-8000-000000000001'), ('uniq-page', '00000000-0000-4000-8000-0000000000b6')$$, 'pages.slug repeats across stores');
select lives_ok($$insert into public.products (slug, price, store_id) values ('uniq-prod', 1, '00000000-0000-4000-8000-000000000001'), ('uniq-prod', 1, '00000000-0000-4000-8000-0000000000b6')$$, 'products.slug repeats across stores');
select lives_ok($$insert into public.coupons (code, discount_type, discount_value, store_id) values ('UNIQ10', 'fixed', 1, '00000000-0000-4000-8000-000000000001'), ('UNIQ10', 'fixed', 1, '00000000-0000-4000-8000-0000000000b6')$$, 'coupons.code repeats across stores');

-- Inside one store the value is still unique.
select throws_ok($$insert into public.categories (slug, store_id) values ('uniq-cat', '00000000-0000-4000-8000-0000000000b6')$$, '23505', null, 'categories.slug unique within a store');
select throws_ok($$insert into public.pages (slug, store_id) values ('uniq-page', '00000000-0000-4000-8000-0000000000b6')$$, '23505', null, 'pages.slug unique within a store');
select throws_ok($$insert into public.products (slug, price, store_id) values ('uniq-prod', 1, '00000000-0000-4000-8000-0000000000b6')$$, '23505', null, 'products.slug unique within a store');
select throws_ok($$insert into public.coupons (code, discount_type, discount_value, store_id) values ('UNIQ10', 'fixed', 1, '00000000-0000-4000-8000-0000000000b6')$$, '23505', null, 'coupons.code unique within a store');

select * from finish();
rollback;

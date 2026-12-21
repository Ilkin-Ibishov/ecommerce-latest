-- S12 audit fixes (docs/archive/audits/s12-catalog-backend-notes.md): moderation is always stamped, product counts
-- count a product once, and a delete never shows a hidden category's subcategory. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

-- Store A is the first store; store B holds one category of its own.
insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000012b0', 'pgtap-s12-b');
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-4000-8000-0000000012a1', 's12-buyer@example.invalid', '{}'::jsonb),
  ('00000000-0000-4000-8000-0000000012a2', 's12-other@example.invalid', '{}'::jsonb),
  ('00000000-0000-4000-8000-0000000012a3', 's12-staff@example.invalid', '{}'::jsonb);
set local session_replication_role = replica;
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-0000000012a3';
set local session_replication_role = origin;

insert into public.categories (id, slug, parent_id, store_id) values
  ('00000000-0000-4000-8000-0000000012c1', 's12-main-one', null, '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-0000000012c2', 's12-main-two', null, '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-0000000012c9', 's12-store-b', null, '00000000-0000-4000-8000-0000000012b0');
insert into public.categories (id, slug, parent_id, store_id) values
  ('00000000-0000-4000-8000-0000000012c3', 's12-sub-one', '00000000-0000-4000-8000-0000000012c1', '00000000-0000-4000-8000-000000000001');
insert into public.products (id, slug, price) values
  ('00000000-0000-4000-8000-0000000012d1', 's12-p1', 10),
  ('00000000-0000-4000-8000-0000000012d2', 's12-p2', 10),
  ('00000000-0000-4000-8000-0000000012d3', 's12-p3', 10);
insert into public.product_variants (id, product_id, price, is_default) values
  ('00000000-0000-4000-8000-0000000012e3', '00000000-0000-4000-8000-0000000012d3', 10, true);

-- 1-2. Any change of approved records when it was moderated, even when the writer did not set it.
insert into public.comments (id, user_id, product_id, content, rating)
values ('00000000-0000-4000-8000-0000000012f2', '00000000-0000-4000-8000-0000000012a2', '00000000-0000-4000-8000-0000000012d2', 'Orta', 3);
update public.comments set approved = true where id = '00000000-0000-4000-8000-0000000012f2';
select isnt((select moderated_at from public.comments where id = '00000000-0000-4000-8000-0000000012f2'), null,
  'approving without a moderation time stamps one');
select is((select count(*)::int from public.comments
  where id = '00000000-0000-4000-8000-0000000012f2' and moderated_at is null), 0,
  'an approved review is no longer listed as waiting');

-- 3. Counts: a main category counts its own and its active subcategories' products; a hidden subcategory and a
-- price of 0 add nothing.
insert into public.categories (id, slug, parent_id, store_id, is_active) values
  ('00000000-0000-4000-8000-0000000012c5', 's12-count-main', null, '00000000-0000-4000-8000-000000000001', true),
  ('00000000-0000-4000-8000-0000000012c8', 's12-hidden-main', null, '00000000-0000-4000-8000-000000000001', false);
insert into public.categories (id, slug, parent_id, store_id, is_active) values
  ('00000000-0000-4000-8000-0000000012c6', 's12-count-sub', '00000000-0000-4000-8000-0000000012c5', '00000000-0000-4000-8000-000000000001', true),
  ('00000000-0000-4000-8000-0000000012c7', 's12-count-hidden', '00000000-0000-4000-8000-0000000012c5', '00000000-0000-4000-8000-000000000001', false),
  ('00000000-0000-4000-8000-0000000012ca', 's12-under-hidden', '00000000-0000-4000-8000-0000000012c8', '00000000-0000-4000-8000-000000000001', true);
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000012d4', 's12-p4', 0);
insert into public.product_categories (product_id, category_id) values
  ('00000000-0000-4000-8000-0000000012d3', '00000000-0000-4000-8000-0000000012c5'),
  ('00000000-0000-4000-8000-0000000012d1', '00000000-0000-4000-8000-0000000012c6'),
  ('00000000-0000-4000-8000-0000000012d2', '00000000-0000-4000-8000-0000000012c7'),
  ('00000000-0000-4000-8000-0000000012d4', '00000000-0000-4000-8000-0000000012c5');
set local role store_api;
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}';
select is((select product_count::int from public.category_product_counts()
  where category_id = '00000000-0000-4000-8000-0000000012c5'), 2,
  'a main category counts its own and its active subcategories'' products, not hidden ones or price 0');

-- 4-5. A subcategory of a hidden category stays hidden when the delete promotes it.
select is(public.admin_delete_category('00000000-0000-4000-8000-0000000012c8', null),
  '{"moved_products": 0, "promoted_subcategories": 1}'::jsonb, 'an empty hidden category is deleted');
-- 6-7. Deleting a category with products moves each product's one link to the target (S12b).
select is(public.admin_delete_category('00000000-0000-4000-8000-0000000012c6', '00000000-0000-4000-8000-0000000012c5'),
  '{"moved_products": 1, "promoted_subcategories": 0}'::jsonb, 'a category with a product is deleted into the target');
select is((select array_agg(category_id) from public.product_categories where product_id = '00000000-0000-4000-8000-0000000012d1'),
  array['00000000-0000-4000-8000-0000000012c5'::uuid], 'the product keeps one link, to the target');

reset role;
reset request.jwt.claims;
select is((select is_active from public.categories where id = '00000000-0000-4000-8000-0000000012ca'), false,
  'its promoted subcategory stays hidden');

select * from finish();
rollback;

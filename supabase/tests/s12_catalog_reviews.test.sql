-- S12 (docs/tasks/s12-catalog-backend.md): category order, status, old links, delete-and-move, and reviews held for
-- approval, never edited, one per customer per product, only after a delivered order. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(45);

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
insert into public.product_categories (product_id, category_id) values
  ('00000000-0000-4000-8000-0000000012d1', '00000000-0000-4000-8000-0000000012c1'),
  ('00000000-0000-4000-8000-0000000012d3', '00000000-0000-4000-8000-0000000012c1'),
  ('00000000-0000-4000-8000-0000000012d2', '00000000-0000-4000-8000-0000000012c3');
insert into public.coupons (code, discount_type, discount_value, scope, scope_ids) values
  ('S12CAT', 'percentage', 10, 'category', array['00000000-0000-4000-8000-0000000012c1'::uuid]);

-- 1-3. New columns.
select has_column('public', 'categories', 'position', 'categories have a position');
select has_column('public', 'categories', 'is_active', 'categories have a status');
select has_column('public', 'categories', 'previous_slugs', 'categories keep old links');

-- 4-6. Visibility: hiding a main category hides its subcategories.
-- The helper answers for the caller's own store only (#366 D8e): the store comes from the x-store-id header.
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-000000000001"}';
select is(private.category_is_visible('00000000-0000-4000-8000-0000000012c3'), true, 'an active subcategory is visible');
update public.categories set is_active = false where id = '00000000-0000-4000-8000-0000000012c1';
select is(private.category_is_visible('00000000-0000-4000-8000-0000000012c3'), false, 'a subcategory of a hidden main category is hidden');
select is(private.category_is_visible('00000000-0000-4000-8000-0000000012c2'), true, 'another main category stays visible');
select is(private.category_is_visible('00000000-0000-4000-8000-0000000012c9'), false, 'another store''s active category is not visible');
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-0000000012b0"}';
select is(private.category_is_visible('00000000-0000-4000-8000-0000000012c9'), true, 'a store sees its own active category');
select is(private.category_is_visible('00000000-0000-4000-8000-0000000012c2'), false, 'the first store''s category is not visible to store B');
set local request.headers = '{}';
select is(private.category_is_visible('00000000-0000-4000-8000-0000000012c2'), false, 'no known store: nothing is visible');

-- 7-9. The storefront (anon key) does not read hidden categories; store staff do.
set local role anon;
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-000000000001"}';
select is((select count(*)::int from public.categories where slug like 's12-%'), 1, 'anon reads only the visible category');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000012a3"}';
select is((select count(*)::int from public.categories where slug like 's12-%'), 3, 'staff read every category of their store');
reset role;
set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000012a1"}';
set local role authenticated;
select is((select count(*)::int from public.categories where slug like 's12-%'), 1, 'a customer reads only the visible category');
reset role;
reset request.jwt.claims;
reset request.headers;
update public.categories set is_active = true where id = '00000000-0000-4000-8000-0000000012c1';

-- The admin RPCs run as the API does: store_api for store A.
set local role store_api;
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}';

-- 10-12. A new main category goes last; NULL keeps status and place on edit; old links are kept.
select lives_ok($$select public.admin_save_category(null, 's12-main-three', null, null,
  '[{"lang_code":"az","title":"Üç"}]'::jsonb)$$, 'a category is created with the old five arguments');
select is((select position from public.categories where slug = 's12-main-three'),
  (select max(position) from public.categories where parent_id is null and slug <> 's12-main-three'
     and store_id = '00000000-0000-4000-8000-000000000001') + 1, 'a new main category goes last');
select lives_ok($$select public.admin_save_category('00000000-0000-4000-8000-0000000012c2', 's12-main-two-new', null, null,
  '[{"lang_code":"az","title":"İki"}]'::jsonb)$$, 'a link change saves');
select is((select previous_slugs from public.categories where id = '00000000-0000-4000-8000-0000000012c2'),
  array['s12-main-two'], 'the old link is kept');
select lives_ok($$select public.admin_save_category('00000000-0000-4000-8000-0000000012c1', 's12-main-two', null, null,
  '[{"lang_code":"az","title":"Bir"}]'::jsonb, false, 5)$$, 'another category takes the old link, hidden, at place 5');
select is((select previous_slugs from public.categories where id = '00000000-0000-4000-8000-0000000012c2'),
  '{}'::text[], 'a live link is removed from other categories'' old links');
select is((select row(is_active, position)::text from public.categories where id = '00000000-0000-4000-8000-0000000012c1'),
  '(f,5)', 'status and place are set when given');
select lives_ok($$select public.admin_save_category('00000000-0000-4000-8000-0000000012c1', 's12-main-one', null, null,
  '[{"lang_code":"az","title":"Bir"}]'::jsonb)$$, 'an edit without status and place');
select is((select row(is_active, position)::text from public.categories where id = '00000000-0000-4000-8000-0000000012c1'),
  '(f,5)', 'NULL keeps status and place');
select is((select previous_slugs from public.categories where id = '00000000-0000-4000-8000-0000000012c1'),
  array['s12-main-two'], 'renaming back keeps the link it gave up as old');
select throws_ok($$select public.admin_save_category('00000000-0000-4000-8000-0000000012c1', 's12-main-one', null, null,
  '[]'::jsonb, null, -1)$$, 'ST018', null, 'a negative place is refused');

-- 21-23. Reorder: every sibling exactly once.
select throws_ok($$select public.admin_reorder_categories(null, array['00000000-0000-4000-8000-0000000012c1'::uuid])$$,
  'ST200', null, 'an order that leaves out a main category is refused');
select lives_ok($$select public.admin_reorder_categories('00000000-0000-4000-8000-0000000012c1',
  array['00000000-0000-4000-8000-0000000012c3'::uuid])$$, 'subcategories reorder');
select throws_ok($$select public.admin_reorder_categories(null, array['00000000-0000-4000-8000-0000000012c9'::uuid])$$,
  '42501', null, 'another store''s category is refused');

-- 24-27. Delete rules.
select throws_ok($$select public.admin_delete_category('00000000-0000-4000-8000-0000000012c1', null)$$,
  'ST203', null, 'a category with products needs a target');
select throws_ok($$select public.admin_delete_category('00000000-0000-4000-8000-0000000012c1', '00000000-0000-4000-8000-0000000012c1')$$,
  'ST201', null, 'the target cannot be the category itself');
select throws_ok($$select public.admin_delete_category('00000000-0000-4000-8000-0000000012c1', '00000000-0000-4000-8000-0000000012c9')$$,
  '42501', null, 'another store''s target is refused');
select is(public.admin_delete_category('00000000-0000-4000-8000-0000000012c1', '00000000-0000-4000-8000-0000000012c2'),
  '{"moved_products": 2, "promoted_subcategories": 1}'::jsonb, 'delete moves products and promotes subcategories');
reset role;
reset request.jwt.claims;

-- 28-31. What the delete left behind.
select is((select array_agg(category_id::text order by category_id) from public.product_categories
  where product_id = '00000000-0000-4000-8000-0000000012d3'), array['00000000-0000-4000-8000-0000000012c2'],
  'a moved product has one link, to the target');
select is((select category_id from public.product_categories where product_id = '00000000-0000-4000-8000-0000000012d1'),
  '00000000-0000-4000-8000-0000000012c2'::uuid, 'products move to the target');
select is((select parent_id from public.categories where id = '00000000-0000-4000-8000-0000000012c3'), null,
  'the subcategory becomes a main category, keeping its products');
select is((select scope_ids from public.coupons where code = 'S12CAT'), array['00000000-0000-4000-8000-0000000012c2'::uuid],
  'a coupon that named the deleted category names the target');

-- 32-35. Reviews: held, never edited, one per customer per product.
select throws_ok($$insert into public.comments (user_id, product_id, content, approved)
  values ('00000000-0000-4000-8000-0000000012a1', '00000000-0000-4000-8000-0000000012d1', 'x', true)$$,
  'ST205', null, 'a new review cannot start approved');
insert into public.comments (id, user_id, product_id, content, rating)
values ('00000000-0000-4000-8000-0000000012f1', '00000000-0000-4000-8000-0000000012a1', '00000000-0000-4000-8000-0000000012d1', 'Yaxşı', 5);
select throws_ok($$update public.comments set content = 'edited' where id = '00000000-0000-4000-8000-0000000012f1'$$,
  'ST204', null, 'a review''s text is never edited');
select lives_ok($$update public.comments set approved = true, moderated_at = now()
  where id = '00000000-0000-4000-8000-0000000012f1'$$, 'a review is approved');
select throws_ok($$insert into public.comments (user_id, product_id, content)
  values ('00000000-0000-4000-8000-0000000012a1', '00000000-0000-4000-8000-0000000012d1', 'again')$$,
  '23505', null, 'one review per customer per product');

-- 36-39. Who may review.
insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, status, subtotal_azn, discount_azn, delivery_fee_azn, total_azn)
values
  ('00000000-0000-4000-8000-0000000012f8', '00000000-0000-4000-8000-0000000012a2', 'Other', '+994501112233', 'Baku', 'pending', 10, 0, 0, 10),
  ('00000000-0000-4000-8000-0000000012f9', '00000000-0000-4000-8000-0000000012a2', 'Other', '+994501112233', 'Baku', 'delivered', 10, 0, 0, 10);
insert into public.order_items (order_id, product_id, variant_id, product_title_snapshot, product_price_snapshot, quantity, line_total)
values
  ('00000000-0000-4000-8000-0000000012f8', '00000000-0000-4000-8000-0000000012d1', null, 'P1', 10, 1, 10),
  ('00000000-0000-4000-8000-0000000012f9', null, '00000000-0000-4000-8000-0000000012e3', 'P3', 10, 1, 10);
set local role store_api;
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}';
select is(public.customer_can_review('00000000-0000-4000-8000-0000000012a2', '00000000-0000-4000-8000-0000000012d1'),
  'no_delivered_order', 'an order that is not delivered does not count');
select is(public.customer_can_review('00000000-0000-4000-8000-0000000012a2', '00000000-0000-4000-8000-0000000012d3'),
  'ok', 'a delivered order line naming a variant of the product counts');
select is(public.customer_can_review('00000000-0000-4000-8000-0000000012a1', '00000000-0000-4000-8000-0000000012d1'),
  'already_reviewed', 'a customer who reviewed it already is told so');
select is(public.customer_can_review('00000000-0000-4000-8000-0000000012a1', '00000000-0000-4000-8000-0000000012d2'),
  'no_delivered_order', 'no order, no review');
reset role;
reset request.jwt.claims;

-- 40. The direct client insert is closed.
set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000012a2"}';
set local role authenticated;
select throws_ok($$insert into public.comments (user_id, product_id, content)
  values ('00000000-0000-4000-8000-0000000012a2', '00000000-0000-4000-8000-0000000012d3', 'direct')$$,
  '42501', null, 'a signed-in customer cannot insert a review directly');
reset role;
reset request.jwt.claims;

-- 41. Grants.
select is(has_function_privilege('anon', 'public.admin_delete_category(uuid,uuid)', 'EXECUTE')
  or has_function_privilege('authenticated', 'public.customer_can_review(uuid,uuid)', 'EXECUTE')
  or has_function_privilege('authenticated', 'public.admin_reorder_categories(uuid,uuid[])', 'EXECUTE')
  or has_function_privilege('anon', 'public.category_product_counts()', 'EXECUTE'),
  false, 'clients cannot call the S12 functions');

select * from finish();
rollback;

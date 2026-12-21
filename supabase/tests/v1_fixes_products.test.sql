-- v1 open issues pass: #331 (no client product insert) and #340 (copying a gift box). Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

-- #331: products are created only through the API's functions, so clients have no INSERT on the table.
select ok(not has_table_privilege('authenticated', 'public.products', 'INSERT'),
  'authenticated cannot insert products directly (#331)');
select ok(not has_table_privilege('anon', 'public.products', 'INSERT'), 'anon cannot insert products directly');
select ok(has_table_privilege('authenticated', 'public.products', 'SELECT'), 'authenticated still reads products');
select ok(has_table_privilege('store_api', 'public.products', 'INSERT'), 'the API role still creates products');

-- #340: an owner, two stocked parts and a service part with a cost, and a box made of them.
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000340a1', 'v1-340-owner@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000340a1';
set local session_replication_role = origin;
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000340b0', 'pgtap-340-parts', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock) values
  ('00000000-0000-4000-8000-0000000340c1', '00000000-0000-4000-8000-0000000340b0', 'V340-A', 20, true, true),
  ('00000000-0000-4000-8000-0000000340c2', '00000000-0000-4000-8000-0000000340b0', 'V340-B', 15, false, true),
  ('00000000-0000-4000-8000-0000000340c3', '00000000-0000-4000-8000-0000000340b0', 'V340-CARD', 2, false, false);
select public.set_opening_cost('00000000-0000-4000-8000-0000000340c3', 1, false);

create temp table box (id uuid, copy uuid);
insert into box (id) values (public.save_gift_box(null, '00000000-0000-4000-8000-0000000340a1', jsonb_build_object(
  'name', 'Qutu 340', 'price', 40, 'parts', '[{"variant_id":"00000000-0000-4000-8000-0000000340c1","quantity":2},
    {"variant_id":"00000000-0000-4000-8000-0000000340c2","quantity":1},
    {"variant_id":"00000000-0000-4000-8000-0000000340c3","quantity":1,"returnable":false}]'::jsonb)));
update box set copy = public.admin_duplicate_product(id);

select is((select kind from public.products where id = (select copy from box)), 'bundle',
  'a copied gift box is a gift box (#340)');
select results_eq(
  $$select line_no, variant_id, quantity, returnable from public.bundle_parts
    where box_product_id = (select copy from box) order by line_no$$,
  $$select line_no, variant_id, quantity, returnable from public.bundle_parts
    where box_product_id = (select id from box) order by line_no$$,
  'the copy has the same parts list');
select is((select count(*)::int from public.product_variants where product_id = (select copy from box)), 1,
  'the copy has one variant (its prepared boxes)');
select is((select count(*)::int from public.variant_costs vc join public.product_variants pv on pv.id = vc.variant_id
    where pv.product_id = (select copy from box) and vc.opening_cost is not null), 0,
  'the copy has no opening cost: a box''s cost comes from its batches');
create temp table plain_copy as select public.admin_duplicate_product('00000000-0000-4000-8000-0000000340b0') as id;
select is((select kind from public.products where id = (select id from plain_copy)), 'single',
  'a copied single product stays single');

select * from finish();
rollback;

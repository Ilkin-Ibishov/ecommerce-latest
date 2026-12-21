-- pgTAP tests for API-007 (atomic catalog RPCs) and CAT-025 (multi-variant & repeat duplicate).
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id, email)
values ('00000000-0000-4000-8000-00000000c101', 'catalog-admin@example.invalid');

set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-00000000c101';
set local session_replication_role = origin;

set local role service_role;

-- 1. admin_save_category creates category + translations and rolls back on bad lang_code
select throws_ok(
  $$select public.admin_save_category(null, 'bad-cat-tx', null, null, '[{"lang_code":"fr","title":"Bad"}]'::jsonb)$$,
  null,
  null,
  'admin_save_category rejects invalid translation lang_code'
);
select is(
  (select count(*)::integer from public.categories where slug = 'bad-cat-tx'),
  0,
  'rolled back orphan category after child translation failure'
);

select is(
  (select count(*)::integer from (
    select public.admin_save_category(
      null,
      'good-cat-tx',
      null,
      null,
      '[{"lang_code":"az","title":"Yaxsi"},{"lang_code":"en","title":"Good"}]'::jsonb
    ) as id
  ) q where q.id is not null),
  1,
  'admin_save_category inserts category and translations cleanly'
);

-- 2. admin_save_product rolls back entire product if child insert fails
select throws_ok(
  $$select public.admin_save_product(
    null,
    '00000000-0000-4000-8000-00000000c101'::uuid,
    '{"slug":"atom-fail-prod","price":12.5,"category_ids":["00000000-0000-4000-8000-00000000f999"]}'::jsonb
  )$$,
  null,
  null,
  'admin_save_product raises on missing FK category_id'
);
select is(
  (select count(*)::integer from public.products where slug = 'atom-fail-prod'),
  0,
  'rolled back orphan product after child FK failure'
);

-- 3. admin_save_product creates product + variant + cost + opening stock movement, update preserves omitted images
do $$
declare
  v_cat_id uuid;
  v_prod_id uuid;
  v_var2_id uuid;
  v_dup1 uuid;
  v_dup2 uuid;
begin
  select id into v_cat_id from public.categories where slug = 'good-cat-tx';
  v_prod_id := public.admin_save_product(
    null,
    '00000000-0000-4000-8000-00000000c101'::uuid,
    jsonb_build_object(
      'slug', 'atom-ok-prod',
      'sku', 'ATOM-SKU',
      'price', 25,
      'cost_price', 14.5,
      'unit_of_measure', 'kg',
      'track_stock', true,
      'low_stock_threshold', 4,
      'initial_quantity', 5,
      'translations', jsonb_build_array(
        jsonb_build_object('lang_code', 'az', 'title', 'Məhsul'),
        jsonb_build_object('lang_code', 'ru', 'title', 'Товар'),
        jsonb_build_object('lang_code', 'en', 'title', 'Item')
      ),
      'images', jsonb_build_array(jsonb_build_object('url', 'https://example.invalid/a.jpg')),
      'category_ids', jsonb_build_array(v_cat_id),
      'specs', jsonb_build_array(jsonb_build_object('spec_key', 'k', 'spec_value', 'v', 'sort_order', 0))
    )
  );

  -- Update omitting images keeps image row
  perform public.admin_save_product(
    v_prod_id,
    '00000000-0000-4000-8000-00000000c101'::uuid,
    jsonb_build_object('slug', 'atom-ok-prod', 'sku', 'ATOM-SKU', 'price', 27, 'cost_price', 15)
  );

  -- Add a second non-default variant + cost + barcode
  insert into public.product_variants (product_id, sku, barcode, price, unit_of_measure, track_stock, low_stock_threshold, is_default, sort_order)
  values (v_prod_id, 'ATOM-SKU-L', '4600000000012', 40, 'm', false, 2, false, 1)
  returning id into v_var2_id;
  insert into public.variant_costs (variant_id, cost_price) values (v_var2_id, 22);

  -- Duplicate twice sequentially -> neither collides on slug/SKU
  v_dup1 := public.admin_duplicate_product(v_prod_id);
  v_dup2 := public.admin_duplicate_product(v_prod_id);
  perform set_config('app.test_prod_id', v_prod_id::text, true);
  perform set_config('app.test_dup1_id', v_dup1::text, true);
  perform set_config('app.test_dup2_id', v_dup2::text, true);
  perform set_config('app.test_var2_id', v_var2_id::text, true);
end $$;

select is(
  (select count(*)::integer from public.product_images where product_id = current_setting('app.test_prod_id')::uuid),
  1,
  'admin_save_product update with omitted images preserves product_images'
);
select is(
  (select count(*)::integer from public.product_variants where product_id = current_setting('app.test_dup1_id')::uuid),
  2,
  'admin_duplicate_product copies all variants (default + secondary)'
);
select is(
  (select count(*)::integer from public.product_variants where product_id = current_setting('app.test_dup1_id')::uuid and barcode is not null),
  0,
  'admin_duplicate_product omits barcodes on copied variants'
);
select is(
  (select vc.cost_price::numeric from public.variant_costs vc join public.product_variants pv on pv.id = vc.variant_id where pv.product_id = current_setting('app.test_dup1_id')::uuid and pv.is_default = false),
  22::numeric,
  'admin_duplicate_product preserves non-default variant cost_price'
);
select is(
  (select title from public.product_translations where product_id = current_setting('app.test_dup1_id')::uuid and lang_code = 'az'),
  'Məhsul (nüsxə)',
  'admin_duplicate_product appends localized az copy suffix'
);
select ok(
  current_setting('app.test_dup1_id')::uuid <> current_setting('app.test_dup2_id')::uuid,
  'repeat admin_duplicate_product on same source succeeds without SKU/slug collision'
);

-- 4. admin_save_bundle rolls back on nonexistent variant_id
select throws_ok(
  $$select public.admin_save_bundle(
    null,
    'Bad Bundle',
    10,
    true,
    '00000000-0000-4000-8000-00000000c101'::uuid,
    '[{"variant_id":"00000000-0000-4000-8000-00000000f998","quantity":1}]'::jsonb
  )$$,
  null,
  null,
  'admin_save_bundle raises when variant_id does not exist'
);

reset role;
select * from finish();
rollback;

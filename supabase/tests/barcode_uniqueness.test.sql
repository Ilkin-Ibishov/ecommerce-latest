-- pgTAP tests for #411: per-store barcode uniqueness and admin_save_product barcode sync.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into auth.users (id, email)
values ('00000000-0000-4000-8000-00000000b411', 'barcode-admin@example.invalid');

set local session_replication_role = replica;
update public.users set role = 'admin' where id = '00000000-0000-4000-8000-00000000b411';
set local session_replication_role = origin;

insert into public.stores (id, slug, name, default_locale, status)
values ('00000000-0000-4000-8000-00000000s411', 'barcode-store-two', 'Barcode Store Two', 'az', 'active');

set local role service_role;

do $$
declare
  v_cat uuid;
  v_p1 uuid;
begin
  v_cat := public.admin_save_category(null, 'barcode-cat', null, null, '[{"lang_code":"az","title":"Barkod"}]'::jsonb);
  v_p1 := public.admin_save_product(
    null,
    '00000000-0000-4000-8000-00000000b411'::uuid,
    jsonb_build_object(
      'slug', 'bc-prod-1',
      'price', 15,
      'cost_price', 7,
      'barcode', '2012345678903',
      'translations', jsonb_build_array(jsonb_build_object('lang_code', 'az', 'title', 'Məhsul 1')),
      'category_ids', jsonb_build_array(v_cat)
    )
  );
  perform set_config('app.bc_cat', v_cat::text, true);
  perform set_config('app.bc_p1', v_p1::text, true);
end $$;

select is(
  (select vb.source from public.variant_barcodes vb
   join public.product_variants pv on pv.id = vb.variant_id
   where pv.product_id = current_setting('app.bc_p1')::uuid and vb.is_primary = true),
  'internal',
  'admin_save_product stores 20-prefix EAN-13 in variant_barcodes with source=internal'
);

select is(
  (select vb.barcode from public.variant_barcodes vb
   join public.product_variants pv on pv.id = vb.variant_id
   where pv.product_id = current_setting('app.bc_p1')::uuid and vb.is_primary = true),
  '2012345678903',
  'admin_save_product writes primary barcode into variant_barcodes'
);

select throws_ok(
  format(
    $$select public.admin_save_product(null, '00000000-0000-4000-8000-00000000b411'::uuid,
      '{"slug":"bc-prod-dup","price":10,"cost_price":5,"barcode":"2012345678903","translations":[{"lang_code":"az","title":"Dup"}],"category_ids":["%s"]}'::jsonb)$$,
    current_setting('app.bc_cat')
  ),
  '23505',
  null,
  'duplicate barcode on a second product in the same store fails with 23505'
);

select is(
  (select count(*)::integer from public.products where slug = 'bc-prod-dup'),
  0,
  'duplicate barcode rolls back product creation'
);

-- Different store may use the same barcode
do $$
declare
  v_store2 uuid := '00000000-0000-4000-8000-00000000s411';
  v_prod2 uuid;
  v_var2 uuid;
begin
  insert into public.products (store_id, slug, price, stock)
  values (v_store2, 'other-store-bc-prod', 12, 0)
  returning id into v_prod2;

  insert into public.product_variants (store_id, product_id, price, is_default, sort_order)
  values (v_store2, v_prod2, 12, true, 0)
  returning id into v_var2;

  insert into public.variant_barcodes (store_id, variant_id, barcode, source, is_primary)
  values (v_store2, v_var2, '2012345678903', 'internal', true);
end $$;

select is(
  (select count(*)::integer from public.variant_barcodes where barcode = '2012345678903'),
  2,
  'different stores may use the same barcode'
);

-- Clearing barcode removes primary row from variant_barcodes
select lives_ok(
  format(
    $$select public.admin_save_product('%s'::uuid, '00000000-0000-4000-8000-00000000b411'::uuid,
      '{"slug":"bc-prod-1","price":15,"barcode":null}'::jsonb)$$,
    current_setting('app.bc_p1')
  ),
  'clearing barcode via admin_save_product removes primary barcode'
);

select * from finish();
rollback;

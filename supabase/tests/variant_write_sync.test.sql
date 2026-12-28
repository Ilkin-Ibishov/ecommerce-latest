-- #785: one writer for the default variant's price/SKU on products and for the barcode mirror, and the
-- all-or-nothing matrix create (admin_create_product_with_variants) and variant edit (admin_update_variant).
-- Ids use prefix 00000000-0000-4000-8000-0000000785..; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

create function pg_temp.id(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000785' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.var(p_sku text) returns uuid language sql as $$
  select v.id from public.product_variants v where v.sku = p_sku $$;
create function pg_temp.prod() returns uuid language sql as $$
  select p.id from public.products p where p.slug = 't785-bear' $$;

insert into auth.users (id, email, raw_app_meta_data) values (pg_temp.id(1), 't785-owner@example.invalid', '{}'::jsonb);
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = pg_temp.id(1);
set local session_replication_role = origin;

-- The API calls these as store_api in its own store.
set local role store_api;
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}';

-- 1–8. Matrix create writes product, options, variants, barcodes, costs and opening stock together.
select lives_ok($$
  select public.admin_create_product_with_variants(
    '00000000-0000-4000-8000-000000078501',
    '{"slug":"t785-bear","sku":"T785-S","price":10,"cost_price":4,"cost_is_free":false,"track_stock":true,"stock":0,"initial_quantity":0}',
    '[{"name":"Size","values":["S","M","L"]}]',
    '[{"sku":"T785-S","barcode":null,"price":10,"cost_price":4,"cost_is_free":false,"stock":3,"unit_of_measure":"pcs","track_stock":true,"option_value_indexes":[0]},
      {"sku":"T785-M","barcode":"4780000000017","barcode_source":"manufacturer","price":12,"cost_price":5,"cost_is_free":false,"stock":0,"unit_of_measure":"pcs","track_stock":true,"option_value_indexes":[1]},
      {"sku":"T785-L","barcode":null,"price":15,"cost_price":0,"cost_is_free":true,"stock":2,"unit_of_measure":"pcs","track_stock":true,"option_value_indexes":[2]}]'
  )$$, 'matrix create succeeds');
select is((select count(*)::int from public.product_variants where product_id = pg_temp.prod()), 3, 'three variants');
select is((select count(*)::int from public.product_option_values pov join public.product_option_types pot on pot.id = pov.option_type_id
           where pot.product_id = pg_temp.prod()), 3, 'one option type with three values');
select is((select string_agg(pov.value, ',' order by pv.sort_order) from public.variant_option_values vov
           join public.product_variants pv on pv.id = vov.variant_id join public.product_option_values pov on pov.id = vov.option_value_id
           where pv.product_id = pg_temp.prod()), 'S,M,L', 'each row links its own value');
select is((select string_agg(pv.on_hand::int::text, ',' order by pv.sort_order) from public.product_variants pv where pv.product_id = pg_temp.prod()),
          '3,0,2', 'opening stock per row');
select is((select count(*)::int from public.variant_costs vc join public.product_variants pv on pv.id = vc.variant_id
           where pv.product_id = pg_temp.prod()), 3, 'every variant has a cost');
select is((select barcode from public.product_variants where id = pg_temp.var('T785-M')), '4780000000017', 'barcode mirror set for a matrix row');
select results_eq($$select price, sku from public.products where id = pg_temp.prod()$$,
                  $$values (10::numeric(10,2), 'T785-S'::text)$$, 'product shows the default variant');

-- 9–10. A failure in a later row leaves nothing behind.
select set_config('t785.moves', (select count(*)::text from public.stock_movements), true);
select throws_ok($$
  select public.admin_create_product_with_variants(
    '00000000-0000-4000-8000-000000078501',
    '{"slug":"t785-fail","sku":"T785-F1","price":10,"cost_price":4,"track_stock":true,"stock":0,"initial_quantity":0}',
    '[{"name":"Size","values":["S","M"]}]',
    '[{"sku":"T785-F1","price":10,"cost_price":4,"stock":5,"track_stock":true,"option_value_indexes":[0]},
      {"sku":"T785-M","price":12,"cost_price":5,"stock":5,"track_stock":true,"option_value_indexes":[1]}]'
  )$$, '23505', null, 'duplicate SKU in row 2 fails the whole create');
select ok((select count(*) from public.products where slug = 't785-fail') = 0
          and (select count(*)::text from public.stock_movements) = current_setting('t785.moves'),
          'no product and no opening stock left after the failure');

-- 11–14. The default variant's price and SKU reach the product through the trigger.
update public.product_variants set price = 11 where id = pg_temp.var('T785-S');
select is((select price from public.products where id = pg_temp.prod()), 11::numeric(10,2), 'default price edit reaches the product');
update public.products set original_price = 20, is_on_sale = true where id = pg_temp.prod();
update public.product_variants set price = 25 where id = pg_temp.var('T785-S');
select results_eq($$select price, original_price, is_on_sale from public.products where id = pg_temp.prod()$$,
                  $$values (25::numeric(10,2), null::numeric(10,2), false)$$, 'a price at or above the was price ends the sale');
update public.product_variants set price = 30 where id = pg_temp.var('T785-L');
select is((select price from public.products where id = pg_temp.prod()), 25::numeric(10,2), 'a non-default variant does not touch the product');
select public.set_default_variant(pg_temp.var('T785-M'));
select results_eq($$select price, sku from public.products where id = pg_temp.prod()$$,
                  $$values (12::numeric(10,2), 'T785-M'::text)$$, 'switching the default copies price and SKU');

-- 15–21. admin_update_variant applies every part of an edit.
insert into public.product_option_values (option_type_id, value, sort_order)
select pot.id, 'XL', 3 from public.product_option_types pot where pot.product_id = pg_temp.prod();
select set_config('t785.xl', (select pov.id::text from public.product_option_values pov where pov.value = 'XL'
  and pov.option_type_id = (select pot.id from public.product_option_types pot where pot.product_id = pg_temp.prod())), true);
select lives_ok(format($$select public.admin_update_variant(%L, %L, %L)$$, pg_temp.var('T785-M'), pg_temp.id(1),
  jsonb_build_object('price', 13, 'sku', 'T785-M2', 'barcode', '4780000000024', 'option_value_ids', jsonb_build_array(current_setting('t785.xl')),
                     'cost_price', 6, 'cost_note', 't785 correction')), 'variant edit succeeds');
select results_eq($$select price, sku from public.products where id = pg_temp.prod()$$,
                  $$values (13::numeric(10,2), 'T785-M2'::text)$$, 'edit of the default variant reaches the product');
select is((select barcode from public.product_variants where id = pg_temp.var('T785-M2')), '4780000000024', 'mirror follows the new primary');
select is((select count(*)::int from public.variant_barcodes where variant_id = pg_temp.var('T785-M2') and is_primary), 1, 'one primary barcode');
select is((select string_agg(option_value_id::text, ',') from public.variant_option_values where variant_id = pg_temp.var('T785-M2')),
          current_setting('t785.xl'), 'option values replaced');
select is((select cost_price from public.variant_costs where variant_id = pg_temp.var('T785-M2')), 6::numeric(10,2), 'cost corrected');
select results_eq(format($$select old_cost, new_cost, note, actor_id from public.variant_cost_corrections where variant_id = %L$$, pg_temp.var('T785-M2')),
                  $$values (5::numeric(12,4), 6::numeric(12,4), 't785 correction'::text, '00000000-0000-4000-8000-000000078501'::uuid)$$,
                  'one correction row with old and new cost, note and actor');

-- 22–24. A failing edit rolls back its earlier steps.
insert into public.variant_barcodes (variant_id, barcode, source, is_primary)
values (pg_temp.var('T785-L'), '4780000000031', 'manufacturer', true);
select throws_ok(format($$select public.admin_update_variant(%L, %L, %L)$$, pg_temp.var('T785-M2'), pg_temp.id(1),
  '{"price": 99, "sku": "T785-X", "barcode": "4780000000031"}'::jsonb), '23505', null, 'barcode taken by another variant fails the edit');
select results_eq($$select v.price, v.sku, p.price from public.product_variants v join public.products p on p.id = v.product_id
                    where v.id = pg_temp.var('T785-M2')$$,
                  $$values (13::numeric(10,2), 'T785-M2'::text, 13::numeric(10,2))$$, 'price and SKU unchanged after the failed edit');
select throws_ok(format($$select public.admin_update_variant(%L, %L, '{"price": 1}')$$, pg_temp.id(99), pg_temp.id(1)),
                 'ST002', null, 'unknown variant is ST002');

-- 25–28. Clearing the barcode clears the mirror; an unchanged cost writes no correction.
select public.admin_update_variant(pg_temp.var('T785-M2'), pg_temp.id(1), '{"barcode": null}');
select is((select barcode from public.product_variants where id = pg_temp.var('T785-M2')), null, 'mirror cleared with the primary');
select is((select count(*)::int from public.variant_barcodes where variant_id = pg_temp.var('T785-M2') and is_primary), 0, 'no primary left');
select public.admin_update_variant(pg_temp.var('T785-M2'), pg_temp.id(1), '{"cost_price": 6}');
select is((select count(*)::int from public.variant_cost_corrections where variant_id = pg_temp.var('T785-M2')), 1,
          'unchanged cost writes no correction');

-- A variant with no opening cost yet takes the entered cost as its opening cost, not a correction (#315).
insert into public.product_variants (product_id, sku, price, is_default, sort_order) values (pg_temp.prod(), 'T785-N', 9, false, 5);
select public.admin_update_variant(pg_temp.var('T785-N'), pg_temp.id(1), '{"cost_price": 7}');
select results_eq(format($$select vc.opening_cost, (select count(*)::int from public.variant_cost_corrections c where c.variant_id = vc.variant_id)
                    from public.variant_costs vc where vc.variant_id = %L$$, pg_temp.var('T785-N')),
                  $$values (7::numeric(10,2), 0)$$, 'first cost becomes the opening cost');

-- 29. Another store's variant is refused.
reset role;
reset request.jwt.claims;
insert into public.stores (id, slug) values (pg_temp.id(90), 't785-other');
insert into public.products (id, store_id, slug, price) values (pg_temp.id(91), pg_temp.id(90), 't785-other-p', 5);
insert into public.product_variants (id, store_id, product_id, sku, price, is_default) values (pg_temp.id(92), pg_temp.id(90), pg_temp.id(91), 'T785-OTH', 5, true);
set local role store_api;
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}';
select throws_ok(format($$select public.admin_update_variant(%L, %L, '{"price": 1}')$$, pg_temp.id(92), pg_temp.id(1)),
                 '42501', null, 'cross-store edit refused');

select * from finish();
rollback;

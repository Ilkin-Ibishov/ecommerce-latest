-- Tests for allow_negative_stock setting and negative_stock_override column behavior.
-- Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

-- Fixtures: one product, one variant without stock
insert into public.products (id, slug, price)
values ('00000000-0000-4000-8000-0000000000d0', 'pgtap-negative-stock', 10);

insert into public.product_variants (id, product_id, price, is_default)
values ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000d0', 10, true);

select col_type_is('public', 'site_settings', 'allow_negative_stock', 'boolean', 'site_settings.allow_negative_stock is boolean');
select col_not_null('public', 'site_settings', 'allow_negative_stock', 'site_settings.allow_negative_stock is not null');
select col_default_is('public', 'site_settings', 'allow_negative_stock', 'false', 'site_settings.allow_negative_stock default false');
select col_type_is('public', 'stock_movements', 'negative_stock_override', 'boolean', 'stock_movements.negative_stock_override is boolean');
select col_not_null('public', 'stock_movements', 'negative_stock_override', 'stock_movements.negative_stock_override is not null');
select col_default_is('public', 'stock_movements', 'negative_stock_override', 'false', 'stock_movements.negative_stock_override default false');

select throws_ok(
  $$insert into public.stock_movements (variant_id, quantity_delta, reason) values ('00000000-0000-4000-8000-0000000000d1', -1, 'manual_adjustment')$$,
  'ST001',
  null,
  'movement taking stock below zero fails with ST001'
);

update public.site_settings set allow_negative_stock = true;
select lives_ok(
  $$insert into public.stock_movements (id, variant_id, quantity_delta, reason) values ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-0000000000d1', -1, 'manual_adjustment')$$,
  'movement accepted when allow_negative_stock is true'
);
select is(
  (select negative_stock_override from public.stock_movements where id = '00000000-0000-4000-8000-0000000000d2'),
  true,
  'negative_stock_override is true'
);
update public.site_settings set allow_negative_stock = false;

select * from finish();
rollback;

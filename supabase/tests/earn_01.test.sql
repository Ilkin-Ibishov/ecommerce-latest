-- #958 (docs/design-notes/earn-01.md): sales.attribute on the manager template only, Instagram and other
-- manual orders keep entered_by, and staff_earnings_enabled is on unless the store setting is 'false'.
-- Ids use the prefix 00000000-0000-4000-8000-000000958. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

select is((select row(module, kind, requires, sort_order)::text from public.permissions where key = 'sales.attribute'),
  '(orders,sensitive,,250)', 'sales.attribute is a sensitive orders key with no prerequisite');
select is((select array_agg(template_key order by template_key) from public.role_template_permissions
  where permission_key = 'sales.attribute'), array['manager'], 'only the manager template has sales.attribute');

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000958a01', 'earn01-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000958a02', 'earn01-seller@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000958a01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id)
  where id = '00000000-0000-4000-8000-000000958a02';
set local session_replication_role = origin;

insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000958b00', 'pgtap-earn01', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-000000958b01', '00000000-0000-4000-8000-000000958b00', 'EARN01-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000000958b01', 1);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-000000958b01', 4, 'manual_adjustment');

create function pg_temp.manual(p_id uuid, p_source text) returns uuid language sql as $$
  select public.place_manual_order(p_id, '00000000-0000-4000-8000-000000958a02', p_source, 'Earn buyer',
    '+994500000958', 'Baku', 10,
    '[{"product_id":"00000000-0000-4000-8000-000000958b00","variant_id":"00000000-0000-4000-8000-000000958b01","quantity":1,"product_price_snapshot":10,"product_title_snapshot":"EARN item","variant_title_snapshot":null,"sku_snapshot":null,"line_total":10}]',
    null, null, 0) $$;

select lives_ok($$select pg_temp.manual('00000000-0000-4000-8000-000000958c01', 'instagram')$$,
  'an employee can enter an Instagram order');
select is((select row(source, entered_by)::text from public.orders where id = '00000000-0000-4000-8000-000000958c01'),
  '(instagram,00000000-0000-4000-8000-000000958a02)', 'the Instagram order keeps source and the employee who entered it');
select lives_ok($$select pg_temp.manual('00000000-0000-4000-8000-000000958c02', 'other')$$,
  'an employee can enter an order whose source is other');
select is((select source from public.orders where id = '00000000-0000-4000-8000-000000958c02'),
  'other', 'the other order keeps source other');

select is(public.staff_earnings_enabled(public.default_store_id()), true, 'the switch is on when the store has no row');
insert into public.store_settings (store_id, key, value)
values (public.default_store_id(), 'staff_earnings_enabled', 'false');
select is(public.staff_earnings_enabled(public.default_store_id()), false, 'value false turns the switch off');
update public.store_settings set value = 'true'
  where store_id = public.default_store_id() and key = 'staff_earnings_enabled';
select is(public.staff_earnings_enabled(public.default_store_id()), true, 'any value other than false leaves the switch on');

select * from finish();
rollback;

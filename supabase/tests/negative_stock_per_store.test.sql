-- Stock audit AR-01: allow_negative_stock is read from the movement's own store.
-- Store A keeps the floor (flag false) while store B allows negative stock (flag true).
-- Before the fix both reads used `site_settings LIMIT 1`, so one of the two stores got the other's flag.
-- Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

-- Store A is the default store; store B is new.
insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000000e0', 'pgtap-negative-b');
insert into public.site_settings (store_id, allow_negative_stock)
values ('00000000-0000-4000-8000-0000000000e0', true);
update public.site_settings set allow_negative_stock = false
where store_id = '00000000-0000-4000-8000-000000000001';

-- One product and variant with no stock in each store.
insert into public.products (id, slug, price, store_id) values
  ('00000000-0000-4000-8000-0000000000e1', 'pgtap-neg-a', 10, '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-0000000000e2', 'pgtap-neg-b', 10, '00000000-0000-4000-8000-0000000000e0');
insert into public.product_variants (id, product_id, price, is_default, store_id) values
  ('00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-0000000000e1', 10, true, '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-0000000000e4', '00000000-0000-4000-8000-0000000000e2', 10, true, '00000000-0000-4000-8000-0000000000e0');

select throws_ok(
  $$insert into public.stock_movements (variant_id, quantity_delta, reason, store_id)
    values ('00000000-0000-4000-8000-0000000000e3', -1, 'manual_adjustment', '00000000-0000-4000-8000-000000000001')$$,
  'ST001', null,
  'store A keeps its floor although store B allows negative stock');

select lives_ok(
  $$insert into public.stock_movements (variant_id, quantity_delta, reason, store_id)
    values ('00000000-0000-4000-8000-0000000000e4', -1, 'manual_adjustment', '00000000-0000-4000-8000-0000000000e0')$$,
  'store B may go below zero because its own flag is on');

select is(
  (select on_hand from public.product_variants where id = '00000000-0000-4000-8000-0000000000e4'),
  -1::numeric,
  'store B on_hand is -1');

-- S4 (docs/rules/03-stock.md §3 Q2): placing an order reserves its units and needs available stock whatever the
-- store's flag, so neither store can place an order for a unit it does not have. Before S4 this checked that
-- decrement_order_stock read the flag of the order's store (store B could oversell).
-- A customer per store: the store follows app_metadata.store_id.
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-4000-8000-0000000000e7', 'pgtap-neg-a@example.invalid', '{}'::jsonb),
  ('00000000-0000-4000-8000-0000000000e8', 'pgtap-neg-b@example.invalid',
   '{"store_id":"00000000-0000-4000-8000-0000000000e0"}'::jsonb);
create function pg_temp.place(p_order uuid, p_user uuid, p_product uuid, p_variant uuid) returns uuid language sql as $$
  select public.place_order(p_order, p_user, 'A', '000', 'x', 10, 0, 10,
    jsonb_build_array(jsonb_build_object('product_id', p_product, 'variant_id', p_variant, 'quantity', 1,
      'product_price_snapshot', 10, 'product_title_snapshot', 'neg', 'line_total', 10))) $$;

select throws_ok(
  $$select pg_temp.place('00000000-0000-4000-8000-0000000000e5', '00000000-0000-4000-8000-0000000000e7',
    '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000e3')$$,
  'ST014', null,
  'an order in store A cannot be placed without available stock');

-- The API calls as store_api with the store in the token.
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-0000000000e0"}';
select throws_ok(
  $$select pg_temp.place('00000000-0000-4000-8000-0000000000e6', '00000000-0000-4000-8000-0000000000e8',
    '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000e4')$$,
  'ST014', null,
  'nor in store B although its flag allows negative stock (S4: placing needs available whatever the flag)');

reset request.jwt.claims;

select * from finish();
rollback;

-- Issue #301: get_low_stock_signals uses the caller's own store, for the threshold setting and for the variants.
-- Issue #753: hidden and archived products are excluded from get_low_stock_signals.
-- Store A (default) sets the store-wide threshold to 2, store B to 10. Each store has one tracked variant with 5
-- on hand and no own threshold. Store A must not see its variant as low (5 > 2); store B must (5 <= 10), and
-- neither store may see the other's variant. Store B also has hidden and archived zero-stock products that must
-- not appear. Also checks the function still runs as store_api, which the store filter no longer depends on but
-- the report design does (20261207250100).
-- Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000003b0', 'pgtap-lowstock-b');
insert into public.store_settings (store_id, key, value) values
  ('00000000-0000-4000-8000-000000000001', 'low_stock_threshold', '2'),
  ('00000000-0000-4000-8000-0000000003b0', 'low_stock_threshold', '10')
on conflict (store_id, key) do update set value = excluded.value;

insert into public.products (id, slug, price, store_id, status) values
  ('00000000-0000-4000-8000-0000000003a1', 'pgtap-lowstock-a', 10, '00000000-0000-4000-8000-000000000001', 'active'),
  ('00000000-0000-4000-8000-0000000003b1', 'pgtap-lowstock-b', 10, '00000000-0000-4000-8000-0000000003b0', 'active'),
  ('00000000-0000-4000-8000-0000000003b3', 'pgtap-lowstock-b-hidden', 10, '00000000-0000-4000-8000-0000000003b0', 'hidden'),
  ('00000000-0000-4000-8000-0000000003b5', 'pgtap-lowstock-b-archived', 10, '00000000-0000-4000-8000-0000000003b0', 'archived');
insert into public.product_variants (id, product_id, price, is_default, track_stock, store_id) values
  ('00000000-0000-4000-8000-0000000003a2', '00000000-0000-4000-8000-0000000003a1', 10, true, true, '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-0000000003b2', '00000000-0000-4000-8000-0000000003b1', 10, true, true, '00000000-0000-4000-8000-0000000003b0'),
  ('00000000-0000-4000-8000-0000000003b4', '00000000-0000-4000-8000-0000000003b3', 10, true, true, '00000000-0000-4000-8000-0000000003b0'),
  ('00000000-0000-4000-8000-0000000003b6', '00000000-0000-4000-8000-0000000003b5', 10, true, true, '00000000-0000-4000-8000-0000000003b0');
-- #321: stock comes in only on a variant with a cost, so the fixture gives its variants an opening cost.
select public.set_opening_cost(v, 1) from unnest(array['00000000-0000-4000-8000-0000000003a2', '00000000-0000-4000-8000-0000000003b2']::uuid[]) v;
insert into public.stock_movements (variant_id, quantity_delta, reason, store_id) values
  ('00000000-0000-4000-8000-0000000003a2', 5, 'manual_adjustment', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-0000000003b2', 5, 'manual_adjustment', '00000000-0000-4000-8000-0000000003b0');

select is(
  (select pg_get_userbyid(p.proowner)::text from pg_proc p
   where p.oid = 'public.get_low_stock_signals(text, text)'::regprocedure),
  'store_api',
  'get_low_stock_signals still runs as store_api');

set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}';
select is(
  (select count(*)::int from public.get_low_stock_signals()
   where variant_id = '00000000-0000-4000-8000-0000000003a2'),
  0,
  'store A uses its own threshold of 2, so 5 on hand is not low');
select is(
  (select count(*)::int from public.get_low_stock_signals()
   where variant_id = '00000000-0000-4000-8000-0000000003b2'),
  0,
  'store A does not see store B''s variant');

set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-0000000003b0"}';
select results_eq(
  $$select threshold, status from public.get_low_stock_signals()
    where variant_id = '00000000-0000-4000-8000-0000000003b2'$$,
  $$values (10::numeric, 'low'::text)$$,
  'store B uses its own threshold of 10, so 5 on hand is low');
select is(
  (select count(*)::int from public.get_low_stock_signals()
   where variant_id = '00000000-0000-4000-8000-0000000003a2'),
  0,
  'store B does not see store A''s variant');
select is(
  (select count(*)::int from public.get_low_stock_signals()
   where variant_id = '00000000-0000-4000-8000-0000000003b4'),
  0,
  'hidden zero-stock product is excluded from get_low_stock_signals');
select is(
  (select count(*)::int from public.get_low_stock_signals()
   where variant_id = '00000000-0000-4000-8000-0000000003b6'),
  0,
  'archived zero-stock product is excluded from get_low_stock_signals');

reset request.jwt.claims;

select * from finish();
rollback;

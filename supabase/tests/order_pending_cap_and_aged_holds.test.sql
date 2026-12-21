-- #440 (F-07): per-user pending online order cap (3) in place_order and read-time order_aged_holds view.
-- Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-00000000440e', 'pgtap-440-b');
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-4000-8000-0000000044a1', '440-owner@example.invalid', '{}'::jsonb),
  ('00000000-0000-4000-8000-0000000044a2', '440-buyer1@example.invalid', '{}'::jsonb),
  ('00000000-0000-4000-8000-0000000044a3', '440-buyer2@example.invalid', '{}'::jsonb),
  ('00000000-0000-4000-8000-0000000044a4', '440-storeb@example.invalid', '{"store_id":"00000000-0000-4000-8000-00000000440e"}'::jsonb);

set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null, phone = '+994500004401' where id = '00000000-0000-4000-8000-0000000044a1';
update public.users set phone = '+994500004402' where id = '00000000-0000-4000-8000-0000000044a2';
update public.users set phone = '+994500004403' where id = '00000000-0000-4000-8000-0000000044a3';
update public.users set phone = '+994500004404' where id = '00000000-0000-4000-8000-0000000044a4';
set local session_replication_role = origin;

insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000044b0', 'pgtap-440', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock) values
  ('00000000-0000-4000-8000-0000000044b1', '00000000-0000-4000-8000-0000000044b0', '440-V1', 10, true, true),
  ('00000000-0000-4000-8000-0000000044b2', '00000000-0000-4000-8000-0000000044b0', '440-V2', 10, false, true);
select public.set_opening_cost('00000000-0000-4000-8000-0000000044b1', 2);
select public.set_opening_cost('00000000-0000-4000-8000-0000000044b2', 2);
insert into public.stock_movements (variant_id, quantity_delta, reason) values
  ('00000000-0000-4000-8000-0000000044b1', 20, 'manual_adjustment'),
  ('00000000-0000-4000-8000-0000000044b2', 20, 'manual_adjustment');

create function pg_temp.place_one(p_order uuid, p_buyer uuid) returns uuid language sql as $$
  select public.place_order(
    p_order, p_buyer, 'Buyer', '+994500004402', 'Baku', 20, 0, 20,
    '[{"product_id":"00000000-0000-4000-8000-0000000044b0","variant_id":"00000000-0000-4000-8000-0000000044b1","quantity":1,"product_price_snapshot":10,"product_title_snapshot":"P","variant_title_snapshot":"V1","sku_snapshot":"440-V1","line_total":10},{"product_id":"00000000-0000-4000-8000-0000000044b0","variant_id":"00000000-0000-4000-8000-0000000044b2","quantity":1,"product_price_snapshot":10,"product_title_snapshot":"P","variant_title_snapshot":"V2","sku_snapshot":"440-V2","line_total":10}]'::jsonb
  )
$$;

set local role service_role;

-- 1-3: first 3 pending orders succeed for buyer1.
select lives_ok($$select pg_temp.place_one('00000000-0000-4000-8000-0000000044c1', '00000000-0000-4000-8000-0000000044a2')$$, '1st pending order succeeds');
select lives_ok($$select pg_temp.place_one('00000000-0000-4000-8000-0000000044c2', '00000000-0000-4000-8000-0000000044a2')$$, '2nd pending order succeeds');
select lives_ok($$select pg_temp.place_one('00000000-0000-4000-8000-0000000044c3', '00000000-0000-4000-8000-0000000044a2')$$, '3rd pending order succeeds');

-- 4: 4th pending order for buyer1 is refused with OR014.
select throws_ok(
  $$select pg_temp.place_one('00000000-0000-4000-8000-0000000044c4', '00000000-0000-4000-8000-0000000044a2')$$,
  'OR014', null, '4th pending order for same user is refused with OR014'
);

-- 5: retry of existing 3rd order id still hits orders_pkey (23505), not OR014.
select throws_ok(
  $$select pg_temp.place_one('00000000-0000-4000-8000-0000000044c3', '00000000-0000-4000-8000-0000000044a2')$$,
  '23505', null, 'retry of 3rd order hits orders_pkey instead of OR014'
);

-- 6: another buyer is unaffected.
select lives_ok($$select pg_temp.place_one('00000000-0000-4000-8000-0000000044c5', '00000000-0000-4000-8000-0000000044a3')$$, 'another buyer is unaffected');

-- 7: confirming one order to phone_verified frees a pending slot.
select lives_ok($$select public.set_order_status('00000000-0000-4000-8000-0000000044c1', 'phone_verified', '00000000-0000-4000-8000-0000000044a1')$$, 'confirming 1st order to phone_verified');
select lives_ok($$select pg_temp.place_one('00000000-0000-4000-8000-0000000044c4', '00000000-0000-4000-8000-0000000044a2')$$, 'new pending order succeeds once 1 moved to phone_verified');

-- 8: cancelling 2nd order leaves only c1 (phone_verified), c3 (pending), c4 (pending), c5 (pending) in order_aged_holds, grouped 1 row per order with 2 held_units & 2 held_lines.
select public.set_order_status('00000000-0000-4000-8000-0000000044c2', 'cancelled', '00000000-0000-4000-8000-0000000044a1');
select is(
  (select row(count(*)::int, min(held_units)::numeric, min(held_lines)::int)::text
   from public.order_aged_holds
   where id in ('00000000-0000-4000-8000-0000000044c1','00000000-0000-4000-8000-0000000044c2','00000000-0000-4000-8000-0000000044c3','00000000-0000-4000-8000-0000000044c4')),
  '(3,2.000,2)',
  'order_aged_holds includes pending and phone_verified, excludes cancelled, 1 row per order'
);

-- 9-11: privileges on order_aged_holds (server-only, no anon/authenticated SELECT).
reset role;
select ok(not has_table_privilege('anon', 'public.order_aged_holds', 'SELECT'), 'anon cannot select order_aged_holds');
select ok(not has_table_privilege('authenticated', 'public.order_aged_holds', 'SELECT'), 'authenticated cannot select order_aged_holds');

select * from finish();
rollback;

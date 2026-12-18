-- #442: the reorder list counts parts consumed by gift-box assembly, netted per variant against parts that come back
-- through a break. A break has its own transaction_id, so netting by transaction would miss it. The window is 28
-- days. Variant ids use the prefix 00000000-0000-4000-8000-000000442b0. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000442a00', 'pgtap-reorder-assembly', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
select ('00000000-0000-4000-8000-000000442b0' || n)::uuid, '00000000-0000-4000-8000-000000442a00', 'R442-' || n, 10, n = 1, true
from generate_series(1, 6) n;
select public.set_opening_cost(('00000000-0000-4000-8000-000000442b0' || n)::uuid, 1) from generate_series(1, 6) n;

-- 1 = part used in 3 batches only; 2 = part used in 3 batches, some boxes broken; 3 = fully broken back;
-- 4 = the box (only broken); 5 = counter + online sale + one batch; 6 = used outside the window.
create function pg_temp.mv(p_n int, p_q numeric, p_reason text, p_tx uuid default null, p_ref text default null,
                           p_days int default 0) returns void language sql as $$
  insert into public.stock_movements (variant_id, quantity_delta, reason, transaction_id, reference_id, posting_date)
  values (('00000000-0000-4000-8000-000000442b0' || p_n)::uuid, p_q, p_reason::public.stock_movement_reason, p_tx, p_ref,
          now() - make_interval(days => p_days)) $$;

select pg_temp.mv(1, 10, 'manual_adjustment', null, null, 1);
select pg_temp.mv(2, 14, 'manual_adjustment', null, null, 1);
select pg_temp.mv(3, 10, 'manual_adjustment', null, null, 1);
select pg_temp.mv(4, 5, 'manual_adjustment', null, null, 1);
select pg_temp.mv(5, 10, 'manual_adjustment', null, null, 1);
select pg_temp.mv(6, 5, 'manual_adjustment', null, null, 40);

-- (a) three batches: 2 + 3 + 1 = 6 units.
select pg_temp.mv(1, -2, 'assembly_consume', gen_random_uuid());
select pg_temp.mv(1, -3, 'assembly_consume', gen_random_uuid());
select pg_temp.mv(1, -1, 'assembly_consume', gen_random_uuid());
-- (b) three batches of 4 = 12, then a break returns 5 parts: 7 units.
select pg_temp.mv(2, -4, 'assembly_consume', gen_random_uuid());
select pg_temp.mv(2, -4, 'assembly_consume', gen_random_uuid());
select pg_temp.mv(2, -4, 'assembly_consume', gen_random_uuid());
select pg_temp.mv(2, 5, 'assembly_break', gen_random_uuid());
-- (c) all 3 parts come back.
select pg_temp.mv(3, -3, 'assembly_consume', gen_random_uuid());
select pg_temp.mv(3, 3, 'assembly_break', gen_random_uuid());
-- (d) the box: only a negative break row.
select pg_temp.mv(4, -2, 'assembly_break', gen_random_uuid());
-- (e) counter 2 + online 1 + one batch of 3.
select pg_temp.mv(5, -2, 'counter_sale', null, 'r442-counter');
select pg_temp.mv(5, -1, 'online_sale', null, 'r442-online');
select pg_temp.mv(5, -3, 'assembly_consume', gen_random_uuid());
-- (f) used 40 days ago, outside the 28-day window.
select pg_temp.mv(6, -4, 'assembly_consume', gen_random_uuid(), null, 40);

-- The report runs as store_api, so row level security needs to know the store.
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-000000000001"}';
create temp table res on commit drop as
select * from public.get_reorder_suggestions(28, 60, 3) g
where g.variant_id::text like '00000000-0000-4000-8000-000000442b0%';
grant all on res to public;

select is((select units_sold_window from res where variant_id = '00000000-0000-4000-8000-000000442b01'), 6::numeric, '(a) three batches add up to 6 units');
select is((select velocity from res where variant_id = '00000000-0000-4000-8000-000000442b01'), 0.2143, '(a) velocity is 6 / 28');
select is((select sales_count from res where variant_id = '00000000-0000-4000-8000-000000442b01'), 3, '(a) each batch counts as one sale');
select is((select suggested_qty from res where variant_id = '00000000-0000-4000-8000-000000442b01'), 9::numeric, '(a) enough data: suggested quantity is filled (60 x 0.2143 - 4, rounded up)');
select is((select units_sold_window from res where variant_id = '00000000-0000-4000-8000-000000442b02'), 7::numeric, '(b) a break lowers units by exactly the parts returned');
select is((select velocity from res where variant_id = '00000000-0000-4000-8000-000000442b02'), 0.25, '(b) velocity is 7 / 28');
select is((select sales_count from res where variant_id = '00000000-0000-4000-8000-000000442b02'), 3, '(b) the break does not remove a batch from the count');
select is((select count(*)::int from res where variant_id = '00000000-0000-4000-8000-000000442b03'), 0, '(c) parts all broken back are not listed');
select is((select count(*)::int from res where variant_id = '00000000-0000-4000-8000-000000442b04'), 0, '(d) the box with only a negative break row is not listed');
select is((select units_sold_window from res where variant_id = '00000000-0000-4000-8000-000000442b05'), 6::numeric, '(e) counter, online and assembly add up');
select is((select sales_count from res where variant_id = '00000000-0000-4000-8000-000000442b05'), 3, '(e) two sales and one batch make 3');
select is((select count(*)::int from res where variant_id = '00000000-0000-4000-8000-000000442b06'), 0, '(f) use outside the window is ignored');

select * from finish();
rollback;

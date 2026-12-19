-- #442: the reorder list counts parts consumed by gift-box assembly, netted per variant against parts that come back
-- through a break. A break has its own transaction_id, so netting by transaction would miss it. The window is 28
-- days. Variant ids use the prefix 00000000-0000-4000-8000-000000442b and n in two hex digits. Every row is rolled back.
-- Follow-up (box breaks and box count): a break takes the boxes in stock when the window began first, and a batch
-- counts as one sale per box made, in proportion to the parts not returned (a batch without a box row counts as one).
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000442a00', 'pgtap-reorder-assembly', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
select ('00000000-0000-4000-8000-000000442b' || lpad(to_hex(n), 2, '0'))::uuid, '00000000-0000-4000-8000-000000442a00', 'R442-' || n, 10, n = 1, true
from generate_series(1, 18) n;
select public.set_opening_cost(('00000000-0000-4000-8000-000000442b' || lpad(to_hex(n), 2, '0'))::uuid, 1) from generate_series(1, 18) n;

-- 1 = part used in 3 batches only; 2 = part used in 3 batches, some boxes broken; 3 = fully broken back;
-- 4 = the box (only broken); 5 = counter + online sale + one batch; 6 = used outside the window;
-- 7/8 = part/box with a batch outside the window and a break of its box; 9/10 = the same with an older batch;
-- 11/12 = one large batch (5 boxes from 50 parts) with no break; 13/14 = old boxes sold before a break, which takes new boxes.
create function pg_temp.mv(p_n int, p_q numeric, p_reason text, p_tx uuid default null, p_ref text default null,
                           p_days int default 0) returns void language sql as $$
  insert into public.stock_movements (variant_id, quantity_delta, reason, transaction_id, reference_id, posting_date)
  values (('00000000-0000-4000-8000-000000442b' || lpad(to_hex(p_n), 2, '0'))::uuid, p_q, p_reason::public.stock_movement_reason, p_tx, p_ref,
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
-- (g) 7 = part, 8 = box: batch A (40 days ago) made 10 boxes; batch B (now) made 12; then 10 boxes are broken.
-- The 10 boxes broken were all in stock when the window began, so no part comes back: 12 units, 12 boxes.
select pg_temp.mv(7, 30, 'manual_adjustment', null, null, 40);
select pg_temp.mv(7, -10, 'assembly_consume', '00000000-0000-4000-8000-0000004420a1', null, 40);
select pg_temp.mv(8, 10, 'assembly_produce', '00000000-0000-4000-8000-0000004420a1', null, 40);
select pg_temp.mv(7, -12, 'assembly_consume', '00000000-0000-4000-8000-0000004420a2');
select pg_temp.mv(8, 12, 'assembly_produce', '00000000-0000-4000-8000-0000004420a2');
select pg_temp.mv(8, -10, 'assembly_break', '00000000-0000-4000-8000-0000004420a3');
select pg_temp.mv(7, 10, 'assembly_break', '00000000-0000-4000-8000-0000004420a3');
-- (h) 9 = part, 10 = box: an old batch of 4 boxes (40 days ago), batch now of 10 boxes; 6 boxes broken.
-- Stock at window start was 4 boxes, so 2 of the 6 broken boxes were made in the window: 2 of 6 parts return.
-- 10 - 2 = 8 units; 10 boxes in the window give 8 sales.
select pg_temp.mv(9, 20, 'manual_adjustment', null, null, 40);
select pg_temp.mv(9, -4, 'assembly_consume', '00000000-0000-4000-8000-0000004420a4', null, 40);
select pg_temp.mv(10, 4, 'assembly_produce', '00000000-0000-4000-8000-0000004420a4', null, 40);
select pg_temp.mv(9, -10, 'assembly_consume', '00000000-0000-4000-8000-0000004420a5');
select pg_temp.mv(10, 10, 'assembly_produce', '00000000-0000-4000-8000-0000004420a5');
select pg_temp.mv(10, -6, 'assembly_break', '00000000-0000-4000-8000-0000004420a6');
select pg_temp.mv(9, 6, 'assembly_break', '00000000-0000-4000-8000-0000004420a6');
-- (i) 11 = part, 12 = box: one batch of 50 parts made 5 boxes; 10 parts left: 98 suggested with 60 days' cover.
select pg_temp.mv(11, 60, 'manual_adjustment', null, null, 1);
select pg_temp.mv(11, -50, 'assembly_consume', '00000000-0000-4000-8000-0000004420a7');
select pg_temp.mv(12, 5, 'assembly_produce', '00000000-0000-4000-8000-0000004420a7');
-- (j) 13 = part, 14 = box: 10 boxes made 40 days ago are sold 3 days ago; 12 boxes made 2 days ago; then 10 broken.
-- The break takes the 10 boxes made in the window, so 10 of its parts return: 12 - 10 = 2 units, 2 boxes.
-- Rows are ordered so no stock goes negative on insert.
select pg_temp.mv(13, 14, 'manual_adjustment', null, null, 40);
select pg_temp.mv(13, -10, 'assembly_consume', '00000000-0000-4000-8000-0000004420a8', null, 40);
select pg_temp.mv(14, 10, 'assembly_produce', '00000000-0000-4000-8000-0000004420a8', null, 40);
select pg_temp.mv(14, -10, 'counter_sale', null, 'r442-box', 3);
select pg_temp.mv(13, 10, 'assembly_break', '00000000-0000-4000-8000-0000004420aa');
select pg_temp.mv(13, -12, 'assembly_consume', '00000000-0000-4000-8000-0000004420a9', null, 2);
select pg_temp.mv(14, 12, 'assembly_produce', '00000000-0000-4000-8000-0000004420a9', null, 2);
select pg_temp.mv(14, -10, 'assembly_break', '00000000-0000-4000-8000-0000004420aa');
-- (k) 15 = part, 16 = box: 4 old boxes, 10 made in the window, then two breaks of 3. The first takes 3 old boxes, the
-- second the last old one and 2 new ones: 10 - 2 = 8 units, 8 boxes.
select pg_temp.mv(15, 20, 'manual_adjustment', null, null, 40);
select pg_temp.mv(15, -4, 'assembly_consume', '00000000-0000-4000-8000-0000004420b1', null, 40);
select pg_temp.mv(16, 4, 'assembly_produce', '00000000-0000-4000-8000-0000004420b1', null, 40);
select pg_temp.mv(15, -10, 'assembly_consume', '00000000-0000-4000-8000-0000004420b2', null, 3);
select pg_temp.mv(16, 10, 'assembly_produce', '00000000-0000-4000-8000-0000004420b2', null, 3);
select pg_temp.mv(16, -3, 'assembly_break', '00000000-0000-4000-8000-0000004420b3', null, 2);
select pg_temp.mv(15, 3, 'assembly_break', '00000000-0000-4000-8000-0000004420b3', null, 2);
select pg_temp.mv(16, -3, 'assembly_break', '00000000-0000-4000-8000-0000004420b4');
select pg_temp.mv(15, 3, 'assembly_break', '00000000-0000-4000-8000-0000004420b4');
-- (l) 17 = part, 18 = box: 10 old boxes are sold and all come back, 12 are made, then 10 are broken. The returned boxes
-- are old stock again, so the break cancels nothing: 12 units, 12 boxes.
select pg_temp.mv(17, 30, 'manual_adjustment', null, null, 40);
select pg_temp.mv(17, -10, 'assembly_consume', '00000000-0000-4000-8000-0000004420c1', null, 40);
select pg_temp.mv(18, 10, 'assembly_produce', '00000000-0000-4000-8000-0000004420c1', null, 40);
select pg_temp.mv(18, -10, 'counter_sale', null, 'r442-box-l', 4);
select pg_temp.mv(18, 10, 'customer_return', null, 'r442-box-l', 3);
select pg_temp.mv(17, -12, 'assembly_consume', '00000000-0000-4000-8000-0000004420c2', null, 2);
select pg_temp.mv(18, 12, 'assembly_produce', '00000000-0000-4000-8000-0000004420c2', null, 2);
select pg_temp.mv(18, -10, 'assembly_break', '00000000-0000-4000-8000-0000004420c3');
select pg_temp.mv(17, 10, 'assembly_break', '00000000-0000-4000-8000-0000004420c3');

-- The report runs as store_api, so row level security needs to know the store.
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-000000000001"}';
create temp table res on commit drop as
select * from public.get_reorder_suggestions(28, 60, 3) g
where g.variant_id::text like '00000000-0000-4000-8000-000000442b%';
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
select is((select units_sold_window from res where variant_id = '00000000-0000-4000-8000-000000442b07'), 12::numeric, '(g) boxes broken from stock at window start return no parts');
select is((select sales_count from res where variant_id = '00000000-0000-4000-8000-000000442b07'), 12, '(g) 12 boxes made in the window count as 12 sales');
select is((select units_sold_window from res where variant_id = '00000000-0000-4000-8000-000000442b09'), 8::numeric, '(h) only boxes made in the window cancel parts');
select is((select sales_count from res where variant_id = '00000000-0000-4000-8000-000000442b09'), 8, '(h) 10 boxes less 2 of 6 returned parts make 8 sales');
select is((select units_sold_window from res where variant_id = '00000000-0000-4000-8000-000000442b0b'), 50::numeric, '(i) one large batch counts all its parts');
select is((select sales_count from res where variant_id = '00000000-0000-4000-8000-000000442b0b'), 5, '(i) one batch makes 5 sales, one per box');
select is((select has_enough_data from res where variant_id = '00000000-0000-4000-8000-000000442b0b'), true, '(i) 5 boxes is enough data');
select is((select suggested_qty from res where variant_id = '00000000-0000-4000-8000-000000442b0b'), 98::numeric, '(i) 60 days of cover at 50 in 28 days, less 10 on hand, rounded up');
select is((select units_sold_window from res where variant_id = '00000000-0000-4000-8000-000000442b0d'), 2::numeric, '(j) a break takes boxes made in the window once older ones are sold');
select is((select sales_count from res where variant_id = '00000000-0000-4000-8000-000000442b0d'), 2, '(j) the 2 boxes made in the window count as 2 sales');
select is((select units_sold_window from res where variant_id = '00000000-0000-4000-8000-000000442b0f'), 8::numeric, '(k) two breaks use up the old boxes first, then new ones');
select is((select sales_count from res where variant_id = '00000000-0000-4000-8000-000000442b0f'), 8, '(k) 10 boxes less 2 broken new ones make 8 sales');
select is((select units_sold_window from res where variant_id = '00000000-0000-4000-8000-000000442b11'), 12::numeric, '(l) a returned box is old stock, so breaking it cancels nothing');
select is((select sales_count from res where variant_id = '00000000-0000-4000-8000-000000442b11'), 12, '(l) 12 boxes made in the window count as 12 sales');

select * from finish();
rollback;

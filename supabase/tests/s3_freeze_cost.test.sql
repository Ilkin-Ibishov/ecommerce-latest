-- Slice S3 (docs/archive/tasks/s3-freeze-cost.md): each movement gets its cost once, when it is posted, and
-- each sale line keeps the cost it had when it was sold. Nothing later rewrites them.
-- Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(90);

-- People: an owner and a seller in the default store.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000003a01', 's3-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000003a02', 's3-seller@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000003a01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-000000003a02';
set local session_replication_role = origin;

-- One product with stock-tracked variants v1..v9 and a service (no stock) variant v0.
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000003b00', 'pgtap-s3', 20);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
select ('00000000-0000-4000-8000-000000003b0' || n)::uuid, '00000000-0000-4000-8000-000000003b00',
       'S3-V' || n, 20, n = 1, n <> 0
from generate_series(0, 9) n;

-- A posted receipt: one line per (variant, quantity, unit cost), extra costs spread over them.
create function pg_temp.receive(p_lines jsonb, p_extra numeric default null, p_date timestamptz default null)
returns uuid language plpgsql as $$
declare v_id uuid := gen_random_uuid(); v_line jsonb; v_line_id uuid;
begin
  insert into public.goods_receipts (id, receipt_number, status, created_by, posting_date)
  values (v_id, 'GR-S3-' || left(v_id::text, 8), 'draft', '00000000-0000-4000-8000-000000003a01',
          coalesce(p_date, now()));
  for v_line in select * from jsonb_array_elements(p_lines) loop
    insert into public.goods_receipt_lines (receipt_id, variant_id, quantity, sort_order)
    values (v_id, (v_line->>'v')::uuid, (v_line->>'q')::numeric, coalesce((v_line->>'o')::int, 0))
    returning id into v_line_id;
    insert into public.goods_receipt_line_costs (line_id, unit_cost) values (v_line_id, (v_line->>'c')::numeric);
  end loop;
  if p_extra is not null then
    insert into public.goods_receipt_costs (receipt_id, additional_costs) values (v_id, p_extra);
  end if;
  perform public.post_goods_receipt(v_id, '00000000-0000-4000-8000-000000003a01');
  return v_id;
end $$;

-- A posted counter sale of one line at list price.
create function pg_temp.sell(p_variant uuid, p_qty int) returns uuid language plpgsql as $$
declare v_id uuid := gen_random_uuid();
begin
  perform public.post_counter_sale(jsonb_build_object(
    'id', v_id, 'sold_at', now(), 'payment_method', 'cash', 'note', null,
    'displayed_total', p_qty * 20, 'bundle_discount', 0, 'owner_discount', 0, 'total_amount', p_qty * 20,
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', p_variant, 'quantity', p_qty,
      'charged_unit_price', 20, 'bundle_id', null, 'net_line_total', p_qty * 20))),
    'h-' || v_id, '00000000-0000-4000-8000-000000003a02');
  return v_id;
end $$;

create function pg_temp.avg_of(p_variant uuid) returns numeric language sql as $$
  select avg_cost from public.variant_costs where variant_id = p_variant $$;
create function pg_temp.line_cost(p_sale uuid) returns numeric language sql as $$
  select unit_cost from public.counter_sale_line_costs where sale_id = p_sale $$;
create function pg_temp.mv_cost(p_sale uuid) returns numeric language sql as $$
  select smc.unit_cost from public.stock_movement_costs smc
  join public.stock_movements sm on sm.id = smc.movement_id
  where sm.transaction_id = p_sale and sm.quantity_delta < 0 $$;

-- Schema of the slice.
select has_table('public', 'counter_sale_line_costs', 'counter sale lines keep a unit cost beside them');
select hasnt_column('public', 'counter_sale_lines', 'unit_cost', 'a seller-readable line table holds no cost');
select has_column('public', 'variant_costs', 'avg_cost', 'the running average is kept at 4 decimals');
select has_table('public', 'variant_cost_corrections', 'owner cost corrections are recorded');

-- AC1: opening cost is required; 0 needs the free tick unless the variant tracks no stock.
select throws_ok($$select public.set_opening_cost('00000000-0000-4000-8000-000000003b01', null, false)$$,
  'ST060', null, 'a missing opening cost is refused');
select throws_ok($$select public.set_opening_cost('00000000-0000-4000-8000-000000003b01', 0, false)$$,
  'ST061', null, 'cost 0 on a tracked variant without the free tick is refused');
select lives_ok($$select public.set_opening_cost('00000000-0000-4000-8000-000000003b02', 0, true)$$,
  'cost 0 with the free tick is saved');
select is((select cost_is_free from public.variant_costs where variant_id = '00000000-0000-4000-8000-000000003b02'),
  true, 'the free tick is kept');
select lives_ok($$select public.set_opening_cost('00000000-0000-4000-8000-000000003b00', 0, false)$$,
  'cost 0 on a variant that tracks no stock needs no tick');
select lives_ok($$select public.set_opening_cost('00000000-0000-4000-8000-000000003b01', 5, false)$$,
  'an opening cost of 5 is saved');
select is(pg_temp.avg_of('00000000-0000-4000-8000-000000003b01'), 5.0000, 'the opening cost is the average');
select throws_ok($$select public.admin_save_product(null, '00000000-0000-4000-8000-000000003a01',
    '{"slug":"pgtap-s3-nocost","price":10}'::jsonb)$$,
  'ST060', null, 'a product created without a cost is refused');
select throws_ok($$select public.admin_save_product(null, '00000000-0000-4000-8000-000000003a01',
    '{"slug":"pgtap-s3-zero","price":10,"cost_price":0}'::jsonb)$$,
  'ST061', null, 'a product created at cost 0 without the free tick is refused');
select lives_ok($$select public.admin_save_product(null, '00000000-0000-4000-8000-000000003a01',
    '{"slug":"pgtap-s3-free","price":10,"cost_price":0,"cost_is_free":true}'::jsonb)$$,
  'a product created at cost 0 with the free tick is saved');

-- AC5: a receipt dated in the past posts now.
create temp table r(name text primary key, id uuid) on commit drop;
insert into r values ('r1', pg_temp.receive('[{"v":"00000000-0000-4000-8000-000000003b01","q":10,"c":6}]', null, '2026-01-01'));
select is((select min(sm.posting_date) from public.stock_movements sm join public.goods_receipts g
           on g.transaction_id = sm.transaction_id where g.id = (select id from r where name = 'r1')),
  now(), 'a receipt dated in the past posts its movements now');
select is(pg_temp.avg_of('00000000-0000-4000-8000-000000003b01'), 6.0000,
  'the first receipt on an empty variant sets the average to its cost');
select throws_ok($$select public.set_opening_cost('00000000-0000-4000-8000-000000003b01', 3, false)$$,
  'ST062', null, 'the opening cost cannot change once the variant has movements');

-- AC2 and AC3: a sale keeps the average it was sold at.
insert into r values ('r2', pg_temp.receive('[{"v":"00000000-0000-4000-8000-000000003b01","q":10,"c":8}]'));
select is(pg_temp.avg_of('00000000-0000-4000-8000-000000003b01'), 7.0000, '10 at 6 and 10 at 8 average 7');
insert into r values ('s1', pg_temp.sell('00000000-0000-4000-8000-000000003b01', 2));
select is(pg_temp.line_cost((select id from r where name = 's1')), 7.0000, 'the sale line keeps the average 7');
select is(pg_temp.mv_cost((select id from r where name = 's1')), 7.0000, 'its movement cost row is 7');
select is(pg_temp.avg_of('00000000-0000-4000-8000-000000003b01'), 7.0000, 'selling at the average keeps it');
insert into r values ('r3', pg_temp.receive('[{"v":"00000000-0000-4000-8000-000000003b01","q":2,"c":16}]'));
select is(pg_temp.avg_of('00000000-0000-4000-8000-000000003b01'), 7.9000, '18 at 7 and 2 at 16 average 7.9');
select is(pg_temp.line_cost((select id from r where name = 's1')), 7.0000, 'a later receipt leaves the sale line at 7');
select is(pg_temp.mv_cost((select id from r where name = 's1')), 7.0000, 'and leaves its movement cost row at 7');
select throws_ok(
  $$update public.counter_sale_line_costs set unit_cost = 1 where sale_id = (select id from r where name = 's1')$$,
  'ST062', null, 'a kept line cost cannot be changed');

-- AC7: the owner corrects the cost forward only; a seller cannot.
select throws_ok($$select public.correct_variant_cost('00000000-0000-4000-8000-000000003b01', 9, 'invoice fix',
    '00000000-0000-4000-8000-000000003a02')$$, 'RB001', null, 'a seller cannot correct a cost');
select lives_ok($$select public.correct_variant_cost('00000000-0000-4000-8000-000000003b01', 9, 'invoice fix',
    '00000000-0000-4000-8000-000000003a01')$$, 'the owner corrects the cost to 9');
select is(pg_temp.avg_of('00000000-0000-4000-8000-000000003b01'), 9.0000, 'the average is now 9');
select results_eq($$select old_cost, new_cost, note, actor_id from public.variant_cost_corrections
    where variant_id = '00000000-0000-4000-8000-000000003b01'$$,
  $$values (7.9000::numeric, 9.0000::numeric, 'invoice fix'::text, '00000000-0000-4000-8000-000000003a01'::uuid)$$,
  'the correction keeps the old and new cost, the note and the owner');
select is(pg_temp.line_cost((select id from r where name = 's1')), 7.0000, 'the correction leaves the earlier sale at 7');
insert into r values ('s2', pg_temp.sell('00000000-0000-4000-8000-000000003b01', 1));
select is(pg_temp.line_cost((select id from r where name = 's2')), 9.0000, 'the next sale keeps the corrected cost');

-- A void puts units back at the cost they left at.
select lives_ok($$select public.void_counter_sale((select id from r where name = 's2'), 'test',
    '00000000-0000-4000-8000-000000003a01')$$, 'the owner voids the second sale');
select is((select smc.unit_cost from public.stock_movement_costs smc join public.stock_movements sm on sm.id = smc.movement_id
           where sm.transaction_id = (select id from r where name = 's2') and sm.quantity_delta > 0),
  9.0000, 'the void brings the unit back at 9');

-- An online order line keeps the average too, in its own owner-only table.
insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, subtotal_azn, total_azn)
values ('00000000-0000-4000-8000-000000003c01', '00000000-0000-4000-8000-000000003a01', 'S3', '000', 'x', 20, 20);
insert into public.order_items (order_id, product_id, variant_id, quantity, product_price_snapshot,
  product_title_snapshot, line_total)
values ('00000000-0000-4000-8000-000000003c01', '00000000-0000-4000-8000-000000003b00',
  '00000000-0000-4000-8000-000000003b01', 1, 20, 'S3', 20);
select is((select oic.unit_cost from public.order_item_costs oic join public.order_items oi on oi.id = oic.item_id
           where oi.order_id = '00000000-0000-4000-8000-000000003c01'),
  9.0000, 'an order line keeps the average');
select throws_ok($$update public.order_item_costs set unit_cost = 1 where item_id in
    (select id from public.order_items where order_id = '00000000-0000-4000-8000-000000003c01')$$,
  'ST062', null, 'a kept order line cost cannot be changed');

-- A service (no stock) line keeps the variant's cost.
select lives_ok($$select pg_temp.sell('00000000-0000-4000-8000-000000003b00', 1)$$, 'a service is sold');
select is((select c.unit_cost from public.counter_sale_line_costs c join public.counter_sale_lines csl
             on csl.sale_id = c.sale_id and csl.line_no = c.line_no
           where csl.variant_id = '00000000-0000-4000-8000-000000003b00'),
  0.0000, 'the service line keeps the service cost');

-- AC4 and AC6: one cost row per movement, written once, and no one writes the cost tables directly.
select is((select count(*) from public.stock_movements sm
           left join public.stock_movement_costs smc on smc.movement_id = sm.id
           where sm.variant_id::text like '00000000-0000-4000-8000-000000003b0%' and smc.movement_id is null),
  0::bigint, 'every movement has its cost row');
select throws_ok($$update public.stock_movement_costs set unit_cost = 1
    where variant_id = '00000000-0000-4000-8000-000000003b01'$$, 'ST062', null, 'a cost row cannot be updated');
select throws_ok($$delete from public.stock_movement_costs where variant_id = '00000000-0000-4000-8000-000000003b01'$$,
  'ST062', null, 'a cost row cannot be deleted');
select is((select count(*) from (values ('anon'), ('authenticated'), ('store_api')) r(role),
           (values ('stock_movement_costs'), ('variant_costs'), ('counter_sale_line_costs'), ('order_item_costs')) t(tbl),
           (values ('INSERT'), ('UPDATE'), ('DELETE')) p(priv)
           where has_table_privilege(r.role, 'public.' || t.tbl, p.priv)),
  0::bigint, 'anon, authenticated and store_api cannot write the cost tables');
select throws_ok($$update public.variant_costs set avg_cost = 1 where variant_id = '00000000-0000-4000-8000-000000003b01'$$,
  'ST062', null, 'the average changes only through the cost functions');
select lives_ok($$select * from public.rebuild_on_hand('00000000-0000-4000-8000-000000003b01')$$,
  'rebuild_on_hand still runs');
select is(pg_temp.mv_cost((select id from r where name = 's1')), 7.0000, 'and does not rewrite a past cost row');

-- AC8: cancelling a receipt restores the average; a short cancel lists every short item.
insert into r values ('r4', pg_temp.receive('[{"v":"00000000-0000-4000-8000-000000003b04","q":10,"c":4}]'));
insert into r values ('r5', pg_temp.receive('[{"v":"00000000-0000-4000-8000-000000003b04","q":5,"c":10}]'));
select is(pg_temp.avg_of('00000000-0000-4000-8000-000000003b04'), 6.0000, '10 at 4 and 5 at 10 average 6');
select lives_ok($$select public.reverse_goods_receipt((select id from r where name = 'r5'),
    '00000000-0000-4000-8000-000000003a01', 'wrong invoice')$$, 'the owner cancels the second receipt');
select is(pg_temp.avg_of('00000000-0000-4000-8000-000000003b04'), 4.0000, 'the average is back to 4');
insert into r values ('r6', pg_temp.receive(
  '[{"v":"00000000-0000-4000-8000-000000003b05","q":3,"c":2,"o":1},{"v":"00000000-0000-4000-8000-000000003b06","q":3,"c":2,"o":2}]'));
insert into r values ('s5', pg_temp.sell('00000000-0000-4000-8000-000000003b05', 1));
insert into r values ('s6', pg_temp.sell('00000000-0000-4000-8000-000000003b06', 2));
select throws_like($$select public.reverse_goods_receipt((select id from r where name = 'r6'),
    '00000000-0000-4000-8000-000000003a01', 'wrong invoice')$$,
  '%S3-V5%S3-V6%', 'a short cancel names every short item');
select is((select status from public.goods_receipts where id = (select id from r where name = 'r6')), 'posted',
  'and nothing changes');

-- AC9: extra costs are spread over the lines by value.
insert into r values ('r7', pg_temp.receive(
  '[{"v":"00000000-0000-4000-8000-000000003b07","q":10,"c":3},{"v":"00000000-0000-4000-8000-000000003b08","q":5,"c":14}]', 20));
select results_eq($$select sm.variant_id, smc.unit_cost from public.stock_movement_costs smc
    join public.stock_movements sm on sm.id = smc.movement_id
    join public.goods_receipts g on g.transaction_id = sm.transaction_id
    where g.id = (select id from r where name = 'r7') order by 1$$,
  $$values ('00000000-0000-4000-8000-000000003b07'::uuid, 3.6000::numeric), ('00000000-0000-4000-8000-000000003b08'::uuid, 16.8000::numeric)$$,
  'each line carries its share of the extra costs');

-- Audit findings (fixed before merge).
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
select ('00000000-0000-4000-8000-000000003b0' || c)::uuid, '00000000-0000-4000-8000-000000003b00', 'S3-V' || c, 20, false, true
from unnest(array['a', 'b', 'c', 'd', 'e', 'f']) c;
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-000000003b1a', '00000000-0000-4000-8000-000000003b00', 'S3-V1a', 20, false, true),
  ('00000000-0000-4000-8000-000000003b1b', '00000000-0000-4000-8000-000000003b00', 'S3-V1b', 20, false, true),
  ('00000000-0000-4000-8000-000000003b1c', '00000000-0000-4000-8000-000000003b00', 'S3-V1c', 20, false, true);

-- Rules §3 (Cin7 rule): once goods of the receipt went out, the receipt is not cancelled; the cost is corrected.
select lives_ok($$select public.set_opening_cost('00000000-0000-4000-8000-000000003b0e', 5, false)$$, 'variant e opens at cost 5');
insert into r values ('ra', pg_temp.receive('[{"v":"00000000-0000-4000-8000-000000003b0e","q":10,"c":5}]'));
insert into r values ('rb', pg_temp.receive('[{"v":"00000000-0000-4000-8000-000000003b0e","q":10,"c":15}]'));
insert into r values ('sb', pg_temp.sell('00000000-0000-4000-8000-000000003b0e', 8));
select throws_ok($$select public.reverse_goods_receipt((select id from r where name = 'rb'),
    '00000000-0000-4000-8000-000000003a01', 'wrong invoice')$$, 'ST063', null,
  'a receipt is not cancelled after its item was sold');
select is((select status from public.goods_receipts where id = (select id from r where name = 'rb')), 'posted',
  'the refused receipt stays posted');
select is(pg_temp.avg_of('00000000-0000-4000-8000-000000003b0e'), 10.0000, 'and the average stays 10');

-- When something came in after the cancelled receipt, its units come out of the average at their own cost.
insert into r values ('rc', pg_temp.receive('[{"v":"00000000-0000-4000-8000-000000003b0a","q":10,"c":4}]'));
insert into r values ('rd', pg_temp.receive('[{"v":"00000000-0000-4000-8000-000000003b0a","q":10,"c":8}]'));
insert into r values ('re', pg_temp.receive('[{"v":"00000000-0000-4000-8000-000000003b0a","q":10,"c":6}]'));
select is(pg_temp.avg_of('00000000-0000-4000-8000-000000003b0a'), 6.0000, '10 at 4, 10 at 8 and 10 at 6 average 6');
select lives_ok($$select public.reverse_goods_receipt((select id from r where name = 'rd'),
    '00000000-0000-4000-8000-000000003a01', 'wrong invoice')$$, 'the owner cancels the receipt at 8');
select is(pg_temp.avg_of('00000000-0000-4000-8000-000000003b0a'), 5.0000, 'the 20 left average 5');

-- A cancel before anything went out leaves the average as before the receipt, all its lines of one item together.
insert into r values ('rf0', pg_temp.receive('[{"v":"00000000-0000-4000-8000-000000003b0f","q":5,"c":10}]'));
insert into r values ('rf1', pg_temp.receive(
  '[{"v":"00000000-0000-4000-8000-000000003b0f","q":2,"c":4},{"v":"00000000-0000-4000-8000-000000003b0f","q":2,"c":8}]'));
select is(pg_temp.avg_of('00000000-0000-4000-8000-000000003b0f'), 8.2222, '5 at 10, 2 at 4 and 2 at 8 average 8.2222');
select lives_ok($$select public.reverse_goods_receipt((select id from r where name = 'rf1'),
    '00000000-0000-4000-8000-000000003a01', 'wrong invoice')$$, 'the owner cancels a receipt with two lines of one item');
select is(pg_temp.avg_of('00000000-0000-4000-8000-000000003b0f'), 10.0000, 'the average goes back to 10');

insert into r values ('rg1', pg_temp.receive('[{"v":"00000000-0000-4000-8000-000000003b1a","q":10,"c":1}]'));
insert into r values ('rg2', pg_temp.receive('[{"v":"00000000-0000-4000-8000-000000003b1a","q":10,"c":10}]'));
insert into r values ('sg', pg_temp.sell('00000000-0000-4000-8000-000000003b1a', 9));
select throws_ok($$select public.reverse_goods_receipt((select id from r where name = 'rg1'),
    '00000000-0000-4000-8000-000000003a01', 'wrong invoice')$$, 'ST063', null,
  'the receipt at 1 is not cancelled after 9 sold, though all 10 could still be on hand');
select is(pg_temp.avg_of('00000000-0000-4000-8000-000000003b1a'), 5.5000,
  'the 11 left keep 5.50, never a cost above any price paid');

-- A later receipt cancelled first does not block the earlier one: its own goods went back.
insert into r values ('rh1', pg_temp.receive('[{"v":"00000000-0000-4000-8000-000000003b1b","q":10,"c":4}]'));
insert into r values ('rh2', pg_temp.receive('[{"v":"00000000-0000-4000-8000-000000003b1b","q":10,"c":8}]'));
select lives_ok($$select public.reverse_goods_receipt((select id from r where name = 'rh2'),
    '00000000-0000-4000-8000-000000003a01', 'wrong invoice')$$, 'the later receipt is cancelled');
select lives_ok($$select public.reverse_goods_receipt((select id from r where name = 'rh1'),
    '00000000-0000-4000-8000-000000003a01', 'wrong invoice')$$, 'then the earlier one too');
select is((select running_quantity from public.stock_movement_costs
    where variant_id = '00000000-0000-4000-8000-000000003b1b' order by seq desc limit 1), 0.000, 'nothing is left');

-- An earlier receipt cancelled after a later one does not block it, and nor does a voided sale.
insert into r values ('ri1', pg_temp.receive('[{"v":"00000000-0000-4000-8000-000000003b1c","q":5,"c":10}]'));
insert into r values ('ri2', pg_temp.receive('[{"v":"00000000-0000-4000-8000-000000003b1c","q":5,"c":20}]'));
select lives_ok($$select public.reverse_goods_receipt((select id from r where name = 'ri1'),
    '00000000-0000-4000-8000-000000003a01', 'wrong invoice')$$, 'the earlier receipt is cancelled first');
insert into r values ('si', pg_temp.sell('00000000-0000-4000-8000-000000003b1c', 1));
select lives_ok($$select public.void_counter_sale((select id from r where name = 'si'), 'mistake',
    '00000000-0000-4000-8000-000000003a01')$$, 'a sale of 1 is voided');
select lives_ok($$select public.reverse_goods_receipt((select id from r where name = 'ri2'),
    '00000000-0000-4000-8000-000000003a01', 'wrong invoice')$$,
  'the later receipt is still cancelled: nothing of it was sold for good');


-- A posted receipt's extra costs cannot change, so its cancel takes out what came in.
select throws_ok($$update public.goods_receipt_costs set additional_costs = 40
    where receipt_id = (select id from r where name = 'r7')$$, '55000', null,
  'extra costs of a posted receipt cannot be changed');

-- A sale parked because stock was short takes its cost when the owner approves it (#316).
insert into r values ('rf', pg_temp.receive('[{"v":"00000000-0000-4000-8000-000000003b0b","q":2,"c":5}]'));
insert into r values ('sf', pg_temp.sell('00000000-0000-4000-8000-000000003b0b', 3));
select is((select status from public.counter_sales where id = (select id from r where name = 'sf')), 'needs_owner',
  'a sale of more than is on hand waits for the owner');
insert into r values ('rg', pg_temp.receive('[{"v":"00000000-0000-4000-8000-000000003b0b","q":10,"c":20}]'));
select is(pg_temp.line_cost((select id from r where name = 'sf')), 5.0000, 'its line keeps 5 from when it was rung up');
select lives_ok($$select public.post_pending_counter_sale((select id from r where name = 'sf'),
    '00000000-0000-4000-8000-000000003a01')$$, 'the owner posts it after a receipt at 20');
select is(pg_temp.line_cost((select id from r where name = 'sf')), 17.5000,
  'at approval its line takes the average then: 2 at 5 and 10 at 20 make 17.50');
select is(pg_temp.mv_cost((select id from r where name = 'sf')), 17.5000, 'its movement goes out at 17.50 too');
select is(pg_temp.avg_of('00000000-0000-4000-8000-000000003b0b'), 17.5000, 'the 9 left keep 17.50, so value adds up');
select throws_ok($$select set_config('inventory.reprice_parked_sale', (select id from r where name = 'sf')::text, true);
    update public.counter_sale_line_costs set unit_cost = 1 where sale_id = (select id from r where name = 'sf')$$,
  'ST062', null, 'once posted, its kept cost cannot change, even with the approval setting');

-- A receipt's cost rows add up to the cent.
insert into r values ('rh', pg_temp.receive(
  '[{"v":"00000000-0000-4000-8000-000000003b0c","q":1,"c":1,"o":1},{"v":"00000000-0000-4000-8000-000000003b0c","q":1,"c":1,"o":2},{"v":"00000000-0000-4000-8000-000000003b0c","q":1,"c":1,"o":3}]', 0.10));
select is((select sum(smc.total_cost) from public.stock_movement_costs smc
           join public.stock_movements sm on sm.id = smc.movement_id
           join public.goods_receipts g on g.transaction_id = sm.transaction_id
           where g.id = (select id from r where name = 'rh')), 3.10::numeric,
  'three lines of 1 with 0.10 extra add up to 3.10');

-- A correction to 0 needs the free tick; the opening cost is set only once.
select lives_ok($$select public.set_opening_cost('00000000-0000-4000-8000-000000003b0d', 5, false)$$, 'variant d opens at cost 5');
select throws_ok($$select public.set_opening_cost('00000000-0000-4000-8000-000000003b0d', 6, false)$$, 'ST062', null,
  'the opening cost cannot be set a second time');
select throws_ok($$select public.correct_variant_cost('00000000-0000-4000-8000-000000003b0d', 0, 'free sample',
    '00000000-0000-4000-8000-000000003a01')$$, 'ST061', null, 'a correction to 0 without the free tick is refused');
select lives_ok($$select public.correct_variant_cost('00000000-0000-4000-8000-000000003b0d', 0, 'free sample',
    '00000000-0000-4000-8000-000000003a01', true)$$, 'a correction to 0 with the free tick is saved');
select is((select cost_is_free from public.variant_costs where variant_id = '00000000-0000-4000-8000-000000003b0d'), true, 'and keeps the tick');

-- AC10: units sold below zero keep the old average; the average restarts at the receipt cost.
update public.site_settings set allow_negative_stock = true where store_id = '00000000-0000-4000-8000-000000000001';
insert into r values ('r8', pg_temp.receive('[{"v":"00000000-0000-4000-8000-000000003b09","q":3,"c":5}]'));
insert into r values ('s8', pg_temp.sell('00000000-0000-4000-8000-000000003b09', 3));
insert into r values ('s9', pg_temp.sell('00000000-0000-4000-8000-000000003b09', 2));
select is(pg_temp.line_cost((select id from r where name = 's9')), 5.0000, 'a sale below zero keeps the average 5');
insert into r values ('r9', pg_temp.receive('[{"v":"00000000-0000-4000-8000-000000003b09","q":10,"c":8}]'));
select results_eq($$select avg_cost, basis_qty, running_qty from public.variant_costs
    where variant_id = '00000000-0000-4000-8000-000000003b09'$$,
  $$values (8.0000::numeric, 8.000::numeric, 8.000::numeric)$$,
  'the receipt restarts the average at 8 for the 8 on hand');
select is(pg_temp.line_cost((select id from r where name = 's9')), 5.0000, 'the sale below zero still keeps 5');

-- verify_stock_integrity runs as store_api and reads one store: check under the default store's claims (S4 AC 25).
create function pg_temp.integrity_rows(p_prefix text) returns integer language plpgsql as $$
declare v_old text := current_setting('request.jwt.claims', true); v_n integer;
begin
  perform set_config('request.jwt.claims', '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}', true);
  select count(*)::int into v_n from public.verify_stock_integrity() i where i.variant_id::text like p_prefix || '%';
  perform set_config('request.jwt.claims', coalesce(v_old, ''), true);
  return v_n;
end $$;
select is(pg_temp.integrity_rows('00000000-0000-4000-8000-000000003b0'), 0,
  'the integrity check finds nothing wrong');

-- AC11 / §1: a seller's own token reads no kept sale cost; the owner's does.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000003a02","role":"authenticated"}';
select is((select count(*) from public.counter_sale_line_costs) + (select count(*) from public.order_item_costs),
  0::bigint, 'a seller reads no kept sale cost');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000003a01","role":"authenticated"}';
select cmp_ok((select count(*) from public.counter_sale_line_costs), '>', 0::bigint, 'the owner reads the kept sale costs');
reset role;
reset request.jwt.claims;

-- Invariants over every item in this file.
select is_empty($$select smc.movement_id from public.stock_movement_costs smc
    where smc.variant_id::text like '00000000-0000-4000-8000-000000003b%'
      and (smc.running_avg_cost < 0 or (smc.running_quantity > 0 and smc.running_avg_cost * smc.running_quantity < 0))$$,
  'no average and no value of goods on hand is ever negative');
select is_empty($$select vc.variant_id from public.variant_costs vc
    join (select variant_id, min(unit_cost) as lo, max(unit_cost) as hi from public.stock_movement_costs
          where quantity_delta > 0 group by variant_id) p on p.variant_id = vc.variant_id
    where vc.variant_id::text like '00000000-0000-4000-8000-000000003b%' and vc.running_qty > 0
      and not exists (select 1 from public.variant_cost_corrections c where c.variant_id = vc.variant_id)
      and (vc.avg_cost < least(p.lo, coalesce(vc.opening_cost, p.lo)) or vc.avg_cost > greatest(p.hi, coalesce(vc.opening_cost, p.hi)))$$,
  'the average of goods on hand lies between the prices paid');

select * from finish();
rollback;

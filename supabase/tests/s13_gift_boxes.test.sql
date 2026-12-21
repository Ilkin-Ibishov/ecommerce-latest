-- Slice S13 (docs/archive/tasks/s13-gift-boxes.md): gift boxes made of parts, prepared in batches, broken back, sold with
-- their parts kept on the sale line. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(96);

-- People: an owner and a seller in the default store.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000130a1', 's13-owner@example.invalid'),
  ('00000000-0000-4000-8000-0000000130a2', 's13-seller@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000130a1';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-0000000130a2';
set local session_replication_role = origin;

-- Parts: teddy (v1, list 30), perfume (v2, 25), candle (v3, 15) tracked; card and wrapping (v0, 5, cost 1) and
-- ribbon (v8, cost 2) are services; v9 is a service with no cost. Stock: 30 of each tracked part.
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000130b0', 'pgtap-s13-parts', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock) values
  ('00000000-0000-4000-8000-0000000130c1', '00000000-0000-4000-8000-0000000130b0', 'S13-TEDDY', 30, true, true),
  ('00000000-0000-4000-8000-0000000130c2', '00000000-0000-4000-8000-0000000130b0', 'S13-PERFUME', 25, false, true),
  ('00000000-0000-4000-8000-0000000130c3', '00000000-0000-4000-8000-0000000130b0', 'S13-CANDLE', 15, false, true),
  ('00000000-0000-4000-8000-0000000130c0', '00000000-0000-4000-8000-0000000130b0', 'S13-CARD', 5, false, false),
  ('00000000-0000-4000-8000-0000000130c8', '00000000-0000-4000-8000-0000000130b0', 'S13-RIBBON', 2, false, false),
  ('00000000-0000-4000-8000-0000000130c9', '00000000-0000-4000-8000-0000000130b0', 'S13-NOCOST', 1, false, false);
select public.set_opening_cost('00000000-0000-4000-8000-0000000130c0', 1, false);
select public.set_opening_cost('00000000-0000-4000-8000-0000000130c8', 2, false);

create function pg_temp.receive(p_variant uuid, p_qty numeric, p_cost numeric) returns void language plpgsql as $$
declare v_id uuid := gen_random_uuid(); v_line uuid;
begin
  insert into public.goods_receipts (id, receipt_number, status, created_by)
  values (v_id, 'GR-S13-' || left(v_id::text, 8), 'draft', '00000000-0000-4000-8000-0000000130a1');
  insert into public.goods_receipt_lines (receipt_id, variant_id, quantity, sort_order)
  values (v_id, p_variant, p_qty, 0) returning id into v_line;
  insert into public.goods_receipt_line_costs (line_id, unit_cost) values (v_line, p_cost);
  perform public.post_goods_receipt(v_id, '00000000-0000-4000-8000-0000000130a1');
end $$;
select pg_temp.receive('00000000-0000-4000-8000-0000000130c1', 30, 18);
select pg_temp.receive('00000000-0000-4000-8000-0000000130c2', 30, 12);
select pg_temp.receive('00000000-0000-4000-8000-0000000130c3', 30, 8);

-- A box payload: the four parts, one of each.
create function pg_temp.parts(p_extra jsonb default '[]') returns jsonb language sql as $$
  select '[{"variant_id":"00000000-0000-4000-8000-0000000130c1","quantity":1},
           {"variant_id":"00000000-0000-4000-8000-0000000130c2","quantity":1},
           {"variant_id":"00000000-0000-4000-8000-0000000130c3","quantity":1},
           {"variant_id":"00000000-0000-4000-8000-0000000130c0","quantity":1,"returnable":false}]'::jsonb || p_extra $$;
create function pg_temp.box_payload(p_parts jsonb, p_price numeric default 65) returns jsonb language sql as $$
  select jsonb_build_object('name', 'Yeni il qutusu', 'price', p_price, 'parts', p_parts) $$;
create function pg_temp.err_detail(p_sql text) returns jsonb language plpgsql as $$
declare v_detail text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v_detail = pg_exception_detail;
  return v_detail::jsonb;
end $$;
-- A till sale of one box line by p_user at p_price (cart total = line total unless p_net is given).
create function pg_temp.sell(p_variant uuid, p_qty int, p_price numeric, p_user uuid, p_net numeric default null)
returns uuid language plpgsql as $$
declare v_id uuid := gen_random_uuid(); v_net numeric := coalesce(p_net, p_qty * p_price);
begin
  perform public.post_counter_sale(jsonb_build_object(
    'id', v_id, 'sold_at', now(), 'payment_method', 'cash', 'note', null,
    'displayed_total', v_net, 'bundle_discount', 0, 'owner_discount', 0, 'total_amount', v_net,
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', p_variant, 'quantity', p_qty,
      'charged_unit_price', p_price, 'bundle_id', null, 'net_line_total', v_net))),
    'h-' || v_id, p_user);
  return v_id;
end $$;
create temp table k(name text primary key, id uuid) on commit drop;
grant all on k to public;

-- Schema.
select has_column('public', 'products', 'kind', 'products have a kind (single or bundle)');
select has_table('public', 'bundle_parts', 'a box keeps its parts list');
select has_table('public', 'assembly_batches', 'boxes are prepared in batches');
select has_table('public', 'sale_line_parts', 'a box sale line keeps its parts');
select hasnt_column('public', 'counter_sale_lines', 'cost_weight', 'the seller-readable line table holds no cost');

-- AC1: creating a box.
select throws_ok($$select public.save_gift_box(null, '00000000-0000-4000-8000-0000000130a2', pg_temp.box_payload(pg_temp.parts()))$$,
  'RB001', null, 'a seller cannot create a box');
select throws_ok($$select public.save_gift_box(null, '00000000-0000-4000-8000-0000000130a1',
    pg_temp.box_payload('[{"variant_id":"00000000-0000-4000-8000-0000000130c1","quantity":1}]'))$$,
  'ST130', null, 'one part is not a box');
select throws_ok($$select public.save_gift_box(null, '00000000-0000-4000-8000-0000000130a1',
    pg_temp.box_payload(pg_temp.parts('[{"variant_id":"00000000-0000-4000-8000-0000000130c1","quantity":2}]')))$$,
  'ST130', null, 'a part listed twice is refused');
select throws_ok($$select public.save_gift_box(null, '00000000-0000-4000-8000-0000000130a1',
    pg_temp.box_payload('[{"variant_id":"00000000-0000-4000-8000-0000000130c1","quantity":100},
                          {"variant_id":"00000000-0000-4000-8000-0000000130c2","quantity":1}]'))$$,
  'ST130', null, 'a part quantity above 99 is refused');
select throws_ok($$select public.save_gift_box(null, '00000000-0000-4000-8000-0000000130a1',
    pg_temp.box_payload('[{"variant_id":"00000000-0000-4000-8000-0000000130c1","quantity":0},
                          {"variant_id":"00000000-0000-4000-8000-0000000130c2","quantity":1}]'))$$,
  'ST130', null, 'a part quantity of 0 is refused');
select throws_ok($$select public.save_gift_box(null, '00000000-0000-4000-8000-0000000130a1',
    pg_temp.box_payload('[{"variant_id":"00000000-0000-4000-8000-0000000130c0","quantity":1},
                          {"variant_id":"00000000-0000-4000-8000-0000000130c8","quantity":1}]'))$$,
  'ST130', null, 'a box of services only is refused');
select throws_ok($$select public.save_gift_box(null, '00000000-0000-4000-8000-0000000130a1',
    pg_temp.box_payload(pg_temp.parts('[{"variant_id":"00000000-0000-4000-8000-0000000130c9","quantity":1}]')))$$,
  'ST130', null, 'a service part with no cost is refused');
select throws_ok($$select public.save_gift_box(null, '00000000-0000-4000-8000-0000000130a1', pg_temp.box_payload(pg_temp.parts(), 0))$$,
  'ST130', null, 'a box at price 0 is refused');
select throws_ok($$select public.save_gift_box(null, '00000000-0000-4000-8000-0000000130a1',
    pg_temp.box_payload(pg_temp.parts((select jsonb_agg(jsonb_build_object('variant_id', gen_random_uuid(), 'quantity', 1))
                                       from generate_series(1, 17)))))$$,
  'ST130', null, 'more than 20 parts are refused');
insert into k values ('box', public.save_gift_box(null, '00000000-0000-4000-8000-0000000130a1', pg_temp.box_payload(pg_temp.parts())));
insert into k select 'boxv', pv.id from public.product_variants pv where pv.product_id = (select id from k where name = 'box');
select is((select kind from public.products where id = (select id from k where name = 'box')), 'bundle', 'the box is a product of kind bundle');
select is((select count(*)::int from public.product_variants where product_id = (select id from k where name = 'box')), 1, 'with one variant');
select is((select on_hand from public.product_variants where id = (select id from k where name = 'boxv')), 0.000, 'on hand 0');
select is((select count(*)::int from public.bundle_parts where box_product_id = (select id from k where name = 'box')), 4, 'and four parts');
select is((select count(*)::int from public.product_translations where product_id = (select id from k where name = 'box')), 3, 'named in az, en and ru');
select is(public.save_gift_box((select id from k where name = 'box'), '00000000-0000-4000-8000-0000000130a1',
             pg_temp.box_payload(pg_temp.parts()) || '{"barcode":"S13BOX0001"}'), (select id from k where name = 'box'),
  'the owner edits the box while it has no stock');
select ok(exists (select 1 from public.variant_barcodes vb where vb.barcode = 'S13BOX0001'
                  and vb.variant_id = (select id from k where name = 'boxv') and vb.is_primary),
  'the box barcode is in the till barcode list');
select throws_ok($$select public.save_gift_box(null, '00000000-0000-4000-8000-0000000130a1',
    pg_temp.box_payload(jsonb_build_array(jsonb_build_object('variant_id', (select id from k where name = 'boxv'), 'quantity', 1),
                                          jsonb_build_object('variant_id', '00000000-0000-4000-8000-0000000130c1', 'quantity', 1))))$$,
  'ST130', null, 'a box cannot be a part of a box');

-- AC2: one variant; a part cannot be deleted.
select throws_ok($$insert into public.product_variants (product_id, sku, price) values ((select id from k where name = 'box'), 'S13-2ND', 1)$$,
  'ST130', null, 'a second variant is never added to a box');
select throws_ok($$delete from public.product_variants where id = '00000000-0000-4000-8000-0000000130c3'$$,
  '23503', null, 'a variant used in a parts list cannot be deleted');
select throws_ok($$update public.products set kind = 'single' where id = (select id from k where name = 'box')$$,
  'ST130', null, 'a box stays a box');

-- AC3: planning reserves all parts or none.
select throws_ok($$select public.plan_assembly_batch((select id from k where name = 'box'), 5, null, null, null, '00000000-0000-4000-8000-0000000130a2')$$,
  'RB001', null, 'a seller cannot plan a batch');
select throws_ok($$select public.plan_assembly_batch((select id from k where name = 'box'), 31, null, null, null, '00000000-0000-4000-8000-0000000130a1')$$,
  'ST132', null, '31 boxes need more teddies than the 30 in stock');
select is(pg_temp.err_detail($$select public.plan_assembly_batch((select id from k where name = 'box'), 31, null, null, null, '00000000-0000-4000-8000-0000000130a1')$$)->'max_boxes',
  '30'::jsonb, 'the refusal says 30 boxes are possible');
select is(jsonb_array_length(pg_temp.err_detail($$select public.plan_assembly_batch((select id from k where name = 'box'), 31, null, null, null, '00000000-0000-4000-8000-0000000130a1')$$)->'short'),
  3, 'and lists the three short parts');
select is((select count(*)::int from public.reservations where hold_type = 'assembly'), 0, 'nothing is held after a refusal');
insert into k select 'b1', (public.plan_assembly_batch((select id from k where name = 'box'), 10, null,
  '00000000-0000-4000-8000-0000000130a2', 'For Novruz', '00000000-0000-4000-8000-0000000130a1')->>'id')::uuid;
select is((select batch_number || ' ' || status from public.assembly_batches where id = (select id from k where name = 'b1')), 'QB-1 open', 'batch QB-1 is open');
select is((select array_agg(quantity::int order by variant_id) from public.reservations where assembly_batch_id = (select id from k where name = 'b1')),
  array[10, 10, 10], 'ten of each stocked part are held; the service is not');

-- AC4: held parts lower "available" everywhere and stay out of the holds list.
select is(public.gift_box_max_boxes((select id from k where name = 'box')), 20, '20 more boxes are possible');
select is((select on_hand from public.product_variants where id = '00000000-0000-4000-8000-0000000130c1'), 30.000, 'held parts stay on hand');
select is((select count(*)::int from public.reservations_view where hold_type = 'assembly'), 0, 'the holds list does not show batch holds');
select throws_ok($$select public.create_reservation('00000000-0000-4000-8000-0000000130c1', 21, 'A', '1', 30, 0, 'deposit', null, null, '00000000-0000-4000-8000-0000000130a1')$$,
  'ST014', null, 'a customer hold sees only the 20 teddies not held');
select throws_ok($$update public.reservations set status = 'released' where assembly_batch_id = (select id from k where name = 'b1')$$,
  'ST138', null, 'a batch hold changes only through its batch');
select throws_ok($$select public.save_gift_box((select id from k where name = 'box'), '00000000-0000-4000-8000-0000000130a1',
    pg_temp.box_payload('[{"variant_id":"00000000-0000-4000-8000-0000000130c1","quantity":2},
                          {"variant_id":"00000000-0000-4000-8000-0000000130c2","quantity":1}]'))$$,
  'ST131', null, 'the parts list is locked while a batch is open');
select lives_ok($$select public.save_gift_box((select id from k where name = 'box'), '00000000-0000-4000-8000-0000000130a1', pg_temp.box_payload(pg_temp.parts(), 65))$$,
  'an edit that keeps the parts list is saved');

-- AC5: confirming boxes.
select throws_ok($$select public.confirm_assembly((select id from k where name = 'b1'), 11, 'k0', '00000000-0000-4000-8000-0000000130a2')$$,
  'ST133', null, 'more boxes than planned are refused');
select is((public.confirm_assembly((select id from k where name = 'b1'), 10, 'k1', '00000000-0000-4000-8000-0000000130a2')->>'unit_cost')::numeric,
  39.0000, 'a seller confirms 10 boxes at 18 + 12 + 8 + 1 = 39');
select is((select on_hand from public.product_variants where id = (select id from k where name = 'boxv')), 10.000, '10 boxes are in stock');
select is((select on_hand from public.product_variants where id = '00000000-0000-4000-8000-0000000130c1'), 20.000, '10 teddies went out');
select is((select avg_cost from public.variant_costs where variant_id = (select id from k where name = 'boxv')), 39.0000, 'the box average is 39');
select is((select count(*)::int from public.stock_movements sm where sm.reason = 'assembly_consume'
           and sm.transaction_id = (select id from k where name = 'b1')), 3, 'three parts out as assembly_consume');
select is((select count(*)::int from public.reservations where assembly_batch_id = (select id from k where name = 'b1') and status = 'active'), 0, 'the holds are used up');
select is((select status || ' ' || confirmed || ' ' || lost from public.assembly_batches where id = (select id from k where name = 'b1')), 'closed 10 0',
  'a batch with nothing left to make closes');
select lives_ok($$select public.confirm_assembly((select id from k where name = 'b1'), 10, 'k1', '00000000-0000-4000-8000-0000000130a2')$$,
  'the same idempotency key again is accepted');
select is((select on_hand from public.product_variants where id = (select id from k where name = 'boxv')), 10.000, 'and counts once');
select throws_ok($$select public.confirm_assembly((select id from k where name = 'b1'), 5, 'k1', '00000000-0000-4000-8000-0000000130a2')$$,
  'ST133', null, 'the same key with another box count is refused');
select throws_ok($$select public.confirm_assembly((select id from k where name = 'b1'), 1, 'k2', '00000000-0000-4000-8000-0000000130a1')$$,
  'ST134', null, 'a closed batch takes no more boxes');

-- AC6: the teddy's average rises by 1.00; 7 more boxes come in at 40.
select pg_temp.receive('00000000-0000-4000-8000-0000000130c1', 20, 20);
select is((select avg_cost from public.variant_costs where variant_id = '00000000-0000-4000-8000-0000000130c1'), 19.0000, 'the teddy now averages 19');
insert into k select 'b2', (public.plan_assembly_batch((select id from k where name = 'box'), 7, null, null, null, '00000000-0000-4000-8000-0000000130a1')->>'id')::uuid;
select is((public.confirm_assembly((select id from k where name = 'b2'), 7, 'k1', '00000000-0000-4000-8000-0000000130a1')->>'unit_cost')::numeric,
  40.0000, '7 boxes come in at 40');
select is((select avg_cost from public.variant_costs where variant_id = (select id from k where name = 'boxv')), 39.4118, '(390 + 280) / 17 = 39.4118');

-- AC9: breaking a box.
select throws_ok($$select public.break_gift_boxes((select id from k where name = 'box'), 1, null, '00000000-0000-4000-8000-0000000130a2')$$,
  'RB001', null, 'a seller cannot break boxes');
select throws_ok($$select public.break_gift_boxes((select id from k where name = 'box'), 18, null, '00000000-0000-4000-8000-0000000130a1')$$,
  'ST135', null, 'only the 17 boxes in stock can be broken');
select is(public.break_gift_boxes((select id from k where name = 'box'), 1, 'torn ribbon', '00000000-0000-4000-8000-0000000130a1')
          - 'id' - 'boxes',
  '{"box_cost_out": 39.41, "parts_value_in": 39.00, "loss": 0.41}'::jsonb, 'one box out at 39.41, parts back at 39.00, loss 0.41');
select is((select on_hand from public.product_variants where id = (select id from k where name = 'boxv')), 16.000, '16 boxes left');
select is((select loss from public.assembly_breaks where box_product_id = (select id from k where name = 'box')), 0.41, 'the loss is kept on the break row');

-- AC7: a part damaged while preparing.
insert into k select 'b3', (public.plan_assembly_batch((select id from k where name = 'box'), 5, null, null, null, '00000000-0000-4000-8000-0000000130a1')->>'id')::uuid;
select is((public.damage_assembly_part((select id from k where name = 'b3'), '00000000-0000-4000-8000-0000000130c2', 2, 'dropped', '00000000-0000-4000-8000-0000000130a2')->>'possible')::int,
  3, 'two perfumes broken: 3 boxes are still possible');
select is((select lost from public.assembly_batches where id = (select id from k where name = 'b3')), 2, 'two boxes are lost');
select is((select quantity from public.reservations where assembly_batch_id = (select id from k where name = 'b3')
           and variant_id = '00000000-0000-4000-8000-0000000130c1' and status = 'active'), 3.000, 'the teddy hold shrinks to the 3 boxes left');
select is((select note from public.stock_movements where reason = 'damage_write_off' and transaction_id = (select id from k where name = 'b3')),
  'damaged: QB-3 dropped', 'written off as damaged, for the loss report');
select throws_ok($$select public.damage_assembly_part((select id from k where name = 'b3'), '00000000-0000-4000-8000-0000000130c2', 4, null, '00000000-0000-4000-8000-0000000130a1')$$,
  'ST133', null, 'more than held is refused');
select throws_ok($$select public.confirm_assembly((select id from k where name = 'b3'), 4, 'k1', '00000000-0000-4000-8000-0000000130a1')$$,
  'ST133', null, 'confirmed + lost cannot pass planned');
select lives_ok($$select public.confirm_assembly((select id from k where name = 'b3'), 3, 'k1', '00000000-0000-4000-8000-0000000130a1')$$,
  'the 3 possible boxes are confirmed');
select is((select status || ' ' || confirmed || ' ' || lost from public.assembly_batches where id = (select id from k where name = 'b3')), 'closed 3 2',
  'the batch closes with 3 made and 2 lost');
select is((select count(*)::int from public.reservations where hold_type = 'assembly' and status = 'active'), 0, 'the spare teddies and candles are released');

-- AC8: close and cancel.
insert into k select 'b4', (public.plan_assembly_batch((select id from k where name = 'box'), 2, null, null, null, '00000000-0000-4000-8000-0000000130a1')->>'id')::uuid;
select throws_ok($$select public.end_assembly_batch((select id from k where name = 'b4'), true, '00000000-0000-4000-8000-0000000130a2')$$,
  'RB001', null, 'a seller cannot cancel a batch');
select is(public.end_assembly_batch((select id from k where name = 'b4'), true, '00000000-0000-4000-8000-0000000130a1')->>'status', 'cancelled', 'the owner cancels an empty batch');
select is((select count(*)::int from public.reservations where assembly_batch_id = (select id from k where name = 'b4') and status = 'released'), 3, 'its holds are released');
insert into k select 'b5', (public.plan_assembly_batch((select id from k where name = 'box'), 3, null, null, null, '00000000-0000-4000-8000-0000000130a1')->>'id')::uuid;
select lives_ok($$select public.confirm_assembly((select id from k where name = 'b5'), 1, 'k1', '00000000-0000-4000-8000-0000000130a1')$$, 'one box of QB-5 is made');
select throws_ok($$select public.end_assembly_batch((select id from k where name = 'b5'), true, '00000000-0000-4000-8000-0000000130a1')$$,
  'ST134', null, 'a batch with boxes cannot be cancelled');
select is(public.end_assembly_batch((select id from k where name = 'b5'), false, '00000000-0000-4000-8000-0000000130a1')->>'status', 'closed', 'but it can be closed');
select is((select count(*)::int from public.reservations where hold_type = 'assembly' and status = 'active'), 0, 'closing releases the rest');
select throws_ok($$select public.end_assembly_batch((select id from k where name = 'b5'), false, '00000000-0000-4000-8000-0000000130a1')$$,
  'ST134', null, 'a closed batch cannot be closed again');
select throws_ok($$select public.save_gift_box((select id from k where name = 'box'), '00000000-0000-4000-8000-0000000130a1',
    pg_temp.box_payload('[{"variant_id":"00000000-0000-4000-8000-0000000130c1","quantity":2},
                          {"variant_id":"00000000-0000-4000-8000-0000000130c2","quantity":1}]'))$$,
  'ST131', null, 'the parts list is locked while the box has stock');

-- AC11: the price split.
select is(public.split_box_price(65, array[30, 25, 15, 5], array[1, 1, 1, 1]), array[26.00, 21.67, 13.00, 4.33]::numeric[],
  '65 over 30/25/15/5 is 26.00, 21.67, 13.00, 4.33');
select is(public.split_box_price(10, array[0, 0, 0], array[1, 1, 2]), array[2.50, 2.50, 5.00]::numeric[], 'list prices all 0: split by quantity');
select is(public.split_box_price(1, array[1, 1, 1], array[1, 1, 1]), array[0.34, 0.33, 0.33]::numeric[], 'a tie gives the spare qəpik to the earlier part');

-- AC10-12: selling a box at the till.
insert into k values ('s1', pg_temp.sell((select id from k where name = 'boxv'), 1, 65, '00000000-0000-4000-8000-0000000130a2'));
select is((select status from public.counter_sales where id = (select id from k where name = 's1')), 'posted', 'a seller sells a box at its price');
select is((select array_agg(price_share order by part_no) from public.sale_line_parts where sale_id = (select id from k where name = 's1')),
  array[26.00, 21.67, 13.00, 4.33]::numeric[], 'the line keeps the one-box price split over its parts');
select is((select array_agg(cost_weight order by part_no) from public.sale_line_parts where sale_id = (select id from k where name = 's1')),
  array[19.0000, 12.0000, 8.0000, 1.0000]::numeric[], 'and each part''s cost at the sale');
select is((select array_agg(returnable order by part_no) from public.sale_line_parts where sale_id = (select id from k where name = 's1')),
  array[true, true, true, false], 'and which parts can be returned');
select ok((select unit_cost from public.counter_sale_line_costs where sale_id = (select id from k where name = 's1')) > 39,
  'the box line freezes the box average');
select throws_ok($$select pg_temp.sell((select id from k where name = 'boxv'), 1, 60, '00000000-0000-4000-8000-0000000130a2')$$,
  'ST137', null, 'a seller cannot cut a box price');
select throws_ok($$select pg_temp.sell((select id from k where name = 'boxv'), 2, 65, '00000000-0000-4000-8000-0000000130a2', 120)$$,
  'ST137', null, 'nor give a cart discount on a box');
select lives_ok($$select pg_temp.sell((select id from k where name = 'boxv'), 1, 60, '00000000-0000-4000-8000-0000000130a1')$$,
  'the owner may cut a box price');
select throws_ok($$select pg_temp.sell((select id from k where name = 'boxv'), 100, 65, '00000000-0000-4000-8000-0000000130a1')$$,
  'ST136', null, 'more boxes than prepared are refused at the till');
update public.site_settings set allow_negative_stock = true;
select throws_ok($$select pg_temp.sell((select id from k where name = 'boxv'), 100, 65, '00000000-0000-4000-8000-0000000130a1')$$,
  'ST136', null, 'even when the store allows negative stock');
select throws_ok($$insert into public.stock_movements (variant_id, quantity_delta, reason, actor_id)
    values ((select id from k where name = 'boxv'), -1000, 'manual_adjustment', '00000000-0000-4000-8000-0000000130a1')$$,
  'ST001', null, 'no movement takes a box below 0');

-- An online order line keeps its parts too.
insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, subtotal_azn, total_azn)
values ('00000000-0000-4000-8000-0000000130d1', '00000000-0000-4000-8000-0000000130a1', 'S13', '000', 'x', 65, 65);
insert into public.order_items (order_id, product_id, variant_id, quantity, product_price_snapshot, product_title_snapshot, line_total)
values ('00000000-0000-4000-8000-0000000130d1', (select id from k where name = 'box'), (select id from k where name = 'boxv'), 1, 65, 'Yeni il qutusu', 65);
select is((select array_agg(slp.price_share order by slp.part_no) from public.sale_line_parts slp
           join public.order_items oi on oi.id = slp.order_item_id where oi.order_id = '00000000-0000-4000-8000-0000000130d1'),
  array[26.00, 21.67, 13.00, 4.33]::numeric[], 'an online order line keeps the same split');

-- Audit: a seller's hold on a box is agreed at least at the box price; parts gone from the shelf make no boxes.
select throws_ok($$select public.create_reservation((select id from k where name = 'boxv'), 1, 'A', '1', 10, 0, 'deposit', null, null, '00000000-0000-4000-8000-0000000130a2')$$,
  'ST137', null, 'a seller cannot hold a box below its price');
select lives_ok($$select public.create_reservation((select id from k where name = 'boxv'), 1, 'A', '1', 10, 0, 'deposit', null, null, '00000000-0000-4000-8000-0000000130a1')$$,
  'the owner may agree a lower box price');
insert into k select 'b6', (public.plan_assembly_batch((select id from k where name = 'box'), 1, null, null, null, '00000000-0000-4000-8000-0000000130a1')->>'id')::uuid;
insert into public.stock_movements (variant_id, quantity_delta, reason, actor_id)
select '00000000-0000-4000-8000-0000000130c1', -on_hand, 'manual_adjustment', '00000000-0000-4000-8000-0000000130a1'
from public.product_variants where id = '00000000-0000-4000-8000-0000000130c1';
select throws_ok($$select public.confirm_assembly((select id from k where name = 'b6'), 1, 'k1', '00000000-0000-4000-8000-0000000130a1')$$,
  'ST133', null, 'a batch makes no box from parts that are gone');

-- Ledger: every box and part movement has its cost row.
select is((select count(*)::int from public.stock_movements sm left join public.stock_movement_costs smc on smc.movement_id = sm.id
           where sm.reason in ('assembly_consume', 'assembly_produce', 'assembly_break') and smc.movement_id is null), 0,
  'every assembly movement is costed');

select * from finish();
rollback;

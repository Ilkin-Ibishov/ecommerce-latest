-- Slice S10 (docs/archive/tasks/s10-delivery.md AC 4, 7-9): city and method on online, manual and edited orders; the fee is
-- computed in the database; a typed fee is refused on method orders and a raised fee on an old order asks again.
-- Ids use the prefix 00000000-0000-4000-8000-0000000011. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000110a01', 's10o-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000110a02', 's10o-seller@example.invalid'),
  ('00000000-0000-4000-8000-000000110a03', 's10o-buyer@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000110a01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-000000110a02';
set local session_replication_role = origin;
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000110b00', 'pgtap-s10-order', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-000000110b01', '00000000-0000-4000-8000-000000110b00', 'S10O-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000000110b01', 1);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-000000110b01', 100, 'manual_adjustment');
select public.add_delivery_preset();
create function pg_temp.m(p_name text) returns uuid language sql as $$
  select id from public.delivery_methods where name = p_name and store_id = public.default_store_id() $$;
create function pg_temp.items(p_q int) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-000000110b00',
    'variant_id', '00000000-0000-4000-8000-000000110b01', 'quantity', p_q, 'product_price_snapshot', 10,
    'product_title_snapshot', 'S10', 'line_total', p_q * 10)) $$;
-- An online order: q units at 10, city and method, the fee the API quoted.
create function pg_temp.place(p_id uuid, p_q int, p_city text, p_method text, p_fee numeric) returns uuid language sql as $$
  select public.place_order_with_delivery(p_id, '00000000-0000-4000-8000-000000110a03', 'Buyer S10', '+994500000110', 'Nizami 1',
    p_q * 10, 0, p_q * 10 + p_fee, pg_temp.items(p_q), p_city, pg_temp.m(p_method), null, p_fee, null) $$;
create function pg_temp.o(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000110c' || p_id)::uuid $$;

-- AC4: the fee comes from the method, and the order keeps a copy of the delivery.
select lives_ok($$select pg_temp.place(pg_temp.o('01'), 2, 'Bakı', 'Bakı daxili', 5)$$, 'AC4 an order with city and method is placed');
select is((select row(city, delivery_method_name, is_pickup, delivery_fee_azn, total_azn)::text from public.orders where id = pg_temp.o('01')),
  '(Bakı,"Bakı daxili",f,5.00,25.00)', 'AC4 the order keeps city, method name and fee');
select is((select delivery_method_id from public.orders where id = pg_temp.o('01')), pg_temp.m('Bakı daxili'), 'AC4 and the method');
select lives_ok($$select pg_temp.place(pg_temp.o('02'), 15, 'Bakı', 'Bakı daxili', 0)$$, 'AC4 at free over the fee is 0');
select throws_ok($$select pg_temp.place(pg_temp.o('03'), 2, 'Bakı', 'Bakı daxili', 3)$$, 'DL004', null, 'AC4 a stale fee is refused');
select is((select count(*)::int from public.orders where id = pg_temp.o('03')), 0, 'AC4 and nothing is kept');
select throws_ok($$select pg_temp.place(pg_temp.o('03'), 2, 'Gəncə', 'Bakı daxili', 5)$$, 'DL003', null, 'AC4 a method that does not reach the city is refused');
select throws_ok($$select pg_temp.place(pg_temp.o('03'), 2, 'Atlantis', 'Bakı daxili', 5)$$, 'DL001', null, 'AC4 an unknown city is refused');
update public.delivery_methods set is_active = false where id = pg_temp.m('Sumqayıt və Abşeron');
select throws_ok($$select pg_temp.place(pg_temp.o('03'), 2, 'Sumqayıt', 'Sumqayıt və Abşeron', 7)$$, 'DL002', null, 'AC4 a switched-off method is refused');
select lives_ok($$select pg_temp.place(pg_temp.o('04'), 1, 'Gəncə', 'Mağazadan götürmə', 0)$$, 'AC4 pickup reaches every city');
select is((select row(is_pickup, delivery_fee_azn)::text from public.orders where id = pg_temp.o('04')), '(t,0.00)', 'AC4 pickup is free and marked');

-- AC7: a manual order takes city and method too.
select lives_ok($$select public.place_manual_order_with_delivery(pg_temp.o('05'), '00000000-0000-4000-8000-000000110a02', 'phone',
  'Phone buyer', '+994500000111', 'Gəncə, Atatürk 5', 30, pg_temp.items(3), 'Gəncə', pg_temp.m('Rayonlara'), null, null, 10)$$,
  'AC7 a manual order with city and method is placed');
select is((select row(source, city, delivery_fee_azn, total_azn)::text from public.orders where id = pg_temp.o('05')),
  '(phone,Gəncə,10.00,40.00)', 'AC7 it keeps the delivery');
select throws_ok($$select public.place_manual_order_with_delivery(pg_temp.o('06'), '00000000-0000-4000-8000-000000110a02', 'phone',
  'Phone buyer', '+994500000111', 'x', 30, pg_temp.items(3), 'Gəncə', pg_temp.m('Rayonlara'), null, null, 0)$$,
  'DL004', null, 'AC7 a stale fee is refused on a manual order too');

-- AC8: an edit recomputes the fee; a higher total on a confirmed order asks again.
select null::void from public.set_order_status(pg_temp.o('01'), 'phone_verified', '00000000-0000-4000-8000-000000110a02');
create function pg_temp.edit(p_order uuid, p_city text, p_method text) returns jsonb language sql as $$
  select public.edit_order_with_delivery(p_order, '00000000-0000-4000-8000-000000110a02', null, null,
    (select subtotal_azn from public.orders where id = p_order), 0, p_city, pg_temp.m(p_method)) $$;
select is(pg_temp.edit(pg_temp.o('01'), 'Şəki', 'Rayonlara') - 'status',
  '{"old_total": 25.00, "new_total": 30.00, "delivery_fee": 10.00, "reconfirm": true}'::jsonb, 'AC8 a farther city raises the fee and asks again');
select is((select row(city, delivery_method_name, confirmed_total)::text from public.orders where id = pg_temp.o('01')),
  '(Şəki,Rayonlara,25.00)', 'AC8 the order waits for the customer''s yes on the new total');
select is(pg_temp.edit(pg_temp.o('01'), 'Bakı', 'Bakı daxili')->'reconfirm', 'false'::jsonb, 'AC8 back to the agreed total asks nothing');
select is((select confirmed_total from public.orders where id = pg_temp.o('01')), null, 'AC8 and clears the wait');
select throws_ok($$select pg_temp.edit(pg_temp.o('01'), 'Gəncə', 'Bakı daxili')$$, 'DL003', null, 'AC8 an edit keeps the reach rule');
select is((select edit_order_with_delivery from public.edit_order_with_delivery(pg_temp.o('01'), '00000000-0000-4000-8000-000000110a02',
  null, jsonb_build_array(jsonb_build_object('item_id', (select id from public.order_items where order_id = pg_temp.o('01')), 'quantity', 15)),
  150, 0, null, null))->'delivery_fee', '0.00'::jsonb, 'AC8 changing lines alone recomputes the fee on the same method');

-- AC9: a typed fee is refused on a method order; on an old order a raise asks again (S9 audit finding 6).
select throws_ok($$select * from public.set_order_delivery_fee('00000000-0000-4000-8000-000000110a01', pg_temp.o('05'), 3)$$, 'DL010', null, 'AC9 a typed fee is refused on a method order');
insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, subtotal_azn, total_azn,
  delivery_fee_azn, stock_taken_at_placement, status) values
  (pg_temp.o('07'), '00000000-0000-4000-8000-000000110a03', 'Old', '1', 'Baku', 10, 13, 3, true, 'phone_verified');
select lives_ok($$select * from public.set_order_delivery_fee('00000000-0000-4000-8000-000000110a01', pg_temp.o('07'), 8)$$, 'AC9 an old order still takes a typed fee');
select is((select row(total_azn, confirmed_total)::text from public.orders where id = pg_temp.o('07')), '(18.00,13.00)',
  'AC9 a raised fee on a confirmed old order asks again');
select throws_ok($$select public.set_order_status(pg_temp.o('07'), 'ready_for_dispatch', '00000000-0000-4000-8000-000000110a01')$$,
  'OR008', null, 'AC9 so no courier before the customer''s yes');
select lives_ok($$select * from public.set_order_delivery_fee('00000000-0000-4000-8000-000000110a01', pg_temp.o('07'), 3)$$, 'AC9 lowering it back is fine');
select is((select confirmed_total from public.orders where id = pg_temp.o('07')), null, 'AC9 and clears the wait');

select * from finish();
rollback;

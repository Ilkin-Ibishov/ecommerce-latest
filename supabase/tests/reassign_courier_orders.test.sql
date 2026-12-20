-- #498 (AU-04, FR-24): a courier's orders move to someone else in one step. Ids use the prefix
-- 00000000-0000-4000-8000-000000498. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000498a01', 'rc-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000498a02', 'rc-seller@example.invalid'),
  ('00000000-0000-4000-8000-000000498a03', 'rc-buyer@example.invalid'),
  ('00000000-0000-4000-8000-000000498a04', 'rc-courier@example.invalid'),
  ('00000000-0000-4000-8000-000000498a05', 'rc-courier2@example.invalid'),
  ('00000000-0000-4000-8000-000000498a06', 'rc-buyer2@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin' where id = '00000000-0000-4000-8000-000000498a01';
update public.users set role = 'staff' where id = '00000000-0000-4000-8000-000000498a02';
update public.users set role = 'courier' where id in ('00000000-0000-4000-8000-000000498a04', '00000000-0000-4000-8000-000000498a05');
set local session_replication_role = origin;
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000498b00', 'pgtap-498-reassign', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-000000498b01', '00000000-0000-4000-8000-000000498b00', 'RC-498', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000000498b01', 1);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-000000498b01', 50, 'manual_adjustment');
select public.add_delivery_preset();
create function pg_temp.o(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000498c' || p_id)::uuid $$;
create function pg_temp.u(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000498a' || p_id)::uuid $$;
create function pg_temp.place(p_id uuid, p_buyer text) returns uuid language sql as $$
  select public.place_order_with_delivery(p_id, pg_temp.u(p_buyer), 'Buyer', '+994500004980', 'Nizami 8', 10, 0, 15,
    jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-000000498b00',
      'variant_id', '00000000-0000-4000-8000-000000498b01', 'quantity', 1, 'product_price_snapshot', 10,
      'product_title_snapshot', 'RC', 'line_total', 10)),
    'Bakı', (select id from public.delivery_methods where name = 'Bakı daxili' and store_id = public.default_store_id()),
    null, 5, null) $$;
create function pg_temp.carrier(p_id uuid) returns uuid language sql as $$ select carrier_user_id from public.orders where id = p_id $$;
create function pg_temp.move(p_from text, p_to text, p_actor text, p_orders uuid[], p_reason text) returns integer language sql as $$
  select (public.reassign_courier_orders(pg_temp.u(p_from), pg_temp.u(p_to), pg_temp.u(p_actor), p_orders, p_reason) ->> 'moved')::integer $$;
-- Orders 01 to 03 for buyer 03, 04 for buyer 06. 01 and 02 ready with courier 04, 03 on its way with courier 04,
-- 04 ready with courier 05.
select pg_temp.place(pg_temp.o(n), '03') from (values ('01'), ('02'), ('03')) v(n);
select pg_temp.place(pg_temp.o('04'), '06');
select null::void from public.set_order_status(pg_temp.o(n), 'phone_verified', pg_temp.u('01')) from (values ('01'), ('02'), ('03'), ('04')) v(n);
select public.assign_order_courier(pg_temp.o(n), pg_temp.u('04'), pg_temp.u('01')) from (values ('01'), ('02'), ('03')) v(n);
select public.assign_order_courier(pg_temp.o('04'), pg_temp.u('05'), pg_temp.u('01'));
select null::void from public.set_order_status(pg_temp.o('03'), 'shipped', pg_temp.u('01'));

-- 1. Who moves, and to whom.
select throws_ok($$select pg_temp.move('04', '04', '02', null, null)$$, 'DL046', null, 'the orders go to someone else');
select throws_ok($$select pg_temp.move('04', '05', '05', null, null)$$, 'DL037', null, 'a courier does not move orders');

-- 2. A seller moves every ready order of a courier in one step; the order on its way stays.
select is(pg_temp.move('04', '05', '02', null, null), 2, 'the two ready orders move');
select is(array[pg_temp.carrier(pg_temp.o('01')), pg_temp.carrier(pg_temp.o('02')), pg_temp.carrier(pg_temp.o('03'))],
  array[pg_temp.u('05'), pg_temp.u('05'), pg_temp.u('04')], 'to the other courier; the shipped one is still with the first');
select is((select courier_id from public.orders where id = pg_temp.o('01')), pg_temp.u('05'), 'the courier moves with the carrier');
select is((select count(*)::int from public.audit_log where action = 'reassign_order_carrier' and entity = 'order'
  and entity_id in (pg_temp.o('01'), pg_temp.o('02')) and changes ->> 'from' = pg_temp.u('04')::text), 2,
  'each move is written on its order');
select is((select status::text from public.orders where id = pg_temp.o('01')), 'ready_for_dispatch', 'a moved order stays ready');

-- 3. An order on its way: the owner, with a reason, only when listed.
select throws_ok($$select pg_temp.move('04', '05', '02', array[pg_temp.o('03')], 'sick')$$, 'DL044', null,
  'a seller cannot move an order on its way');
select throws_ok($$select pg_temp.move('04', '05', '01', array[pg_temp.o('03')], null)$$, 'DL039', null,
  'the owner needs a reason');
select is(pg_temp.move('04', '05', '01', array[pg_temp.o('03')], 'Courier fell ill, goods handed over at the shop'), 1,
  'the owner moves it with a reason');
select is((select row(carrier_user_id, status::text)::text from public.orders where id = pg_temp.o('03')),
  row(pg_temp.u('05'), 'shipped')::text, 'it stays on its way with the new courier');

-- 4. A list holds only that person's movable orders, and a refused order moves none.
select throws_ok($$select pg_temp.move('04', '05', '02', array[pg_temp.o('04')], null)$$, 'DL046', null,
  'an order the person does not carry is refused');
select throws_ok($$select pg_temp.move('05', '02', '02', null, null)$$, 'DL027', null,
  'a seller takes orders only while the store lets the owner and sellers deliver');
select is(pg_temp.carrier(pg_temp.o('04')), pg_temp.u('05'), 'and nothing moved');

select * from finish();
rollback;

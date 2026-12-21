-- S7 follow-up (#346; rules 06-money): a pickup order is handed over with how the customer paid at the shop; cash
-- counts into the cash box. Ids use the prefix 00000000-0000-4000-8000-0000000e9. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000e9a01', 's7p-owner@example.invalid'),
  ('00000000-0000-4000-8000-0000000e9a02', 's7p-buyer@example.invalid'),
  ('00000000-0000-4000-8000-0000000e9a03', 's7p-seller@example.invalid'),
  ('00000000-0000-4000-8000-0000000e9a04', 's7p-courier@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000e9a01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-0000000e9a03';
update public.users set role = 'courier', store_role_id = null where id = '00000000-0000-4000-8000-0000000e9a04';
set local session_replication_role = origin;
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000e9b00', 'pgtap-s7-pickup', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-0000000e9b01', '00000000-0000-4000-8000-0000000e9b00', 'S7P-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-0000000e9b01', 1);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-0000000e9b01', 50, 'manual_adjustment');
select public.add_delivery_preset();
create function pg_temp.o(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000000e9c' || p_id)::uuid $$;
create function pg_temp.u(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000000e9a' || p_id)::uuid $$;
create function pg_temp.place(p_id uuid) returns uuid language sql as $$
  select public.place_order_with_delivery(p_id, pg_temp.u('02'), 'Buyer', '+994500000190', 'Nizami 4', 10, 0, 10,
    jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-0000000e9b00',
      'variant_id', '00000000-0000-4000-8000-0000000e9b01', 'quantity', 1, 'product_price_snapshot', 10,
      'product_title_snapshot', 'S7P', 'line_total', 10)),
    'Bakı', (select id from public.delivery_methods where name = 'Mağazadan götürmə' and store_id = public.default_store_id()),
    null, 0, null) $$;
create function pg_temp.st(p_id uuid, p_status text) returns void language sql as $$
  select null::void from public.set_order_status(p_id, p_status::public.order_status, pg_temp.u('03')) $$;
create function pg_temp.pickup_cash() returns numeric language sql as $$
  select (public.cash_box_totals(public.default_store_id()) ->> 'pickup_cash')::numeric $$;
select pg_temp.place(pg_temp.o(n)) from (values ('01'), ('02'), ('03')) v(n);
select pg_temp.st(pg_temp.o(n), 'phone_verified') from (values ('01'), ('02'), ('03')) v(n);
-- #493: a pickup order is handed over from ready_for_dispatch (no "being collected" step); 02 is shipped the old way.
select pg_temp.st(pg_temp.o('03'), 'ready_for_dispatch');
select pg_temp.st(pg_temp.o('02'), 'ready_for_dispatch');
set local session_replication_role = replica;
update public.orders set status = 'shipped' where id = pg_temp.o('02');
set local session_replication_role = origin;

select throws_ok($$select * from public.set_pickup_order_delivered(pg_temp.o('01'), 'cash', pg_temp.u('03'))$$, 'ST146',
  null, 'a pickup order not yet ready cannot be handed over');
select pg_temp.st(pg_temp.o('01'), 'ready_for_dispatch');
select throws_ok($$select pg_temp.st(pg_temp.o('01'), 'shipped')$$, 'ST052', null,
  '#493 a pickup order is never shipped');
select throws_ok($$select pg_temp.st(pg_temp.o('01'), 'delivered')$$, 'ST147', null,
  'the plain status step cannot hand over a pickup order with money to collect');
select throws_ok($$select * from public.set_pickup_order_delivered(pg_temp.o('01'), 'cheque', pg_temp.u('03'))$$, 'ST146',
  null, 'the customer pays cash or card');
select throws_ok($$select * from public.set_pickup_order_delivered(pg_temp.o('01'), 'cash', pg_temp.u('04'))$$, 'ST120',
  null, 'a courier does not hand over a pickup order');
select is((select new_status from public.set_pickup_order_delivered(pg_temp.o('01'), 'cash', pg_temp.u('03'))), 'delivered',
  'the seller hands it over paid in cash');
select results_eq($$select method, amount from public.pickup_payments where order_id = pg_temp.o('01')$$,
  $$values ('cash'::text, 10.00::numeric)$$, 'the payment keeps the amount collected and the method');
select is(pg_temp.pickup_cash(), 10.00, 'the cash counts into the cash box');
select lives_ok($$select * from public.set_pickup_order_delivered(pg_temp.o('02'), 'card', pg_temp.u('01'))$$,
  'the owner hands one over paid by card, also one shipped before #493');
select is(pg_temp.pickup_cash(), 10.00, 'a card payment is not cash in the box');
select null::jsonb from public.record_order_transfer(pg_temp.o('03'), pg_temp.u('01'), 10);
select lives_ok($$select * from public.set_pickup_order_delivered(pg_temp.o('03'), 'cash', pg_temp.u('03'))$$,
  'an order paid in full by transfer is handed over');
select is((select count(*) from public.pickup_payments where order_id = pg_temp.o('03'))::int, 0,
  'it leaves no payment to record');
select throws_ok($$update public.pickup_payments set amount = 1 where order_id = pg_temp.o('01')$$, 'ST144', null,
  'a payment is never changed');

select * from finish();
rollback;

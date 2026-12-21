-- S7 follow-up (#345; rules 06-money D "Courier cash"): a courier whose cash debt is over the store's limit gets no new
-- order with cash to collect. Ids use the prefix 00000000-0000-4000-8000-0000000e8. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000e8a01', 's7l-owner@example.invalid'),
  ('00000000-0000-4000-8000-0000000e8a02', 's7l-buyer@example.invalid'),
  ('00000000-0000-4000-8000-0000000e8a03', 's7l-courier1@example.invalid'),
  ('00000000-0000-4000-8000-0000000e8a04', 's7l-courier2@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000e8a01';
update public.users set role = 'courier', store_role_id = null
where id in ('00000000-0000-4000-8000-0000000e8a03', '00000000-0000-4000-8000-0000000e8a04');
set local session_replication_role = origin;
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000e8b00', 'pgtap-s7-limit', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-0000000e8b01', '00000000-0000-4000-8000-0000000e8b00', 'S7L-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-0000000e8b01', 1);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-0000000e8b01', 50, 'manual_adjustment');
select public.add_delivery_preset();
create function pg_temp.o(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000000e8c' || p_id)::uuid $$;
create function pg_temp.u(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000000e8a' || p_id)::uuid $$;
create function pg_temp.place(p_id uuid) returns uuid language sql as $$
  select public.place_order_with_delivery(p_id, pg_temp.u('02'), 'Buyer', '+994500000180', 'Nizami 3', 10, 0, 15,
    jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-0000000e8b00',
      'variant_id', '00000000-0000-4000-8000-0000000e8b01', 'quantity', 1, 'product_price_snapshot', 10,
      'product_title_snapshot', 'S7L', 'line_total', 10)),
    'Bakı', (select id from public.delivery_methods where name = 'Bakı daxili' and store_id = public.default_store_id()),
    null, 5, null) $$;
select pg_temp.place(pg_temp.o(n)) from (values ('01'), ('02'), ('03')) v(n);
select null::void from public.set_order_status(pg_temp.o('01'), 'phone_verified', pg_temp.u('01'));
select null::void from public.set_order_status(pg_temp.o('02'), 'phone_verified', pg_temp.u('01'));
select null::void from public.set_order_status(pg_temp.o('03'), 'phone_verified', pg_temp.u('01'));

select is((public.counter_settings_effective(public.default_store_id())).courier_debt_limit, 200.00,
  'the limit is 200 AZN for a store that never saved its settings');

-- Courier 1 owes 250 AZN from a hand-over 250 short.
insert into public.courier_handovers (courier_id, cash_amount, expected_cash, shortfall, debt_paid, extra_amount, status,
  accepted_by, confirmed_by, confirmed_at)
values (pg_temp.u('03'), 0, 250, 250, 0, 0, 'confirmed', pg_temp.u('01'), pg_temp.u('01'), now());

select throws_ok($$select public.assign_order_courier(pg_temp.o('01'), pg_temp.u('03'), pg_temp.u('01'))$$, 'ST145', null,
  'a courier owing more than the limit gets no order with cash to collect');
select lives_ok($$select public.assign_order_courier(pg_temp.o('01'), pg_temp.u('04'), pg_temp.u('01'))$$,
  'a courier with no debt gets it');
select throws_ok($$select public.assign_order_courier(pg_temp.o('01'), pg_temp.u('03'), pg_temp.u('01'))$$, 'ST145', null,
  'an order cannot be moved to the courier over the limit');

select null::jsonb from public.record_order_transfer(pg_temp.o('02'), pg_temp.u('01'), 15);
select lives_ok($$select public.assign_order_courier(pg_temp.o('02'), pg_temp.u('03'), pg_temp.u('01'))$$,
  'an order paid in full by transfer has no cash to collect, so it is not blocked');

insert into public.counter_settings (courier_debt_limit) values (300);
select lives_ok($$select public.assign_order_courier(pg_temp.o('03'), pg_temp.u('03'), pg_temp.u('01'))$$,
  'the owner''s higher limit lets the courier take the order');
select is((select courier_id from public.orders where id = pg_temp.o('03')), pg_temp.u('03'), 'the courier is saved');
select throws_ok($$insert into public.counter_settings (store_id, courier_debt_limit) values (public.default_store_id(), -1)
  on conflict (store_id) do update set courier_debt_limit = excluded.courier_debt_limit$$, '23514', null,
  'the limit is never below 0');

select * from finish();
rollback;

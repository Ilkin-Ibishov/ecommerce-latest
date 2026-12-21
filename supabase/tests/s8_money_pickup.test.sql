-- S8 money page (rules §6; spec AC 5 and 13): card taken at store pickup is card money on its way to the bank, and
-- pickup money counts as money in. Ids use the prefix 00000000-0000-4000-8000-0000000fa. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000faa01', 's8p-owner@example.invalid'),
  ('00000000-0000-4000-8000-0000000faa02', 's8p-buyer@example.invalid'),
  ('00000000-0000-4000-8000-0000000faa03', 's8p-seller@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000faa01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-0000000faa03';
set local session_replication_role = origin;
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000fab00', 'pgtap-s8-pickup', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-0000000fab01', '00000000-0000-4000-8000-0000000fab00', 'S8P-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-0000000fab01', 1);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-0000000fab01', 50, 'manual_adjustment');
select public.add_delivery_preset();
create function pg_temp.o(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000000fac' || p_id)::uuid $$;
create function pg_temp.u(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000000faa' || p_id)::uuid $$;
create function pg_temp.place(p_id uuid) returns uuid language sql as $$
  select public.place_order_with_delivery(p_id, pg_temp.u('02'), 'Buyer', '+994500000191', 'Nizami 5', 10, 0, 10,
    jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-0000000fab00',
      'variant_id', '00000000-0000-4000-8000-0000000fab01', 'quantity', 1, 'product_price_snapshot', 10,
      'product_title_snapshot', 'S8P', 'line_total', 10)),
    'Bakı', (select id from public.delivery_methods where name = 'Mağazadan götürmə' and store_id = public.default_store_id()),
    null, 0, null) $$;
create function pg_temp.st(p_id uuid, p_status text) returns void language sql as $$
  select null::void from public.set_order_status(p_id, p_status::public.order_status, pg_temp.u('03')) $$;
select pg_temp.place(pg_temp.o(n)) from (values ('01'), ('02'), ('03')) v(n);
select pg_temp.st(pg_temp.o(n), 'phone_verified') from (values ('01'), ('02'), ('03')) v(n);
-- #493: a pickup order is handed over straight from ready_for_dispatch.
select pg_temp.st(pg_temp.o(n), 'ready_for_dispatch') from (values ('01'), ('02'), ('03')) v(n);
select public.set_pickup_order_delivered(pg_temp.o('01'), 'card', pg_temp.u('03'));
select public.set_pickup_order_delivered(pg_temp.o('02'), 'cash', pg_temp.u('03'));

select is((select sum(i.amount) from public.bank_money_items(public.default_store_id()) i where i.source = 'pickup'),
  10.00, 'card taken at pickup is card money on its way to the bank; cash is not');
select is((select i.method from public.bank_money_items(public.default_store_id()) i where i.source = 'pickup'),
  'card', 'the pickup item is card');
select is((public.money_summary(public.money_day(now()), public.money_day(now()), pg_temp.u('01'))
  -> 'money_in' ->> 'card')::numeric, 10.00, 'pickup card counts as money in by card');
select is((public.money_summary(public.money_day(now()), public.money_day(now()), pg_temp.u('01'))
  -> 'money_in' ->> 'cash')::numeric, 10.00, 'pickup cash counts as money in by cash');

select public.start_bank(0, pg_temp.u('01'));
select is((public.bank_state(pg_temp.u('01')) -> 'card_days' -> 0 -> 'by_source' ->> 'pickup')::numeric, 10.00,
  'the card day shows its pickup card money');


-- Card money recorded after its day was received (audit finding 1): the day is in transit again for what is left.
select public.record_bank_payout(array[public.money_day(now())], 10, null, pg_temp.u('01'));
select is((public.bank_state(pg_temp.u('01')) -> 'card_days' -> 0 ->> 'paid')::boolean, true, 'the day is received');
select public.set_pickup_order_delivered(pg_temp.o('03'), 'card', pg_temp.u('03'));
select is((public.bank_state(pg_temp.u('01')) -> 'card_days' -> 0 ->> 'remaining')::numeric, 10.00,
  'card money recorded after the payout is in transit again');
select is((public.bank_state(pg_temp.u('01')) ->> 'in_transit')::numeric, 10.00, 'and counts as on its way');
select throws_ok($$select public.record_bank_payout(array[public.money_day(now())], 10.01, null, pg_temp.u('01'))$$,
  'ST175', null, 'a later payout takes at most what is left of the day');
select is((public.record_bank_payout(array[public.money_day(now())], 9.80, null, pg_temp.u('01')) ->> 'commission')::numeric,
  0.20, 'a later payout takes what is left, the difference is commission');
select is((public.money_summary(public.money_day(now()), public.money_day(now()), pg_temp.u('01'))
  ->> 'commission_actual')::numeric, 0.20, 'the commission falls on the day the card money was taken');

select * from finish();
rollback;

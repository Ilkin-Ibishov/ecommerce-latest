-- #287 G1: a gift order is placed with its gift row in one call, only on a store with the gift module on; the recipient
-- pays at the door only where the owner allows it, and then the prices show; a sender-paid gift goes out only when it is
-- paid in full. Ids use the prefix 00000000-0000-4000-8000-0000009f0. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000009f0a01', 'gift-owner@example.invalid'),
  ('00000000-0000-4000-8000-0000009f0a02', 'gift-buyer@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000009f0a01';
set local session_replication_role = origin;
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000009f0b00', 'pgtap-gift', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-0000009f0b01', '00000000-0000-4000-8000-0000009f0b00', 'GIFT-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-0000009f0b01', 1);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-0000009f0b01', 50, 'manual_adjustment');

create function pg_temp.o(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000009f0c' || p_id)::uuid $$;
create function pg_temp.place(p_id uuid, p_recipient jsonb) returns uuid language sql as $$
  select public.place_recipient_order(p_id, '00000000-0000-4000-8000-0000009f0a02', 'Kamran', '+994500000141', 'Nizami 2',
    10, 0, 15, jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-0000009f0b00',
      'variant_id', '00000000-0000-4000-8000-0000009f0b01', 'quantity', 1, 'product_price_snapshot', 10,
      'product_title_snapshot', 'Gift', 'line_total', 10)),
    p_recipient, p_delivery_fee => 5) $$;
create function pg_temp.st(p_id uuid, p_status text) returns void language sql as $$
  select null::void from public.set_order_status(p_id, p_status::public.order_status, '00000000-0000-4000-8000-0000009f0a01') $$;
create function pg_temp.gift(p_payer text, p_hide boolean) returns jsonb language sql as $$
  select jsonb_build_object('recipient_name', ' Leyla ', 'recipient_phone', '+994501112233', 'card_text', 'Ad günün mübarək',
    'card_from', '', 'payer', p_payer, 'hide_prices', p_hide) $$;

select throws_ok($$select pg_temp.place(pg_temp.o('01'), pg_temp.gift('sender', true))$$, 'OR027', null,
  'a store with the gift module off takes no gift order');
select is((select count(*)::int from public.orders where id = pg_temp.o('01')), 0, 'and no order is left behind');

insert into public.store_settings (key, value) values ('recipient_orders_enabled', 'true');

select lives_ok($$select pg_temp.place(pg_temp.o('02'), pg_temp.gift('sender', true))$$, 'a gift order is placed');
select pg_temp.st(pg_temp.o('02'), 'phone_verified');
select is((select row(recipient_name, card_text, card_from, hide_prices, payer, call_first)::text
           from public.order_recipients where order_id = pg_temp.o('02')),
  row('Leyla', 'Ad günün mübarək', null::text, true, 'sender', 'sender')::text,
  'its gift row is trimmed, an empty sign-off is anonymous and the defaults are the sender');

select throws_ok($$select pg_temp.place(pg_temp.o('03'), pg_temp.gift('recipient', true))$$, 'OR028', null,
  'the recipient cannot pay at the door unless the owner allows it');
select throws_ok($$select pg_temp.place(pg_temp.o('03'), pg_temp.gift('someone', true))$$, 'OR028', null,
  'an unknown payer is refused');
select throws_ok($$select pg_temp.place(pg_temp.o('03'), null)$$, 'OR028', null, 'a gift order needs its gift details');

insert into public.store_settings (key, value) values ('recipient_pays_enabled', 'true');
select lives_ok($$select pg_temp.place(pg_temp.o('03'), pg_temp.gift('recipient', true))$$,
  'with the owner''s switch the recipient may pay at the door');
select pg_temp.st(pg_temp.o('03'), 'phone_verified');
select is((select hide_prices from public.order_recipients where order_id = pg_temp.o('03')), false,
  'and the prices then show, whatever the buyer asked');

select pg_temp.st(pg_temp.o('02'), 'ready_for_dispatch');
select throws_ok($$select pg_temp.st(pg_temp.o('02'), 'shipped')$$, 'OR026', null,
  'a sender-paid gift does not go out unpaid');
select public.record_order_transfer(pg_temp.o('02'), '00000000-0000-4000-8000-0000009f0a01', 15, null);
select lives_ok($$select pg_temp.st(pg_temp.o('02'), 'shipped')$$, 'once paid in full it goes out');

select pg_temp.st(pg_temp.o('03'), 'ready_for_dispatch');
select lives_ok($$select pg_temp.st(pg_temp.o('03'), 'shipped')$$, 'a gift the recipient pays for goes out unpaid');

select throws_ok($$update public.order_recipients set card_text = 'x' where order_id = pg_temp.o('02')$$, 'OR025', null,
  'a gift row is not changed after the order');
select is(has_table_privilege('anon', 'public.order_recipients', 'SELECT'), false, 'anon cannot read gift rows');

select * from finish();
rollback;

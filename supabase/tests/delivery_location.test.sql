-- #502 (docs/archive/design-notes/delivery-v2-phase-2.md §2.3, spec FR-17, 9.3, BR-18): the delivery pin on an order and on a
-- saved address, the 50 m rule for saving the same address twice, and the pin cleared with a changed address. Ids use
-- the prefix 00000000-0000-4000-8000-000005020. A buyer holds at most 3 pending orders (OR014), so orders use several
-- buyers. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000005020a01', 'k502-a@example.invalid'),
  ('00000000-0000-4000-8000-000005020a02', 'k502-b@example.invalid'),
  ('00000000-0000-4000-8000-000005020a03', 'k502-c@example.invalid'),
  ('00000000-0000-4000-8000-000005020a04', 'k502-d@example.invalid');
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000005020b00', 'pgtap-k502', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-000005020b01', '00000000-0000-4000-8000-000005020b00', 'K502-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000005020b01', 1);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-000005020b01', 50, 'manual_adjustment');
select public.add_delivery_preset();

create function pg_temp.u(p text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000005020a' || p)::uuid $$;
create function pg_temp.o(p text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000005020c' || p)::uuid $$;
create function pg_temp.items() returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-000005020b00',
    'variant_id', '00000000-0000-4000-8000-000005020b01', 'quantity', 1, 'product_price_snapshot', 10,
    'product_title_snapshot', 'K', 'variant_title_snapshot', null, 'sku_snapshot', null, 'line_total', 10)) $$;
create function pg_temp.online(p_order text, p_user text, p_line text, p_address jsonb) returns uuid language sql as $$
  select public.place_order(pg_temp.o(p_order), pg_temp.u(p_user), 'Buyer', '+99450000502' || p_user, p_line,
    10, 0, 10, pg_temp.items(), null, null, null, p_address) $$;
create function pg_temp.method(p_name text) returns uuid language sql as $$
  select id from public.delivery_methods where name = p_name and store_id = public.default_store_id() $$;
create function pg_temp.with_method(p_order text, p_method text, p_city text, p_address jsonb) returns uuid language sql as $$
  select public.place_order_with_delivery(pg_temp.o(p_order), pg_temp.u('04'), 'Buyer', '+994500005024', 'Nizami 3',
    10, 0, 10 + (select price from public.delivery_methods where id = pg_temp.method(p_method)), pg_temp.items(), p_city,
    pg_temp.method(p_method), null, (select price from public.delivery_methods where id = pg_temp.method(p_method)), null,
    p_address) $$;
create function pg_temp.pin(p_order text) returns text language sql as $$
  select row(delivery_lat, delivery_lng, address_source, place_id)::text from public.orders where id = pg_temp.o(p_order) $$;

-- The order keeps the pin.
select has_column('public', 'orders', 'delivery_lat', 'orders have a delivery pin');
select lives_ok($$select pg_temp.online('01', '01', 'Nizami 3',
  '{"lat":40.4093,"lng":49.8671,"address_source":"autocomplete","place_id":"ChIJ-k502"}')$$, 'an order with a picked suggestion');
select is(pg_temp.pin('01'), '(40.409300,49.867100,autocomplete,ChIJ-k502)', 'keeps the point, the source and the place id');
select lives_ok($$select pg_temp.online('02', '01', 'Nizami 3', '{"floor":"2"}')$$, 'an order without a pin');
select is(pg_temp.pin('02'), '(,,text,)', 'is a typed address');
select lives_ok($$select pg_temp.online('03', '01', 'Nizami 3', '{"lat":40.4093,"place_id":"x"}')$$, 'an order with half a pin');
select is(pg_temp.pin('03'), '(,,text,)', 'keeps no pin');
select throws_ok($$select pg_temp.online('04', '03', 'Paris', '{"lat":48.8566,"lng":2.3522}')$$, '23514', null,
  'a pin outside Azerbaijan is refused');
select lives_ok($$select pg_temp.online('05', '02', 'Füzuli 1', '{"lat":40.4,"lng":49.8,"place_id":"ignored"}')$$,
  'a pin with no source');
select is(pg_temp.pin('05'), '(40.400000,49.800000,pin,)', 'is a map pin, without a place id');

-- Through the checkout path with delivery methods: a delivery method keeps the pin, pickup drops it.
select lives_ok($$select pg_temp.with_method('31', 'Bakı daxili', 'Bakı', '{"lat":40.4093,"lng":49.8671,"address_source":"pin"}')$$,
  'an order with a delivery method and a pin');
select is(pg_temp.pin('31'), '(40.409300,49.867100,pin,)', 'keeps the pin');
select lives_ok($$select pg_temp.with_method('32', 'Mağazadan götürmə', 'Bakı', '{"lat":40.4093,"lng":49.8671,"address_source":"pin"}')$$,
  'a pickup order sent with a pin');
select is(pg_temp.pin('32'), '(,,,)', 'keeps no pin and no source');

-- The address book: the same text within 50 m is the same address, farther away it is another one.
select pg_temp.online('06', '02', 'Xətai 1', '{"save":true,"city":"Bakı","lat":40.4093,"lng":49.8671}');
select pg_temp.online('07', '02', 'Xətai 1', '{"save":true,"city":"Bakı","lat":40.40957,"lng":49.8671}');
select is((select row(count(*), max(lat))::text from public.customer_addresses
  where user_id = pg_temp.u('02') and address_line = 'Xətai 1'), '(1,40.409570)', '30 m away: one address, with the newer pin');
select pg_temp.online('08', '03', 'Xətai 1', '{"save":true,"city":"Bakı","lat":40.4093,"lng":49.8671}');
select pg_temp.online('09', '03', 'Xətai 1', '{"save":true,"city":"Bakı","lat":40.41038,"lng":49.8671}');
select is((select count(*)::int from public.customer_addresses where user_id = pg_temp.u('03') and address_line = 'Xətai 1'),
  2, '120 m away: two addresses');

-- save_customer_address keeps the pin; an edit that does not name it leaves it; half a pin is refused.
select public.save_customer_address(pg_temp.u('03'), '{"address_line":"Q 1","lat":40.5,"lng":49.9}');
select public.save_customer_address(pg_temp.u('03'), '{"label":"Ofis"}',
  (select id from public.customer_addresses where user_id = pg_temp.u('03') and address_line = 'Q 1'));
select is((select row(label, lat, lng)::text from public.customer_addresses
  where user_id = pg_temp.u('03') and address_line = 'Q 1'), '(Ofis,40.500000,49.900000)',
  'a saved address keeps its pin, also through an edit that does not name it');
select throws_ok($$select public.save_customer_address(pg_temp.u('03'), '{"address_line":"Q 2","lat":40.5}')$$, '23514', null,
  'half a pin is refused');

-- A changed address or a move to pickup clears the pin.
update public.orders set delivery_address = 'Yeni 5' where id = pg_temp.o('01');
select is(pg_temp.pin('01'), '(,,text,)', 'a changed address clears the pin');
update public.orders set is_pickup = true where id = pg_temp.o('05');
select is(pg_temp.pin('05'), '(,,,)', 'a move to pickup clears the pin and the source');

select * from finish();
rollback;

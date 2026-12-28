-- #500 (docs/archive/design-notes/delivery-v2-phase-2.md §3): building, entrance, floor, apartment and landmark reach the
-- order through every placement function's p_address object. Ids use the prefix 00000000-0000-4000-8000-000005000.
-- A buyer holds at most 3 pending orders (OR014), so the online orders are spread over three buyers.
-- Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000005000a01', 'k500-owner@example.invalid'),
  ('00000000-0000-4000-8000-000005000a02', 'k500-seller@example.invalid'),
  ('00000000-0000-4000-8000-000005000a03', 'k500-buyer@example.invalid'),
  ('00000000-0000-4000-8000-000005000a04', 'k500-buyer2@example.invalid'),
  ('00000000-0000-4000-8000-000005000a05', 'k500-buyer3@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000005000a01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-000005000a02';
set local session_replication_role = origin;
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000005000b00', 'pgtap-k500', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-000005000b01', '00000000-0000-4000-8000-000005000b00', 'K500-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000005000b01', 1);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-000005000b01', 50, 'manual_adjustment');
select public.add_delivery_preset();

create function pg_temp.o(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000005000c' || p_id)::uuid $$;
create function pg_temp.items() returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-000005000b00',
    'variant_id', '00000000-0000-4000-8000-000005000b01', 'quantity', 1, 'product_price_snapshot', 10,
    'product_title_snapshot', 'K', 'variant_title_snapshot', null, 'sku_snapshot', null, 'line_total', 10)) $$;
create function pg_temp.method() returns uuid language sql as $$
  select id from public.delivery_methods where name = 'Bakı daxili' and store_id = public.default_store_id() $$;
create function pg_temp.fee() returns numeric language sql as $$
  select price from public.delivery_methods where id = pg_temp.method() $$;
create function pg_temp.online(p_id uuid, p_address jsonb, p_buyer uuid default '00000000-0000-4000-8000-000005000a03')
  returns uuid language sql as $$
  select public.place_order(p_id, p_buyer, 'Buyer K', '+994500005000', 'Nizami 3',
    10, 0, 10, pg_temp.items(), null, null, null, p_address) $$;
create function pg_temp.manual(p_id uuid, p_address jsonb) returns uuid language sql as $$
  select public.place_manual_order(p_id, '00000000-0000-4000-8000-000005000a02', 'phone', 'Phone K', '+994500005001',
    'Nizami 4', 10, pg_temp.items(), null, null, null, p_address) $$;
create function pg_temp.details(p_id uuid) returns text language sql as $$
  select row(building, entrance, floor, apartment, landmark)::text from public.orders where id = p_id $$;

-- Schema.
select has_column('public', 'orders', 'building', 'orders have a building');
select has_column('public', 'orders', 'landmark', 'orders have a landmark');

-- An online order without delivery methods.
select lives_ok($$select pg_temp.online(pg_temp.o('01'),
  '{"building":" 12A ","entrance":"2","floor":"5/9","apartment":"41","landmark":"Opposite the bakery","x":"ignored"}')$$,
  'an online order with details is placed');
select is(pg_temp.details(pg_temp.o('01')), '(12A,2,5/9,41,"Opposite the bakery")',
  'the details are saved, trimmed, and unknown keys are ignored');

select lives_ok($$select pg_temp.online(pg_temp.o('02'), '{"building":"  ","floor":""}')$$, 'blank details are accepted');
select is(pg_temp.details(pg_temp.o('02')), '(,,,,)', 'and stored as NULL');

select lives_ok($$select pg_temp.online(pg_temp.o('03'), null)$$, 'no address object is accepted');
select is(pg_temp.details(pg_temp.o('03')), '(,,,,)', 'and leaves the details empty');

select lives_ok($$select public.place_order(pg_temp.o('04'), '00000000-0000-4000-8000-000005000a04', 'Buyer K',
  '+994500005000', 'Nizami 3', 10, 0, 10, pg_temp.items(), null, null, null)$$,
  'a caller that leaves p_address out still places the order');

select throws_ok($$select pg_temp.online(pg_temp.o('05'), jsonb_build_object('landmark', repeat('a', 101)),
  '00000000-0000-4000-8000-000005000a04')$$,
  '23514', null, 'a detail over 100 characters is refused');
select is((select count(*)::int from public.orders where id = pg_temp.o('05')), 0, 'and no order is left behind');

-- A manual order.
select lives_ok($$select pg_temp.manual(pg_temp.o('11'), '{"entrance":"1","apartment":"7"}')$$,
  'a manual order with details is placed');
select is(pg_temp.details(pg_temp.o('11')), '(,1,,7,)', 'the manual order keeps its details');

-- Both wrappers on a store with delivery methods.
select lives_ok($$select public.place_order_with_delivery(pg_temp.o('21'), '00000000-0000-4000-8000-000005000a05',
  'Buyer K', '+994500005000', 'Nizami 3', 10, 0, 10 + pg_temp.fee(), pg_temp.items(), 'Bakı', pg_temp.method(),
  null, pg_temp.fee(), null, '{"floor":"3"}')$$, 'an online order with a method and details is placed');
select is(pg_temp.details(pg_temp.o('21')), '(,,3,,)', 'the online wrapper passes the details');
select lives_ok($$select public.place_manual_order_with_delivery(pg_temp.o('22'), '00000000-0000-4000-8000-000005000a02',
  'phone', 'Phone K', '+994500005001', 'Nizami 4', 10, pg_temp.items(), 'Bakı', pg_temp.method(), null, null,
  pg_temp.fee(), '{"landmark":"Metro"}')$$, 'a manual order with a method and details is placed');
select is(pg_temp.details(pg_temp.o('22')), '(,,,,Metro)', 'the manual wrapper passes the details');

-- Review fix: a changed address or a move to pickup drops the old details; other edits keep them.
update public.orders set notes = 'call first' where id = pg_temp.o('11');
select is(pg_temp.details(pg_temp.o('11')), '(,1,,7,)', 'an edit that leaves the address keeps the details');
update public.orders set delivery_address = 'Füzuli 20' where id = pg_temp.o('11');
select is(pg_temp.details(pg_temp.o('11')), '(,,,,)', 'a changed address drops the old details');
update public.orders set is_pickup = true where id = pg_temp.o('01');
select is(pg_temp.details(pg_temp.o('01')), '(,,,,)', 'a move to pickup drops the details');

-- The copy function is internal.
select is(has_function_privilege('authenticated', 'public.apply_order_address(uuid, jsonb)', 'EXECUTE'), false,
  'a signed-in client may not write order details directly');
select is(has_function_privilege('store_api', 'public.apply_order_address(uuid, jsonb)', 'EXECUTE'), false,
  'nor may the API role outside the placement functions');

select * from finish();
rollback;

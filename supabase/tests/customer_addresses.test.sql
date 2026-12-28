-- #501 (docs/archive/design-notes/delivery-v2-phase-2.md §2, spec FR-20, BR-17, BR-18, BR-21, E-18, E-19): the address book,
-- its limits and defaults, the link from an order, and who may read it. Ids use the prefix
-- 00000000-0000-4000-8000-000005010. A buyer holds at most 3 pending orders (OR014), so orders use several buyers.
-- Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(55);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000005010a01', 'k501-a@example.invalid'),
  ('00000000-0000-4000-8000-000005010a02', 'k501-b@example.invalid'),
  ('00000000-0000-4000-8000-000005010a03', 'k501-c@example.invalid'),
  ('00000000-0000-4000-8000-000005010a04', 'k501-seller@example.invalid'),
  ('00000000-0000-4000-8000-000005010a05', 'k501-gift@example.invalid'),
  ('00000000-0000-4000-8000-000005010a06', 'k501-blank@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-000005010a04';
set local session_replication_role = origin;
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000005010b00', 'pgtap-k501', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-000005010b01', '00000000-0000-4000-8000-000005010b00', 'K501-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000005010b01', 1);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-000005010b01', 50, 'manual_adjustment');

create function pg_temp.u(p text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000005010a' || p)::uuid $$;
create function pg_temp.o(p text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000005010c' || p)::uuid $$;
create function pg_temp.save(p_user text, p_data jsonb, p_id uuid default null) returns uuid language sql as $$
  select public.save_customer_address(pg_temp.u(p_user), p_data, p_id) $$;
create function pg_temp.items() returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-000005010b00',
    'variant_id', '00000000-0000-4000-8000-000005010b01', 'quantity', 1, 'product_price_snapshot', 10,
    'product_title_snapshot', 'K', 'variant_title_snapshot', null, 'sku_snapshot', null, 'line_total', 10)) $$;
create function pg_temp.online(p_id uuid, p_user text, p_line text, p_address jsonb) returns uuid language sql as $$
  select public.place_order(p_id, pg_temp.u(p_user), 'Buyer', '+99450000501' || p_user, p_line,
    10, 0, 10, pg_temp.items(), null, null, null, p_address) $$;
create function pg_temp.book(p_user text) returns text language sql as $$
  select string_agg(coalesce(label, '-') || ':' || address_line || ':' || is_default, ', ' order by created_at, address_line)
  from public.customer_addresses where user_id = pg_temp.u(p_user) $$;
create function pg_temp.default_line(p_user text) returns text language sql as $$
  select address_line from public.customer_addresses where user_id = pg_temp.u(p_user) and is_default $$;

-- The book itself.
select has_table('public', 'customer_addresses', 'the address book exists');
select lives_ok($$select pg_temp.save('01', '{"label":" Ev ","city":"Bakı","address_line":" Nizami 3 ","floor":"5","entrance":""}')$$,
  'a first address is saved');
select is((select row(label, city, address_line, floor, entrance, is_default)::text from public.customer_addresses
  where user_id = pg_temp.u('01')), '(Ev,Bakı,"Nizami 3",5,,t)', 'trimmed, blanks are NULL, and the first address is the default');
select lives_ok($$select pg_temp.save('01', '{"label":"İş","address_line":"Füzuli 10"}')$$, 'a second address is saved');
select is(pg_temp.default_line('01'), 'Nizami 3', 'the second address does not take the default');
select lives_ok($$select pg_temp.save('01', '{"address_line":"Xətai 7","is_default":true}')$$, 'a third address asks to be the default');
select is(pg_temp.default_line('01'), 'Xətai 7', 'and becomes the only default');
select is((select count(*)::int from public.customer_addresses where user_id = pg_temp.u('01') and is_default), 1,
  'one default per account');

select throws_ok($$select pg_temp.save('01', jsonb_build_object('label', repeat('a', 41), 'address_line', 'X'))$$, '23514', null,
  'a label over 40 characters is refused');
select throws_ok($$select pg_temp.save('01', '{"city":"Paris","address_line":"X"}')$$, '23514', null,
  'a city outside the list is refused');
select throws_ok($$select pg_temp.save('02', '{"address_line":"Hack"}',
  (select id from public.customer_addresses where address_line = 'Füzuli 10'))$$, 'CA002', null,
  'another account cannot edit the address');
select lives_ok($$select pg_temp.save('01', '{"label":"İş","address_line":"Füzuli 12"}',
  (select id from public.customer_addresses where address_line = 'Füzuli 10'))$$, 'the owner edits it');
select is((select count(*)::int from public.customer_addresses where address_line = 'Füzuli 12'), 1, 'the edit is saved');

-- Delete: the default moves to the most recently used address (E-19).
update public.customer_addresses set last_used_at = now() - interval '1 day' where address_line = 'Nizami 3';
update public.customer_addresses set last_used_at = now() - interval '2 days' where address_line = 'Füzuli 12';
select throws_ok($$select public.delete_customer_address(pg_temp.u('02'),
  (select id from public.customer_addresses where address_line = 'Xətai 7'))$$, 'CA002', null,
  'another account cannot delete the address');
select lives_ok($$select public.delete_customer_address(pg_temp.u('01'),
  (select id from public.customer_addresses where address_line = 'Xətai 7'))$$, 'the owner deletes the default');
select is(pg_temp.default_line('01'), 'Nizami 3', 'the most recently used address becomes the default');

-- At most 10 per account.
select pg_temp.save('03', jsonb_build_object('address_line', 'Ünvan ' || n)) from generate_series(1, 10) n;
select throws_ok($$select pg_temp.save('03', '{"address_line":"Ünvan 11"}')$$, 'CA001', null, 'an 11th address is refused');

-- An order saves its address (BR-18) and does not duplicate it.
select lives_ok($$select pg_temp.online(pg_temp.o('01'), '02', 'Səməd Vurğun 5',
  '{"save":true,"label":"Ev","city":"Bakı","apartment":"12"}')$$, 'a first order with "save this address"');
select is(pg_temp.book('02'), 'Ev:Səməd Vurğun 5:true', 'saves it to the book as the default');
select is((select apartment from public.customer_addresses where user_id = pg_temp.u('02')), '12',
  'with the order''s details');
select is((select customer_address_id from public.orders where id = pg_temp.o('01')),
  (select id from public.customer_addresses where user_id = pg_temp.u('02')), 'and the order points to it');
select lives_ok($$select pg_temp.online(pg_temp.o('02'), '02', '  səməd   VURĞUN 5 ', '{"save":true,"city":"Bakı"}')$$,
  'the same address typed again');
select is((select count(*)::int from public.customer_addresses where user_id = pg_temp.u('02')), 1, 'is not saved twice');
select is((select customer_address_id from public.orders where id = pg_temp.o('02')),
  (select id from public.customer_addresses where user_id = pg_temp.u('02')), 'and the order points to the same address');

-- Picking a saved address, then deleting it (E-18).
select lives_ok($$select pg_temp.online(pg_temp.o('03'), '02', 'Səməd Vurğun 5', jsonb_build_object('customer_address_id',
  (select id from public.customer_addresses where user_id = pg_temp.u('02'))))$$, 'an order from a saved address');
select lives_ok($$select public.delete_customer_address(pg_temp.u('02'),
  (select id from public.customer_addresses where user_id = pg_temp.u('02')))$$, 'the customer deletes that address');
select is((select delivery_address from public.orders where id = pg_temp.o('03')), 'Səməd Vurğun 5',
  'the order keeps its own address');

-- A gift address is saved but never as the default (BR-21); a phone order saves nothing.
select lives_ok($$select pg_temp.online(pg_temp.o('11'), '05', 'Hədiyyə 1', '{"save":true,"gift":true,"label":"Hədiyyə"}')$$,
  'a first order, a gift, with "save this address"');
select is(pg_temp.book('05'), 'Hədiyyə:Hədiyyə 1:false', 'saves the gift address but not as the default');
select lives_ok($$select public.place_manual_order(pg_temp.o('21'), pg_temp.u('04'), 'phone', 'Phone', '+994500005019',
  'Telefon 1', 10, pg_temp.items(), pg_temp.u('01'), null, null, '{"save":true}')$$, 'a phone order with save');
select is((select count(*)::int from public.customer_addresses where address_line = 'Telefon 1'), 0,
  'does not write to the customer''s book');

-- A gift address cannot be made the default, and the next own address takes the default.
select throws_ok($$select public.set_default_customer_address(pg_temp.u('05'),
  (select id from public.customer_addresses where user_id = pg_temp.u('05')))$$, 'CA003', null,
  'a gift address is never made the default');
select lives_ok($$select pg_temp.online(pg_temp.o('12'), '05', 'Ev 5', '{"save":true}')$$, 'then an own address is saved');
select is(pg_temp.default_line('05'), 'Ev 5', 'and becomes the default');

-- A blank address with "save" still places the order and saves nothing.
select lives_ok($$select pg_temp.online(pg_temp.o('51'), '06', '   ', '{"save":true}')$$, 'a blank address with save');
select is((select count(*)::int from public.customer_addresses where user_id = pg_temp.u('06')), 0, 'saves nothing');

-- A full book: the order goes through, nothing is saved, the order points nowhere.
select lives_ok($$select pg_temp.online(pg_temp.o('31'), '03', 'Ünvan 99', '{"save":true}')$$, 'an order at 10 addresses');
select is((select count(*)::int from public.customer_addresses where user_id = pg_temp.u('03')), 10, 'saves nothing more');
select is((select customer_address_id from public.orders where id = pg_temp.o('31')), null, 'and the order is not linked');

-- A picked id that is not the customer's is ignored and the owner's address is not touched.
select lives_ok($$select pg_temp.online(pg_temp.o('32'), '03', 'Nizami 3', jsonb_build_object('customer_address_id',
  (select id from public.customer_addresses where address_line = 'Nizami 3')))$$, 'an order picking another account''s id');
select is((select customer_address_id from public.orders where id = pg_temp.o('32')), null, 'is not linked');
select ok((select last_used_at < now() - interval '1 hour' from public.customer_addresses where address_line = 'Nizami 3'),
  'and the other account''s address is not marked as used');

-- A picked own id links the order and marks the address as used.
select lives_ok($$select pg_temp.online(pg_temp.o('41'), '01', 'Füzuli 12', jsonb_build_object('customer_address_id',
  (select id from public.customer_addresses where address_line = 'Füzuli 12')))$$, 'an order picking an own address');
select is((select customer_address_id from public.orders where id = pg_temp.o('41')),
  (select id from public.customer_addresses where address_line = 'Füzuli 12'), 'is linked to it');
select is((select last_used_at from public.customer_addresses where address_line = 'Füzuli 12'), now(), 'which is marked as used');

-- An edit changes only the keys it names, and the linked order keeps its own copy.
select lives_ok($$select pg_temp.save('01', '{"floor":"9"}',
  (select id from public.customer_addresses where address_line = 'Füzuli 12'))$$, 'an edit of the floor alone');
select is((select row(label, address_line, floor)::text from public.customer_addresses
  where user_id = pg_temp.u('01') and address_line = 'Füzuli 12'), '(İş,"Füzuli 12",9)', 'keeps the label and the address');
select is((select row(delivery_address, floor)::text from public.orders where id = pg_temp.o('41')), '("Füzuli 12",)',
  'the linked order does not change');

-- The same address typed again takes the order's details and is marked as used.
select lives_ok($$select pg_temp.online(pg_temp.o('42'), '01', ' nizami  3', '{"save":true,"city":"Bakı","apartment":"7"}')$$,
  'an order with an address already in the book');
select is((select row(count(*), max(apartment), bool_and(last_used_at = now()))::text from public.customer_addresses
  where user_id = pg_temp.u('01') and address_line = 'Nizami 3'), '(1,7,t)', 'refreshes that address instead of adding one');

-- Setting the default directly.
select throws_ok($$select public.set_default_customer_address(pg_temp.u('02'),
  (select id from public.customer_addresses where address_line = 'Füzuli 12'))$$, 'CA002', null,
  'another account cannot set the default');
select lives_ok($$select public.set_default_customer_address(pg_temp.u('01'),
  (select id from public.customer_addresses where address_line = 'Füzuli 12'))$$, 'the owner sets the default');
select is(pg_temp.default_line('01'), 'Füzuli 12', 'and it is the only default');

-- Reads: only the owner (RLS); writes only through the functions.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000005010a03","role":"authenticated"}';
select is((select count(*)::int from public.customer_addresses), 10, 'a customer reads only their own addresses');
select throws_ok($$insert into public.customer_addresses (user_id, address_line)
  values ('00000000-0000-4000-8000-000005010a03', 'Direct')$$, '42501', null, 'and cannot write them directly');
reset role;

select * from finish();
rollback;

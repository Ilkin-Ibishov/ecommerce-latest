-- #504 (docs/archive/design-notes/delivery-v2-phase-2.md §2, spec 12.2 FR-21, FR-22): changing the delivery address after
-- ordering, the courier's pin fix, and the history of both. Ids use the prefix 00000000-0000-4000-8000-000005040.
-- Statuses are set directly (with triggers off) to reach each stage. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000005040a01', 'k504-owner@example.invalid'),
  ('00000000-0000-4000-8000-000005040a02', 'k504-seller@example.invalid'),
  ('00000000-0000-4000-8000-000005040a03', 'k504-courier@example.invalid'),
  ('00000000-0000-4000-8000-000005040a04', 'k504-courier2@example.invalid'),
  ('00000000-0000-4000-8000-000005040a05', 'k504-buyer@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000005040a01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-000005040a02';
update public.users set role = 'courier', store_role_id = null where id in ('00000000-0000-4000-8000-000005040a03', '00000000-0000-4000-8000-000005040a04');
set local session_replication_role = origin;
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000005040b00', 'pgtap-k504', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-000005040b01', '00000000-0000-4000-8000-000005040b00', 'K504-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000005040b01', 1);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-000005040b01', 50, 'manual_adjustment');

create function pg_temp.u(p text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000005040a' || p)::uuid $$;
create function pg_temp.o(p text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000005040c' || p)::uuid $$;
create function pg_temp.place(p text) returns uuid language sql as $$
  select public.place_order(pg_temp.o(p), pg_temp.u('05'), 'Buyer', '+994500005040', 'Nizami 3', 10, 0, 10,
    jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-000005040b00',
      'variant_id', '00000000-0000-4000-8000-000005040b01', 'quantity', 1, 'product_price_snapshot', 10,
      'product_title_snapshot', 'K', 'variant_title_snapshot', null, 'sku_snapshot', null, 'line_total', 10)),
    null, 0, null, '{"floor":"2","lat":40.4093,"lng":49.8671,"address_source":"pin"}') $$;
create function pg_temp.stage(p text, p_status text) returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  update public.orders set status = p_status::public.order_status, courier_id = pg_temp.u('03') where id = pg_temp.o(p);
  set local session_replication_role = origin;
end $$;
create function pg_temp.addr(p text) returns text language sql as $$
  select row(delivery_address, floor, landmark, delivery_lat, delivery_lng, address_source)::text
  from public.orders where id = pg_temp.o(p) $$;
create function pg_temp.changes(p text) returns int language sql as $$
  select count(*)::int from public.order_address_changes where order_id = pg_temp.o(p) $$;

-- The customer's saved address, which no change may touch.
select public.save_customer_address(pg_temp.u('05'), '{"address_line":"Nizami 3","floor":"2","lat":40.4093,"lng":49.8671}');
select pg_temp.place('01');
select pg_temp.place('02');
select pg_temp.place('03');

-- Before dispatch: a seller changes the address; a new text without a pin drops the old pin and details.
select is((public.change_order_address(pg_temp.o('01'), pg_temp.u('02'), '{"delivery_address":"Xətai 10","landmark":"Metro"}'))->>'changed',
  'true', 'a seller changes the address of a new order');
select is(pg_temp.addr('01'), '("Xətai 10",,Metro,,,text)', 'the old pin and floor go with the old address');
select is((select row(kind, reason, old_value->>'delivery_address', new_value->>'delivery_address', changed_by)::text
  from public.order_address_changes where order_id = pg_temp.o('01')),
  '(staff,,"Nizami 3","Xətai 10",00000000-0000-4000-8000-000005040a02)', 'the change is kept with the old and new values');
select ok((select address_changed_at is not null from public.orders where id = pg_temp.o('01')), 'and the order says when');
select lives_ok($$select public.change_order_address(pg_temp.o('01'), pg_temp.u('02'), '{"lat":40.41,"lng":49.86}')$$,
  'a pin alone can be set');
select is(pg_temp.addr('01'), '("Xətai 10",,Metro,40.410000,49.860000,pin)', 'and keeps the text and details');
select is((public.change_order_address(pg_temp.o('01'), pg_temp.u('02'), '{"delivery_address":" Xətai 10 "}'))->>'changed',
  'false', 'the same address again changes nothing');
select is(pg_temp.changes('01'), 2, 'and adds no history row');
select throws_ok($$select public.change_order_address(pg_temp.o('01'), pg_temp.u('02'), '{"lat":40.41}')$$, '22023', null,
  'half a pin is refused');
select throws_ok($$select public.change_order_address(pg_temp.o('01'), pg_temp.u('02'), '{"lat":null}')$$, '22023', null,
  'and so is half a clear');
select throws_ok($$select public.change_order_address('00000000-0000-4000-8000-000005040cff', pg_temp.u('02'), '{"delivery_address":"X"}')$$,
  'OR012', null, 'an unknown order is not found');
select throws_ok($$select public.change_order_address(pg_temp.o('01'), pg_temp.u('02'), '{"lat":48.85,"lng":2.35}')$$, '23514', null,
  'a pin abroad is refused');
select throws_ok($$select public.change_order_address(pg_temp.o('01'), pg_temp.u('05'), '{"delivery_address":"X"}')$$, 'RB001', null,
  'a customer cannot use it');

-- After dispatch: the owner only, with a reason.
select pg_temp.stage('02', 'shipped');
select throws_ok($$select public.change_order_address(pg_temp.o('02'), pg_temp.u('02'), '{"delivery_address":"Y"}', 'zəng')$$,
  'OR015', null, 'a seller cannot change a shipped order');
select throws_ok($$select public.change_order_address(pg_temp.o('02'), pg_temp.u('01'), '{"delivery_address":"Y"}', '  ')$$,
  'OR016', null, 'the owner needs a reason');
select is((public.change_order_address(pg_temp.o('02'), pg_temp.u('01'), '{"delivery_address":"Y"}', 'Müştəri zəng etdi'))->>'notify_courier',
  'true', 'the owner changes it with a reason, and the courier is to be told');
select is((select row(kind, reason)::text from public.order_address_changes where order_id = pg_temp.o('02')),
  '(owner,"Müştəri zəng etdi")', 'the history says the owner did it and why');

-- The courier's pin fix keeps the customer's pin in the history.
select pg_temp.stage('03', 'shipped');
select throws_ok($$select public.courier_fix_pin(pg_temp.o('03'), pg_temp.u('04'), 40.42, 49.85)$$, 'DL030', null,
  'another courier cannot fix the pin');
select lives_ok($$select public.courier_fix_pin(pg_temp.o('03'), pg_temp.u('03'), 40.4201234, 49.85)$$, 'the courier fixes the pin');
select is(pg_temp.addr('03'), '("Nizami 3",2,,40.420123,49.850000,courier_fix)', 'the order takes the courier''s point');
select is((select row(kind, old_value->>'lat', new_value->>'address_source')::text from public.order_address_changes
  where order_id = pg_temp.o('03')), '(courier,40.409300,courier_fix)', 'the customer''s pin stays in the history');

-- Finished and pickup orders are not changed.
select pg_temp.stage('03', 'delivered');
select throws_ok($$select public.change_order_address(pg_temp.o('03'), pg_temp.u('01'), '{"delivery_address":"Z"}', 'x')$$,
  'OR003', null, 'a delivered order keeps its address');
select throws_ok($$select public.courier_fix_pin(pg_temp.o('03'), pg_temp.u('03'), 40.42, 49.85)$$, 'OR003', null,
  'and its pin');
set local session_replication_role = replica;
update public.orders set is_pickup = true where id = pg_temp.o('01');
set local session_replication_role = origin;
select throws_ok($$select public.change_order_address(pg_temp.o('01'), pg_temp.u('02'), '{"delivery_address":"Z"}')$$, '22023', null,
  'a pickup order has no address to change');

select is((select row(address_line, floor, lat, lng)::text from public.customer_addresses where user_id = pg_temp.u('05')),
  '("Nizami 3",2,40.409300,49.867100)', 'the customer''s saved address is not changed');

-- Staff read the history; nobody writes it directly.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000005040a02","role":"authenticated"}';
select ok((select count(*) from public.order_address_changes where order_id = pg_temp.o('02')) = 1, 'a seller reads the history');
select throws_ok($$insert into public.order_address_changes (order_id, kind, old_value, new_value)
  values ('00000000-0000-4000-8000-000005040c02', 'staff', '{}', '{}')$$, '42501', null, 'and cannot write it');
reset role;

select * from finish();
rollback;

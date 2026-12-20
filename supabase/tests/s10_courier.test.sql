-- Slice S10 (docs/archive/tasks/s10-delivery.md AC 10-15): courier assignment, the courier's own steps and note, and a courier
-- who changes role. Ids use the prefix 00000000-0000-4000-8000-0000000012. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(23);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000120a01', 's10c-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000120a02', 's10c-seller@example.invalid'),
  ('00000000-0000-4000-8000-000000120a03', 's10c-buyer@example.invalid'),
  ('00000000-0000-4000-8000-000000120a04', 's10c-courier1@example.invalid'),
  ('00000000-0000-4000-8000-000000120a05', 's10c-courier2@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000120a01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-000000120a02';
update public.users set role = 'courier', store_role_id = null where id in ('00000000-0000-4000-8000-000000120a04', '00000000-0000-4000-8000-000000120a05');
set local session_replication_role = origin;
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000120b00', 'pgtap-s10-courier', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-000000120b01', '00000000-0000-4000-8000-000000120b00', 'S10C-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000000120b01', 1);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-000000120b01', 50, 'manual_adjustment');
select public.add_delivery_preset();
create function pg_temp.o(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000120c' || p_id)::uuid $$;
create function pg_temp.u(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000120a' || p_id)::uuid $$;
create function pg_temp.place(p_id uuid, p_method text, p_fee numeric) returns uuid language sql as $$
  select public.place_order_with_delivery(p_id, pg_temp.u('03'), 'Buyer', '+994500000120', 'Nizami 2', 10, 0, 10 + p_fee,
    jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-000000120b00',
      'variant_id', '00000000-0000-4000-8000-000000120b01', 'quantity', 1, 'product_price_snapshot', 10,
      'product_title_snapshot', 'S10', 'line_total', 10)),
    'Bakı', (select id from public.delivery_methods where name = p_method and store_id = public.default_store_id()), null, p_fee, null) $$;
create function pg_temp.st(p_id uuid, p_status text, p_actor text default '02') returns void language sql as $$
  select null::void from public.set_order_status(p_id, p_status::public.order_status, pg_temp.u(p_actor)) $$;
select pg_temp.place(pg_temp.o('01'), 'Bakı daxili', 5);
select pg_temp.place(pg_temp.o('02'), 'Mağazadan götürmə', 0);
select pg_temp.place(pg_temp.o('03'), 'Bakı daxili', 5);

-- AC10: assignment rules.
select throws_ok($$select public.assign_order_courier(pg_temp.o('01'), pg_temp.u('04'), pg_temp.u('02'))$$, 'DL022', null,
  'AC10 a pending order takes no courier yet');
select pg_temp.st(pg_temp.o('01'), 'phone_verified');
select throws_ok($$select public.assign_order_courier(pg_temp.o('01'), pg_temp.u('02'), pg_temp.u('02'))$$, 'DL020', null,
  'AC10 only a courier can carry an order');
-- #494: the courier is needed on the way out (shipped), not to be ready; self_delivery_test covers DL023 there.
select ok(not public.self_delivery_enabled(public.default_store_id()),
  '#494 in a store with a courier the owner and sellers deliver only if the owner turns it on (Q-10)');
select is(public.assign_order_courier(pg_temp.o('01'), pg_temp.u('04'), pg_temp.u('02')) - 'old_courier_id',
  jsonb_build_object('old_status', 'phone_verified', 'new_status', 'ready_for_dispatch', 'courier_id', pg_temp.u('04')),
  'AC10 the seller assigns a courier and the order moves on');
select is((select row(status, courier_id)::text from public.orders where id = pg_temp.o('01')),
  row('ready_for_dispatch', pg_temp.u('04'))::text, 'AC10 the order carries the courier');
select lives_ok($$select public.assign_order_courier(pg_temp.o('01'), pg_temp.u('05'), pg_temp.u('01'))$$, 'AC10 the courier may be changed');
select is((select courier_id from public.orders where id = pg_temp.o('01')), pg_temp.u('05'), 'AC10 the new courier has it');
select pg_temp.st(pg_temp.o('02'), 'phone_verified');
select throws_ok($$select public.assign_order_courier(pg_temp.o('02'), pg_temp.u('04'), pg_temp.u('02'))$$, 'DL021', null,
  'AC10 a pickup order takes no courier');
select lives_ok($$select pg_temp.st(pg_temp.o('02'), 'ready_for_dispatch')$$, 'AC10 a pickup order is marked ready without one');

-- AC12-13: the courier's own steps on their own orders.
select throws_ok($$select * from public.courier_set_order_status(pg_temp.o('01'), pg_temp.u('04'), 'shipped')$$, 'DL030', null,
  'AC13 a courier cannot move someone else''s order');
select throws_ok($$select * from public.courier_set_order_status(pg_temp.o('01'), pg_temp.u('05'), 'cancelled')$$, 'DL030', null,
  'AC13 a courier cannot cancel');
select is((select new_status from public.courier_set_order_status(pg_temp.o('01'), pg_temp.u('05'), 'shipped')), 'shipped',
  'AC13 the courier marks it on the way');
select lives_ok($$select public.set_order_courier_note(pg_temp.o('01'), pg_temp.u('05'), '  Ring at gate B  ')$$, 'AC13 the courier leaves a note');
select is((select courier_note from public.orders where id = pg_temp.o('01')), 'Ring at gate B', 'AC13 the note is trimmed');
select throws_ok($$select public.set_order_courier_note(pg_temp.o('01'), pg_temp.u('04'), 'x')$$, 'DL030', null,
  'AC13 not on someone else''s order');
select throws_ok($$select public.assign_order_courier(pg_temp.o('01'), pg_temp.u('04'), pg_temp.u('01'))$$, 'DL022', null,
  'AC10 a shipped order keeps its courier');
select is((select new_status from public.courier_set_order_status(pg_temp.o('01'), pg_temp.u('05'), 'delivered')), 'delivered',
  'AC13 the courier marks it delivered');

-- AC11: sellers' steps go through set_order_status (the API limits which ones).
select pg_temp.st(pg_temp.o('03'), 'phone_verified');
select public.assign_order_courier(pg_temp.o('03'), pg_temp.u('04'), pg_temp.u('02'));
select lives_ok($$select pg_temp.st(pg_temp.o('03'), 'shipped')$$, 'AC11 the seller can mark it on the way');

-- AC15: a courier who becomes a seller leaves their open orders; finished ones keep the name.
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = pg_temp.u('04');
select is((select courier_id from public.orders where id = pg_temp.o('03')), null, 'AC15 an open order loses the old courier');
select is((select courier_id from public.orders where id = pg_temp.o('01')), pg_temp.u('05'), 'AC15 another courier''s order is untouched');
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = pg_temp.u('05');
select is((select courier_id from public.orders where id = pg_temp.o('01')), pg_temp.u('05'), 'AC15 a delivered order keeps who carried it');
select ok(not has_function_privilege('authenticated', 'public.courier_set_order_status(uuid, uuid, public.order_status, jsonb)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.assign_order_courier(uuid, uuid, uuid)', 'EXECUTE'), 'only the API may call these');

-- Audit: a courier written straight to the row must still be a courier of this store.
select throws_ok($$update public.orders set courier_id = pg_temp.u('02') where id = pg_temp.o('03')$$, 'DL020', null,
  'a seller written as the courier straight to the row is refused');

select * from finish();
rollback;

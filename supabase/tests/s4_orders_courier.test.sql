-- Slice S4 WP1 (docs/archive/tasks/s4-stock-flows.md AC 6-9): units "with the courier" after a cancel at ready_for_dispatch,
-- a refusal at delivery or refused lines; receiving them back, marking them not returned and waiving what is owed.
-- Variant ids use the prefix 00000000-0000-4000-8000-000000042. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(53);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000042a01', 's4c-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000042a02', 's4c-seller@example.invalid'),
  ('00000000-0000-4000-8000-000000042a03', 's4c-buyer@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000042a01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-000000042a02';
set local session_replication_role = origin;
update public.site_settings set allow_negative_stock = false where store_id = '00000000-0000-4000-8000-000000000001';
insert into public.stores (id, slug) values ('00000000-0000-4000-8000-000000042e00', 'pgtap-s4-courier-b');

-- Tracked V6..V8 and a service variant V0 (042b10).
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000042b00', 'pgtap-s4-courier', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock) values
  ('00000000-0000-4000-8000-000000042b06', '00000000-0000-4000-8000-000000042b00', 'S4C-V6', 10, true, true),
  ('00000000-0000-4000-8000-000000042b07', '00000000-0000-4000-8000-000000042b00', 'S4C-V7', 10, false, true),
  ('00000000-0000-4000-8000-000000042b08', '00000000-0000-4000-8000-000000042b00', 'S4C-V8', 10, false, true),
  ('00000000-0000-4000-8000-000000042b10', '00000000-0000-4000-8000-000000042b00', 'S4C-V0', 3, false, false);
select public.set_opening_cost(v, 4, false) from unnest(array['00000000-0000-4000-8000-000000042b06',
  '00000000-0000-4000-8000-000000042b07', '00000000-0000-4000-8000-000000042b08']::uuid[]) v;
insert into public.stock_movements (variant_id, quantity_delta, reason) values
  ('00000000-0000-4000-8000-000000042b06', 3, 'opening_balance'), ('00000000-0000-4000-8000-000000042b07', 5, 'opening_balance'),
  ('00000000-0000-4000-8000-000000042b08', 3, 'opening_balance');

create function pg_temp.place(p_id uuid, p_lines jsonb) returns uuid language sql as $$
  select public.place_order(p_id, '00000000-0000-4000-8000-000000042a03', 'Buyer S4', '+994500000042', 'Baku',
    (select sum((l->>'t')::numeric) from jsonb_array_elements(p_lines) l), 0,
    (select sum((l->>'t')::numeric) from jsonb_array_elements(p_lines) l) + 5,
    (select jsonb_agg(jsonb_build_object('product_id', '00000000-0000-4000-8000-000000042b00', 'variant_id', l->>'v',
       'quantity', (l->>'q')::int, 'product_price_snapshot', 1, 'product_title_snapshot', 'S4 item', 'line_total', l->>'t'))
     from jsonb_array_elements(p_lines) l), null, 5, null) $$;
create function pg_temp.status(p_id uuid, p_status text, p_refused jsonb default null) returns void language sql as $$
  select null::void from public.set_order_status(p_id, p_status::public.order_status, '00000000-0000-4000-8000-000000042a01', p_refused) $$;
create function pg_temp.walk(p_id uuid, p_to text[]) returns void language plpgsql as $$
declare s text; begin foreach s in array p_to loop perform pg_temp.status(p_id, s); end loop; end $$;
create function pg_temp.item(p_order uuid, p_v uuid) returns uuid language sql as $$
  select id from public.order_items where order_id = p_order and variant_id = p_v $$;
create function pg_temp.bal(p_order uuid, p_v uuid) returns public.order_courier_balances language sql as $$
  select * from public.order_courier_balances where item_id = pg_temp.item(p_order, p_v) $$;
create function pg_temp.on_hand(p_v uuid) returns numeric language sql as $$
  select on_hand from public.product_variants where id = p_v $$;
create function pg_temp.moves(p_order uuid) returns integer language sql as $$
  select count(*)::int from public.stock_movements where reference_type = 'order' and reference_id = p_order::text $$;
create function pg_temp.events(p_order uuid, p_kind text) returns integer language sql as $$
  select coalesce(sum(quantity), 0)::int from public.order_courier_events where order_id = p_order and kind = p_kind $$;

select has_table('public', 'order_courier_events', 'courier events are recorded');
select has_view('public', 'order_courier_balances', 'each line has a courier balance');

-- AC6: a cancel at ready_for_dispatch and a refusal at delivery write no movement; every unit is with the courier.
select pg_temp.place('00000000-0000-4000-8000-000000042c06', '[{"v":"00000000-0000-4000-8000-000000042b06","q":2,"t":20},
  {"v":"00000000-0000-4000-8000-000000042b10","q":1,"t":3}]');
select pg_temp.walk('00000000-0000-4000-8000-000000042c06', array['phone_verified', 'ready_for_dispatch']);
select lives_ok($$select pg_temp.status('00000000-0000-4000-8000-000000042c06', 'cancelled')$$, 'AC6 cancel at ready_for_dispatch');
select is(pg_temp.moves('00000000-0000-4000-8000-000000042c06'), 1, 'AC6 only the assignment movement exists');
select is(pg_temp.events('00000000-0000-4000-8000-000000042c06', 'out'), 2, 'AC6 both units are with the courier');
select is((select count(*)::int from public.order_courier_events where item_id =
  pg_temp.item('00000000-0000-4000-8000-000000042c06', '00000000-0000-4000-8000-000000042b10')), 0, 'AC6 a service line has none');
select is((pg_temp.bal('00000000-0000-4000-8000-000000042c06', '00000000-0000-4000-8000-000000042b06')).outstanding_quantity, 2,
  'AC6 the balance shows 2 outstanding');
select pg_temp.place('00000000-0000-4000-8000-000000042c07', '[{"v":"00000000-0000-4000-8000-000000042b06","q":1,"t":10}]');
select pg_temp.walk('00000000-0000-4000-8000-000000042c07', array['phone_verified', 'ready_for_dispatch', 'shipped']);
select lives_ok($$select pg_temp.status('00000000-0000-4000-8000-000000042c07', 'refused_at_delivery')$$, 'AC6 refused at delivery');
select is(array[pg_temp.moves('00000000-0000-4000-8000-000000042c07'), pg_temp.events('00000000-0000-4000-8000-000000042c07', 'out')],
  array[1, 1], 'AC6 no movement at the refusal, one unit with the courier');
select is(pg_temp.on_hand('00000000-0000-4000-8000-000000042b06'), 0::numeric, 'AC6 on hand does not come back at the door');

-- AC7: receiving k units writes one customer_return of k at the line's kept cost; more than outstanding is refused.
select lives_ok($$select public.receive_courier_units(pg_temp.item('00000000-0000-4000-8000-000000042c06',
  '00000000-0000-4000-8000-000000042b06'), 1, '00000000-0000-4000-8000-000000042a02')$$, 'AC7 a seller receives 1 unit');
select is((select array_agg(quantity_delta) from public.stock_movements where reference_id = '00000000-0000-4000-8000-000000042c06'
  and reason = 'customer_return' and actor_id = '00000000-0000-4000-8000-000000042a02'), array[1]::numeric[],
  'AC7 one customer_return of 1 by the seller');
select is((select e.movement_id from public.order_courier_events e where e.order_id = '00000000-0000-4000-8000-000000042c06'
  and e.kind = 'received'), (select id from public.stock_movements where reference_id = '00000000-0000-4000-8000-000000042c06'
  and reason = 'customer_return'), 'AC7 the received event names its movement');
select is((select smc.unit_cost from public.stock_movements sm join public.stock_movement_costs smc on smc.movement_id = sm.id
  where sm.reference_id = '00000000-0000-4000-8000-000000042c06' and sm.reason = 'customer_return'), 4::numeric,
  'AC7 the unit comes back at the cost the line kept');
select is(pg_temp.on_hand('00000000-0000-4000-8000-000000042b06'), 1::numeric, 'AC7 on hand is 1');
select is((pg_temp.bal('00000000-0000-4000-8000-000000042c06', '00000000-0000-4000-8000-000000042b06')).outstanding_quantity, 1,
  'AC7 1 unit is still with the courier');
select throws_ok($$select public.receive_courier_units(pg_temp.item('00000000-0000-4000-8000-000000042c06',
  '00000000-0000-4000-8000-000000042b06'), 2, '00000000-0000-4000-8000-000000042a01')$$, 'ST072', null, 'AC7 receiving more is refused');
select throws_ok($$select public.receive_courier_units(pg_temp.item('00000000-0000-4000-8000-000000042c06',
  '00000000-0000-4000-8000-000000042b06'), 0, '00000000-0000-4000-8000-000000042a01')$$, 'ST018', null, 'AC7 receiving 0 is refused');

-- AC8: delivered with refused lines; those units are with the courier and nothing moves until they are received.
select pg_temp.place('00000000-0000-4000-8000-000000042c08', '[{"v":"00000000-0000-4000-8000-000000042b07","q":3,"t":30},
  {"v":"00000000-0000-4000-8000-000000042b10","q":1,"t":3}]');
select pg_temp.walk('00000000-0000-4000-8000-000000042c08', array['phone_verified', 'ready_for_dispatch']);
select throws_ok($$select pg_temp.status('00000000-0000-4000-8000-000000042c08', 'shipped', jsonb_build_array(jsonb_build_object(
  'item_id', pg_temp.item('00000000-0000-4000-8000-000000042c08', '00000000-0000-4000-8000-000000042b07'), 'quantity', 1)))$$,
  'ST071', null, 'AC8 refused lines only go with delivered');
select pg_temp.status('00000000-0000-4000-8000-000000042c08', 'shipped');
create function pg_temp.refuse(p_v uuid, p_q numeric, p_order uuid default '00000000-0000-4000-8000-000000042c08') returns jsonb
  language sql as $$ select jsonb_build_array(jsonb_build_object('item_id', pg_temp.item(p_order, p_v), 'quantity', p_q)) $$;
select throws_ok($$select pg_temp.status('00000000-0000-4000-8000-000000042c08', 'delivered',
  pg_temp.refuse('00000000-0000-4000-8000-000000042b07', 4))$$, 'ST071', null, 'AC8 more than the line is refused');
select throws_ok($$select pg_temp.status('00000000-0000-4000-8000-000000042c08', 'delivered',
  pg_temp.refuse('00000000-0000-4000-8000-000000042b07', 0))$$, 'ST071', null, 'AC8 zero is refused');
select throws_ok($$select pg_temp.status('00000000-0000-4000-8000-000000042c08', 'delivered',
  pg_temp.refuse('00000000-0000-4000-8000-000000042b07', 1.5))$$, 'ST071', null, 'AC8 a fraction is refused');
select throws_ok($$select pg_temp.status('00000000-0000-4000-8000-000000042c08', 'delivered',
  pg_temp.refuse('00000000-0000-4000-8000-000000042b10', 1))$$, 'ST071', null, 'AC8 a service line is refused');
select throws_ok($$select pg_temp.status('00000000-0000-4000-8000-000000042c08', 'delivered',
  pg_temp.refuse('00000000-0000-4000-8000-000000042b07', 1) || pg_temp.refuse('00000000-0000-4000-8000-000000042b07', 1))$$,
  'ST071', null, 'AC8 a repeated line is refused');
select throws_ok($$select pg_temp.status('00000000-0000-4000-8000-000000042c08', 'delivered',
  pg_temp.refuse('00000000-0000-4000-8000-000000042b06', 1, '00000000-0000-4000-8000-000000042c07'))$$, 'ST071', null,
  'AC8 a line of another order is refused');
select lives_ok($$select pg_temp.status('00000000-0000-4000-8000-000000042c08', 'delivered',
  pg_temp.refuse('00000000-0000-4000-8000-000000042b07', 1))$$, 'AC8 delivered with 1 unit refused');
select is((select status::text from public.orders where id = '00000000-0000-4000-8000-000000042c08'), 'delivered', 'AC8 delivered');
select is(array[pg_temp.events('00000000-0000-4000-8000-000000042c08', 'out'), pg_temp.moves('00000000-0000-4000-8000-000000042c08')],
  array[1, 1], 'AC8 1 unit with the courier and no movement for it');

-- AC9: not returned owes round(line_total x units / quantity, 2); the owner waives it with a note.
select pg_temp.place('00000000-0000-4000-8000-000000042c09', '[{"v":"00000000-0000-4000-8000-000000042b08","q":3,"t":10}]');
select pg_temp.walk('00000000-0000-4000-8000-000000042c09', array['phone_verified', 'ready_for_dispatch', 'cancelled']);
create temp table s4c_item as select pg_temp.item('00000000-0000-4000-8000-000000042c09', '00000000-0000-4000-8000-000000042b08') id;
select throws_ok($$select public.mark_courier_units_not_returned((select id from s4c_item), 1, '00000000-0000-4000-8000-000000042a02')$$,
  'RB001', null, 'AC9 a seller cannot mark units not returned');
select lives_ok($$select public.mark_courier_units_not_returned((select id from s4c_item), 1, '00000000-0000-4000-8000-000000042a01')$$,
  'AC9 the owner marks 1 unit not returned');
select is((select amount from public.order_courier_events where item_id = (select id from s4c_item) and kind = 'not_returned'),
  3.33::numeric, 'AC9 1 of 3 at 10.00 owes 3.33');
select is((select row(outstanding_quantity, owed_amount)::text from public.order_courier_balances where item_id = (select id from s4c_item)),
  '(2,3.33)', 'AC9 2 outstanding, 3.33 owed');
select throws_ok($$select public.mark_courier_units_not_returned((select id from s4c_item), 3, '00000000-0000-4000-8000-000000042a01')$$,
  'ST072', null, 'AC9 more than outstanding is refused');
select throws_ok($$select public.waive_courier_owed((select id from s4c_item), null, '00000000-0000-4000-8000-000000042a01')$$,
  'ST073', null, 'AC9 a waive needs a note');
select throws_ok($$select public.waive_courier_owed((select id from s4c_item), '   ', '00000000-0000-4000-8000-000000042a01')$$,
  'ST073', null, 'AC9 a blank note is no note');
select throws_ok($$select public.waive_courier_owed((select id from s4c_item), 'paid', '00000000-0000-4000-8000-000000042a02')$$,
  'RB001', null, 'AC9 a seller cannot waive');
select lives_ok($$select public.waive_courier_owed((select id from s4c_item), 'Courier paid it', '00000000-0000-4000-8000-000000042a01')$$,
  'AC9 the owner waives with a note');
select is((select row(owed_amount, waived_amount)::text from public.order_courier_balances where item_id = (select id from s4c_item)),
  '(0.00,3.33)', 'AC9 nothing is owed and 3.33 is waived');
select is((select row(note, actor_id, amount)::text from public.order_courier_events where item_id = (select id from s4c_item)
  and kind = 'waived'), '("Courier paid it",00000000-0000-4000-8000-000000042a01,3.33)', 'AC9 the note, the owner and the amount are kept');
select throws_ok($$select public.waive_courier_owed((select id from s4c_item), 'again', '00000000-0000-4000-8000-000000042a01')$$,
  'ST074', null, 'AC9 nothing left to waive');
select is(array[pg_temp.moves('00000000-0000-4000-8000-000000042c09'), pg_temp.on_hand('00000000-0000-4000-8000-000000042b08')::int],
  array[1, 0], 'AC9 marking and waiving move no stock');

-- The events are append-only, store-scoped and owner-readable; the functions check the store and the grants.
select throws_ok($$update public.order_courier_events set quantity = 9 where order_id = '00000000-0000-4000-8000-000000042c09'$$,
  'ST075', null, 'an event is never changed');
select throws_ok($$delete from public.order_courier_events where order_id = '00000000-0000-4000-8000-000000042c09'$$,
  'ST075', null, 'an event is never deleted');
select is(has_function_privilege('authenticated', 'public.receive_courier_units(uuid, integer, uuid)', 'EXECUTE'), false,
  'a signed-in client cannot receive units');
select is(has_function_privilege('store_api', 'public.waive_courier_owed(uuid, text, uuid)', 'EXECUTE'), true, 'the API can waive');
set local role store_api;
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000042e00"}';
select is((select count(*)::int from public.order_courier_events), 0, 'another store sees no courier events');
select is((select count(*)::int from public.order_courier_balances), 0, 'nor their balances');
select throws_ok($$select public.receive_courier_units((select id from s4c_item), 1, '00000000-0000-4000-8000-000000042a01')$$,
  '42501', null, 'another store cannot receive this store''s units');
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}';
select ok((select count(*) from public.order_courier_events) > 0, 'the store sees its own events');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000042a02"}';
select is((select count(*)::int from public.order_courier_events), 0, 'a seller''s token reads no events');
set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000042a01"}';
select ok((select count(*) from public.order_courier_events) > 0, 'the owner''s token reads them');
reset role;
reset request.jwt.claims;

select is_empty($$select pv.id from public.product_variants pv where pv.id::text like '00000000-0000-4000-8000-000000042b%'
  and pv.on_hand <> coalesce((select sum(quantity_delta) from public.stock_movements sm where sm.variant_id = pv.id), 0)$$,
  'on hand equals the ledger');
-- verify_stock_integrity runs as store_api and reads one store: check under the default store's claims (S4 AC 25).
create function pg_temp.integrity_rows(p_prefix text) returns integer language plpgsql as $$
declare v_old text := current_setting('request.jwt.claims', true); v_n integer;
begin
  perform set_config('request.jwt.claims', '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}', true);
  select count(*)::int into v_n from public.verify_stock_integrity() i where i.variant_id::text like p_prefix || '%';
  perform set_config('request.jwt.claims', coalesce(v_old, ''), true);
  return v_n;
end $$;
select is(pg_temp.integrity_rows('00000000-0000-4000-8000-000000042b'), 0, 'the stock integrity check finds nothing');

select * from finish();
rollback;

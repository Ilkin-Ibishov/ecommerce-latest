-- #493 (docs/archive/design-notes/delivery-v2-phase-1.md §2, spec §4.2): order status model v2. Every move of the state machine,
-- allowed and refused, for a delivery order and a pickup order; the store's preparing step; the stock steps around a
-- failed attempt; preparing in the held-stock readers. Ids use the prefix 00000000-0000-4000-8000-000000493. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000493a01', 'v2-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000493a02', 'v2-buyer@example.invalid'),
  ('00000000-0000-4000-8000-000000493a03', 'v2-courier@example.invalid'),
  ('00000000-0000-4000-8000-000000493a04', 'v2-buyer2@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000493a01';
update public.users set role = 'courier', store_role_id = null where id = '00000000-0000-4000-8000-000000493a03';
set local session_replication_role = origin;
create function pg_temp.u(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000493a' || p_id)::uuid $$;

-- 1. The enum: the old value is gone, the two new ones sit in road order.
select is(enum_range(null::public.order_status)::text[],
  array['pending', 'phone_verified', 'preparing', 'ready_for_dispatch', 'shipped', 'delivery_failed', 'delivered',
        'refused_at_delivery', 'cancelled'],
  'order_status: courier_assigned is renamed ready_for_dispatch, preparing and delivery_failed are added');

-- 2. The matrix: one order with no lines for every (from, to, pickup); a fee of 0 and a courier on delivery orders, so
-- only the state machine decides. Triggers are off for the insert, so the carrier (#494) is written with the courier.
-- Each move runs in its own subtransaction.
create temp table v2_moves (from_status text, to_status text, pickup boolean, outcome text);
set local session_replication_role = replica;
insert into public.orders (id, user_id, status, subtotal_azn, discount_azn, delivery_fee_azn, total_azn, customer_name,
  customer_phone, delivery_address, is_pickup, courier_id, carrier_user_id)
select gen_random_uuid(), pg_temp.u('02'), f::public.order_status, 0, 0, 0, 0, 'V2 ' || f || ' ' || t, '+994500004930',
  'Baku', p, case when p then null else pg_temp.u('03') end, case when p then null else pg_temp.u('03') end
from unnest(enum_range(null::public.order_status)::text[]) f
cross join unnest(enum_range(null::public.order_status)::text[]) t
cross join (values (false), (true)) k(p);
set local session_replication_role = origin;

do $$
declare
  r record;
  v_from text;
  v_to text;
begin
  for r in select o.id, o.status::text as st, o.is_pickup, o.customer_name from public.orders o
           where o.customer_name like 'V2 %' loop
    v_from := split_part(r.customer_name, ' ', 2);
    v_to := split_part(r.customer_name, ' ', 3);
    begin
      -- #496: moves into and out of delivery_failed go through their own steps (DL032); the matrix checks the state
      -- machine itself, so it lets them through the way those steps do.
      perform set_config('app.delivery_step_order', r.id::text, true);
      -- #497: a cancel on the way needs its reason; the matrix gives one to every move.
      perform set_config('app.cancel_order', r.id::text, true);
      perform set_config('app.cancel_reason', 'matrix', true);
      perform public.set_order_status(r.id, v_to::public.order_status, pg_temp.u('01'));
      insert into v2_moves values (v_from, v_to, r.is_pickup, 'ok');
    exception when others then
      insert into v2_moves values (v_from, v_to, r.is_pickup, sqlstate);
    end;
  end loop;
end;
$$;

select is((select count(*)::int from v2_moves), 162, 'the matrix tried every move for both kinds');
select set_eq(
  $$select from_status, to_status from v2_moves where not pickup and outcome = 'ok'$$,
  $$values ('pending', 'phone_verified'), ('pending', 'cancelled'),
           ('phone_verified', 'ready_for_dispatch'), ('phone_verified', 'cancelled'),
           ('preparing', 'ready_for_dispatch'), ('preparing', 'cancelled'),
           ('ready_for_dispatch', 'shipped'), ('ready_for_dispatch', 'cancelled'),
           ('shipped', 'delivered'), ('shipped', 'refused_at_delivery'), ('shipped', 'delivery_failed'),
           ('shipped', 'cancelled'),
           ('delivery_failed', 'ready_for_dispatch'), ('delivery_failed', 'cancelled')$$,
  'a delivery order makes exactly the moves of spec §4.2 (preparing step off)');
select set_eq(
  $$select from_status, to_status from v2_moves where pickup and outcome = 'ok'$$,
  $$values ('pending', 'phone_verified'), ('pending', 'cancelled'),
           ('phone_verified', 'ready_for_dispatch'), ('phone_verified', 'cancelled'),
           ('preparing', 'ready_for_dispatch'), ('preparing', 'cancelled'),
           ('ready_for_dispatch', 'delivered'), ('ready_for_dispatch', 'cancelled'),
           ('shipped', 'delivered'), ('shipped', 'refused_at_delivery'), ('shipped', 'cancelled'),
           ('delivery_failed', 'ready_for_dispatch'), ('delivery_failed', 'cancelled')$$,
  'a pickup order goes from ready_for_dispatch straight to delivered, is never shipped, and one shipped before #493 still finishes');
select is((select count(*)::int from v2_moves where outcome not in ('ok', 'ST052')), 0,
  'every refused move is refused as an invalid transition (ST052), nothing else');
select is((select count(*)::int from v2_moves where from_status = to_status and outcome = 'ok'), 0,
  'no status moves to itself');

-- 3. The preparing step follows the store setting delivery_preparing_step (off when unset).
insert into public.orders (id, user_id, status, subtotal_azn, discount_azn, delivery_fee_azn, total_azn, customer_name,
  customer_phone, delivery_address, courier_id) values
  ('00000000-0000-4000-8000-000000493c01', pg_temp.u('02'), 'phone_verified', 0, 0, 0, 0, 'Prep', '+994500004931', 'Baku', pg_temp.u('03')),
  ('00000000-0000-4000-8000-000000493c02', pg_temp.u('02'), 'phone_verified', 0, 0, 0, 0, 'Prep', '+994500004932', 'Baku', pg_temp.u('03'));
insert into public.store_settings (key, value) values ('delivery_preparing_step', 'false');
select throws_ok($$select public.set_order_status('00000000-0000-4000-8000-000000493c01', 'preparing', '00000000-0000-4000-8000-000000493a01')$$,
  'ST052', null, 'with the preparing step off, phone_verified does not go to preparing');
update public.store_settings set value = 'true' where key = 'delivery_preparing_step';
select results_eq($$select old_status, new_status from public.set_order_status('00000000-0000-4000-8000-000000493c01', 'preparing', '00000000-0000-4000-8000-000000493a01')$$,
  $$values ('phone_verified'::text, 'preparing'::text)$$, 'with the step on, phone_verified goes to preparing');
select lives_ok($$select public.set_order_status('00000000-0000-4000-8000-000000493c02', 'ready_for_dispatch', '00000000-0000-4000-8000-000000493a01')$$,
  'with the step on, phone_verified may still go straight to ready_for_dispatch');
select lives_ok($$select public.set_order_status('00000000-0000-4000-8000-000000493c01', 'ready_for_dispatch', '00000000-0000-4000-8000-000000493a01')$$,
  'preparing goes to ready_for_dispatch');

-- 4. Stock around a failed attempt: an order placed with one tracked unit, handed to the courier, shipped, failed.
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000493b00', 'pgtap-493-v2', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-000000493b01', '00000000-0000-4000-8000-000000493b00', 'V2-493', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000000493b01', 1);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-000000493b01', 20, 'manual_adjustment');
select public.add_delivery_preset();
create function pg_temp.place(p_id uuid) returns uuid language sql as $$
  -- A second buyer: the matrix left the first one with many pending orders (OR014 caps pending at 3).
  select public.place_order_with_delivery(p_id, pg_temp.u('04'), 'Buyer', '+994500004933', 'Nizami 9', 10, 0, 15,
    jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-000000493b00',
      'variant_id', '00000000-0000-4000-8000-000000493b01', 'quantity', 1, 'product_price_snapshot', 10,
      'product_title_snapshot', 'V2', 'line_total', 10)),
    'Bakı', (select id from public.delivery_methods where name = 'Bakı daxili' and store_id = public.default_store_id()),
    null, 5, null) $$;
create function pg_temp.on_hand() returns numeric language sql as $$
  select on_hand from public.product_variants where id = '00000000-0000-4000-8000-000000493b01' $$;
select pg_temp.place('00000000-0000-4000-8000-000000493c10');
select public.set_order_status('00000000-0000-4000-8000-000000493c10', 'phone_verified', pg_temp.u('01'));
select is((select count(*)::int from public.order_aged_holds where id = '00000000-0000-4000-8000-000000493c10'), 1,
  'a confirmed order with held stock is listed in order_aged_holds');
-- preparing still holds the stock: the aged-holds list keeps it and the integrity check finds nothing wrong.
select public.set_order_status('00000000-0000-4000-8000-000000493c10', 'preparing', pg_temp.u('01'));
select is((select count(*)::int from public.order_aged_holds where id = '00000000-0000-4000-8000-000000493c10'), 1,
  'an order in preparing still holds its stock and stays in order_aged_holds');
-- verify_stock_integrity runs as store_api and reads one store: check under the default store's claims (S4 AC 25).
create function pg_temp.hold_findings() returns integer language plpgsql as $$
declare v_old text := current_setting('request.jwt.claims', true); v_n integer;
begin
  perform set_config('request.jwt.claims', '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}', true);
  select count(*)::int into v_n from public.verify_stock_integrity() i
  where i.check_name = 'order_hold_past_phone_verified' and i.details like '%000000493c10%';
  perform set_config('request.jwt.claims', coalesce(v_old, ''), true);
  return v_n;
end $$;
select is(pg_temp.hold_findings(), 0, 'verify_stock_integrity accepts an active hold on an order in preparing');
select public.assign_order_courier('00000000-0000-4000-8000-000000493c10', pg_temp.u('03'), pg_temp.u('01'));
select is((select status::text from public.orders where id = '00000000-0000-4000-8000-000000493c10'), 'ready_for_dispatch',
  'assigning a courier to an order in preparing makes it ready_for_dispatch');
create temp table v2_stock as select pg_temp.on_hand() as after_ready,
  (select count(*) from public.stock_movements where reference_id = '00000000-0000-4000-8000-000000493c10') as moves;
select public.set_order_status('00000000-0000-4000-8000-000000493c10', 'shipped', pg_temp.u('01'));
select public.record_delivery_attempt('00000000-0000-4000-8000-000000493c10', 'not_home', pg_temp.u('01'), null, null);
select lives_ok($$select public.assign_order_courier('00000000-0000-4000-8000-000000493c10', '00000000-0000-4000-8000-000000493a03', '00000000-0000-4000-8000-000000493a01')$$,
  'the courier can be set again before a redelivery');
select public.redeliver_order('00000000-0000-4000-8000-000000493c10', pg_temp.u('01'));
select is(row(pg_temp.on_hand(), (select count(*) from public.stock_movements where reference_id = '00000000-0000-4000-8000-000000493c10'))::text,
  (select row(after_ready, moves)::text from v2_stock),
  'going back to ready_for_dispatch after a failed attempt takes no stock again');
select is((select count(*)::int from public.order_status_history where order_id = '00000000-0000-4000-8000-000000493c10'
           and new_status in ('preparing', 'ready_for_dispatch', 'shipped', 'delivery_failed')), 5,
  'the history records preparing, both ready steps, shipped and the failed attempt');

-- 5. Cancelling before the goods leave: from preparing the hold is released and nothing is recorded with the courier.
select pg_temp.place('00000000-0000-4000-8000-000000493c11');
select public.set_order_status('00000000-0000-4000-8000-000000493c11', 'phone_verified', pg_temp.u('01'));
select public.set_order_status('00000000-0000-4000-8000-000000493c11', 'preparing', pg_temp.u('01'));
select public.set_order_status('00000000-0000-4000-8000-000000493c11', 'cancelled', pg_temp.u('01'));
select is((select count(*)::int from public.reservations r join public.order_items oi on oi.id = r.order_item_id
           where oi.order_id = '00000000-0000-4000-8000-000000493c11' and r.status = 'active'), 0,
  'cancelling from preparing releases the order''s hold');
select is((select count(*)::int from public.order_courier_events where order_id = '00000000-0000-4000-8000-000000493c11'), 0,
  'cancelling from preparing records nothing with the courier: the goods never left the shelf');

-- 6. Cancelling after a failed attempt: the goods are with the courier, so they are recorded as coming back.
select pg_temp.place('00000000-0000-4000-8000-000000493c12');
select public.set_order_status('00000000-0000-4000-8000-000000493c12', 'phone_verified', pg_temp.u('01'));
select public.assign_order_courier('00000000-0000-4000-8000-000000493c12', pg_temp.u('03'), pg_temp.u('01'));
select public.set_order_status('00000000-0000-4000-8000-000000493c12', 'shipped', pg_temp.u('01'));
select public.record_delivery_attempt('00000000-0000-4000-8000-000000493c12', 'no_answer', pg_temp.u('01'), null, null);
create temp table v2_failed as
  select count(*) as events from public.order_courier_events where order_id = '00000000-0000-4000-8000-000000493c12';
select public.cancel_failed_delivery('00000000-0000-4000-8000-000000493c12', 'customer', pg_temp.u('01'), null);
select ok((select count(*) from public.order_courier_events where order_id = '00000000-0000-4000-8000-000000493c12')
          > (select events from v2_failed),
  'cancelling after a failed attempt records the goods the courier holds');

-- 7. A raised total in preparing waits for the customer's yes, as in phone_verified: no courier before it.
insert into public.orders (id, user_id, status, subtotal_azn, discount_azn, delivery_fee_azn, total_azn, customer_name,
  customer_phone, delivery_address, courier_id) values
  ('00000000-0000-4000-8000-000000493c13', pg_temp.u('02'), 'phone_verified', 50, 0, 5, 55, 'Fee', '+994500004934', 'Baku', pg_temp.u('03'));
select public.set_order_status('00000000-0000-4000-8000-000000493c13', 'preparing', pg_temp.u('01'));
select null::void from public.set_order_delivery_fee(pg_temp.u('01'), '00000000-0000-4000-8000-000000493c13', 15);
select is((select confirmed_total from public.orders where id = '00000000-0000-4000-8000-000000493c13'), 55.00::numeric(10,2),
  'a fee raised in preparing keeps the total the customer agreed to');
select throws_ok($$select public.set_order_status('00000000-0000-4000-8000-000000493c13', 'ready_for_dispatch', '00000000-0000-4000-8000-000000493a01')$$,
  'OR008', null, 'and the order is not ready for a courier until the customer says yes');

select * from finish();
rollback;

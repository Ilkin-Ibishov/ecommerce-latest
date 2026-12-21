-- #566: the "orders left without stock" warning (#441) reads order_hold_queue in the browser. Under RBAC v1 a
-- Stockkeeper (stock.view, no orders.view or counter.view) read no reservations, and a Cashier (counter.view, no
-- orders.view) read holds without their order, so the warning named nothing. The queue now reads through
-- private.order_hold_queue_rows() for any holder of stock.view, counter.view or orders.view, in their own store only,
-- while the order tables stay closed to them. Ids use the prefix 00000000-0000-4000-8000-000000566. Every row is
-- rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000566a01', 'k566-stock@example.invalid'),
  ('00000000-0000-4000-8000-000000566a02', 'k566-cashier@example.invalid'),
  ('00000000-0000-4000-8000-000000566a03', 'k566-marketer@example.invalid'),
  ('00000000-0000-4000-8000-000000566a04', 'k566-seller@example.invalid'),
  ('00000000-0000-4000-8000-000000566a05', 'k566-buyer@example.invalid'),
  ('00000000-0000-4000-8000-000000566a06', 'k566-owner@example.invalid');

-- The default store's owner: the existing one, or this test's.
select set_config('k566.owner', coalesce((select id::text from public.users where role = 'admin'
  and store_id = public.default_store_id() limit 1), '00000000-0000-4000-8000-000000566a06'), true);
select public.set_user_role(current_setting('k566.owner')::uuid, current_setting('k566.owner')::uuid, 'admin');
update public.site_settings set allow_negative_stock = false where store_id = '00000000-0000-4000-8000-000000000001';

-- Store roles copied from their templates, and the people on them (the Seller is on the default role).
select set_config('k566.stock_role', public.create_store_role(current_setting('k566.owner')::uuid,
  'k566 Stockkeeper', null, 'stockkeeper', null)::text, true);
select set_config('k566.cashier_role', public.create_store_role(current_setting('k566.owner')::uuid,
  'k566 Cashier', null, 'cashier', null)::text, true);
select set_config('k566.marketer_role', public.create_store_role(current_setting('k566.owner')::uuid,
  'k566 Marketer', null, 'marketer', null)::text, true);
select public.set_user_role(current_setting('k566.owner')::uuid, '00000000-0000-4000-8000-000000566a01', 'staff',
  current_setting('k566.stock_role')::uuid);
select public.set_user_role(current_setting('k566.owner')::uuid, '00000000-0000-4000-8000-000000566a02', 'staff',
  current_setting('k566.cashier_role')::uuid);
select public.set_user_role(current_setting('k566.owner')::uuid, '00000000-0000-4000-8000-000000566a03', 'staff',
  current_setting('k566.marketer_role')::uuid);
select public.set_user_role(current_setting('k566.owner')::uuid, '00000000-0000-4000-8000-000000566a04', 'staff');

-- V1: order A (placed first) holds 2, order B (placed later) holds 2, then a write-off of 1 takes on hand from 4 to
-- 3. A is covered, B is short 1.
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000566b00', 'pgtap-k566', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-000000566b01', '00000000-0000-4000-8000-000000566b00', 'K566-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000000566b01', 1);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-000000566b01', 4, 'manual_adjustment');

create function pg_temp.place(p_id uuid, p_qty int, p_at timestamptz) returns uuid language plpgsql as $$
begin
  perform public.place_order(p_id, '00000000-0000-4000-8000-000000566a05', 'Buyer K566',
    '+994500000566', 'Baku',
    p_qty * 10, 0, p_qty * 10 + 5,
    jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-000000566b00',
      'variant_id', '00000000-0000-4000-8000-000000566b01',
      'quantity', p_qty, 'product_price_snapshot', 10, 'product_title_snapshot', 'K566 item', 'variant_title_snapshot', null,
      'sku_snapshot', null, 'line_total', p_qty * 10)), null, 5, null);
  set local session_replication_role = replica;
  update public.orders set created_at = p_at where id = p_id;
  set local session_replication_role = origin;
  perform public.set_order_status(p_id, 'phone_verified', current_setting('k566.owner')::uuid);
  return p_id;
end $$;
select pg_temp.place('00000000-0000-4000-8000-000000566c0a', 2, now() - interval '2 hours');
select pg_temp.place('00000000-0000-4000-8000-000000566c0b', 2, now() - interval '1 hour');
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-000000566b01', -1, 'manual_adjustment');
-- The holds' own times say the opposite of the orders' times. Read without the orders (the Cashier's case before
-- #566), the queue fell back to the hold times and put order B first.
set local session_replication_role = replica;
update public.reservations r set created_at = now() + interval '1 hour' from public.order_items oi
where oi.id = r.order_item_id and oi.order_id = '00000000-0000-4000-8000-000000566c0a';
update public.reservations r set created_at = now() - interval '5 hours' from public.order_items oi
where oi.id = r.order_item_id and oi.order_id = '00000000-0000-4000-8000-000000566c0b';
set local session_replication_role = origin;

-- Another store with a held variant of its own, written as the table owner.
set local session_replication_role = replica;
insert into public.stores (id, slug) values ('00000000-0000-4000-8000-000000566f00', 'pgtap-k566-b');
insert into public.products (id, slug, price, store_id)
values ('00000000-0000-4000-8000-000000566f01', 'pgtap-k566-b', 10, '00000000-0000-4000-8000-000000566f00');
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock, on_hand, store_id)
values ('00000000-0000-4000-8000-000000566f02', '00000000-0000-4000-8000-000000566f01', 'K566-B', 10, true, true, 1,
        '00000000-0000-4000-8000-000000566f00');
insert into public.reservations (reservation_number, variant_id, quantity, customer_name, customer_phone, agreed_price,
                                 created_by, store_id)
values ('K566-B-1', '00000000-0000-4000-8000-000000566f02', 1, 'Other store', '+994500000567', 10,
        current_setting('k566.owner')::uuid, '00000000-0000-4000-8000-000000566f00');
set local session_replication_role = origin;

-- What the warning reads, as the current session.
create function pg_temp.q_rows() returns bigint language sql as
  $$ select count(*) from public.order_hold_queue q where q.variant_id = '00000000-0000-4000-8000-000000566b01' $$;
create function pg_temp.q_rows_with_order() returns bigint language sql as
  $$ select count(*) from public.order_hold_queue q
     where q.variant_id = '00000000-0000-4000-8000-000000566b01' and q.order_id is not null $$;
create function pg_temp.q_before(p_order uuid) returns numeric language sql as
  $$ select q.held_before from public.order_hold_queue q where q.order_id = p_order $$;
create function pg_temp.q_short(p_order uuid) returns numeric language sql as
  $$ select sum(q.quantity - least(q.quantity, greatest(q.on_hand - q.held_before, 0)))
     from public.order_hold_queue q where q.order_id = p_order $$;
create function pg_temp.q_other_store() returns bigint language sql as
  $$ select count(*) from public.order_hold_queue q where q.variant_id = '00000000-0000-4000-8000-000000566f02' $$;
create function pg_temp.orders_read() returns bigint language sql as
  $$ select count(*) from public.orders where id::text like '00000000-0000-4000-8000-000000566c0%' $$;
create function pg_temp.reservations_read() returns bigint language sql as
  $$ select count(*) from public.reservations where variant_id = '00000000-0000-4000-8000-000000566b01' $$;
grant execute on function pg_temp.q_rows(), pg_temp.q_rows_with_order(), pg_temp.q_before(uuid),
  pg_temp.q_short(uuid), pg_temp.q_other_store(), pg_temp.orders_read(), pg_temp.reservations_read()
  to authenticated;

-- 1. Fixture: the other store's hold is active on a tracked variant, so only the store filter keeps it out.
select is((select count(*)::int from public.reservations r join public.product_variants pv on pv.id = r.variant_id
  where r.variant_id = '00000000-0000-4000-8000-000000566f02' and r.status = 'active' and pv.track_stock), 1,
  'fixture: the other store holds 1 unit of a tracked variant');

-- 2-4. The read helper is a definer function no client but staff may run, tagged with the keys it checks.
select is((select p.prosecdef from pg_proc p where p.oid = 'private.order_hold_queue_rows()'::regprocedure), true,
  'the queue reads through a SECURITY DEFINER helper');
select is(obj_description('private.order_hold_queue_rows()'::regprocedure, 'pg_proc'),
  'perm:counter.view|orders.view|stock.view', 'the helper names the keys it checks');
select is(has_function_privilege('anon', 'private.order_hold_queue_rows()', 'EXECUTE'), false,
  'anon may not run the helper');

set local role authenticated;

-- 5-11. The Stockkeeper: the warning names both orders in the right order; the order tables stay closed.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000566a01","role":"authenticated"}';
select ok(public.has_my_permission('stock.view') and not public.has_my_permission('orders.view')
  and not public.has_my_permission('counter.view'), 'fixture: the Stockkeeper has stock.view only of the three');
select is(pg_temp.q_rows_with_order(), 2::bigint, 'the Stockkeeper reads both holds with their orders');
select is(pg_temp.q_before('00000000-0000-4000-8000-000000566c0a'), 0::numeric, 'order A, placed first, is first');
select is(pg_temp.q_short('00000000-0000-4000-8000-000000566c0b'), 1::numeric, 'order B is short 1 of its 2');
select is(pg_temp.q_other_store(), 0::bigint, 'another store''s holds stay out of the Stockkeeper''s queue');
select is(pg_temp.orders_read(), 0::bigint, 'the Stockkeeper still reads no orders');
select is(pg_temp.reservations_read(), 0::bigint, 'and no reservations directly');

-- 12-16. The Cashier: holds come with their order and the order's placement time decides the queue.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000566a02","role":"authenticated"}';
select ok(public.has_my_permission('counter.view') and not public.has_my_permission('orders.view'),
  'fixture: the Cashier has counter.view and no orders.view');
select is(pg_temp.q_rows_with_order(), 2::bigint, 'the Cashier reads both holds with their orders');
select is(pg_temp.q_before('00000000-0000-4000-8000-000000566c0b'), 2::numeric,
  'order A''s 2 units are ahead of order B, though B''s hold is older');
select is(pg_temp.q_short('00000000-0000-4000-8000-000000566c0b'), 1::numeric, 'so order B is the short one');
select is(pg_temp.orders_read(), 0::bigint, 'the Cashier still reads no orders');

-- 17-19. The Marketer holds none of the three keys and reads nothing.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000566a03","role":"authenticated"}';
select ok(not public.has_my_permission('stock.view') and not public.has_my_permission('counter.view')
  and not public.has_my_permission('orders.view'), 'fixture: the Marketer has none of the three keys');
select is(pg_temp.q_rows(), 0::bigint, 'the Marketer reads no holds');
-- Claims with no role are not a server caller.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000566a03"}';
select is(pg_temp.q_rows(), 0::bigint, 'claims without a role read no holds');

-- 20. A customer reads no holds.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000566a05","role":"authenticated"}';
select is(pg_temp.q_rows(), 0::bigint, 'a customer reads no holds');

-- 21-22. The Seller (orders.view) still sees the badge count on the order list.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000566a04","role":"authenticated"}';
select is((select m.short_units from public.order_marks m where m.order_id = '00000000-0000-4000-8000-000000566c0b'),
  1, 'the Seller sees order B short 1 on the order list');
select is((select m.short_units from public.order_marks m where m.order_id = '00000000-0000-4000-8000-000000566c0a'),
  0, 'and order A covered');

-- 23-24. The owner reads the whole queue of their store only.
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', current_setting('k566.owner')), true);
select is(pg_temp.q_rows_with_order(), 2::bigint, 'the owner reads both holds');
select is(pg_temp.q_other_store(), 0::bigint, 'and not another store''s');

reset role;
select * from finish();
rollback;

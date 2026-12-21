-- A delivery order with no delivery method needs a courier to go on the way (shipped, #494; was ready_for_dispatch) when its
-- store has couriers (DL023).
-- A store with no courier, a pickup order and an order with a courier still pass. Ids use the prefix
-- 00000000-0000-4000-8000-00000cf00. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000cf00a01', 'cr-owner@example.invalid'),
  ('00000000-0000-4000-8000-00000cf00a02', 'cr-buyer@example.invalid'),
  ('00000000-0000-4000-8000-00000cf00a03', 'cr-courier@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-00000cf00a01';
set local session_replication_role = origin;
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-00000cf00b00', 'pgtap-cr', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-00000cf00b01', '00000000-0000-4000-8000-00000cf00b00', 'CR-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-00000cf00b01', 1);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-00000cf00b01', 50, 'manual_adjustment');
create function pg_temp.o(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-00000cf00c' || p_id)::uuid $$;
create function pg_temp.place(p_id uuid) returns uuid language sql as $$
  select public.place_order(p_id, '00000000-0000-4000-8000-00000cf00a02', 'Buyer', '+994500000140', 'Nizami 2', 10, 0, 15,
    jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-00000cf00b00',
      'variant_id', '00000000-0000-4000-8000-00000cf00b01', 'quantity', 1, 'product_price_snapshot', 10,
      'product_title_snapshot', 'CR', 'line_total', 10)), null, 5, null) $$;
create function pg_temp.st(p_id uuid, p_status text) returns void language sql as $$
  select null::void from public.set_order_status(p_id, p_status::public.order_status, '00000000-0000-4000-8000-00000cf00a01') $$;
-- One at a time: a buyer may hold only a few pending orders.
select pg_temp.place(pg_temp.o('01'));
select pg_temp.st(pg_temp.o('01'), 'phone_verified');
select pg_temp.place(pg_temp.o('02'));
select pg_temp.st(pg_temp.o('02'), 'phone_verified');
select pg_temp.place(pg_temp.o('03'));
select pg_temp.st(pg_temp.o('03'), 'phone_verified');
select pg_temp.place(pg_temp.o('04'));
select pg_temp.st(pg_temp.o('04'), 'phone_verified');
update public.orders set is_pickup = true where id = pg_temp.o('03');

-- A store with no courier: the owner delivers alone.
select lives_ok($$select pg_temp.st(pg_temp.o('01'), 'ready_for_dispatch')$$, 'a store with no courier lets a delivery order go on without one');
select lives_ok($$select pg_temp.st(pg_temp.o('01'), 'shipped')$$, 'and send it out without one');

set local session_replication_role = replica;
update public.users set role = 'courier', store_role_id = null where id = '00000000-0000-4000-8000-00000cf00a03';
set local session_replication_role = origin;

select lives_ok($$select pg_temp.st(pg_temp.o('02'), 'ready_for_dispatch')$$,
  '#494 a delivery order with no courier may still be packed and ready');
select throws_ok($$select pg_temp.st(pg_temp.o('02'), 'shipped')$$, 'DL023', null,
  'a store with a courier refuses to send out a delivery order with no method and no courier');
select lives_ok($$select pg_temp.st(pg_temp.o('03'), 'ready_for_dispatch')$$, 'a pickup order needs no courier');
select lives_ok($$select public.assign_order_courier(pg_temp.o('04'), '00000000-0000-4000-8000-00000cf00a03', '00000000-0000-4000-8000-00000cf00a01')$$,
  'an order with a courier moves on');
select is((select status::text from public.orders where id = pg_temp.o('04')), 'ready_for_dispatch', 'and it is ready_for_dispatch');

select * from finish();
rollback;

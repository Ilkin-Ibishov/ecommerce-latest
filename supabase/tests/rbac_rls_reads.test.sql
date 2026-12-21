-- #540 F4 (docs/design-notes/rbac-v1.md §9.4, §15.1 T3 and T6; S34): direct browser reads of team data follow the
-- caller's permissions. T3: an employee whose store role lacks orders.view reads 0 orders straight from
-- /rest/v1/orders; a Seller (the default role) reads them. T6: removing a key from a role makes the very next read
-- return 0 rows (no cache, no new sign-in). Also: stock tables follow stock.view, hidden categories follow
-- products.view / stock.view, customers still read only their own orders, couriers read none, and the owner reads
-- everything. The browser is simulated with set local role authenticated and request.jwt.claims, as elsewhere.
-- Ids use the prefix 00000000-0000-4000-8000-000005400. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000005400a01', 'k540-seller@example.invalid'),
  ('00000000-0000-4000-8000-000005400a02', 'k540-marketer@example.invalid'),
  ('00000000-0000-4000-8000-000005400a03', 'k540-desk@example.invalid'),
  ('00000000-0000-4000-8000-000005400a04', 'k540-courier@example.invalid'),
  ('00000000-0000-4000-8000-000005400a05', 'k540-customer@example.invalid'),
  ('00000000-0000-4000-8000-000005400a06', 'k540-owner@example.invalid'),
  ('00000000-0000-4000-8000-000005400a07', 'k540-customer2@example.invalid');

-- The default store's owner: the existing one, or this test's.
select set_config('k540.owner', coalesce((select id::text from public.users where role = 'admin'
  and store_id = public.default_store_id() limit 1), '00000000-0000-4000-8000-000005400a06'), true);
select public.set_user_role(current_setting('k540.owner')::uuid, current_setting('k540.owner')::uuid, 'admin');

-- Roles: a Marketer role (no orders.view, no stock.view) and an Order desk role (orders.view, stock.view, ...),
-- both copied from their templates by the owner (§8.1).
select set_config('k540.marketer_role', public.create_store_role(current_setting('k540.owner')::uuid,
  'k540 Marketer', null, 'marketer', null)::text, true);
select set_config('k540.desk_role', public.create_store_role(current_setting('k540.owner')::uuid,
  'k540 Order desk', null, 'order_desk', null)::text, true);

-- People: a Seller on the default role, a Marketer, an Order desk employee, a courier, a customer.
select public.set_user_role(current_setting('k540.owner')::uuid, '00000000-0000-4000-8000-000005400a01', 'staff');
select public.set_user_role(current_setting('k540.owner')::uuid, '00000000-0000-4000-8000-000005400a02', 'staff',
  current_setting('k540.marketer_role')::uuid);
select public.set_user_role(current_setting('k540.owner')::uuid, '00000000-0000-4000-8000-000005400a03', 'staff',
  current_setting('k540.desk_role')::uuid);
select public.set_user_role(current_setting('k540.owner')::uuid, '00000000-0000-4000-8000-000005400a04', 'courier');

-- Data, written as the table owner: two orders of two customers, an order item, a supplier, a hidden category.
insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, subtotal_azn, total_azn)
values
  ('00000000-0000-4000-8000-000005400b01', '00000000-0000-4000-8000-000005400a05', 'K540 Customer', '+994501115401',
   'Baku', 10.00, 10.00),
  ('00000000-0000-4000-8000-000005400b02', '00000000-0000-4000-8000-000005400a07', 'K540 Other', '+994501115402',
   'Baku', 20.00, 20.00);
insert into public.order_items (order_id, product_title_snapshot, product_price_snapshot, quantity, line_total)
values ('00000000-0000-4000-8000-000005400b01', 'K540 item', 10.00, 1, 10.00);
insert into public.suppliers (id, name) values ('00000000-0000-4000-8000-000005400e01', 'K540 Supplier');
insert into public.categories (id, slug, is_active) values ('00000000-0000-4000-8000-000005400c01', 'k540-hidden', false);

-- Counts as seen by the current session.
create function pg_temp.k540_orders() returns bigint language sql as
  $$ select count(*) from public.orders where id::text like '00000000-0000-4000-8000-000005400b%' $$;
create function pg_temp.k540_items() returns bigint language sql as
  $$ select count(*) from public.order_items where order_id::text like '00000000-0000-4000-8000-000005400b%' $$;
create function pg_temp.k540_suppliers() returns bigint language sql as
  $$ select count(*) from public.suppliers where id = '00000000-0000-4000-8000-000005400e01' $$;
create function pg_temp.k540_hidden_cats() returns bigint language sql as
  $$ select count(*) from public.categories where id = '00000000-0000-4000-8000-000005400c01' $$;
grant execute on function pg_temp.k540_orders(), pg_temp.k540_items(), pg_temp.k540_suppliers(),
  pg_temp.k540_hidden_cats() to authenticated;

set local role authenticated;

-- 1-5. T3: the Marketer (no orders.view, no stock.view) reads no orders, items or suppliers.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000005400a02","role":"authenticated"}';
select ok(not public.has_my_permission('orders.view'), 'fixture: the Marketer role lacks orders.view');
select is(pg_temp.k540_orders(), 0::bigint, 'T3: an employee without orders.view reads 0 orders');
select is(pg_temp.k540_items(), 0::bigint, 'T3: and 0 order items');
select is(pg_temp.k540_suppliers(), 0::bigint, 'an employee without stock.view reads 0 suppliers');
select is(pg_temp.k540_hidden_cats(), 1::bigint, 'products.view still shows hidden categories to the Marketer');

-- 6-10. T3: the Seller (default role) reads what their screens show.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000005400a01","role":"authenticated"}';
select ok(public.has_my_permission('orders.view') and not public.has_my_permission('products.view'),
  'fixture: the Seller has orders.view and no products.view');
select is(pg_temp.k540_orders(), 2::bigint, 'T3: a Seller reads the store''s orders');
select is(pg_temp.k540_items(), 1::bigint, 'T3: and their items');
select is(pg_temp.k540_suppliers(), 1::bigint, 'a Seller reads suppliers (stock.view)');
select is(pg_temp.k540_hidden_cats(), 1::bigint, 'a Seller reads hidden categories (stock.view)');

-- 11-12. T6: the Order desk employee reads orders; the owner removes orders.view (and orders.manage, which requires
--        it) from the role; the next read returns 0 rows.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000005400a03","role":"authenticated"}';
select is(pg_temp.k540_orders(), 2::bigint, 'T6: with orders.view the Order desk employee reads the orders');
reset role;
reset request.jwt.claims;
select is(
  public.save_store_role(current_setting('k540.owner')::uuid, current_setting('k540.desk_role')::uuid,
    'k540 Order desk', null, array['products.view', 'stock.view']) -> 'removed',
  '["orders.manage", "orders.view"]'::jsonb, 'the owner removes orders.view and orders.manage from the role');

-- 13-15. The very next statements of the same employee see nothing of the orders, but still the stock key.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000005400a03","role":"authenticated"}';
select is(pg_temp.k540_orders(), 0::bigint, 'T6: after the key is removed the next read returns 0 orders');
select is(pg_temp.k540_items(), 0::bigint, 'T6: and 0 order items');
select is(pg_temp.k540_suppliers(), 1::bigint, 'the keys that stay still work (stock.view)');

-- 16-17. Giving the key back restores the read on the next statement.
reset role;
reset request.jwt.claims;
select is(
  public.save_store_role(current_setting('k540.owner')::uuid, current_setting('k540.desk_role')::uuid,
    'k540 Order desk', null, array['products.view', 'stock.view', 'orders.view']) -> 'added',
  '["orders.view"]'::jsonb, 'the owner gives orders.view back');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000005400a03","role":"authenticated"}';
select is(pg_temp.k540_orders(), 2::bigint, 'the next read returns the orders again');

-- 18-20. A courier has no keys: no orders, no suppliers, no hidden categories.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000005400a04","role":"authenticated"}';
select is(pg_temp.k540_orders(), 0::bigint, 'a courier reads 0 orders directly');
select is(pg_temp.k540_suppliers(), 0::bigint, 'a courier reads 0 suppliers');
select is(pg_temp.k540_hidden_cats(), 0::bigint, 'a courier does not see hidden categories');

-- 21-22. A customer reads only their own order and its item ("own" policies unchanged).
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000005400a05","role":"authenticated"}';
select is(pg_temp.k540_orders(), 1::bigint, 'a customer reads only their own order');
select is(pg_temp.k540_items(), 1::bigint, 'and its item');

-- 23-24. The owner reads everything (owner holds every key; "admin read" policies unchanged).
select set_config('request.jwt.claims',
  json_build_object('sub', current_setting('k540.owner'), 'role', 'authenticated')::text, true);
select is(pg_temp.k540_orders(), 2::bigint, 'the owner reads every order');
select is(pg_temp.k540_suppliers() + pg_temp.k540_hidden_cats(), 2::bigint,
  'the owner reads suppliers and hidden categories');

reset role;
reset request.jwt.claims;

select * from finish();
rollback;

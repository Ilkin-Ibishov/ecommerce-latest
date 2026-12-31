-- S2 roles: courier role, one owner per store, and no cost or stock rows for sellers and couriers.
-- Spec docs/tasks/s2-roles.md, criteria 1 to 4.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

-- Store B starts with no owner; two of its users.
insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000052b0', 'pgtap-s2-roles-b');
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-4000-8000-0000000052b1', 's2-owner-b@example.invalid', '{"store_id":"00000000-0000-4000-8000-0000000052b0"}'),
  ('00000000-0000-4000-8000-0000000052b2', 's2-second-b@example.invalid', '{"store_id":"00000000-0000-4000-8000-0000000052b0"}');

-- Default store: a seller and a courier, plus one row in every cost and stock table.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000052a1', 's2-seller@example.invalid'),
  ('00000000-0000-4000-8000-0000000052a2', 's2-courier@example.invalid');
insert into public.products (id, slug, price, store_id) values
  ('00000000-0000-4000-8000-0000000052c1', 'pgtap-s2-roles', 10.00, '00000000-0000-4000-8000-000000000001');
insert into public.product_variants (id, product_id, sku, price, is_default, store_id) values
  ('00000000-0000-4000-8000-0000000052c2', '00000000-0000-4000-8000-0000000052c1', 'S2-ROLES-1', 10.00, true, '00000000-0000-4000-8000-000000000001');

-- Fixtures only: skip triggers (role guards, posted-document guards, stock writers).
set local session_replication_role = replica;
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-0000000052a1';
update public.users set role = 'courier', store_role_id = null where id = '00000000-0000-4000-8000-0000000052a2';
insert into public.variant_costs (variant_id, store_id, cost_price) values
  ('00000000-0000-4000-8000-0000000052c2', '00000000-0000-4000-8000-000000000001', 4.00)
  on conflict (variant_id) do update set cost_price = excluded.cost_price;
insert into public.goods_receipts (id, receipt_number, store_id) values
  ('00000000-0000-4000-8000-0000000052d1', 'S2-GR-1', '00000000-0000-4000-8000-000000000001');
insert into public.goods_receipt_lines (id, receipt_id, variant_id, quantity, store_id) values
  ('00000000-0000-4000-8000-0000000052d2', '00000000-0000-4000-8000-0000000052d1', '00000000-0000-4000-8000-0000000052c2', 1, '00000000-0000-4000-8000-000000000001');
insert into public.goods_receipt_costs (receipt_id, store_id) values
  ('00000000-0000-4000-8000-0000000052d1', '00000000-0000-4000-8000-000000000001');
insert into public.goods_receipt_line_costs (line_id, unit_cost, store_id) values
  ('00000000-0000-4000-8000-0000000052d2', 4.00, '00000000-0000-4000-8000-000000000001');
insert into public.stock_movements (id, variant_id, quantity_delta, reason, store_id) values
  ('00000000-0000-4000-8000-0000000052e1', '00000000-0000-4000-8000-0000000052c2', 1, 'manual_adjustment', '00000000-0000-4000-8000-000000000001');
insert into public.stock_movement_costs (movement_id, variant_id, created_at, posting_date, quantity_delta, unit_cost,
  total_cost, running_quantity, running_avg_cost, running_cost_basis_qty, store_id) values
  ('00000000-0000-4000-8000-0000000052e1', '00000000-0000-4000-8000-0000000052c2', now(), now(), 1, 4.00, 4.00, 1, 4.0000, 1,
   '00000000-0000-4000-8000-000000000001');
insert into public.stocktakes (id, title, store_id) values
  ('00000000-0000-4000-8000-0000000052f1', 'S2 count', '00000000-0000-4000-8000-000000000001');
insert into public.stocktake_opening_costs (stocktake_id, variant_id, opening_unit_cost, store_id) values
  ('00000000-0000-4000-8000-0000000052f1', '00000000-0000-4000-8000-0000000052c2', 4.00, '00000000-0000-4000-8000-000000000001');
insert into public.reservations (id, reservation_number, variant_id, quantity, agreed_price, customer_name, customer_phone,
  created_by, store_id) values
  ('00000000-0000-4000-8000-0000000052f2', 'S2-RES-1', '00000000-0000-4000-8000-0000000052c2', 1, 10.00, 'S2 test', '+994500000052',
   '00000000-0000-4000-8000-0000000052a1', '00000000-0000-4000-8000-000000000001');
set local session_replication_role = origin;

-- Criteria 1 to 3: set_user_role as the API calls it, naming the users' store (#367).
set local request.jwt.claims = '{"role":"service_role"}';
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-0000000052b0"}';

select lives_ok(
  $$select public.set_user_role('00000000-0000-4000-8000-0000000052b1', '00000000-0000-4000-8000-0000000052b1', 'admin')$$,
  'the first owner of a store without one is accepted');
select throws_ok(
  $$select public.set_user_role('00000000-0000-4000-8000-0000000052b1', '00000000-0000-4000-8000-0000000052b2', 'admin')$$,
  'ST044', null, 'a second owner in the same store is refused');
select is((select role from public.users where id = '00000000-0000-4000-8000-0000000052b2'), 'customer',
  'the refused user keeps their role');
select throws_ok(
  $$select public.set_user_role('00000000-0000-4000-8000-0000000052b1', '00000000-0000-4000-8000-0000000052b1', 'staff')$$,
  'ST043', null, 'the owner''s role is not changed');
select is((select role from public.users where id = '00000000-0000-4000-8000-0000000052b1'), 'admin',
  'the owner stays owner');
select throws_ok(
  $$select public.set_user_role('00000000-0000-4000-8000-0000000052b1', '00000000-0000-4000-8000-0000000052b2', 'boss')$$,
  'ST045', null, 'an unknown role is refused');
select is(
  public.set_user_role('00000000-0000-4000-8000-0000000052b1', '00000000-0000-4000-8000-0000000052b2', 'courier'),
  'customer', 'a customer becomes a courier and the old role is returned');
select is((select role from public.users where id = '00000000-0000-4000-8000-0000000052b2'), 'courier',
  'the courier role is stored');
select is(
  (select count(*) from public.audit_log
    where entity_id = '00000000-0000-4000-8000-0000000052b2' and action = 'change_user_role'),
  1::bigint, 'one audit row for the change');
select is(
  (select changes ->> 'new_role' from public.audit_log
    where entity_id = '00000000-0000-4000-8000-0000000052b2' and action = 'change_user_role'),
  'courier', 'the audit row holds the new role');
reset request.jwt.claims;
reset request.headers;

-- Criterion 4: the seller reads no cost rows.
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000052a1"}';
select is((select count(*) from public.variant_costs where variant_id = '00000000-0000-4000-8000-0000000052c2'), 0::bigint,
  'seller reads no variant cost');
select is((select count(*) from public.goods_receipt_costs where receipt_id = '00000000-0000-4000-8000-0000000052d1'), 0::bigint,
  'seller reads no receipt cost');
select is((select count(*) from public.goods_receipt_line_costs where line_id = '00000000-0000-4000-8000-0000000052d2'), 0::bigint,
  'seller reads no receipt line cost');
select is((select count(*) from public.stock_movement_costs where movement_id = '00000000-0000-4000-8000-0000000052e1'), 0::bigint,
  'seller reads no movement cost');
select is((select count(*) from public.stocktake_opening_costs where stocktake_id = '00000000-0000-4000-8000-0000000052f1'), 0::bigint,
  'seller reads no stocktake opening cost');

-- Criterion 4: the courier reads no cost and no stock rows.
set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000052a2"}';
select is(
  (select count(*) from public.variant_costs where variant_id = '00000000-0000-4000-8000-0000000052c2')
  + (select count(*) from public.goods_receipt_costs where receipt_id = '00000000-0000-4000-8000-0000000052d1')
  + (select count(*) from public.goods_receipt_line_costs where line_id = '00000000-0000-4000-8000-0000000052d2')
  + (select count(*) from public.stock_movement_costs where movement_id = '00000000-0000-4000-8000-0000000052e1')
  + (select count(*) from public.stocktake_opening_costs where stocktake_id = '00000000-0000-4000-8000-0000000052f1'),
  0::bigint, 'courier reads no cost row');
select is((select count(*) from public.goods_receipts where id = '00000000-0000-4000-8000-0000000052d1'), 0::bigint,
  'courier reads no goods receipt');
select is((select count(*) from public.stock_movements where id = '00000000-0000-4000-8000-0000000052e1'), 0::bigint,
  'courier reads no stock movement');
select is((select count(*) from public.reservations where id = '00000000-0000-4000-8000-0000000052f2'), 0::bigint,
  'courier reads no reservation');
select is((select count(*) from public.stocktakes where id = '00000000-0000-4000-8000-0000000052f1'), 0::bigint,
  'courier reads no stocktake');

-- Control: the seller does read the goods receipt, so the zero counts above are about cost, not missing rows.
set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000052a1"}';
select is((select count(*) from public.goods_receipts where id = '00000000-0000-4000-8000-0000000052d1'), 1::bigint,
  'seller reads the goods receipt itself');
reset role;
select is((select count(*) from public.variant_costs where variant_id = '00000000-0000-4000-8000-0000000052c2'), 1::bigint,
  'the variant cost row exists');

select * from finish();
rollback;

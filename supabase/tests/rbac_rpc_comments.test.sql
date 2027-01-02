-- #539 F3 (docs/design-notes/rbac-v1.md §9.1, §9.3, §15.1 T1; S43, S44): the 'perm:' comments of the database functions
-- equal RPC_PERMISSIONS (artifacts/api-server/src/lib/rpc-permissions.ts). The list between the markers is a copy of
-- that file, sorted by name; tests/unit/rpc-permissions.test.ts fails when the two differ. Every function that calls a
-- permission check has a 'perm:' comment (except the checks themselves and two internal helpers), and money_role and
-- cash_box_role are gone with no body left that calls them.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

create temp table expected (fn text primary key, expr text not null);
insert into expected (fn, expr) values
-- BEGIN RPC_PERMISSIONS
  ('approve_cash_close', 'money.manage'),
  ('approve_customer_return', 'refunds.approve'),
  ('assign_order_seller', 'sales.attribute'),
  ('assign_store_role', 'employees.manage'),
  ('bank_state', 'money.view'),
  ('break_bundles', 'stock.adjust'),
  ('cancel_failed_delivery', 'orders.cancel'),
  ('cancel_order', 'orders.cancel'),
  ('cash_box_state', 'counter.view'),
  ('change_counter_sale_seller', 'sales.attribute'),
  ('change_order_address', 'orders.manage'),
  ('change_order_carrier', 'sales.attribute'),
  ('change_order_seller', 'sales.attribute'),
  ('change_team_member', 'employees.manage'),
  ('close_cash_box', 'counter.manage'),
  ('confirm_assembly', 'stock.manage'),
  ('confirm_courier_handover', 'money.manage'),
  ('confirm_order_with_window', 'orders.manage'),
  ('correct_variant_cost', 'products.manage+money.view'),
  ('courier_held_summary', 'counter.view'),
  ('courier_orders_to_settle', 'counter.view'),
  ('create_customer_return', 'orders.manage|counter.manage'),
  ('create_store_role', 'OWNER'),
  ('damage_assembly_part', 'stock.manage'),
  ('delete_store_role', 'OWNER'),
  ('end_assembly_batch', 'stock.adjust'),
  ('mark_courier_units_not_returned', 'money.manage'),
  ('money_activity', 'money.view'),
  ('money_summary', 'money.view'),
  ('plan_assembly_batch', 'stock.adjust'),
  ('post_counter_sale', 'counter.manage'),
  ('post_pending_counter_sale', 'discounts.override'),
  ('post_return_by_exchange', 'orders.manage|counter.manage'),
  ('preview_customer_return', 'orders.manage|counter.manage'),
  ('reassign_courier_orders', 'orders.manage'),
  ('record_bank_check', 'money.manage'),
  ('record_bank_movement', 'money.manage'),
  ('record_bank_payout', 'money.manage'),
  ('record_cash_count', 'counter.manage'),
  ('record_cash_movement', 'counter.manage'),
  ('record_counter_debt_entry', 'counter.manage|money.out'),
  ('record_courier_handover', 'counter.manage'),
  ('record_delivery_attempt', 'orders.manage'),
  ('record_expense', 'counter.manage|money.out'),
  ('redeliver_order', 'orders.manage'),
  ('reject_customer_return', 'refunds.approve'),
  ('reopen_courier_handover', 'money.manage'),
  ('reverse_bank_movement', 'money.out'),
  ('reverse_bank_payout', 'money.out'),
  ('reverse_cash_movement', 'money.out'),
  ('reverse_counter_debt_entry', 'money.out'),
  ('reverse_expense', 'money.out'),
  ('reverse_goods_receipt', 'stock.adjust'),
  ('save_bundle', 'products.manage'),
  ('save_store_role', 'OWNER'),
  ('set_bank_commission', 'OWNER'),
  ('set_order_delivery_fee', 'orders.delivery_fee'),
  ('set_order_delivery_window', 'orders.manage'),
  ('set_order_status', 'orders.cancel'),
  ('set_order_status_with_fee', 'orders.delivery_fee'),
  ('set_pickup_order_delivered', 'orders.manage'),
  ('set_self_delivered', 'orders.manage'),
  ('start_bank', 'money.manage'),
  ('start_cash_box', 'money.manage'),
  ('trg_counter_box_line_check', 'discounts.override'),
  ('trg_reservation_box_price_check', 'discounts.override'),
  ('void_counter_sale', 'refunds.approve'),
  ('waive_courier_owed', 'money.out'),
  ('withdraw_counter_sale', 'counter.manage'),
  ('write_off_courier_debt', 'money.out')
-- END RPC_PERMISSIONS
;

select set_eq(
  $$select p.proname::text, substr(obj_description(p.oid, 'pg_proc'), 6)
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and obj_description(p.oid, 'pg_proc') like 'perm:%'$$,
  $$select fn, expr from expected$$,
  'the perm: comments equal RPC_PERMISSIONS');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in (select fn from expected)),
  (select count(*)::int from expected), 'each registry name is one function (no overloads)');
select is_empty(
  $$select e.fn from expected e
    where e.expr <> 'OWNER' and exists (
      select 1 from unnest(regexp_split_to_array(e.expr, '[|+]')) k(key)
      where k.key not in (select p.key from public.permissions p))$$,
  'every key in the registry is in the catalog');
select is_empty(
  $$select n.nspname || '.' || p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private', 'control_plane')
      and p.prosrc ~ '(require_permission|has_permission|has_my_permission)\s*\('
      and coalesce(obj_description(p.oid, 'pg_proc'), '') not like 'perm:%'
      and p.proname not in ('has_my_permission', 'require_permission', 'rbac_assert_team_change', 'lock_courier_line', 'earn_require_change')$$,
  'every function that checks a permission names it in a perm: comment');
select hasnt_function('public', 'money_role', 'money_role is dropped');
select hasnt_function('public', 'cash_box_role', 'cash_box_role is dropped');
select is_empty(
  $$select n.nspname || '.' || p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where p.prosrc ~ '\m(money_role|cash_box_role)\M'$$,
  'no function body calls money_role or cash_box_role');

select * from finish();
rollback;

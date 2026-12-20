-- #539 F3 (docs/design-notes/rbac-v1.md §10.2, §4.3; S29, S41): the till rows of the approval table. For each row an
-- actor with the approving key acts directly, an actor with only the base key creates a pending request, and an
-- approver without the approving key gets RB001: a counter sale over a seller limit (discounts.override), a cash close
-- more than 5 AZN off (money.manage), a courier cash hand-over (money.manage). Ids use the prefix
-- 00000000-0000-4000-8000-000005390..; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

insert into auth.users (id, email)
select ('00000000-0000-4000-8000-000005390a0' || n)::uuid, 'rbac-till-' || n || '@example.invalid' from generate_series(1, 6) n;
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000005390a01';
update public.users set role = 'courier', store_role_id = null where id = '00000000-0000-4000-8000-000005390a06';
set local session_replication_role = origin;

create function pg_temp.u(n text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000005390a' || n)::uuid $$;
create function pg_temp.s(n text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000005390d' || n)::uuid $$;
-- A store role: the Seller template plus p_extra (closed under requires).
create function pg_temp.role(p_name text, p_extra text[]) returns uuid language plpgsql as $$
declare v uuid;
begin
  v := public.create_store_role(pg_temp.u('01'), p_name, null, 'seller', null);
  perform public.save_store_role(pg_temp.u('01'), v, p_name, null,
    array(select t.permission_key from public.role_template_permissions t where t.template_key = 'seller') || p_extra);
  return v;
end $$;
-- 02 Seller (default role), 03 Seller + discounts.override, 04 Seller + refunds.approve, 05 Seller + money.manage.
select public.set_user_role(pg_temp.u('01'), pg_temp.u('02'), 'staff');
select public.set_user_role(pg_temp.u('01'), pg_temp.u('03'), 'staff', pg_temp.role('T Endirim', array['discounts.override']));
select public.set_user_role(pg_temp.u('01'), pg_temp.u('04'), 'staff', pg_temp.role('T Qaytarma', array['refunds.approve']));
select public.set_user_role(pg_temp.u('01'), pg_temp.u('05'), 'staff',
  pg_temp.role('T Kassa', array['money.view', 'money.manage']));

insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000005390b00', 'pgtap-rbac-till', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-000005390b01', '00000000-0000-4000-8000-000005390b00', 'RBAC-T1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000005390b01', 5, false);
select public.set_variant_stock_safe('00000000-0000-4000-8000-000005390b01', 1000, pg_temp.u('01'));

-- q units charged at p each, paid in cash.
create function pg_temp.sell(p_id uuid, p_user uuid, p_q int, p_p numeric) returns jsonb language sql as $$
  select public.post_counter_sale(jsonb_build_object(
    'id', p_id, 'sold_at', now(), 'payment_method', 'cash', 'note', null,
    'displayed_total', p_q * p_p, 'bundle_discount', 0, 'owner_discount', 0, 'total_amount', p_q * p_p,
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', '00000000-0000-4000-8000-000005390b01'::uuid,
      'quantity', p_q, 'charged_unit_price', p_p, 'bundle_id', null, 'net_line_total', p_q * p_p))),
    'h-' || p_id, p_user) $$;

-- Row 1: a counter sale over a seller limit.
select is(pg_temp.sell(pg_temp.s('01'), pg_temp.u('02'), 10, 6) ->> 'status', 'needs_owner',
  'sale: a 40% cut by a seller waits for approval');
select is(pg_temp.sell(pg_temp.s('02'), pg_temp.u('03'), 10, 6) ->> 'status', 'posted',
  'sale: the same cut by a holder of discounts.override posts');
insert into public.counter_settings (store_id, allow_above_list, updated_by) values (public.default_store_id(), false, pg_temp.u('01'));
select throws_ok($$select pg_temp.sell(pg_temp.s('03'), pg_temp.u('02'), 1, 11)$$, 'ST083', null,
  'sale: a seller may not sell above the list price (hard limit)');
select is(pg_temp.sell(pg_temp.s('04'), pg_temp.u('03'), 1, 11) ->> 'status', 'posted',
  'sale: discounts.override lifts the above-list limit');
select throws_ok($$select pg_temp.sell(pg_temp.s('05'), pg_temp.u('02'), 1, 0)$$, 'ST093', null,
  'sale: a seller may not ring up a 0.00 line');
select throws_ok($$select pg_temp.sell(pg_temp.s('05'), pg_temp.u('03'), 1, 0)$$, 'ST094', null,
  'sale: discounts.override lifts the seller limit; the store setting still applies');
select throws_ok($$select public.post_pending_counter_sale(pg_temp.s('01'), pg_temp.u('02'))$$, 'RB001', null,
  'sale: the seller cannot approve');
select throws_ok($$select public.post_pending_counter_sale(pg_temp.s('01'), pg_temp.u('04'))$$, 'RB001', null,
  'sale: an approver without discounts.override gets RB001');
select is(public.post_pending_counter_sale(pg_temp.s('01'), pg_temp.u('03')) ->> 'status', 'posted',
  'sale: a holder of discounts.override approves');
select throws_ok($$select public.void_counter_sale(pg_temp.s('02'), 'mistake', pg_temp.u('02'))$$, 'RB001', null,
  'sale: a seller cannot void a sale');
select throws_ok($$select public.void_counter_sale(pg_temp.s('02'), 'mistake', pg_temp.u('03'))$$, 'RB001', null,
  'sale: discounts.override does not void');
select is(public.void_counter_sale(pg_temp.s('02'), 'mistake', pg_temp.u('04')) ->> 'status', 'voided',
  'sale: a holder of refunds.approve voids');
select is(pg_temp.sell(pg_temp.s('06'), pg_temp.u('02'), 10, 6) ->> 'status', 'needs_owner', 'sale: another held sale');
select is(public.withdraw_counter_sale(pg_temp.s('06'), pg_temp.u('02')) ->> 'status', 'voided',
  'sale: the seller still withdraws their own held sale');

-- Row 4: a cash close more than 5 AZN off. The box holds 100 (+ the posted sales' cash).
select public.start_cash_box('{"100":1}', pg_temp.u('01'));
select public.record_cash_count('{"50":1}', pg_temp.u('02')) from generate_series(1, 2);
create temp table k (n text primary key, v jsonb);
insert into k select 'c1', public.close_cash_box((public.cash_box_state(pg_temp.u('01')) ->> 'period_close_id')::uuid, 50,
  null, 'short', pg_temp.u('02'));
select is(((select v from k where n = 'c1') ->> 'needs_owner')::boolean, true, 'close: a seller''s close that is off waits');
select throws_ok(format('select public.approve_cash_close(%L, null, %L)', (select v ->> 'id' from k where n = 'c1'), pg_temp.u('02')),
  'RB001', null, 'close: the seller cannot approve');
select throws_ok(format('select public.approve_cash_close(%L, null, %L)', (select v ->> 'id' from k where n = 'c1'), pg_temp.u('03')),
  'RB001', null, 'close: an approver without money.manage gets RB001');
select is(public.approve_cash_close((select (v ->> 'id')::uuid from k where n = 'c1'), null, pg_temp.u('05')) ->> 'approved_by',
  pg_temp.u('05')::text, 'close: a holder of money.manage approves');
select public.record_cash_count('{"20":1}', pg_temp.u('05')) from generate_series(1, 2);
select is((public.close_cash_box((public.cash_box_state(pg_temp.u('01')) ->> 'period_close_id')::uuid, 20, null, 'short',
  pg_temp.u('05')) ->> 'needs_owner')::boolean, false, 'close: a holder of money.manage closes directly');
select ok(public.cash_box_state(pg_temp.u('02')) ? 'expected' = false and public.cash_box_state(pg_temp.u('05')) ? 'expected',
  'close: the box state is blind without money.view');

-- Row 3: a courier cash hand-over. Two orders delivered since the start, carried by nobody (any courier settles).
insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, status, subtotal_azn, discount_azn,
  delivery_fee_azn, total_azn) values
  ('00000000-0000-4000-8000-000005390f01', pg_temp.u('01'), 'A', '+994501153901', 'Baku', 'delivered', 60, 0, 0, 60),
  ('00000000-0000-4000-8000-000005390f02', pg_temp.u('01'), 'B', '+994501153902', 'Baku', 'delivered', 40, 0, 0, 40);
insert into public.order_status_history (order_id, old_status, new_status, changed_at) values
  ('00000000-0000-4000-8000-000005390f01', 'shipped', 'delivered', now()),
  ('00000000-0000-4000-8000-000005390f02', 'shipped', 'delivered', now());
insert into k select 'h1', public.record_courier_handover(pg_temp.u('06'),
  '[{"order_id":"00000000-0000-4000-8000-000005390f01","method":"cash"}]', 60, null, null, pg_temp.u('02'));
select is((select v ->> 'status' from k where n = 'h1'), 'waiting_owner', 'hand-over: a seller''s hand-over waits');
select is(public.record_courier_handover(pg_temp.u('06'),
  '[{"order_id":"00000000-0000-4000-8000-000005390f02","method":"cash"}]', 40, null, null, pg_temp.u('05')) ->> 'status',
  'confirmed', 'hand-over: a holder of money.manage records it confirmed');
select throws_ok(format('select public.confirm_courier_handover(%L, %L)', (select v ->> 'id' from k where n = 'h1'), pg_temp.u('02')),
  'RB001', null, 'hand-over: the seller cannot confirm');
select throws_ok(format('select public.confirm_courier_handover(%L, %L)', (select v ->> 'id' from k where n = 'h1'), pg_temp.u('04')),
  'RB001', null, 'hand-over: an approver without money.manage gets RB001');
select is(public.confirm_courier_handover((select (v ->> 'id')::uuid from k where n = 'h1'), pg_temp.u('05')) ->> 'status',
  'confirmed', 'hand-over: a holder of money.manage confirms');
select throws_ok(format('select public.reopen_courier_handover(%L, %L, %L)', (select v ->> 'id' from k where n = 'h1'), 'x',
  pg_temp.u('02')), 'RB001', null, 'hand-over: the seller cannot reopen');
select is(public.reopen_courier_handover((select (v ->> 'id')::uuid from k where n = 'h1'), 'wrong', pg_temp.u('05')) ->> 'status',
  'reopened', 'hand-over: a holder of money.manage reopens');
select throws_ok($$select public.record_courier_handover(pg_temp.u('06'), '[]', 0, null, null, pg_temp.u('06'))$$, 'RB001', null,
  'hand-over: a courier does not accept cash (no counter.manage)');

select * from finish();
rollback;

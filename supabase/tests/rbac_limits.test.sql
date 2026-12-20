-- #539 F3 (docs/design-notes/rbac-v1.md §4.3, §5.2, §9.3, §15.2; S28, S31, S41, S52): limited capabilities are one key
-- plus one rule, and the stronger key lifts the rule. Expenses: a Seller records cash of today only (ST170), an
-- Accountant any. Order overrides need orders.cancel; the delivery fee needs orders.delivery_fee. The Seller holds
-- none of the keys that lift a rule, so every outcome branch treats a Seller as it treated `staff` (T2, RPC part).
-- Stocktakes: own-versus-all is an API and RLS rule (rbac-v1.md §9.2, Appendix C); here only its keys are checked.
-- Ids use the prefix 00000000-0000-4000-8000-000005392..; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

insert into auth.users (id, email)
select ('00000000-0000-4000-8000-000005392a0' || n)::uuid, 'rbac-lim-' || n || '@example.invalid' from generate_series(1, 7) n;
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000005392a01';
update public.users set role = 'courier', store_role_id = null where id = '00000000-0000-4000-8000-000005392a06';
set local session_replication_role = origin;

create function pg_temp.u(n text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000005392a' || n)::uuid $$;
create function pg_temp.o(n text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000005392f' || n)::uuid $$;
create function pg_temp.tpl(p_name text, p_template text) returns uuid language sql as $$
  select public.create_store_role(pg_temp.u('01'), p_name, null, p_template, null) $$;
-- The error code a statement raises, or 'ok'.
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate;
end $$;
-- 02 Seller (default role), 03 Accountant, 04 Manager, 05 Stockkeeper, 06 courier, 07 Order desk + orders.delivery_fee.
select public.set_user_role(pg_temp.u('01'), pg_temp.u('02'), 'staff');
select public.set_user_role(pg_temp.u('01'), pg_temp.u('03'), 'staff', pg_temp.tpl('L Mühasib', 'accountant'));
select public.set_user_role(pg_temp.u('01'), pg_temp.u('04'), 'staff', pg_temp.tpl('L Menecer', 'manager'));
select public.set_user_role(pg_temp.u('01'), pg_temp.u('05'), 'staff', pg_temp.tpl('L Anbardar', 'stockkeeper'));
select public.save_store_role(pg_temp.u('01'), pg_temp.tpl('L Haqq', 'order_desk'), 'L Haqq', null,
  array['products.view', 'stock.view', 'orders.view', 'orders.manage', 'orders.delivery_fee']);
select public.set_user_role(pg_temp.u('01'), pg_temp.u('07'), 'staff',
  (select id from public.store_roles where store_id = public.default_store_id() and name = 'L Haqq'));

-- The Seller (T2): the seven keys of today's staff, and none of the keys that lift a rule (§4.3).
select is((select array_agg(k order by k) from public.get_team_access(pg_temp.u('02')) t,
           unnest(t.permissions) k),
  array['counter.manage', 'counter.view', 'orders.manage', 'orders.view', 'reviews.moderate', 'stock.manage', 'stock.view'],
  'the Seller holds the seven keys of today''s staff');
select is(array(select k from unnest(array['discounts.override', 'refunds.approve', 'money.view', 'money.manage', 'money.out',
                                            'orders.cancel', 'orders.delivery_fee', 'stock.adjust']) k
                where public.has_permission(pg_temp.u('02'), k)), '{}'::text[],
  'the Seller holds no key that lifts a limit, so each outcome branch is as for staff');

-- Expenses (§4.3 row 1).
select public.start_cash_box('{"100":1}', pg_temp.u('01'));
select public.start_bank(500, pg_temp.u('01'));
create function pg_temp.expense(p_from text, p_day date, p_user uuid) returns jsonb language sql as $$
  select public.record_expense('other', 1, p_from, p_day, 'tea', CASE WHEN p_from = 'cash' THEN p_user END, null, p_user) $$;
select is(pg_temp.expense('cash', public.money_day(now()), pg_temp.u('02')) ->> 'paid_from', 'cash',
  'expense: a Seller records cash of today');
select throws_ok($$select pg_temp.expense('bank', public.money_day(now()), pg_temp.u('02'))$$, 'ST170', null,
  'expense: a Seller records no bank expense');
select throws_ok($$select pg_temp.expense('cash', public.money_day(now()) - 1, pg_temp.u('02'))$$, 'ST170', null,
  'expense: a Seller records no earlier day');
select is(pg_temp.expense('bank', public.money_day(now()) - 3, pg_temp.u('03')) ->> 'paid_from', 'bank',
  'expense: an Accountant records a bank expense of an earlier day');
select is(pg_temp.expense('cash', public.money_day(now()) - 1, pg_temp.u('03')) ->> 'paid_from', 'cash',
  'expense: an Accountant records cash of an earlier day');
select throws_ok($$select pg_temp.expense('cash', public.money_day(now()), pg_temp.u('05'))$$, 'RB001', null,
  'expense: a Stockkeeper (neither key) records none');
select throws_ok($$select pg_temp.expense('cash', public.money_day(now()), pg_temp.u('06'))$$, 'RB001', null,
  'expense: a courier records none');
select throws_ok(format('select public.reverse_expense(%L, %L, %L)',
  (select id from public.expenses where actor_id = pg_temp.u('02') limit 1), 'wrong', pg_temp.u('02')), 'RB001', null,
  'expense: a Seller reverses nothing');
select is(public.reverse_expense((select id from public.expenses where actor_id = pg_temp.u('02') limit 1), 'wrong',
  pg_temp.u('03')) ->> 'kind', 'reversal', 'expense: an Accountant (money.out) reverses it');

-- Order overrides (S28): one shipped order, one new.
insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, status, subtotal_azn, discount_azn,
  delivery_fee_azn, total_azn) values
  (pg_temp.o('01'), pg_temp.u('01'), 'A', '+994501153921', 'Baku', 'shipped', 20, 0, 0, 20),
  (pg_temp.o('02'), pg_temp.u('01'), 'B', '+994501153922', 'Baku', 'pending', 20, 0, null, 20);
select is(pg_temp.err(format('select public.cancel_order(%L, %L, %L)', pg_temp.o('01'), pg_temp.u('02'), '')), 'RB001',
  'order: a Seller cannot cancel');
select is(pg_temp.err(format('select public.cancel_order(%L, %L, %L)', pg_temp.o('01'), pg_temp.u('04'), '')), 'DL039',
  'order: a Manager (orders.cancel) passes the check and is asked for a reason');
select is(pg_temp.err(format('select public.set_order_status(%L, %L, %L)', pg_temp.o('01'), 'cancelled', pg_temp.u('02'))),
  'DL044', 'order: a Seller does not cancel an order on its way (outcome code kept)');
select is(pg_temp.err(format('select public.set_order_status(%L, %L, %L)', pg_temp.o('01'), 'cancelled', pg_temp.u('04'))),
  'DL039', 'order: orders.cancel lifts the on-the-way rule (the reason check comes next)');
select is(pg_temp.err(format('select public.change_order_address(%L, %L, %L)', pg_temp.o('01'), pg_temp.u('02'),
  '{"delivery_address":"Xətai 1"}')), 'OR015', 'order: a Seller changes no address after dispatch (outcome code kept)');
select is(pg_temp.err(format('select public.change_order_address(%L, %L, %L)', pg_temp.o('01'), pg_temp.u('04'),
  '{"delivery_address":"Xətai 1"}')), 'OR016', 'order: a Manager passes and is asked for a reason');
select is(pg_temp.err(format('select public.change_order_address(%L, %L, %L)', pg_temp.o('01'), pg_temp.u('03'),
  '{"delivery_address":"Xətai 1"}')), 'RB001', 'order: an Accountant (no orders.manage) changes no address');

-- Delivery fee (S52).
select is(pg_temp.err(format('select public.set_order_delivery_fee(%L, %L, 5)', pg_temp.u('02'), pg_temp.o('02'))), 'RB001',
  'fee: a Seller sets no delivery fee');
select is(pg_temp.err(format('select public.set_order_delivery_fee(%L, %L, 5)', pg_temp.u('04'), pg_temp.o('02'))), 'RB001',
  'fee: orders.delivery_fee is in no template, not even the Manager''s');
select is((select new_fee from public.set_order_delivery_fee(pg_temp.u('07'), pg_temp.o('02'), 5)), 5::numeric,
  'fee: a holder of orders.delivery_fee sets it');
select is((select new_fee from public.set_order_delivery_fee(pg_temp.u('01'), pg_temp.o('02'), 6)), 6::numeric,
  'fee: the owner sets it');
select is(pg_temp.err(format('select public.set_order_status_with_fee(%L, %L, %L, 7)', pg_temp.o('02'), 'phone_verified',
  pg_temp.u('02'))), 'RB001', 'fee: a Seller cannot set it with a status change either');

-- Stocktakes: a Seller counts (stock.manage) but posts and sees all only with stock.adjust; a Stockkeeper has both.
select ok(public.has_permission(pg_temp.u('02'), 'stock.manage') and not public.has_permission(pg_temp.u('02'), 'stock.adjust'),
  'stocktake: a Seller counts own lines only (stock.manage without stock.adjust)');
select ok(public.has_permission(pg_temp.u('05'), 'stock.manage') and public.has_permission(pg_temp.u('05'), 'stock.adjust'),
  'stocktake: a Stockkeeper sees and edits all (stock.adjust)');
select * from finish();
rollback;

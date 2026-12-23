-- Slice S6 (docs/archive/tasks/s6-till-payments.md): split payments and kartdan karta (AC 1-4), debt with its limits, overdue
-- and store cap (AC 5-15), and a seller's price rules (AC 16-20) in post_counter_sale, post_pending_counter_sale,
-- void_counter_sale, record_counter_debt_entry and reverse_counter_debt_entry (audit M1, M3, m1 at the end). Fixed id prefix 00000000-0000-4000-8000-0000000e6...;
-- every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(67);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000e6a01', 's6-owner@example.invalid'),
  ('00000000-0000-4000-8000-0000000e6a02', 's6-seller@example.invalid'),
  ('00000000-0000-4000-8000-0000000e6a03', 's6-customer@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000e6a01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-0000000e6a02';
update public.users set role = 'customer', store_role_id = null where id = '00000000-0000-4000-8000-0000000e6a03';
set local session_replication_role = origin;

-- Variants v1..v3 at price 10, cost 5, 1000 in stock.
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000e6b00', 'pgtap-s6-till', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
select ('00000000-0000-4000-8000-0000000e6b0' || n)::uuid, '00000000-0000-4000-8000-0000000e6b00',
       'S6-V' || n, 10, n = 1, true
from generate_series(1, 3) n;
select public.set_opening_cost(('00000000-0000-4000-8000-0000000e6b0' || n)::uuid, 5, false) from generate_series(1, 3) n;
select public.set_variant_stock_safe(('00000000-0000-4000-8000-0000000e6b0' || n)::uuid, 1000,
  '00000000-0000-4000-8000-0000000e6a01') from generate_series(1, 3) n;

-- Till customers: A (default limit), B (own limit 0), C (own limit 500).
insert into public.counter_customers (id, name, phone, debt_limit, created_by) values
  ('00000000-0000-4000-8000-0000000e6c01', 'Aysel', '+994501110001', null, '00000000-0000-4000-8000-0000000e6a02'),
  ('00000000-0000-4000-8000-0000000e6c02', 'Babək', '+994501110002', 0, '00000000-0000-4000-8000-0000000e6a01'),
  ('00000000-0000-4000-8000-0000000e6c03', 'Cavid', '+994501110003', 500, '00000000-0000-4000-8000-0000000e6a01');

create function pg_temp.v(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000e6b0' || n)::uuid $$;
create function pg_temp.c(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000e6c0' || n)::uuid $$;
create function pg_temp.owner() returns uuid language sql as $$ select '00000000-0000-4000-8000-0000000e6a01'::uuid $$;
create function pg_temp.seller() returns uuid language sql as $$ select '00000000-0000-4000-8000-0000000e6a02'::uuid $$;

-- One line of v1: q units charged at p; p_discount is the sale discount; p_extra adds payments/customer_id/etc.
create function pg_temp.sell(p_id uuid, p_user uuid, p_q int, p_p numeric, p_discount numeric, p_extra jsonb)
returns jsonb language sql as $$
  select public.post_counter_sale(jsonb_build_object(
    'id', p_id, 'sold_at', now(), 'payment_method', 'cash', 'note', null,
    'displayed_total', p_q * p_p - p_discount, 'bundle_discount', 0, 'owner_discount', p_discount,
    'total_amount', p_q * p_p - p_discount,
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', pg_temp.v(1), 'quantity', p_q,
      'charged_unit_price', p_p, 'bundle_id', null, 'net_line_total', p_q * p_p - p_discount))) || p_extra,
    'h-' || p_id, p_user) $$;
create function pg_temp.debt_sale(p_id uuid, p_user uuid, p_customer int, p_q int) returns jsonb language sql as $$
  select pg_temp.sell(p_id, p_user, p_q, 10, 0, jsonb_build_object('customer_id', pg_temp.c(p_customer),
    'payments', jsonb_build_array(jsonb_build_object('method', 'debt', 'amount', p_q * 10)))) $$;
create function pg_temp.balance(n int) returns numeric language sql as $$
  select balance from public.counter_customer_debts(public.default_store_id(), pg_temp.c(n)) $$;
create function pg_temp.moves(p_id uuid) returns bigint language sql as $$
  select count(*) from public.stock_movements where transaction_id = p_id $$;

-- AC 1: payment methods.
select results_eq(
  $$select code, active from public.payment_methods where store_id = public.default_store_id()
    and code in ('card_to_card', 'debt', 'other') order by code$$,
  $$values ('card_to_card'::text, true), ('debt'::text, true), ('other'::text, false)$$,
  'AC 1: kartdan karta and debt are payment methods; other is switched off');

-- AC 2: a split payment keeps one row per leg and the header says split.
select is((pg_temp.sell('00000000-0000-4000-8000-0000000e6d01', pg_temp.seller(), 4, 10, 0,
  '{"payments":[{"method":"cash","amount":30},{"method":"card_to_card","amount":10}]}'))->>'status',
  'posted', 'AC 2: a seller''s split sale posts');
select results_eq(
  $$select method, amount from public.counter_sale_payments where sale_id = '00000000-0000-4000-8000-0000000e6d01'
    order by method$$,
  $$values ('card_to_card'::text, 10.00::numeric), ('cash'::text, 30.00::numeric)$$,
  'AC 2: one payment row per leg');
select is((select payment_method from public.counter_sales where id = '00000000-0000-4000-8000-0000000e6d01'),
  'split', 'AC 2: the header method is split');
select is(jsonb_array_length((select public.counter_sale_json('00000000-0000-4000-8000-0000000e6d01'))->'payments'),
  2, 'AC 2: the sale result lists the legs');

-- AC 3: bad legs are refused.
select throws_ok($$select pg_temp.sell(gen_random_uuid(), pg_temp.owner(), 4, 10, 0,
  '{"payments":[{"method":"cash","amount":30},{"method":"card","amount":5}]}')$$, 'ST084', null,
  'AC 3: legs that do not sum to the total are refused');
select throws_ok($$select pg_temp.sell(gen_random_uuid(), pg_temp.owner(), 4, 10, 0,
  '{"payments":[{"method":"cash","amount":20},{"method":"cash","amount":20}]}')$$, 'ST084', null,
  'AC 3: a method twice is refused');
select throws_ok($$select pg_temp.sell(gen_random_uuid(), pg_temp.owner(), 4, 10, 0,
  '{"payments":[{"method":"other","amount":40}]}')$$, 'ST084', null, 'AC 3: other is refused');
select throws_ok($$select pg_temp.sell(gen_random_uuid(), pg_temp.owner(), 4, 10, 0,
  '{"payments":[{"method":"cash","amount":40},{"method":"card","amount":0}]}')$$, 'ST084', null,
  'AC 3: a 0 leg is refused');
select throws_ok($$select pg_temp.sell(gen_random_uuid(), pg_temp.owner(), 4, 10, 0,
  '{"payments":[{"method":"cash","amount":39.999},{"method":"card","amount":0.001}]}')$$, 'ST084', null,
  'AC 3: more than two decimals is refused');
select throws_ok($$select pg_temp.sell(gen_random_uuid(), pg_temp.owner(), 4, 10, 0,
  '{"payments":[{"method":"cash","amount":"40"}]}')$$, 'ST084', null, 'AC 3: an amount that is not a number is refused');

-- AC 4: without payments the old payment_method is one leg.
select is((select jsonb_agg(jsonb_build_object('method', p->'method', 'amount', p->'amount'))
  from jsonb_array_elements((pg_temp.sell('00000000-0000-4000-8000-0000000e6d02', pg_temp.owner(), 2, 10, 0, '{"payment_method":"card"}'))->'payments') p),
  '[{"method":"card","amount":20.00}]'::jsonb, 'AC 4: payment_method alone pays the whole total');

-- AC 5: a debt leg needs a till customer of the store.
select throws_ok($$select pg_temp.sell(gen_random_uuid(), pg_temp.owner(), 2, 10, 0,
  '{"payments":[{"method":"debt","amount":20}]}')$$, 'ST085', null, 'AC 5: debt without a customer is refused');
select throws_ok($$select pg_temp.sell(gen_random_uuid(), pg_temp.owner(), 2, 10, 0,
  '{"customer_id":"00000000-0000-4000-8000-0000000e6cff","payments":[{"method":"debt","amount":20}]}')$$, 'ST085', null,
  'AC 5: an unknown customer is refused');

-- AC 6-7: a seller's debt within the default limit (100) posts and counts.
select is((pg_temp.debt_sale('00000000-0000-4000-8000-0000000e6d03', pg_temp.seller(), 1, 6))->>'status', 'posted',
  'AC 6: a seller''s debt of 60 within the limit of 100 posts');
select is(pg_temp.balance(1), 60.00::numeric, 'AC 7: the balance is 60');
select is((select effective_limit from public.counter_customer_debts(public.default_store_id(), pg_temp.c(1))),
  100.00::numeric, 'AC 7: the store default limit of 100 applies');

-- AC 8: above the limit a seller's sale waits for the owner; nothing moves or counts.
select is((pg_temp.debt_sale('00000000-0000-4000-8000-0000000e6d04', pg_temp.seller(), 1, 5))->'approval_reasons',
  '["debt_limit"]'::jsonb, 'AC 8: 60 + 50 above 100 waits for the owner with debt_limit');
select is((select status || '/' || needs_owner_reason from public.counter_sales
  where id = '00000000-0000-4000-8000-0000000e6d04'), 'needs_owner/approval', 'AC 8: the sale is held for approval');
select is(pg_temp.moves('00000000-0000-4000-8000-0000000e6d04'), 0::bigint, 'AC 8: a held sale moves no stock');
select is(pg_temp.balance(1), 60.00::numeric, 'AC 8: a held sale counts no debt');

-- AC 9: the owner approves; stock moves and the debt counts.
select is((public.post_pending_counter_sale('00000000-0000-4000-8000-0000000e6d04', pg_temp.owner()))->>'status',
  'posted', 'AC 9: the owner approves the held sale');
select is(pg_temp.moves('00000000-0000-4000-8000-0000000e6d04'), 1::bigint, 'AC 9: approval moves the stock');
select is(pg_temp.balance(1), 110.00::numeric, 'AC 9: the approved debt counts');

-- AC 10: the owner has no limit; a limit of 0 turns debt off for that customer (rules §5); an own limit replaces
-- the default.
select is((pg_temp.debt_sale('00000000-0000-4000-8000-0000000e6d05', pg_temp.owner(), 3, 20))->>'status', 'posted',
  'AC 10: the owner''s debt of 200 posts above every limit');
select throws_ok($$ select pg_temp.debt_sale('00000000-0000-4000-8000-0000000e6d06', pg_temp.seller(), 2, 1) $$,
  'ST091', NULL, 'AC 10: own limit 0 refuses a seller''s debt (ST091)');
select throws_ok($$ select pg_temp.debt_sale('00000000-0000-4000-8000-0000000e6d0a', pg_temp.owner(), 2, 1) $$,
  'ST091', NULL, 'AC 10: own limit 0 refuses the owner''s debt too (ST091)');
select is((pg_temp.debt_sale('00000000-0000-4000-8000-0000000e6d07', pg_temp.seller(), 3, 20))->>'status', 'posted',
  'AC 10: own limit 500 lets a seller give 200 more (400 in all)');

-- AC 11: the store cap (1000 by default) counts all open debt; switched off it does not.
insert into public.counter_settings (store_id, debt_cap_amount, updated_by)
values (public.default_store_id(), 450, pg_temp.owner());
select is((pg_temp.debt_sale('00000000-0000-4000-8000-0000000e6d08', pg_temp.seller(), 3, 1))->'approval_reasons',
  '["debt_cap"]'::jsonb, 'AC 11: 510 open debt + 10 above a cap of 450 waits with debt_cap');
update public.counter_settings set debt_cap_enabled = false where store_id = public.default_store_id();
select is((pg_temp.debt_sale('00000000-0000-4000-8000-0000000e6d09', pg_temp.seller(), 3, 1))->>'status', 'posted',
  'AC 11: with the cap off the same debt posts');
select is(public.counter_store_open_debt(public.default_store_id()), 520.00::numeric,
  'AC 11: the store''s open debt is 520');

-- AC 12: repayments and write-offs.
select throws_ok($$select public.record_counter_debt_entry(pg_temp.c(1), 'repayment', 110.01, 'cash', null,
  pg_temp.seller())$$, 'ST086', null, 'AC 12: a repayment above the balance is refused');
select throws_ok($$select public.record_counter_debt_entry(pg_temp.c(1), 'repayment', 0, 'cash', null,
  pg_temp.seller())$$, 'ST086', null, 'AC 12: a repayment of 0 is refused');
select is((public.record_counter_debt_entry(pg_temp.c(1), 'repayment', 30, 'card_to_card', null, pg_temp.seller()))
  ->>'balance', '80.00', 'AC 12: a seller''s repayment of 30 leaves 80');
select throws_ok($$select public.record_counter_debt_entry(pg_temp.c(1), 'write_off', 10, null, 'lost',
  pg_temp.seller())$$, 'RB001', null, 'AC 12: a seller may not write debt off');
select throws_ok($$select public.record_counter_debt_entry(pg_temp.c(1), 'repayment', 10, 'cash', null,
  '00000000-0000-4000-8000-0000000e6a03')$$, 'RB001', null, 'AC 12: a customer account may not record a repayment');
select throws_ok($$select public.record_counter_debt_entry(pg_temp.c(1), 'write_off', 10, null, null,
  pg_temp.owner())$$, 'ST090', null, 'AC 12: a write-off needs a reason');
select is((public.record_counter_debt_entry(pg_temp.c(1), 'write_off', 10, null, 'Köçüb getdi', pg_temp.owner()))
  ->>'balance', '70.00', 'AC 12: the owner writes 10 off with a reason');
select throws_ok($$update public.counter_debt_entries set amount = 1 where customer_id = pg_temp.c(1)$$, 'ST088', null,
  'AC 12: debt entries are never changed');
select throws_ok($$delete from public.counter_debt_entries where customer_id = pg_temp.c(1)$$, 'ST088', null,
  'AC 12: debt entries are never deleted');

-- AC 13: payments pay the oldest debt first; owed since moves to the oldest sale not yet covered.
select is((select owed_since from public.counter_customer_debts(public.default_store_id(), pg_temp.c(1))),
  (select posting_date from public.counter_sales where id = '00000000-0000-4000-8000-0000000e6d03'),
  'AC 13: 40 paid of the first 60: owed since the first sale');
select public.record_counter_debt_entry(pg_temp.c(1), 'repayment', 20, 'cash', null, pg_temp.owner());
select is((select owed_since from public.counter_customer_debts(public.default_store_id(), pg_temp.c(1))),
  (select resolved_at from public.counter_sales where id = '00000000-0000-4000-8000-0000000e6d04'),
  'AC 13: the first sale paid off: owed since the approved second sale');

-- AC 14: a debt unpaid past the overdue days blocks a seller's new debt.
set local session_replication_role = replica;
update public.counter_sales set posting_date = now() - interval '40 days', resolved_at = now() - interval '40 days'
where id in ('00000000-0000-4000-8000-0000000e6d03', '00000000-0000-4000-8000-0000000e6d04');
set local session_replication_role = origin;
select is((select overdue from public.counter_customer_debts(public.default_store_id(), pg_temp.c(1))), true,
  'AC 14: unpaid for 40 days is overdue');
select is((pg_temp.debt_sale('00000000-0000-4000-8000-0000000e6d10', pg_temp.seller(), 1, 1))->'approval_reasons',
  '["debt_overdue"]'::jsonb, 'AC 14: a seller''s new debt to an overdue customer waits with debt_overdue');

-- AC 15: a void may not leave repayments above the debt.
select public.record_counter_debt_entry(pg_temp.c(3), 'repayment', 300, 'cash', null, pg_temp.owner());
select throws_ok($$select public.void_counter_sale('00000000-0000-4000-8000-0000000e6d07', 'mistake', pg_temp.owner())$$,
  'ST087', null, 'AC 15: voiding a debt sale already paid for is refused');
select is((public.void_counter_sale('00000000-0000-4000-8000-0000000e6d09', 'mistake', pg_temp.owner()))->>'status',
  'voided', 'AC 15: voiding an unpaid debt sale works');

-- AC 16-17: a seller's price cuts plus the sale discount above 10% of the list total wait for the owner.
select is((pg_temp.sell(gen_random_uuid(), pg_temp.seller(), 10, 10, 10, '{}'))->>'status', 'posted',
  'AC 16: a seller''s sale discount of 10% posts');
select is((pg_temp.sell(gen_random_uuid(), pg_temp.seller(), 10, 9.5, 6, '{}'))->'approval_reasons',
  '["discount_limit"]'::jsonb, 'AC 17: a 5% price cut plus a 6% sale discount waits with discount_limit');
select is((pg_temp.sell(gen_random_uuid(), pg_temp.owner(), 10, 6, 0, '{}'))->>'status', 'posted',
  'AC 17: the owner''s 40% cut posts');

-- AC 18: raises follow the store setting.
select is((pg_temp.sell(gen_random_uuid(), pg_temp.seller(), 1, 15, 0, '{}'))->>'status', 'posted',
  'AC 18: a seller may sell above the standard price by default');
update public.counter_settings set above_list_max_pct = 20 where store_id = public.default_store_id();
select throws_ok($$select pg_temp.sell(gen_random_uuid(), pg_temp.seller(), 1, 12.01, 0, '{}')$$, 'ST083', null,
  'AC 18: above the maximum raise of 20% is refused');
update public.counter_settings set allow_above_list = false where store_id = public.default_store_id();
select throws_ok($$select pg_temp.sell(gen_random_uuid(), pg_temp.seller(), 1, 10.01, 0, '{}')$$, 'ST083', null,
  'AC 18: with raises off any raise is refused');

-- AC 19: below cost waits for the owner.
update public.counter_settings set discount_limit_pct = 30 where store_id = public.default_store_id();
select is((pg_temp.sell(gen_random_uuid(), pg_temp.seller(), 1, 4, 0, '{}'))->'approval_reasons',
  '["discount_limit", "below_cost"]'::jsonb, 'AC 19: a sale at 4 against a cost of 5 waits with below_cost too');

-- AC 20: the seller withdraws their own held sale; nobody else can, and a sale no longer waiting cannot be.
select throws_ok($$select public.withdraw_counter_sale('00000000-0000-4000-8000-0000000e6d08', pg_temp.owner())$$,
  'ST016', null, 'AC 20: only the seller who rang it up may withdraw it');
select throws_ok($$select public.withdraw_counter_sale('00000000-0000-4000-8000-0000000e6d07', pg_temp.seller())$$,
  'ST025', null, 'AC 20: a posted sale cannot be withdrawn');
select is((public.withdraw_counter_sale('00000000-0000-4000-8000-0000000e6d08', pg_temp.seller()))->>'status',
  'voided', 'AC 20: the seller withdraws a held sale');
select is((select void_reason from public.counter_sales where id = '00000000-0000-4000-8000-0000000e6d08'),
  'withdrawn by the seller', 'AC 20: the withdrawal is a void with its reason');

-- Audit M1: the owner reverses a repayment typed by mistake, once, with a reason; the amount goes back on the balance.
create function pg_temp.c3_repayment() returns uuid language sql as $$
  select id from public.counter_debt_entries where customer_id = pg_temp.c(3) and kind = 'repayment' $$;
select is(pg_temp.balance(3), 100.00::numeric, 'M1: Cavid owes 100 after the 300 repayment');
select throws_ok($$select public.reverse_counter_debt_entry(pg_temp.c3_repayment(), 'typo', pg_temp.seller())$$,
  'RB001', null, 'M1: a seller may not reverse a debt entry');
select throws_ok($$select public.reverse_counter_debt_entry(pg_temp.c3_repayment(), ' ', pg_temp.owner())$$,
  'ST090', null, 'M1: a reversal needs a reason');
select is((public.reverse_counter_debt_entry(pg_temp.c3_repayment(), 'typed 300 for 30', pg_temp.owner()))->>'balance',
  '400.00', 'M1: the reversal puts the 300 back on the balance');
select throws_ok($$select public.reverse_counter_debt_entry(pg_temp.c3_repayment(), 'again', pg_temp.owner())$$,
  'ST092', null, 'M1: an entry is reversed at most once');
select throws_ok($$select public.reverse_counter_debt_entry(
    (select id from public.counter_debt_entries where reverses_entry_id = pg_temp.c3_repayment()), 'x', pg_temp.owner())$$,
  'ST092', null, 'M1: a reversal cannot itself be reversed');

-- Audit M3: a held debt sale is refused at approval when the customer's limit is now 0 (rules §5).
update public.counter_customers set debt_limit = 0 where id = pg_temp.c(1);
select throws_ok($$select public.post_pending_counter_sale('00000000-0000-4000-8000-0000000e6d10', pg_temp.owner())$$,
  'ST091', null, 'M3: approving a held debt sale for a customer now at limit 0 is refused');

-- Audit m1: a till count typed on a sale held for approval is written as a correction at once.
select public.set_variant_stock_safe(pg_temp.v(2), 1, pg_temp.owner());
select is((public.post_counter_sale(jsonb_build_object(
    'id', '00000000-0000-4000-8000-0000000e6d11', 'sold_at', now(), 'payment_method', 'cash', 'note', null,
    'displayed_total', 12, 'bundle_discount', 0, 'owner_discount', 0, 'total_amount', 12,
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', pg_temp.v(2), 'quantity', 3,
      'charged_unit_price', 4, 'bundle_id', null, 'net_line_total', 12, 'counted_quantity', 3))),
    'h-e6d11', pg_temp.seller()))->>'status', 'needs_owner', 'm1: a seller''s sale below cost with a count waits');
select is((select quantity_delta from public.stock_movements
  where transaction_id = '00000000-0000-4000-8000-0000000e6d11' and reason = 'stocktake_correction')::int, 2,
  'm1: the count of 3 against 1 on hand is written as +2 while the sale waits');

-- Store isolation: another store's id reads nothing.
select is((select count(*) from public.counter_customer_debts('00000000-0000-4000-8000-0000000e6eee', null)), 0::bigint,
  'another store''s id reads no debts');

select * from finish();
rollback;

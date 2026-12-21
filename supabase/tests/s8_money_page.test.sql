-- Slice S8 (docs/archive/tasks/s8-money-page.md): expenses (AC 1-3), the bank: start, commission, card days, payouts,
-- kartdan karta, transfers and checks (AC 4-10), the money summary (AC 11-13) and who may do what (AC 14).
-- Fixed id prefix 00000000-0000-4000-8000-0000000f8...; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(67);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000f8a01', 's8-owner@example.invalid'),
  ('00000000-0000-4000-8000-0000000f8a02', 's8-seller@example.invalid'),
  ('00000000-0000-4000-8000-0000000f8a03', 's8-courier@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000f8a01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-0000000f8a02';
update public.users set role = 'courier', store_role_id = null where id = '00000000-0000-4000-8000-0000000f8a03';
set local session_replication_role = origin;

insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000f8b00', 'pgtap-s8-money', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-0000000f8b01', '00000000-0000-4000-8000-0000000f8b00', 'S8-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-0000000f8b01', 5, false);
select public.set_variant_stock_safe('00000000-0000-4000-8000-0000000f8b01', 1000, '00000000-0000-4000-8000-0000000f8a01');

create temp table s8 (k text primary key, v jsonb);
create function pg_temp.owner() returns uuid language sql as $$ select '00000000-0000-4000-8000-0000000f8a01'::uuid $$;
create function pg_temp.seller() returns uuid language sql as $$ select '00000000-0000-4000-8000-0000000f8a02'::uuid $$;
create function pg_temp.courier() returns uuid language sql as $$ select '00000000-0000-4000-8000-0000000f8a03'::uuid $$;
create function pg_temp.k(p text) returns jsonb language sql as $$ select v from s8 where k = p $$;
create function pg_temp.keep(p text, p_v jsonb) returns jsonb language sql as $$
  insert into s8 values (p, p_v) on conflict (k) do update set v = excluded.v returning v $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Baku')::date $$;
create function pg_temp.cash() returns numeric language sql as $$
  select (public.cash_box_state(pg_temp.owner()) ->> 'expected')::numeric $$;
create function pg_temp.bank(p text) returns jsonb language sql as $$ select public.bank_state(pg_temp.owner()) -> p $$;
create function pg_temp.sell(p_id uuid, p_q int, p_payments jsonb) returns jsonb language sql as $$
  select public.post_counter_sale(jsonb_build_object(
    'id', p_id, 'sold_at', now(), 'payment_method', 'cash', 'note', null,
    'displayed_total', p_q * 10, 'bundle_discount', 0, 'owner_discount', 0, 'total_amount', p_q * 10,
    'payments', p_payments, 'customer_id', null,
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1,
      'variant_id', '00000000-0000-4000-8000-0000000f8b01'::uuid, 'quantity', p_q,
      'charged_unit_price', 10, 'bundle_id', null, 'net_line_total', p_q * 10))),
    'h-' || p_id, pg_temp.owner()) $$;

-- AC 14: who may see the money page.
select throws_ok($$select public.bank_state(pg_temp.seller())$$, 'ST170', null, 'AC 14: a seller sees no bank');
select throws_ok($$select public.bank_state(pg_temp.courier())$$, 'ST170', null, 'AC 14: a courier sees no bank');
select throws_ok($$select public.money_summary(pg_temp.today(), pg_temp.today(), pg_temp.seller())$$, 'ST170', null,
  'AC 14: a seller sees no profit');
select throws_ok($$select public.money_activity(pg_temp.today(), pg_temp.today(), pg_temp.seller())$$, 'ST170', null,
  'AC 14: a seller sees no expense list');

-- AC 1-3: expenses.
select throws_ok($$select public.record_expense('rent', 15, 'cash', pg_temp.today(), 'x', pg_temp.seller(), null,
  pg_temp.seller())$$, 'ST121', null, 'AC 2: a cash expense needs a started cash box');
select lives_ok($$select public.start_cash_box('{"100":1}', pg_temp.owner())$$, 'the owner starts the cash box');
select is(pg_temp.sell('00000000-0000-4000-8000-0000000f8d01', 2, '[{"method":"cash","amount":20}]') ->> 'status',
  'posted', 'a cash sale');
select is(pg_temp.cash(), 120.00, 'expected cash after the cash sale');
select throws_ok($$select public.record_expense('rent', 15, 'cash', pg_temp.today(), 'x', pg_temp.seller(), null,
  pg_temp.courier())$$, 'ST170', null, 'AC 2: a courier records no expense');
select throws_ok($$select public.record_expense('rent', 15, 'bank', pg_temp.today(), 'x', null, null,
  pg_temp.seller())$$, 'ST170', null, 'AC 2: a seller records no bank expense');
select throws_ok($$select public.record_expense('rent', 15, 'cash', pg_temp.today() - 1, 'x', pg_temp.seller(), null,
  pg_temp.seller())$$, 'ST170', null, 'AC 2: a seller records only today''s cash expense');
select throws_ok($$select public.record_expense('stock', 15, 'cash', pg_temp.today(), 'x', pg_temp.seller(), null,
  pg_temp.seller())$$, 'ST171', null, 'AC 1: buying stock is not an expense category');
select throws_ok($$select public.record_expense('rent', 0, 'cash', pg_temp.today(), 'x', pg_temp.seller(), null,
  pg_temp.seller())$$, 'ST171', null, 'AC 1: an amount above 0');
select throws_ok($$select public.record_expense('rent', 15, 'cash', pg_temp.today() + 1, 'x', pg_temp.seller(), null,
  pg_temp.owner())$$, 'ST171', null, 'AC 1: no expense in the future');
select throws_ok($$select public.record_expense('rent', 15, 'cash', pg_temp.today(), ' ', pg_temp.seller(), null,
  pg_temp.owner())$$, 'ST171', null, 'AC 1: a note is required');
select throws_ok($$select public.record_expense('rent', 15, 'cash', pg_temp.today(), 'x', null, null,
  pg_temp.owner())$$, 'ST171', null, 'AC 2: a cash expense names who paid');
select pg_temp.keep('e1', public.record_expense('transport', 15, 'cash', pg_temp.today(), 'Taksi',
  pg_temp.seller(), '00000000-0000-4000-8000-0000000f8e01', pg_temp.seller()));
select is(pg_temp.cash(), 105.00, 'AC 2: a cash expense lowers expected cash at once');
select is((public.cash_box_state(pg_temp.owner()) -> 'period' ->> 'expense')::numeric, -15.00,
  'AC 2: the cash box period shows the expense line');
select is(public.record_expense('transport', 15, 'cash', pg_temp.today(), 'Taksi', pg_temp.seller(),
  '00000000-0000-4000-8000-0000000f8e01', pg_temp.seller()) ->> 'id', pg_temp.k('e1') ->> 'id',
  'AC 3: a resent request records once');
select throws_ok($$select public.record_expense('transport', 16, 'cash', pg_temp.today(), 'Taksi', pg_temp.seller(),
  '00000000-0000-4000-8000-0000000f8e01', pg_temp.seller())$$, 'ST171', null, 'AC 3: a key used for another expense');
select is(pg_temp.cash(), 105.00, 'AC 3: the resent request changed nothing');
select throws_ok($$select public.reverse_expense((pg_temp.k('e1') ->> 'id')::uuid, 'wrong', pg_temp.seller())$$,
  'ST170', null, 'AC 3: a seller cannot reverse an expense');
select throws_ok($$select public.reverse_expense((pg_temp.k('e1') ->> 'id')::uuid, ' ', pg_temp.owner())$$,
  'ST172', null, 'AC 3: a reversal needs a reason');
select lives_ok($$select public.reverse_expense((pg_temp.k('e1') ->> 'id')::uuid, 'typed twice', pg_temp.owner())$$,
  'AC 3: the owner reverses an expense');
select is(pg_temp.cash(), 120.00, 'AC 3: the reversal puts the cash back');
select throws_ok($$select public.reverse_expense((pg_temp.k('e1') ->> 'id')::uuid, 'again', pg_temp.owner())$$,
  'ST172', null, 'AC 3: an expense is reversed once');
select throws_ok($$update public.expenses set amount = 1 where id = (pg_temp.k('e1') ->> 'id')::uuid$$, 'ST179', null,
  'expenses are append-only');
select throws_ok($$select public.record_expense('rent', 48, 'bank', pg_temp.today(), 'Kirayə', null, null,
  pg_temp.owner())$$, 'ST173', null, 'AC 2: a bank expense needs a started bank');

-- AC 4-5: start the bank, the commission rate.
select is((pg_temp.bank('started'))::boolean, false, 'AC 4: a new store has no bank');
select throws_ok($$select public.start_bank(1000, pg_temp.seller())$$, 'ST170', null, 'AC 4: a seller cannot start it');
select throws_ok($$select public.start_bank(-1, pg_temp.owner())$$, 'ST173', null, 'AC 4: the start is 0 or more');
select lives_ok($$select public.start_bank(1000, pg_temp.owner())$$, 'AC 4: the owner starts the bank');
select throws_ok($$select public.start_bank(1000, pg_temp.owner())$$, 'ST173', null, 'AC 4: the bank starts once');
select throws_ok($$select public.set_bank_commission(10.01, pg_temp.owner())$$, 'ST177', null,
  'AC 5: the rate is at most 10%');
select throws_ok($$select public.set_bank_commission(2, pg_temp.seller())$$, 'ST170', null,
  'AC 5: only the owner sets the rate');
select lives_ok($$select public.set_bank_commission(2, pg_temp.owner())$$, 'AC 5: the owner sets 2%');

-- AC 6-7: card days and kartdan karta.
select is(pg_temp.sell('00000000-0000-4000-8000-0000000f8d02', 10, '[{"method":"card","amount":100}]') ->> 'status',
  'posted', 'a card sale');
select is(pg_temp.sell('00000000-0000-4000-8000-0000000f8d03', 5, '[{"method":"card_to_card","amount":50}]')
  ->> 'status', 'posted', 'a kartdan karta sale');
select is((pg_temp.bank('card_days') -> 0 ->> 'card_total')::numeric, 100.00, 'AC 6: today is a card day of 100');
select is((pg_temp.bank('card_days') -> 0 ->> 'paid')::boolean, false, 'AC 6: not received yet');
select is((pg_temp.bank('card_days') -> 0 ->> 'estimated_commission')::numeric, 2.00, 'AC 6: estimated commission 2%');
select is((pg_temp.bank('in_transit'))::text::numeric, 100.00, 'AC 8: 100 is on its way');
select is((pg_temp.bank('expected_in_bank'))::text::numeric, 1050.00, 'AC 7: kartdan karta reaches the bank at once');

-- AC 6: payouts.
select throws_ok($$select public.record_bank_payout(array[pg_temp.today()], 100.01, null, pg_temp.owner())$$, 'ST175',
  null, 'AC 6: more than the card total did not come from these days');
select throws_ok($$select public.record_bank_payout(array[pg_temp.today() - 1], 1, null, pg_temp.owner())$$, 'ST175',
  null, 'AC 6: a day with no card money is not a card day');
select pg_temp.keep('p1', public.record_bank_payout(array[pg_temp.today()], 98, '00000000-0000-4000-8000-0000000f8e02',
  pg_temp.owner()));
select is((pg_temp.k('p1') ->> 'commission')::numeric, 2.00, 'AC 6: the difference is the commission');
select is(public.record_bank_payout(array[pg_temp.today()], 98, '00000000-0000-4000-8000-0000000f8e02', pg_temp.owner())
  ->> 'id', pg_temp.k('p1') ->> 'id', 'AC 6: a resent payout records once');
select throws_ok($$select public.record_bank_payout(array[pg_temp.today()], 98, null, pg_temp.owner())$$, 'ST175', null,
  'AC 6: a received day is not received twice');
select is((pg_temp.bank('expected_in_bank'))::text::numeric, 1148.00, 'AC 8: the payout is in the bank');
select is((pg_temp.bank('in_transit'))::text::numeric, 0.00, 'AC 8: nothing on its way');

-- AC 2, 9: bank expense, transfers.
select lives_ok($$select public.record_expense('rent', 48, 'bank', pg_temp.today(), 'Kirayə', null, null,
  pg_temp.owner())$$, 'AC 2: a bank expense');
select throws_ok($$select public.record_bank_movement('transfer_in', 0, 'x', null, pg_temp.owner())$$, 'ST174', null,
  'AC 9: an amount above 0');
select throws_ok($$select public.record_bank_movement('fee', 5, 'x', null, pg_temp.owner())$$, 'ST174', null,
  'AC 9: only transfers in and out');
select lives_ok($$select public.record_bank_movement('transfer_out', 100, 'to my own card', null, pg_temp.owner())$$,
  'AC 9: a transfer out');
select is((pg_temp.bank('expected_in_bank'))::text::numeric, 1000.00,
  'AC 8: expected = start + payout + kartdan karta - expense - transfer out');

-- AC 10: balance check.
select throws_ok($$select public.record_bank_check(990, null, null, pg_temp.owner())$$, 'ST176', null,
  'AC 10: a difference needs a reason');
select is((public.record_bank_check(990, 'unknown', 'bank app', pg_temp.owner()) ->> 'difference')::numeric, -10.00,
  'AC 10: the check keeps the difference');
select is((pg_temp.bank('expected_in_bank'))::text::numeric, 990.00, 'AC 10: the check is the new base');
select lives_ok($$select public.reverse_bank_payout((pg_temp.k('p1') ->> 'id')::uuid, 'wrong day', pg_temp.owner())$$,
  'AC 6: the owner undoes a payout');
select is((pg_temp.bank('expected_in_bank'))::text::numeric, 892.00, 'AC 6: the undone payout leaves the bank');
select is((pg_temp.bank('card_days') -> 0 ->> 'paid')::boolean, false, 'AC 6: the day is on its way again');

-- AC 11-13: the money summary.
select throws_ok($$select public.money_summary(pg_temp.today(), pg_temp.today() - 1, pg_temp.owner())$$, 'ST178', null,
  'AC 11: from is not after to');
select pg_temp.keep('sum', public.money_summary(pg_temp.today(), pg_temp.today(), pg_temp.owner()));
select is((pg_temp.k('sum') ->> 'revenue')::numeric, 170.00, 'AC 11: revenue of the day''s till sales');
select is((pg_temp.k('sum') ->> 'cogs')::numeric, 85.00, 'AC 11: cost of goods from the kept unit cost');
select is((pg_temp.k('sum') ->> 'expenses_total')::numeric, 48.00, 'AC 12: expenses without the reversed one');
select is((pg_temp.k('sum') ->> 'net_profit')::numeric, 35.00,
  'AC 12: net = gross 85 - expenses 48 - estimated commission 2');
select is((pg_temp.k('sum') -> 'money_in' ->> 'card')::numeric, 100.00, 'AC 13: money in by card');

select * from finish();
rollback;

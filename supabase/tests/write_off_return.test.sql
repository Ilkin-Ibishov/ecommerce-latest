-- #807 (docs/rules/05-counter.md §5): a return of a debt sale that the owner wrote off gives no money back for the
-- written-off part; the goods came back, so that part comes off the write-off loss. Debt is settled oldest first per
-- customer, so a write-off belongs to the sales it settled, not to any sale of the customer. Cases 1-9 of the issue's
-- acceptance criteria. Ids use the prefix 00000000-0000-4000-8000-000000807...; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(55);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000807a01', 'wo-return-owner@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000807a01';
set local session_replication_role = origin;

insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000807b00', 'pgtap-807-returns', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock) values
  ('00000000-0000-4000-8000-000000807b01', '00000000-0000-4000-8000-000000807b00', 'WO-807-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000000807b01', 5, false);
insert into public.stock_movements (variant_id, quantity_delta, reason) values
  ('00000000-0000-4000-8000-000000807b01', 200, 'manual_adjustment');
insert into public.counter_customers (id, name, phone, debt_limit, created_by)
select ('00000000-0000-4000-8000-000000807c0' || n)::uuid, 'WO customer ' || n, '+99450807000' || n, 1000,
  '00000000-0000-4000-8000-000000807a01'
from generate_series(1, 9) n;

create function pg_temp.owner() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000807a01'::uuid $$;
create function pg_temp.c(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000807c0' || n)::uuid $$;
create function pg_temp.s(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000807d' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.balance(n int) returns numeric language sql as $$
  select balance from public.counter_customer_debts(public.default_store_id(), pg_temp.c(n)) $$;
create function pg_temp.day(p_back int) returns date language sql as $$ select (now() at time zone 'Asia/Baku')::date - p_back $$;
-- Keep same-day timestamps on Baku's today even right after 00:00 Asia/Baku, while preserving oldest-first order.
create function pg_temp.ts(p_mins int) returns timestamptz language sql as $$
  select case
    when p_mins >= 1440 then now() - make_interval(mins => p_mins)
    else (pg_temp.day(0)::timestamp at time zone 'Asia/Baku') + (1000 - p_mins) * interval '1 microsecond'
  end
$$;
-- A debt sale p_sale of q units at 10 to customer n, dated p_mins minutes ago (sales and entries are dated apart,
-- since now() is one moment in a transaction and debt is settled oldest first).
create function pg_temp.sell(p_sale int, p_n int, p_q int, p_mins int) returns text language plpgsql as $$
declare v jsonb;
begin
  v := public.post_counter_sale(jsonb_build_object(
    'id', pg_temp.s(p_sale), 'sold_at', now(), 'payment_method', 'cash', 'note', null,
    'displayed_total', p_q * 10, 'bundle_discount', 0, 'owner_discount', 0, 'total_amount', p_q * 10,
    'customer_id', pg_temp.c(p_n), 'payments', jsonb_build_array(jsonb_build_object('method', 'debt', 'amount', p_q * 10)),
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', '00000000-0000-4000-8000-000000807b01',
      'quantity', p_q, 'charged_unit_price', 10, 'bundle_id', null, 'net_line_total', p_q * 10))),
    'h-807-' || p_sale, pg_temp.owner());
  set local session_replication_role = replica;
  update public.counter_sales set posting_date = pg_temp.ts(p_mins) where id = pg_temp.s(p_sale);
  set local session_replication_role = origin;
  return v->>'status';
end $$;
-- A repayment or write-off by the owner, dated p_mins minutes ago.
-- #818: an entry carries its insert's moment, not now(), so the new entry is found by the id the call returns.
create function pg_temp.entry(p_n int, p_kind text, p_amount numeric, p_mins int) returns void language plpgsql as $$
declare v jsonb;
begin
  v := public.record_counter_debt_entry(pg_temp.c(p_n), p_kind, p_amount,
    case when p_kind = 'repayment' then 'cash' end, case when p_kind = 'write_off' then 'Gave up' end, pg_temp.owner());
  set local session_replication_role = replica;
  update public.counter_debt_entries set created_at = pg_temp.ts(p_mins) where id = (v ->> 'entry_id')::uuid;
  set local session_replication_role = origin;
end $$;
create function pg_temp.ret(p_sale int, p_q int) returns uuid language sql as $$
  select (public.create_customer_return(jsonb_build_object('source', 'counter_sale', 'sale_id', pg_temp.s(p_sale),
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'quantity', p_q, 'reason', 'change_of_mind'))),
    'wo-807-' || p_sale || '-' || p_q, 'h-wo-807-' || p_sale || '-' || p_q, pg_temp.owner())->>'id')::uuid $$;
create function pg_temp.refunds(p_id uuid) returns text language sql as $$
  select string_agg(method || ' ' || amount, ', ' order by method) from public.customer_return_refunds where return_id = p_id $$;
create function pg_temp.loss(p_back int) returns numeric language plpgsql as $$
declare v numeric;
begin
  perform set_config('request.jwt.claims', '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}', true);
  select coalesce(sum(r.value), 0) into v from public.get_loss_report(pg_temp.day(p_back), pg_temp.day(p_back)) r
  where r.kind = 'debt_write_off';
  perform set_config('request.jwt.claims', '', true);
  return v;
end $$;
create function pg_temp.money(p_f text) returns numeric language sql as $$
  select (public.money_summary(pg_temp.day(0), pg_temp.day(0), pg_temp.owner()) ->> p_f)::numeric $$;
create function pg_temp.till() returns numeric language sql as $$
  select (public.cash_box_totals('00000000-0000-4000-8000-000000000001') ->> 'return_refund_cash')::numeric $$;
create temp table base (k text primary key, v numeric);
create function pg_temp.d(p_k text, p_now numeric) returns numeric language sql as $$ select p_now - (select v from base where k = p_k) $$;
insert into base values ('loss', pg_temp.loss(0)), ('loss2', pg_temp.loss(2)), ('wo', pg_temp.money('debt_written_off'));
create temp table k (name text primary key, id uuid);

-- Customer 1: a 100.00 debt sale, all written off.
select is(pg_temp.sell(1, 1, 10, 60), 'posted', 'a debt sale of 100 posts');
select lives_ok($$select pg_temp.entry(1, 'write_off', 100, 50)$$, 'the owner writes the 100 off');
select is(pg_temp.d('loss', pg_temp.loss(0)), 100.00::numeric, 'the write-off is a loss of 100');

-- Cases 2 and 9: 40.00 of goods back: no money, the till is untouched, the loss drops to 60.
insert into base values ('till', pg_temp.till());
insert into k values ('r1', pg_temp.ret(1, 4));
select is(pg_temp.refunds((select id from k where name = 'r1')), 'write_off 40.00',
  'case 2: the written-off part comes off the write-off, no cash');
select is(pg_temp.d('till', pg_temp.till()), 0::numeric, 'case 9: no cash leaves the till');
select is(pg_temp.balance(1), 0.00::numeric, 'case 2: the customer still owes nothing');
select is((select count(*)::int from public.counter_debt_entries where return_id = (select id from k where name = 'r1')), 0,
  'case 2: no debt entry for the written-off part');
select is(pg_temp.d('loss', pg_temp.loss(0)), 60.00::numeric, 'case 2: the loss report shows 60 left');
select is(pg_temp.d('wo', pg_temp.money('debt_written_off')), 60.00::numeric, 'case 2: the money page shows 60 written off');
select is((public.money_summary(pg_temp.day(0), pg_temp.day(0), pg_temp.owner()) -> 'refunds' ->> 'write_off')::numeric,
  40.00::numeric, 'case 9: the money page lists the 40 as taken off a written-off debt');
select is(public.exchange_needs((select id from k where name = 'r1')), '[]'::jsonb,
  'an exchange needs nothing back for the written-off part');

-- Case 7: the write-off that the return used cannot be reversed.
select throws_ok($$select public.reverse_counter_debt_entry((select id from public.counter_debt_entries
    where customer_id = pg_temp.c(1) and kind = 'write_off'), 'oops', pg_temp.owner())$$, 'ST092', null,
  'case 7: a write-off a return used is not reversed');

-- Cases 1 and 5: the rest comes back; together the returns never take more than the sale's debt leg.
insert into k values ('r2', pg_temp.ret(1, 6));
select is(pg_temp.refunds((select id from k where name = 'r2')), 'write_off 60.00', 'case 1: the rest is written off too');
select is(pg_temp.d('loss', pg_temp.loss(0)), 0.00::numeric, 'case 1: with every unit back the write-off is no loss');
select is(pg_temp.balance(1), 0.00::numeric, 'case 1: the customer owes nothing');

-- Case 3: repaid 60, then 40 written off, 60.00 of goods back: 40 off the write-off, 20 in cash.
select is(pg_temp.sell(2, 2, 10, 60), 'posted', 'customer 2: a debt sale of 100');
select lives_ok($$select pg_temp.entry(2, 'repayment', 60, 50); select pg_temp.entry(2, 'write_off', 40, 40)$$,
  'customer 2 repays 60 and the owner writes 40 off');
insert into k values ('r3', pg_temp.ret(2, 6));
select is(pg_temp.refunds((select id from k where name = 'r3')), 'cash 20.00, write_off 40.00',
  'case 3: the written-off part first, then what was repaid comes back in cash');
select is(pg_temp.balance(2), 0.00::numeric, 'case 3: the customer owes nothing');

-- Several sales, write-off first in time: sale 3 (100) written off, later sale 4 (50) repaid in cash. Sale 4 back is
-- cash: the write-off settled sale 3 only.
select is(pg_temp.sell(3, 3, 10, 300), 'posted', 'customer 3: an older debt sale of 100');
select lives_ok($$select pg_temp.entry(3, 'write_off', 100, 290)$$, 'which the owner writes off');
select is(pg_temp.sell(4, 3, 5, 200), 'posted', 'customer 3: a later debt sale of 50');
select lives_ok($$select pg_temp.entry(3, 'repayment', 50, 190)$$, 'which the customer repays');
insert into k values ('r4', pg_temp.ret(4, 5));
select is(pg_temp.refunds((select id from k where name = 'r4')), 'cash 50.00',
  'a repaid sale comes back in cash, whatever an older sale had written off');
insert into k values ('r5', pg_temp.ret(3, 2));
select is(pg_temp.refunds((select id from k where name = 'r5')), 'write_off 20.00', 'the written-off sale comes off its write-off');
select throws_ok($$select public.reverse_counter_debt_entry((select id from public.counter_debt_entries
    where customer_id = pg_temp.c(3) and kind = 'repayment'), 'oops', pg_temp.owner())$$, 'ST092', null,
  'a repayment whose sale already came back in cash is not reversed');

-- Several sales, same customer, repaid then written off: the repayment settled the older sale (oldest first).
select is(pg_temp.sell(5, 4, 10, 300), 'posted', 'customer 4: an older debt sale of 100');
select is(pg_temp.sell(6, 4, 10, 290), 'posted', 'customer 4: a later debt sale of 100');
select lives_ok($$select pg_temp.entry(4, 'repayment', 100, 280); select pg_temp.entry(4, 'write_off', 100, 270)$$,
  'customer 4 repays 100 and the owner writes 100 off');
insert into k values ('r6', pg_temp.ret(5, 10));
select is(pg_temp.refunds((select id from k where name = 'r6')), 'cash 100.00', 'the older sale was repaid: cash');
insert into k values ('r7', pg_temp.ret(6, 3));
select is(pg_temp.refunds((select id from k where name = 'r7')), 'write_off 30.00', 'the later sale was written off');
select throws_ok($$select public.reverse_counter_debt_entry((select id from public.counter_debt_entries
    where customer_id = pg_temp.c(4) and kind = 'repayment'), 'oops', pg_temp.owner())$$, 'ST092', null,
  'reversing the repayment would move the write-off a return used: refused');
select is(pg_temp.balance(3) || ' and ' || pg_temp.balance(4), '0.00 and 0.00', 'customers 3 and 4 owe nothing');

-- A return to debt belongs to its own sale: sales A and B (50 each), all of B back lowers the debt, the owner writes
-- the last 50 off, then all of A back comes off that write-off: no cash, and the loss is gone.
select is(pg_temp.sell(10, 8, 5, 300), 'posted', 'customer 8: sale A of 50');
select is(pg_temp.sell(11, 8, 5, 290), 'posted', 'customer 8: sale B of 50');
insert into k values ('r10', pg_temp.ret(11, 5));
select is(pg_temp.refunds((select id from k where name = 'r10')), 'debt 50.00', 'all of B back lowers the debt');
set local session_replication_role = replica;
update public.counter_debt_entries set created_at = pg_temp.ts(280)
where return_id = (select id from k where name = 'r10');
set local session_replication_role = origin;
insert into base values ('loss10', pg_temp.loss(0));
select lives_ok($$select pg_temp.entry(8, 'write_off', 50, 270)$$, 'later, the owner writes the last 50 off');
insert into k values ('r11', pg_temp.ret(10, 5));
select is(pg_temp.refunds((select id from k where name = 'r11')), 'write_off 50.00',
  'all of A back comes off the write-off, not the till');
select is(pg_temp.d('loss10', pg_temp.loss(0)) || ' / owes ' || pg_temp.balance(8), '0.00 / owes 0.00',
  'every unit came back: no loss and nothing owed');

-- Cases 7 and 6: a write-off no return used stays usable by its own customer only, and still reverses.
select is(pg_temp.sell(7, 7, 5, 60), 'posted', 'customer 7: a debt sale of 50');
select lives_ok($$select pg_temp.entry(7, 'write_off', 50, 50)$$, 'which the owner writes off');

-- Case 4 and case 6: debt still owed, no write-off: the return lowers the debt; customer 7's write-off is not used.
select is(pg_temp.sell(8, 6, 5, 60), 'posted', 'customer 6: a debt sale of 50, still owed');
insert into k values ('r8', pg_temp.ret(8, 2));
select is(pg_temp.refunds((select id from k where name = 'r8')), 'debt 20.00',
  'cases 4 and 6: the debt still owed is lowered, another customer''s write-off is never used');
select is(pg_temp.balance(6), 30.00::numeric, 'case 4: the customer owes 30');
select lives_ok($$select public.reverse_counter_debt_entry((select id from public.counter_debt_entries
    where customer_id = pg_temp.c(7) and kind = 'write_off'), 'Found them', pg_temp.owner())$$,
  'case 7: a write-off no return used is reversed as before');

-- Case 8 and a part written off with the rest still owed: sale of 100, 40 written off two Baku days ago, 60 owed.
-- 40 of goods back come off the write-off (not the 60 owed), and the loss drops on the return's day.
select is(pg_temp.sell(9, 5, 10, 4 * 1440), 'posted', 'customer 5: a debt sale of 100 four days ago');
select lives_ok($$select pg_temp.entry(5, 'write_off', 40, 2 * 1440)$$, 'the owner wrote 40 off two days ago');
insert into base values ('loss8', pg_temp.loss(0));
insert into k values ('r9', pg_temp.ret(9, 4));
select is(pg_temp.refunds((select id from k where name = 'r9')) || ' / owes ' || pg_temp.balance(5), 'write_off 40.00 / owes 60.00',
  'the written-off part comes off first; the customer still owes the 60 for the goods they kept');
select is(pg_temp.d('loss8', pg_temp.loss(0)) || ' today, ' || pg_temp.d('loss2', pg_temp.loss(2)) || ' then',
  '-40.00 today, 40.00 then', 'case 8: the loss drops on the return''s day; the write-off''s day stays as it was');

-- A later return can move the oldest-first matching (a return entry on the older sale), yet no write-off is used twice
-- and what was repaid comes back: sales A and B (50 each), 30 repaid, 40 written off, 20 of B back, all of A back,
-- the rest of B back. The write-off is used once (40) and the 30 repaid comes back (as cash or as debt lowered).
select is(pg_temp.sell(12, 9, 5, 300), 'posted', 'customer 9: sale A of 50');
select is(pg_temp.sell(13, 9, 5, 290), 'posted', 'customer 9: sale B of 50');
select lives_ok($$select pg_temp.entry(9, 'repayment', 30, 280); select pg_temp.entry(9, 'write_off', 40, 270)$$,
  'customer 9 repays 30 and the owner writes 40 off');
insert into base values ('loss12', pg_temp.loss(0));
insert into k values ('r12', pg_temp.ret(13, 2));
insert into k values ('r13', pg_temp.ret(12, 5));
insert into k values ('r14', pg_temp.ret(13, 3));
select is((select sum(amount) from public.customer_return_refunds rf join k on k.id = rf.return_id
           where k.name in ('r12', 'r13', 'r14') and rf.method = 'write_off'), 40.00::numeric,
  'the 40 written off is used once over the three returns');
select is((select sum(amount) from public.customer_return_refunds rf join k on k.id = rf.return_id
           where k.name in ('r12', 'r13', 'r14') and rf.method = 'cash'), 30.00::numeric,
  'the 30 repaid comes back in cash');
select is(pg_temp.d('loss12', pg_temp.loss(0)) || ' / owes ' || pg_temp.balance(9), '-40.00 / owes 0.00',
  'the loss drops by the whole write-off and nothing is owed');

select * from finish();
rollback;

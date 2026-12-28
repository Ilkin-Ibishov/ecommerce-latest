-- #807 (docs/rules/05-counter.md §5): a return of a debt sale that the owner wrote off gives no money back for the
-- written-off part; the goods came back, so that part comes off the write-off loss. Cases 1-7 of the issue's
-- acceptance criteria. Ids use the prefix 00000000-0000-4000-8000-000000807...; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000807a01', 'wo-return-owner@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000807a01';
set local session_replication_role = origin;

insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000807b00', 'pgtap-807-returns', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock) values
  ('00000000-0000-4000-8000-000000807b01', '00000000-0000-4000-8000-000000807b00', 'WO-807-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000000807b01', 5, false);
insert into public.stock_movements (variant_id, quantity_delta, reason) values
  ('00000000-0000-4000-8000-000000807b01', 100, 'manual_adjustment');
insert into public.counter_customers (id, name, phone, debt_limit, created_by) values
  ('00000000-0000-4000-8000-000000807c01', 'Written off', '+994508070001', 500, '00000000-0000-4000-8000-000000807a01'),
  ('00000000-0000-4000-8000-000000807c02', 'Part paid', '+994508070002', 500, '00000000-0000-4000-8000-000000807a01'),
  ('00000000-0000-4000-8000-000000807c03', 'Paid in full', '+994508070003', 500, '00000000-0000-4000-8000-000000807a01'),
  ('00000000-0000-4000-8000-000000807c04', 'No return', '+994508070004', 500, '00000000-0000-4000-8000-000000807a01');

create function pg_temp.owner() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000807a01'::uuid $$;
create function pg_temp.c(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000807c0' || n)::uuid $$;
create function pg_temp.s(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000807d0' || n)::uuid $$;
create function pg_temp.balance(n int) returns numeric language sql as $$
  select balance from public.counter_customer_debts(public.default_store_id(), pg_temp.c(n)) $$;
-- A debt sale of q units at 10 to customer n.
create function pg_temp.sell(p_n int, p_q int) returns jsonb language sql as $$
  select public.post_counter_sale(jsonb_build_object(
    'id', pg_temp.s(p_n), 'sold_at', now(), 'payment_method', 'cash', 'note', null,
    'displayed_total', p_q * 10, 'bundle_discount', 0, 'owner_discount', 0, 'total_amount', p_q * 10,
    'customer_id', pg_temp.c(p_n), 'payments', jsonb_build_array(jsonb_build_object('method', 'debt', 'amount', p_q * 10)),
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', '00000000-0000-4000-8000-000000807b01',
      'quantity', p_q, 'charged_unit_price', 10, 'bundle_id', null, 'net_line_total', p_q * 10))),
    'h-807-' || p_n, pg_temp.owner()) $$;
create function pg_temp.ret(p_n int, p_q int, p_key text) returns uuid language sql as $$
  select (public.create_customer_return(jsonb_build_object('source', 'counter_sale', 'sale_id', pg_temp.s(p_n),
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'quantity', p_q, 'reason', 'change_of_mind'))),
    p_key, 'h-' || p_key, pg_temp.owner())->>'id')::uuid $$;
create function pg_temp.refunds(p_id uuid) returns text language sql as $$
  select string_agg(method || ' ' || amount, ', ' order by method) from public.customer_return_refunds where return_id = p_id $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Baku')::date $$;
create function pg_temp.loss() returns numeric language plpgsql as $$
declare v numeric;
begin
  perform set_config('request.jwt.claims', '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}', true);
  select coalesce(sum(r.value), 0) into v from public.get_loss_report(pg_temp.today(), pg_temp.today()) r
  where r.kind = 'debt_write_off';
  perform set_config('request.jwt.claims', '', true);
  return v;
end $$;
create function pg_temp.money(p_f text) returns numeric language sql as $$
  select (public.money_summary(pg_temp.today(), pg_temp.today(), pg_temp.owner()) ->> p_f)::numeric $$;
create temp table base (k text primary key, v numeric);
insert into base values ('loss', pg_temp.loss()), ('wo', pg_temp.money('debt_written_off'));
create temp table k (name text primary key, id uuid);

-- Customer 1: a 100.00 debt sale, all written off.
select is(pg_temp.sell(1, 10)->>'status', 'posted', 'a debt sale of 100 posts');
select lives_ok($$select public.record_counter_debt_entry(pg_temp.c(1), 'write_off', 100, null, 'Moved away', pg_temp.owner())$$,
  'the owner writes the 100 off');
select is(pg_temp.loss() - (select v from base where k = 'loss'), 100.00::numeric, 'the write-off is a loss of 100');

-- Case 2: 40.00 of goods back: no money, the loss drops to 60.
insert into k values ('r1', pg_temp.ret(1, 4, 'wo-807-k1'));
select is(pg_temp.refunds((select id from k where name = 'r1')), 'write_off 40.00',
  'case 2: the written-off part comes off the write-off, no cash');
select is(pg_temp.balance(1), 0.00::numeric, 'case 2: the customer still owes nothing');
select is((select count(*)::int from public.counter_debt_entries where return_id = (select id from k where name = 'r1')), 0,
  'case 2: no debt entry for the written-off part');
select is(pg_temp.loss() - (select v from base where k = 'loss'), 60.00::numeric,
  'case 2: the loss report shows 60 left after the goods came back');
select is(pg_temp.money('debt_written_off') - (select v from base where k = 'wo'), 60.00::numeric,
  'case 2: the money page shows 60 written off');
select is(public.exchange_needs((select id from k where name = 'r1')), '[]'::jsonb,
  'an exchange needs nothing back for the written-off part');

-- Case 7: the write-off that the return used cannot be reversed.
select throws_ok($$select public.reverse_counter_debt_entry((select id from public.counter_debt_entries
    where customer_id = pg_temp.c(1) and kind = 'write_off'), 'oops', pg_temp.owner())$$, 'ST092', null,
  'case 7: a write-off a return used is not reversed');

-- Cases 1 and 5: the rest comes back; together the returns never take more than the sale's debt leg.
insert into k values ('r2', pg_temp.ret(1, 6, 'wo-807-k2'));
select is(pg_temp.refunds((select id from k where name = 'r2')), 'write_off 60.00', 'case 1: the rest is written off too');
select is(pg_temp.loss() - (select v from base where k = 'loss'), 0.00::numeric,
  'case 1: with every unit back the write-off is no loss');

-- Case 3: repaid 60, 40 written off, 60.00 of goods back: 40 off the write-off, 20 in cash.
select is(pg_temp.sell(2, 10)->>'status', 'posted', 'a second debt sale of 100 posts');
select lives_ok($$select public.record_counter_debt_entry(pg_temp.c(2), 'repayment', 60, 'cash', null, pg_temp.owner());
  select public.record_counter_debt_entry(pg_temp.c(2), 'write_off', 40, null, 'Gave up', pg_temp.owner())$$,
  'the customer repays 60 and the owner writes 40 off');
insert into k values ('r3', pg_temp.ret(2, 6, 'wo-807-k3'));
select is(pg_temp.refunds((select id from k where name = 'r3')), 'cash 20.00, write_off 40.00',
  'case 3: the written-off part first, then what was repaid comes back in cash');

-- Case 6: another customer's write-offs are never used.
select is(pg_temp.sell(3, 10)->>'status', 'posted', 'a third debt sale of 100 posts');
select lives_ok($$select public.record_counter_debt_entry(pg_temp.c(3), 'repayment', 100, 'cash', null, pg_temp.owner())$$,
  'the third customer repays it all');
insert into k values ('r4', pg_temp.ret(3, 2, 'wo-807-k4'));
select is(pg_temp.refunds((select id from k where name = 'r4')), 'cash 20.00',
  'case 6: a customer with no write-off gets cash, whatever others had written off');

-- Case 7: a write-off no return used still reverses.
select is(pg_temp.sell(4, 5)->>'status', 'posted', 'a fourth debt sale of 50 posts');
select lives_ok($$select public.record_counter_debt_entry(pg_temp.c(4), 'write_off', 50, null, 'Lost touch', pg_temp.owner())$$,
  'the owner writes the 50 off');
select lives_ok($$select public.reverse_counter_debt_entry((select id from public.counter_debt_entries
    where customer_id = pg_temp.c(4) and kind = 'write_off'), 'Found them', pg_temp.owner())$$,
  'case 7: a write-off no return used is reversed as before');

select * from finish();
rollback;

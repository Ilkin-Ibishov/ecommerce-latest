-- #818 (follow-ups of #807, docs/rules/05-counter.md §5). 1: a repayment that commits while a return of a debt sale
-- waits for the debt lock is counted by the return, so it is not reversed afterwards. 2: a seller's return that waits
-- for the owner and is then approved, on a written-off debt sale, takes the written-off part off the write-off as a
-- direct return does. Ids use the prefix 00000000-0000-4000-8000-000000818...; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into auth.users (id, email)
select ('00000000-0000-4000-8000-000000818a0' || n)::uuid, 'wo-818-' || n || '@example.invalid' from generate_series(1, 2) n;
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000818a01';
set local session_replication_role = origin;
select public.set_user_role('00000000-0000-4000-8000-000000818a01', '00000000-0000-4000-8000-000000818a02', 'staff');

insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000818b00', 'pgtap-818-returns', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock) values
  ('00000000-0000-4000-8000-000000818b01', '00000000-0000-4000-8000-000000818b00', 'WO-818-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000000818b01', 5, false);
insert into public.stock_movements (variant_id, quantity_delta, reason) values
  ('00000000-0000-4000-8000-000000818b01', 100, 'manual_adjustment');
insert into public.counter_customers (id, name, phone, debt_limit, created_by)
select ('00000000-0000-4000-8000-000000818c0' || n)::uuid, 'WO 818 customer ' || n, '+99450818000' || n, 1000,
  '00000000-0000-4000-8000-000000818a01'
from generate_series(1, 2) n;

create function pg_temp.owner() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000818a01'::uuid $$;
create function pg_temp.seller() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000818a02'::uuid $$;
create function pg_temp.c(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000818c0' || n)::uuid $$;
create function pg_temp.s(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000818d0' || n)::uuid $$;
create function pg_temp.balance(n int) returns numeric language sql as $$
  select balance from public.counter_customer_debts(public.default_store_id(), pg_temp.c(n)) $$;
-- A debt sale of q units at 10 to customer n by the owner, dated p_mins minutes ago.
create function pg_temp.sell(p_sale int, p_n int, p_q int, p_mins int) returns text language plpgsql as $$
declare v jsonb;
begin
  v := public.post_counter_sale(jsonb_build_object(
    'id', pg_temp.s(p_sale), 'sold_at', now(), 'payment_method', 'cash', 'note', null,
    'displayed_total', p_q * 10, 'bundle_discount', 0, 'owner_discount', 0, 'total_amount', p_q * 10,
    'customer_id', pg_temp.c(p_n), 'payments', jsonb_build_array(jsonb_build_object('method', 'debt', 'amount', p_q * 10)),
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', '00000000-0000-4000-8000-000000818b01',
      'quantity', p_q, 'charged_unit_price', 10, 'bundle_id', null, 'net_line_total', p_q * 10))),
    'h-818-' || p_sale, pg_temp.owner());
  set local session_replication_role = replica;
  update public.counter_sales set posting_date = now() - make_interval(mins => p_mins) where id = pg_temp.s(p_sale);
  set local session_replication_role = origin;
  return v->>'status';
end $$;
-- A repayment or write-off by the owner, then dated at p_at (the newest entry of that kind for the customer).
create function pg_temp.entry(p_n int, p_kind text, p_amount numeric, p_at timestamptz) returns uuid language plpgsql as $$
declare v uuid;
begin
  perform public.record_counter_debt_entry(pg_temp.c(p_n), p_kind, p_amount,
    case when p_kind = 'repayment' then 'cash' end, case when p_kind = 'write_off' then 'Gave up' end, pg_temp.owner());
  select e.id into v from public.counter_debt_entries e
  where e.customer_id = pg_temp.c(p_n) and e.kind = p_kind order by e.created_at desc, e.id desc limit 1;
  set local session_replication_role = replica;
  update public.counter_debt_entries set created_at = p_at where id = v;
  set local session_replication_role = origin;
  return v;
end $$;
create function pg_temp.ret(p_sale int, p_q int, p_actor uuid) returns jsonb language sql as $$
  select public.create_customer_return(jsonb_build_object('source', 'counter_sale', 'sale_id', pg_temp.s(p_sale),
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'quantity', p_q, 'reason', 'change_of_mind'))),
    'wo-818-' || p_sale || '-' || p_q, 'h-wo-818-' || p_sale || '-' || p_q, p_actor) $$;
create function pg_temp.refunds(p_id uuid) returns text language sql as $$
  select string_agg(method || ' ' || amount, ', ' order by method) from public.customer_return_refunds where return_id = p_id $$;
create temp table k (name text primary key, id uuid);

-- 1. Customer 1: a 100 debt sale; a return of 4 units posts; a repayment of 30 commits "between" the return's start
-- (posted_at) and the moment it read the debt (its refund rows). The return counted it, so it stays.
select is(pg_temp.sell(1, 1, 10, 60), 'posted', 'a debt sale of 100 posts');
insert into k select 'r1', (pg_temp.ret(1, 4, pg_temp.owner()) ->> 'id')::uuid;
select ok((select bool_and(rf.created_at > r.posted_at) from public.customer_return_refunds rf
           join public.customer_returns r on r.id = rf.return_id where r.id = (select id from k where name = 'r1')),
  'the refund rows carry the moment after the debt lock, later than the return''s posted_at');
insert into k select 'p1', pg_temp.entry(1, 'repayment', 30,
  (select r.posted_at + interval '1 microsecond' from public.customer_returns r where r.id = (select id from k where name = 'r1')));
select ok((select e.created_at > r.posted_at from public.counter_debt_entries e, public.customer_returns r
           where e.id = (select id from k where name = 'p1') and r.id = (select id from k where name = 'r1')),
  'the repayment is dated after the return''s posted_at, the case the old check let through');
select throws_ok($$select public.reverse_counter_debt_entry((select id from k where name = 'p1'), 'oops', pg_temp.owner())$$,
  'ST092', null, 'a repayment the return could have counted is not reversed');

-- A repayment made after the return read the debt is still a plain mistake to reverse.
insert into k select 'p2', pg_temp.entry(1, 'repayment', 10, clock_timestamp() + interval '1 minute');
select lives_ok($$select public.reverse_counter_debt_entry((select id from k where name = 'p2'), 'typo', pg_temp.owner())$$,
  'a repayment after the return is reversed');

-- 2. Customer 2: a 50 debt sale, all written off; the seller's return of 3 units waits for the owner.
select is(pg_temp.sell(2, 2, 5, 60), 'posted', 'a debt sale of 50 posts');
select lives_ok($$select pg_temp.entry(2, 'write_off', 50, now() - interval '30 minutes')$$, 'the owner writes the 50 off');
insert into k select 'r2', (pg_temp.ret(2, 3, pg_temp.seller()) ->> 'id')::uuid;
select is((select status from public.customer_returns where id = (select id from k where name = 'r2')), 'needs_owner',
  'the seller''s return waits for the owner');
select lives_ok($$select public.approve_customer_return((select id from k where name = 'r2'), pg_temp.owner())$$,
  'the owner approves it');
select is(pg_temp.refunds((select id from k where name = 'r2')), 'write_off 30.00',
  'the approved return takes the written-off part off the write-off, no cash');
select is(pg_temp.balance(2), 0.00::numeric, 'the customer still owes nothing');

select * from finish();
rollback;

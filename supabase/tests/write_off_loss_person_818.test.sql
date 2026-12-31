-- #818 (follow-ups of #807 and #911, docs/rules/05-counter.md §5). 1: debt entries and return refund rows carry the
-- moment they are written, so a repayment written after a return read the debt (in the same transaction here, which
-- now() cannot tell apart) is still reversed as a plain mistake. 2: in the loss report, the line a return of a
-- written-off debt sale takes off the loss sits on whoever wrote the debt off, not on whoever posted the return.
-- Ids use the prefix 00000000-0000-4000-8000-00000818e...; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into auth.users (id, email)
select ('00000000-0000-4000-8000-00000818e0a' || n)::uuid, 'wo-818e-' || n || '@example.invalid' from generate_series(1, 2) n;
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-00000818e0a1';
set local session_replication_role = origin;
select public.set_user_role('00000000-0000-4000-8000-00000818e0a1', '00000000-0000-4000-8000-00000818e0a2', 'staff');

insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-00000818e0b0', 'pgtap-818e-returns', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock) values
  ('00000000-0000-4000-8000-00000818e0b1', '00000000-0000-4000-8000-00000818e0b0', 'WO-818E-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-00000818e0b1', 5, false);
insert into public.stock_movements (variant_id, quantity_delta, reason) values
  ('00000000-0000-4000-8000-00000818e0b1', 100, 'manual_adjustment');
insert into public.counter_customers (id, name, phone, debt_limit, created_by)
select ('00000000-0000-4000-8000-00000818e0c' || n)::uuid, 'WO 818e customer ' || n, '+99450818100' || n, 1000,
  '00000000-0000-4000-8000-00000818e0a1'
from generate_series(1, 2) n;

create function pg_temp.owner() returns uuid language sql as $$ select '00000000-0000-4000-8000-00000818e0a1'::uuid $$;
create function pg_temp.other() returns uuid language sql as $$ select '00000000-0000-4000-8000-00000818e0a2'::uuid $$;
create function pg_temp.c(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-00000818e0c' || n)::uuid $$;
create function pg_temp.s(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-00000818e0d' || n)::uuid $$;
-- A debt sale of q units at 10 to customer n by the owner, dated an hour ago.
create function pg_temp.sell(p_sale int, p_n int, p_q int) returns text language plpgsql as $$
declare v jsonb;
begin
  v := public.post_counter_sale(jsonb_build_object(
    'id', pg_temp.s(p_sale), 'sold_at', now(), 'payment_method', 'cash', 'note', null,
    'displayed_total', p_q * 10, 'bundle_discount', 0, 'owner_discount', 0, 'total_amount', p_q * 10,
    'customer_id', pg_temp.c(p_n), 'payments', jsonb_build_array(jsonb_build_object('method', 'debt', 'amount', p_q * 10)),
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', '00000000-0000-4000-8000-00000818e0b1',
      'quantity', p_q, 'charged_unit_price', 10, 'bundle_id', null, 'net_line_total', p_q * 10))),
    'h-818e-' || p_sale, pg_temp.owner());
  set local session_replication_role = replica;
  update public.counter_sales set posting_date = now() - interval '1 hour' where id = pg_temp.s(p_sale);
  set local session_replication_role = origin;
  return v->>'status';
end $$;
create function pg_temp.entry(p_n int, p_kind text, p_amount numeric) returns uuid language sql as $$
  select (public.record_counter_debt_entry(pg_temp.c(p_n), p_kind, p_amount,
    case when p_kind = 'repayment' then 'cash' end, case when p_kind = 'write_off' then 'Gave up' end,
    pg_temp.owner()) ->> 'entry_id')::uuid $$;
create function pg_temp.ret(p_sale int, p_q int) returns uuid language sql as $$
  select (public.create_customer_return(jsonb_build_object('source', 'counter_sale', 'sale_id', pg_temp.s(p_sale),
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'quantity', p_q, 'reason', 'change_of_mind'))),
    'wo-818e-' || p_sale || '-' || p_q, 'h-wo-818e-' || p_sale || '-' || p_q, pg_temp.owner()) ->> 'id')::uuid $$;
create function pg_temp.loss_on(p_actor uuid) returns numeric language plpgsql as $$
declare v numeric;
begin
  perform set_config('request.jwt.claims', '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}', true);
  select coalesce(sum(r.value), 0) into v from public.get_loss_report(public.money_day(now()), public.money_day(now())) r
  where r.kind = 'debt_write_off' and r.actor_id = p_actor;
  perform set_config('request.jwt.claims', '', true);
  return v;
end $$;
create temp table k (name text primary key, id uuid);

-- 1. The defaults, and a repayment written after a return read the debt.
select is((select column_default from information_schema.columns
           where table_schema = 'public' and table_name = 'counter_debt_entries' and column_name = 'created_at'),
  'clock_timestamp()', 'a debt entry carries the moment it is written');
select is((select column_default from information_schema.columns
           where table_schema = 'public' and table_name = 'customer_return_refunds' and column_name = 'created_at'),
  'clock_timestamp()', 'a return refund row carries the moment it is written');
select is(pg_temp.sell(1, 1, 10), 'posted', 'customer 1: a debt sale of 100 posts');
insert into k values ('r1', pg_temp.ret(1, 4));
insert into k values ('p1', pg_temp.entry(1, 'repayment', 20));
select ok((select e.created_at > (select max(rf.created_at) from public.customer_return_refunds rf
                                  where rf.return_id = (select id from k where name = 'r1'))
           from public.counter_debt_entries e where e.id = (select id from k where name = 'p1')),
  'the repayment written after the return read the debt is dated after its refund rows');
select lives_ok($$select public.reverse_counter_debt_entry((select id from k where name = 'p1'), 'typo', pg_temp.owner())$$,
  'so it is reversed as a plain mistake (before #818 it was dated at the transaction''s start and refused)');

-- 2. Customer 2: a 50 debt sale written off by another person (dated on that person's row), then a return of 3 units
-- that the owner posts takes 30 off the write-off loss on today's row.
select is(pg_temp.sell(2, 2, 5), 'posted', 'customer 2: a debt sale of 50 posts');
insert into k values ('w2', pg_temp.entry(2, 'write_off', 50));
set local session_replication_role = replica;
update public.counter_debt_entries set actor_id = pg_temp.other() where id = (select id from k where name = 'w2');
set local session_replication_role = origin;
insert into k values ('r2', pg_temp.ret(2, 3));
select is((select string_agg(method || ' ' || amount, ', ') from public.customer_return_refunds
           where return_id = (select id from k where name = 'r2')), 'write_off 30.00',
  'the return takes 30 off the written-off debt');
select is(pg_temp.loss_on(pg_temp.other()), 20.00::numeric,
  'the 30 comes off the loss on the row of whoever wrote the debt off (50 less 30)');
select is(pg_temp.loss_on(pg_temp.owner()), 0.00::numeric,
  'and not on the owner who posted the return');

select * from finish();
rollback;

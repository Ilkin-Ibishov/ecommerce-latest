-- #782 (docs/rules/05-counter.md §5): a debt the owner writes off shows as a loss in the loss report and on the
-- money page, and the sale stays as it was. Criteria 1-5 of the issue. Rows are set on the week 2026-02-02..08
-- (Baku), so other data in the store stays out of it.
-- Fixed id prefix 00000000-0000-4000-8000-0000000d78...; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000d78a1', 'debt-loss-owner@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000d78a1';
set local session_replication_role = origin;

insert into public.counter_customers (id, name, phone, created_by)
values ('00000000-0000-4000-8000-0000000d78c1', 'Debt loss customer', '+994500007801', '00000000-0000-4000-8000-0000000d78a1');

-- 40.00 written off on Tuesday (kept), 15.00 written off and reversed, a 20.00 repayment, 7.00 written off the next week.
insert into public.counter_debt_entries (id, customer_id, kind, amount, method, reason, actor_id, created_at, reverses_entry_id)
values
  ('00000000-0000-4000-8000-0000000d78e1', '00000000-0000-4000-8000-0000000d78c1', 'write_off', 40, null, 'Moved away',
   '00000000-0000-4000-8000-0000000d78a1', '2026-02-03 10:00+04', null),
  ('00000000-0000-4000-8000-0000000d78e2', '00000000-0000-4000-8000-0000000d78c1', 'write_off', 15, null, 'By mistake',
   '00000000-0000-4000-8000-0000000d78a1', '2026-02-04 10:00+04', null),
  ('00000000-0000-4000-8000-0000000d78e3', '00000000-0000-4000-8000-0000000d78c1', 'reversal', 15, null, 'Undo',
   '00000000-0000-4000-8000-0000000d78a1', '2026-02-04 11:00+04', '00000000-0000-4000-8000-0000000d78e2'),
  ('00000000-0000-4000-8000-0000000d78e4', '00000000-0000-4000-8000-0000000d78c1', 'repayment', 20, 'cash', null,
   '00000000-0000-4000-8000-0000000d78a1', '2026-02-05 10:00+04', null),
  ('00000000-0000-4000-8000-0000000d78e5', '00000000-0000-4000-8000-0000000d78c1', 'write_off', 7, null, 'Next week',
   '00000000-0000-4000-8000-0000000d78a1', '2026-02-10 10:00+04', null);

set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}';

-- 1, 3, 4, 5: one row, on the owner, for the kept write-off only.
select is((select count(*)::int from public.get_loss_report('2026-02-02', '2026-02-08') r where r.kind = 'debt_write_off'), 1,
  'one debt write-off row in the week');
select is((select r.value from public.get_loss_report('2026-02-02', '2026-02-08') r where r.kind = 'debt_write_off'), 40.00::numeric,
  'the kept write-off is a loss; the reversed one and the repayment are not');
select is((select r.actor_id from public.get_loss_report('2026-02-02', '2026-02-08') r where r.kind = 'debt_write_off'),
  '00000000-0000-4000-8000-0000000d78a1'::uuid, 'the loss sits on the owner who wrote it off');
select is((select r.value from public.get_loss_report('2026-02-09', '2026-02-15') r where r.kind = 'debt_write_off'), 7.00::numeric,
  'a write-off of another week counts in that week only');

reset request.jwt.claims;

-- 2: the money page shows it and takes it off net profit; revenue and gross profit do not move.
create temp table s (v jsonb);
insert into s select public.money_summary('2026-02-02', '2026-02-08', '00000000-0000-4000-8000-0000000d78a1');
select is((select (v ->> 'debt_written_off')::numeric from s), 40.00::numeric, 'the money summary names the written-off debt');
select is((select (v ->> 'net_profit')::numeric from s),
  (select (v ->> 'gross_profit')::numeric - (v ->> 'expenses_total')::numeric - 40
          - (v ->> 'commission_actual')::numeric - (v ->> 'commission_estimated')::numeric from s),
  'net profit is lower by the written-off debt');
select is((select (v ->> 'revenue')::numeric from s), 0::numeric, 'the write-off adds no revenue: the sale stays as it was');

select * from finish();
rollback;

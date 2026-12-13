-- S15: plan invoices and confirm_plan_invoice (design note docs/design-notes/s15-plans-and-trial.md §2).
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

insert into public.stores (id, slug, status) values
  ('00000000-0000-4000-8000-0000000015a1', 'pgtap-s15-a', 'active'),
  ('00000000-0000-4000-8000-0000000015b1', 'pgtap-s15-b', 'active');

-- 1-2. One pending invoice per store.
insert into public.store_plan_invoices (id, store_id, plan, billing_interval, amount)
values ('00000000-0000-4000-8000-0000000015c1', '00000000-0000-4000-8000-0000000015a1', 'start', 'monthly', 19);
select throws_ok(
  $$insert into public.store_plan_invoices (store_id, plan, billing_interval, amount)
    values ('00000000-0000-4000-8000-0000000015a1', 'pro', 'monthly', 99)$$,
  '23505', null, 'a second open invoice for one store is refused');
select lives_ok(
  $$insert into public.store_plan_invoices (store_id, plan, billing_interval, amount)
    values ('00000000-0000-4000-8000-0000000015b1', 'pro', 'monthly', 99)$$,
  'another store may have its own open invoice');

-- 3. A paid row needs a period.
select throws_ok(
  $$update public.store_plan_invoices set status = 'paid', decided_at = now() where id = '00000000-0000-4000-8000-0000000015c1'$$,
  '23514', null, 'paid without a period is refused');

-- 4-5. First confirmation starts now and lasts one month.
select is(
  (select period_start from public.confirm_plan_invoice('00000000-0000-4000-8000-0000000015c1', 'pgtap', '2026-12-20T10:00:00Z')),
  '2026-12-20T10:00:00Z'::timestamptz, 'first plan starts at confirmation');
select is(
  (select period_end from public.store_plan_invoices where id = '00000000-0000-4000-8000-0000000015c1'),
  '2027-01-20T10:00:00Z'::timestamptz, 'a monthly plan lasts one month');

-- 6. Confirming twice is refused.
select throws_ok(
  $$select public.confirm_plan_invoice('00000000-0000-4000-8000-0000000015c1', 'pgtap', '2026-12-21T10:00:00Z')$$,
  'ST151', null, 'a paid invoice cannot be confirmed again');

-- 7. Unknown invoice.
select throws_ok(
  $$select public.confirm_plan_invoice('00000000-0000-4000-8000-0000000015ff', 'pgtap', now())$$,
  'ST150', null, 'unknown invoice is refused');

-- 8. Same plan again (renewal) queues after the paid period.
insert into public.store_plan_invoices (id, store_id, plan, billing_interval, amount, status, claimed_at)
values ('00000000-0000-4000-8000-0000000015c2', '00000000-0000-4000-8000-0000000015a1', 'start', 'monthly', 19, 'claimed', '2027-01-10T08:00:00Z');
select is(
  (select period_start from public.confirm_plan_invoice('00000000-0000-4000-8000-0000000015c2', 'pgtap', '2027-01-11T09:00:00Z')),
  '2027-01-20T10:00:00Z'::timestamptz, 'renewal starts when the paid period ends');

-- 9-10. Upgrade to Pro starts at once; the queued Start period stays.
insert into public.store_plan_invoices (id, store_id, plan, billing_interval, amount)
values ('00000000-0000-4000-8000-0000000015c3', '00000000-0000-4000-8000-0000000015a1', 'pro', 'yearly', 990);
select is(
  (select period_start from public.confirm_plan_invoice('00000000-0000-4000-8000-0000000015c3', 'pgtap', '2027-01-12T09:00:00Z')),
  '2027-01-12T09:00:00Z'::timestamptz, 'an upgrade starts at confirmation');
select is(
  (select period_end from public.store_plan_invoices where id = '00000000-0000-4000-8000-0000000015c3'),
  '2028-01-12T09:00:00Z'::timestamptz, 'a yearly plan lasts one year');

select is(
  (select period_start from public.store_plan_invoices where id = '00000000-0000-4000-8000-0000000015c2'),
  '2028-01-12T09:00:00Z'::timestamptz, 'the queued Start month moves to after the Pro year');

-- 11-12. A move down to Biznes starts when the Pro year ends; the queued Start month moves to after it.
insert into public.store_plan_invoices (id, store_id, plan, billing_interval, amount)
values ('00000000-0000-4000-8000-0000000015c4', '00000000-0000-4000-8000-0000000015a1', 'business', 'monthly', 49);
select is(
  (select period_start from public.confirm_plan_invoice('00000000-0000-4000-8000-0000000015c4', 'pgtap', '2027-02-01T09:00:00Z')),
  '2028-01-12T09:00:00Z'::timestamptz, 'a move down starts when the higher paid period ends');
select is(
  (select period_start from public.store_plan_invoices where id = '00000000-0000-4000-8000-0000000015c2'),
  '2028-02-12T09:00:00Z'::timestamptz, 'a lower queued month moves to after the move down');

-- 13-14. A Pro renewal goes before the planned move down, which keeps its length (audit finding 3).
insert into public.store_plan_invoices (id, store_id, plan, billing_interval, amount)
values ('00000000-0000-4000-8000-0000000015c6', '00000000-0000-4000-8000-0000000015a1', 'pro', 'monthly', 99);
select is(
  (select period_start from public.confirm_plan_invoice('00000000-0000-4000-8000-0000000015c6', 'pgtap', '2027-03-01T09:00:00Z')),
  '2028-01-12T09:00:00Z'::timestamptz, 'a Pro renewal starts when the Pro year ends');
select is(
  (select period_start || ' ' || period_end from public.store_plan_invoices where id = '00000000-0000-4000-8000-0000000015c4'),
  (select '2028-02-12T09:00:00Z'::timestamptz || ' ' || '2028-03-14T09:00:00Z'::timestamptz),
  'the planned Biznes month moves to after the renewal and keeps its 31 days');

-- 15. A void invoice cannot be confirmed.
insert into public.store_plan_invoices (id, store_id, plan, billing_interval, amount, status)
values ('00000000-0000-4000-8000-0000000015c5', '00000000-0000-4000-8000-0000000015a1', 'pro', 'monthly', 99, 'void');
select throws_ok(
  $$select public.confirm_plan_invoice('00000000-0000-4000-8000-0000000015c5', 'pgtap', now())$$,
  'ST151', null, 'a void invoice cannot be confirmed');

-- 16. store_id never moves.
select throws_ok(
  $$update public.store_plan_invoices set store_id = '00000000-0000-4000-8000-0000000015b1' where id = '00000000-0000-4000-8000-0000000015c5'$$,
  null, null, 'an invoice cannot move to another store');

-- 17-20. Clients get nothing.
select is(has_table_privilege('anon', 'public.store_plan_invoices', 'SELECT'), false, 'anon cannot read plan invoices');
select is(has_table_privilege('authenticated', 'public.store_plan_invoices', 'SELECT'), false, 'signed-in users cannot read plan invoices');
select is(has_function_privilege('authenticated', 'public.confirm_plan_invoice(uuid, text, timestamptz)', 'EXECUTE'), false,
  'signed-in users cannot confirm invoices');
select is(has_function_privilege('anon', 'public.confirm_plan_invoice(uuid, text, timestamptz)', 'EXECUTE'), false,
  'anon cannot confirm invoices');

select * from finish();
rollback;

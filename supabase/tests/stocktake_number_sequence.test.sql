-- pgTAP tests for STK-022: stocktakes.stocktake_number defaults from stocktake_number_seq and never collides.
begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

insert into auth.users (id, email)
values ('00000000-0000-4000-8000-00000000c501', 'stk-seq@example.invalid');

insert into public.stocktakes (id, title, status, created_by)
values
  ('00000000-0000-4000-8000-00000000c601', 'First Auto', 'draft', '00000000-0000-4000-8000-00000000c501'),
  ('00000000-0000-4000-8000-00000000c602', 'Second Auto', 'draft', '00000000-0000-4000-8000-00000000c501');

select matches(
  (select stocktake_number from public.stocktakes where id = '00000000-0000-4000-8000-00000000c601'),
  '^ST-\d{7,}$',
  'first generated stocktake_number uses ST- sequence format >= 7 digits'
);

select cmp_ok(
  substring((select stocktake_number from public.stocktakes where id = '00000000-0000-4000-8000-00000000c602') from 4)::bigint,
  '>',
  substring((select stocktake_number from public.stocktakes where id = '00000000-0000-4000-8000-00000000c601') from 4)::bigint,
  'subsequent stocktake_number increases monotonically'
);

select is(has_sequence_privilege('anon', 'public.stocktake_number_seq', 'USAGE'), false, 'anon cannot use stocktake_number_seq');
select is(has_sequence_privilege('service_role', 'public.stocktake_number_seq', 'USAGE'), true, 'service_role can use stocktake_number_seq');

select * from finish();
rollback;

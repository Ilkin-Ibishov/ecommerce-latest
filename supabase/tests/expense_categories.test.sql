-- #613: the expense reasons the owner chose on 23 Dec 2026. A new expense takes one of 10 keys; 'packaging' is retired,
-- so an old row keeps it, a resend of that row still answers, and the money summary still groups it.
-- Fixed id prefix 00000000-0000-4000-8000-000000613...; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000613a01', 'e613-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000613a02', 'e613-seller@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000613a01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-000000613a02';
set local session_replication_role = origin;

create function pg_temp.owner() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000613a01'::uuid $$;
create function pg_temp.seller() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000613a02'::uuid $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Baku')::date $$;
create function pg_temp.spend(p_category text, p_key uuid) returns jsonb language sql as $$
  select public.record_expense(p_category, 1, 'cash', pg_temp.today(), 'pgtap ' || p_category, pg_temp.seller(),
    p_key, pg_temp.seller()) $$;

select lives_ok($$select public.start_cash_box('{"100":1}', pg_temp.owner())$$, 'the owner starts the cash box');

-- An expense saved before #613 with the retired key (rows are never edited, so the table must still allow it).
insert into public.expenses (store_id, kind, category, amount, paid_from, spent_on, note, person_id, actor_id, client_key)
values (public.default_store_id(), 'expense', 'packaging', 1, 'cash', pg_temp.today(), 'pgtap packaging',
  pg_temp.seller(), pg_temp.seller(), '00000000-0000-4000-8000-000000613e00');
select is(pg_temp.spend('packaging', '00000000-0000-4000-8000-000000613e00') ->> 'replayed', 'true',
  'a resend of an old packaging expense still returns the saved row');

select is(pg_temp.spend(c, null) ->> 'category', c, 'a new expense takes ' || c)
from unnest(array['rent', 'utilities', 'office', 'salary', 'salary_advance', 'courier', 'transport', 'marketing',
  'tax', 'other']) as c;

select throws_ok($$select pg_temp.spend('packaging', null)$$, 'ST171', null, 'a new expense cannot use packaging');
select throws_ok($$select pg_temp.spend('fuel', null)$$, 'ST171', null, 'fuel is not a reason');
select throws_ok($$select pg_temp.spend('supplier', null)$$, 'ST171', null, 'an unknown key is refused');
select throws_ok($$insert into public.expenses (store_id, kind, category, amount, paid_from, spent_on, note, person_id,
  actor_id) values (public.default_store_id(), 'expense', 'fuel', 1, 'cash', pg_temp.today(), 'x', pg_temp.seller(),
  pg_temp.seller())$$, '23514', null, 'the table refuses a key outside the list');

select is((public.money_summary(pg_temp.today(), pg_temp.today(), pg_temp.owner()) -> 'expenses' ->> 'courier')::numeric,
  1.00, 'the summary groups a new reason under its key');
select is((public.money_summary(pg_temp.today(), pg_temp.today(), pg_temp.owner()) -> 'expenses' ->> 'packaging')::numeric,
  1.00, 'the summary still groups an old packaging expense');

select * from finish();
rollback;

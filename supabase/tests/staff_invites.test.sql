-- #536 (docs/design-notes/rbac-v1.md §6.5, S36, S37): the invite record of a team member and the sign-in index.
-- The browser has no access; the API (store_api) writes it within its own store; a member's rows go with the member.
-- Ids use the prefix 00000000-0000-4000-8000-000005360. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000005360a01', 'k536-seller@example.invalid'),
  ('00000000-0000-4000-8000-000005360a02', 'k536-customer@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-000005360a01';
set local session_replication_role = origin;

select has_table('public', 'staff_invites', 'the invite table exists');
select is((select relrowsecurity from pg_class where oid = 'public.staff_invites'::regclass), true, 'RLS is on');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'staff_invites'
  and policyname = 'store_isolation' and permissive = 'RESTRICTIVE'), 1, 'the restrictive store_isolation policy is there');
select is(array(select p from unnest(array['SELECT','INSERT','UPDATE','DELETE']) p
  where has_table_privilege('authenticated', 'public.staff_invites', p)
     or has_table_privilege('anon', 'public.staff_invites', p)), '{}'::text[], 'the browser roles have no privilege');
select ok(has_table_privilege('store_api', 'public.staff_invites', 'INSERT')
  and has_table_privilege('store_api', 'public.staff_invites', 'UPDATE'), 'the API role writes it');
select has_index('public', 'auth_events', 'auth_events_user_recent_idx', 'the last sign-in index exists');

insert into public.staff_invites (user_id, last_sent_at, last_status, sent_on, sent_count)
values ('00000000-0000-4000-8000-000005360a01', now(), 'sent', current_date, 1);
select is((select store_id from public.staff_invites where user_id = '00000000-0000-4000-8000-000005360a01'),
  '00000000-0000-4000-8000-000000000001'::uuid, 'store_id defaults to the current store');
select throws_ok($$insert into public.staff_invites (user_id, last_status, sent_on)
  values ('00000000-0000-4000-8000-000005360a02', 'queued', current_date)$$, '23514', null, 'an unknown status is refused');
select throws_ok($$insert into public.staff_invites (user_id, last_status, last_error, sent_on)
  values ('00000000-0000-4000-8000-000005360a02', 'failed', repeat('x', 201), current_date)$$, '23514', null,
  'a reason over 200 characters is refused');
select throws_ok($$insert into public.staff_invites (user_id, last_status, sent_on)
  values ('00000000-0000-4000-8000-000005360a99', 'sent', current_date)$$, '23503', null, 'a user outside the store is refused');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000005360a01","role":"authenticated"}';
select throws_ok($$select count(*) from public.staff_invites$$, '42501', null, 'a signed-in member cannot read invites');
reset role;

delete from auth.users where id = '00000000-0000-4000-8000-000005360a01';
select is((select count(*)::int from public.staff_invites where user_id = '00000000-0000-4000-8000-000005360a01'), 0,
  'the invite row goes with the member');

select * from finish();
rollback;

-- Phone and password sign-in (design note password-sign-in.md): grants, the login delay, ending
-- sessions and the daily code caps.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

-- 1. Nothing here is reachable from a client.
select is(has_table_privilege('anon', 'public.user_passwords', 'SELECT'), false, 'anon cannot read password hashes');
select is(has_table_privilege('authenticated', 'public.user_passwords', 'SELECT'), false, 'authenticated cannot read password hashes');
select is(has_table_privilege('store_api', 'public.user_passwords', 'SELECT'), false, 'store_api cannot read password hashes');
select is(has_table_privilege('authenticated', 'public.auth_events', 'SELECT'), false, 'authenticated cannot read the sign-in log');
select is(has_table_privilege('authenticated', 'public.password_login_throttle', 'SELECT'), false, 'authenticated cannot read the login delay');
select is(has_table_privilege('authenticated', 'public.otp_send_log', 'SELECT'), false, 'authenticated cannot read the code log');
select is(has_function_privilege('authenticated', 'public.revoke_user_sessions(uuid)', 'EXECUTE'), false, 'authenticated cannot end sessions');
select is(has_function_privilege('anon', 'public.password_login_record(uuid,text,boolean)', 'EXECUTE'), false, 'anon cannot record a sign-in');
select is(has_function_privilege('store_api', 'public.password_login_blocked_until(uuid,text)', 'EXECUTE'), false, 'store_api cannot read the delay');
select is(has_function_privilege('service_role', 'public.revoke_user_sessions(uuid)', 'EXECUTE'), true, 'service_role can end sessions');

-- 2. A hash must look like scrypt and its user must be in the same store.
insert into public.stores (id, slug, status) values ('00000000-0000-4000-8000-0000000000c1', 'pw-test-c1', 'active');
insert into auth.users (id, email, raw_app_meta_data)
values ('00000000-0000-4000-8000-00000000c101', '994501110001.00000000-0000-4000-8000-000000000001@phoneauth.internal',
        '{"store_id": "00000000-0000-4000-8000-000000000001"}');
select throws_ok(
  $$insert into public.user_passwords (user_id, store_id, password_hash)
    values ('00000000-0000-4000-8000-00000000c101', '00000000-0000-4000-8000-000000000001', 'plain')$$,
  '23514', null, 'a hash that is not scrypt is refused');
select throws_ok(
  $$insert into public.user_passwords (user_id, store_id, password_hash)
    values ('00000000-0000-4000-8000-00000000c101', '00000000-0000-4000-8000-0000000000c1', 'scrypt$14$8$5$a$b')$$,
  '23503', null, 'a hash under another store than its user is refused');
select lives_ok(
  $$insert into public.user_passwords (user_id, store_id, password_hash)
    values ('00000000-0000-4000-8000-00000000c101', '00000000-0000-4000-8000-000000000001', 'scrypt$14$8$5$a$b')$$,
  'a hash in the user''s store is stored');

set local role service_role;

-- 3. The delay starts at the 5th wrong password, grows, and a good sign-in clears it.
select is(public.password_login_record('00000000-0000-4000-8000-000000000001', '+994501110002', false), null, '1st failure: no delay');
select is((select count(*)::int from generate_series(2, 4) g
           where public.password_login_record('00000000-0000-4000-8000-000000000001', '+994501110002', false) is null),
          3, '2nd to 4th failures: no delay');
-- BETWEEN would call the function twice, so each result is read once in a subquery.
select ok(v between now() + interval '14 minutes' and now() + interval '16 minutes', '5th failure: 15 minutes')
from (select public.password_login_record('00000000-0000-4000-8000-000000000001', '+994501110002', false) as v) s;
select ok(public.password_login_blocked_until('00000000-0000-4000-8000-000000000001', '+994501110002') is not null, 'the phone is delayed');
select is(public.password_login_blocked_until('00000000-0000-4000-8000-0000000000c1', '+994501110002'), null, 'the same phone in another store is not delayed');
select ok(v between now() + interval '29 minutes' and now() + interval '31 minutes', '6th failure: 30 minutes')
from (select public.password_login_record('00000000-0000-4000-8000-000000000001', '+994501110002', false) as v) s;
select is(public.password_login_record('00000000-0000-4000-8000-000000000001', '+994501110002', true), null, 'a good sign-in clears');
select is(public.password_login_blocked_until('00000000-0000-4000-8000-000000000001', '+994501110002'), null, 'no delay after a good sign-in');

-- 4. Ending sessions removes every session of the user and no other.
reset role;
insert into auth.sessions (id, user_id) values
  ('00000000-0000-4000-8000-00000000c501', '00000000-0000-4000-8000-00000000c101'),
  ('00000000-0000-4000-8000-00000000c502', '00000000-0000-4000-8000-00000000c101');
set local role service_role;
select is(public.revoke_user_sessions('00000000-0000-4000-8000-00000000c101'), 2, 'both sessions end');

-- 5. Daily caps: a phone gets 10 codes a day, a store its cap.
reset role;
insert into public.otp_send_log (store_id, phone, created_at)
select '00000000-0000-4000-8000-0000000000c1', '+994501110003', now() - make_interval(hours => g + 1)
from generate_series(1, 10) g;
set local role service_role;
select is(public.request_otp_code('00000000-0000-4000-8000-0000000000c1', '+994501110003', 'h', 10, 60, 5, 10, 300)->>'reason',
          'rate_limit_day', 'the 11th code of the day is refused');
select is(public.request_otp_code('00000000-0000-4000-8000-0000000000c1', '+994501110004', 'h', 10, 60, 5, 10, 10)->>'reason',
          'store_daily_cap', 'a store at its daily cap sends no more codes');

select * from finish();
rollback;

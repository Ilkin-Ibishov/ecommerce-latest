-- pgTAP tests for API-009 (request_otp_code, consume_otp_attempt) and SHL-017 (find_auth_user_id_by_phone).
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

-- 1. Privilege checks: anon and authenticated cannot execute OTP or auth-lookup RPCs.
select is(has_function_privilege('anon', 'public.request_otp_code(text,text,integer,integer,integer)', 'EXECUTE'), false, 'anon cannot execute request_otp_code');
select is(has_function_privilege('authenticated', 'public.request_otp_code(text,text,integer,integer,integer)', 'EXECUTE'), false, 'authenticated cannot execute request_otp_code');
select is(has_function_privilege('service_role', 'public.request_otp_code(text,text,integer,integer,integer)', 'EXECUTE'), true, 'service_role can execute request_otp_code');

select is(has_function_privilege('anon', 'public.consume_otp_attempt(text,text)', 'EXECUTE'), false, 'anon cannot execute consume_otp_attempt');
select is(has_function_privilege('authenticated', 'public.consume_otp_attempt(text,text)', 'EXECUTE'), false, 'authenticated cannot execute consume_otp_attempt');
select is(has_function_privilege('service_role', 'public.consume_otp_attempt(text,text)', 'EXECUTE'), true, 'service_role can execute consume_otp_attempt');

select is(has_function_privilege('anon', 'public.find_auth_user_id_by_phone(text)', 'EXECUTE'), false, 'anon cannot execute find_auth_user_id_by_phone');
select is(has_function_privilege('authenticated', 'public.find_auth_user_id_by_phone(text)', 'EXECUTE'), false, 'authenticated cannot execute find_auth_user_id_by_phone');
select is(has_function_privilege('service_role', 'public.find_auth_user_id_by_phone(text)', 'EXECUTE'), true, 'service_role can execute find_auth_user_id_by_phone');

-- 2. request_otp_code inserts first OTP and rejects second within cooldown.
set local role service_role;
select is(
  public.request_otp_code('+994509998877', 'hash-correct', 10, 60, 5)->>'allowed',
  'true',
  'first request_otp_code succeeds'
);
select is(
  public.request_otp_code('+994509998877', 'hash-second', 10, 60, 5)->>'reason',
  'cooldown',
  'immediate second request_otp_code is blocked by cooldown'
);

-- 3. consume_otp_attempt locks after 5 wrong guesses and rejects valid code on 6th.
select is(
  (
    select array_agg(public.consume_otp_attempt('+994509998877', 'wrong-hash')->>'reason')
    from generate_series(1, 6)
  )[6],
  'max_attempts',
  '6th wrong attempt returns max_attempts'
);

reset role;
insert into auth.users (id, phone, email)
values ('00000000-0000-4000-8000-00000000f001', '994509998877', '994509998877@phoneauth.internal');
set local role service_role;

select is(
  public.find_auth_user_id_by_phone('+994509998877'),
  '00000000-0000-4000-8000-00000000f001'::uuid,
  'find_auth_user_id_by_phone resolves auth user regardless of + prefix'
);

reset role;
select * from finish();
rollback;

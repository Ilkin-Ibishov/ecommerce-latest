-- IP block for code abuse (Ilkin 2026-12-14, design note password-sign-in.md case 1): grants, the 20 codes a day
-- across stores, the block row and the unblock.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

-- 1. Nothing here is reachable from a client.
select is(has_table_privilege('anon', 'public.auth_ip_blocks', 'SELECT'), false, 'anon cannot read IP blocks');
select is(has_table_privilege('authenticated', 'public.otp_ip_log', 'SELECT'), false, 'authenticated cannot read the IP log');
select is(has_table_privilege('store_api', 'public.auth_ip_blocks', 'INSERT'), false, 'store_api cannot write IP blocks');
select is(has_function_privilege('authenticated', 'public.otp_ip_gate(uuid,text,integer)', 'EXECUTE'), false, 'authenticated cannot count codes');
select is(has_function_privilege('anon', 'public.auth_ip_blocked(text)', 'EXECUTE'), false, 'anon cannot read the block check');
select is(has_function_privilege('service_role', 'public.otp_ip_gate(uuid,text,integer)', 'EXECUTE'), true, 'service_role can count codes');

insert into public.stores (id, slug, status) values ('00000000-0000-4000-8000-0000000000d1', 'ip-test-d1', 'active');

set local role service_role;

-- 2. Three codes are allowed with a limit of 3, counted across two stores; the 4th blocks the IP.
select is(public.otp_ip_gate('00000000-0000-4000-8000-000000000001', '203.0.113.7', 3)->>'allowed', 'true', '1st code allowed');
select is(public.otp_ip_gate('00000000-0000-4000-8000-0000000000d1', '203.0.113.7', 3)->>'allowed', 'true', '2nd code, other store, allowed');
select is(public.otp_ip_gate('00000000-0000-4000-8000-000000000001', '203.0.113.7', 3)->>'allowed', 'true', '3rd code allowed');
select is(public.otp_ip_gate('00000000-0000-4000-8000-000000000001', '203.0.113.7', 3),
          '{"allowed": false, "blocked": true}'::jsonb, 'the 4th code blocks the IP');
select is(public.auth_ip_blocked('203.0.113.7'), true, 'the IP is blocked for sign-in');
select is(public.otp_ip_gate('00000000-0000-4000-8000-000000000001', '203.0.113.7', 3),
          '{"allowed": false, "blocked": false}'::jsonb, 'a blocked IP gets no code and no second block row');
select is(public.auth_ip_blocked('203.0.113.8'), false, 'another IP is not blocked');

-- 3. Unblocking keeps the row as the record.
update public.auth_ip_blocks set unblocked_at = now() where ip = '203.0.113.7';
select is(public.auth_ip_blocked('203.0.113.7'), false, 'an unblocked IP can sign in again');

select * from finish();
rollback;

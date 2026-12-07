-- add_store_isolation(table, append_only): builds the same policy block as the T2 migrations.
-- Every row and table is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

create table public.pt_iso_normal (id uuid primary key default gen_random_uuid(), store_id uuid not null default public.default_store_id());
create table public.pt_iso_ledger (id uuid primary key default gen_random_uuid(), store_id uuid not null default public.default_store_id());
alter table public.pt_iso_normal enable row level security;
alter table public.pt_iso_ledger enable row level security;

select lives_ok($$select public.add_store_isolation('public.pt_iso_normal')$$, 'helper runs on a normal table');
select lives_ok($$select public.add_store_isolation('public.pt_iso_ledger', true)$$, 'helper runs on an append-only table');

select is((select count(*) from pg_policies where tablename = 'pt_iso_normal'), 2::bigint, 'two policies on a normal table');
select is((select permissive from pg_policies where tablename = 'pt_iso_normal' and policyname = 'store_isolation'), 'RESTRICTIVE', 'store_isolation is restrictive');
select is((select cmd from pg_policies where tablename = 'pt_iso_normal' and policyname = 'store_isolation'), 'ALL', 'store_isolation covers all commands');
select is((select array_agg(r::text order by r::text) from pg_policies p, unnest(p.roles) r where tablename = 'pt_iso_normal' and policyname = 'store_isolation'), array['anon','authenticated','store_api'], 'store_isolation roles');
select is((select permissive from pg_policies where tablename = 'pt_iso_normal' and policyname = 'store_api_scope'), 'PERMISSIVE', 'store_api_scope is permissive');
select is((select array_agg(r::text order by r::text) from pg_policies p, unnest(p.roles) r where tablename = 'pt_iso_normal' and policyname = 'store_api_scope'), array['store_api'], 'store_api_scope role');
select ok((select with_check from pg_policies where tablename = 'pt_iso_normal' and policyname = 'store_isolation') like '%store_id = %current_store_id()%', 'WITH CHECK pins the store');
select is(has_table_privilege('store_api', 'public.pt_iso_normal', 'INSERT'), true, 'store_api has DML on a normal table');

select is((select cmd from pg_policies where tablename = 'pt_iso_ledger' and policyname = 'store_isolation'), 'SELECT', 'ledger: read-only restrictive policy');
select is((select cmd from pg_policies where tablename = 'pt_iso_ledger' and policyname = 'store_api_scope'), 'SELECT', 'ledger: read-only store_api policy');
select is(has_table_privilege('store_api', 'public.pt_iso_ledger', 'SELECT'), true, 'ledger: store_api can read');
select is(has_table_privilege('store_api', 'public.pt_iso_ledger', 'INSERT'), false, 'ledger: store_api cannot write');

select is(has_function_privilege('anon', 'public.add_store_isolation(regclass, boolean)', 'EXECUTE'), false, 'anon cannot run the helper');
select is(has_function_privilege('service_role', 'public.add_store_isolation(regclass, boolean)', 'EXECUTE'), false, 'service_role cannot run the helper');

select * from finish();
rollback;

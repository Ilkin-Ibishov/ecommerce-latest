-- Evolution API v2 widening of public.messaging_credentials (docs/archive/design-notes/evolution-whatsapp.md §3).
-- Verifies provider/status check constraints, client/store_api privilege revocation, RLS policy, and immutable store_id guard.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

-- 1-12. Clients (anon, authenticated, store_api) have no table privileges; RLS remains enabled.
select is(has_table_privilege('anon', 'public.messaging_credentials', 'SELECT'), false, 'anon cannot select messaging_credentials');
select is(has_table_privilege('anon', 'public.messaging_credentials', 'INSERT'), false, 'anon cannot insert messaging_credentials');
select is(has_table_privilege('anon', 'public.messaging_credentials', 'UPDATE'), false, 'anon cannot update messaging_credentials');
select is(has_table_privilege('anon', 'public.messaging_credentials', 'DELETE'), false, 'anon cannot delete messaging_credentials');
select is(has_table_privilege('authenticated', 'public.messaging_credentials', 'SELECT'), false, 'authenticated cannot select messaging_credentials');
select is(has_table_privilege('authenticated', 'public.messaging_credentials', 'INSERT'), false, 'authenticated cannot insert messaging_credentials');
select is(has_table_privilege('authenticated', 'public.messaging_credentials', 'UPDATE'), false, 'authenticated cannot update messaging_credentials');
select is(has_table_privilege('authenticated', 'public.messaging_credentials', 'DELETE'), false, 'authenticated cannot delete messaging_credentials');
select is(has_table_privilege('store_api', 'public.messaging_credentials', 'SELECT'), false, 'store_api cannot select messaging_credentials');
select is(has_table_privilege('store_api', 'public.messaging_credentials', 'INSERT'), false, 'store_api cannot insert messaging_credentials');
select is(has_table_privilege('store_api', 'public.messaging_credentials', 'UPDATE'), false, 'store_api cannot update messaging_credentials');
select is(has_table_privilege('store_api', 'public.messaging_credentials', 'DELETE'), false, 'store_api cannot delete messaging_credentials');

select is(
  (select relrowsecurity from pg_class where oid = 'public.messaging_credentials'::regclass),
  true,
  'RLS remains enabled on messaging_credentials'
);

select is(
  (select array_agg(roles::text order by roles::text) from pg_policies where schemaname = 'public' and tablename = 'messaging_credentials'),
  ARRAY['{service_role}'],
  'only service_role has a policy on messaging_credentials'
);

insert into public.stores (id, slug, status) values
  ('00000000-0000-4000-8000-00000000e101', 'evo-test-e101', 'active'),
  ('00000000-0000-4000-8000-00000000e102', 'evo-test-e102', 'active');

set local role service_role;

-- 15-19. service_role can insert evolution + connecting and transition through connected, disconnected, error; ultramsg remains valid.
select lives_ok(
  $$insert into public.messaging_credentials
      (store_id, provider, instance_id, token_ciphertext, token_iv, token_tag, key_version, token_last4, status)
    values
      ('00000000-0000-4000-8000-00000000e101', 'evolution', 'store_00000000-0000-4000-8000-00000000e101',
       '\x01'::bytea, '\x02'::bytea, '\x03'::bytea, 1, '1234', 'connecting')$$,
  'accepts evolution provider with connecting status'
);

select lives_ok(
  $$update public.messaging_credentials set status = 'connected', sender_phone = '+994501234567'
    where store_id = '00000000-0000-4000-8000-00000000e101' and provider = 'evolution'$$,
  'accepts connected status'
);

select lives_ok(
  $$update public.messaging_credentials set status = 'disconnected'
    where store_id = '00000000-0000-4000-8000-00000000e101' and provider = 'evolution'$$,
  'accepts disconnected status'
);

select lives_ok(
  $$update public.messaging_credentials set status = 'error'
    where store_id = '00000000-0000-4000-8000-00000000e101' and provider = 'evolution'$$,
  'accepts error status'
);

select lives_ok(
  $$insert into public.messaging_credentials
      (store_id, provider, instance_id, token_ciphertext, token_iv, token_tag, key_version, token_last4, status)
    values
      ('00000000-0000-4000-8000-00000000e101', 'ultramsg', 'inst_legacy',
       '\x01'::bytea, '\x02'::bytea, '\x03'::bytea, 1, '5678', 'connected')$$,
  'ultramsg provider remains valid'
);

-- 20-21. Unknown provider and unknown status are rejected.
select throws_ok(
  $$insert into public.messaging_credentials
      (store_id, provider, instance_id, token_ciphertext, token_iv, token_tag, key_version, token_last4, status)
    values
      ('00000000-0000-4000-8000-00000000e101', 'twilio', 'inst_bad',
       '\x01'::bytea, '\x02'::bytea, '\x03'::bytea, 1, '0000', 'connected')$$,
  '23514',
  null,
  'rejects unknown provider'
);

select throws_ok(
  $$insert into public.messaging_credentials
      (store_id, provider, instance_id, token_ciphertext, token_iv, token_tag, key_version, token_last4, status)
    values
      ('00000000-0000-4000-8000-00000000e102', 'evolution', 'store_00000000-0000-4000-8000-00000000e102',
       '\x01'::bytea, '\x02'::bytea, '\x03'::bytea, 1, '0000', 'pending')$$,
  '23514',
  null,
  'rejects unknown status'
);

-- 22. Immutability trigger specifically raises 42501 when changing store_id.
select throws_ok(
  $$update public.messaging_credentials
    set store_id = '00000000-0000-4000-8000-00000000e102'
    where store_id = '00000000-0000-4000-8000-00000000e101' and provider = 'evolution'$$,
  '42501',
  null,
  'store_id remains immutable on update'
);

select * from finish();
rollback;

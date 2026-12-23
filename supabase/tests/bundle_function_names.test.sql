-- #447: the bundle functions have neutral names; save_gift_box and break_gift_boxes stay only as thin wrappers for
-- the API deployed before the rename. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

select has_function('public', 'save_bundle', array['uuid', 'uuid', 'jsonb'], 'save_bundle exists');
select has_function('public', 'bundle_max_boxes', array['uuid'], 'bundle_max_boxes exists');
select has_function('public', 'break_bundles', array['uuid', 'integer', 'text', 'uuid'], 'break_bundles exists');
select hasnt_function('public', 'gift_box_max_boxes', 'gift_box_max_boxes is renamed, no wrapper');
select is_empty(
  $$select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('save_gift_box', 'break_gift_boxes') and p.prosecdef$$,
  'the wrappers run as the caller, so the renamed function does every check');
select is_empty(
  $$select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('save_gift_box', 'break_gift_boxes')
      and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))$$,
  'clients cannot call the wrappers');
select is_empty(
  $$select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosrc ~ '\mgift_box_max_boxes\M'$$,
  'no function body calls the old name gift_box_max_boxes');

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000004470a1', 'b447-owner@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000004470a1';
set local session_replication_role = origin;

select throws_ok($$select public.save_gift_box(null, '00000000-0000-4000-8000-0000004470a1', '{"price": 10}'::jsonb)$$,
  'ST130', 'A gift box needs a name', 'save_gift_box passes its call to save_bundle');
select throws_ok($$select public.save_bundle(null, '00000000-0000-4000-8000-0000004470a1', '{"price": 10}'::jsonb)$$,
  'ST130', 'A gift box needs a name', 'save_bundle answers the same');

select * from finish();
rollback;

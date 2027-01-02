-- EARN-02 (#959): sale_attribution_changes RLS. A holder of sales.attribute reads the store row.
-- Red with RLS off. Ids use prefix 00000000-0000-4000-8000-0000000e03.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000e03b0', 'pgtap-earn02-b');
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000e0301', 'earn02-rls-owner@example.invalid'),
  ('00000000-0000-4000-8000-0000000e0302', 'earn02-rls-staff@example.invalid'),
  ('00000000-0000-4000-8000-0000000e03b1', 'earn02-rls-owner-b@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000e0301';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id)
  where id = '00000000-0000-4000-8000-0000000e0302';
update public.users set role = 'admin', store_role_id = null, store_id = '00000000-0000-4000-8000-0000000e03b0'
  where id = '00000000-0000-4000-8000-0000000e03b1';
set local session_replication_role = origin;

insert into public.sale_attribution_changes (
  id, store_id, entity_type, entity_id, field, old_user_id, new_user_id, changed_by, reason
) values (
  '00000000-0000-4000-8000-0000000e0310',
  '00000000-0000-4000-8000-000000000001',
  'counter_sale',
  '00000000-0000-4000-8000-0000000e0311',
  'seller',
  '00000000-0000-4000-8000-0000000e0301',
  '00000000-0000-4000-8000-0000000e0302',
  '00000000-0000-4000-8000-0000000e0301',
  'rls fixture'
);
insert into public.sale_attribution_changes (
  id, store_id, entity_type, entity_id, field, old_user_id, new_user_id, changed_by, reason
) values (
  '00000000-0000-4000-8000-0000000e03b2',
  '00000000-0000-4000-8000-0000000e03b0',
  'counter_sale',
  '00000000-0000-4000-8000-0000000e03b3',
  'seller',
  '00000000-0000-4000-8000-0000000e03b1',
  '00000000-0000-4000-8000-0000000e03b1',
  '00000000-0000-4000-8000-0000000e03b1',
  'other store fixture'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000e0301","role":"authenticated"}';
select is(
  (select count(*) from public.sale_attribution_changes where id = '00000000-0000-4000-8000-0000000e0310'),
  1::bigint,
  'the owner reads the store change row');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000e0302","role":"authenticated"}';
select is(
  (select count(*) from public.sale_attribution_changes where id = '00000000-0000-4000-8000-0000000e0310'),
  0::bigint,
  'staff without sales.attribute sees no change row');

select throws_ok(
  $$insert into public.sale_attribution_changes (
      store_id, entity_type, entity_id, field, new_user_id, changed_by, reason
    ) values (
      '00000000-0000-4000-8000-000000000001', 'counter_sale',
      '00000000-0000-4000-8000-0000000e0311', 'seller',
      '00000000-0000-4000-8000-0000000e0302', '00000000-0000-4000-8000-0000000e0302', 'no')$$,
  '42501', null, 'authenticated cannot insert a change row');

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-000000000001"}';
select throws_ok(
  $$select count(*) from public.sale_attribution_changes$$,
  '42501', null, 'anon cannot read change rows');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000e0301","role":"authenticated"}';
select is(
  (select count(*) from public.sale_attribution_changes where id = '00000000-0000-4000-8000-0000000e03b2'),
  0::bigint,
  'the owner of A sees no row of store B');

reset role;
select throws_ok(
  $$update public.sale_attribution_changes set reason = 'edited'
    where id = '00000000-0000-4000-8000-0000000e0310'$$,
  'ST190', null, 'a change row cannot be updated');
select throws_ok(
  $$delete from public.sale_attribution_changes where id = '00000000-0000-4000-8000-0000000e0310'$$,
  'ST190', null, 'a change row cannot be deleted');

alter table public.sale_attribution_changes disable row level security;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000e0302","role":"authenticated"}';
select is(
  (select count(*) from public.sale_attribution_changes where id = '00000000-0000-4000-8000-0000000e0310'),
  1::bigint,
  'with RLS off, staff sees the row: this assertion is the red proof');

select * from finish();
rollback;

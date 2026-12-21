-- Order admin notes: RLS, grants, admin read-only access (TR-2), customer isolation, and cascade delete.
-- Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin@example.invalid'),
  ('00000000-0000-4000-8000-0000000000a2', 'customer@example.invalid');

set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000000a1';
set local session_replication_role = origin;

insert into public.orders (
  id,
  user_id,
  customer_name,
  customer_phone,
  delivery_address,
  subtotal_azn,
  total_azn
) values (
  '00000000-0000-4000-8000-0000000000b1',
  '00000000-0000-4000-8000-0000000000a2',
  'Customer',
  '+994501111111',
  'Baku',
  100.00,
  100.00
);

select is(
  (select c.relrowsecurity
   from pg_class c
   join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname = 'order_admin_notes'),
  true,
  'RLS is enabled on public.order_admin_notes'
);

select is(
  has_table_privilege('authenticated', 'public.order_admin_notes', 'TRUNCATE'),
  false,
  'authenticated has no TRUNCATE privilege on public.order_admin_notes'
);

select is(
  has_table_privilege('anon', 'public.order_admin_notes', 'SELECT'),
  false,
  'anon has no SELECT privilege on public.order_admin_notes'
);

set local role anon;
reset request.jwt.claims;
select throws_ok(
  $$select * from public.order_admin_notes$$,
  '42501',
  null,
  'anon cannot select from public.order_admin_notes'
);
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}';

-- TR-2: notes are written only through the API (store_api). An admin session reads them but cannot write.
select throws_ok(
  $$insert into public.order_admin_notes (order_id, notes)
    values ('00000000-0000-4000-8000-0000000000b1', 'Call before delivery')$$,
  '42501',
  null,
  'admin cannot insert a note directly'
);

reset role;
insert into public.order_admin_notes (order_id, notes)
values ('00000000-0000-4000-8000-0000000000b1', 'Private note');
set local role authenticated;

select is(
  (select notes from public.order_admin_notes where order_id = '00000000-0000-4000-8000-0000000000b1'),
  'Private note',
  'admin can read the note'
);

select throws_ok(
  $$update public.order_admin_notes set notes = 'Updated note'
    where order_id = '00000000-0000-4000-8000-0000000000b1'$$,
  '42501',
  null,
  'admin cannot update the note directly'
);

select is(
  (select notes from public.order_admin_notes where order_id = '00000000-0000-4000-8000-0000000000b1'),
  'Private note',
  'the note is unchanged'
);

select throws_ok(
  $$delete from public.order_admin_notes
    where order_id = '00000000-0000-4000-8000-0000000000b1'$$,
  '42501',
  null,
  'admin cannot delete the note directly'
);

select is(
  (select count(*) from public.order_admin_notes where order_id = '00000000-0000-4000-8000-0000000000b1'),
  1::bigint,
  'the note is still there'
);

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}';

select is(
  (select count(*) from public.order_admin_notes where order_id = '00000000-0000-4000-8000-0000000000b1'),
  0::bigint,
  'customer sees 0 rows when a note is present'
);

select throws_ok(
  $$insert into public.order_admin_notes (order_id, notes)
    values ('00000000-0000-4000-8000-0000000000b1', 'Customer note')$$,
  '42501',
  null,
  'customer cannot insert a note'
);

reset role;
reset request.jwt.claims;

select is(
  (select count(*) from public.order_admin_notes where order_id = '00000000-0000-4000-8000-0000000000b1'),
  1::bigint,
  'note is present before deleting the order'
);

delete from public.orders where id = '00000000-0000-4000-8000-0000000000b1';

select is(
  (select count(*) from public.order_admin_notes where order_id = '00000000-0000-4000-8000-0000000000b1'),
  0::bigint,
  'deleting the order removes its note'
);

select * from finish();
rollback;

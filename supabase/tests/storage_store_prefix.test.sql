-- T2 PR 5: an admin can write to the public buckets only under their own store's folder.
begin;
create extension if not exists pgtap with schema extensions;
select plan(3);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000f5', 'prefix-admin@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000000f5';
set local session_replication_role = origin;

set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000000f5"}';

select throws_ok(
  $$insert into storage.objects (bucket_id, name, owner) values ('site-assets', 'bare.png', '00000000-0000-4000-8000-0000000000f5')$$,
  '42501', null, 'admin cannot write a bare path');
select throws_ok(
  $$insert into storage.objects (bucket_id, name, owner) values ('site-assets', '00000000-0000-4000-8000-0000000000b9/x.png', '00000000-0000-4000-8000-0000000000f5')$$,
  '42501', null, 'admin of the first store cannot write into another store folder');
select lives_ok(
  $$insert into storage.objects (bucket_id, name, owner) values ('site-assets', '00000000-0000-4000-8000-000000000001/x.png', '00000000-0000-4000-8000-0000000000f5')$$,
  'admin can write under their own store folder');

select * from finish();
rollback;

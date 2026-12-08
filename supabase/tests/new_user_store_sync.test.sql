-- Auth admin createUser writes app_metadata with an UPDATE after the INSERT: the user must end up in that store.
begin;
create extension if not exists pgtap with schema extensions;
select plan(3);

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000000e7', 'pgtap-newuser-b');
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000e8', 'newuser-b@example.invalid');

select is((select store_id from public.users where id = '00000000-0000-4000-8000-0000000000e8'),
  '00000000-0000-4000-8000-000000000001'::uuid, 'insert without app metadata lands in the first store');

update auth.users set raw_app_meta_data = '{"store_id":"00000000-0000-4000-8000-0000000000e7"}'
  where id = '00000000-0000-4000-8000-0000000000e8';

select is((select store_id from public.users where id = '00000000-0000-4000-8000-0000000000e8'),
  '00000000-0000-4000-8000-0000000000e7'::uuid, 'app_metadata update moves the new user to its store');
select is((select count(*)::int from public.users where id = '00000000-0000-4000-8000-0000000000e8'), 1,
  'exactly one profile row remains');

select * from finish();
rollback;

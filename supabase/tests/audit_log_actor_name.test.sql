-- #656: a log line keeps the acting person's name after that person is removed.
begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000a1c01', 'pgtap-audit-actor');
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-4000-8000-0000000a1c02', 'audit-actor@example.invalid', '{"store_id":"00000000-0000-4000-8000-0000000a1c01"}');
update public.users set full_name = 'Aysel Satıcı' where id = '00000000-0000-4000-8000-0000000a1c02';

insert into public.audit_log (id, store_id, actor_id, action, entity, entity_id, changes) values
  ('00000000-0000-4000-8000-0000000a1c03', '00000000-0000-4000-8000-0000000a1c01',
   '00000000-0000-4000-8000-0000000a1c02', 'adjust_stock', 'product', null, '{}'),
  ('00000000-0000-4000-8000-0000000a1c04', '00000000-0000-4000-8000-0000000a1c01',
   null, 'self_delivery_auto_on', 'user', null, '{}');

select is((select actor_name from public.audit_log where id = '00000000-0000-4000-8000-0000000a1c03'),
          'Aysel Satıcı', 'the line keeps the actor''s name');
select is((select actor_name from public.audit_log where id = '00000000-0000-4000-8000-0000000a1c04'),
          null, 'a line with no actor has no name');

delete from public.users where id = '00000000-0000-4000-8000-0000000a1c02';
select is((select actor_id from public.audit_log where id = '00000000-0000-4000-8000-0000000a1c03'),
          null, 'removing the person clears the id');
select is((select actor_name from public.audit_log where id = '00000000-0000-4000-8000-0000000a1c03'),
          'Aysel Satıcı', 'the name stays after the person is removed');

select * from finish();
rollback;
